import { clamp, dot, fromAngle, normalize, octagonSupport, perp, scale, sub, travelToExit, vec, waveLag } from './geometry'
import { waveSpeed, type PatternId, type Settings } from './settings'
import type { CastPlan, Gap, PlanEvent, Side, SoakSpec, Vec, WaveSource, WaveSpec, WingPhase } from './types'

export interface PlanContext {
  settings: Settings
  rng: () => number
  /** Aile à lever pour ce cast (alternée par le moteur) */
  wingSide: Side
  tailSide: Side
  player: Vec
}

const between = (rng: () => number, min: number, max: number) => min + (max - min) * rng()

/** Forme des vagues observée en jeu : une rangée de croissants de venin. */
export const CRESCENT_PIECE = 5
export const CRESCENT_BEND = 1.2

function waveSpec(
  s: Settings,
  source: WaveSource,
  origin: Vec,
  dir: Vec,
  length: number,
  gaps: Gap[] = [],
  shape: { bend: number; piece: number; step?: number } = { bend: CRESCENT_BEND, piece: CRESCENT_PIECE },
): WaveSpec {
  const step = shape.step ?? 0
  return {
    source,
    origin,
    dir,
    length,
    thickness: s.waveThickness,
    speed: waveSpeed(s),
    maxTravel: travelToExit(origin, dir, s.arenaRadius, s.waveThickness, waveLag({ length, gaps, ...shape })),
    gaps,
    bend: shape.bend,
    piece: shape.piece,
    step,
  }
}

/**
 * Point de spawn d'une vague supplémentaire, relevé sur le plan du raid.
 * `angle` : normale du côté de l'octogone devant lequel il se trouve, en degrés
 * (0 = est, 90 = sud, -90 = nord, y vers le bas).
 */
export interface SpawnPoint {
  angle: number
  /** Ordre d'apparition : tous les 1, puis les 2, puis les 3 */
  group: 1 | 2 | 3
  /** Distance hors de la plateforme, en mètres */
  outside: number
}

/** Queue à gauche (ouest). */
export const SPAWNS_TAIL_LEFT: readonly SpawnPoint[] = [
  { angle: 45, group: 1, outside: 4 }, // sud-est
  { angle: 90, group: 1, outside: 4 }, // sud (numéro coupé sur le plan)
  { angle: 0, group: 2, outside: 4 }, // est
  { angle: 135, group: 2, outside: 4 }, // sud-ouest
  { angle: -45, group: 3, outside: 4 }, // nord-est
  { angle: -90, group: 3, outside: 4 }, // nord, derrière Ula'tek
]

/** Queue à droite (est). */
export const SPAWNS_TAIL_RIGHT: readonly SpawnPoint[] = [
  { angle: 135, group: 1, outside: 4 }, // sud-ouest
  { angle: 45, group: 1, outside: 4 }, // sud-est
  { angle: 180, group: 2, outside: 4 }, // ouest
  { angle: 0, group: 2, outside: 9 }, // est, derrière la queue
  { angle: -135, group: 3, outside: 4 }, // nord-ouest
  { angle: 90, group: 3, outside: 4 }, // sud
]

export interface PlacedSpawn {
  pos: Vec
  group: number
}

export function tailSpawnPoints(tailSide: Side, arenaRadius: number): PlacedSpawn[] {
  const table = tailSide === -1 ? SPAWNS_TAIL_LEFT : SPAWNS_TAIL_RIGHT
  return table.map(({ angle, group, outside }) => {
    const normal = fromAngle((angle * Math.PI) / 180)
    return {
      pos: scale(normal, arenaRadius + outside),
      group,
    }
  })
}

/** Les vagues d'éventail sont un seul grand croissant chacune, comme en jeu. */
export const FAN_BEND_RATIO = 0.16
/** Une vague d'éventail vise toujours la plateforme : sa ligne passe à moins de 95 % de l'apothème du centre. */
export const FAN_AIM_RATIO = 0.95
/** Écart minimal entre deux vagues voisines d'un éventail, en part du secteur de chacune */
export const FAN_MIN_GAP = 0.3

/**
 * Angles des vagues d'un éventail autour de la direction du centre, en radians, tirés au hasard à chaque spawn.
 * `limit` : écart maximal pour viser encore la plateforme. Le cône ±limit est partagé en `count` secteurs
 * et chaque vague tombe au hasard dans le sien : l'éventail reste ouvert, sans deux vagues confondues.
 */
export function fanAngles(count: number, limit: number, rng: () => number): number[] {
  const sector = (2 * limit) / count
  const margin = (sector * FAN_MIN_GAP) / 2
  return Array.from({ length: count }, (_, i) => {
    const lo = -limit + i * sector + (i > 0 ? margin : 0)
    const hi = -limit + (i + 1) * sector - (i < count - 1 ? margin : 0)
    return lo + (hi - lo) * rng()
  })
}

/** Le bout de la queue touche le milieu de son côté plat, un peu vers le boss (plan du raid). */
export const TAIL_TIP_Y_RATIO = -0.06
/** Écart de chaque soak par rapport au bout de la queue, le long du bord (VOD : un de chaque côté). */
export const SOAK_OFFSET_RATIO = 0.27

/**
 * Les deux soaks de Spectral Coils, au bord de la plateforme de part et d'autre de la queue.
 * Gauche / droite comme dans les WeakAuras : vus face à la queue, depuis la plateforme.
 */
export function tailSoakPoints(tailSide: Side, arenaRadius: number, radius: number): { side: 'left' | 'right'; pos: Vec }[] {
  const x = tailSide * (arenaRadius - radius - 1)
  const tipY = arenaRadius * TAIL_TIP_Y_RATIO
  const offset = arenaRadius * SOAK_OFFSET_RATIO
  // Face à l'ouest (queue à gauche), la gauche est au sud ; face à l'est, au nord.
  const leftY = tipY - tailSide * offset
  const rightY = tipY + tailSide * offset
  return [
    { side: 'left', pos: vec(x, leftY) },
    { side: 'right', pos: vec(x, rightY) },
  ]
}

/** Point d'où partent les éventails de la queue : son bout, juste au bord de la plateforme. */
export function tailTipPoint(tailSide: Side, arenaRadius: number): PlacedSpawn {
  return {
    pos: vec(tailSide * (arenaRadius + 2), arenaRadius * TAIL_TIP_Y_RATIO),
    group: 0,
  }
}

/**
 * Une demi-vague d'Ula'tek (VOD) : quelques croissants posés en escalier. Le croissant du bord
 * de la plateforme est en tête, chaque marche vers le centre est un peu en retrait.
 */
export const HALF_WAVE_PIECES = 5
export const HALF_WAVE_BEND = 0.8
/** Retrait d'une marche à la suivante, en fraction de l'épaisseur de la vague */
export const HALF_WAVE_STEP_RATIO = 0.75

/** Point de départ d'une vague juste hors de la plateforme, côté opposé à sa direction. */
function edgeOrigin(s: Settings, dir: Vec, offsetAlong: Vec): Vec {
  const back = octagonSupport(dir, s.arenaRadius) + s.waveThickness / 2 + 1
  return vec(offsetAlong.x - dir.x * back, offsetAlong.y - dir.y * back)
}

/**
 * Phase 1 : incantation (aile levée = côté qui va être balayé), puis canalisé.
 * Ula'tek envoie une demi-vague du côté de l'aile levée, change d'aile à mi-canalisé
 * et envoie l'autre moitié : il faut repasser derrière la première.
 * Selon le côté de la queue, des vagues partent en éventail de points fixes autour
 * de la plateforme, dans l'ordre 1, 2 puis 3 (cf. `SPAWNS_TAIL_LEFT` / `SPAWNS_TAIL_RIGHT`).
 * Le bout de la queue fouette aussi et lâche ses propres éventails (VOD : deux, à 4 s d'écart).
 */
export function buildPhase1(ctx: PlanContext): CastPlan {
  const { settings: s, wingSide, tailSide, rng } = ctx
  const R = s.arenaRadius
  const events: PlanEvent[] = []
  const channel = Math.max(0, s.channelTime)
  const channelStart = s.castTime

  // Demi-vague : du bord extérieur jusqu'au centre (coverage 0.5), un peu au-delà par défaut (0.6).
  const cover = clamp(s.bossWaveCoverage, 0.2, 1) * 2 * R
  const outer = R + 3
  const inner = R - cover
  const down = vec(0, 1)
  const sides: { side: Side; start: number }[] = [
    { side: wingSide, start: channelStart },
    { side: wingSide === 1 ? -1 : 1, start: channelStart + channel / 2 },
  ]

  for (const { side, start } of sides) {
    const centerX = (side * (inner + outer)) / 2
    const length = outer - inner
    // Côté du bord le long de la vague (u = perp(dir)) : c'est lui qui mène l'escalier.
    const outerU = Math.sign(dot(vec(side, 0), perp(down)))
    const shape = {
      bend: HALF_WAVE_BEND,
      piece: length / HALF_WAVE_PIECES,
      step: outerU * HALF_WAVE_STEP_RATIO * s.waveThickness,
    }
    for (let i = 0; i < s.bossWaveCount; i++) {
      events.push({
        at: start + i * s.bossWaveInterval,
        kind: 'wave',
        spec: waveSpec(s, 'boss', edgeOrigin(s, down, vec(centerX, 0)), down, length, [], shape),
      })
    }
  }

  // Ailes : la première se lève pendant l'incantation, la seconde un peu avant sa série de vagues.
  const end = channelStart + channel
  const lead = Math.min(1.5, s.castTime)
  const wings: WingPhase[] = sides.map(({ side, start }, k) => {
    const next = sides[k + 1]
    const lastWave = start + Math.max(0, s.bossWaveCount - 1) * s.bossWaveInterval
    const from = k === 0 ? 0 : Math.max(0, start - lead)
    // L'aile se baisse après sa dernière vague, avant que l'autre ne se lève.
    const to = next ? Math.min(lastWave + 0.4, next.start - lead) : Math.max(end, lastWave + 0.4)
    return { side, from, to }
  })

  let spawnGroups: { group: number; at: number }[] | undefined
  let tailSlams: number[] | undefined
  const soakAt = channelStart + channel + Math.max(0, s.soakDelay)
  if (s.tailEnabled) {
    const count = Math.max(1, Math.round(s.tailFanCount))
    const length = Math.max(1, s.tailWaveLength)
    const shape = { bend: length * FAN_BEND_RATIO, piece: length }
    // Nouveaux angles à chaque spawn, dans le cône qui vise la plateforme (autour de la direction du centre).
    const pushFan = (spawn: PlacedSpawn, at: number) => {
      const axis = Math.atan2(-spawn.pos.y, -spawn.pos.x)
      const limit = Math.asin(Math.min(1, (FAN_AIM_RATIO * R) / Math.hypot(spawn.pos.x, spawn.pos.y)))
      for (const angle of fanAngles(count, limit, rng)) {
        const dir = fromAngle(axis + angle)
        events.push({ at, kind: 'wave', spec: waveSpec(s, 'tail', spawn.pos, dir, length, [], shape) })
      }
    }
    // Une série de spawns numérotés : les deux n°1 ensemble, puis les n°2, puis les n°3.
    const groups: { group: number; at: number }[] = []
    const spawnRound = (first: number, interval: number) => {
      const groupAt = (group: number) => first + (group - 1) * interval
      for (const group of [1, 2, 3]) groups.push({ group, at: groupAt(group) })
      for (const spawn of tailSpawnPoints(tailSide, R)) pushFan(spawn, groupAt(spawn.group))
    }

    spawnRound(channelStart + Math.max(0, s.tailSpawnDelay), Math.max(0, s.tailWaveInterval))
    // VOD : des vagues traversent encore la plateforme vers les soaks. Les spawns relancent leur série.
    if (s.soakEnabled && s.soakWavesEnabled) {
      spawnRound(soakAt + Math.max(0, s.soakWavesDelay), Math.max(0.3, s.soakWavesInterval))
    }
    spawnGroups = groups

    const tip = tailTipPoint(tailSide, R)
    tailSlams = []
    for (let k = 0; k < Math.max(0, Math.round(s.tailSlamCount)); k++) {
      const at = channelStart + Math.max(0, s.tailSlamDelay) + k * Math.max(0.3, s.tailSlamInterval)
      tailSlams.push(at)
      pushFan(tip, at)
    }
  }

  // Destination finale : les soaks de la queue apparaissent après le canalisé.
  if (s.tailEnabled && s.soakEnabled) {
    const soaks: SoakSpec[] = tailSoakPoints(tailSide, R, s.soakRadius).map(({ side, pos }) => ({
      pos,
      side,
      radius: s.soakRadius,
      duration: Math.max(1, s.soakDuration),
      assigned: s.soakTarget === 'any' || s.soakTarget === side,
    }))
    events.push({ at: soakAt, kind: 'soak', soaks })
  }

  return { name: 'Caustic Waves', castTime: s.castTime, channelTime: channel, wings, events, spawnGroups, tailSlams }
}

/**
 * Phase 3 : murs pleine largeur depuis le boss, avec des trous.
 * Chaque trou se décale d'un mur à l'autre, sans jamais dépasser ce qu'on peut parcourir
 * à pied entre deux murs : le pattern reste toujours faisable.
 */
export function buildPhase3Gaps(ctx: PlanContext): CastPlan {
  const { settings: s, rng } = ctx
  const R = s.arenaRadius
  const down = vec(0, 1)
  const gapCount = Math.max(1, Math.round(s.gapCount))
  const width = Math.max(1, s.gapWidth)
  const limit = Math.max(0, R * 0.65 - width / 2)
  const region = (2 * limit) / gapCount
  const maxShift = Math.max(width / 2, s.moveSpeed * s.wallInterval * 0.7)

  const centers: number[] = []
  for (let k = 0; k < gapCount; k++) centers.push(-limit + region * (k + between(rng, 0.2, 0.8)))

  const events: PlanEvent[] = []
  for (let i = 0; i < s.wallCount; i++) {
    if (i > 0) {
      for (let k = 0; k < gapCount; k++) {
        const lo = -limit + region * k
        const hi = lo + region
        const current = centers[k] ?? 0
        centers[k] = clamp(current + between(rng, -maxShift, maxShift), lo, hi)
      }
    }
    const gaps = centers.map((c) => ({ from: c - width / 2, to: c + width / 2 }))
    events.push({
      at: s.castTime + i * s.wallInterval,
      kind: 'wave',
      spec: waveSpec(s, 'boss', edgeOrigin(s, down, vec(0, 0)), down, 2 * R + 6, gaps),
    })
  }
  const lastWall = s.castTime + Math.max(0, s.wallCount - 1) * s.wallInterval
  return {
    name: 'Caustic Waves',
    castTime: s.castTime,
    channelTime: 0,
    wings: [{ side: 0, from: 0, to: lastWall + 0.4 }],
    events,
  }
}

/**
 * Phase 3 Mythique : à l'expiration de Volatile Purge, chaque soaker libère une vague
 * dans la direction de sa flèche. Ici les points et directions sont aléatoires.
 */
export function buildMythicArrows(ctx: PlanContext): CastPlan {
  const { settings: s, rng } = ctx
  const R = s.arenaRadius
  const events: PlanEvent[] = []
  for (let i = 0; i < s.arrowCount; i++) {
    const angle = between(rng, 0, Math.PI * 2)
    const radius = Math.sqrt(rng()) * R * 0.7
    const origin = vec(Math.cos(angle) * radius, Math.sin(angle) * radius)
    // Direction plutôt vers l'intérieur de la plateforme, avec une bonne part d'aléatoire.
    const inward = radius > 1 ? normalize(sub(vec(0, 0), origin)) : fromAngle(between(rng, 0, Math.PI * 2))
    const spread = between(rng, -Math.PI / 2.2, Math.PI / 2.2)
    const base = Math.atan2(inward.y, inward.x)
    const dir = fromAngle(base + spread)
    const waveAt = s.arrowWarnTime + i * s.arrowInterval
    events.push({
      at: waveAt - s.arrowWarnTime,
      kind: 'telegraph',
      telegraph: { kind: 'arrow', origin, dir, length: s.arrowWaveLength, duration: s.arrowWarnTime },
    })
    events.push({
      at: waveAt,
      kind: 'wave',
      spec: waveSpec(s, 'arrow', origin, dir, s.arrowWaveLength),
    })
  }
  return { name: 'Volatile Purge', castTime: s.arrowWarnTime, channelTime: 0, wings: [], events }
}

/** Mur sans trou : seul un Blink permet de passer. Vient du boss, ou de la queue si elle est active. */
export function buildBlinkWall(ctx: PlanContext): CastPlan {
  const { settings: s, rng, tailSide } = ctx
  const R = s.arenaRadius
  const events: PlanEvent[] = []
  const wings: WingPhase[] = []
  for (let i = 0; i < s.blinkWallCount; i++) {
    const fromTail = s.tailEnabled && rng() < 0.5
    const dir = fromTail ? vec(-tailSide, 0) : vec(0, 1)
    const at = s.castTime + i * Math.max(s.wallInterval, 1)
    if (!fromTail) wings.push({ side: 0, from: i === 0 ? 0 : at - 1, to: at + 0.4 })
    events.push({
      at,
      kind: 'wave',
      spec: waveSpec(s, fromTail ? 'tail' : 'boss', edgeOrigin(s, dir, vec(0, 0)), dir, 2 * R + 6),
    })
  }
  return { name: 'Caustic Waves', castTime: s.castTime, channelTime: 0, wings, events }
}

export function buildCast(pattern: PatternId, ctx: PlanContext): CastPlan {
  switch (pattern) {
    case 'p1':
      return buildPhase1(ctx)
    case 'p3gaps':
      return buildPhase3Gaps(ctx)
    case 'mythicArrows':
      return buildMythicArrows(ctx)
    case 'blinkWall':
      return buildBlinkWall(ctx)
  }
}
