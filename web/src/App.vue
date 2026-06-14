<template>
  <div id="app">
    <!-- Bilibili-style header -->
    <header class="header">
      <div class="header-inner">
        <div class="header-left">
          <div class="logo" @click="$router.push('/')">
            <span class="logo-icon">T</span>
            <span class="logo-text">Tita</span>
          </div>
          <nav class="nav-links">
            <router-link to="/" class="nav-link" :class="{ active: $route.path === '/' }">首页</router-link>
            <router-link to="/live" class="nav-link" :class="{ active: $route.path === '/live' }">直播</router-link>
            <router-link to="/history" class="nav-link" :class="{ active: $route.path === '/history' }">历史</router-link>
            <router-link to="/favorites" class="nav-link" :class="{ active: $route.path === '/favorites' }">收藏</router-link>
          </nav>
        </div>

        <div class="header-center">
          <div class="search-box">
            <svg class="search-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
              <circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35"/>
            </svg>
            <input
              v-model="searchWord"
              type="text"
              placeholder="搜索影片..."
              @keypress.enter="doSearch"
            />
          </div>
        </div>

        <div class="header-right">
          <button class="theme-btn" @click="toggleTheme" :title="isDark ? '切换亮色' : '切换暗色'">
            <svg v-if="isDark" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z"/>
            </svg>
            <svg v-else width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <circle cx="12" cy="12" r="5"/><path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42"/>
            </svg>
          </button>
          <router-link to="/sources" class="settings-link">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 010 2.83 2 2 0 01-2.83 0l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83-2.83l.06-.06A1.65 1.65 0 004.68 15a1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 012.83-2.83l.06.06A1.65 1.65 0 009 4.68a1.65 1.65 0 001-1.51V3a2 2 0 014 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 2.83l-.06.06A1.65 1.65 0 0019.4 9a1.65 1.65 0 001.51 1H21a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1z"/>
            </svg>
          </router-link>
        </div>
      </div>
    </header>

    <main class="main">
      <router-view v-slot="{ Component }">
        <keep-alive include="Home">
          <component :is="Component" />
        </keep-alive>
      </router-view>
    </main>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue'
import { useRouter } from 'vue-router'

const router = useRouter()
const searchWord = ref('')
const isDark = ref(document.documentElement.dataset.theme === 'dark')

onMounted(() => {
  // Sync if main.js already set it
  isDark.value = document.documentElement.dataset.theme === 'dark'
})

function toggleTheme() {
  isDark.value = !isDark.value
  localStorage.setItem('theme', isDark.value ? 'dark' : 'light')
  document.documentElement.dataset.theme = isDark.value ? 'dark' : 'light'
}

function doSearch() {
  if (!searchWord.value.trim()) return
  router.push({ name: 'Search', query: { q: searchWord.value.trim() } })
  searchWord.value = ''
}

</script>

<style scoped>
.header {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  z-index: 100;
  background: var(--bg2);
  border-bottom: 1px solid var(--border);
  height: var(--header-h);
  display: flex;
  align-items: center;
  box-shadow: 0 1px 4px rgba(0,0,0,0.04);
}
.header-inner {
  max-width: var(--max-w);
  width: 100%;
  margin: 0 auto;
  padding: 0 16px;
  display: flex;
  align-items: center;
  gap: 20px;
  height: 100%;
}

/* Left: Logo + Nav */
.header-left {
  display: flex;
  align-items: center;
  gap: 28px;
  flex-shrink: 0;
}
.logo {
  display: flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
  flex-shrink: 0;
}
.logo-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  background: var(--accent);
  color: #fff;
  font-size: 18px;
  font-weight: 800;
  border-radius: 6px;
}
.logo-text {
  font-size: 18px;
  font-weight: 700;
  color: var(--text);
}
.nav-links {
  display: flex;
  align-items: center;
  gap: 4px;
}
.nav-link {
  padding: 6px 14px;
  font-size: 14px;
  color: var(--text2);
  text-decoration: none;
  border-radius: 6px;
  transition: all 0.2s;
  white-space: nowrap;
}
.nav-link:hover {
  color: var(--accent);
  background: var(--bg3);
}
.nav-link.active {
  color: var(--accent);
  font-weight: 600;
}

/* Center: Search */
.header-center {
  flex: 1;
  min-width: 0;
  max-width: 400px;
}
.search-box {
  display: flex;
  align-items: center;
  background: var(--bg3);
  border: 1px solid transparent;
  border-radius: 20px;
  padding: 7px 16px;
  gap: 8px;
  transition: all 0.25s;
}
.search-box:focus-within {
  border-color: var(--accent);
  background: var(--bg2);
  box-shadow: 0 0 0 2px rgba(251,114,153,0.1);
}
.search-icon {
  flex-shrink: 0;
  color: var(--text2);
}
.search-box input {
  flex: 1;
  border: none;
  background: transparent;
  color: var(--text);
  font-size: 13px;
  outline: none;
  min-width: 0;
}
.search-box input::placeholder {
  color: var(--text3);
}

/* Right: Actions */
.header-right {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}
.theme-btn, .settings-link {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  border: none;
  background: transparent;
  color: var(--text2);
  cursor: pointer;
  transition: all 0.2s;
  text-decoration: none;
}
.theme-btn:hover, .settings-link:hover {
  background: var(--bg3);
  color: var(--accent);
}
</style>
