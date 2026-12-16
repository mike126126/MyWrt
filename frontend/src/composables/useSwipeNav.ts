import { onBeforeUnmount, onMounted, ref, type Ref } from 'vue'

export interface SwipeNavOptions {
  viewportRef: Ref<HTMLElement | null>
  mainRef: Ref<HTMLElement | null>
  navRef: Ref<HTMLElement | null>
  pageCount: number
  getCurrentIndex: () => number
  isBlocked: () => boolean
  onNavigate: (targetIndex: number) => void
}

interface DragState {
  id: number
  x: number
  y: number
  last: number
  time: number
  v: number
  width: number
  active: boolean
  settling: boolean
  dir: number
  target: number
  commit: boolean
  timer: ReturnType<typeof setTimeout> | null
}

/**
 * Faithfully preserves the confirmed mobile swipe interaction from
 * `prototype/v0.1/navigation.js`:
 *  - Horizontal drag follows finger with real-time adjacent preview pane
 *  - Bottom pill indicator tracks finger progress smoothly
 *  - Wrap-around between first and last tab
 *  - Fast fling & distance threshold commit, cancel/rebound otherwise
 *  - Vertical scroll vs horizontal swipe disambiguation (1.4x ratio)
 *  - Ignores inputs, selects, buttons (except .device/.action), charts (.plot), and open dialogs
 */
export function useSwipeNav(opts: SwipeNavOptions) {
  const previewIndex = ref<number | null>(null)
  const previewOffsetPx = ref(0)
  const mainOffsetPx = ref(0)
  const isAnimating = ref(false)
  const indicatorIndex = ref(opts.getCurrentIndex())
  const indicatorFollow = ref(false)

  let drag: DragState | null = null
  let blockUntil = 0
  let mobileQuery: MediaQueryList | null = null

  function setIndicator(index: number, follow = false): void {
    indicatorFollow.value = follow
    indicatorIndex.value = index
    const nav = opts.navRef.value
    if (nav) {
      nav.classList.toggle('follow', follow)
      nav.style.setProperty('--index', String(index))
    }
  }

  function syncIndicator(index: number): void {
    setIndicator(index, false)
  }

  function clearDrag(): void {
    if (drag?.timer) clearTimeout(drag.timer)
    drag = null
    previewIndex.value = null
    mainOffsetPx.value = 0
    previewOffsetPx.value = 0
    isAnimating.value = false
    setIndicator(opts.getCurrentIndex(), false)
  }

  function complete(): void {
    const target = drag?.commit ? drag.target : null
    clearDrag()
    if (target !== null) opts.onNavigate(target)
  }

  function move(g: DragState, dx: number): void {
    const dir = Math.sign(dx) || g.dir
    if (!dir) return
    const page = opts.getCurrentIndex()
    if (dir !== g.dir) {
      g.dir = dir
      g.target = (page - dir + opts.pageCount) % opts.pageCount
      previewIndex.value = g.target
    }
    const x = Math.max(-g.width, Math.min(g.width, dx))
    mainOffsetPx.value = x
    previewOffsetPx.value = x - dir * g.width
    const progress = g.width > 0 ? Math.abs(x) / g.width : 0
    setIndicator(page + (g.target - page) * progress, !g.settling)
  }

  function onPointerDown(e: PointerEvent): void {
    if (!e.isPrimary) {
      clearDrag()
      return
    }
    if (drag?.settling) complete()
    else clearDrag()
    blockUntil = 0

    const main = opts.mainRef.value
    const viewport = opts.viewportRef.value
    const target = e.target as HTMLElement | null
    if (
      !mobileQuery?.matches ||
      opts.isBlocked() ||
      !main ||
      !viewport ||
      !target ||
      !main.contains(target) ||
      e.button !== 0 ||
      target.closest(
        'input,select,textarea,label,a,[contenteditable],button:not(.device):not(.action),.plot',
      )
    ) {
      return
    }

    drag = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      last: e.clientX,
      time: performance.now(),
      v: 0,
      width: viewport.clientWidth || window.innerWidth,
      active: false,
      settling: false,
      dir: 0,
      target: opts.getCurrentIndex(),
      commit: false,
      timer: null,
    }
  }

  function onPointerMove(e: PointerEvent): void {
    const g = drag
    if (!g || g.id !== e.pointerId || g.settling) return
    const dx = e.clientX - g.x
    const ax = Math.abs(dx)
    const ay = Math.abs(e.clientY - g.y)
    if (!g.active) {
      if (Math.max(ax, ay) < 12) return
      if (ax <= ay * 1.4) {
        if (ay > ax * 1.4 || Math.max(ax, ay) > 30) clearDrag()
        return
      }
      g.active = true
      const vp = opts.viewportRef.value
      if (vp && (vp.hasPointerCapture(e.pointerId) || e.isTrusted)) {
        try {
          vp.setPointerCapture(e.pointerId)
        } catch {
          /* ignore synthetic pointer capture errors */
        }
      }
    }
    const now = performance.now()
    if (now > g.time) g.v = (e.clientX - g.last) / (now - g.time)
    g.last = e.clientX
    g.time = now
    move(g, dx)
    if (e.cancelable) e.preventDefault()
  }

  function onPointerUp(e: PointerEvent): void {
    const g = drag
    if (!g || g.id !== e.pointerId || g.settling) return
    if (!g.active || opts.isBlocked()) {
      clearDrag()
      return
    }
    const dx = e.clientX - g.x
    const d = Math.abs(dx)
    move(g, dx)
    const fast =
      performance.now() - g.time < 100 && Math.sign(g.v) === Math.sign(dx) && Math.abs(g.v) > 0.45
    g.commit =
      d > Math.abs(e.clientY - g.y) * 1.2 &&
      (d >= Math.min(88, g.width * 0.28) || (d >= 32 && fast))
    blockUntil = performance.now() + 500
    g.settling = true
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      complete()
      return
    }
    isAnimating.value = true
    move(g, g.commit ? g.dir * g.width : 0)
    g.timer = setTimeout(complete, 225)
  }

  function onClickCapture(e: MouseEvent): void {
    const vp = opts.viewportRef.value
    if (e.detail && performance.now() < blockUntil && vp && e.target instanceof Node && vp.contains(e.target)) {
      e.preventDefault()
      e.stopImmediatePropagation()
    }
  }

  function onPointerCancel(e: PointerEvent): void {
    if (drag?.id === e.pointerId) clearDrag()
  }

  onMounted(() => {
    mobileQuery = window.matchMedia('(max-width: 760px)')
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('pointermove', onPointerMove, { passive: false })
    document.addEventListener('pointerup', onPointerUp)
    document.addEventListener('pointercancel', onPointerCancel)
    document.addEventListener('click', onClickCapture, true)
    window.addEventListener('blur', clearDrag)
    window.addEventListener('resize', clearDrag)
    syncIndicator(opts.getCurrentIndex())
  })

  onBeforeUnmount(() => {
    clearDrag()
    document.removeEventListener('pointerdown', onPointerDown)
    document.removeEventListener('pointermove', onPointerMove)
    document.removeEventListener('pointerup', onPointerUp)
    document.removeEventListener('pointercancel', onPointerCancel)
    document.removeEventListener('click', onClickCapture, true)
    window.removeEventListener('blur', clearDrag)
    window.removeEventListener('resize', clearDrag)
  })

  return {
    previewIndex,
    mainOffsetPx,
    previewOffsetPx,
    isAnimating,
    indicatorIndex,
    indicatorFollow,
    clearDrag,
    syncIndicator,
  }
}
