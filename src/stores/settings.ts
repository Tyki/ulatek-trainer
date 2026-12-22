import { ref, watch } from 'vue'
import { defineStore } from 'pinia'
import {
  cloneSettings,
  DEFAULT_SETTINGS,
  diffSettings,
  MAGE_PRESETS,
  mergeSettings,
  type MageSpell,
  type Settings,
} from '@/game/settings'

/** On n'enregistre que ce qui diffère des valeurs par défaut (depuis la v5). */
const STORAGE_KEY = 'ulatek-trainer:settings:v6'

type Stored = Record<string, unknown> & { mage?: Record<string, unknown> }

/**
 * Anciens formats. On retire les valeurs qui ne doivent pas survivre à la mise à jour :
 * - toutes versions : le côté de la queue repasse en « Aléatoire » (un côté fixe resté coché
 *   donnait la queue toujours du même côté, alors qu'elle doit changer d'une session à l'autre).
 * - v5 : déjà au bon format, rien d'autre à retirer.
 * - v4 et avant : tous les réglages étaient enregistrés, valeurs par défaut de l'époque comprises.
 * - v4 : unités en yards (course à 7, Blink à 20).
 * - v3 : pareil, avec en plus une traversée de 12 s (mesure VOD erronée).
 * - v2 : ancienne phase 1 (vagues par aile, vagues de queue horizontales). On n'en garde que le mode mage.
 */
const LEGACY: { key: string; staleDefaults: Record<string, unknown>; mageOnly?: boolean }[] = [
  { key: 'ulatek-trainer:settings:v5', staleDefaults: {} },
  { key: 'ulatek-trainer:settings:v4', staleDefaults: { moveSpeed: 7 } },
  { key: 'ulatek-trainer:settings:v3', staleDefaults: { moveSpeed: 7, waveCrossTime: 12 } },
  { key: 'ulatek-trainer:settings:v2', staleDefaults: {}, mageOnly: true },
]
const STALE_MAGE_DISTANCE = 20

function migrate(old: Stored, staleDefaults: Record<string, unknown>, mageOnly = false): Stored {
  const kept: Stored = mageOnly ? { mage: old.mage } : { ...old }
  delete kept.tailSide
  for (const [key, value] of Object.entries(staleDefaults)) {
    if (kept[key] === value) delete kept[key]
  }
  if (kept.mage && typeof kept.mage === 'object') {
    kept.mage = { ...kept.mage }
    if (kept.mage.distance === STALE_MAGE_DISTANCE) delete kept.mage.distance
  }
  return kept
}

function load(): Settings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) return mergeSettings(JSON.parse(raw))
    for (const { key, staleDefaults, mageOnly } of LEGACY) {
      const old = localStorage.getItem(key)
      if (old) return mergeSettings(migrate(JSON.parse(old) as Stored, staleDefaults, mageOnly))
    }
  } catch {
    // réglages illisibles : valeurs par défaut
  }
  return cloneSettings(DEFAULT_SETTINGS)
}

// En dev, le hot reload garderait l'ancien store (et ses anciens réglages) en mémoire
// quand le format des réglages change : on force un rechargement complet de la page.
if (import.meta.hot) import.meta.hot.accept(() => window.location.reload())

export const useSettingsStore = defineStore('settings', () => {
  const settings = ref<Settings>(load())
  /** Vrai pendant l'attente d'une touche pour le raccourci du Blink */
  const capturingKey = ref(false)
  /** Cap de la caméra 3D, tournée au clic droit (radians, 0 = face au boss). Pas enregistré. */
  const cameraYaw = ref(0)

  watch(
    settings,
    (value) => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(diffSettings(value)))
      } catch {
        // stockage indisponible (navigation privée…) : on ignore
      }
    },
    { deep: true, immediate: true },
  )

  function resetDefaults() {
    const { keyCode, keyLabel } = settings.value.mage
    settings.value = cloneSettings(DEFAULT_SETTINGS)
    settings.value.mage.keyCode = keyCode
    settings.value.mage.keyLabel = keyLabel
  }

  function applyMageSpell(spell: MageSpell) {
    settings.value.mage = { ...settings.value.mage, spell, ...MAGE_PRESETS[spell] }
  }

  return { settings, capturingKey, cameraYaw, resetDefaults, applyMageSpell }
})
