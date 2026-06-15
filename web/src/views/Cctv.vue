<template>
  <div class="cctv-page">
    <div class="cctv-layout">
      <div class="player-area">
        <div v-if="!currentChannel" class="player-placeholder">
          <svg width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="var(--text3)" stroke-width="1.5">
            <rect x="2" y="2" width="20" height="20" rx="4"/><path d="M10 8l6 4-6 4V8z"/>
          </svg>
          <p>选择频道开始播放</p>
        </div>
        <div v-else id="dplayer" class="dplayer-container"></div>
      </div>
      <div class="channel-sidebar">
        <div class="sidebar-header">
          <h3>频道列表</h3>
        </div>
        <div class="channel-list">
          <div
            v-for="ch in channels"
            :key="ch.name"
            class="channel-item"
            :class="{ active: currentChannel?.name === ch.name }"
            @click="selectChannel(ch)"
          >
            <span class="channel-icon">📺</span>
            <span class="channel-name">{{ ch.name }}</span>
          </div>
        </div>
      </div>
    </div>

    <!-- Toast -->
    <Transition name="toast">
      <div v-if="toastMsg" class="toast">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/>
          <polyline points="22 4 12 14.01 9 11.01"/>
        </svg>
        <span>{{ toastMsg }}</span>
      </div>
    </Transition>
  </div>
</template>

<script setup>
import { ref, onMounted, onUnmounted, nextTick } from 'vue'
import { useRoute } from 'vue-router'
import DPlayer from 'dplayer'
import { api } from '../api'

const route = useRoute()
const channels = ref([])
const currentChannel = ref(null)
const toastMsg = ref('')
let dp = null
let checkTimer = null

onMounted(async () => {
  try {
    const data = await api.getLiveChannels()
    if (data.isSuccess && data.data) {
      channels.value = data.data.filter(c => c.name.includes('CCTV'))
      if (channels.value.length) {
        const target = route.query.ch || 'CCTV1'
        const found = channels.value.find(c => c.name === target) || channels.value[0]
        selectChannel(found)
      }
    }
  } catch {}

  checkSourcesAsync()
})

function selectChannel(ch) {
  currentChannel.value = ch
  if (dp) {
    dp.destroy()
    dp = null
  }
  nextTick(() => initPlayer(ch.url))
}

function initPlayer(url) {
  const container = document.getElementById('dplayer')
  if (!container) return

  if (url.includes('.m3u8')) {
    import('hls.js').then(({ default: Hls }) => {
      window.Hls = Hls
      dp = new DPlayer({
        container,
        video: { url, type: 'customHls' },
        autoplay: true
      })
      dp.on('error', () => {})
    })
  } else {
    dp = new DPlayer({
      container,
      video: { url, type: 'auto' },
      autoplay: true
    })
    dp.on('error', () => {})
  }
}

async function checkSourcesAsync() {
  try {
    const res = await api.checkLiveChannels()
    if (res.isSuccess && res.updated && res.updated.length) {
      const refreshed = await api.getLiveChannels()
      if (refreshed.isSuccess && refreshed.data) {
        channels.value = refreshed.data.filter(c => c.name.includes('CCTV'))
        if (currentChannel.value) {
          const updated = channels.value.find(c => c.name === currentChannel.value.name)
          if (updated && updated.url !== currentChannel.value.url) {
            currentChannel.value = updated
            if (dp) { dp.destroy(); dp = null }
            nextTick(() => initPlayer(updated.url))
          }
        }
      }
      showToast(`已更新 ${res.updated.length} 个频道源：${res.updated.join('、')}`)
    }
  } catch {}
}

function showToast(msg) {
  toastMsg.value = msg
  setTimeout(() => { toastMsg.value = '' }, 5000)
}

onUnmounted(() => {
  if (dp) { dp.destroy(); dp = null }
  if (checkTimer) { clearTimeout(checkTimer); checkTimer = null }
})
</script>

<style scoped>
.cctv-page {
  min-height: calc(100vh - var(--header-h));
  position: relative;
}
.cctv-layout {
  display: flex;
  gap: 16px;
  height: calc(100vh - var(--header-h) - 24px);
}
.player-area {
  flex: 1;
  background: #000;
  border-radius: 8px;
  overflow: hidden;
  min-width: 0;
}
.player-placeholder {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 16px;
  color: var(--text3);
}
.dplayer-container {
  width: 100%;
  height: 100%;
}
.channel-sidebar {
  width: 240px;
  flex-shrink: 0;
  background: var(--card);
  border-radius: 8px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.sidebar-header {
  padding: 16px;
  border-bottom: 1px solid var(--border);
}
.sidebar-header h3 {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
}
.channel-list {
  flex: 1;
  overflow-y: auto;
  padding: 8px;
}
.channel-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  border-radius: 8px;
  cursor: pointer;
  transition: background 0.2s;
}
.channel-item:hover {
  background: var(--bg3);
}
.channel-item.active {
  background: var(--accent);
  color: #fff;
}
.channel-icon {
  font-size: 20px;
}
.channel-name {
  font-size: 14px;
}

/* Toast */
.toast {
  position: fixed;
  top: calc(var(--header-h) + 16px);
  right: 16px;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 20px;
  background: var(--card);
  border: 1px solid var(--accent);
  border-radius: 8px;
  box-shadow: 0 4px 16px rgba(0,0,0,0.15);
  font-size: 13px;
  color: var(--text);
  z-index: 200;
  max-width: 420px;
}
.toast svg {
  flex-shrink: 0;
  color: var(--accent);
}
.toast-enter-active,
.toast-leave-active {
  transition: all 0.3s ease;
}
.toast-enter-from,
.toast-leave-to {
  opacity: 0;
  transform: translateY(-12px);
}

@media (max-width: 768px) {
  .cctv-layout {
    flex-direction: column;
    height: auto;
  }
  .player-area {
    aspect-ratio: 16/9;
  }
  .channel-sidebar {
    width: 100%;
    max-height: 200px;
  }
}
</style>
