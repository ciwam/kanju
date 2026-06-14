<template>
  <div class="page home-page">
    <!-- No search bar here — it's in the header -->

    <!-- Skeleton -->
    <template v-if="initialLoading">
      <div v-for="n in 3" :key="n" class="section-block">
        <div class="sec-header"><span class="sk-hd"></span></div>
        <div class="grid-4">
          <div v-for="m in 8" :key="m" class="sk-card">
            <div class="sk-cover"></div>
            <div class="sk-txt"></div>
          </div>
        </div>
      </div>
    </template>

    <template v-else>
      <!-- Welcome empty -->
      <div v-if="allEmpty" class="welcome-empty">
        <div class="welcome-icon">🎬</div>
        <h3>欢迎使用 Tita</h3>
        <p>暂无内容，请先在设置中导入站源</p>
        <button class="welcome-btn" @click="$router.push('/sources')">去导入站源</button>
      </div>

      <!-- Category pills -->
      <div class="category-bar" v-if="!allEmpty">
        <span
          v-for="cat in categories"
          :key="cat.key"
          class="cat-pill"
          :class="{ active: activeCat === cat.key }"
          @click="switchCat(cat.key)"
        >{{ cat.label }}</span>
      </div>

      <!-- Content area -->
      <template v-if="activeCat === 'all' || activeCat === 'tv'">
        <section class="section-block" v-if="tvList.length">
          <div class="sec-header">
            <h2 class="sec-title">热门电视剧</h2>
          </div>
          <div class="grid-4">
            <div
              v-for="(item, i) in tvList"
              :key="'tv' + i"
              class="grid-card"
              @click="openDouban(item)"
            >
              <div class="grid-cover">
                <img v-if="item.cover" :src="item.cover" loading="lazy" @error="e => e.target.style.display='none'" />
                <span v-else class="no-cvr">暂无封面</span>
                <span v-if="item.rate" class="grid-rate">{{ item.rate }}</span>
              </div>
              <div class="grid-title">{{ item.title }}</div>
            </div>
          </div>
        </section>
      </template>

      <template v-if="activeCat === 'all' || activeCat === 'movie'">
        <section class="section-block" v-if="movieList.length">
          <div class="sec-header">
            <h2 class="sec-title">热门电影</h2>
          </div>
          <div class="grid-4">
            <div
              v-for="(item, i) in movieList"
              :key="'mv' + i"
              class="grid-card"
              @click="openDetail(item)"
            >
              <div class="grid-cover">
                <img v-if="item.cover" :src="item.cover" loading="lazy" @error="e => e.target.style.display='none'" />
                <span v-else class="no-cvr">暂无封面</span>
              </div>
              <div class="grid-title">{{ item.title }}</div>
            </div>
          </div>
        </section>
      </template>

      <template v-if="activeCat === 'all' || activeCat === 'anime'">
        <section class="section-block" v-if="animeList.length">
          <div class="sec-header">
            <h2 class="sec-title">热门动漫</h2>
          </div>
          <div class="grid-4">
            <div
              v-for="(item, i) in animeList"
              :key="'an' + i"
              class="grid-card"
              @click="openDetail(item)"
            >
              <div class="grid-cover">
                <img v-if="item.cover" :src="item.cover" loading="lazy" @error="e => e.target.style.display='none'" />
                <span v-else class="no-cvr">暂无封面</span>
              </div>
              <div class="grid-title">{{ item.title }}</div>
            </div>
          </div>
        </section>
      </template>

      <!-- Empty section hint -->
      <div v-if="!allEmpty && !tvList.length && !movieList.length && !animeList.length" class="empty-tip">
        内容加载中，请稍后重试
      </div>
    </template>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, onActivated } from 'vue'
import { useRouter } from 'vue-router'
import { api } from '../api'

const proxyCover = (url) => url ? `/api/proxy/image?url=${encodeURIComponent(url)}` : ''

const router = useRouter()
const activeCat = ref('all')
const initialLoading = ref(true)

const tvList = ref([])
const movieList = ref([])
const animeList = ref([])

const categories = [
  { key: 'all', label: '热门' },
  { key: 'anime', label: '动漫' },
  { key: 'movie', label: '电影' },
  { key: 'tv', label: '电视剧' },
  { key: 'variety', label: '综艺' },
  { key: 'doc', label: '纪录片' }
]

const allEmpty = computed(() =>
  !tvList.value.length && !movieList.value.length && !animeList.value.length
)

function switchCat(key) {
  activeCat.value = key
}

onMounted(() => loadAll())
onActivated(() => { if (!initialLoading.value) loadAll() })

async function loadAll() {
  initialLoading.value = true
  await Promise.allSettled([
    loadDouban('tv', '热门', tvList),
    loadDouban('movie', '热门', movieList),
    loadDouban('tv', '日本动画', animeList)
  ])
  initialLoading.value = false
}

async function loadDouban(type, tag, listRef) {
  try {
    const data = await api.getDouban(type, tag, 8)
    if (data.isSuccess && data.data) {
      listRef.value = data.data.map(item => ({
        title: item.title,
        cover: `/api/proxy/image?url=${encodeURIComponent(item.cover)}`,
        url: item.url,
        rate: item.rate
      }))
    }
  } catch { /* silent */ }
}

function openDetail(item) {
  router.push({
    name: 'Detail',
    query: { url: item.url || item.detail_url, title: item.title }
  })
}

function openDouban(item) {
  // Ratel link opens in new window — douban is for reference only
  window.open(item.url, '_blank')
}
</script>

<style scoped>
.home-page {
  max-width: 960px;
  margin: 0 auto;
  padding-top: 0;
}

/* Category pills */
.category-bar {
  display: flex;
  gap: 8px;
  padding: 12px 0;
  overflow-x: auto;
  scrollbar-width: none;
}
.category-bar::-webkit-scrollbar { display: none; }
.cat-pill {
  flex-shrink: 0;
  padding: 6px 18px;
  border-radius: 18px;
  border: 1px solid var(--border);
  background: transparent;
  color: var(--text2);
  font-size: 14px;
  cursor: pointer;
  transition: all 0.2s;
  white-space: nowrap;
}
.cat-pill:hover {
  border-color: var(--accent);
  color: var(--accent);
}
.cat-pill.active {
  background: var(--accent);
  color: #fff;
  border-color: var(--accent);
}

/* Sections */
.section-block {
  margin-bottom: 28px;
}
.sec-header {
  display: flex;
  align-items: center;
  margin-bottom: 12px;
}
.sec-title {
  font-size: 18px;
  font-weight: 700;
  position: relative;
  padding-left: 12px;
}
.sec-title::before {
  content: '';
  position: absolute;
  left: 0;
  top: 3px;
  bottom: 3px;
  width: 3px;
  background: var(--accent);
  border-radius: 2px;
}

/* Grid 4 columns */
.grid-4 {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 14px;
}
@media (max-width: 640px) {
  .grid-4 {
    grid-template-columns: repeat(2, 1fr);
    gap: 10px;
  }
}

.grid-card {
  cursor: pointer;
  transition: transform 0.2s;
}
.grid-card:hover {
  transform: translateY(-3px);
}

.grid-cover {
  position: relative;
  width: 100%;
  aspect-ratio: 2/3;
  border-radius: 8px;
  overflow: hidden;
  background: var(--bg3);
  display: flex;
  align-items: center;
  justify-content: center;
}
.grid-cover img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.no-cvr {
  font-size: 12px;
  color: var(--text2);
}
.grid-rate {
  position: absolute;
  top: 4px;
  right: 4px;
  padding: 2px 6px;
  border-radius: 4px;
  background: rgba(0,0,0,0.65);
  color: #ffc107;
  font-size: 12px;
  font-weight: 600;
}

.grid-title {
  margin-top: 6px;
  font-size: 13px;
  line-height: 1.3;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-align: center;
}

/* Skeleton */
.sk-hd {
  display: inline-block;
  width: 120px;
  height: 20px;
  border-radius: 4px;
  background: var(--border);
  animation: pulse 1.5s ease-in-out infinite;
}
.sk-card { }
.sk-cover {
  width: 100%;
  aspect-ratio: 2/3;
  border-radius: 8px;
  background: var(--border);
  animation: pulse 1.5s ease-in-out infinite;
}
.sk-txt {
  width: 70%;
  height: 13px;
  margin: 8px auto 0;
  border-radius: 4px;
  background: var(--border);
  animation: pulse 1.5s ease-in-out infinite;
}
@keyframes pulse {
  0%, 100% { opacity: 0.4; }
  50% { opacity: 0.8; }
}

/* Welcome */
.welcome-empty {
  text-align: center;
  padding: 60px 20px;
}
.welcome-icon { font-size: 48px; margin-bottom: 16px; }
.welcome-empty h3 { font-size: 20px; font-weight: 600; margin-bottom: 8px; }
.welcome-empty p { font-size: 14px; color: var(--text2); margin-bottom: 20px; }
.welcome-btn {
  padding: 10px 28px;
  border-radius: 8px;
  border: none;
  background: var(--accent);
  color: #fff;
  font-size: 15px;
  cursor: pointer;
}
</style>
