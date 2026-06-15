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
        <div class="hi-cover">
          <img v-if="h.cover" :src="proxyCover(h.cover)" @error="e => e.target.style.display='none'" />
          <div v-else class="hi-cover-ph">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="var(--text3)" stroke-width="1.5">
              <rect x="2" y="2" width="20" height="20" rx="4"/><path d="M10 8l6 4-6 4V8z"/>
            </svg>
          </div>
        </div>
        <div class="hi-info">
          <div class="hi-title">{{ h.title }}</div>
          <div class="hi-meta" v-if="h.episodeTitle || h.duration">
            <span class="hi-ep" v-if="h.episodeTitle">{{ h.episodeTitle }}</span>
            <span class="hi-progress" v-if="h.duration && h.duration > 0">
              <span class="hi-pos">{{ formatTimePos(h.playPosition) }}</span>
              <span class="hi-sep">/</span>
              <span class="hi-dur">{{ formatTimePos(h.duration) }}</span>
              <span class="hi-pct">{{ calcPercent(h.playPosition, h.duration) }}</span>
            </span>
          </div>
          <div class="hi-bar" v-if="h.duration && h.duration > 0">
            <span class="hi-bar-fill" :style="{ width: calcPercent(h.playPosition, h.duration) }"></span>
          </div>
          <div class="hi-time">{{ formatAgo(h.created_at) || formatAgo(h.createdAt) }}</div>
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
  // Try to extract Douban subject ID from sourceUrl, navigate to detail page first
  const id = h.sourceUrl?.match(/subject\/(\d+)/)?.[1]
  if (id) {
    router.push({
      path: `/subject/${id}`,
      query: {
        cover: h.cover || '',
        epUrl: h.playUrl || '',
        epTitle: h.episodeTitle || '',
        position: h.playPosition || 0
      }
    })
  } else {
    // Fallback: play directly
    router.push({
      name: 'Player',
      query: {
        url: h.playUrl,
        title: h.episodeTitle,
        videoTitle: h.title,
        sourceUrl: h.sourceUrl,
        cover: h.cover || ''
      }
    })
  }
}

function formatTimePos(seconds) {
  if (!seconds && seconds !== 0) return ''
  const s = Math.floor(seconds)
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`
  }
  return `${m}:${String(sec).padStart(2, '0')}`
}

function calcPercent(pos, dur) {
  if (!dur || dur <= 0 || !pos) return '0%'
  const pct = Math.min(100, Math.round(pos / dur * 100))
  return pct + '%'
}

function formatAgo(ts) {
  if (!ts) return ''
  const d = new Date(ts)
  if (isNaN(d.getTime())) return ''
  const diff = Date.now() - d
  if (diff < 60000) return '刚刚'
  if (diff < 3600000) return Math.floor(diff / 60000) + '分钟前'
  if (diff < 86400000) return Math.floor(diff / 3600000) + '小时前'
  return d.toLocaleDateString()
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
  gap: 12px;
  padding: 12px;
  margin-bottom: 10px;
  background: var(--card);
  border-radius: var(--radius);
  cursor: pointer;
  transition: transform 0.15s, box-shadow 0.15s;
}
.history-item:hover {
  transform: translateY(-1px);
  box-shadow: var(--shadow-hover);
}
.hi-cover {
  width: 80px;
  flex-shrink: 0;
  aspect-ratio: 2/3;
  border-radius: 6px;
  overflow: hidden;
  background: var(--bg3);
}
.hi-cover img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.hi-cover-ph {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--bg3);
}
.hi-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  justify-content: center;
}
.hi-title {
  font-size: 15px;
  font-weight: 600;
  margin-bottom: 4px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.hi-meta {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  font-size: 12px;
  margin-bottom: 6px;
}
.hi-ep {
  color: var(--accent);
  font-weight: 500;
}
.hi-progress {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  color: var(--text2);
}
.hi-pos { color: var(--text); font-variant-numeric: tabular-nums; }
.hi-sep { opacity: 0.4; }
.hi-dur { opacity: 0.7; font-variant-numeric: tabular-nums; }
.hi-pct {
  font-size: 11px;
  color: var(--accent);
  margin-left: 4px;
}
.hi-bar {
  width: 100%;
  height: 3px;
  border-radius: 2px;
  background: var(--bg3);
  margin-bottom: 6px;
  overflow: hidden;
}
.hi-bar-fill {
  display: block;
  height: 100%;
  background: var(--accent);
  border-radius: 2px;
  transition: width 0.3s;
}
.hi-time {
  font-size: 11px;
  color: var(--text2);
}

/* Mobile */
@media (max-width: 768px) {
  .history-item {
    padding: 10px;
    margin-bottom: 8px;
  }
  .hi-cover {
    width: 64px;
  }
  .hi-title {
    font-size: 14px;
  }
  .hi-meta {
    font-size: 11px;
  }
}
</style>
