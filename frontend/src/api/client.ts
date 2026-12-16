import { ApiError } from './errors'
import { ANONYMOUS_SID, type CallOptions, type Transport } from './transport'
import type { SessionInfo } from '@/types/models'

export interface RpcCallOptions extends CallOptions {
  /** Only read-only calls may be retried on transient network/timeout errors. */
  readonly?: boolean
  /** Maximum retries for read-only calls (defaults to 1). */
  retries?: number
}

export interface ApiClientListeners {
  onSessionExpired?: () => void
  onNetworkRecovered?: () => void
  onNetworkLost?: () => void
}

/**
 * Unified MyWrt API client.
 *
 * Security invariants:
 * - Session ID lives in memory only (never localStorage, IndexedDB, or SW cache).
 * - Never auto-retries mutating (write) calls.
 * - Refines uHTTPd `-32002 Access denied` into `auth` vs `permission` by checking
 *   `session.access` so expired sessions reliably redirect to login while genuine
 *   ACL denials show a permission-denied state.
 */
export class ApiClient {
  private session: SessionInfo | null = null
  private transport: Transport
  private listeners: ApiClientListeners
  private wasOffline = false

  constructor(transport: Transport, listeners: ApiClientListeners = {}) {
    this.transport = transport
    this.listeners = listeners
  }

  get mode(): 'router' | 'mock' {
    return this.transport.kind
  }

  get currentSession(): SessionInfo | null {
    return this.session
  }

  get isAuthenticated(): boolean {
    if (!this.session) return false
    if (Date.now() >= this.session.expiresAt) return false
    return true
  }

  setListeners(listeners: ApiClientListeners): void {
    this.listeners = listeners
  }

  setSession(session: SessionInfo | null): void {
    this.session = session
  }

  async login(username: string, password: string, timeoutSec = 1800): Promise<SessionInfo> {
    if (!username.trim()) {
      throw new ApiError('invalid', '请输入用户名')
    }
    const raw = await this.transport.call<{
      ubus_rpc_session?: string
      timeout?: number
      expires?: number
      acls?: Record<string, unknown>
      data?: { username?: string }
    }>(ANONYMOUS_SID, 'session', 'login', {
      username: username.trim(),
      password,
      timeout: timeoutSec,
    })

    if (!raw.ubus_rpc_session || raw.ubus_rpc_session === ANONYMOUS_SID) {
      throw new ApiError('auth', '用户名或密码错误')
    }

    const ttlSec = typeof raw.expires === 'number' && raw.expires > 0 ? raw.expires : timeoutSec
    const info: SessionInfo = {
      sid: raw.ubus_rpc_session,
      username: raw.data?.username || username.trim(),
      timeout: raw.timeout ?? timeoutSec,
      expiresAt: Date.now() + ttlSec * 1000,
      acls: raw.acls ?? {},
    }
    this.session = info
    this.markOnline()
    return info
  }

  async logout(): Promise<void> {
    const sid = this.session?.sid
    this.session = null
    if (!sid || sid === ANONYMOUS_SID) return
    try {
      await this.transport.call(sid, 'session', 'destroy', {}, { timeout: 4000 })
    } catch {
      // Local session is already cleared; ignore transport errors during logout.
    }
  }

  async verifySession(): Promise<boolean> {
    if (!this.session) return false
    try {
      const res = await this.transport.call<{ access?: boolean }>(
        this.session.sid,
        'session',
        'access',
        { scope: 'ubus', object: 'system', function: 'board' },
        { timeout: 5000 },
      )
      this.markOnline()
      return Boolean(res && typeof res.access === 'boolean')
    } catch (e) {
      if (e instanceof ApiError && (e.kind === 'auth' || e.kind === 'permission')) {
        this.handleSessionExpired()
        return false
      }
      if (e instanceof ApiError && (e.kind === 'network' || e.kind === 'timeout')) {
        this.markOffline()
      }
      return false
    }
  }

  async checkAccess(scope: string, object: string, fn: string): Promise<boolean> {
    const sid = this.session?.sid ?? ANONYMOUS_SID
    try {
      const res = await this.transport.call<{ access?: boolean }>(
        sid,
        'session',
        'access',
        { scope, object, function: fn },
        { timeout: 5000 },
      )
      return Boolean(res.access)
    } catch {
      return false
    }
  }

  /**
   * Call a ubus object method with the active session.
   * Rejects immediately with `auth` if not logged in.
   */
  async call<T = unknown>(
    object: string,
    method: string,
    args: Record<string, unknown> = {},
    opts: RpcCallOptions = {},
  ): Promise<T> {
    if (!this.session) {
      throw new ApiError('auth', '请先登录路由器')
    }
    const maxAttempts = opts.readonly ? 1 + (opts.retries ?? 1) : 1
    let lastError: unknown = null

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const res = await this.transport.call<T>(this.session.sid, object, method, args, opts)
        this.markOnline()
        return res
      } catch (err) {
        lastError = err
        if (!(err instanceof ApiError)) throw err

        if (err.kind === 'auth') {
          this.handleSessionExpired()
          throw err
        }

        if (err.kind === 'permission' && err.code === -32002) {
          // uHTTPd returns -32002 both for expired sessions and real ACL denials.
          // Probe session validity once so expired sessions cleanly return `auth`.
          const stillValid = await this.probeSessionAlive()
          if (!stillValid) {
            this.handleSessionExpired()
            throw new ApiError('auth', '登录会话已过期，请重新登录', { code: -32001, target: err.target })
          }
          throw err
        }

        if (err.kind === 'network' || err.kind === 'timeout') {
          if (attempt < maxAttempts && !opts.signal?.aborted) {
            await delay(300 * attempt)
            continue
          }
          this.markOffline()
        }
        throw err
      }
    }

    throw lastError instanceof Error ? lastError : new ApiError('server', '调用失败')
  }

  /** Convenience wrapper for read-only calls (allows 1 retry on transient network error). */
  callRead<T = unknown>(
    object: string,
    method: string,
    args: Record<string, unknown> = {},
    opts: CallOptions = {},
  ): Promise<T> {
    return this.call<T>(object, method, args, { ...opts, readonly: true, retries: 1 })
  }

  /** Convenience wrapper for mutating calls (never auto-retried). */
  callWrite<T = unknown>(
    object: string,
    method: string,
    args: Record<string, unknown> = {},
    opts: CallOptions = {},
  ): Promise<T> {
    return this.call<T>(object, method, args, { ...opts, readonly: false, retries: 0 })
  }

  private async probeSessionAlive(): Promise<boolean> {
    if (!this.session) return false
    try {
      await this.transport.call(
        this.session.sid,
        'session',
        'access',
        { scope: 'ubus', object: 'session', function: 'access' },
        { timeout: 3000 },
      )
      return true
    } catch (e) {
      if (e instanceof ApiError && (e.kind === 'auth' || e.kind === 'not-found' || e.code === -32001)) {
        return false
      }
      // Network error during probe: do not prematurely destroy session
      return true
    }
  }

  private handleSessionExpired(): void {
    this.session = null
    this.listeners.onSessionExpired?.()
  }

  private markOnline(): void {
    if (this.wasOffline) {
      this.wasOffline = false
      this.listeners.onNetworkRecovered?.()
    }
  }

  private markOffline(): void {
    if (!this.wasOffline) {
      this.wasOffline = true
      this.listeners.onNetworkLost?.()
    }
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
