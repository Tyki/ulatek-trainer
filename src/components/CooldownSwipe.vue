<script setup lang="ts">
import { computed } from 'vue'

/**
 * Balayage de recharge façon barre d'action : l'icône s'assombrit puis s'éclaircit dans le sens des
 * aiguilles d'une montre depuis midi, avec un liseré lumineux sur l'aiguille.
 */
const props = withDefaults(defineProps<{ remaining: number; shade?: number }>(), { shade: 0.72 })

/** Angle de l'aiguille : 0° au début de la recharge, 360° à la fin */
const angle = computed(() => (1 - Math.min(1, Math.max(0, props.remaining))) * 360)
</script>

<template>
  <div class="cd" aria-hidden="true">
    <div class="cd__swipe" :style="{ background: `conic-gradient(transparent ${angle}deg, rgba(0, 0, 0, ${shade}) 0)` }" />
    <div class="cd__edge" :style="{ transform: `rotate(${angle}deg)` }" />
  </div>
</template>

<style scoped>
.cd {
  position: absolute;
  inset: 0;
  overflow: hidden;
  border-radius: inherit;
  pointer-events: none;
}

.cd__swipe {
  position: absolute;
  inset: 0;
}

/* L'aiguille part du centre et dépasse vers les coins ; l'overflow la coupe au bord de l'icône. */
.cd__edge {
  position: absolute;
  left: calc(50% - 1px);
  bottom: 50%;
  width: 2px;
  height: 75%;
  transform-origin: 50% 100%;
  background: linear-gradient(to top, rgba(255, 236, 170, 0), rgba(255, 246, 210, 0.95) 45%);
  box-shadow: 0 0 4px rgba(255, 214, 110, 0.9);
}
</style>
