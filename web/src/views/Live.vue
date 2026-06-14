<template>
  <div class="page">
    <div v-if="loading" class="loading">加载中...</div>
    <template v-else-if="channels.length">
      <div class="group-tabs">
        <button
          v-for="g in groups"
          :key="g"
          class="group-tab"
          :class="{ active: activeGroup === g }"
          @click="filterGroup(g)"
        >
          {{ g }}
        </button>
      </div>
      <div class="live-grid">
        <LiveCard
          v-for="ch in filteredChannels"
          :key="ch.id"
          :name="ch.name"
          @click="playLive(ch)"
        />
      </div>
    </template>
    <div v-else class="empty-tip">暂无直播频道</div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { api } from '../api'
import LiveCard from '../components/LiveCard.vue'

const router = useRouter()
const channels = ref([])
const loading = ref(false)
const activeGroup = ref('')

const groups = computed(() => [...new Set(channels.value.map(c => c.group_name))])
const filteredChannels = computed(() =>
  channels.value.filter(c => c.group_name === activeGroup.value)
)

onMounted(async () => {
  loading.value = true
  try {
    const data = await api.getLiveChannels()
    if (data.isSuccess) {
      channels.value = data.data || []
      if (groups.value.length) activeGroup.value = groups.value[0]
    }
  } catch {}
  loading.value = false
})

function filterGroup(g) {
  activeGroup.value = g
}

function playLive(ch) {
  router.push({
    name: 'Player',
    query: { url: ch.url, title: ch.name, videoTitle: ch.name }
  })
}
</script>

<style scoped>
.group-tabs {
  display: flex;
  gap: 6px;
  margin-bottom: 12px;
  overflow-x: auto;
  padding-bottom: 4px;
}
.group-tab {
  flex-shrink: 0;
  padding: 6px 14px;
  border-radius: 16px;
  border: 1px solid var(--border);
  background: transparent;
  color: var(--text2);
  font-size: 13px;
  cursor: pointer;
  white-space: nowrap;
}
.group-tab.active {
  background: var(--accent);
  color: white;
  border-color: var(--accent);
}
.live-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
  gap: 8px;
}

/* Mobile */
@media (max-width: 768px) {
  .group-tabs {
    padding: 8px 0 6px;
    position: sticky;
    top: 0;
    background: var(--bg);
    z-index: 10;
    margin: 0 -12px;
    padding-left: 12px;
    padding-right: 12px;
  }
  .live-grid {
    grid-template-columns: repeat(3, 1fr);
    gap: 8px;
  }
}
</style>
