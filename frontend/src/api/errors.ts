/** Unified error model for every call that leaves the browser. */
export type ApiErrorKind =
  | 'network' // router unreachable / fetch failed
  | 'timeout' // request exceeded its deadline
  | 'aborted' // cancelled by the caller (page change, unmount)
  | 'auth' // no session or session expired → login required
  | 'permission' // session valid but ACL denies the call
  | 'not-found' // ubus object or method does not exist on this firmware
  | 'invalid' // invalid arguments or malformed response
  | 'unsupported' // firmware reports the operation is not supported
  | 'server' // any other ubus / JSON-RPC failure

export class ApiError extends Error {
  readonly kind: ApiErrorKind
  readonly code?: number
  readonly target?: string

  constructor(kind: ApiErrorKind, message: string, opts: { code?: number; target?: string } = {}) {
    super(message)
    this.name = 'ApiError'
    this.kind = kind
    this.code = opts.code
    this.target = opts.target
  }

  /** Errors where repeating a *read-only* request may help. */
  get retryable(): boolean {
    return this.kind === 'network' || this.kind === 'timeout'
  }
}

/** ubus status codes (libubus `enum ubus_msg_status`). */
export const UBUS_STATUS = {
  OK: 0,
  INVALID_COMMAND: 1,
  INVALID_ARGUMENT: 2,
  METHOD_NOT_FOUND: 3,
  NOT_FOUND: 4,
  NO_DATA: 5,
  PERMISSION_DENIED: 6,
  TIMEOUT: 7,
  NOT_SUPPORTED: 8,
  UNKNOWN_ERROR: 9,
  CONNECTION_FAILED: 10,
} as const

export function errorFromUbusStatus(status: number, target: string): ApiError {
  switch (status) {
    case UBUS_STATUS.INVALID_ARGUMENT:
    case UBUS_STATUS.INVALID_COMMAND:
      return new ApiError('invalid', `参数无效 (${target})`, { code: status, target })
    case UBUS_STATUS.METHOD_NOT_FOUND:
    case UBUS_STATUS.NOT_FOUND:
      return new ApiError('not-found', `接口不存在 (${target})`, { code: status, target })
    case UBUS_STATUS.PERMISSION_DENIED:
      return new ApiError('permission', `权限不足 (${target})`, { code: status, target })
    case UBUS_STATUS.TIMEOUT:
      return new ApiError('timeout', `路由器处理超时 (${target})`, { code: status, target })
    case UBUS_STATUS.NOT_SUPPORTED:
      return new ApiError('unsupported', `当前固件不支持 (${target})`, { code: status, target })
    case UBUS_STATUS.CONNECTION_FAILED:
      return new ApiError('network', `路由器内部连接失败 (${target})`, { code: status, target })
    default:
      return new ApiError('server', `调用失败 (${target}, ${status})`, { code: status, target })
  }
}

/** Human readable, non-technical message for UI display. */
export function describeError(err: unknown): string {
  if (!(err instanceof ApiError)) return '发生未知错误'
  switch (err.kind) {
    case 'network':
      return '无法连接路由器，请检查网络连接'
    case 'timeout':
      return '路由器响应超时'
    case 'aborted':
      return '请求已取消'
    case 'auth':
      return '登录已过期，请重新登录'
    case 'permission':
      return '当前账号没有权限执行此操作'
    case 'not-found':
      return '当前固件未提供此接口'
    case 'unsupported':
      return '当前固件不支持此功能'
    case 'invalid':
      return '路由器返回了无法识别的数据'
    default:
      return err.message || '调用失败'
  }
}
