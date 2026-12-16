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
 * Exact session verification outcomes grounded in OpenWrt rpcd `session.c`:
 * - `valid`: session exists on rpcd AND holds the checked permission (`access === true`)
 * - `expired`: session existed locally, but rpcd reports `NOT_FOUND` (status 4) / `-32001` or local TTL elapsed
 * - `invalid`: no active session or anonymous SID (`00000000000000000000000000000000`)
 * - `permission-denied`: session IS valid on rpcd, but ACL denies the requested object/function (`access === false`)
 * - `network-error`: router unreachable or request timed out
 * - `rpc-error`: malformed response or unexpected ubus/JSON-RPC failure
 */
export type SessionVerificationStatus =
  | 'valid'
  | 'expired'
  | 'invalid'
  | 'permission-denied'
  | 'network-error'
  | 'rpc-error'

export interface SessionVerificationResult {
  status: SessionVerificationStatus
  error?: ApiError
}

/**
 * Unified MyWrt API client.
 *
 * Security invariants:
 * - Session ID lives in memory only (never localStorage, IndexedDB, or SW cache).
 * - Never auto-retries mutating (write) calls.
 * - Refines uHTTPd `-32002 Access denied` into `auth` vs `permission` by probing
 *   `session.access({})` (which per `rpcd/session.c` returns `UBUS_STATUS_NOT_FOUND`
 *   when the session is expired/missing, and returns the ACL table when valid).
 */
export class ApiClient {
  private session: SessionInfo | null = null
  private transport: Transport
  private listeners: ApiClientListeners
  private wasOffline = false
  private suspended = false

  setSuspended(value: boolean): void { this.suspended = value }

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
    if (this.session.sid === ANONYMOUS_SID) return false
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

  /**
   * Verify both that the current session is alive on rpcd AND that it has
   * access to the requested baseline object/function (default: `system.board`).
   * Never treats `{ access: false }` as valid, and never misclassifies a genuine
   * ACL denial on a live session as an expired login.
   */
  async verifySession(
    requiredScope = 'ubus',
    requiredObject = 'system',
    requiredFunction = 'board',
  ): Promise<SessionVerificationResult> {
    if (!this.session || !this.session.sid || this.session.sid === ANONYMOUS_SID) {
      return { status: 'invalid' }
    }
    if (Date.now() >= this.session.expiresAt) {
      this.handleSessionExpired()
      return { status: 'expired' }
    }

    try {
      const res = await this.transport.call<{ access?: unknown }>(
        this.session.sid,
        'session',
        'access',
        { scope: requiredScope, object: requiredObject, function: requiredFunction },
        { timeout: 5000 },
      )
      this.markOnline()

      if (!res || typeof res.access !== 'boolean') {
        return {
          status: 'rpc-error',
          error: new ApiError('invalid', 'session.access 响应缺少布尔值 access 字段'),
        }
      }
      if (res.access === true) {
        return { status: 'valid' }
      }
      // Per rpcd/session.c: if session.access returned `{ access: false }` (status 0),
      // `rpc_session_get(sid)` succeeded — so the session IS alive, but ACL denies this method.
      return { status: 'permission-denied' }
    } catch (e) {
      if (!(e instanceof ApiError)) {
        return { status: 'rpc-error', error: new ApiError('server', '会话校验异常') }
      }
      if (e.kind === 'auth' || e.kind === 'not-found' || e.code === -32001 || e.code === 4) {
        // Per rpcd/session.c line 638: `if (!ses) return UBUS_STATUS_NOT_FOUND;`
        this.handleSessionExpired()
        return { status: 'expired', error: e }
      }
      if (e.kind === 'permission') {
        // uHTTPd may reject the call itself with -32002 if session is gone or ACL denies session.access
        const alive = await this.probeSessionAlive()
        if (alive === 'expired') {
          this.handleSessionExpired()
          return { status: 'expired', error: e }
        }
        if (alive === 'network-error') {
          this.markOffline()
          return { status: 'network-error', error: e }
        }
        if (alive === 'valid') {
          return { status: 'permission-denied', error: e }
        }
        return { status: 'rpc-error', error: e }
      }
      if (e.kind === 'network' || e.kind === 'timeout') {
        this.markOffline()
        return { status: 'network-error', error: e }
      }
      return { status: 'rpc-error', error: e }
    }
  }

  async checkAccess(scope: string, object: string, fn: string): Promise<boolean> {
    if (this.suspended) return false
    const sid = this.session?.sid ?? ANONYMOUS_SID
    try {
      const res = await this.transport.call<{ access?: unknown }>(
        sid,
        'session',
        'access',
        { scope, object, function: fn },
        { timeout: 5000 },
      )
      return res?.access === true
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
    if (!this.session || this.session.sid === ANONYMOUS_SID) {
      throw new ApiError('auth', '请先登录路由器')
    }
    if (Date.now() >= this.session.expiresAt) {
      this.handleSessionExpired()
      throw new ApiError('auth', '登录会话已过期，请重新登录', { code: -32001 })
    }

    const currentSession = this.session
    const maxAttempts = opts.readonly ? 1 + (opts.retries ?? 1) : 1
    let lastError: unknown = null

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      if (this.suspended) throw new ApiError('network', '路由器连接已暂停')
      if (this.session !== currentSession || opts.signal?.aborted) throw new ApiError('aborted', '请求已取消')
      try {
        const res = await this.transport.call<T>(currentSession.sid, object, method, args, opts)
        if (this.session !== currentSession || this.suspended || opts.signal?.aborted)
          throw new ApiError('aborted', '请求已取消')
        this.markOnline()
        return res
      } catch (err) {
        if (this.session !== currentSession || opts.signal?.aborted) throw new ApiError('aborted', '请求已取消')
        lastError = err
        if (!(err instanceof ApiError)) throw err

        if (err.kind === 'auth') {
          this.handleSessionExpired()
          throw err
        }

        if (err.kind === 'permission' && err.code === -32002) {
          // uHTTPd returns -32002 both for expired sessions and real ACL denials.
          // Probe session validity via `session.access({})` so expired sessions
          // cleanly return `auth` while real ACL denials preserve `permission`.
          const alive = await this.probeSessionAlive()
          if (alive === 'expired') {
            this.handleSessionExpired()
            throw new ApiError('auth', '登录会话已过期，请重新登录', { code: -32001, target: err.target })
          }
          if (alive === 'network-error') {
            this.markOffline()
            throw new ApiError('network', '无法连接路由器', { target: err.target })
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

  /**
   * Probes whether the active session ID still exists in rpcd without assuming
   * any specific ACL grant: `session.access({})` dumps the session's ACL object
   * if alive, or returns `UBUS_STATUS_NOT_FOUND` (4) / `-32001` if expired.
   */
  async probeSessionAlive(): Promise<'valid' | 'expired' | 'network-error' | 'rpc-error'> {
    if (!this.session || this.session.sid === ANONYMOUS_SID) return 'expired'
    try {
      const res = await this.transport.call<Record<string, unknown>>(
        this.session.sid,
        'session',
        'access',
        {},
        { timeout: 3000 },
      )
      if (res && typeof res === 'object') {
        return 'valid'
      }
      return 'rpc-error'
    } catch (e) {
      if (!(e instanceof ApiError)) return 'rpc-error'
      if (e.kind === 'auth' || e.kind === 'not-found' || e.code === -32001 || e.code === 4) {
        return 'expired'
      }
      if (e.kind === 'network' || e.kind === 'timeout') {
        return 'network-error'
      }
      return 'rpc-error'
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
