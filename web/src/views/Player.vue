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

onMounted(async () => {
  const url = route.query.url
  if (!url) return

  try {
    const data = await api.getPlayUrl(url)
    if (data.isSuccess) {
      videoUrl.value = data.url
      isIframe.value = data.type === 'iframe'
      if (!isIframe.value) {
        await nextTick()
        initPlayer(data.url, data.type)
      }
    } else {
      videoUrl.value = url
      isIframe.value = true
    }
  } catch {
    videoUrl.value = url
    isIframe.value = true
  }

  // Save history
  try {
    api.saveHistory({
      title: route.query.videoTitle || '',
      episodeTitle: route.query.title || '',
      playUrl: url,
      sourceUrl: route.query.sourceUrl || '',
      cover: route.query.cover || '',
      sourceName: ''
    })
  } catch {}
})

function initPlayer(url, type) {
  const container = document.getElementById('dplayer')
  if (!container) return

  const video = { url, type: 'auto' }

  if (type === 'm3u8' || url.includes('.m3u8')) {
    video.type = 'customHls'
    // 动态加载 hls.js，仅在 HLS 流时需要
    import('hls.js').then(({ default: Hls }) => {
      window.Hls = Hls
      dp = new DPlayer({ container, video, autoplay: true })
      dp.on('error', () => {
        isIframe.value = true
        videoUrl.value = url
      })
    })
    return
  }

  dp = new DPlayer({ container, video, autoplay: true })

  dp.on('error', () => {
    isIframe.value = true
    videoUrl.value = url
  })
}

onUnmounted(() => {
  if (dp) {
    dp.destroy()
    dp = null
  }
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
</style>
