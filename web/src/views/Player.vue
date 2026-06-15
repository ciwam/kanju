<template>
  <div class="player-page">
    <div v-if="isIframe" class="iframe-container">
      <iframe :src="videoUrl" allowfullscreen></iframe>
    </div>
    <div v-else id="dplayer" class="dplayer-container"></div>
  </div>
</template>

<script setup>
import { ref, onMounted, onUnmounted, nextTick } from 'vue'
import { useRoute } from 'vue-router'
import { api } from '../api'
import DPlayer from 'dplayer'

const route = useRoute()
const videoUrl = ref('')
const isIframe = ref(false)
let dp = null
let saveTimer = null
/** Chain of save promises to avoid race conditions */
let saveChain = Promise.resolve()

// Snapshot route query values at mount time — route.query changes reactively
// when the user navigates away, so we must not read it from onUnmounted/timers.
let snapTitle = ''
let snapEpisodeTitle = ''
let snapPlayUrl = ''
let snapSourceUrl = ''
let snapCover = ''

function doSaveHistory(position = 0, duration = 0) {
  // Chain saves sequentially so concurrent calls don't race each other
  saveChain = saveChain.then(() =>
    api.saveHistory({
      title: snapTitle,
      episodeTitle: snapEpisodeTitle,
      playUrl: snapPlayUrl,
      sourceUrl: snapSourceUrl,
      cover: snapCover,
      sourceName: '',
      position: Math.floor(position),
      duration: Math.floor(duration)
    }).catch(() => {})
  )
  return saveChain
}

function onBeforeUnload() {
  if (dp && dp.video) {
    doSaveHistory(dp.video.currentTime || 0, dp.video.duration || 0)
  } else {
    doSaveHistory()
  }
}

onMounted(async () => {
  // Take a snapshot of route query values so they survive page transitions
  snapTitle = route.query.videoTitle || ''
  snapEpisodeTitle = route.query.title || ''
  snapPlayUrl = route.query.url || ''
  snapSourceUrl = route.query.sourceUrl || ''
  snapCover = route.query.cover || ''
  const startPos = parseInt(route.query.startPos) || 0

  const url = route.query.url
  if (!url) return

  try {
    const data = await api.getPlayUrl(url)
    if (data.isSuccess) {
      videoUrl.value = data.url
      isIframe.value = data.type === 'iframe'
      if (!isIframe.value) {
        await nextTick()
        initPlayer(data.url, data.type, startPos)
      }
    } else {
      videoUrl.value = url
      isIframe.value = true
    }
  } catch {
    videoUrl.value = url
    isIframe.value = true
  }

  window.addEventListener('beforeunload', onBeforeUnload)
})

function initPlayer(url, type, startPos = 0) {
  const container = document.getElementById('dplayer')
  if (!container) return

  const video = { url, type: 'auto' }
  let seeked = false

  function trySeek() {
    if (seeked || startPos <= 0) return
    if (dp && dp.video && dp.video.duration && dp.video.duration > 0) {
      seeked = true
      dp.seek(startPos)
    }
  }

  function setupSeek() {
    if (!dp || !dp.video) return
    // Try multiple events for reliability
    dp.video.addEventListener('loadedmetadata', trySeek)
    dp.video.addEventListener('canplay', trySeek)
    // Also try after a short delay as fallback
    setTimeout(trySeek, 500)
    setTimeout(trySeek, 1500)
    // Save initial history entry once playback actually starts
    dp.on('playing', function saveInitial() {
      doSaveHistory(dp.video?.currentTime || startPos, dp.video?.duration || 0)
      dp.off('playing', saveInitial)
    })
  }

  if (type === 'm3u8' || url.includes('.m3u8')) {
    video.type = 'customHls'
    import('hls.js').then(({ default: Hls }) => {
      window.Hls = Hls
      dp = new DPlayer({ container, video, autoplay: true })
      setupSeek()
      dp.on('error', () => {
        isIframe.value = true
        videoUrl.value = url
      })
    })
    return
  }

  dp = new DPlayer({ container, video, autoplay: true })
  setupSeek()

  // Save on pause with current position
  dp.on('pause', () => {
    doSaveHistory(dp.video?.currentTime || 0, dp.video?.duration || 0)
  })

  dp.on('error', () => {
    isIframe.value = true
    videoUrl.value = url
  })

  // Periodic save every 15 seconds during playback
  saveTimer = setInterval(() => {
    if (dp && dp.video && !dp.video.paused) {
      doSaveHistory(dp.video.currentTime || 0, dp.video.duration || 0)
    }
  }, 15000)
}

onUnmounted(() => {
  if (dp) {
    doSaveHistory(dp.video?.currentTime || 0, dp.video?.duration || 0)
    dp.destroy()
    dp = null
  }
  if (saveTimer) {
    clearInterval(saveTimer)
    saveTimer = null
  }
  window.removeEventListener('beforeunload', onBeforeUnload)
})
</script>

<style scoped>
.player-page {
  width: 100%;
  height: 100vh;
  background: #000;
}
.iframe-container {
  width: 100%;
  height: 100%;
}
.iframe-container iframe {
  width: 100%;
  height: 100%;
  border: none;
}
.dplayer-container {
  width: 100%;
  height: 100%;
}

/* Mobile - full screen safe area */
@media (max-width: 768px) {
  .player-page {
    padding-top: var(--safe-bottom);
  }
}
</style>
