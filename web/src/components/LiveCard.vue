<template>
  <div class="live-card" @click="$emit('click')">
    <div class="live-icon">
      <TvIcon :size="28" />
    </div>
    <div class="live-name">{{ name }}</div>
  </div>
</template>

<script setup>
import { TvIcon } from './icons'

defineProps({ name: { type: String, default: '' } })
defineEmits(['click'])
</script>

<style scoped>
.live-card {
  padding: 12px;
  border-radius: 8px;
  background: var(--card);
  text-align: center;
  cursor: pointer;
  transition: background 0.2s;
}
.live-card:hover { background: var(--bg3); }
.live-name { font-size: 13px; margin-top: 4px; }
.live-icon { font-size: 28px; }
</style>
