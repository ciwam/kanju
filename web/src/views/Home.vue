<template>
  <div class="page">
    <div class="search-box">
      <input
        v-model="keyword"
        type="text"
        placeholder="搜索视频..."
        @keypress.enter="doSearch"
      />
      <button @click="doSearch">搜索</button>
    </div>

    <div class="nav-tabs">
      <button
        v-for="tab in tabs"
        :key="tab.key"
        class="tab-btn"
        :class="{ active: activeTab === tab.key }"
        @click="switchTab(tab.key)"
      >
        {{ tab.label }}
      </button>
    </div>

    <div class="tab-content">
      <Live v-if="activeTab === 'live'" />
      <History v-else-if="activeTab === 'history'" />
      <Favorites v-else-if="activeTab === 'favorites'" />
      <Sources v-else-if="activeTab === 'sources'" />
    </div>
  </div>
</template>

<script setup>
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import Live from './Live.vue'
import History from './History.vue'
import Favorites from './Favorites.vue'
import Sources from './Sources.vue'

const router = useRouter()
const keyword = ref('')
const activeTab = ref('live')

const tabs = [
  { key: 'live', label: '直播' },
  { key: 'history', label: '历史' },
  { key: 'favorites', label: '收藏' },
  { key: 'sources', label: '站源' }
]

function switchTab(key) {
  activeTab.value = key
}

function doSearch() {
  if (!keyword.value.trim()) return
  router.push({ name: 'Search', query: { q: keyword.value.trim() } })
}
</script>

<style scoped>
.search-box {
  display: flex;
  gap: 8px;
  margin-bottom: 12px;
  position: sticky;
  top: 0;
  z-index: 10;
  background: var(--bg);
  padding: 8px 0;
}
.search-box input {
  flex: 1;
  padding: 10px 14px;
  border-radius: 8px;
  border: 1px solid var(--border);
  background: var(--bg2);
  color: var(--text);
  font-size: 15px;
  outline: none;
}
.search-box input:focus { border-color: var(--accent); }
.search-box button {
  padding: 10px 20px;
  border-radius: 8px;
  border: none;
  background: var(--accent);
  color: white;
  font-size: 15px;
  cursor: pointer;
}
.nav-tabs {
  display: flex;
  gap: 8px;
  margin-bottom: 12px;
  overflow-x: auto;
  padding-bottom: 4px;
}
.tab-btn {
  flex-shrink: 0;
  padding: 8px 16px;
  border-radius: 20px;
  border: 1px solid var(--border);
  background: transparent;
  color: var(--text2);
  font-size: 14px;
  cursor: pointer;
  white-space: nowrap;
}
.tab-btn.active {
  background: var(--accent);
  color: white;
  border-color: var(--accent);
}
</style>
