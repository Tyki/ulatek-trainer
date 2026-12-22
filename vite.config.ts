import { fileURLToPath, URL } from 'node:url'

import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import vueDevTools from 'vite-plugin-vue-devtools'

// https://vite.dev/config/
export default defineConfig({
  // Chemins relatifs : le build marche à la racine d'un domaine comme dans un sous-dossier.
  base: './',
  plugins: [
    vue(),
    vueDevTools(),
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  // La vue 3D embarque Three.js (~600 kB) dans un morceau à part, chargé seulement quand on l'active.
  build: { chunkSizeWarningLimit: 700 },
})
