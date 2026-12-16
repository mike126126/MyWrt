import { ApiClient } from './client'
import { createApiModules } from './modules'
import { createRpcTransport } from './transport'
import { createMockTransport } from './mock/transport'

/**
 * Compile-time isolation between production router mode and development mock mode.
 *
 * Vite replaces `import.meta.env.MODE` with a string literal during build, so in
 * `npm run build` (MODE === 'production') Rollup completely tree-shakes
 * `src/api/mock/transport.ts` out of the bundle.
 */
export const IS_MOCK_MODE = import.meta.env.MODE === 'mock'

export const apiClient = new ApiClient(
  IS_MOCK_MODE ? createMockTransport() : createRpcTransport('/ubus'),
)

export const api = createApiModules(apiClient)
