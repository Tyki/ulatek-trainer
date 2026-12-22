<script setup lang="ts">
/** Réglages repliés sous « Paramètres avancés ». `changed` : un réglage caché n'est plus à sa valeur par défaut. */
defineProps<{ changed?: boolean }>()
</script>

<template>
  <details class="advanced">
    <summary>
      Paramètres avancés
      <span v-if="changed" class="advanced__badge">modifiés</span>
    </summary>
    <div class="advanced__body">
      <slot />
    </div>
  </details>
</template>

<style scoped>
.advanced summary {
  display: flex;
  align-items: center;
  gap: 8px;
  list-style: none;
  cursor: pointer;
  font-size: 0.85rem;
  color: var(--text-muted);
  user-select: none;
}

.advanced summary::-webkit-details-marker {
  display: none;
}

.advanced summary::before {
  content: '▸';
  display: inline-block;
  transition: transform 0.15s ease;
}

.advanced[open] summary::before {
  transform: rotate(90deg);
}

.advanced summary:hover {
  color: var(--text);
}

.advanced__badge {
  padding: 1px 6px;
  border-radius: 999px;
  font-size: 0.7rem;
  color: #ffd36b;
  border: 1px solid rgba(255, 211, 107, 0.45);
}

.advanced__body {
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin-top: 12px;
  padding-left: 10px;
  border-left: 1px solid var(--border);
}
</style>
