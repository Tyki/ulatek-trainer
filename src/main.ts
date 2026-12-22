import './assets/main.css'

import { createApp } from 'vue'
import { createPinia } from 'pinia'

import App from './App.vue'
import router from './router'
import { updater } from './update'

const app = createApp(App)

app.use(createPinia())
app.use(router)

app.mount('#app')

// En développement, Vite recharge déjà la page tout seul.
if (import.meta.env.PROD) updater.start()
