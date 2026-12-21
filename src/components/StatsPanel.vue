<script setup lang="ts">
import { computed } from 'vue'
import type { GameStats } from '@/game/types'

const props = defineProps<{ stats: GameStats }>()

const time = computed(() => {
  const total = Math.floor(props.stats.elapsed)
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
})
</script>

<template>
  <dl class="stats">
    <div><dt>Temps</dt><dd>{{ time }}</dd></div>
    <div><dt>Casts esquivés</dt><dd>{{ stats.cleanCasts }} / {{ stats.casts }}</dd></div>
    <div><dt>Série</dt><dd>{{ stats.streak }} <small>(record {{ stats.bestStreak }})</small></dd></div>
    <div><dt>Touches</dt><dd :class="{ bad: stats.hits > 0 }">{{ stats.hits }}</dd></div>
    <div v-if="stats.soaks + stats.soaksMissed > 0">
      <dt>Soaks</dt>
      <dd :class="{ bad: stats.soaksMissed > 0 }">{{ stats.soaks }} / {{ stats.soaks + stats.soaksMissed }}</dd>
    </div>
    <div v-if="stats.qteDone + stats.qteMissed + stats.qteErrors > 0">
      <dt>Rotation</dt>
      <dd :class="{ bad: stats.qteMissed > 0 }">
        {{ stats.qteDone }} / {{ stats.qteDone + stats.qteMissed }}
        <small v-if="stats.qteErrors > 0">({{ stats.qteErrors }} faute{{ stats.qteErrors > 1 ? 's' : '' }})</small>
      </dd>
    </div>
    <div v-if="stats.blinks > 0"><dt>Blinks</dt><dd>{{ stats.blinks }} <small>({{ stats.blinkThroughs }} à travers)</small></dd></div>
  </dl>
</template>

<style scoped>
.stats {
  margin: 0;
  padding: 8px 12px;
  min-width: 190px;
  border-radius: 8px;
  background: rgba(6, 14, 11, 0.78);
  border: 1px solid rgba(232, 210, 150, 0.16);
  font-size: 0.8rem;
}

.stats div {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  line-height: 1.6;
}

dt {
  color: var(--text-muted);
}

dd {
  margin: 0;
  font-weight: 700;
  color: var(--text);
}

dd small {
  font-weight: 400;
  color: var(--text-muted);
}

.bad {
  color: #ff7676;
}
</style>
