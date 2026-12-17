import { defineStore } from 'pinia'
import { ref } from 'vue'
import type { ClientDevice } from '@/types/models'

export type ModalState =
  | { kind: 'none' }
  | { kind: 'feature'; featureId: string; fromSearch: boolean }
  | { kind: 'device'; device: ClientDevice }
  | { kind: 'application'; id: string }
  | { kind: 'messages' }
  | { kind: 'account' }

export const useUiStore = defineStore('ui', () => {
  const toastMessage = ref('')
  const toastVisible = ref(false)
  const modal = ref<ModalState>({ kind: 'none' })
  const featureSearch = ref('')

  let toastTimer: ReturnType<typeof setTimeout> | null = null

  function showToast(text: string, durationMs = 2300): void {
    toastMessage.value = text
    toastVisible.value = true
    if (toastTimer) clearTimeout(toastTimer)
    toastTimer = setTimeout(() => {
      toastVisible.value = false
    }, durationMs)
  }

  function openFeature(featureId: string, fromSearch = false): void {
    modal.value = { kind: 'feature', featureId, fromSearch }
  }

  function openDevice(device: ClientDevice): void {
    modal.value = { kind: 'device', device }
  }

  function openApplication(id:string):void { modal.value={kind:'application',id} }

  function openMessages(): void {
    modal.value = { kind: 'messages' }
  }

  function openAccount(): void {
    modal.value = { kind: 'account' }
  }

  function closeModal(): void {
    modal.value = { kind: 'none' }
  }

  return {
    toastMessage,
    toastVisible,
    modal,
    featureSearch,
    showToast,
    openFeature,
    openDevice,
    openApplication,
    openMessages,
    openAccount,
    closeModal,
  }
})
