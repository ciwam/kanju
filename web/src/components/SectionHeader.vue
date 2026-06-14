<template>
  <div class="section-header">
    <span class="section-title">{{ title }}</span>
    <span v-if="linkTo" class="section-more" @click="goMore">查看更多</span>
  </div>
</template>

<script setup>
import { useRouter } from 'vue-router'

const props = defineProps({
  title: { type: String, required: true },
  linkTo: { type: String, default: '' }
})

const router = useRouter()
function goMore() {
  if (props.linkTo) router.push(props.linkTo)
}
</script>

<style scoped>
.section-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 4px;
  margin-bottom: 10px;
}
.section-title {
  font-size: 17px;
  font-weight: 700;
  color: var(--text);
  position: relative;
  padding-left: 12px;
}
.section-title::before {
  content: '';
  position: absolute;
  left: 0;
  top: 3px;
  bottom: 3px;
  width: 3px;
  background: var(--accent);
  border-radius: 2px;
}
.section-more {
  font-size: 13px;
  color: var(--text2);
  cursor: pointer;
  transition: color 0.2s;
}
.section-more:hover {
  color: var(--accent);
}
</style>
