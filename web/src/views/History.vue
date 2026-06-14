<template>
  <div class="page">
    <div v-if="loading" class="loading">加载中...</div>
    <template v-else-if="list.length">
      <div
        v-for="h in list"
        :key="h.id"
        class="history-item"
        @click="play(h)"
      >
        <img v-if="h.cover" :src="h.cover" @error="e => e.target.style.display='none'" />
        <div class="history-info">
          <div class="history-title">{{ h.title }}</div>
          <div class="history-ep">{{ h.episode_title }}</div>
          <div class="history-time">{{ formatTime(h.created_at) }}</div>
        </div>
      </div>
    </template>
    <div v-else class="empty-tip">暂无播放历史</div>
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
    const data = await api.getHistory()
    list.value = data.isSuccess ? (data.data || []) : []
  } catch {}
  loading.value = false
})

function play(h) {
  router.push({
    name: 'Player',
    query: { url: h.play_url, title: h.episode_title, videoTitle: h.title, sourceUrl: h.source_url }
  })
}

function formatTime(ts) {
  if (!ts) return ''
  const d = new Date(ts)
  const diff = Date.now() - d
  if (diff < 60000) return '刚刚'
  if (diff < 3600000) return Math.floor(diff / 60000) + '分钟前'
  if (diff < 86400000) return Math.floor(diff / 3600000) + '小时前'
  return d.toLocaleDateString()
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
.history-time { font-size: 11px; color: var(--text2); margin-top: 8px; }
</style>
