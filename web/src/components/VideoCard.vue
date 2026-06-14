<template>
  <div class="video-card" @click="$emit('click')">
    <div class="cover">
      <img v-if="cover" :src="cover" loading="lazy" @error="onError" />
      <span v-else>暂无封面</span>
    </div>
    <div class="title">{{ title }}</div>
  </div>
</template>

<script setup>
defineProps({
  title: { type: String, default: '' },
  cover: { type: String, default: '' }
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
}
.video-card:hover { transform: translateY(-2px); }
.cover {
  width: 100%;
  aspect-ratio: 2/3;
  object-fit: cover;
  background: var(--bg3);
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--text2);
  font-size: 12px;
}
.cover img { width: 100%; height: 100%; object-fit: cover; }
.title {
  padding: 8px;
  font-size: 13px;
  line-height: 1.3;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
