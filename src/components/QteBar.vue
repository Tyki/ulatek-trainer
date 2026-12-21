<script setup lang="ts">
import { computed } from 'vue'
import type { HudSnapshot } from '@/game/engine'
import CooldownSwipe from './CooldownSwipe.vue'

const props = defineProps<{ qte: NonNullable<HudSnapshot['qte']> }>()

const urgent = computed(() => props.qte.result === null && props.qte.progress < 0.3)
</script>

<!-- Affiché sous le personnage : compact et translucide pour masquer le moins de sol possible. -->
<template>
  <div
    class="qte"
    :class="{
      'qte--done': qte.result === 'done',
      'qte--missed': qte.result === 'missed',
      'qte--error': qte.error,
      'qte--gcd': qte.gcd > 0,
    }"
  >
    <div class="qte__keys">
      <span
        v-for="(key, i) in qte.keys"
        :key="i"
        class="qte__key"
        :class="[`qte__key--${key.state}`, { 'qte__key--pressed': key.pressed }]"
      >
        <CooldownSwipe v-if="qte.gcd > 0 && key.state !== 'done'" :remaining="qte.gcd" :shade="0.6" />
        <span class="qte__label">{{ key.label }}</span>
      </span>
    </div>
    <div class="qte__timer" :class="{ 'qte__timer--urgent': urgent }">
      <div class="qte__fill" :style="{ width: `${qte.progress * 100}%` }" />
    </div>
  </div>
</template>

<style scoped>
.qte {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 4px;
  border-radius: 6px;
  background: rgba(6, 14, 11, 0.5);
  border: 1px solid rgba(232, 210, 150, 0.18);
  transition: border-color 0.15s, box-shadow 0.15s;
}

.qte--done {
  border-color: rgba(140, 240, 80, 0.7);
  box-shadow: 0 0 10px rgba(140, 240, 80, 0.35);
}

.qte--missed,
.qte--error {
  border-color: rgba(255, 91, 91, 0.75);
  box-shadow: 0 0 10px rgba(255, 91, 91, 0.35);
}

.qte--error {
  animation: shake 0.3s ease-in-out;
}

.qte__keys {
  display: flex;
  gap: 3px;
}

.qte__key {
  position: relative;
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border-radius: 4px;
  border: 1px solid #111;
  background: linear-gradient(180deg, rgba(42, 53, 48, 0.85), rgba(20, 28, 25, 0.85));
  box-shadow: 0 0 0 1px rgba(232, 210, 150, 0.3);
  font-size: 0.95rem;
  font-weight: 800;
  line-height: 1;
  color: #b9c4bf;
  text-shadow: 0 1px 2px #000;
  transition: background 0.1s, color 0.1s, box-shadow 0.1s, transform 0.06s;
}

/* Le chiffre reste lisible par-dessus le balayage du GCD. */
.qte__label {
  position: relative;
}

.qte__key--next {
  background: linear-gradient(180deg, rgba(90, 74, 30, 0.95), rgba(43, 35, 16, 0.95));
  color: #fff3cf;
  box-shadow: 0 0 0 1px rgba(255, 211, 107, 0.9), 0 0 10px rgba(255, 211, 107, 0.55);
  animation: glow 0.9s ease-in-out infinite;
}

/* Pendant le GCD, la prochaine touche s'éteint : elle se rallume quand on peut la presser. */
.qte--gcd .qte__key--next {
  animation: none;
  color: #d8cba6;
  box-shadow: 0 0 0 1px rgba(255, 211, 107, 0.45);
}

.qte__key--done {
  background: linear-gradient(180deg, rgba(47, 90, 28, 0.85), rgba(23, 48, 13, 0.85));
  color: #b8f58e;
  box-shadow: 0 0 0 1px rgba(140, 240, 80, 0.55);
}

.qte--missed .qte__key {
  background: linear-gradient(180deg, rgba(74, 28, 28, 0.85), rgba(36, 13, 13, 0.85));
  color: #ff9b9b;
  box-shadow: 0 0 0 1px rgba(255, 91, 91, 0.5);
}

/* Bouton enfoncé à chaque appui, même pendant le GCD (comme en jeu). */
.qte__key--pressed {
  transform: scale(0.88);
}

.qte__key--pressed::after {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: 3px;
  background: rgba(255, 255, 255, 0.3);
}

.qte__timer {
  height: 3px;
  border-radius: 2px;
  background: rgba(0, 0, 0, 0.6);
  overflow: hidden;
}

.qte__fill {
  height: 100%;
  background: linear-gradient(90deg, #d9a93a, #ffd36b);
}

.qte__timer--urgent .qte__fill {
  background: linear-gradient(90deg, #c23b3b, #ff6b6b);
}

.qte--done .qte__fill {
  background: linear-gradient(90deg, #4f8f22, #a7e45c);
}

@keyframes glow {
  50% {
    box-shadow: 0 0 0 1px rgba(255, 211, 107, 1), 0 0 14px rgba(255, 211, 107, 0.8);
  }
}

@keyframes shake {
  20% {
    transform: translateX(-4px);
  }
  40% {
    transform: translateX(4px);
  }
  60% {
    transform: translateX(-2px);
  }
  80% {
    transform: translateX(2px);
  }
}
</style>
