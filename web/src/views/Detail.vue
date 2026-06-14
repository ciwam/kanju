<template>
  <div class="detail-page">
    <!-- Loading -->
    <div v-if="loading" class="page">
      <div class="sk-banner">
        <div class="sk-poster skeleton"></div>
        <div class="sk-info">
          <div class="skeleton" style="width:60%;height:24px;margin-bottom:12px"></div>
          <div class="skeleton" style="width:40%;height:14px;margin-bottom:8px"></div>
          <div class="skeleton" style="width:80%;height:14px;margin-bottom:8px"></div>
          <div class="skeleton" style="width:30%;height:14px"></div>
        </div>
      </div>
      <div class="skeleton" style="width:100%;height:200px;border-radius:12px;margin-top:16px"></div>
    </div>

    <!-- Error -->
    <div v-else-if="error" class="page error-box">
      <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="var(--text3)" stroke-width="1.5">
        <circle cx="12" cy="12" r="10"/><path d="M12 8v4M12 16h.01"/>
      </svg>
      <p>{{ error }}</p>
      <button class="back-btn" @click="$router.back()">返回</button>
    </div>

    <!-- Content -->
    <template v-else-if="detail">
      <!-- Hero Banner -->
      <div class="detail-hero">
        <div class="hero-bg" :style="coverSrc ? { backgroundImage: `url(${coverSrc})` } : {}"></div>
        <div class="hero-overlay"></div>
        <div class="hero-content page">
          <div class="hero-poster">
            <img v-if="coverSrc" :src="coverSrc" @error="e => e.target.style.display='none'" />
            <div v-else class="poster-placeholder">
              <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="var(--text3)" stroke-width="1.5">
                <rect x="2" y="2" width="20" height="20" rx="4"/><path d="M10 8l6 4-6 4V8z"/>
              </svg>
            </div>
          </div>
          <div class="hero-info">
            <h1 class="hero-title">{{ title || detail.title || '未知影片' }}</h1>
            <p class="hero-subtitle" v-if="detail.intro">{{ detail.intro }}</p>
            <div class="hero-meta" v-if="detail.year || detail.region">
              <span v-if="detail.year" class="meta-tag">{{ detail.year }}</span>
              <span v-if="detail.region" class="meta-tag">{{ detail.region }}</span>
              <span v-if="detail.episodes" class="meta-tag">{{ detail.episodes }}集</span>
            </div>
            <div class="hero-actions">
              <button class="action-btn" :class="isFavorited ? 'favorited' : 'primary'" @click="toggleFavorite">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M20.84 4.61a5.5 5.5 0 00-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 00-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 000-7.78z"/></svg>
                {{ isFavorited ? '已收藏' : '收藏' }}
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- Body: Two Column Layout -->
      <div class="page detail-body">
        <div class="detail-main">
          <!-- Episode Channels -->
          <div
            v-for="(ch, ci) in detail.channels"
            :key="ci"
            class="channel-block"
          >
            <div class="channel-header">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" stroke-width="2">
                <polygon points="5 3 19 12 5 21 5 3"/>
              </svg>
              <span>{{ ch.name || '线路 ' + (ci + 1) }}</span>
            </div>
            <div class="episode-grid">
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

          <!-- No episodes -->
          <div v-if="!detail.channels || !detail.channels.length" class="no-episodes">
            <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="var(--text3)" stroke-width="1.5">
              <rect x="2" y="2" width="20" height="20" rx="4"/><path d="M10 8l6 4-6 4V8z"/>
            </svg>
            <p>未找到播放资源</p>
          </div>
        </div>

        <!-- Sidebar -->
        <aside class="detail-sidebar">
          <div class="sidebar-card">
            <div class="sidebar-title">信息</div>
            <div class="sidebar-info">
              <div class="info-row" v-if="title">
                <span class="info-label">名称</span>
                <span class="info-value">{{ title }}</span>
              </div>
              <div class="info-row" v-if="detail.source">
                <span class="info-label">来源</span>
                <span class="info-value">{{ detail.source }}</span>
              </div>
              <div class="info-row" v-if="detail.channels?.length">
                <span class="info-label">线路</span>
                <span class="info-value">{{ detail.channels.length }} 条</span>
              </div>
              <div class="info-row" v-if="totalEpisodes">
                <span class="info-label">剧集</span>
                <span class="info-value">{{ totalEpisodes }} 集</span>
              </div>
            </div>
          </div>
        </aside>
      </div>
    </template>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { api } from '../api'

const route = useRoute()
const router = useRouter()
const title = ref('')
const detail = ref(null)
const loading = ref(false)
const error = ref('')
const isFavorited = ref(false)

const coverSrc = computed(() => {
  if (detail.value?.cover) {
    return detail.value.cover.startsWith('http')
      ? `/api/proxy/image?url=${encodeURIComponent(detail.value.cover)}`
      : detail.value.cover
  }
  return ''
})

const totalEpisodes = computed(() => {
  if (!detail.value?.channels) return 0
  return detail.value.channels.reduce((sum, ch) => sum + (ch.episodes?.length || 0), 0)
})

onMounted(async () => {
  title.value = route.query.title || ''
  const url = route.query.url
  if (!url) {
    error.value = '缺少参数'
    loading.value = false
    return
  }

  loading.value = true
  try {
    const data = await api.getDetail(url, '', title.value)
    if (data.isSuccess) {
      detail.value = data
    } else {
      error.value = data.errorMsg || '获取详情失败'
    }
  } catch {
    error.value = '网络错误，请稍后重试'
  }
  loading.value = false

  // Check if already favorited
  try {
    const favRes = await api.getFavorites()
    if (favRes.isSuccess && favRes.data) {
      isFavorited.value = favRes.data.some(f => f.detailUrl === url)
    }
  } catch { /* silent */ }
})

function play(ep) {
  router.push({
    name: 'Player',
    query: {
      url: ep.url,
      title: ep.title,
      videoTitle: title.value,
      sourceUrl: route.query.url,
      cover: detail.value?.cover || ''
    }
  })
}

async function toggleFavorite() {
  try {
    if (isFavorited.value) {
      await api.removeFavorite(route.query.url || '')
    } else {
      await api.saveFavorite({
        title: title.value,
        cover: detail.value?.cover || '',
        detailUrl: route.query.url || '',
        sourceName: detail.value?.source || ''
      })
    }
    isFavorited.value = !isFavorited.value
  } catch { /* silent */ }
}
</script>

<style scoped>
/* ===== Hero Banner ===== */
.detail-hero {
  position: relative;
  background: var(--bg2);
  overflow: hidden;
  min-height: 240px;
  display: flex;
  align-items: flex-start;
}
.hero-bg {
  position: absolute;
  inset: 0;
  background-size: cover;
  background-position: center;
  filter: blur(10px) brightness(0.75);
  transform: scale(1.1);
}
.hero-overlay {
  position: absolute;
  inset: 0;
  background: linear-gradient(to bottom, transparent 30%, var(--bg2) 100%);
}
.hero-content {
  position: relative;
  z-index: 1;
  display: flex;
  gap: 24px;
  padding-top: 24px;
  padding-bottom: 20px;
  width: 100%;
}

/* Poster */
.hero-poster {
  flex-shrink: 0;
  width: 160px;
  aspect-ratio: 2/3;
  border-radius: var(--radius-lg);
  overflow: hidden;
  box-shadow: 0 8px 30px rgba(0,0,0,0.3);
}
.hero-poster img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.poster-placeholder {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--bg3);
}

/* Info */
.hero-info {
  flex: 1;
  display: flex;
  flex-direction: column;
  justify-content: flex-start;
  padding-top: 8px;
}
.hero-title {
  font-size: 24px;
  font-weight: 700;
  line-height: 1.3;
  margin-bottom: 8px;
  color: var(--text);
}
.hero-subtitle {
  font-size: 13px;
  color: var(--text2);
  line-height: 1.5;
  margin-bottom: 10px;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.hero-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 12px;
}
.meta-tag {
  padding: 3px 10px;
  border-radius: 12px;
  background: var(--bg3);
  color: var(--text2);
  font-size: 12px;
}

/* Actions */
.hero-actions {
  display: flex;
  gap: 10px;
}
.action-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 9px 20px;
  border-radius: 20px;
  border: none;
  font-size: 14px;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.2s;
}
.action-btn.primary {
  background: var(--accent);
  color: #fff;
}
.action-btn.primary:hover {
  background: var(--accent-hover);
  transform: translateY(-1px);
}
.action-btn.favorited {
  background: var(--bg3);
  color: var(--accent);
  border: 1px solid var(--accent);
}
.action-btn.favorited:hover {
  background: rgba(251,114,153,0.08);
  transform: translateY(-1px);
}
.action-btn:active {
  transform: scale(0.97);
}

/* ===== Body: Two Column ===== */
.detail-body {
  display: flex;
  gap: 24px;
  padding-top: 20px;
  padding-bottom: 40px;
}
.detail-main {
  flex: 1;
  min-width: 0;
}
.detail-sidebar {
  width: 280px;
  flex-shrink: 0;
}
@media (max-width: 860px) {
  .detail-body {
    flex-direction: column;
  }
  .detail-sidebar {
    width: 100%;
  }
}

/* ===== Channel Block ===== */
.channel-block {
  margin-bottom: 20px;
  background: var(--card);
  border-radius: var(--radius-lg);
  padding: 16px 20px;
  box-shadow: var(--shadow);
}
.channel-header {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 16px;
  font-weight: 600;
  margin-bottom: 12px;
  padding-bottom: 10px;
  border-bottom: 1px solid var(--border);
}
.episode-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.ep-btn {
  padding: 8px 16px;
  border-radius: 6px;
  border: 1px solid var(--border);
  background: var(--bg3);
  color: var(--text);
  font-size: 13px;
  cursor: pointer;
  transition: all 0.2s;
  white-space: nowrap;
}
.ep-btn:hover {
  border-color: var(--accent);
  color: var(--accent);
  background: rgba(251,114,153,0.06);
}
.ep-btn:active {
  transform: scale(0.96);
}

/* No episodes */
.no-episodes {
  text-align: center;
  padding: 60px 20px;
  color: var(--text2);
  background: var(--card);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow);
}
.no-episodes svg { margin-bottom: 12px; }
.no-episodes p { font-size: 14px; }

/* ===== Sidebar ===== */
.sidebar-card {
  background: var(--card);
  border-radius: var(--radius-lg);
  padding: 16px 20px;
  box-shadow: var(--shadow);
  position: sticky;
  top: calc(var(--header-h) + 16px);
}
.sidebar-title {
  font-size: 16px;
  font-weight: 600;
  margin-bottom: 14px;
  padding-bottom: 10px;
  border-bottom: 1px solid var(--border);
}
.sidebar-info {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.info-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 13px;
}
.info-label {
  color: var(--text2);
}
.info-value {
  color: var(--text);
  font-weight: 500;
  text-align: right;
  max-width: 60%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* ===== Error ===== */
.error-box {
  text-align: center;
  padding: 80px 20px;
}
.error-box p {
  margin: 16px 0;
  color: var(--text2);
  font-size: 14px;
}
.back-btn {
  padding: 9px 24px;
  border-radius: 20px;
  border: none;
  background: var(--accent);
  color: #fff;
  font-size: 14px;
  cursor: pointer;
  transition: opacity 0.2s;
}
.back-btn:hover { opacity: 0.85; }

/* ===== Skeleton ===== */
.sk-banner {
  display: flex;
  gap: 24px;
  margin-bottom: 20px;
}
.sk-poster {
  width: 160px;
  aspect-ratio: 2/3;
  border-radius: var(--radius-lg);
}
.sk-info {
  flex: 1;
  padding-top: 20px;
}
</style>
