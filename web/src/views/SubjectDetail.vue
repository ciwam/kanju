<template>
  <div class="subject-page">
    <!-- Loading skeleton -->
    <template v-if="loading">
      <div class="page">
        <div class="sk-banner">
          <div class="sk-cover skeleton"></div>
          <div class="sk-info-block">
            <div class="skeleton" style="width:55%;height:26px;margin-bottom:14px"></div>
            <div class="skeleton" style="width:35%;height:14px;margin-bottom:10px"></div>
            <div class="skeleton" style="width:70%;height:14px;margin-bottom:10px"></div>
            <div class="skeleton" style="width:45%;height:14px"></div>
          </div>
        </div>
        <div class="skeleton" style="width:100%;height:100px;border-radius:12px;margin-top:20px"></div>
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
      <!-- Hero Banner -->
      <div class="subject-hero">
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
            <h1 class="hero-title">{{ data.title }}</h1>
            <p class="hero-subtitle" v-if="data.year || data.region || data.duration || data.episodes">
              <template v-if="data.year">{{ data.year }}</template>
              <template v-if="data.region"> · {{ data.region }}</template>
              <template v-if="data.duration"> · {{ data.duration }}</template>
              <template v-if="data.episodes"> · {{ data.episodes }} 集</template>
            </p>
            <!-- Rating -->
            <div class="rating-row" v-if="data.rating">
              <span class="rating-num">{{ data.rating }}</span>
              <div class="stars-bar">
                <div class="stars-fill" :style="{ width: starPercent }"></div>
              </div>
            </div>
            <!-- Actions -->
            <div class="hero-actions">
              <button class="action-btn primary" @click="addFavorite">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M20.84 4.61a5.5 5.5 0 00-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 00-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 000-7.78z"/>
                </svg>
                收藏
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- Detail Body -->
      <div class="page subject-body">
        <!-- Crew -->
        <div class="meta-section" v-if="data.directors?.length || data.actors?.length">
          <div class="meta-row" v-if="data.directors?.length">
            <span class="meta-label">导演</span>
            <div class="meta-tags">
              <span class="tag" v-for="d in data.directors" :key="d">{{ d }}</span>
            </div>
          </div>
          <div class="meta-row" v-if="data.actors?.length">
            <span class="meta-label">主演</span>
            <div class="meta-tags">
              <span class="tag" v-for="a in data.actors" :key="a">{{ a }}</span>
            </div>
          </div>
        </div>

        <!-- Genres -->
        <div class="genre-section" v-if="data.genres?.length">
          <span class="genre-pill" v-for="g in data.genres" :key="g">{{ g }}</span>
        </div>

        <!-- Intro -->
        <div class="intro-section" v-if="data.intro">
          <h3 class="section-title">剧情简介</h3>
          <p class="intro-text">{{ data.intro }}</p>
        </div>

        <!-- Search Results for Playback (episodes/channels) -->
        <div v-if="searchLoading" class="search-ep-status">
          <span class="load-spinner"></span>
          正在搜索播放源...
        </div>

        <template v-else-if="detailData">
          <!-- Channels / Episodes -->
          <div class="episodes-section">
            <h3 class="section-title">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" stroke-width="2">
                <polygon points="5 3 19 12 5 21 5 3"/>
              </svg>
              在线播放
            </h3>
            <div
              v-for="(ch, ci) in detailData.channels"
              :key="ci"
              class="channel-block"
            >
              <div class="channel-header">
                <span class="channel-name">{{ ch.name || '线路 ' + (ci + 1) }}</span>
                <span class="channel-count" v-if="ch.episodes?.length">{{ ch.episodes.length }} 集</span>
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
            <!-- If detail has an intro from site source, show it -->
            <div class="site-intro" v-if="detailData.intro && detailData.intro !== data.intro">
              <p>{{ detailData.intro }}</p>
            </div>
          </div>
        </template>

        <!-- No search results -->
        <div v-else-if="searched && !detailData" class="no-source-tip">
          <p>未找到可播放的源，可尝试手动搜索</p>
          <button class="action-btn primary" @click="goSearch">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
              <circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35"/>
            </svg>
            去搜索
          </button>
        </div>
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
const loading = ref(true)
const error = ref('')
const data = ref(null)
const coverSrc = ref('')
const searchLoading = ref(false)
const searched = ref(false)
const detailData = ref(null)

const starPercent = computed(() => {
  const r = parseFloat(data.value?.rating || 0)
  return (r / 10 * 100) + '%'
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

  // Step 1: Load Douban subject data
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

  // Step 2: Auto-search for playable sources via site sources
  await searchSources()
})

async function searchSources() {
  const title = data.value?.title
  if (!title) return

  // Extract CJK-only title for better site source matching
  // e.g. "完美的世界 A Perfect World" → "完美的世界"
  const cjkTitle = title.match(/^[\u4e00-\u9fff\u3400-\u4dbf·]+/)?.[0]?.trim() || title

  searchLoading.value = true
  searched.value = true
  try {
    // Try CJK-only title first, fall back to full title if no results
    let res = await api.search(cjkTitle)
    if (!res.isSuccess || !res.data || !res.data.length) {
      if (cjkTitle !== title) {
        res = await api.search(title)
      }
    }
    if (res.isSuccess && res.data && res.data.length) {
      // Take the first result and get its detail (channels + episodes)
      const first = res.data[0]
      const detailRes = await api.getDetail(first.url, first.sourceName || '')
      if (detailRes.isSuccess) {
        detailData.value = detailRes
      }
    }
  } catch {
    // Silently fail - user can manually search
  }
  searchLoading.value = false
}

function play(ep) {
  router.push({
    name: 'Player',
    query: {
      url: ep.url,
      title: ep.title,
      videoTitle: data.value?.title || '',
      sourceUrl: route.query.url
    }
  })
}

function goSearch() {
  if (data.value?.title) {
    router.push({ name: 'Search', query: { q: data.value.title } })
  }
}

async function addFavorite() {
  try {
    await api.saveFavorite({
      title: data.value?.title || '',
      cover: data.value?.cover || '',
      detailUrl: data.value?.url || '',
      sourceName: ''
    })
    // Simple visual feedback
    const btn = document.querySelector('.action-btn.primary')
    if (btn) {
      btn.innerHTML = '✓ 已收藏'
      setTimeout(() => {
        btn.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M20.84 4.61a5.5 5.5 0 00-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 00-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 000-7.78z"/></svg> 收藏'
      }, 2000)
    }
  } catch { /* silent */ }
}
</script>

<style scoped>
/* ===== Hero Banner ===== */
.subject-hero {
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
  background: linear-gradient(to bottom, transparent 30%, var(--bg) 100%);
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
  width: 180px;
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
  font-size: 26px;
  font-weight: 700;
  line-height: 1.3;
  margin-bottom: 6px;
  color: var(--text);
}
.hero-subtitle {
  font-size: 14px;
  color: var(--text2);
  margin-bottom: 14px;
}
.rating-row {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 16px;
}
.rating-num {
  font-size: 32px;
  font-weight: 700;
  color: var(--rating-color);
  line-height: 1;
}
.stars-bar {
  width: 120px;
  height: 18px;
  background: var(--bg3);
  border-radius: 3px;
  overflow: hidden;
  position: relative;
}
.stars-bar::before {
  content: '★★★★★';
  position: absolute;
  inset: 0;
  font-size: 16px;
  line-height: 18px;
  letter-spacing: 2px;
  color: var(--bg3);
}
.stars-fill {
  position: absolute;
  inset: 0;
  overflow: hidden;
  white-space: nowrap;
}
.stars-fill::before {
  content: '★★★★★';
  font-size: 16px;
  line-height: 18px;
  letter-spacing: 2px;
  color: var(--rating-color);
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
  padding: 10px 24px;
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

/* ===== Subject Body ===== */
.subject-body {
  padding-top: 20px;
  padding-bottom: 40px;
}

/* Meta */
.meta-section {
  margin-bottom: 16px;
}
.meta-row {
  display: flex;
  gap: 10px;
  margin-bottom: 10px;
  font-size: 14px;
}
.meta-label {
  flex-shrink: 0;
  color: var(--text2);
  width: 44px;
  padding-top: 3px;
}
.meta-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.tag {
  display: inline-block;
  padding: 4px 14px;
  border-radius: 16px;
  background: var(--bg3);
  color: var(--text);
  font-size: 13px;
  transition: background 0.2s;
  cursor: default;
}
.tag:hover {
  background: var(--border);
}

/* Genres */
.genre-section {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  margin-bottom: 24px;
}
.genre-pill {
  padding: 5px 16px;
  border-radius: 16px;
  border: 1px solid var(--accent);
  background: rgba(251,114,153,0.06);
  color: var(--accent);
  font-size: 13px;
  font-weight: 500;
  cursor: default;
}

/* Intro */
.intro-section {
  background: var(--card);
  border-radius: var(--radius-lg);
  padding: 20px;
  box-shadow: var(--shadow);
  margin-bottom: 24px;
}
.section-title {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 16px;
  font-weight: 600;
  margin-bottom: 12px;
  padding-left: 12px;
  position: relative;
}
.section-title::before {
  content: '';
  position: absolute;
  left: 0;
  top: 3px;
  bottom: 3px;
  width: 3px;
  background: var(--accent);
  border-radius: 2px;
}
.intro-text {
  font-size: 14px;
  line-height: 1.7;
  color: var(--text);
  letter-spacing: 0.3px;
}

/* ===== Episodes Section ===== */
.search-ep-status {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 40px 20px;
  color: var(--text2);
  font-size: 14px;
}
.load-spinner {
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

.episodes-section {
  margin-top: 24px;
}
.episodes-section .section-title {
  margin-bottom: 16px;
}

.channel-block {
  background: var(--card);
  border-radius: var(--radius-lg);
  padding: 14px 18px;
  margin-bottom: 12px;
  box-shadow: var(--shadow);
}
.channel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 10px;
  padding-bottom: 8px;
  border-bottom: 1px solid var(--border);
}
.channel-name {
  font-size: 14px;
  font-weight: 600;
  color: var(--accent);
}
.channel-count {
  font-size: 12px;
  color: var(--text2);
}

.episode-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.ep-btn {
  padding: 7px 14px;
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

.site-intro {
  margin-top: 12px;
  padding: 14px 18px;
  background: var(--card);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow);
  font-size: 13px;
  line-height: 1.6;
  color: var(--text2);
}

.no-source-tip {
  text-align: center;
  padding: 40px 20px;
  color: var(--text2);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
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
  padding-top: 20px;
}
.sk-cover {
  width: 180px;
  aspect-ratio: 2/3;
  border-radius: var(--radius-lg);
}
.sk-info-block {
  flex: 1;
  padding-top: 20px;
}
</style>
