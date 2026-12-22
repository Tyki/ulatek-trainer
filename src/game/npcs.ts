import {
  add,
  clamp,
  clampToOctagon,
  dot,
  fromAngle,
  insideOctagon,
  length,
  normalize,
  perp,
  pieceOffset,
  scale,
  sub,
  vec,
  waveLag,
  wavePieces,
  type WavePiece,
} from './geometry'
import type { Soak, Vec, WaveSpec } from './types'

/**
 * Autres joueurs du raid, pilotés par le jeu. Ils esquivent les vagues comme le joueur
 * (même vitesse, même hitbox) et ne se touchent jamais : chaque personnage fait 2 m de large.
 *
 * Quatre fois par seconde, on calcule une carte de survie commune : pour chaque case de la plateforme et chaque
 * instant à venir, jusqu'à quand on peut éviter toutes les vagues connues en jouant au mieux. Chaque PNJ choisit
 * ensuite un point qu'il peut rejoindre sans rien traverser et d'où la carte dit qu'il s'en sortira ; parmi ceux-là,
 * le plus confortable (près de sa place ou dans son soak, loin des autres).
 */

/** Distance minimale entre deux personnages (2 m de large chacun, plus un peu de jour) */
export const NPC_SPACING = 2.3
export const NPC_MAX = 19

/** Marge gardée autour des vagues, en plus de la hitbox : sur la carte (positions arrondies à la case), et en chemin */
const MAP_MARGIN = 0.5
const PATH_MARGIN = 0.15
/** La carte suppose qu'on court un peu moins vite qu'en vrai : de quoi rattraper les arrondis */
const PACE = 0.9
/**
 * Jusqu'où un PNJ anticipe (s). Assez pour voir une demi-vague du boss traverser toute la plateforme
 * dès l'incantation, et la suivante arriver de l'autre côté.
 */
const HORIZON = 12
/** Une vague de la queue est anticipée un peu avant son départ (repère et compte à rebours au sol) */
const SPAWN_WARNING = 2
/** Temps gardé pour s'échapper d'un point, au-delà de la prochaine réflexion */
const SLACK = 0.35
/** Poids du choix : une seconde de survie, une seconde de calme, un mètre d'écart avec sa place */
const SURVIVE = 20
const CALM = 3
const HOME = 0.3
/** Pénalités : viser la place d'un autre, croiser sa route */
const CROWD = 12
const CROSS = 30

/** Un PNJ revoit sa destination (et la carte est recalculée) tous les quarts de seconde */
const REPLAN = 0.25
/** Cases de la carte entre le centre et le bord de la plateforme : 1,6 m par case pour 40 m */
const CELLS = 25
/** Finesse de la vérification d'un trajet, quand une vague est à portée (s) */
const PATH_STEP = 0.02
/** Points testés autour du PNJ, sur 16 directions */
const RINGS = [1.6, 3.2, 5, 8, 12, 17, 24, 33]
const DIRECTIONS = 16

export interface Npc {
  id: number
  pos: Vec
  facing: Vec
  /** Point visé */
  target: Vec
  /** Place au repos, quand rien ne menace : un cercle lâche autour du centre */
  home: Vec
  /** Soak rejoint en fin de phase 1 (la moitié du raid de chaque côté) */
  soakSide: 'left' | 'right'
  replanAt: number
  /** Vagues qui l'ont déjà touché : une vague ne touche qu'une fois */
  hitBy: Set<number>
  lastHitAt: number
}

/** Une vague vue par un PNJ : en cours, ou annoncée (distance parcourue négative avant son départ). */
export interface Threat {
  origin: Vec
  dir: Vec
  tan: Vec
  /** Distance parcourue maintenant (négative si la vague n'est pas encore partie) */
  travel: number
  speed: number
  maxTravel: number
  half: number
  bend: number
  pieces: WavePiece[]
  /** Distance entre l'avant de la vague et son point le plus en retrait */
  lag: number
}

export interface KnownWave {
  threat: Threat
  /** Départ de la vague (dans le futur si elle est seulement annoncée) */
  spawnAt: number
  /** Demi-vague du boss : annoncée par l'aile levée, donc connue d'avance */
  boss: boolean
}

export interface NpcWorld {
  time: number
  arenaRadius: number
  speed: number
  hitRadius: number
  waves: KnownWave[]
  /** Soaks en cours */
  soaks: Soak[]
  player: Vec
  npcs: Npc[]
}

export function threatOf(spec: WaveSpec, travel: number): Threat {
  return {
    origin: spec.origin,
    dir: spec.dir,
    tan: perp(spec.dir),
    travel,
    speed: spec.speed,
    maxTravel: spec.maxTravel,
    half: spec.thickness / 2,
    bend: spec.bend,
    pieces: wavePieces(spec),
    lag: waveLag(spec),
  }
}

/**
 * Intervalle de temps (en secondes à partir de maintenant) pendant lequel la vague recouvre un cercle
 * de rayon r immobile en p, ou null. Calcul direct : la vague avance en ligne droite à vitesse constante.
 */
export function dangerWindow(t: Threat, p: Vec, r: number): { from: number; to: number } | null {
  const rel = sub(p, t.origin)
  const u = dot(rel, t.tan)
  const along = dot(rel, t.dir)
  let from = Infinity
  let to = -Infinity
  for (const piece of t.pieces) {
    if (u < piece.u0 - r || u > piece.u1 + r) continue
    const off = pieceOffset(piece, clamp(u, piece.u0, piece.u1), t.bend)
    const d0 = Math.max(0, along - off - t.half - r)
    const d1 = Math.min(t.maxTravel, along - off + t.half + r)
    if (d0 > d1) continue
    from = Math.min(from, (d0 - t.travel) / t.speed)
    to = Math.max(to, (d1 - t.travel) / t.speed)
  }
  return from <= to ? { from, to } : null
}

/** Places au repos : un cercle lâche autour du centre, assez grand pour que personne ne se touche. */
export function npcHomes(count: number, arenaRadius: number): Vec[] {
  const radius = Math.max(arenaRadius * 0.22, (count * NPC_SPACING * 1.3) / (2 * Math.PI))
  return Array.from({ length: count }, (_, i) => {
    const a = -Math.PI / 2 + ((i + 0.5) / count) * Math.PI * 2
    return add(vec(0, arenaRadius * 0.05), scale(fromAngle(a), radius))
  })
}

export function createNpc(id: number, home: Vec): Npc {
  return {
    id,
    pos: { ...home },
    facing: vec(0, -1),
    target: { ...home },
    home,
    soakSide: id % 2 === 0 ? 'left' : 'right',
    replanAt: 0,
    hitBy: new Set(),
    lastHitAt: -Infinity,
  }
}

/** Grille de la carte de survie. La case `count` est une fausse case, toujours mortelle : tout ce qui est hors plateforme. */
interface Grid {
  arenaRadius: number
  cell: number
  count: number
  x: Float64Array
  y: Float64Array
  /** Case à une position entière (i, j), ou `count` */
  at: (i: number, j: number) => number
  /** Par case : 4 voisines droites, puis pour chaque diagonale la case à (±1, ±1) et celle à (±2, ±2) */
  next: Int32Array
}

let lastGrid: Grid | null = null

function gridFor(arenaRadius: number): Grid {
  if (lastGrid?.arenaRadius === arenaRadius) return lastGrid
  const cell = arenaRadius / CELLS
  const side = 2 * CELLS + 1
  const index = new Int32Array(side * side).fill(-1)
  const xs: number[] = []
  const ys: number[] = []
  for (let j = -CELLS; j <= CELLS; j++) {
    for (let i = -CELLS; i <= CELLS; i++) {
      if (!insideOctagon(vec(i * cell, j * cell), arenaRadius - 1)) continue
      index[(j + CELLS) * side + i + CELLS] = xs.length
      xs.push(i * cell)
      ys.push(j * cell)
    }
  }
  const count = xs.length
  const at = (i: number, j: number): number => {
    if (Math.abs(i) > CELLS || Math.abs(j) > CELLS) return count
    const c = index[(j + CELLS) * side + i + CELLS]!
    return c < 0 ? count : c
  }
  const next = new Int32Array(count * 12)
  for (let c = 0; c < count; c++) {
    const i = Math.round(xs[c]! / cell)
    const j = Math.round(ys[c]! / cell)
    next.set(
      [
        at(i + 1, j), at(i - 1, j), at(i, j + 1), at(i, j - 1),
        at(i + 1, j + 1), at(i + 2, j + 2), at(i + 1, j - 1), at(i + 2, j - 2),
        at(i - 1, j + 1), at(i - 2, j + 2), at(i - 1, j - 1), at(i - 2, j - 2),
      ],
      c * 12,
    )
  }
  lastGrid = { arenaRadius, cell, count, x: Float64Array.from(xs), y: Float64Array.from(ys), at, next }
  return lastGrid
}

/** Case la plus proche d'un point (`count` s'il est trop près du bord) */
function cellAt(grid: Grid, p: Vec): number {
  return grid.at(Math.round(p.x / grid.cell), Math.round(p.y / grid.cell))
}

/**
 * Carte de survie : pour chaque case et chaque pas de temps, jusqu'à quel pas on peut éviter les vagues connues.
 * Calcul à rebours ; à chaque pas on peut rester, avancer d'une case (un pas à pleine vitesse), ou de deux cases
 * en diagonale (trois pas).
 */
export interface SurvivalMap {
  grid: Grid
  builtAt: number
  /** Durée d'un pas : une case à pleine vitesse */
  step: number
  layers: number
  /** Pas où l'on se fait toucher en jouant au mieux (`layers` : jamais) */
  escape: Uint8Array
  /** Pas où l'on se fait toucher en restant sur place */
  calm: Uint8Array
  threats: Threat[]
}

export function survivalMap(world: NpcWorld): SurvivalMap {
  const grid = gridFor(world.arenaRadius)
  const step = grid.cell / (Math.max(1, world.speed) * PACE)
  const layers = Math.min(200, Math.ceil(HORIZON / step))
  // Une rangée = toutes les cases, plus la fausse. Trois rangées de plus, sûres, pour finir les diagonales.
  const row = grid.count + 1
  const escape = new Uint8Array(row * (layers + 3))
  const calm = new Uint8Array(row * (layers + 3))
  const dead = new Uint8Array(row * (layers + 3))
  for (let l = 0; l < layers + 3; l++) dead[l * row + grid.count] = 1

  const threats = world.waves
    .filter((w) => w.boss || world.time >= w.spawnAt - SPAWN_WARNING)
    .map((w) => w.threat)
    .filter((t) => -t.travel / t.speed < HORIZON)
  const r = world.hitRadius + MAP_MARGIN
  for (const t of threats) {
    const u0 = t.pieces[0]!.u0 - r
    const u1 = t.pieces[t.pieces.length - 1]!.u1 + r
    for (let c = 0; c < grid.count; c++) {
      const u = (grid.x[c]! - t.origin.x) * t.tan.x + (grid.y[c]! - t.origin.y) * t.tan.y
      if (u < u0 || u > u1) continue
      const w = dangerWindow(t, vec(grid.x[c]!, grid.y[c]!), r)
      if (!w || w.to < 0) continue
      let l0 = Math.ceil(w.from / step)
      let l1 = Math.floor(w.to / step)
      // Vague si rapide qu'elle passe entre deux pas : on garde le plus proche.
      if (l0 > l1) l0 = l1 = Math.round((w.from + w.to) / 2 / step)
      for (let l = Math.max(0, l0); l <= Math.min(layers - 1, l1); l++) dead[l * row + c] = 1
    }
  }

  for (let l = layers; l < layers + 3; l++) {
    escape.fill(layers, l * row, l * row + grid.count)
    calm.fill(layers, l * row, l * row + grid.count)
  }
  const next = grid.next
  for (let l = layers - 1; l >= 0; l--) {
    const now = l * row
    const r1 = now + row
    const r2 = r1 + row
    const r3 = r2 + row
    for (let c = 0; c < grid.count; c++) {
      if (dead[now + c]) {
        escape[now + c] = l
        calm[now + c] = l
        continue
      }
      calm[now + c] = calm[r1 + c]!
      let best = escape[r1 + c]!
      const base = c * 12
      for (let k = 0; k < 4 && best < layers; k++) {
        const v = escape[r1 + next[base + k]!]!
        if (v > best) best = v
      }
      for (let k = 4; k < 12 && best < layers; k += 2) {
        const v = escape[r3 + next[base + k + 1]!]!
        if (v > best && !dead[r1 + next[base + k]!] && !dead[r2 + next[base + k]!]) best = v
      }
      escape[now + c] = best
    }
  }
  return { grid, builtAt: world.time, step, layers, escape, calm, threats }
}

/** Instants où une valeur qui part de x0 et varie de dx par seconde est entre lo et hi */
function between(x0: number, dx: number, lo: number, hi: number): [number, number] {
  if (Math.abs(dx) < 1e-9) return x0 >= lo && x0 <= hi ? [-Infinity, Infinity] : [Infinity, -Infinity]
  const a = (lo - x0) / dx
  const b = (hi - x0) / dx
  return a < b ? [a, b] : [b, a]
}

/**
 * Premier instant (en secondes après le départ) où une vague touche un cercle de rayon r qui court de `from` à `to`,
 * ou Infinity. `start` : heure de départ sur l'horloge des vagues. Dans le repère de la vague, le coureur va tout
 * droit : on n'examine de près que le court moment où il est à portée.
 */
export function hitOnTheWay(threats: Threat[], from: Vec, to: Vec, start: number, speed: number, r: number): number {
  const move = sub(to, from)
  const dist = length(move)
  if (dist < 1e-6) return Infinity
  const vel = scale(move, speed / dist)
  let first = dist / speed
  let hit = false
  for (const t of threats) {
    const rel = sub(from, t.origin)
    const travel = t.travel + t.speed * start
    const u = dot(rel, t.tan)
    const du = dot(vel, t.tan)
    const v = dot(rel, t.dir) - travel
    const dv = dot(vel, t.dir) - t.speed
    const reach = t.half + r
    const [a0, a1] = between(u, du, t.pieces[0]!.u0 - r, t.pieces[t.pieces.length - 1]!.u1 + r)
    const [b0, b1] = between(v, dv, -t.lag - reach, reach)
    const lo = Math.max(0, a0, b0, -travel / t.speed)
    const hi = Math.min(first, a1, b1, (t.maxTravel - travel) / t.speed)
    if (lo > hi) continue
    const n = Math.max(1, Math.ceil((hi - lo) / PATH_STEP))
    for (let k = 0; k <= n; k++) {
      const tau = lo + ((hi - lo) * k) / n
      const uu = u + du * tau
      const vv = v + dv * tau
      if (t.pieces.some((p) => uu >= p.u0 - r && uu <= p.u1 + r && Math.abs(vv - pieceOffset(p, clamp(uu, p.u0, p.u1), t.bend)) <= reach)) {
        first = tau
        hit = true
        break
      }
    }
  }
  return hit ? first : Infinity
}

/** Premier instant (horloge des vagues) où une vague touche un cercle immobile en p entre `from` et `until`, ou Infinity */
function hitInPlace(threats: Threat[], p: Vec, from: number, until: number, r: number): number {
  let first = Infinity
  for (const t of threats) {
    const w = dangerWindow(t, p, r)
    if (w && w.to >= from && w.from <= until) first = Math.min(first, Math.max(w.from, from))
  }
  return first
}

/** Soak de ce PNJ, s'il y en a un en cours */
function npcSoak(npc: Npc, world: NpcWorld): Soak | undefined {
  return world.soaks.find((sk) => sk.side === npc.soakSide) ?? world.soaks[0]
}

/**
 * Distance minimale entre deux personnages qui courent chacun en ligne droite vers leur destination, puis y restent.
 * Deux personnages déjà collés ne comptent que s'ils se rapprochent.
 */
function closest(a: Vec, aTo: Vec, b: Vec, bTo: Vec, speed: number): number {
  const ta = length(sub(aTo, a)) / speed
  const tb = length(sub(bTo, b)) / speed
  const at = (from: Vec, to: Vec, end: number, t: number): Vec => (t >= end ? to : add(from, scale(sub(to, from), t / end)))
  const times = [0, Math.min(ta, tb), Math.max(ta, tb)]
  const start = length(sub(b, a))
  let min = Infinity
  for (let k = 0; k < 2; k++) {
    // Entre deux arrivées, l'écart varie en ligne droite : c'est une distance à un segment.
    const d0 = sub(at(b, bTo, tb, times[k]!), at(a, aTo, ta, times[k]!))
    const d1 = sub(at(b, bTo, tb, times[k + 1]!), at(a, aTo, ta, times[k + 1]!))
    const move = sub(d1, d0)
    const len2 = dot(move, move)
    const t = len2 > 1e-9 ? clamp(-dot(d0, move) / len2, 0, 1) : 0
    min = Math.min(min, length(add(d0, scale(move, t))))
  }
  return start < NPC_SPACING + 0.1 && min > start - 0.05 ? Infinity : min
}

/** Choisit la destination du PNJ. */
export function planNpc(npc: Npc, map: SurvivalMap, world: NpcWorld): Vec {
  const { grid, step, layers } = map
  const row = grid.count + 1
  const start = world.time - map.builtAt
  const soak = npcSoak(npc, world)

  const cells = new Set<number>([cellAt(grid, npc.pos), cellAt(grid, npc.target), cellAt(grid, npc.home)])
  for (const d of RINGS) {
    for (let k = 0; k < DIRECTIONS; k++) cells.add(cellAt(grid, add(npc.pos, scale(fromAngle((k * Math.PI * 2) / DIRECTIONS), d))))
  }
  if (soak) {
    const n = Math.ceil(soak.radius / grid.cell)
    for (let i = -n; i <= n; i++) {
      for (let j = -n; j <= n; j++) cells.add(cellAt(grid, add(soak.pos, vec(i * grid.cell, j * grid.cell))))
    }
  }
  cells.delete(grid.count)

  let best = npc.pos
  let bestScore = -Infinity
  for (const c of cells) {
    const p = vec(grid.x[c]!, grid.y[c]!)
    const travel = length(sub(p, npc.pos))
    // Confort d'abord : c'est le moins cher à calculer, et il suffit souvent à écarter un point.
    let score = -0.05 * travel
    if (soak) {
      const d = length(sub(p, soak.pos))
      score += d <= soak.radius - 0.8 ? 25 : -0.4 * d
    } else score -= HOME * length(sub(p, npc.home))
    for (const other of world.npcs) {
      if (other !== npc && length(sub(p, other.target)) < NPC_SPACING + 0.3) score -= CROWD
    }
    if (length(sub(p, world.player)) < NPC_SPACING + 0.5) score -= CROWD
    if (length(sub(p, npc.target)) < 0.1) score += 1.5

    // Arrivé en avance, on reste là au moins jusqu'à la prochaine réflexion : c'est à ce moment-là qu'il faut
    // pouvoir encore s'échapper, pas maintenant.
    const arrive = Math.min(layers, Math.ceil((start + travel / world.speed) / step - 1e-6))
    const leave = Math.min(layers, Math.max(arrive, Math.ceil((start + REPLAN + SLACK) / step - 1e-6)))
    const escapeLayer = map.escape[leave * row + c]!
    const calm = map.calm[arrive * row + c]! * step - start
    const until = escapeLayer >= layers ? HORIZON : escapeLayer * step - start
    score += until * SURVIVE + calm * CALM
    if (score <= bestScore) continue
    const r = world.hitRadius + PATH_MARGIN
    const onTheWay = Math.min(
      hitOnTheWay(map.threats, npc.pos, p, start, world.speed, r),
      hitInPlace(map.threats, p, start + travel / world.speed, leave * step, r) - start,
    )
    if (onTheWay < until) score += (onTheWay - until) * SURVIVE
    if (score <= bestScore) continue
    for (const other of world.npcs) {
      if (other !== npc && closest(npc.pos, p, other.pos, other.target, world.speed) < NPC_SPACING) score -= CROSS
    }
    if (closest(npc.pos, p, world.player, world.player, world.speed) < NPC_SPACING) score -= CROSS
    if (score > bestScore) {
      bestScore = score
      best = p
    }
  }
  return best
}

/** Avance vers la destination, à la vitesse de course du joueur. */
export function moveNpc(npc: Npc, dt: number, speed: number): void {
  const to = sub(npc.target, npc.pos)
  const d = length(to)
  if (d < 0.05) return
  npc.pos = add(npc.pos, scale(to, Math.min(1, (speed * dt) / d)))
  npc.facing = normalize(to)
}

/**
 * Personne ne se touche : on écarte les PNJ trop proches les uns des autres, et du joueur
 * (le joueur, lui, n'est pas poussé). Quelques passes suffisent à tout démêler.
 */
export function separateNpcs(npcs: Npc[], player: Vec, arenaRadius: number, hitRadius: number): void {
  for (let pass = 0; pass < 4; pass++) {
    for (let i = 0; i < npcs.length; i++) {
      const a = npcs[i]!
      for (let j = i + 1; j < npcs.length; j++) {
        const b = npcs[j]!
        const delta = sub(b.pos, a.pos)
        const d = length(delta)
        if (d >= NPC_SPACING) continue
        const axis = d > 1e-6 ? scale(delta, 1 / d) : fromAngle(a.id * 2.4)
        const push = (NPC_SPACING - d) / 2
        a.pos = sub(a.pos, scale(axis, push))
        b.pos = add(b.pos, scale(axis, push))
      }
      const fromPlayer = sub(a.pos, player)
      const dp = length(fromPlayer)
      if (dp < NPC_SPACING) {
        const axis = dp > 1e-6 ? scale(fromPlayer, 1 / dp) : fromAngle(a.id * 2.4)
        a.pos = add(a.pos, scale(axis, NPC_SPACING - dp))
      }
    }
    for (const n of npcs) n.pos = clampToOctagon(n.pos, arenaRadius - hitRadius)
  }
}

/** Carte de survie en cours, gardée d'une image à l'autre : les PNJ réfléchissent à tour de rôle. */
export class NpcPlanner {
  private map: SurvivalMap | null = null

  reset(): void {
    this.map = null
  }

  /** Replanifie les PNJ dont c'est le tour (le monde n'est construit que si l'un d'eux en a besoin). */
  update(npcs: Npc[], time: number, world: () => NpcWorld): void {
    let w: NpcWorld | null = null
    if (!this.map || time >= this.map.builtAt + REPLAN) {
      w = world()
      this.map = survivalMap(w)
    }
    for (const npc of npcs) {
      if (npc.replanAt > time) continue
      w ??= world()
      npc.target = planNpc(npc, this.map, w)
      npc.replanAt = time + REPLAN
    }
  }
}
