<template>
  <div
    class="video-card"
    :class="[size]"
    @click="$emit('click')"
  >
    <div class="cover">
      <img v-if="cover" :src="cover" loading="lazy" @error="onError" />
      <span v-else class="no-cover">暂无封面</span>
      <span v-if="tag" class="card-tag">{{ tag }}</span>
    </div>
    <div class="info">
      <div class="title">{{ title }}</div>
      <div v-if="subtitle" class="subtitle">{{ subtitle }}</div>
    </div>
  </div>
</template>

<script setup>
defineProps({
  title: { type: String, default: '' },
  cover: { type: String, default: '' },
  subtitle: { type: String, default: '' },
  tag: { type: String, default: '' },
  size: { type: String, default: 'md' } // sm | md
})

defineEmits(['click'])

function onError(e) {
  e.target.style.display = 'none'
}
</script>

<style scoped>
.video-card {
  background: var(--card);
  border-radius: 8px;
  overflow: hidden;
  cursor: pointer;
  transition: transform 0.2s;
  flex-shrink: 0;
}
.video-card:hover { transform: translateY(-3px); }

.video-card.md { width: 140px; }
.video-card.sm { width: 110px; }

/* Responsive: auto width when inside a grid */
@media (max-width: 768px) {
  .video-card {
    width: 100% !important;
  }
}

.cover {
  position: relative;
  width: 100%;
  aspect-ratio: 2/3;
  background: var(--bg3);
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
}
.cover img { width: 100%; height: 100%; object-fit: cover; }
.no-cover {
  color: var(--text2);
  font-size: 12px;
}

.card-tag {
  position: absolute;
  top: 4px;
  left: 4px;
  padding: 2px 6px;
  border-radius: 4px;
  background: var(--accent);
  color: white;
  font-size: 11px;
  line-height: 1.4;
  max-width: 80%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.info {
  padding: 8px;
}
.title {
  font-size: 13px;
  line-height: 1.3;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.subtitle {
  font-size: 11px;
  color: var(--text2);
  margin-top: 3px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
