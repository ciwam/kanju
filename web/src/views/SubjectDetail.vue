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
      <div class="page subject-detail">
        <!-- ── Title row ── -->
        <div class="detail-header">
          <h1 class="dt-title">{{ data.title }}</h1>
          <p class="dt-subtitle" v-if="data.year || data.region || data.duration || data.episodes">
            <template v-if="data.year">{{ data.year }}</template>
            <template v-if="data.region"> · {{ data.region }}</template>
            <template v-if="data.duration"> · {{ data.duration }}</template>
            <template v-if="data.episodes"> · {{ data.episodes }} 集</template>
          </p>
        </div>

        <!-- ── Main: poster + info side by side ── -->
        <div class="detail-main">
          <div class="dm-poster">
            <img v-if="coverSrc" :src="coverSrc" @error="e => e.target.style.display='none'" />
            <div v-else class="poster-ph">
              <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="var(--text3)" stroke-width="1.5">
                <rect x="2" y="2" width="20" height="20" rx="4"/><path d="M10 8l6 4-6 4V8z"/>
              </svg>
            </div>
          </div>
          <div class="dm-info">
            <!-- Rating -->
            <div class="dm-rating" v-if="data.rating">
              <span class="dm-rating-num">{{ data.rating }}</span>
              <div class="dm-stars">
                <span class="dm-star" v-for="i in 5" :key="i"
                  :class="{ on: i <= Math.round(parseFloat(data.rating || 0) / 2) }">★</span>
              </div>
            </div>

            <!-- Directors -->
            <div class="dm-meta" v-if="data.directors?.length">
              <span class="dm-label">导演</span>
              <span class="dm-value">{{ data.directors.join(' / ') }}</span>
            </div>
            <div class="dm-meta" v-if="data.actors?.length">
              <span class="dm-label">主演</span>
              <span class="dm-value">{{ data.actors.slice(0, 6).join(' / ') }}</span>
            </div>

            <!-- Genres -->
            <div class="dm-genres" v-if="data.genres?.length">
              <span class="dm-genre" v-for="g in data.genres" :key="g">{{ g }}</span>
            </div>

            <!-- Actions -->
            <div class="dm-actions">
              <button class="dm-fav" :class="{ favorited: isFavorited, primary: !isFavorited }" @click="toggleFavorite">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M20.84 4.61a5.5 5.5 0 00-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 00-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 000-7.78z"/>
                </svg>
                {{ isFavorited ? '已收藏' : '收藏' }}
              </button>
            </div>
          </div>
        </div>

        <!-- ── Intro ── -->
        <div class="detail-intro" v-if="displayIntro">
          <p class="di-text">{{ displayIntro }}</p>
        </div>

        <!-- ── Episodes ── -->
        <div class="detail-episodes">
          <div v-if="searchLoading" class="ep-status">
            <span class="ep-spinner"></span>
            正在搜索播放源...
          </div>

          <template v-else-if="detailData">
            <h3 class="ep-heading">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <polygon points="5 3 19 12 5 21 5 3"/>
              </svg>
              在线播放
            </h3>
            <div v-for="(ch, ci) in detailData.channels" :key="ci" class="ep-channel">
              <div class="ep-ch-hd">
                <span class="ep-ch-name">{{ ch.name || '线路 ' + (ci + 1) }}</span>
                <span class="ep-ch-count" v-if="ch.episodes?.length">{{ ch.episodes.length }} 集</span>
              </div>
              <div class="ep-grid">
                <button v-for="(ep, ei) in ch.episodes" :key="ei" class="ep-btn" @click="play(ep)">
                  {{ ep.title || '第' + (ei + 1) + '集' }}
                </button>
              </div>
            </div>
          </template>

          <div v-else-if="searched && !detailData" class="ep-none">
            <p>未找到可播放的源</p>
            <button class="dm-fav primary" @click="goSearch">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
                <circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35"/>
              </svg>
              去搜索
            </button>
          </div>
        </div>
      </div>
    </template>  </div>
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
const isFavorited = ref(false)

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

  // Step 3: Check if already favorited
  try {
    const favRes = await api.getFavorites()
    if (favRes.isSuccess && favRes.data) {
      isFavorited.value = favRes.data.some(f => f.detailUrl === data.value?.url)
    }
  } catch { /* silent */ }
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
      const detailRes = await api.getDetail(first.url, '', title)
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
      sourceUrl: data.value?.url || '',
      cover: data.value?.cover || ''
    }
  })
}

function goSearch() {
  if (data.value?.title) {
    router.push({ name: 'Search', query: { q: data.value.title } })
  }
}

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
/* ===== Title ===== */
.detail-header {
  margin-bottom: 20px;
}
.dt-title {
  font-size: 24px;
  font-weight: 700;
  line-height: 1.3;
  margin-bottom: 6px;
  color: var(--text);
}
.dt-subtitle {
  font-size: 14px;
  color: var(--text2);
}

/* ===== Poster + Info ===== */
.detail-main {
  display: flex;
  gap: 24px;
  margin-bottom: 24px;
}
.dm-poster {
  width: 160px;
  flex-shrink: 0;
  aspect-ratio: 2/3;
  border-radius: var(--radius);
  overflow: hidden;
  background: var(--bg3);
  box-shadow: var(--shadow);
}
.dm-poster img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.poster-ph {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--bg3);
}

.dm-info {
  flex: 1;
  min-width: 0;
  padding-top: 2px;
}

/* Rating */
.dm-rating {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 16px;
}
.dm-rating-num {
  font-size: 34px;
  font-weight: 700;
  color: var(--rating-color);
  line-height: 1;
}
.dm-stars {
  display: flex;
  gap: 3px;
}
.dm-star {
  font-size: 20px;
  color: var(--border);
  line-height: 1;
}
.dm-star.on {
  color: var(--rating-color);
}

/* Meta */
.dm-meta {
  font-size: 14px;
  line-height: 1.8;
  display: flex;
}
.dm-label {
  flex-shrink: 0;
  color: var(--text2);
  width: 44px;
}
.dm-value {
  color: var(--text);
  flex: 1;
}

/* Genres */
.dm-genres {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 12px;
  margin-bottom: 14px;
}
.dm-genre {
  padding: 3px 12px;
  border-radius: 14px;
  border: 1px solid var(--accent);
  background: rgba(251,114,153,0.06);
  color: var(--accent);
  font-size: 12px;
}

/* Favorite btn */
.dm-actions {
  display: flex;
  gap: 10px;
}
.dm-fav {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 8px 20px;
  border-radius: 20px;
  border: 1px solid var(--border);
  background: var(--bg2);
  color: var(--accent);
  font-size: 13px;
  cursor: pointer;
  transition: all 0.2s;
}
.dm-fav:hover {
  background: var(--accent);
  color: #fff;
  border-color: var(--accent);
}
.dm-fav.primary {
  background: var(--accent);
  color: #fff;
  border-color: var(--accent);
}
.dm-fav.favorited {
  background: var(--bg2);
  color: var(--accent);
  border: 1px solid var(--accent);
}
.dm-fav.favorited:hover {
  background: rgba(251,114,153,0.08);
}

/* ===== Intro ===== */
.detail-intro {
  background: var(--card);
  border-radius: var(--radius);
  padding: 16px 20px;
  margin-bottom: 28px;
  box-shadow: var(--shadow);
}
.di-text {
  font-size: 14px;
  line-height: 1.7;
  color: var(--text);
  letter-spacing: 0.3px;
}

/* ===== Episodes ===== */
.detail-episodes {
  border-top: 1px solid var(--border);
  padding-top: 20px;
}
.ep-heading {
  font-size: 16px;
  font-weight: 600;
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 16px;
  color: var(--text);
}
.ep-channel {
  margin-bottom: 14px;
}
.ep-ch-hd {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
}
.ep-ch-name {
  font-size: 14px;
  font-weight: 600;
  color: var(--accent);
}
.ep-ch-count {
  font-size: 12px;
  color: var(--text2);
}
.ep-grid {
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
}
.ep-btn:hover {
  border-color: var(--accent);
  color: var(--accent);
  background: rgba(251,114,153,0.06);
}
.ep-btn:active {
  transform: scale(0.96);
}

/* Status */
.ep-status {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 30px 0;
  color: var(--text2);
  font-size: 14px;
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
.ep-none {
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
.sk-top {
  display: flex;
  gap: 24px;
  padding-top: 16px;
}
.sk-cover {
  width: 160px;
  aspect-ratio: 2/3;
  border-radius: var(--radius);
  flex-shrink: 0;
}
.sk-mid {
  flex: 1;
  padding-top: 4px;
}
.sk-right {
  width: 280px;
  flex-shrink: 0;
}

/* ===== Responsive ===== */
@media (max-width: 700px) {
  .detail-main {
    flex-direction: column;
  }
  .dm-poster {
    width: 120px;
  }
  .sk-top {
    flex-wrap: wrap;
  }
  /* Mobile enhancements */
  .subject-detail {
    padding: 12px;
  }
  .dt-title {
    font-size: 20px;
  }
  .dm-poster {
    width: 100px;
    margin-bottom: 8px;
  }
  .dm-rating-num {
    font-size: 28px;
  }
  .dm-star {
    font-size: 18px;
  }
  .dm-meta {
    font-size: 13px;
  }
  .detail-intro {
    padding: 12px 16px;
    margin-bottom: 20px;
  }
  .detail-episodes {
    margin-bottom: 24px;
  }
  .ep-btn {
    padding: 6px 12px;
    font-size: 12px;
  }
  .sk-cover {
    width: 120px;
  }
}
</style>
