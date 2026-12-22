import type { Gap, Vec } from './types'

export const vec = (x: number, y: number): Vec => ({ x, y })
export const add = (a: Vec, b: Vec): Vec => ({ x: a.x + b.x, y: a.y + b.y })
export const sub = (a: Vec, b: Vec): Vec => ({ x: a.x - b.x, y: a.y - b.y })
export const scale = (a: Vec, k: number): Vec => ({ x: a.x * k, y: a.y * k })
export const dot = (a: Vec, b: Vec): number => a.x * b.x + a.y * b.y
export const length = (a: Vec): number => Math.hypot(a.x, a.y)
/** Rotation de +90° (sens horaire à l'écran, puisque y descend) */
export const perp = (a: Vec): Vec => ({ x: -a.y, y: a.x })

export function normalize(a: Vec): Vec {
  const l = length(a)
  return l > 1e-9 ? { x: a.x / l, y: a.y / l } : { x: 0, y: 0 }
}

/** Rotation d'un angle (radians), sens horaire à l'écran puisque y descend. */
export function rotate(a: Vec, angle: number): Vec {
  const c = Math.cos(angle)
  const s = Math.sin(angle)
  return { x: a.x * c - a.y * s, y: a.x * s + a.y * c }
}

/**
 * Direction au sol d'une caméra 3D de cap `yaw` (radians) : 0 = vers le nord (le boss),
 * positif = tournée vers la gauche. C'est aussi la direction de la touche « avancer ».
 */
export function groundForward(yaw: number): Vec {
  return vec(-Math.sin(yaw), -Math.cos(yaw))
}

export function fromAngle(angle: number): Vec {
  return { x: Math.cos(angle), y: Math.sin(angle) }
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

/** Ramène un point à l'intérieur d'un cercle centré sur l'origine. */
export function clampToCircle(p: Vec, radius: number): Vec {
  const l = length(p)
  if (l <= radius) return p
  return scale(p, radius / l)
}

/*
 * Plateforme octogonale, comme en jeu : côtés plats face au boss (nord), à l'entrée (sud),
 * à l'est et à l'ouest. Elle est décrite par son apothème (distance centre → côté plat).
 */
const OCTAGON_NORMALS: Vec[] = Array.from({ length: 8 }, (_, k) => fromAngle((k * Math.PI) / 4))

export function octagonVertices(apothem: number): Vec[] {
  const circum = apothem / Math.cos(Math.PI / 8)
  return Array.from({ length: 8 }, (_, k) => scale(fromAngle(Math.PI / 8 + (k * Math.PI) / 4), circum))
}

export function insideOctagon(p: Vec, apothem: number): boolean {
  return OCTAGON_NORMALS.every((n) => dot(p, n) <= apothem + 1e-9)
}

/** Ramène un point dans l'octogone (projection sur les côtés dépassés). */
export function clampToOctagon(p: Vec, apothem: number): Vec {
  let q = p
  for (let pass = 0; pass < 4; pass++) {
    let moved = false
    for (const n of OCTAGON_NORMALS) {
      const d = dot(q, n) - apothem
      if (d > 1e-9) {
        q = sub(q, scale(n, d))
        moved = true
      }
    }
    if (!moved) break
  }
  return q
}

/** Point le plus avancé de l'octogone dans une direction (fonction de support). */
export function octagonSupport(dir: Vec, apothem: number): number {
  return Math.max(...octagonVertices(apothem).map((v) => dot(v, dir)))
}

export interface WaveShape {
  center: Vec
  dir: Vec
  length: number
  thickness: number
  gaps: Gap[]
  /** Recul des pointes de chaque croissant, en mètres (0 = ligne droite) */
  bend?: number
  /** Longueur visée d'un croissant */
  piece?: number
  /**
   * Vague en escalier : retrait d'un croissant au suivant, en mètres.
   * Positif : le côté +u (perp(dir)) est en tête ; négatif : le côté -u.
   */
  step?: number
}

/** Ce qui fixe le découpage d'une vague, valable aussi pour une vague pas encore lancée. */
export type WaveLayout = Pick<WaveShape, 'length' | 'gaps' | 'bend' | 'piece' | 'step'>

/** Un croissant d'une vague. */
export interface WavePiece {
  u0: number
  u1: number
  /** Retrait du croissant derrière le centre de la vague, ≤ 0 (marche de l'escalier) */
  shift: number
  /** Bornes coupées entre deux croissants (et non au bout d'une portion pleine) */
  cut0: boolean
  cut1: boolean
}

/** Découpe d'une portion pleine [a, b] en croissants de longueur proche de `piece`. */
export function splitPieces(a: number, b: number, piece: number): [number, number][] {
  const count = Math.max(1, Math.round((b - a) / Math.max(0.5, piece)))
  const size = (b - a) / count
  return Array.from({ length: count }, (_, i) => [a + i * size, a + (i + 1) * size] as [number, number])
}

/**
 * Croissants d'une vague : ses portions pleines, découpées si la vague est courbée ou en escalier.
 * Le croissant de tête sert de référence (retrait 0), les marches suivantes sont en retrait.
 */
export function wavePieces(shape: WaveLayout): WavePiece[] {
  const step = shape.step ?? 0
  const split = (shape.bend ?? 0) > 0 || step !== 0
  const spans = solidIntervals(shape.length, shape.gaps).flatMap(([a, b]) =>
    (split ? splitPieces(a, b, shape.piece ?? 5) : [[a, b] as [number, number]]).map(([u0, u1]) => ({
      u0,
      u1,
      cut0: u0 !== a,
      cut1: u1 !== b,
    })),
  )
  const lead = Math.max(0, step * (spans.length - 1))
  return spans.map((span, i) => ({ ...span, shift: step * i - lead }))
}

/** Position du milieu de l'épaisseur en u, dans le sens du déplacement : marche moins recul de la pointe. */
export function pieceOffset(piece: WavePiece, u: number, bend: number): number {
  const mid = (piece.u0 + piece.u1) / 2
  const hl = (piece.u1 - piece.u0) / 2
  const s = hl > 0 ? clamp((u - mid) / hl, -1, 1) : 0
  return piece.shift - bend * s * s
}

/** Distance entre le centre de la vague et son point le plus en arrière (pointes et marches comprises). */
export function waveLag(shape: WaveLayout): number {
  return (shape.bend ?? 0) + Math.max(0, ...wavePieces(shape).map((p) => -p.shift))
}

/** Marches d'une vague : croissants voisins au même retrait regroupés (sillage, trajectoire). */
export function waveSteps(shape: WaveLayout): { u0: number; u1: number; shift: number }[] {
  const out: { u0: number; u1: number; shift: number }[] = []
  for (const p of wavePieces(shape)) {
    const last = out[out.length - 1]
    if (last && p.cut0 && last.shift === p.shift) last.u1 = p.u1
    else out.push({ u0: p.u0, u1: p.u1, shift: p.shift })
  }
  return out
}

function nearestPiece(u: number, pieces: WavePiece[]): WavePiece | undefined {
  let best: WavePiece | undefined
  let bestDist = Infinity
  for (const p of pieces) {
    const d = u < p.u0 ? p.u0 - u : u > p.u1 ? u - p.u1 : 0
    if (d < bestDist) {
      bestDist = d
      best = p
    }
  }
  return best
}

/** Coordonnées locales : u le long de la vague, v dans le sens du déplacement (corrigé de la courbure et des marches). */
export function toWaveLocal(p: Vec, shape: WaveShape): { u: number; v: number } {
  const rel = sub(p, shape.center)
  const u = dot(rel, perp(shape.dir))
  let v = dot(rel, shape.dir)
  if (shape.bend || shape.step) {
    const piece = nearestPiece(u, wavePieces(shape))
    if (piece) v -= pieceOffset(piece, u, shape.bend ?? 0)
  }
  return { u, v }
}

/** Un cercle de rayon r est "dans le trou" s'il y tient entièrement. */
function insideGap(u: number, r: number, gaps: Gap[]): boolean {
  return gaps.some((g) => u - r >= g.from && u + r <= g.to)
}

/**
 * Le cercle touche la vague s'il touche l'un de ses croissants. Chacun est testé à part :
 * près d'une marche, le croissant voisin (plus avancé) peut toucher même si le centre est en face de l'autre.
 */
export function circleHitsWave(p: Vec, r: number, shape: WaveShape): boolean {
  const rel = sub(p, shape.center)
  const u = dot(rel, perp(shape.dir))
  const v = dot(rel, shape.dir)
  const reach = shape.thickness / 2 + r
  const bend = shape.bend ?? 0
  return wavePieces(shape).some(
    (piece) =>
      u >= piece.u0 - r && u <= piece.u1 + r && Math.abs(v - pieceOffset(piece, clamp(u, piece.u0, piece.u1), bend)) <= reach,
  )
}

/**
 * Vrai si le segment a→b traverse la vague d'un côté à l'autre (sans passer par un trou).
 * Sert à détecter un Blink "à travers" une vague.
 */
export function segmentCrossesWave(a: Vec, b: Vec, shape: WaveShape): boolean {
  const la = toWaveLocal(a, shape)
  const lb = toWaveLocal(b, shape)
  const half = shape.thickness / 2
  const opposite = (la.v < -half && lb.v > half) || (la.v > half && lb.v < -half)
  if (!opposite) return false
  const t = la.v / (la.v - lb.v)
  const u = la.u + (lb.u - la.u) * t
  if (Math.abs(u) > shape.length / 2) return false
  return !insideGap(u, 0, shape.gaps)
}

/** Portions pleines d'une vague, une fois les trous retirés. */
export function solidIntervals(lengthValue: number, gaps: Gap[]): [number, number][] {
  const half = lengthValue / 2
  const sorted = [...gaps].sort((g1, g2) => g1.from - g2.from)
  const out: [number, number][] = []
  let cursor = -half
  for (const g of sorted) {
    const from = clamp(g.from, -half, half)
    const to = clamp(g.to, -half, half)
    if (from > cursor) out.push([cursor, from])
    cursor = Math.max(cursor, to)
  }
  if (cursor < half) out.push([cursor, half])
  return out
}

/**
 * Distance que le centre d'une vague doit parcourir pour que toute la ligne soit sortie
 * de la plateforme octogonale (la ligne est perpendiculaire à dir).
 * `lag` : retrait du point le plus en arrière (pointes, marches), cf. `waveLag`.
 */
export function travelToExit(origin: Vec, dir: Vec, apothem: number, thickness: number, lag = 0): number {
  return octagonSupport(dir, apothem) + thickness / 2 + lag + 1 - dot(origin, dir)
}
