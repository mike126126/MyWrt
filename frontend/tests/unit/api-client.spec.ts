import { describe, expect, it, vi } from 'vitest'
import { ApiClient } from '@/api/client'
import { createApiModules } from '@/api/modules'
import { ApiError } from '@/api/errors'
import { ANONYMOUS_SID, parseReply, type Transport } from '@/api/transport'

describe('ApiClient authentication, session verification, retry, and error handling', () => {
  it('blocks calls when unauthenticated or using anonymous SID', async () => {
    const transport: Transport = { kind: 'router', call: vi.fn() }
    const client = new ApiClient(transport)
    await expect(client.callRead('system', 'board')).rejects.toMatchObject({ kind: 'auth' })
    expect(await client.verifySession()).toEqual({ status: 'invalid' })

    client.setSession({
      sid: ANONYMOUS_SID,
      username: 'anon',
      timeout: 60,
      expiresAt: Date.now() + 60_000,
      acls: {},
    })
    expect(client.isAuthenticated).toBe(false)
    expect(await client.verifySession()).toEqual({ status: 'invalid' })
    expect(transport.call).not.toHaveBeenCalled()
  })

  it('verifySession distinguishes valid, permission-denied (access:false), expired, network-error, and rpc-error', async () => {
    const onExpired = vi.fn()
    const onOffline = vi.fn()
    const callMock = vi
      .fn()
      // 1. login
      .mockResolvedValueOnce({ ubus_rpc_session: 'sid-live', expires: 1800 })
      // 2. valid: { access: true }
      .mockResolvedValueOnce({ access: true })
      // 3. permission-denied: { access: false } -> MUST NOT return valid or expire session!
      .mockResolvedValueOnce({ access: false })
      // 4. network-error
      .mockRejectedValueOnce(new ApiError('network', 'offline'))
      // 5. rpc-error (malformed response missing boolean access)
      .mockResolvedValueOnce({ unexpected: 1 })
      // 6. expired (rpcd session.c returns UBUS_STATUS_NOT_FOUND = 4)
      .mockRejectedValueOnce(new ApiError('not-found', 'not found', { code: 4 }))

    const client = new ApiClient(
      { kind: 'router', call: callMock },
      { onSessionExpired: onExpired, onNetworkLost: onOffline },
    )
    await client.login('root', 'secret')

    expect((await client.verifySession()).status).toBe('valid')

    const denied = await client.verifySession('ubus', 'mywrt', 'packages')
    expect(denied.status).toBe('permission-denied')
    expect(client.isAuthenticated).toBe(true)
    expect(onExpired).not.toHaveBeenCalled()

    const netErr = await client.verifySession()
    expect(netErr.status).toBe('network-error')
    expect(onOffline).toHaveBeenCalledTimes(1)
    expect(client.isAuthenticated).toBe(true)

    const rpcErr = await client.verifySession()
    expect(rpcErr.status).toBe('rpc-error')
    expect(client.isAuthenticated).toBe(true)

    const expired = await client.verifySession()
    expect(expired.status).toBe('expired')
    expect(onExpired).toHaveBeenCalledTimes(1)
    expect(client.isAuthenticated).toBe(false)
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

  it('distinguishes expired session (-32002) from real ACL permission denial via session.access({})', async () => {
    const onExpired = vi.fn()
    const callMock = vi
      .fn()
      .mockResolvedValueOnce({ ubus_rpc_session: 'sid-1', expires: 1800 })
      // First call gets -32002; probe session.access({}) returns ACL dict -> genuine permission error
      .mockRejectedValueOnce(new ApiError('permission', 'denied', { code: -32002 }))
      .mockResolvedValueOnce({ ubus: { system: ['board'] } })
      // Second call gets -32002; probe session.access({}) returns NOT_FOUND (4) -> expired session
      .mockRejectedValueOnce(new ApiError('permission', 'denied', { code: -32002 }))
      .mockRejectedValueOnce(new ApiError('not-found', 'not found', { code: 4 }))

    const client = new ApiClient({ kind: 'router', call: callMock }, { onSessionExpired: onExpired })
    await client.login('root', 'secret')

    await expect(client.callRead('mywrt', 'packages')).rejects.toMatchObject({ kind: 'permission' })
    expect(onExpired).not.toHaveBeenCalled()
    expect(client.isAuthenticated).toBe(true)

    await expect(client.callRead('system', 'info')).rejects.toMatchObject({ kind: 'auth' })
    expect(onExpired).toHaveBeenCalledTimes(1)
    expect(client.isAuthenticated).toBe(false)
  })

  it('suspends RPC reads and writes until a live session is revalidated', async () => {
    const call = vi.fn().mockResolvedValueOnce({ ubus_rpc_session: 'sid-live', expires: 1800 })
      .mockResolvedValueOnce({ access: true })
      .mockResolvedValueOnce({ ok: true })
    const client = new ApiClient({ kind: 'router', call })
    await client.login('root', 'secret')
    client.setSuspended(true)
    await expect(client.callRead('system', 'info')).rejects.toMatchObject({ kind: 'network' })
    await expect(client.callWrite('uci', 'set', {})).rejects.toMatchObject({ kind: 'network' })
    expect(call).toHaveBeenCalledTimes(1)
    expect((await client.verifySession()).status).toBe('valid')
    client.setSuspended(false)
    expect(await client.callRead('system', 'info')).toEqual({ ok: true })
    expect(call).toHaveBeenCalledTimes(3)
  })

  it('requires authentication for telemetry and preserves unknown counts', async () => {
    const call = vi.fn().mockResolvedValueOnce({ ubus_rpc_session: 'sid-test', expires: 1800 })
      .mockResolvedValueOnce({ count: 0, max: 65536 })
      .mockResolvedValueOnce({ count: 'bad', max: -1 })
      .mockResolvedValueOnce({ available: true, text: '<script>not markup</script>' })
    const client = new ApiClient({ kind: 'router', call })
    const api = createApiModules(client)
    await expect(api.telemetry.connectionCounts()).rejects.toMatchObject({ kind: 'auth' })
    expect(call).not.toHaveBeenCalled()
    await client.login('root', 'secret')
    expect(await api.telemetry.connectionCounts()).toEqual({ count: 0, max: 65536 })
    expect(await api.telemetry.connectionCounts()).toEqual({ count: null, max: null })
    expect(await api.telemetry.systemLogs()).toEqual({ available: true, text: '<script>not markup</script>' })
    client.setSuspended(true)
    await expect(api.telemetry.systemLogs()).rejects.toMatchObject({ kind: 'network' })
    expect(call).toHaveBeenCalledTimes(4)
  })

  it('parses JSON-RPC envelopes and ubus status codes accurately', () => {
    expect(parseReply({ result: [0, { a: 1 }] }, 't.m')).toEqual({ a: 1 })
    expect(parseReply({ result: [0] }, 't.m')).toEqual({})
    expect(() => parseReply({ error: { code: -32601, message: 'Method not found' } }, 't.m')).toThrow(ApiError)
    expect(() => parseReply({ result: [3] }, 't.m')).toThrow(ApiError)
    expect(() => parseReply('bad-payload', 't.m')).toThrow(ApiError)
  })
})
