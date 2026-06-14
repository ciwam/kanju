<template>
  <div class="page">
    <div v-if="loading" class="loading">加载中...</div>
    <template v-else-if="list.length">
      <div
        v-for="f in list"
        :key="f.id"
        class="history-item"
        @click="openDetail(f)"
      >
        <img v-if="f.cover" :src="proxyCover(f.cover)" @error="e => e.target.style.display='none'" />
        <div class="history-info">
          <div class="history-title">{{ f.title }}</div>
          <div class="history-ep">{{ f.sourceName }}</div>
        </div>
      </div>
    </template>
    <div v-else class="empty-tip">暂无收藏</div>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { api } from '../api'

const router = useRouter()
const list = ref([])
const loading = ref(false)

onMounted(async () => {
  loading.value = true
  try {
    const data = await api.getFavorites()
    list.value = data.isSuccess ? (data.data || []) : []
  } catch {}
  loading.value = false
})

function openDetail(f) {
  // Douban subject URL → SubjectDetail page; otherwise → Detail page
  const doubanId = f.detailUrl?.match(/subject\/(\d+)/)?.[1]
  if (doubanId) {
    router.push({ name: 'SubjectDetail', params: { id: doubanId }, query: { cover: f.cover } })
  } else {
    router.push({ name: 'Detail', query: { url: f.detailUrl, title: f.title } })
  }
}

function proxyCover(url) {
  if (!url) return ''
  return url.startsWith('http')
    ? `/api/proxy/image?url=${encodeURIComponent(url)}`
    : url
}
</script>

<style scoped>
.history-item {
  display: flex;
  gap: 10px;
  padding: 10px;
  margin-bottom: 8px;
  background: var(--card);
  border-radius: 8px;
  cursor: pointer;
}
.history-item img {
  width: 60px;
  height: 80px;
  object-fit: cover;
  border-radius: 4px;
  background: var(--bg3);
}
.history-info { flex: 1; }
.history-title { font-size: 14px; font-weight: 500; }
.history-ep { font-size: 12px; color: var(--text2); margin-top: 4px; }

/* Mobile */
@media (max-width: 768px) {
  .history-item {
    padding: 8px;
    margin-bottom: 6px;
  }
  .history-item img {
    width: 50px;
    height: 68px;
  }
  .history-title {
    font-size: 13px;
  }
}
</style>
