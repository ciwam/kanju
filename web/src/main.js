import { createApp } from 'vue'
import App from './App.vue'
import router from './router'
import './style.css'

// Apply saved theme on startup (before Vue mount to avoid flash)
const saved = localStorage.getItem('theme')
const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches
const isDark = saved === 'dark' || (!saved && prefersDark)
document.documentElement.dataset.theme = isDark ? 'dark' : 'light'

createApp(App).use(router).mount('#app')
