<template>
  <div class="page home-page">
    <!-- Search Banner -->
    <div class="search-banner">
      <div class="search-box">
        <input v-model="keyword" type="text" placeholder="搜索视频..." @keypress.enter="doSearch" />
        <button @click="doSearch">搜索</button>
      </div>
      <div class="hot-tags" v-if="hotTags.length">
        <span class="hot-label">热门</span>
        <span
          v-for="tag in hotTags"
          :key="tag"
          class="hot-tag"
          @click="searchTag(tag)"
        >{{ tag }}</span>
      </div>
    </div>

    <!-- Loading skeleton for initial load -->
    <template v-if="initialLoading">
      <div v-for="n in 3" :key="n" class="home-section">
        <div class="section-header"><span class="skeleton-title"></span></div>
        <div class="scroll-track">
          <div v-for="m in 5" :key="m" class="skeleton-card">
            <div class="skeleton-cover"></div>
            <div class="skeleton-text"></div>
          </div>
        </div>
      </div>
    </template>

    <!-- Content Sections -->
    <template v-else>
      <!-- All sections empty: fresh install -->
      <div v-if="allEmpty" class="welcome-empty">
        <div class="welcome-icon">🎬</div>
        <h3>欢迎使用 Tita</h3>
        <p>请先在设置中导入站源，然后搜索你喜欢的视频</p>
        <button class="welcome-btn" @click="$router.push('/sources')">去导入站源</button>
      </div>

      <!-- Featured Section -->
      <section class="home-section" v-if="featured.length">
        <SectionHeader title="热门推荐" />
        <div class="scroll-wrapper">
          <div class="scroll-track">
            <VideoCard
              v-for="(item, i) in featured"
              :key="'f' + i"
              :title="item.title"
              :cover="item.cover"
              :tag="item.sourceName"
              size="md"
              @click="openDetail(item)"
            />
          </div>
        </div>
      </section>

      <!-- Recent History -->
      <section class="home-section" v-if="historyList.length">
        <SectionHeader title="最近播放" linkTo="/history" />
        <div class="scroll-wrapper">
          <div class="scroll-track">
            <VideoCard
              v-for="h in historyList"
              :key="'h' + h.id"
              :title="h.title"
              :cover="h.cover"
              :subtitle="h.episode_title"
              size="md"
              @click="playHistory(h)"
            />
          </div>
        </div>
      </section>

      <!-- Favorites -->
      <section class="home-section" v-if="favoritesList.length">
        <SectionHeader title="我的收藏" linkTo="/favorites" />
        <div class="scroll-wrapper">
          <div class="scroll-track">
            <VideoCard
              v-for="f in favoritesList"
              :key="'fav' + f.id"
              :title="f.title"
              :cover="f.cover"
              size="md"
              @click="openDetail(f)"
            />
          </div>
        </div>
      </section>

      <!-- Live Channels -->
      <section class="home-section" v-if="liveChannels.length">
        <SectionHeader title="直播推荐" linkTo="/live" />
        <div class="scroll-wrapper">
          <div class="scroll-track">
            <div
              v-for="ch in liveChannels"
              :key="'l' + ch.id"
              class="live-mini-card"
              @click="playLive(ch)"
            >
              <div class="live-icon">{{ ch.group_name === '电视' ? '📺' : '🔴' }}</div>
              <div class="live-name">{{ ch.name }}</div>
              <div class="live-group">{{ ch.group_name }}</div>
            </div>
          </div>
        </div>
      </section>
    </template>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, onActivated } from 'vue'
import { useRouter } from 'vue-router'
import { api } from '../api'
import VideoCard from '../components/VideoCard.vue'
import SectionHeader from '../components/SectionHeader.vue'

const router = useRouter()
const keyword = ref('')

const featured = ref([])
const historyList = ref([])
const favoritesList = ref([])
const liveChannels = ref([])
const initialLoading = ref(true)

const hotTags = ['动漫', '电影', '电视剧', '综艺', '纪录片', '游戏']

const allEmpty = computed(() =>
  !featured.value.length &&
  !historyList.value.length &&
  !favoritesList.value.length &&
  !liveChannels.value.length
)

onMounted(() => loadAll())

// keep-alive: refresh data when returning to home
onActivated(() => {
  // Only reload if we already loaded once (avoid double-fetch on mount)
  if (!initialLoading.value) loadAll()
})

async function loadAll() {
  initialLoading.value = true
  await Promise.allSettled([
    loadFeatured(),
    loadHistory(),
    loadFavorites(),
    loadLive()
  ])
  initialLoading.value = false
}

async function loadFeatured() {
  try {
    const data = await api.search('热门推荐')
    if (data.isSuccess) {
      featured.value = (data.data || []).slice(0, 8)
    }
  } catch { /* silent */ }
}

async function loadHistory() {
  try {
    const data = await api.getHistory()
    historyList.value = data.isSuccess ? (data.data || []).slice(0, 8) : []
  } catch { /* silent */ }
}

async function loadFavorites() {
  try {
    const data = await api.getFavorites()
    favoritesList.value = data.isSuccess ? (data.data || []).slice(0, 8) : []
  } catch { /* silent */ }
}

async function loadLive() {
  try {
    const data = await api.getLiveChannels()
    if (data.isSuccess && data.data) {
      // Mix channels from different groups for variety
      liveChannels.value = data.data.slice(0, 8)
    }
  } catch { /* silent */ }
}

function doSearch() {
  if (!keyword.value.trim()) return
  router.push({ name: 'Search', query: { q: keyword.value.trim() } })
}

function searchTag(tag) {
  keyword.value = tag
  router.push({ name: 'Search', query: { q: tag } })
}

function openDetail(item) {
  router.push({
    name: 'Detail',
    query: { url: item.url || item.detail_url, title: item.title }
  })
}

function playHistory(h) {
  router.push({
    name: 'Player',
    query: {
      url: h.play_url,
      title: h.episode_title,
      videoTitle: h.title,
      sourceUrl: h.source_url
    }
  })
}

function playLive(ch) {
  router.push({
    name: 'Player',
    query: { url: ch.url, title: ch.name, videoTitle: ch.name }
  })
}
</script>

<style scoped>
.home-page {
  padding-top: 4px;
}

/* ===== Search Banner ===== */
.search-banner {
  margin-bottom: 20px;
}
.search-box {
  display: flex;
  gap: 8px;
  margin-bottom: 10px;
}
.search-box input {
  flex: 1;
  padding: 10px 14px;
  border-radius: 8px;
  border: 1px solid var(--border);
  background: var(--bg2);
  color: var(--text);
  font-size: 15px;
  outline: none;
  transition: border-color 0.2s;
}
.search-box input:focus { border-color: var(--accent); }
.search-box button {
  padding: 10px 22px;
  border-radius: 8px;
  border: none;
  background: var(--accent);
  color: white;
  font-size: 15px;
  cursor: pointer;
  transition: opacity 0.2s;
}
.search-box button:hover { opacity: 0.9; }

.hot-tags {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}
.hot-label {
  font-size: 12px;
  color: var(--text2);
  flex-shrink: 0;
}
.hot-tag {
  padding: 4px 12px;
  border-radius: 14px;
  border: 1px solid var(--border);
  background: transparent;
  color: var(--text2);
  font-size: 12px;
  cursor: pointer;
  transition: all 0.2s;
  white-space: nowrap;
}
.hot-tag:hover {
  border-color: var(--accent);
  color: var(--accent);
  background: rgba(233, 69, 96, 0.08);
}

/* ===== Sections ===== */
.home-section {
  margin-bottom: 24px;
}

/* ===== Horizontal Scroll ===== */
.scroll-wrapper {
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: none;
  -ms-overflow-style: none;
  margin: 0 -12px;
  padding: 0 12px;
}
.scroll-wrapper::-webkit-scrollbar { display: none; }
.scroll-track {
  display: flex;
  gap: 12px;
  width: max-content;
  padding-bottom: 4px;
}

/* ===== Welcome Empty State ===== */
.welcome-empty {
  text-align: center;
  padding: 48px 20px;
}
.welcome-icon {
  font-size: 48px;
  margin-bottom: 16px;
}
.welcome-empty h3 {
  font-size: 20px;
  font-weight: 600;
  margin-bottom: 8px;
  color: var(--text);
}
.welcome-empty p {
  font-size: 14px;
  color: var(--text2);
  line-height: 1.5;
  margin-bottom: 20px;
}
.welcome-btn {
  padding: 10px 28px;
  border-radius: 8px;
  border: none;
  background: var(--accent);
  color: white;
  font-size: 15px;
  cursor: pointer;
  transition: opacity 0.2s;
}
.welcome-btn:hover { opacity: 0.9; }

/* ===== Live Mini Card ===== */
.live-mini-card {
  width: 110px;
  padding: 16px 10px;
  border-radius: 10px;
  background: var(--card);
  text-align: center;
  cursor: pointer;
  transition: all 0.2s;
  flex-shrink: 0;
}
.live-mini-card:hover {
  background: var(--bg3);
  transform: translateY(-2px);
}
.live-icon { font-size: 28px; margin-bottom: 6px; }
.live-name {
  font-size: 13px;
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.live-group {
  font-size: 11px;
  color: var(--text2);
  margin-top: 2px;
}

/* ===== Skeleton Loading ===== */
.skeleton-title {
  display: inline-block;
  width: 100px;
  height: 18px;
  border-radius: 4px;
  background: var(--border);
  animation: pulse 1.5s ease-in-out infinite;
}
.skeleton-card {
  width: 140px;
  flex-shrink: 0;
}
.skeleton-cover {
  width: 100%;
  aspect-ratio: 2/3;
  border-radius: 8px;
  background: var(--border);
  animation: pulse 1.5s ease-in-out infinite;
}
.skeleton-text {
  width: 80%;
  height: 13px;
  margin-top: 8px;
  border-radius: 4px;
  background: var(--border);
  animation: pulse 1.5s ease-in-out infinite;
}

@keyframes pulse {
  0%, 100% { opacity: 0.4; }
  50% { opacity: 0.8; }
}
</style>
