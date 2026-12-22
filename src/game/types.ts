/**
 * Repère du monde : unités en mètres réels (1 yard WoW = 0,9144 m), origine au centre de la plateforme.
 * +x vers la droite de l'écran, +y vers le bas de l'écran (le boss est au nord, en haut).
 * "Gauche" / "droite" sont donc vus depuis le raid, face au boss.
 */
export interface Vec {
  x: number
  y: number
}

/** -1 = gauche (écran / raid), 1 = droite */
export type Side = -1 | 1

/** Portion d'une vague sans venin, en coordonnée tangente (le long de la vague, centre = 0). */
export interface Gap {
  from: number
  to: number
}

export type WaveSource = 'boss' | 'tail' | 'arrow'

export interface WaveSpec {
  source: WaveSource
  /** Centre de la vague à son apparition */
  origin: Vec
  /** Direction de déplacement (unitaire) */
  dir: Vec
  /** Longueur de la ligne de venin (perpendiculaire à dir) */
  length: number
  /** Épaisseur de la ligne (dans le sens de dir) */
  thickness: number
  speed: number
  /** Distance parcourue avant de disparaître */
  maxTravel: number
  gaps: Gap[]
  /**
   * Forme en croissants : la vague est découpée en morceaux de `piece` mètres,
   * dont les pointes sont décalées de `bend` mètres vers l'arrière (0 = ligne droite).
   */
  bend: number
  piece: number
  /** Vague en escalier : retrait d'un croissant au suivant (0 = croissants alignés), cf. `WaveShape.step` */
  step: number
}

export interface Wave extends WaveSpec {
  id: number
  castId: number
  traveled: number
  age: number
  hitPlayer: boolean
  /** La vague a fini sa course et disparaît en fondu */
  finished: boolean
  /** Temps de fondu restant */
  fade: number
}

export interface TelegraphSpec {
  kind: 'arrow'
  origin: Vec
  dir: Vec
  /** Longueur de la vague annoncée */
  length: number
  duration: number
}

export interface Telegraph extends TelegraphSpec {
  born: number
}

/** Côté d'un soak, vu face à la queue (comme les WeakAuras : "Left Soak", "Right Soak"). */
export type SoakSide = 'left' | 'right'

/** Zone à soak au bord de la plateforme, de part et d'autre de la queue (Spectral Coils). */
export interface SoakSpec {
  pos: Vec
  radius: number
  /** Temps entre l'apparition et la résolution */
  duration: number
  side: SoakSide
  /** Le joueur doit finir dans ce soak (le sien, ou n'importe lequel) */
  assigned: boolean
}

export interface Soak extends SoakSpec {
  id: number
  castId: number
  born: number
}

export type PlanEvent =
  | { at: number; kind: 'wave'; spec: WaveSpec }
  | { at: number; kind: 'telegraph'; telegraph: TelegraphSpec }
  /** Les soaks d'un même événement se résolvent ensemble : il faut être dans l'un d'eux. */
  | { at: number; kind: 'soak'; soaks: SoakSpec[] }

/** Aile levée pendant un intervalle (relatif au début du cast). side 0 = les deux ailes. */
export interface WingPhase {
  side: Side | 0
  from: number
  to: number
}

export interface CastPlan {
  name: string
  /** Durée de l'incantation (barre qui se remplit, télégraphe) */
  castTime: number
  /** Durée du canalisé qui suit l'incantation (barre qui se vide), 0 si aucun */
  channelTime: number
  wings: WingPhase[]
  /** Événements, `at` relatif au début de l'incantation */
  events: PlanEvent[]
  /** Moment de chaque spawn numéroté (phase 1), pour faire pulser son repère */
  spawnGroups?: { group: number; at: number }[]
  /** Moments où le bout de la queue lâche un éventail (phase 1) */
  tailSlams?: number[]
}

export type GameStatus = 'idle' | 'running' | 'paused' | 'dead'

export interface FloatingText {
  text: string
  pos: Vec
  color: string
  born: number
  life: number
}

export interface BlinkTrail {
  from: Vec
  to: Vec
  born: number
}

export interface Splash {
  pos: Vec
  born: number
}

export interface GameStats {
  elapsed: number
  casts: number
  cleanCasts: number
  streak: number
  bestStreak: number
  hits: number
  blinks: number
  blinkThroughs: number
  soaks: number
  soaksMissed: number
  /** Niveau 2 : séquences tapées à temps */
  qteDone: number
  /** Niveau 2 : séquences expirées */
  qteMissed: number
  /** Niveau 2 : mauvaises touches (la séquence reprend au début) */
  qteErrors: number
}
