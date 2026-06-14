<template>
  <div class="page">
    <div v-if="loading" class="loading">加载中...</div>
    <div v-else-if="detail">
      <div class="detail-header" v-if="detail.cover || title">
        <div class="detail-cover">
          <img v-if="detail.cover" :src="detail.cover" @error="e => e.target.style.display='none'" />
        </div>
        <div class="detail-info">
          <h2>{{ title }}</h2>
          <p v-if="detail.intro">{{ detail.intro }}</p>
        </div>
      </div>

      <div class="detail-actions">
        <button class="btn-secondary" @click="addFavorite">收藏</button>
      </div>

      <div
        v-for="(ch, ci) in detail.channels"
        :key="ci"
        class="channel-section"
      >
        <div class="channel-title">{{ ch.name || '线路' + (ci + 1) }}</div>
        <div class="episode-list">
          <button
            v-for="(ep, ei) in ch.episodes"
            :key="ei"
            class="ep-btn"
            @click="play(ep)"
          >
            {{ ep.title || '第' + (ei + 1) + '集' }}
          </button>
        </div>
      </div>

      <div v-if="!detail.channels || !detail.channels.length" class="empty-tip">
        未找到播放资源
      </div>
    </div>
    <div v-else class="empty-tip">加载失败</div>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { api } from '../api'

const route = useRoute()
const router = useRouter()
const title = ref('')
const detail = ref(null)
const loading = ref(false)

onMounted(async () => {
  title.value = route.query.title || ''
  const url = route.query.url
  if (!url) return

  loading.value = true
  try {
    const data = await api.getDetail(url)
    if (data.isSuccess) {
      detail.value = data
      if (data.cover && !detail.value.cover) detail.value.cover = data.cover
    }
  } catch {}
  loading.value = false
})

function play(ep) {
  router.push({
    name: 'Player',
    query: {
      url: ep.url,
      title: ep.title,
      videoTitle: title.value,
      sourceUrl: route.query.url
    }
  })
}

async function addFavorite() {
  try {
    await api.saveFavorite({
      title: title.value,
      cover: detail.value?.cover || '',
      detailUrl: route.query.url || '',
      sourceName: ''
    })
    alert('已收藏')
  } catch {}
}
</script>

<style scoped>
.detail-header {
  display: flex;
  gap: 12px;
  margin-bottom: 16px;
}
.detail-cover {
  width: 120px;
  flex-shrink: 0;
  aspect-ratio: 2/3;
  border-radius: 8px;
  overflow: hidden;
  background: var(--bg3);
}
.detail-cover img { width: 100%; height: 100%; object-fit: cover; }
.detail-info { flex: 1; }
.detail-info h2 { font-size: 18px; margin-bottom: 8px; }
.detail-info p { font-size: 13px; color: var(--text2); line-height: 1.5; }

.detail-actions {
  display: flex;
  gap: 8px;
  margin-bottom: 16px;
}
.detail-actions button {
  padding: 10px 20px;
  border-radius: 8px;
  border: none;
  background: var(--accent);
  color: white;
  font-size: 14px;
  cursor: pointer;
}
.btn-secondary { background: var(--bg3) !important; }

.channel-section { margin-bottom: 16px; }
.channel-title {
  font-size: 15px;
  font-weight: 600;
  margin-bottom: 8px;
  padding-bottom: 4px;
  border-bottom: 2px solid var(--accent);
}
.episode-list { display: flex; flex-wrap: wrap; gap: 8px; }
.ep-btn {
  padding: 8px 14px;
  border-radius: 6px;
  border: 1px solid var(--border);
  background: var(--bg2);
  color: var(--text);
  font-size: 13px;
  cursor: pointer;
  transition: background 0.2s;
}
.ep-btn:hover { background: var(--accent); border-color: var(--accent); }
</style>
