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

    <div v-if="loading" class="loading">搜索中...</div>
    <div v-else-if="results.length" class="video-grid">
      <VideoCard
        v-for="(item, i) in results"
        :key="i"
        :title="item.title"
        :cover="item.cover"
        @click="openDetail(item)"
      />
    </div>
    <div v-else-if="searched" class="empty-tip">未找到相关视频</div>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { api } from '../api'
import VideoCard from '../components/VideoCard.vue'

const route = useRoute()
const router = useRouter()
const keyword = ref('')
const results = ref([])
const loading = ref(false)
const searched = ref(false)

onMounted(() => {
  if (route.query.q) {
    keyword.value = route.query.q
    doSearch()
  }
})

async function doSearch() {
  if (!keyword.value.trim()) return
  loading.value = true
  searched.value = true
  try {
    const data = await api.search(keyword.value.trim())
    results.value = data.isSuccess ? (data.data || []) : []
  } catch {
    results.value = []
  }
  loading.value = false
}

function openDetail(item) {
  router.push({ name: 'Detail', query: { url: item.url, title: item.title } })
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
.video-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
  gap: 12px;
}

/* Mobile */
@media (max-width: 768px) {
  .search-box {
    padding: 6px 0;
    top: 0;
  }
  .search-box input {
    padding: 8px 12px;
    font-size: 14px;
  }
  .search-box button {
    padding: 8px 16px;
    font-size: 14px;
  }
  .video-grid {
    grid-template-columns: repeat(2, 1fr);
    gap: 10px;
  }
}
</style>
