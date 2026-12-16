import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './App.vue'
import { createAppRouter } from './router'
import { initPwa } from './pwa/register'
import './styles/prototype.css'
import './styles/app.css'

// A static shell file is a resource, not a second user-facing management URL.
if (import.meta.env.PROD && window.location.pathname !== '/') {
  window.location.replace('/' + window.location.hash)
} else {
  mountApp()
}

function mountApp(): void {
  const app = createApp(App)
  app.use(createPinia())
  app.use(createAppRouter())
  app.mount('#app')

  initPwa()
}
