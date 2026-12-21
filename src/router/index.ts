import { createMemoryHistory, createRouter, createWebHashHistory, type RouterHistory } from 'vue-router'
import TrainerView from '@/views/TrainerView.vue'

/**
 * Historique par « # » : marche sur n'importe quel hébergement statique, sans réglage côté serveur.
 * Dans un cadre isolé (iframe sandbox), l'API History peut être refusée : on garde alors la navigation en mémoire.
 */
function pickHistory(): RouterHistory {
  try {
    window.history.replaceState(window.history.state, '', window.location.href)
    return createWebHashHistory()
  } catch {
    return createMemoryHistory()
  }
}

const router = createRouter({
  history: pickHistory(),
  routes: [
    { path: '/', name: 'trainer', component: TrainerView },
    { path: '/aide', name: 'guide', component: () => import('@/views/GuideView.vue') },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
})

export default router
