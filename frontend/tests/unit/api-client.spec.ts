import { describe, expect, it, vi } from 'vitest'
import { ApiClient } from '@/api/client'
import { ApiError } from '@/api/errors'
import { parseReply, type Transport } from '@/api/transport'

describe('ApiClient authentication, retry, and error handling', () => {
  it('blocks calls when unauthenticated', async () => {
    const transport: Transport = { kind: 'router', call: vi.fn() }
    const client = new ApiClient(transport)
    await expect(client.callRead('system', 'board')).rejects.toMatchObject({ kind: 'auth' })
    expect(transport.call).not.toHaveBeenCalled()
  })

  it('retries read-only calls once on transient network error but never retries writes', async () => {
    const callMock = vi
      .fn()
      .mockResolvedValueOnce({ ubus_rpc_session: 'sid-1', expires: 1800 })
      .mockRejectedValueOnce(new ApiError('network', 'offline'))
      .mockResolvedValueOnce({ ok: true })
      .mockRejectedValueOnce(new ApiError('network', 'offline'))

    const client = new ApiClient({ kind: 'router', call: callMock })
    await client.login('root', 'secret')

    const readRes = await client.callRead<{ ok: boolean }>('system', 'info')
    expect(readRes.ok).toBe(true)
    expect(callMock).toHaveBeenCalledTimes(3) // 1 login + 2 read attempts

    await expect(client.callWrite('uci', 'set', { config: 'system' })).rejects.toMatchObject({ kind: 'network' })
    expect(callMock).toHaveBeenCalledTimes(4) // only 1 write attempt, never retried
  })

  it('distinguishes expired session (-32002) from real ACL permission denial', async () => {
    const onExpired = vi.fn()
    const callMock = vi
      .fn()
      .mockResolvedValueOnce({ ubus_rpc_session: 'sid-1', expires: 1800 })
      // First call gets -32002; probe says session is still alive -> genuine permission error
      .mockRejectedValueOnce(new ApiError('permission', 'denied', { code: -32002 }))
      .mockResolvedValueOnce({ access: true })
      // Second call gets -32002; probe says -32001 -> expired session
      .mockRejectedValueOnce(new ApiError('permission', 'denied', { code: -32002 }))
      .mockRejectedValueOnce(new ApiError('auth', 'expired', { code: -32001 }))

    const client = new ApiClient({ kind: 'router', call: callMock }, { onSessionExpired: onExpired })
    await client.login('root', 'secret')

    await expect(client.callRead('mywrt', 'packages')).rejects.toMatchObject({ kind: 'permission' })
    expect(onExpired).not.toHaveBeenCalled()

    await expect(client.callRead('system', 'info')).rejects.toMatchObject({ kind: 'auth' })
    expect(onExpired).toHaveBeenCalledTimes(1)
    expect(client.isAuthenticated).toBe(false)
  })

  it('parses JSON-RPC envelopes and ubus status codes accurately', () => {
    expect(parseReply({ result: [0, { a: 1 }] }, 't.m')).toEqual({ a: 1 })
    expect(parseReply({ result: [0] }, 't.m')).toEqual({})
    expect(() => parseReply({ error: { code: -32601, message: 'Method not found' } }, 't.m')).toThrow(ApiError)
    expect(() => parseReply({ result: [3] }, 't.m')).toThrow(ApiError)
    expect(() => parseReply('bad-payload', 't.m')).toThrow(ApiError)
  })
})
