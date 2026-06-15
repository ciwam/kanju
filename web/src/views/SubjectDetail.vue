<template>
  <div class="subject-page">
    <!-- Loading skeleton -->
    <template v-if="loading">
      <div class="page">
        <div class="sk-layout">
          <div class="sk-player skeleton"></div>
          <div class="sk-info">
            <div class="skeleton" style="width:70%;height:24px;margin-bottom:12px"></div>
            <div class="skeleton" style="width:50%;height:14px;margin-bottom:8px"></div>
            <div class="skeleton" style="width:60%;height:14px;margin-bottom:8px"></div>
            <div class="skeleton" style="width:80%;height:14px;margin-bottom:8px"></div>
            <div class="skeleton" style="width:40%;height:14px"></div>
          </div>
        </div>
        <div class="skeleton" style="width:100%;height:80px;border-radius:12px;margin-top:16px"></div>
        <div class="skeleton" style="width:100%;height:200px;border-radius:12px;margin-top:12px"></div>
      </div>
    </template>

    <!-- Error -->
    <template v-else-if="error">
      <div class="page error-box">
        <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="var(--text3)" stroke-width="1.5">
          <circle cx="12" cy="12" r="10"/><path d="M12 8v4M12 16h.01"/>
        </svg>
        <p>{{ error }}</p>
        <button class="back-btn" @click="$router.back()">返回</button>
      </div>
    </template>

    <!-- Content -->
    <template v-else-if="data">
      <div class="page new-detail">
        <!-- Top Row: Player + Info -->
        <div class="detail-top">
          <div class="detail-player">
            <!-- Poster state (load only, don't play) -->
            <div v-if="!showPlayer && firstEpisode" class="player-poster" @click="playFirst">
              <img v-if="coverSrc" :src="coverSrc" class="poster-img" alt="" />
              <div v-else class="poster-placeholder">
                <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="var(--text3)" stroke-width="1.5">
                  <rect x="2" y="2" width="20" height="20" rx="4"/><path d="M10 8l6 4-6 4V8z"/>
                </svg>
              </div>
              <div class="play-overlay">
                <div class="play-btn-circle">
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor"><polygon points="5 3 19 12 5 21 5 3"/></svg>
                </div>
                <span class="play-hint">点击播放 {{ firstEpisode.title || '第1集' }}</span>
              </div>
            </div>
            <!-- Loading -->
            <div v-else-if="playerLoading" class="player-loading">加载播放源...</div>
            <!-- DPlayer container (non-iframe) -->
            <div v-else-if="playerUrl && !isIframe" id="detail-dplayer" class="detail-dplayer"></div>
            <!-- Iframe -->
            <iframe
              v-else-if="playerUrl"
              :src="playerUrl"
              class="player-iframe"
              allowfullscreen
              sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
            ></iframe>
            <!-- Empty -->
            <div v-else class="player-empty">
              <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="var(--text3)" stroke-width="1.5">
                <rect x="2" y="2" width="20" height="20" rx="4"/><path d="M10 8l6 4-6 4V8z"/>
              </svg>
              <p>暂无播放源</p>
            </div>
          </div>
          <div class="detail-info">
            <h1 class="di-title">{{ data.title }}</h1>
            <p class="di-subtitle" v-if="data.year || data.region || data.episodes">
              <template v-if="data.year">{{ data.year }}</template>
              <template v-if="data.region"> · {{ data.region }}</template>
              <template v-if="data.episodes"> · {{ data.episodes }} 集</template>
            </p>
            <div class="di-rating" v-if="data.rating">
              <span class="star">★</span>
              <span class="rating-num">{{ data.rating }}</span>
            </div>
            <div class="di-meta">
              <div class="meta-row" v-if="data.directors && data.directors.length">
                <span class="meta-label">导演</span>
                <span class="meta-value">{{ data.directors.join(' / ') }}</span>
              </div>
              <div class="meta-row" v-if="data.actors && data.actors.length">
                <span class="meta-label">演员</span>
                <span class="meta-value">{{ data.actors.slice(0, 6).join(' / ') }}</span>
              </div>
              <div class="meta-row" v-if="data.genres && data.genres.length">
                <span class="meta-label">类型</span>
                <span class="meta-tags">
                  <span v-for="g in data.genres" :key="g" class="tag">{{ g }}</span>
                </span>
              </div>
            </div>
            <div class="di-actions">
              <button class="action-btn" :class="isFavorited ? 'favorited' : 'primary'" @click="toggleFavorite">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M20.84 4.61a5.5 5.5 0 00-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 00-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 000-7.78z"/></svg>
                {{ isFavorited ? '已收藏' : '收藏' }}
              </button>
            </div>
            <!-- Intro inside info panel (always visible, fills in when data arrives) -->
            <div class="di-intro">
              <p v-if="displayIntro" class="di-intro-text">{{ displayIntro }}</p>
              <p v-else class="di-intro-pending">
                <span class="intro-sk-line" style="width:90%"></span>
                <span class="intro-sk-line" style="width:75%"></span>
              </p>
            </div>
          </div>
        </div>

        <!-- Episode Section -->
        <div class="detail-episodes">
          <h3 class="section-title">选集</h3>
          <div v-if="searchLoading" class="ep-loading">
            <span class="ep-spinner"></span>
            <span>正在搜索播放源...</span>
          </div>
          <template v-else-if="detailData && detailData.channels && detailData.channels.length">
            <div
              v-for="(ch, ci) in detailData.channels"
              :key="ci"
              class="channel-block"
            >
              <div class="channel-header">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" stroke-width="2">
                  <polygon points="5 3 19 12 5 21 5 3"/>
                </svg>
                <span>{{ ch._sourceName || ch.name || '线路 ' + (ci + 1) }}</span>
                <span class="ch-source" v-if="ch._sourceName && ch.name && ch.name !== ch._sourceName"> · {{ ch.name }}</span>
              </div>
              <div class="episode-grid">
                <button
                  v-for="(ep, ei) in ch.episodes"
                  :key="ei"
                  class="ep-btn"
                  :class="{ active: activeEp && ep.url === activeEp.url }"
                  @click="switchEp(ep)"
                >
                  {{ ep.title || '第' + (ei + 1) + '集' }}
                </button>
              </div>
            </div>
          </template>
          <div v-else class="ep-none">
            <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="var(--text3)" stroke-width="1.5">
              <rect x="2" y="2" width="20" height="20" rx="4"/><path d="M10 8l6 4-6 4V8z"/>
            </svg>
            <p>未找到播放资源</p>
            <button class="search-btn" @click="goSearch">手动搜索</button>
          </div>
        </div>
      </div>
    </template>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, onUnmounted, watch, nextTick } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { api } from '../api'

const route = useRoute()
const router = useRouter()
const data = ref(null)
const detailData = ref(null)
const loading = ref(false)
const error = ref('')
const isFavorited = ref(false)
const coverSrc = ref('')
const searchLoading = ref(false)
const searched = ref(false)
const playerUrl = ref('')
const playerLoading = ref(false)
const isIframe = ref(false)
const activeEp = ref(null)
const showPlayer = ref(false)
const pendingEpUrl = ref('')
const pendingPosition = ref(0)

const displayIntro = computed(() => {
  const raw = data.value?.intro || detailData.value?.intro || ''
  // Strip HTML entities like &nbsp; &amp; etc.
  return raw.replace(/&[a-z]+;/gi, '').trim()
})

// Find first episode from first channel in detailData
const firstEpisode = computed(() => {
  if (!detailData.value?.channels?.length) return null
  const firstCh = detailData.value.channels[0]
  if (!firstCh?.episodes?.length) return null
  return firstCh.episodes[0]
})

onMounted(async () => {
  const id = route.params.id
  if (!id) {
    error.value = '参数错误'
    loading.value = false
    return
  }
  const qCover = route.query.cover
  if (qCover) {
    coverSrc.value = `/api/proxy/image?url=${encodeURIComponent(qCover)}`
  }
  pendingEpUrl.value = route.query.epUrl || ''
  pendingPosition.value = parseInt(route.query.position) || 0

  // Step 1: Load Douban subject data → show immediately
  loading.value = true
  try {
    const res = await api.getDoubanSubject(id, qCover || '')
    if (res.isSuccess && res.data) {
      data.value = res.data
      if (res.data.cover && !qCover) {
        coverSrc.value = `/api/proxy/image?url=${encodeURIComponent(res.data.cover)}`
      }
    } else {
      error.value = res.errorMsg || '获取详情失败'
      loading.value = false
      return
    }
  } catch {
    error.value = '网络错误'
    loading.value = false
    return
  }
  loading.value = false

  // Step 2: Search sources & check favorites in parallel (don't block UI)
  searchSources()
  try {
    const favRes = await api.getFavorites()
    if (favRes.isSuccess && favRes.data) {
      isFavorited.value = favRes.data.some(f => f.detailUrl === data.value?.url)
    }
  } catch { /* silent */ }

  // Step 3: First episode will be auto-selected by watcher when sources arrive
})

// Auto-play from history: navigate to Player when episode URL matches
watch(detailData, (dd) => {
  if (!dd?.channels?.length || !pendingEpUrl.value) return

  for (const ch of dd.channels) {
    const ep = ch.episodes?.find(e => e.url === pendingEpUrl.value)
    if (ep) {
      pendingEpUrl.value = ''
      showPlayer.value = true
      loadPlayer(ep)
      return
    }
  }
  pendingEpUrl.value = ''
})

async function searchSources() {
  const title = data.value?.title
  if (!title) return

  const cjkTitle = title.match(/^[\u4e00-\u9fff\u3400-\u4dbf·]+/)?.[0]?.trim() || title

  searchLoading.value = true
  searched.value = true
  try {
    let res = await api.search(cjkTitle)
    if (!res.isSuccess || !res.data || !res.data.length) {
      if (cjkTitle !== title) {
        res = await api.search(title)
      }
    }
    if (res.isSuccess && res.data && res.data.length) {
      const first = res.data[0]
      const detailRes = await api.getDetail(first.url, '', title)
      if (detailRes.isSuccess) {
        detailData.value = detailRes
      }
    }
  } catch {
    // Silently fail
  }
  searchLoading.value = false
}

async function loadPlayer(ep) {
  activeEp.value = ep
  playerLoading.value = true
  playerUrl.value = ''
  try {
    const res = await api.getPlayUrl(ep.url)
    if (res.isSuccess) {
      playerUrl.value = res.url
      isIframe.value = res.type === 'iframe'
      if (!isIframe.value) {
        playerLoading.value = false
        await nextTick()
        initDetailPlayer(res.url, res.type)
      }
    } else {
      playerUrl.value = ep.url
      isIframe.value = true
    }
  } catch {
    playerUrl.value = ep.url
    isIframe.value = true
  }
  if (isIframe.value) {
    playerLoading.value = false
  }

  // Save history
  api.saveHistory({
    title: data.value?.title || '',
    cover: data.value?.cover || coverSrc.value || '',
    sourceName: '',
    sourceUrl: data.value?.url || '',
    episodeTitle: ep.title || '',
    playUrl: ep.url,
    position: 0,
    duration: 0
  }).catch(() => {})
}

function playFirst() {
  if (!firstEpisode.value) return
  showPlayer.value = true
  loadPlayer(firstEpisode.value)
}

function switchEp(ep) {
  showPlayer.value = true
  loadPlayer(ep)
}

function goSearch() {
  if (data.value?.title) {
    router.push({ name: 'Search', query: { q: data.value.title } })
  }
}

let detailDp = null
function initDetailPlayer(url, type) {
  const container = document.getElementById('detail-dplayer')
  if (!container) return
  // Clean up previous instance
  if (detailDp) { detailDp.destroy(); detailDp = null }
  container.innerHTML = ''

  import('dplayer').then(({ default: DPlayer }) => {
    const video = { url, type: 'auto' }
    if (type === 'm3u8' || url.includes('.m3u8')) {
      video.type = 'customHls'
      import('hls.js').then(({ default: Hls }) => {
        window.Hls = Hls
        detailDp = new DPlayer({ container, video, autoplay: true })
        setupDetailDpEvents()
      })
      return
    }
    detailDp = new DPlayer({ container, video, autoplay: true })
    setupDetailDpEvents()
  })
}

function setupDetailDpEvents() {
  if (!detailDp) return
  detailDp.on('pause', () => {
    if (detailDp && detailDp.video) {
      api.saveHistory({
        title: data.value?.title || '',
        cover: data.value?.cover || coverSrc.value || '',
        sourceName: '',
        sourceUrl: data.value?.url || '',
        episodeTitle: activeEp.value?.title || '',
        playUrl: activeEp.value?.url || '',
        position: Math.floor(detailDp.video.currentTime || 0),
        duration: Math.floor(detailDp.video.duration || 0)
      }).catch(() => {})
    }
  })
  detailDp.on('error', () => {
    isIframe.value = true
    if (activeEp.value) playerUrl.value = activeEp.value.url
  })
}

onUnmounted(() => {
  if (detailDp) {
    detailDp.destroy()
    detailDp = null
  }
})

async function toggleFavorite() {
  try {
    if (isFavorited.value) {
      await api.removeFavorite(data.value?.url || '')
    } else {
      await api.saveFavorite({
        title: data.value?.title || '',
        cover: data.value?.cover || '',
        detailUrl: data.value?.url || '',
        sourceName: ''
      })
    }
    isFavorited.value = !isFavorited.value
  } catch { /* silent */ }
}
</script>

<style scoped>
/* ===== Layout ===== */
.new-detail {
  max-width: var(--max-w);
  padding: 16px;
}

/* ===== Loading Skeleton ===== */
.sk-layout {
  display: flex;
  gap: 20px;
  padding-top: 16px;
}
.sk-player {
  width: 60%;
  aspect-ratio: 16/9;
  border-radius: var(--radius-lg);
  flex-shrink: 0;
}
.sk-info {
  flex: 1;
  padding-top: 8px;
}

/* ===== Top Row: Player + Info ===== */
.detail-top {
  display: flex;
  gap: 20px;
  margin-bottom: 20px;
}

/* Player */
.detail-player {
  width: 60%;
  flex-shrink: 0;
  aspect-ratio: 16/9;
  background: #000;
  border-radius: var(--radius-lg);
  overflow: hidden;
  position: relative;
}
.player-iframe {
  width: 100%;
  height: 100%;
  border: none;
}
.detail-dplayer {
  width: 100%;
  height: 100%;
}
.player-loading {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100%;
  color: var(--text3);
  font-size: 14px;
}
.player-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  height: 100%;
  color: var(--text3);
  gap: 8px;
}
.player-empty p { font-size: 13px; }

/* Poster state (load only, don't play) */
.player-poster {
  width: 100%;
  height: 100%;
  position: relative;
  cursor: pointer;
  overflow: hidden;
}
.poster-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  transition: transform 0.3s;
}
.player-poster:hover .poster-img {
  transform: scale(1.05);
}
.poster-placeholder {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  background: #1a1a2e;
}
.play-overlay {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  background: rgba(0, 0, 0, 0.35);
  transition: background 0.25s;
}
.player-poster:hover .play-overlay {
  background: rgba(0, 0, 0, 0.5);
}
.play-btn-circle {
  width: 60px;
  height: 60px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.9);
  color: var(--accent);
  display: flex;
  align-items: center;
  justify-content: center;
  transition: transform 0.2s, background 0.2s;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.3);
}
.player-poster:hover .play-btn-circle {
  transform: scale(1.1);
  background: #fff;
}
.play-hint {
  color: #fff;
  font-size: 14px;
  font-weight: 500;
  text-shadow: 0 1px 4px rgba(0, 0, 0, 0.5);
}

/* Info Panel */
.detail-info {
  flex: 1;
  min-width: 0;
}
.di-title {
  font-size: 22px;
  font-weight: 700;
  line-height: 1.3;
  margin-bottom: 4px;
}
.di-subtitle {
  font-size: 13px;
  color: var(--text2);
  margin-bottom: 8px;
}
.di-rating {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-bottom: 12px;
}
.di-rating .star {
  color: var(--rating-color);
  font-size: 20px;
}
.rating-num {
  font-size: 16px;
  font-weight: 700;
  color: var(--rating-color);
}

/* Meta rows */
.di-meta {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-bottom: 16px;
}
.meta-row {
  display: flex;
  gap: 8px;
  font-size: 13px;
  line-height: 1.5;
}
.meta-label {
  color: var(--text2);
  white-space: nowrap;
  flex-shrink: 0;
  width: 2.5em;
}
.meta-value {
  color: var(--text);
  word-break: break-all;
}
.meta-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.tag {
  display: inline-block;
  padding: 2px 10px;
  border-radius: 12px;
  background: var(--bg3);
  color: var(--accent2);
  font-size: 12px;
}

/* Actions */
.di-actions {
  display: flex;
  gap: 8px;
}
.action-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 8px 20px;
  border-radius: 20px;
  border: none;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.2s;
}
.action-btn.primary {
  background: var(--accent);
  color: #fff;
}
.action-btn.favorited {
  background: var(--bg3);
  color: var(--accent);
}
.action-btn:hover { opacity: 0.85; }

/* ===== Section Title ===== */
.section-title {
  font-size: 16px;
  font-weight: 600;
  margin-bottom: 10px;
  padding-bottom: 8px;
  border-bottom: 1px solid var(--border);
}

/* ===== Intro (inside info panel) ===== */
.di-intro {
  margin-top: 14px;
  padding-top: 12px;
  border-top: 1px solid var(--border);
}
.di-intro-text {
  font-size: 13px;
  line-height: 1.6;
  color: var(--text2);
  max-height: 110px;
  overflow-y: auto;
}
.di-intro-pending {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.intro-sk-line {
  display: block;
  height: 12px;
  border-radius: 4px;
  background: var(--border);
  animation: bili-pulse 1.5s ease-in-out infinite;
}

/* ===== Episodes ===== */
.detail-episodes {
  margin-bottom: 40px;
}
.channel-block {
  margin-bottom: 16px;
}
.channel-header {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 14px;
  font-weight: 600;
  margin-bottom: 10px;
  color: var(--text);
}
.ch-source {
  font-weight: 400;
  color: var(--text2);
  font-size: 12px;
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
.ep-btn.active {
  border-color: var(--accent);
  background: var(--accent);
  color: #fff;
}
.ep-btn:active {
  transform: scale(0.96);
}

/* Episode loading */
.ep-loading {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 40px 20px;
  color: var(--text2);
  font-size: 14px;
  justify-content: center;
}
.ep-spinner {
  display: inline-block;
  width: 16px;
  height: 16px;
  border: 2px solid var(--border);
  border-top-color: var(--accent);
  border-radius: 50%;
  animation: spin 0.7s linear infinite;
}
@keyframes spin {
  to { transform: rotate(360deg); }
}

/* No episodes */
.ep-none {
  text-align: center;
  padding: 40px 20px;
  color: var(--text2);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
}
.search-btn {
  padding: 8px 20px;
  border-radius: 20px;
  border: none;
  background: var(--accent);
  color: #fff;
  font-size: 13px;
  cursor: pointer;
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

/* ===== Responsive ===== */
@media (max-width: 768px) {
  .detail-top {
    flex-direction: column;
  }
  .detail-player {
    width: 100%;
    aspect-ratio: 16/9;
    border-radius: var(--radius);
  }
  .sk-layout {
    flex-direction: column;
  }
  .sk-player {
    width: 100%;
  }
  .new-detail {
    padding: 12px;
  }
  .di-title {
    font-size: 18px;
    margin-top: 12px;
  }
  .di-meta {
    gap: 6px;
  }
  .detail-info {
    padding: 0;
  }
  .detail-episodes {
    margin-bottom: 24px;
  }
  .ep-btn {
    padding: 6px 12px;
    font-size: 12px;
  }
  .channel-block {
    margin-bottom: 12px;
  }
  .error-box {
    padding: 60px 20px;
  }
}
</style>
