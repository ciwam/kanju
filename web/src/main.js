import { createApp } from 'vue'
import App from './App.vue'
import router from './router'
import './style.css'

// Apply saved theme on startup
const saved = localStorage.getItem('theme')
if (saved === 'dark') {
  document.documentElement.dataset.theme = 'dark'
} else {
  // Default light
  document.documentElement.dataset.theme = 'light'
}

createApp(App).use(router).mount('#app')
