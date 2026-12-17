import { reactive } from 'vue'
import type { PwaUpdateState } from '@/types/models'
import { api } from '@/api'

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
  pendingVersion: null,
  canInstall: false,
})

let swRegistration: ServiceWorkerRegistration | null = null
let waitingWorker: ServiceWorker | null = null
let deferredInstall: BeforeInstallPromptEvent | null = null
let isReloading = false
let checking: Promise<boolean> | null = null
let lastBackgroundCheck = 0
let backgroundRegistered = false

async function fetchRouterStaticVersion(): Promise<string | null> {
  const controller=new AbortController()
  const timer=setTimeout(()=>controller.abort(),4000)
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}version.json`, { cache: 'no-store', credentials: 'same-origin', signal:controller.signal })
    if (!res.ok) return null
    const data = (await res.json()) as { version?: string }
    return typeof data.version === 'string' ? data.version : null
  } catch {
    return null
  } finally {clearTimeout(timer)}
}

async function checkNow(): Promise<boolean> {
  const remoteVer = await fetchRouterStaticVersion()
  if (remoteVer && remoteVer !== __APP_VERSION__) {
    pwaState.pendingVersion = remoteVer
  }
  if (swRegistration) {
    try {
      await swRegistration.update()
      if (swRegistration.waiting) {
        waitingWorker = swRegistration.waiting
        pwaState.updateReady = true
        return true
      }
    } catch {
      /* offline or unreachable */
    }
  }
  return pwaState.updateReady
}

export function checkForPwaUpdate():Promise<boolean>{
  if(checking)return checking
  if(!navigator.onLine||!swRegistration)return Promise.resolve(pwaState.updateReady)
  checking=checkNow().finally(()=>{checking=null})
  return checking
}
function backgroundCheck():void{
  if(document.hidden||!navigator.onLine||!swRegistration||api.transaction.hasUnresolved()||Date.now()-lastBackgroundCheck<300000)return
  lastBackgroundCheck=Date.now()
  void checkForPwaUpdate()
}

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
  if (import.meta.env.DEV) return

  if (window.location.pathname !== '/') return
  const swUrl = '/mywrt-sw.js'
  const scope = '/'

  // Avoid replacing an unrelated root worker; remove only the known MyWrt legacy registration.
  navigator.serviceWorker.getRegistrations()
    .then(async (registrations) => {
      for (const reg of registrations) {
        const path = new URL(reg.scope).pathname
        const worker = reg.active || reg.waiting || reg.installing
        if (!worker) continue
        const script = new URL(worker.scriptURL).pathname
        if (path === '/mywrt/' && script === '/mywrt/sw.js') await reg.unregister()
        if (path === '/' && script !== swUrl) throw new Error('Another app owns the root service worker')
      }
      return navigator.serviceWorker.register(swUrl, { scope, updateViaCache: 'none' })
    })
    .then((reg) => {
      swRegistration = reg
      pwaState.registered = true
      if(!backgroundRegistered){backgroundRegistered=true;window.addEventListener('online',backgroundCheck);document.addEventListener('visibilitychange',backgroundCheck);setInterval(backgroundCheck,300000)}
      // Registration already checks the worker. Future foreground/reconnect checks
      // stage updates in the background without forcing a reload of live forms.
      lastBackgroundCheck=Date.now()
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
              waitingWorker = worker
              pwaState.updateReady = true
              void fetchRouterStaticVersion().then((v) => {
                if (v) pwaState.pendingVersion = v
              })
            }
          } else if (worker.state === 'redundant') {
            pwaState.installing = false
          }
        })
      })

      let previousController=navigator.serviceWorker.controller
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        const initial=!previousController;previousController=navigator.serviceWorker.controller
        if(initial)return
        if (isReloading) return
        // Initial control or another tab's activation must not interrupt
        // an in-flight form, login or native rollback confirmation.
        if (api.transaction.hasUnresolved() || document.activeElement?.matches('input, textarea, select, [contenteditable=true]') || document.querySelector('.modal-backdrop')) {
          pwaState.updateReady = true
          return
        }
        isReloading = true
        window.location.reload()
      })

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

export function applyPwaUpdate(): void {
  if (api.transaction.hasUnresolved()) return
  if (waitingWorker && waitingWorker.state === 'installed') {
    waitingWorker.postMessage({ type: 'SKIP_WAITING' })
  } else if (pwaState.pendingVersion || pwaState.updateReady) {
    window.location.reload()
  }
}

export async function promptPwaInstall(): Promise<boolean> {
  if (!deferredInstall) return false
  await deferredInstall.prompt()
  const choice = await deferredInstall.userChoice
  deferredInstall = null
  pwaState.canInstall = false
  return choice.outcome === 'accepted'
}
