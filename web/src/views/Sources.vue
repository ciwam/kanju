<template>
  <div class="page">
    <!-- Theme Toggle -->
    <div class="theme-section">
      <span class="theme-label">深色模式</span>
      <label class="switch">
        <input type="checkbox" :checked="isDark" @change="toggleTheme" />
        <span class="slider"></span>
      </label>
    </div>

    <div class="source-actions">
      <button @click="showImport">导入站源</button>
      <button @click="exportSources">导出站源</button>
    </div>

    <div class="source-select">
      <select v-model="selectedSource">
        <option value="">全部站源</option>
        <option v-for="s in sources" :key="s.base_url" :value="s.name">
          {{ s.name || s.base_url }}
        </option>
      </select>
    </div>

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
      <div v-if="!sources.length" class="empty-tip">暂无站源，请导入站源JSON</div>
    </template>

    <!-- Import Modal -->
    <div v-if="showModal" class="modal-overlay" @click.self="showModal = false">
      <div class="modal">
        <h3>导入站源</h3>
        <textarea
          v-model="importJson"
          placeholder='粘贴站源JSON数据...&#10;&#10;支持格式:&#10;1. 单个站源对象 {...}&#10;2. 站源数组 [{...}, {...}]'
        ></textarea>
        <div class="modal-buttons">
          <button class="btn-cancel" @click="showModal = false">取消</button>
          <button class="btn-confirm" @click="doImport">导入</button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted, inject } from 'vue'
import { api } from '../api'

const sources = ref([])
const loading = ref(false)
const showModal = ref(false)
const importJson = ref('')
const selectedSource = inject('selectedSource', ref(''))
const isDark = ref(document.documentElement.dataset.theme === 'dark')

function toggleTheme() {
  isDark.value = !isDark.value
  const theme = isDark.value ? 'dark' : 'light'
  document.documentElement.dataset.theme = theme
  localStorage.setItem('theme', theme)
}

onMounted(async () => {
  loading.value = true
  try {
    const data = await api.getSources()
    sources.value = data.isSuccess ? (data.data || []) : []
  } catch {}
  loading.value = false
})

function showImport() {
  importJson.value = ''
  showModal.value = true
}

async function doImport() {
  if (!importJson.value.trim()) return
  try {
    let list = JSON.parse(importJson.value)
    if (!Array.isArray(list)) list = [list]
    await api.batchSaveSources(list)
    showModal.value = false
    alert(`成功导入 ${list.length} 个站源`)
    const data = await api.getSources()
    sources.value = data.isSuccess ? (data.data || []) : []
  } catch (e) {
    alert('导入失败: ' + e.message)
  }
}

function exportSources() {
  if (!sources.value.length) {
    alert('暂无站源可导出')
    return
  }
  const blob = new Blob([JSON.stringify(sources.value, null, 2)], { type: 'application/json' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `tita_sources_${Date.now()}.json`
  a.click()
}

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
.theme-section {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 0;
  margin-bottom: 12px;
  border-bottom: 1px solid var(--border);
}
.theme-label {
  font-size: 15px;
  font-weight: 500;
}
.switch {
  position: relative;
  display: inline-block;
  width: 48px;
  height: 26px;
}
.switch input {
  opacity: 0;
  width: 0;
  height: 0;
}
.slider {
  position: absolute;
  cursor: pointer;
  inset: 0;
  background: var(--bg3);
  border-radius: 26px;
  transition: background 0.3s;
}
.slider::before {
  content: '';
  position: absolute;
  height: 20px;
  width: 20px;
  left: 3px;
  bottom: 3px;
  background: white;
  border-radius: 50%;
  transition: transform 0.3s;
}
.switch input:checked + .slider {
  background: var(--accent);
}
.switch input:checked + .slider::before {
  transform: translateX(22px);
}
.source-actions {
  display: flex;
  gap: 8px;
  margin-bottom: 12px;
}
.source-actions button {
  flex: 1;
  padding: 10px;
  border-radius: 8px;
  border: none;
  background: var(--bg3);
  color: white;
  font-size: 14px;
  cursor: pointer;
}
.source-select {
  margin-bottom: 12px;
}
.source-select select {
  width: 100%;
  padding: 8px 12px;
  border-radius: 8px;
  border: 1px solid var(--border);
  background: var(--bg2);
  color: var(--text);
  font-size: 14px;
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
