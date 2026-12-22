import { clamp } from './geometry'
import { NPC_MAX } from './npcs'

export type PatternId = 'p1' | 'p3gaps' | 'mythicArrows' | 'blinkWall'
export type TailSideSetting = 'left' | 'right' | 'random'
export type BlinkDirection = 'facing' | 'movement'
export type MageSpell = 'blink' | 'shimmer'
export type SoakTarget = 'any' | 'left' | 'right'
/** Touches du niveau 2 : 1 à 5, ou 1 à 5 + quelques lettres */
export type QteKeySet = 'digits' | 'mixed'

export interface MageSettings {
  enabled: boolean
  spell: MageSpell
  charges: number
  /** Temps de recharge d'une charge, en secondes */
  cooldown: number
  /** Distance de téléportation, en mètres */
  distance: number
  direction: BlinkDirection
  /** KeyboardEvent.code (touche physique) ou "Mouse1".."Mouse4" */
  keyCode: string
  keyLabel: string
}

export interface Settings {
  pattern: PatternId
  arenaRadius: number
  moveSpeed: number

  /**
   * Temps mis par une vague pour traverser la plateforme d'un bord à l'autre.
   * Exprimé en temps plutôt qu'en m/s pour garder la proportion vague / salle quelle que soit sa taille.
   */
  waveCrossTime: number
  waveThickness: number
  castTime: number
  /** Durée du canalisé de Caustic Waves (phase 1) */
  channelTime: number
  timeBetweenCasts: number

  // Phase 1 : demi-vagues d'Ula'tek (un côté puis l'autre) + spawns selon la queue
  /** Demi-vagues par côté (1 en Mythique) */
  bossWaveCount: number
  bossWaveInterval: number
  /** Part du diamètre couverte par une demi-vague (0.5 = du bord jusqu'au centre) */
  bossWaveCoverage: number
  tailEnabled: boolean
  tailSide: TailSideSetting
  /** Délai entre le début du canalisé et le spawn n°1 */
  tailSpawnDelay: number
  /** Délai entre les spawns n°1, n°2 et n°3 */
  tailWaveInterval: number
  /** Vagues par spawn, en éventail */
  tailFanCount: number
  /** Largeur de chaque vague d'éventail */
  tailWaveLength: number
  /** Éventails lâchés par le bout de la queue elle-même pendant le canalisé (0 = aucun) */
  tailSlamCount: number
  /** Délai entre le début du canalisé et le premier éventail de la queue */
  tailSlamDelay: number
  /** Délai entre deux éventails de la queue */
  tailSlamInterval: number

  // Soaks de la queue (Spectral Coils), destination finale après les vagues
  soakEnabled: boolean
  /** Soak à rejoindre, vu face à la queue */
  soakTarget: SoakTarget
  /** Délai entre la fin du canalisé et l'apparition des soaks */
  soakDelay: number
  /** Temps pour rejoindre son soak */
  soakDuration: number
  soakRadius: number
  /** Les spawns numérotés relancent leurs éventails (1 → 2 → 3) pendant les soaks */
  soakWavesEnabled: boolean
  /** Délai entre l'apparition des soaks et le spawn n°1 de cette série */
  soakWavesDelay: number
  /** Délai entre les spawns 1 → 2 → 3 pendant les soaks */
  soakWavesInterval: number

  // Phase 3 : murs avec trous
  wallCount: number
  wallInterval: number
  gapCount: number
  gapWidth: number

  // Phase 3 Mythique : vagues fléchées
  arrowCount: number
  arrowInterval: number
  arrowWarnTime: number
  arrowWaveLength: number

  // Mur plein (entraînement Blink)
  blinkWallCount: number

  // Niveau 2 : rotation (QTE) à taper pendant l'esquive
  qteEnabled: boolean
  qteKeys: QteKeySet
  /** Touches par séquence */
  qteLength: number
  /** Global cooldown déclenché par chaque touche (1,5 s de base, réduit par la hâte) */
  qteGcd: number
  /** Temps accordé en plus des GCD pour finir une séquence */
  qteMargin: number

  // Aides
  showPaths: boolean
  /** Repères numérotés des points de spawn autour de la plateforme */
  showSpawnMarkers: boolean
  showBlinkTarget: boolean
  hardcore: boolean

  /** Autres joueurs du raid, pilotés par le jeu : ils esquivent aussi les vagues */
  npcCount: number

  // Caméra 3D
  /** Inclinaison de la caméra au-dessus de l'horizon, en degrés (89 = presque vue de dessus) */
  cameraPitch: number
  /** Distance caméra → personnage, en mètres. La caméra suit toujours le personnage, comme en jeu. */
  cameraDistance: number

  mage: MageSettings
}

/** Distance maximale de la caméra 3D au personnage, en mètres. */
export const MAX_CAMERA_DISTANCE = 35
/** Inclinaison de la caméra 3D, en degrés au-dessus de l'horizon (curseur et clic droit). */
export const CAMERA_PITCH_RANGE = { min: 15, max: 89 } as const

/** 1 yard WoW en mètres : le jeu compte en yards (que le client français appelle « mètres »). */
export const YARD = 0.9144

/** Blink et Shimmer : 20 yards, soit 18,3 m. */
export const MAGE_PRESETS: Record<MageSpell, Pick<MageSettings, 'charges' | 'cooldown' | 'distance'>> = {
  blink: { charges: 1, cooldown: 15, distance: 18.3 },
  shimmer: { charges: 2, cooldown: 25, distance: 18.3 },
}

export const DEFAULT_SETTINGS: Settings = {
  pattern: 'p1',
  arenaRadius: 40,
  // Course de base : 7 yards/s, soit 6,4 m/s.
  moveSpeed: 6.4,

  // En jeu : une vague met 6 s à traverser toute la plateforme. La première demi-vague arrive
  // donc au bord opposé quand la seconde part, à mi-canalisé.
  waveCrossTime: 6,
  // VOD : une épaisseur d'environ 1/10 de la plateforme.
  waveThickness: 4,
  castTime: 5,
  channelTime: 12,
  timeBetweenCasts: 4,

  bossWaveCount: 1,
  bossWaveInterval: 1.5,
  bossWaveCoverage: 0.6,
  tailEnabled: true,
  tailSide: 'random',
  tailSpawnDelay: 2,
  tailWaveInterval: 4,
  tailFanCount: 3,
  // Retours de joueurs : 16 m paraissait trop large, 12 m colle mieux au jeu.
  tailWaveLength: 12,
  // VOD (queue à gauche) : le bout de la queue fouette et lâche un éventail 3,2 s puis 7,2 s
  // après le début du canalisé, en plus des 6 spawns numérotés.
  tailSlamCount: 2,
  tailSlamDelay: 3.2,
  tailSlamInterval: 4,

  // VOD : "Soaks soon" ~2 s après la fin du canalisé, résolution ~10 s plus tard.
  soakEnabled: true,
  soakTarget: 'any',
  soakDelay: 2,
  soakDuration: 10,
  soakRadius: 5,
  // VOD : des vagues traversent encore la plateforme vers les soaks, ~3 s puis ~9 s après leur apparition.
  // Le guide ONS range d'ailleurs ses schémas de spawns sous « First Soaks » / « Second Soaks ».
  soakWavesEnabled: true,
  soakWavesDelay: 3,
  soakWavesInterval: 3,

  wallCount: 4,
  wallInterval: 2,
  gapCount: 1,
  gapWidth: 8,

  arrowCount: 3,
  arrowInterval: 1.4,
  arrowWarnTime: 2,
  arrowWaveLength: 28,

  blinkWallCount: 1,

  qteEnabled: false,
  qteKeys: 'digits',
  qteLength: 3,
  qteGcd: 1.5,
  // 3 touches = 2 GCD (3 s) + 2 s de marge pour réagir entre deux déplacements.
  qteMargin: 2,

  showPaths: false,
  showSpawnMarkers: true,
  showBlinkTarget: true,
  hardcore: false,

  npcCount: 7,

  cameraPitch: 55,
  cameraDistance: 35,

  mage: {
    enabled: false,
    spell: 'blink',
    ...MAGE_PRESETS.blink,
    direction: 'facing',
    keyCode: 'KeyF',
    keyLabel: 'F',
  },
}

/** Vitesse des vagues (m/s) déduite du temps de traversée et de la taille de la plateforme. */
export function waveSpeed(s: Pick<Settings, 'arenaRadius' | 'waveCrossTime'>): number {
  return (2 * s.arenaRadius) / Math.max(0.5, s.waveCrossTime)
}

export interface PatternInfo {
  id: PatternId
  label: string
  description: string
  requiresMage?: boolean
}

export const PATTERNS: PatternInfo[] = [
  {
    id: 'p1',
    label: 'Phase 1 : demi-vagues + spawns',
    description:
      "5 s d'incantation puis 12 s de canalisé. Ula'tek lève une aile et envoie une demi-vague de ce côté, puis change d'aile et envoie l'autre moitié : repasse derrière la première. Selon le côté de la queue, des vagues partent en éventail de points fixes autour de la plateforme, dans l'ordre 1, 2 puis 3, et le bout de la queue en lâche lui aussi deux fois. Pour finir, rejoins un des deux soaks qui apparaissent de chaque côté de la queue, pendant que les spawns 1, 2 et 3 relancent leurs vagues.",
  },
  {
    id: 'p3gaps',
    label: 'Phase 3 : murs avec trous',
    description:
      'Des murs de venin couvrent toute la largeur de la plateforme. Passe par les trous, qui se déplacent d’un mur à l’autre.',
  },
  {
    id: 'mythicArrows',
    label: 'Phase 3 Mythique : vagues fléchées',
    description:
      'À la fin de Volatile Purge, une vague part du point marqué, dans la direction de la flèche. Sors de sa trajectoire.',
  },
  {
    id: 'blinkWall',
    label: 'Mur plein (entraînement Blink)',
    description:
      'Un mur sans aucun trou, venant du boss ou de la queue. Seul un Blink bien timé permet de passer à travers.',
    requiresMage: true,
  },
]

/**
 * Patterns proposés dans le panneau. Pour l'instant, la phase 1 seulement : les autres restent dans le code,
 * il suffit de les ajouter ici pour qu'ils reviennent (avec le sélecteur, dès qu'il y en a plus d'un).
 */
export const OFFERED_PATTERNS: readonly PatternId[] = ['p1']

export function cloneSettings(s: Settings): Settings {
  return { ...s, mage: { ...s.mage } }
}

/**
 * Ne garde que ce qui diffère des valeurs par défaut. C'est ce qu'on enregistre : une valeur par défaut
 * qui change dans une nouvelle version s'applique alors aux joueurs qui n'y ont pas touché.
 */
export function diffSettings(s: Settings): Partial<Omit<Settings, 'mage'>> & { mage?: Partial<MageSettings> } {
  const diff: Record<string, unknown> = {}
  for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]) {
    if (key !== 'mage' && s[key] !== DEFAULT_SETTINGS[key]) diff[key] = s[key]
  }
  const mage: Record<string, unknown> = {}
  for (const key of Object.keys(DEFAULT_SETTINGS.mage) as (keyof MageSettings)[]) {
    if (s.mage[key] !== DEFAULT_SETTINGS.mage[key]) mage[key] = s.mage[key]
  }
  if (Object.keys(mage).length) diff.mage = mage
  return diff
}

/** Fusionne des réglages partiels (ex. localStorage) avec les valeurs par défaut. */
export function mergeSettings(partial: unknown): Settings {
  const base = cloneSettings(DEFAULT_SETTINGS)
  if (!partial || typeof partial !== 'object') return base
  const p = partial as Partial<Settings> & { mage?: Partial<MageSettings> }
  const merged: Settings = { ...base }
  for (const key of Object.keys(base) as (keyof Settings)[]) {
    if (key === 'mage') continue
    const value = p[key]
    if (value !== undefined && typeof value === typeof base[key]) {
      ;(merged as unknown as Record<string, unknown>)[key] = value
    }
  }
  if (p.mage && typeof p.mage === 'object') {
    const mage = { ...base.mage }
    for (const key of Object.keys(base.mage) as (keyof MageSettings)[]) {
      const value = p.mage[key]
      if (value !== undefined && typeof value === typeof base.mage[key]) {
        ;(mage as unknown as Record<string, unknown>)[key] = value
      }
    }
    merged.mage = mage
  }
  // Un pattern retiré du panneau ne doit pas rester coché, sans sélecteur pour en sortir.
  if (!OFFERED_PATTERNS.includes(merged.pattern)) merged.pattern = base.pattern
  // Le prototype 3D a d'abord permis de reculer la caméra jusqu'à 80 m.
  merged.cameraDistance = clamp(merged.cameraDistance, 5, MAX_CAMERA_DISTANCE)
  merged.cameraPitch = clamp(merged.cameraPitch, CAMERA_PITCH_RANGE.min, CAMERA_PITCH_RANGE.max)
  merged.npcCount = clamp(Math.round(merged.npcCount), 0, NPC_MAX)
  return merged
}
