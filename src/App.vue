<script setup lang="ts">
import { RouterLink, RouterView } from 'vue-router'
</script>

<template>
  <header class="header">
    <RouterLink to="/" class="brand">
      <span class="brand__title">Ula'tek</span>
      <span class="brand__sub">Caustic Waves trainer · Mythique 12.1</span>
    </RouterLink>
    <nav class="nav">
      <RouterLink to="/">Entraînement</RouterLink>
      <RouterLink to="/aide">Aide</RouterLink>
    </nav>
  </header>
  <main class="main">
    <RouterView />
  </main>
</template>

<style scoped>
.header {
  height: var(--header-height);
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 20px;
  border-bottom: 1px solid var(--border);
  background: linear-gradient(180deg, #0c1a14, #08110d);
}

.brand {
  display: flex;
  align-items: baseline;
  gap: 12px;
  text-decoration: none;
}

.brand__title {
  font-family: var(--font-title);
  font-size: 1.4rem;
  color: var(--gold);
  letter-spacing: 0.04em;
}

.brand__sub {
  color: var(--text-muted);
  font-size: 0.85rem;
}

.nav {
  display: flex;
  gap: 6px;
}

.nav a {
  padding: 6px 12px;
  border-radius: 6px;
  color: var(--text-muted);
  text-decoration: none;
}

.nav a:hover {
  color: var(--text);
}

.nav a.router-link-exact-active {
  color: var(--gold);
  background: rgba(232, 210, 150, 0.08);
}

.main {
  padding: 16px;
}

@media (max-width: 600px) {
  .brand__sub {
    display: none;
  }
}
</style>
