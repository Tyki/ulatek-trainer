<script setup lang="ts">
import { computed } from 'vue'
import type { HudSnapshot } from '@/game/engine'
import type { MageSpell } from '@/game/settings'
import CooldownSwipe from './CooldownSwipe.vue'

const props = defineProps<{ blink: HudSnapshot['blink']; spell: MageSpell }>()

const empty = computed(() => props.blink.charges <= 0)
const recharging = computed(() => props.blink.remaining > 0)
/** Part du temps de recharge restant, pour le balayage façon barre d'action */
const sweep = computed(() =>
  props.blink.cooldown > 0 ? Math.min(1, props.blink.remaining / props.blink.cooldown) : 0,
)
const label = computed(() => (props.spell === 'shimmer' ? 'Shimmer' : 'Blink'))
</script>

<template>
  <div class="action" :class="{ 'action--empty': empty, 'action--ready': !empty }">
    <svg class="action__icon" viewBox="0 0 64 64" aria-hidden="true">
      <defs>
        <radialGradient id="blink-bg" cx="35%" cy="35%" r="75%">
          <stop offset="0%" stop-color="#9fe9ff" />
          <stop offset="55%" stop-color="#3a6fd8" />
          <stop offset="100%" stop-color="#1b1850" />
        </radialGradient>
      </defs>
      <rect width="64" height="64" fill="url(#blink-bg)" />
      <g stroke="#eafaff" stroke-linecap="round" fill="none">
        <path d="M12 44 L22 34" stroke-width="3" opacity="0.45" />
        <path d="M16 50 L28 38" stroke-width="3" opacity="0.65" />
        <path d="M24 52 L34 42" stroke-width="3" opacity="0.45" />
      </g>
      <path d="M30 34 L48 16 M48 16 L36 17 M48 16 L47 28" stroke="#ffffff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" fill="none" />
      <circle cx="49" cy="15" r="6" fill="#ffffff" opacity="0.35" />
    </svg>
    <!-- Charge restante : balayage plus léger, le sort reste utilisable. -->
    <CooldownSwipe v-if="recharging" class="action__sweep" :remaining="sweep" :shade="empty ? 0.7 : 0.35" />
    <span v-if="empty" class="action__cd">{{ blink.remaining >= 1 ? Math.ceil(blink.remaining) : blink.remaining.toFixed(1) }}</span>
    <span class="action__key">{{ blink.keyLabel }}</span>
    <span v-if="blink.maxCharges > 1" class="action__charges">{{ blink.charges }}</span>
    <span class="action__name">{{ label }}</span>
  </div>
</template>

<style scoped>
.action {
  position: relative;
  width: 58px;
  height: 58px;
  border-radius: 8px;
  overflow: visible;
  border: 2px solid #1a1a1a;
  box-shadow: 0 0 0 1px rgba(232, 210, 150, 0.5), 0 4px 14px rgba(0, 0, 0, 0.6);
}

.action__icon {
  display: block;
  width: 100%;
  height: 100%;
  border-radius: 6px;
}

.action--empty .action__icon {
  filter: saturate(0.4) brightness(0.8);
}

.action--ready {
  box-shadow: 0 0 0 1px rgba(232, 210, 150, 0.7), 0 0 14px rgba(127, 227, 255, 0.45);
}

.action__sweep {
  border-radius: 6px;
}

.action__cd {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  font-size: 1.35rem;
  font-weight: 800;
  color: #fff;
  text-shadow: 0 0 4px #000, 0 0 2px #000;
}

.action__key {
  position: absolute;
  top: 2px;
  right: 4px;
  font-size: 0.7rem;
  font-weight: 700;
  color: #f0f0f0;
  text-shadow: 0 0 3px #000;
}

.action__charges {
  position: absolute;
  bottom: 1px;
  right: 4px;
  font-size: 0.9rem;
  font-weight: 800;
  color: #fff;
  text-shadow: 0 0 3px #000, 0 0 3px #000;
}

.action__name {
  position: absolute;
  bottom: -18px;
  left: 50%;
  transform: translateX(-50%);
  font-size: 0.72rem;
  color: #9fdfff;
  white-space: nowrap;
}
</style>
