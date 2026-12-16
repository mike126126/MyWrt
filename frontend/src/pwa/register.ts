import { reactive } from 'vue'
import type { PwaUpdateState } from '@/types/models'

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

export const pwaState = reactive<PwaUpdateState>({
  supported: false,
  secureContext: typeof window !== 'undefined' ? Boolean(window.isSecureContext) : false,
  registered: false,
  updateReady: false,
  installing: false,
  swVersion: null,
  canInstall: false,
})

let waitingWorker: ServiceWorker | null = null
let deferredInstall: BeforeInstallPromptEvent | null = null
let isReloading = false

export function initPwa(): void {
  if (typeof window === 'undefined') return
  pwaState.secureContext = Boolean(window.isSecureContext)
  pwaState.supported = 'serviceWorker' in navigator && pwaState.secureContext

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault()
    deferredInstall = e as BeforeInstallPromptEvent
    pwaState.canInstall = true
  })

  window.addEventListener('appinstalled', () => {
    deferredInstall = null
    pwaState.canInstall = false
  })

  if (!pwaState.supported) return
  // Never register SW during mock dev server (no emitted sw.js).
  if (import.meta.env.DEV) return

  const swUrl = new URL('./sw.js', window.location.href).pathname
  const scope = new URL('./', window.location.href).pathname

  navigator.serviceWorker
    .register(swUrl, { scope, updateViaCache: 'none' })
    .then((reg) => {
      pwaState.registered = true
      if (reg.waiting) {
        waitingWorker = reg.waiting
        pwaState.updateReady = true
      }

      reg.addEventListener('updatefound', () => {
        const worker = reg.installing
        if (!worker) return
        pwaState.installing = true
        worker.addEventListener('statechange', () => {
          if (worker.state === 'installed') {
            pwaState.installing = false
            if (navigator.serviceWorker.controller) {
              // New version is downloaded and verified; wait for safe activation.
              waitingWorker = worker
              pwaState.updateReady = true
            }
          } else if (worker.state === 'redundant') {
            pwaState.installing = false
          }
        })
      })

      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (isReloading) return
        isReloading = true
        window.location.reload()
      })

      // Query active SW version via MessageChannel
      const active = reg.active
      if (active) {
        const ch = new MessageChannel()
        ch.port1.onmessage = (ev) => {
          if (ev.data?.version) pwaState.swVersion = String(ev.data.version)
        }
        active.postMessage({ type: 'GET_VERSION' }, [ch.port2])
      }
    })
    .catch(() => {
      pwaState.registered = false
    })
}

/**
 * Activate a downloaded Service Worker update only when explicitly triggered
 * by the user (or at a safe idle boundary — never while editing a form).
 */
export function applyPwaUpdate(): void {
  if (!waitingWorker) return
  waitingWorker.postMessage({ type: 'SKIP_WAITING' })
}

export async function promptPwaInstall(): Promise<boolean> {
  if (!deferredInstall) return false
  await deferredInstall.prompt()
  const choice = await deferredInstall.userChoice
  deferredInstall = null
  pwaState.canInstall = false
  return choice.outcome === 'accepted'
}
