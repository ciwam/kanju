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
            <router-link to="/cctv" class="nav-link" :class="{ active: $route.path === '/cctv' }">CCTV</router-link>
            <router-link to="/history" class="nav-link" :class="{ active: $route.path === '/history' }">历史</router-link>
            <router-link to="/favorites" class="nav-link" :class="{ active: $route.path === '/favorites' }">收藏</router-link>
          </nav>
        </div>

        <div class="header-center">
          <div class="search-box" @click="focusSearch">
            <SearchIcon class="search-icon" :size="16" :strokeWidth="2.5" />
            <input
              ref="searchInput"
              v-model="searchWord"
              type="text"
              placeholder="搜索影片..."
              @keypress.enter="doSearch"
            />
          </div>
        </div>

        <div class="header-right">
          <button class="theme-btn" @click="toggleTheme" :title="isDark ? '切换亮色' : '切换暗色'">
            <MoonIcon v-if="isDark" :size="20" />
            <SunIcon v-else :size="20" />
          </button>
          <router-link to="/settings" class="settings-link tablet-only">
            <SettingsIcon :size="20" />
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

    <!-- Bottom Navigation (Mobile) -->
    <nav class="bottom-nav">
      <div class="bottom-nav-inner">
        <router-link to="/" class="nav-item" :class="{ active: $route.path === '/' }">
          <HomeIcon :size="24" />
          <span>首页</span>
        </router-link>
        <router-link to="/history" class="nav-item" :class="{ active: $route.path === '/history' }">
          <HistoryIcon :size="24" />
          <span>历史</span>
        </router-link>
        <router-link to="/settings" class="nav-item" :class="{ active: $route.path === '/settings' }">
          <SettingsIcon :size="24" />
          <span>我的</span>
        </router-link>
      </div>
    </nav>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { SearchIcon, MoonIcon, SunIcon, SettingsIcon, HomeIcon, HistoryIcon } from './components/icons'

const router = useRouter()
const searchWord = ref('')
const isDark = ref(document.documentElement.dataset.theme === 'dark')
const searchInput = ref(null)

onMounted(() => {
  // Sync if main.js already set it
  isDark.value = document.documentElement.dataset.theme === 'dark'
})

function toggleTheme() {
  isDark.value = !isDark.value
  localStorage.setItem('theme', isDark.value ? 'dark' : 'light')
  document.documentElement.dataset.theme = isDark.value ? 'dark' : 'light'
}

function focusSearch() {
  // On mobile, tapping the search box navigates to search page instead
  if (window.innerWidth <= 768) {
    router.push({ name: 'Search' })
    return
  }
  searchInput.value?.focus()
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

/* ===== Mobile Header Adjustments ===== */
@media (max-width: 768px) {
  .header {
    height: var(--header-h);
  }
  .header-inner {
    padding: 0 12px;
    gap: 10px;
  }
  .header-left {
    gap: 0;
  }
  .nav-links {
    display: none;
  }
  .logo-icon {
    width: 28px;
    height: 28px;
    font-size: 16px;
  }
  .logo-text {
    font-size: 16px;
  }
  .header-center {
    max-width: none;
  }
  .search-box {
    padding: 6px 12px;
    cursor: pointer;
  }
  .search-box input {
    font-size: 13px;
    cursor: pointer;
  }
  .header-right {
    gap: 4px;
  }
  .theme-btn {
    width: 32px;
    height: 32px;
  }
  .theme-btn svg {
    width: 18px;
    height: 18px;
  }
  .tablet-only {
    display: none;
  }
}

/* Tablet: show settings icon */
@media (min-width: 769px) {
  .tablet-only {
    display: inline-flex;
  }
}
</style>
