<template>
  <div class="page settings-page">
    <!-- Tabs -->
    <div class="settings-tabs">
      <span
        v-for="tab in tabs"
        :key="tab.key"
        class="tab-item"
        :class="{ active: activeTab === tab.key }"
        @click="activeTab = tab.key"
      >{{ tab.label }}</span>
    </div>

    <!-- Tab: 站源 -->
    <div v-if="activeTab === 'sources'" class="tab-content">
      <div v-if="loading" class="loading">加载中...</div>
      <template v-else>
        <div
          v-for="s in sources"
          :key="s.base_url"
          class="source-item"
        >
          <div class="source-info">
            <div class="source-name">{{ s.name }}</div>
            <div class="source-url">{{ s.base_url || s.baseUrl }}</div>
          </div>
          <div class="source-btns">
            <button class="btn-del" @click="delSource(s)">删除</button>
          </div>
        </div>
        <div v-if="!sources.length" class="empty-tip">暂无站源</div>
      </template>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue'
import { api } from '../api'

const tabs = [
  { key: 'sources', label: '站源' }
]
const activeTab = ref('sources')

const sources = ref([])
const loading = ref(false)

onMounted(async () => {
  loading.value = true
  try {
    const data = await api.getSources()
    sources.value = data.isSuccess ? (data.data || []) : []
  } catch {}
  loading.value = false
})

async function delSource(s) {
  if (!confirm('确定删除该站源？')) return
  try {
    await api.deleteSource(s.base_url || s.baseUrl)
    sources.value = sources.value.filter(x => (x.base_url || x.baseUrl) !== (s.base_url || s.baseUrl))
  } catch {
    alert('删除失败')
  }
}
</script>

<style scoped>
.settings-page {
  max-width: 800px;
}

/* Tabs */
.settings-tabs {
  display: flex;
  gap: 0;
  border-bottom: 2px solid var(--border);
  margin-bottom: 20px;
}
.tab-item {
  padding: 10px 24px;
  font-size: 15px;
  font-weight: 500;
  color: var(--text2);
  cursor: pointer;
  border-bottom: 2px solid transparent;
  margin-bottom: -2px;
  transition: all 0.2s;
  user-select: none;
}
.tab-item:hover {
  color: var(--text);
}
.tab-item.active {
  color: var(--accent);
  border-bottom-color: var(--accent);
}

.source-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px;
  margin-bottom: 8px;
  background: var(--card);
  border-radius: 8px;
}
.source-info { flex: 1; }
.source-name { font-size: 15px; font-weight: 500; }
.source-url {
  font-size: 12px;
  color: var(--text2);
  margin-top: 2px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.source-btns { display: flex; gap: 8px; }
.source-btns button {
  padding: 6px 12px;
  border-radius: 6px;
  border: none;
  font-size: 12px;
  cursor: pointer;
}
.btn-del { background: #c0392b; color: white; }
</style>
