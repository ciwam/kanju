<template>
  <div id="app">
    <header class="header">
      <div class="header-left" @click="$router.push('/')">
        <span class="app-name">Tita</span>
      </div>
      <div class="header-center">
        <div class="header-search">
          <svg class="search-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35"/>
          </svg>
          <input
            v-model="searchWord"
            type="text"
            placeholder="搜索视频..."
            @keypress.enter="doSearch"
          />
        </div>
      </div>
      <div class="header-right">
        <svg class="header-action" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" @click="$router.push('/history')">
          <circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>
        </svg>
        <svg class="header-action" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" @click="toggleTheme">
          <path d="M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z"/>
        </svg>
      </div>
    </header>

    <main class="main">
      <router-view v-slot="{ Component }">
        <keep-alive include="Home">
          <component :is="Component" />
        </keep-alive>
      </router-view>
    </main>

    <nav class="bottom-nav" v-if="showNav">
      <div class="nav-item" :class="{ active: $route.name === 'Home' }" @click="$router.push('/')">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2z"/>
          <polyline points="9 22 9 12 15 12 15 22"/>
        </svg>
        <span>首页</span>
      </div>
      <div class="nav-item" :class="{ active: $route.name === 'Live' }" @click="$router.push('/live')">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <rect x="2" y="7" width="20" height="15" rx="2" ry="2"/>
          <polyline points="17 2 12 7 7 2"/>
        </svg>
        <span>直播</span>
      </div>
      <div class="nav-item" :class="{ active: $route.name === 'Favorites' }" @click="$router.push('/favorites')">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M20.84 4.61a5.5 5.5 0 00-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 00-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 000-7.78z"/>
        </svg>
        <span>收藏</span>
      </div>
      <div class="nav-item" :class="{ active: $route.name === 'Sources' }" @click="$router.push('/sources')">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <circle cx="12" cy="12" r="3"/>
          <path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 010 2.83 2 2 0 01-2.83 0l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-2 2 2 2 0 01-2-2v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83 0 2 2 0 010-2.83l.06-.06A1.65 1.65 0 004.68 15a1.65 1.65 0 00-1.51-1H3a2 2 0 01-2-2 2 2 0 012-2h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 010-2.83 2 2 0 012.83 0l.06.06A1.65 1.65 0 009 4.68a1.65 1.65 0 001-1.51V3a2 2 0 012-2 2 2 0 012 2v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 0 2 2 0 010 2.83l-.06.06A1.65 1.65 0 0019.32 9a1.65 1.65 0 001.51 1H21a2 2 0 012 2 2 2 0 01-2 2h-.09a1.65 1.65 0 00-1.51 1z"/>
        </svg>
        <span>设置</span>
      </div>
    </nav>
  </div>
</template>

<script setup>
import { ref, computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'

const route = useRoute()
const router = useRouter()
const searchWord = ref('')

const showNav = computed(() => ['Home', 'Live', 'Favorites', 'Sources'].includes(route.name))

function doSearch() {
  if (!searchWord.value.trim()) return
  router.push({ name: 'Search', query: { q: searchWord.value.trim() } })
}

function toggleTheme() {
  const isDark = document.documentElement.dataset.theme !== 'dark'
  const theme = isDark ? 'dark' : 'light'
  document.documentElement.dataset.theme = theme
  localStorage.setItem('theme', theme)
}
</script>

<style scoped>
.header {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  z-index: 100;
  display: flex;
  align-items: center;
  padding: 8px 16px;
  background: var(--bg2);
  border-bottom: 1px solid var(--border);
  gap: 12px;
}
.header-left {
  flex-shrink: 0;
  cursor: pointer;
}
.app-name {
  font-size: 20px;
  font-weight: 700;
  color: var(--accent);
}
.header-center {
  flex: 1;
  min-width: 0;
}
.header-search {
  display: flex;
  align-items: center;
  background: var(--bg);
  border: 1px solid var(--border);
  border-radius: 20px;
  padding: 6px 14px;
  gap: 6px;
  transition: border-color 0.2s;
}
.header-search:focus-within {
  border-color: var(--accent);
}
.search-icon {
  flex-shrink: 0;
  color: var(--text2);
}
.header-search input {
  flex: 1;
  border: none;
  background: transparent;
  color: var(--text);
  font-size: 14px;
  outline: none;
  min-width: 0;
}
.header-right {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-shrink: 0;
}
.header-action {
  color: var(--text2);
  cursor: pointer;
  transition: color 0.2s;
}
.header-action:hover {
  color: var(--accent);
}
</style>
