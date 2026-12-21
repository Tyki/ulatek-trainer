<script setup lang="ts">
defineProps<{ name: string; progress: number; remaining: number; channel?: boolean }>()
</script>

<template>
  <div class="castbar" :class="{ 'castbar--channel': channel }">
    <div class="castbar__fill" :style="{ width: `${Math.min(100, progress * 100)}%` }" />
    <span class="castbar__name">{{ name }}</span>
    <span class="castbar__time">{{ remaining.toFixed(1) }}</span>
  </div>
</template>

<style scoped>
.castbar {
  position: relative;
  width: 300px;
  height: 22px;
  border-radius: 4px;
  background: rgba(0, 0, 0, 0.75);
  border: 1px solid rgba(232, 210, 150, 0.45);
  overflow: hidden;
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.6);
}

.castbar__fill {
  position: absolute;
  inset: 0 auto 0 0;
  background: linear-gradient(180deg, #a7e45c, #4f8f22);
}

.castbar--channel .castbar__fill {
  background: linear-gradient(180deg, #7fd93f, #2f7a1a);
}

.castbar__name,
.castbar__time {
  position: absolute;
  top: 50%;
  transform: translateY(-50%);
  font-size: 0.8rem;
  font-weight: 700;
  color: #fff;
  text-shadow: 0 1px 2px #000, 0 0 2px #000;
}

.castbar__name {
  left: 8px;
}

.castbar__time {
  right: 8px;
}
</style>
