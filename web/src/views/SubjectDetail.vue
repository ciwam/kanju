<template>
  <div class="subject-page">
    <!-- Loading skeleton -->
    <template v-if="loading">
      <div class="page">
        <div class="sk-top">
          <div class="sk-cover skeleton"></div>
          <div class="sk-mid">
            <div class="skeleton" style="width:200px;height:28px;margin-bottom:14px"></div>
            <div class="skeleton" style="width:160px;height:40px;margin-bottom:14px"></div>
            <div class="skeleton" style="width:120px;height:14px;margin-bottom:10px"></div>
            <div class="skeleton" style="width:180px;height:14px;margin-bottom:10px"></div>
          </div>
          <div class="sk-right">
            <div class="skeleton" style="width:100%;height:14px;margin-bottom:10px"></div>
            <div class="skeleton" style="width:80%;height:14px;margin-bottom:10px"></div>
            <div class="skeleton" style="width:90%;height:14px;margin-bottom:10px"></div>
            <div class="skeleton" style="width:60%;height:14px"></div>
          </div>
        </div>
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

    <!-- Content: Douban-style layout -->
    <template v-else-if="data">
      <div class="page">
        <!-- ── Top Row: poster | info | intro ── -->
        <div class="subject-top">
          <!-- Left: Title + Poster -->
          <div class="subject-left">
            <h1 class="s-title">{{ data.title }}</h1>
            <div class="s-poster">
              <img v-if="coverSrc" :src="coverSrc" @error="e => e.target.style.display='none'" />
              <div v-else class="poster-placeholder">
                <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="var(--text3)" stroke-width="1.5">
                  <rect x="2" y="2" width="20" height="20" rx="4"/><path d="M10 8l6 4-6 4V8z"/>
                </svg>
              </div>
            </div>
          </div>

          <!-- Middle: Year/Region, Rating, Crew -->
          <div class="subject-mid">
            <p class="s-year" v-if="data.year || data.region || data.duration || data.episodes">
              <template v-if="data.year">{{ data.year }}</template>
              <template v-if="data.region"> · {{ data.region }}</template>
              <template v-if="data.duration"> · {{ data.duration }}</template>
              <template v-if="data.episodes"> · {{ data.episodes }} 集</template>
            </p>

            <!-- Rating -->
            <div class="s-rating" v-if="data.rating">
              <span class="s-rating-num">{{ data.rating }}</span>
              <div class="s-rating-stars">
                <span class="star-icon" v-for="i in 5" :key="i"
                  :class="{ filled: i <= Math.round(parseFloat(data.rating || 0) / 2) }">★</span>
              </div>
            </div>

            <!-- Directors & Actors -->
            <div class="s-meta">
              <div class="s-meta-row" v-if="data.directors?.length">
                <span class="s-meta-label">导演</span>
                <span class="s-meta-value">{{ data.directors.join(' / ') }}</span>
              </div>
              <div class="s-meta-row" v-if="data.actors?.length">
                <span class="s-meta-label">主演</span>
                <span class="s-meta-value">{{ data.actors.slice(0, 6).join(' / ') }}</span>
              </div>
            </div>

            <!-- Genres -->
            <div class="s-genres" v-if="data.genres?.length">
              <span class="s-genre" v-for="g in data.genres" :key="g">{{ g }}</span>
            </div>

            <!-- Favorite -->
            <button class="s-fav-btn" @click="addFavorite">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
                <path d="M20.84 4.61a5.5 5.5 0 00-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 00-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 000-7.78z"/>
              </svg>
              收藏
            </button>
          </div>

          <!-- Right: Intro -->
          <div class="subject-right" v-if="displayIntro">
            <h4 class="s-intro-title">剧情简介</h4>
            <p class="s-intro-text">{{ displayIntro }}</p>
          </div>
        </div>

        <!-- ── Bottom Row: Episodes ── -->
        <div class="subject-bottom">
          <!-- Search loading -->
          <div v-if="searchLoading" class="search-ep-status">
            <span class="load-spinner"></span>
            正在搜索播放源...
          </div>

          <!-- Episodes -->
          <template v-else-if="detailData">
            <div class="episodes-section">
              <h3 class="sec-title">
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
            </div>
          </template>

          <!-- No results -->
          <div v-else-if="searched && !detailData" class="no-source-tip">
            <p>未找到可播放的源，可尝试手动搜索</p>
            <button class="s-fav-btn primary" @click="goSearch">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
                <circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35"/>
              </svg>
              去搜索
            </button>
          </div>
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

// Intro: try Douban first, fall back to site source detail
const displayIntro = computed(() => {
  return data.value?.intro || detailData.value?.intro || ''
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
    const btn = document.querySelector('.s-fav-btn')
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
/* ===== Douban-style Layout ===== */
.subject-top {
  display: flex;
  gap: 28px;
  margin-bottom: 32px;
}

/* ── Left: Title + Poster ── */
.subject-left {
  width: 200px;
  flex-shrink: 0;
}
.s-title {
  font-size: 22px;
  font-weight: 700;
  line-height: 1.3;
  margin-bottom: 12px;
  color: var(--text);
}
.s-poster {
  width: 100%;
  aspect-ratio: 2/3;
  border-radius: var(--radius);
  overflow: hidden;
  background: var(--bg3);
  box-shadow: var(--shadow);
}
.s-poster img {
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

/* ── Middle: Year, Rating, Crew ── */
.subject-mid {
  flex: 1;
  min-width: 0;
  padding-top: 4px;
}
.s-year {
  font-size: 14px;
  color: var(--text2);
  margin-bottom: 16px;
}

/* Rating */
.s-rating {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 18px;
}
.s-rating-num {
  font-size: 36px;
  font-weight: 700;
  color: var(--rating-color);
  line-height: 1;
}
.s-rating-stars {
  display: flex;
  gap: 2px;
}
.star-icon {
  font-size: 20px;
  color: var(--border);
  line-height: 1;
}
.star-icon.filled {
  color: var(--rating-color);
}

/* Meta */
.s-meta {
  margin-bottom: 12px;
}
.s-meta-row {
  display: flex;
  font-size: 13px;
  line-height: 1.7;
}
.s-meta-label {
  flex-shrink: 0;
  color: var(--text2);
  width: 40px;
}
.s-meta-value {
  color: var(--text);
}

/* Genres */
.s-genres {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 16px;
}
.s-genre {
  padding: 3px 12px;
  border-radius: 14px;
  border: 1px solid var(--accent);
  background: rgba(251,114,153,0.06);
  color: var(--accent);
  font-size: 12px;
}

/* Favorite button */
.s-fav-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 8px 18px;
  border-radius: 20px;
  border: 1px solid var(--border);
  background: var(--bg2);
  color: var(--accent);
  font-size: 13px;
  cursor: pointer;
  transition: all 0.2s;
}
.s-fav-btn:hover {
  background: var(--accent);
  color: #fff;
  border-color: var(--accent);
}
.s-fav-btn.primary {
  background: var(--accent);
  color: #fff;
  border-color: var(--accent);
}

/* ── Right: Intro ── */
.subject-right {
  width: 320px;
  flex-shrink: 0;
}
.s-intro-title {
  font-size: 15px;
  font-weight: 600;
  color: var(--text);
  margin-bottom: 8px;
}
.s-intro-text {
  font-size: 13px;
  line-height: 1.7;
  color: var(--text2);
  display: -webkit-box;
  -webkit-line-clamp: 12;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

/* ── Bottom: Episodes ── */
.subject-bottom {
  border-top: 1px solid var(--border);
  padding-top: 24px;
}
.episodes-section {
  max-width: 70%;
  margin-left: auto;
}
.sec-title {
  font-size: 16px;
  font-weight: 600;
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 14px;
}

.channel-block {
  margin-bottom: 12px;
}
.channel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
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
  background: var(--bg2);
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

/* ── Search status ── */
.search-ep-status {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 30px 0;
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

.no-source-tip {
  text-align: center;
  padding: 40px 20px;
  color: var(--text2);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
}

/* ── Error ── */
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

/* ── Skeleton ── */
.sk-top {
  display: flex;
  gap: 28px;
  padding-top: 20px;
}
.sk-cover {
  width: 200px;
  aspect-ratio: 2/3;
  border-radius: var(--radius);
  flex-shrink: 0;
}
.sk-mid {
  flex: 1;
  padding-top: 4px;
}
.sk-right {
  width: 320px;
  flex-shrink: 0;
}

/* ── Responsive ── */
@media (max-width: 860px) {
  .subject-top {
    flex-direction: column;
    gap: 16px;
  }
  .subject-left {
    width: 100%;
    display: flex;
    gap: 16px;
  }
  .s-poster {
    width: 120px;
  }
  .subject-right {
    width: 100%;
  }
  .episodes-section {
    max-width: 100%;
    margin-left: 0;
  }
}
</style>
