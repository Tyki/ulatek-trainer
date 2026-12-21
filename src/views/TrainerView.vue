<script setup lang="ts">
import GameCanvas from '@/components/GameCanvas.vue'
import ConfigPanel from '@/components/ConfigPanel.vue'
</script>

<template>
  <div class="trainer">
    <section class="trainer__arena">
      <GameCanvas />
    </section>
    <aside class="trainer__sidebar">
      <ConfigPanel />
    </aside>
  </div>
</template>

<style scoped>
.trainer {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 340px;
  gap: 16px;
  height: calc(100vh - var(--header-height) - 32px);
  min-height: 520px;
}

.trainer__arena {
  min-width: 0;
  min-height: 0;
}

.trainer__sidebar {
  overflow-y: auto;
  padding-right: 4px;
}

@media (max-width: 900px) {
  .trainer {
    grid-template-columns: 1fr;
    height: auto;
  }

  .trainer__arena {
    height: 70vh;
  }

  .trainer__sidebar {
    overflow: visible;
  }
}
</style>
