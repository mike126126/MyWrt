import { ApiError, errorFromUbusStatus } from './errors'

/**
 * Low level transport. One implementation talks to the router's uHTTPd ubus
 * JSON-RPC endpoint (`/ubus`), the other (development only) returns mock data.
 */
export interface CallOptions {
  timeout?: number
  signal?: AbortSignal
}

export interface Transport {
  readonly kind: 'router' | 'mock'
  /** ubus call `object.method(args)` with the given session id. Resolves with the reply data. */
  call<T = unknown>(
    sid: string,
    object: string,
    method: string,
    args?: Record<string, unknown>,
    opts?: CallOptions,
  ): Promise<T>
}

/** rpcd anonymous session id (only `session.login`/`session.access` are allowed with it). */
export const ANONYMOUS_SID = '00000000000000000000000000000000'

interface JsonRpcReply {
  jsonrpc?: string
  id?: number
  result?: unknown
  error?: { code: number; message: string }
}

let nextId = 1

/** Maps uHTTPd JSON-RPC envelope errors (uhttpd/ubus.c json_errors). */
function envelopeError(code: number, message: string, target: string): ApiError {
  switch (code) {
    case -32000: // Object not found
    case -32601: // Method not found
      return new ApiError('not-found', `接口不存在 (${target})`, { code, target })
    case -32001: // Session not found
      return new ApiError('auth', '会话不存在或已过期', { code, target })
    case -32002: // Access denied (either expired session or ACL); refined by the client
      return new ApiError('permission', `访问被拒绝 (${target})`, { code, target })
    case -32003:
      return new ApiError('timeout', `路由器处理超时 (${target})`, { code, target })
    case -32602:
    case -32600:
    case -32700:
      return new ApiError('invalid', `请求无效 (${target}): ${message}`, { code, target })
    default:
      return new ApiError('server', `${message || '调用失败'} (${target})`, { code, target })
  }
}

export function parseReply<T>(reply: unknown, target: string): T {
  if (!reply || typeof reply !== 'object') throw new ApiError('invalid', '响应格式错误', { target })
  const r = reply as JsonRpcReply
  if (r.error) throw envelopeError(Number(r.error.code), String(r.error.message ?? ''), target)
  if (!Array.isArray(r.result) || typeof r.result[0] !== 'number')
    throw new ApiError('invalid', '响应格式错误', { target })
  const [status, data] = r.result as [number, unknown]
  if (status !== 0) throw errorFromUbusStatus(status, target)
  // ubus methods that return nothing reply with [0]; normalise to an empty object.
  return (data ?? {}) as T
}

export function createRpcTransport(endpoint = '/ubus', defaultTimeout = 10_000): Transport {
  return {
    kind: 'router',
    async call<T>(
      sid: string,
      object: string,
      method: string,
      args: Record<string, unknown> = {},
      opts: CallOptions = {},
    ): Promise<T> {
      const target = `${object}.${method}`
      const ctrl = new AbortController()
      const timeout = opts.timeout ?? defaultTimeout
      let timedOut = false
      const timer = setTimeout(() => {
        timedOut = true
        ctrl.abort()
      }, timeout)
      const onAbort = () => ctrl.abort()
      opts.signal?.addEventListener('abort', onAbort, { once: true })
      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          // Session id travels in the JSON body, never in a cookie: no ambient credential → CSRF-safe.
          credentials: 'omit',
          cache: 'no-store',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: nextId++, method: 'call', params: [sid, object, method, args] }),
          signal: ctrl.signal,
        })
        if (!res.ok) {
          if (res.status === 404) throw new ApiError('not-found', '路由器未启用 ubus HTTP 接口', { target })
          throw new ApiError('server', `HTTP ${res.status}`, { code: res.status, target })
        }
        let body: unknown
        try {
          body = await res.json()
        } catch {
          throw new ApiError('invalid', '响应不是有效的 JSON', { target })
        }
        return parseReply<T>(body, target)
      } catch (e) {
        if (e instanceof ApiError) throw e
        if (timedOut) throw new ApiError('timeout', `请求超时 (${target})`, { target })
        if (opts.signal?.aborted) throw new ApiError('aborted', '请求已取消', { target })
        throw new ApiError('network', '无法连接路由器', { target })
      } finally {
        clearTimeout(timer)
        opts.signal?.removeEventListener('abort', onAbort)
      }
    },
  }
}
