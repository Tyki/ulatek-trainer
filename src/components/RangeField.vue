<script setup lang="ts">
import { computed } from 'vue'

const model = defineModel<number>({ required: true })
const props = withDefaults(
  defineProps<{
    label: string
    min: number
    max: number
    step?: number
    unit?: string
    hint?: string
    percent?: boolean
    disabled?: boolean
  }>(),
  { step: 1, unit: '', hint: '', percent: false, disabled: false },
)

const display = computed(() => {
  if (props.percent) return `${Math.round(model.value * 100)} %`
  const rounded = Math.round(model.value * 100) / 100
  return `${rounded}${props.unit ? ` ${props.unit}` : ''}`
})
</script>

<template>
  <label class="field" :class="{ 'field--disabled': disabled }">
    <span class="field__row">
      <span class="field__label">{{ label }}</span>
      <span class="field__value">{{ display }}</span>
    </span>
    <input v-model.number="model" type="range" :min="min" :max="max" :step="step" :disabled="disabled" />
    <small v-if="hint" class="field__hint">{{ hint }}</small>
  </label>
</template>

<style scoped>
.field {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.field--disabled {
  opacity: 0.45;
}

.field__row {
  display: flex;
  justify-content: space-between;
  font-size: 0.85rem;
}

.field__label {
  color: var(--text);
}

.field__value {
  color: var(--gold);
  font-variant-numeric: tabular-nums;
}

.field__hint {
  color: var(--text-muted);
  font-size: 0.75rem;
}

input[type='range'] {
  width: 100%;
  accent-color: var(--venom);
}
</style>
