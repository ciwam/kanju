import { createRouter, createWebHistory } from 'vue-router'

const routes = [
  { path: '/', name: 'Home', component: () => import('../views/Home.vue') },
  { path: '/search', name: 'Search', component: () => import('../views/Search.vue') },
  { path: '/detail', name: 'Detail', component: () => import('../views/Detail.vue') },
  { path: '/subject/:id', name: 'SubjectDetail', component: () => import('../views/SubjectDetail.vue') },
  { path: '/player', name: 'Player', component: () => import('../views/Player.vue') },
  { path: '/live', name: 'Live', component: () => import('../views/Live.vue') },
  { path: '/cctv', name: 'Cctv', component: () => import('../views/Cctv.vue') },
  { path: '/history', name: 'History', component: () => import('../views/History.vue') },
  { path: '/favorites', name: 'Favorites', component: () => import('../views/Favorites.vue') },
  { path: '/settings', name: 'Settings', component: () => import('../views/Settings.vue') },
  { path: '/sources', redirect: '/settings' }
]

const router = createRouter({
  history: createWebHistory(),
  routes
})

export default router
