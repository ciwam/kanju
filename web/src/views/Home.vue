<template>
  <div class="home-page">
    <!-- Skeleton Loading -->
    <template v-if="initialLoading">
      <div class="page">
        <div class="cat-skeleton">
          <span v-for="n in 7" :key="n" class="skeleton cat-sk"></span>
        </div>
        <div class="grid-5">
          <div v-for="n in 15" :key="n" class="sk-card">
            <div class="sk-cover"></div>
            <div class="sk-title"></div>
          </div>
        </div>
      </div>
    </template>

    <template v-else>
      <!-- Welcome empty state -->
      <div v-if="allEmpty" class="page welcome-empty">
        <div class="welcome-icon">
          <svg width="80" height="80" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" stroke-width="1.5">
            <rect x="2" y="2" width="20" height="20" rx="4"/><path d="M10 8l6 4-6 4V8z"/>
          </svg>
        </div>
        <h3>欢迎使用 Tita</h3>
        <p>暂无内容，请先在设置中导入站源</p>
        <button class="welcome-btn" @click="$router.push('/settings')">去导入站源</button>
      </div>

      <!-- Main Content -->
      <div class="page" v-else>
        <!-- Category Pills -->
        <div class="category-bar-wrap">
          <div class="category-bar" ref="catBarRef">
            <span
              v-for="cat in categories"
              :key="cat.key"
              class="cat-pill"
              :class="{ active: activeCat === cat.key }"
              @click="switchCat(cat.key)"
            >{{ cat.label }}</span>
          </div>
        </div>

        <!-- Section Header -->
        <div class="sec-header">
          <h2 class="sec-title">{{ currentCat.label }}</h2>
          <span class="sec-count" v-if="items.length">共 {{ items.length }}+ 部</span>
        </div>

        <!-- Video Grid -->
        <div class="grid-5" v-if="items.length">
          <div
            v-for="(item, i) in items"
            :key="i"
            class="video-card"
            @click="openDouban(item)"
          >
            <div class="cover-wrap">
              <img
                v-if="item.cover"
                :src="item.cover"
                loading="lazy"
                @error="e => e.target.style.display='none'"
              />
              <div v-else class="no-cover">
                <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="var(--text3)" stroke-width="1.5">
                  <rect x="2" y="2" width="20" height="20" rx="4"/><path d="M10 8l6 4-6 4V8z"/>
                </svg>
              </div>
              <!-- Rating badge -->
              <span v-if="item.rate && parseFloat(item.rate) > 0" class="rate-badge">
                <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor">
                  <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>
                </svg>
                {{ item.rate }}
              </span>
              <!-- Type tag -->
              <span class="type-tag">{{ currentCat.label }}</span>
            </div>
            <div class="card-info">
              <div class="card-title">{{ item.title }}</div>
            </div>
          </div>
        </div>

        <!-- Load More -->
        <div class="load-more-area">
          <div v-if="loadingMore" class="load-more-status">
            <span class="load-spinner"></span>
            加载中...
          </div>
          <div v-else-if="!hasMore && items.length" class="load-more-status end">— 已加载全部 —</div>
        </div>
      </div>
    </template>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { useRouter } from 'vue-router'
import { api } from '../api'

const router = useRouter()
const activeCat = ref('all')
const initialLoading = ref(true)
const loadingMore = ref(false)
const items = ref([])
const hasMore = ref(true)
const catBarRef = ref(null)

const categories = [
  { key: 'all', label: '综合', type: 'movie', tag: '综合' },
  { key: 'domestic', label: '国产剧', type: 'tv', tag: '国产剧' },
  { key: 'western', label: '欧美剧', type: 'tv', tag: '美剧' },
  { key: 'japanese', label: '日剧', type: 'tv', tag: '日剧' },
  { key: 'korean', label: '韩剧', type: 'tv', tag: '韩剧' },
  { key: 'anime', label: '动画', type: 'tv', tag: '日本动画' },
  { key: 'doc', label: '纪录片', type: 'tv', tag: '纪录片' }
]

const currentCat = computed(() => categories.find(c => c.key === activeCat.value) || categories[0])
const allEmpty = computed(() => !items.value.length)

function switchCat(key) {
  activeCat.value = key
  hasMore.value = true
  loadData()
}

onMounted(() => {
  loadData()
  window.addEventListener('scroll', onScroll)
})
onUnmounted(() => window.removeEventListener('scroll', onScroll))

let scrollTimer = null
function onScroll() {
  if (scrollTimer) return
  scrollTimer = setTimeout(() => {
    scrollTimer = null
    if (loadingMore.value || !hasMore.value) return
    const { scrollTop, scrollHeight, clientHeight } = document.documentElement
    if (scrollHeight - scrollTop - clientHeight < 400) {
      loadMore()
    }
  }, 200)
}

async function loadData() {
  const cat = currentCat.value
  initialLoading.value = true
  try {
    const data = await api.getDouban(cat.type, cat.tag, 20, 0)
    if (data.isSuccess && data.data) {
      items.value = data.data.map(mapItem)
      hasMore.value = data.data.length >= 20
    } else {
      items.value = []
      hasMore.value = false
    }
  } catch { /* silent */ }
  initialLoading.value = false
}

async function loadMore() {
  const cat = currentCat.value
  loadingMore.value = true
  try {
    const data = await api.getDouban(cat.type, cat.tag, 20, items.value.length)
    if (data.isSuccess && data.data && data.data.length) {
      items.value.push(...data.data.map(mapItem))
      hasMore.value = data.data.length >= 20
    } else {
      hasMore.value = false
    }
  } catch { /* silent */ }
  loadingMore.value = false
}

function mapItem(item) {
  return {
    title: item.title,
    cover: `/api/proxy/image?url=${encodeURIComponent(item.cover)}`,
    rawCover: item.cover,
    url: item.url,
    rate: item.rate
  }
}

function openDouban(item) {
  const id = item.url.match(/subject\/(\d+)/)?.[1]
  if (id) router.push({ path: `/subject/${id}`, query: { cover: item.rawCover } })
}
</script>

<style scoped>
/* ===== Layout ===== */
.home-page {
  min-height: calc(100vh - var(--header-h));
}

/* ===== Welcome Empty ===== */
.welcome-empty {
  text-align: center;
  padding: 80px 20px;
}
.welcome-icon { margin-bottom: 20px; }
.welcome-empty h3 { font-size: 22px; font-weight: 600; margin-bottom: 10px; }
.welcome-empty p { font-size: 14px; color: var(--text2); margin-bottom: 24px; }
.welcome-btn {
  padding: 10px 32px;
  border-radius: 20px;
  border: none;
  background: var(--accent);
  color: #fff;
  font-size: 15px;
  font-weight: 500;
  cursor: pointer;
  transition: opacity 0.2s;
}
.welcome-btn:hover { opacity: 0.85; }

/* ===== Category Pills ===== */
.category-bar-wrap {
  margin-bottom: 16px;
  position: sticky;
  top: 0;
  z-index: 10;
  background: var(--bg);
  padding: 12px 0 8px;
}
.category-bar {
  display: flex;
  gap: 8px;
  overflow-x: auto;
  scrollbar-width: none;
  -webkit-overflow-scrolling: touch;
}
.category-bar::-webkit-scrollbar { display: none; }
.cat-skeleton {
  display: flex;
  gap: 8px;
  margin-bottom: 16px;
}
.cat-sk {
  width: 72px;
  height: 32px;
  border-radius: 16px;
}
.cat-pill {
  flex-shrink: 0;
  padding: 6px 20px;
  border-radius: 20px;
  border: 1px solid var(--border);
  background: var(--bg2);
  color: var(--text2);
  font-size: 14px;
  cursor: pointer;
  transition: all 0.25s;
  white-space: nowrap;
  user-select: none;
}
.cat-pill:hover {
  border-color: var(--accent);
  color: var(--accent);
  background: rgba(251,114,153,0.05);
}
.cat-pill.active {
  background: var(--accent);
  color: #fff;
  border-color: var(--accent);
}

/* ===== Section Header ===== */
.sec-header {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  margin-bottom: 14px;
}
.sec-title {
  font-size: 20px;
  font-weight: 700;
  color: var(--text);
}
.sec-count {
  font-size: 13px;
  color: var(--text2);
}

/* ===== Video Grid (5 columns) ===== */
.grid-5 {
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  gap: 16px;
}
@media (max-width: 1100px) {
  .grid-5 { grid-template-columns: repeat(4, 1fr); }
}
@media (max-width: 800px) {
  .grid-5 { grid-template-columns: repeat(3, 1fr); }
}
@media (max-width: 540px) {
  .grid-5 { grid-template-columns: repeat(2, 1fr); gap: 10px; }
}

/* ===== Video Card ===== */
.video-card {
  cursor: pointer;
  border-radius: var(--radius);
  overflow: hidden;
  background: var(--card);
  transition: transform 0.25s, box-shadow 0.25s;
}
.video-card:hover {
  transform: translateY(-4px);
  box-shadow: var(--shadow-hover);
}

.cover-wrap {
  position: relative;
  width: 100%;
  aspect-ratio: 3 / 4;
  overflow: hidden;
  background: var(--bg3);
  display: flex;
  align-items: center;
  justify-content: center;
}
.cover-wrap img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  transition: transform 0.35s;
}
.video-card:hover .cover-wrap img {
  transform: scale(1.05);
}
.no-cover {
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--text3);
}

/* Rating badge */
.rate-badge {
  position: absolute;
  top: 6px;
  left: 6px;
  padding: 2px 6px;
  border-radius: 4px;
  background: rgba(0,0,0,0.7);
  color: var(--rating-color);
  font-size: 11px;
  font-weight: 700;
  display: flex;
  align-items: center;
  gap: 2px;
  line-height: 1.4;
}

/* Type tag */
.type-tag {
  position: absolute;
  bottom: 6px;
  left: 6px;
  padding: 2px 8px;
  border-radius: 4px;
  background: rgba(0,0,0,0.65);
  color: #fff;
  font-size: 10px;
  font-weight: 500;
  line-height: 1.5;
}

/* Card info */
.card-info {
  padding: 8px 10px 10px;
}
.card-title {
  font-size: 13px;
  font-weight: 500;
  line-height: 1.4;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--text);
}

/* ===== Load More ===== */
.load-more-area {
  padding: 24px 0 40px;
}
.load-more-status {
  text-align: center;
  font-size: 13px;
  color: var(--text2);
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
}
.load-more-status.end {
  opacity: 0.5;
}
.load-spinner {
  display: inline-block;
  width: 14px;
  height: 14px;
  border: 2px solid var(--border);
  border-top-color: var(--accent);
  border-radius: 50%;
  animation: spin 0.7s linear infinite;
}
@keyframes spin {
  to { transform: rotate(360deg); }
}

/* ===== Skeleton ===== */
.sk-card {
  border-radius: var(--radius);
  overflow: hidden;
}
.sk-cover {
  width: 100%;
  aspect-ratio: 3/4;
  border-radius: var(--radius);
  background: var(--border);
  animation: bili-pulse 1.5s ease-in-out infinite;
}
.sk-title {
  width: 70%;
  height: 13px;
  margin: 10px auto 4px;
  border-radius: 4px;
  background: var(--border);
  animation: bili-pulse 1.5s ease-in-out infinite;
}

/* ===== Mobile Adjustments ===== */
@media (max-width: 768px) {
  .category-bar-wrap {
    top: 0;
    padding: 8px 0 6px;
  }
  .cat-pill {
    padding: 5px 14px;
    font-size: 13px;
  }
  .sec-title {
    font-size: 16px;
  }
  .card-info {
    padding: 6px 8px 8px;
  }
  .card-title {
    font-size: 12px;
  }
  .load-more-area {
    padding: 16px 0 20px;
  }
}
</style>
