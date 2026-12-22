import * as THREE from 'three'
import { CameraRig, type CameraOptions } from './camera3d'
import { Game, PLAYER_RADIUS } from './engine'
import {
  add,
  clamp,
  octagonVertices,
  perp,
  pieceOffset,
  scale,
  sub,
  vec,
  wavePieces,
  waveSteps,
  type WavePiece,
  type WaveShape,
} from './geometry'
import { TAIL_TIP_Y_RATIO, tailSpawnPoints, tailTipPoint } from './patterns'
import type { Npc } from './npcs'
import type { Side, Vec, WaveSpec } from './types'

/*
 * Rendu du jeu en 3D (Three.js). Lit le `Game` sans rien y changer : le jeu reste plan,
 * seul l'affichage est en 3D. Repère : un point (x, y) du jeu est en (x, 0, y).
 * Ce qui doit rester lisible (textes, numéros des spawns, comptes à rebours) est dessiné
 * par-dessus, sur un calque canvas, aux positions projetées.
 */

const WATER_Y = -1.4
const DECAL_Y = 0.03
const BOSS_OFFSET = 6
const PLAYER_HEIGHT = 1.85
const FADE_TIME = 0.35

type RGB = [number, number, number]
type RGBA = [number, number, number, number]

/** Couleur sRGB (0-255) convertie dans l'espace linéaire où Three.js calcule. */
function lin(r: number, g: number, b: number): RGB {
  const c = new THREE.Color().setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace)
  return [c.r, c.g, c.b]
}
const rgba = (c: RGB, a: number): RGBA => [c[0], c[1], c[2], a]
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]

const C = {
  venomDeep: lin(40, 110, 25),
  venom: lin(140, 240, 80),
  venomBright: lin(225, 255, 170),
  arrow: lin(255, 170, 60),
  spectral: lin(120, 235, 225),
  blink: lin(127, 227, 255),
  blinkPale: lin(190, 240, 255),
  grey: lin(160, 160, 170),
  gold: lin(232, 210, 150),
  dark: lin(8, 18, 26),
  white: lin(255, 255, 255),
  mage: lin(63, 199, 235),
  player: lin(242, 209, 132),
}

// ---------------------------------------------------------------- formes plates

/**
 * Triangles plats redessinés à chaque image (repères au sol, anneaux, flèches…), avec une couleur
 * et une transparence par sommet : de quoi faire des dégradés sans texture.
 */
class FlatBatch {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>
  private pos: Float32Array
  private colors: Float32Array
  private n = 0
  private y = 0

  constructor(material: THREE.MeshBasicMaterial, capacity = 8192) {
    this.pos = new Float32Array(capacity * 3)
    this.colors = new Float32Array(capacity * 4)
    this.mesh = new THREE.Mesh(this.makeGeometry(), material)
    this.mesh.frustumCulled = false
  }

  private makeGeometry(): THREE.BufferGeometry {
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage))
    geo.setAttribute('color', new THREE.BufferAttribute(this.colors, 4).setUsage(THREE.DynamicDrawUsage))
    return geo
  }

  begin(): void {
    this.n = 0
  }

  /** Hauteur des prochains triangles */
  at(y: number): this {
    this.y = y
    return this
  }

  end(): void {
    const geo = this.mesh.geometry
    geo.setDrawRange(0, this.n)
    const p = geo.getAttribute('position') as THREE.BufferAttribute
    const c = geo.getAttribute('color') as THREE.BufferAttribute
    p.needsUpdate = true
    c.needsUpdate = true
  }

  private vertex(p: Vec, c: RGBA): void {
    if ((this.n + 1) * 3 > this.pos.length) this.grow()
    const i = this.n++
    this.pos[i * 3] = p.x
    this.pos[i * 3 + 1] = this.y
    this.pos[i * 3 + 2] = p.y
    this.colors.set(c, i * 4)
  }

  private grow(): void {
    const pos = new Float32Array(this.pos.length * 2)
    pos.set(this.pos)
    const colors = new Float32Array(this.colors.length * 2)
    colors.set(this.colors)
    this.pos = pos
    this.colors = colors
    this.mesh.geometry.dispose()
    this.mesh.geometry = this.makeGeometry()
  }

  tri(a: Vec, b: Vec, c: Vec, ca: RGBA, cb: RGBA = ca, cc: RGBA = ca): void {
    this.vertex(a, ca)
    this.vertex(b, cb)
    this.vertex(c, cc)
  }

  /** Quadrilatère a-b-c-d ; ca/cb pour le côté a-b, cc/cd pour le côté c-d. */
  quad(a: Vec, b: Vec, c: Vec, d: Vec, ca: RGBA, cb: RGBA = ca, cc: RGBA = cb, cd: RGBA = ca): void {
    this.tri(a, b, c, ca, cb, cc)
    this.tri(a, c, d, ca, cc, cd)
  }

  /** Polygone convexe */
  poly(points: Vec[], c: RGBA): void {
    const first = points[0]
    if (!first) return
    for (let i = 1; i < points.length - 1; i++) {
      const p1 = points[i]
      const p2 = points[i + 1]
      if (p1 && p2) this.tri(first, p1, p2, c)
    }
  }

  /** Disque en dégradé radial */
  disc(center: Vec, r: number, inner: RGBA, outer: RGBA = inner, segments = 40): void {
    for (let i = 0; i < segments; i++) {
      const a0 = (i / segments) * Math.PI * 2
      const a1 = ((i + 1) / segments) * Math.PI * 2
      this.tri(
        center,
        vec(center.x + Math.cos(a0) * r, center.y + Math.sin(a0) * r),
        vec(center.x + Math.cos(a1) * r, center.y + Math.sin(a1) * r),
        inner,
        outer,
        outer,
      )
    }
  }

  /** Anneau (ou arc, de a0 à a1, angles du jeu : 0 = est, sens horaire vu de dessus) */
  ring(center: Vec, r0: number, r1: number, c: RGBA, a0 = 0, a1 = Math.PI * 2, outer: RGBA = c): void {
    const span = a1 - a0
    if (Math.abs(span) < 1e-4) return
    const segments = Math.min(160, Math.max(6, Math.ceil(Math.abs(span) * Math.max(6, r1 * 2))))
    for (let i = 0; i < segments; i++) {
      const t0 = a0 + (span * i) / segments
      const t1 = a0 + (span * (i + 1)) / segments
      const c0 = Math.cos(t0)
      const s0 = Math.sin(t0)
      const c1 = Math.cos(t1)
      const s1 = Math.sin(t1)
      this.quad(
        vec(center.x + c0 * r0, center.y + s0 * r0),
        vec(center.x + c1 * r0, center.y + s1 * r0),
        vec(center.x + c1 * r1, center.y + s1 * r1),
        vec(center.x + c0 * r1, center.y + s0 * r1),
        c,
        c,
        outer,
        outer,
      )
    }
  }

  /** Anneau en pointillés : `dash` et `gap` en mètres le long du cercle */
  dashedRing(center: Vec, r0: number, r1: number, dash: number, gap: number, c: RGBA): void {
    const r = (r0 + r1) / 2
    const step = (dash + gap) / r
    for (let a = 0; a < Math.PI * 2; a += step) this.ring(center, r0, r1, c, a, Math.min(a + dash / r, Math.PI * 2))
  }

  /** Trait épais de a à b, en dégradé de ca à cb */
  segment(a: Vec, b: Vec, width: number, ca: RGBA, cb: RGBA = ca): void {
    const d = sub(b, a)
    const len = Math.hypot(d.x, d.y)
    if (len < 1e-6) return
    const n = scale(vec(-d.y / len, d.x / len), width / 2)
    this.quad(add(a, n), sub(a, n), sub(b, n), add(b, n), ca, ca, cb, cb)
  }

  dashed(a: Vec, b: Vec, width: number, dash: number, gap: number, c: RGBA): void {
    const d = sub(b, a)
    const len = Math.hypot(d.x, d.y)
    if (len < 1e-6) return
    const u = scale(d, 1 / len)
    for (let s = 0; s < len; s += dash + gap) {
      this.segment(add(a, scale(u, s)), add(a, scale(u, Math.min(len, s + dash))), width, c)
    }
  }
}

// ---------------------------------------------------------------- vagues

/**
 * Coupe d'une vague, de l'arrière (s = 0) au front (s = 1) : elle monte doucement jusqu'à la crête
 * puis retombe d'un coup à l'avant. La base, entre s = 0 et s = 1, est exactement la hitbox.
 */
const WAVE_PROFILE: readonly [number, number][] = [
  [0, 0],
  [0.2, 0.16],
  [0.45, 0.48],
  [0.7, 0.84],
  [0.86, 1],
  [0.95, 0.86],
  [1, 0.5],
  [1, 0],
]
const WAVE_CAP: [number, number, number][] = THREE.ShapeUtils.triangulateShape(
  WAVE_PROFILE.map(([s, h]) => new THREE.Vector2(s, h)),
  [],
).flatMap(([a, b, c]) => (a !== undefined && b !== undefined && c !== undefined ? [[a, b, c] as [number, number, number]] : []))

/** Croissants d'une vague, avec un petit jour visuel entre deux croissants (la hitbox, elle, reste continue). */
function visiblePieces(shape: WaveShape): { piece: WavePiece; u0: number; u1: number; mid: number; hl: number }[] {
  const inset = 0.25
  return wavePieces(shape).map((piece) => ({
    piece,
    u0: piece.cut0 ? piece.u0 + inset : piece.u0,
    u1: piece.cut1 ? piece.u1 - inset : piece.u1,
    mid: (piece.u0 + piece.u1) / 2,
    hl: (piece.u1 - piece.u0) / 2,
  }))
}

export function waveHeight(thickness: number): number {
  return clamp(thickness * 0.35, 0.6, 2)
}

/** Volume d'une vague autour de son centre (le centre lui-même est placé par la position du mesh). */
export function buildWaveGeometry(shape: WaveShape): THREE.BufferGeometry {
  const { dir, thickness } = shape
  const half = thickness / 2
  const bend = shape.bend ?? 0
  const t = perp(dir)
  const height = waveHeight(thickness)
  const positions: number[] = []
  const colors: number[] = []
  const indices: number[] = []
  const P = WAVE_PROFILE.length

  for (const { piece, u0, u1, mid, hl } of visiblePieces(shape)) {
    const steps = Math.max(10, Math.ceil((u1 - u0) / 1.2))
    const rows: number[][] = []
    const push = (u: number, s: number, h: number) => {
      const sN = hl > 0 ? (u - mid) / hl : 0
      // Les pointes des croissants s'abaissent un peu.
      const taper = bend > 0 ? 1 - 0.45 * sN ** 4 : 1
      const v = -half + pieceOffset(piece, u, bend) + s * thickness
      positions.push(t.x * u + dir.x * v, h * height * taper, t.y * u + dir.y * v)
      colors.push(...(h < 0.6 ? mix(C.venomDeep, C.venom, h / 0.6) : mix(C.venom, C.venomBright, (h - 0.6) / 0.4)))
      return positions.length / 3 - 1
    }
    for (let i = 0; i <= steps; i++) {
      const u = u0 + ((u1 - u0) * i) / steps
      rows.push(WAVE_PROFILE.map(([s, h]) => push(u, s, h)))
    }
    for (let i = 0; i < steps; i++) {
      const r0 = rows[i]
      const r1 = rows[i + 1]
      if (!r0 || !r1) continue
      for (let j = 0; j < P - 1; j++) {
        const a0 = r0[j]
        const a1 = r0[j + 1]
        const b0 = r1[j]
        const b1 = r1[j + 1]
        if (a0 === undefined || a1 === undefined || b0 === undefined || b1 === undefined) continue
        indices.push(a0, b0, a1, a1, b0, b1)
      }
    }
    // Bouts fermés, avec leurs propres sommets pour garder une arête nette.
    for (const u of [u0, u1]) {
      const cap = WAVE_PROFILE.map(([s, h]) => push(u, s, h))
      for (const [x, y, z] of WAVE_CAP) {
        const a = cap[x]
        const b = cap[y]
        const c = cap[z]
        if (a !== undefined && b !== undefined && c !== undefined) indices.push(a, b, c)
      }
    }
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
}

interface WaveMesh {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>
}

// ---------------------------------------------------------------- décor

/** Octogone du jeu en forme Three.js, prêt à être couché au sol par rotateX(-π/2). */
function octagonShape(apothem: number): THREE.Shape {
  return new THREE.Shape(octagonVertices(apothem).map((p) => new THREE.Vector2(p.x, -p.y)))
}

function octagonPath(apothem: number): THREE.Path {
  return new THREE.Path(octagonVertices(apothem).map((p) => new THREE.Vector2(p.x, -p.y)))
}

/** Dalles de la plateforme, peintes une fois dans une texture. */
function paintFloor(R: number, size = 2048): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) return canvas
  const k = size / (2 * R)
  ctx.setTransform(k, 0, 0, k, size / 2, size / 2)
  const poly = (points: Vec[]) => {
    ctx.beginPath()
    points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)))
    ctx.closePath()
  }

  const g = ctx.createRadialGradient(0, -R * 0.3, R * 0.1, 0, 0, R * 1.05)
  g.addColorStop(0, '#6d8183')
  g.addColorStop(0.7, '#4b5f61')
  g.addColorStop(1, '#2f3e40')
  ctx.fillStyle = g
  ctx.fillRect(-R, -R, 2 * R, 2 * R)

  const rings = [0.2, 0.42, 0.64, 0.84, 1]
  ctx.strokeStyle = 'rgba(8, 18, 20, 0.5)'
  ctx.lineWidth = 0.22
  for (const f of rings.slice(0, -1)) {
    poly(octagonVertices(R * f))
    ctx.stroke()
  }
  for (let r = 0; r < rings.length - 1; r++) {
    const inner = octagonVertices(R * (rings[r] ?? 0))
    const outer = octagonVertices(R * (rings[r + 1] ?? 1))
    const divisions = r + 1
    for (let j = 0; j < 8; j++) {
      const i0 = inner[j]
      const i1 = inner[(j + 1) % 8]
      const o0 = outer[j]
      const o1 = outer[(j + 1) % 8]
      if (!i0 || !i1 || !o0 || !o1) continue
      for (let m = 0; m < divisions; m++) {
        const t = (m + (r % 2 ? 0.5 : 0)) / divisions
        ctx.beginPath()
        ctx.moveTo(i0.x + (i1.x - i0.x) * t, i0.y + (i1.y - i0.y) * t)
        ctx.lineTo(o0.x + (o1.x - o0.x) * t, o0.y + (o1.y - o0.y) * t)
        ctx.stroke()
      }
    }
  }
  for (const [f, w] of [
    [0.74, 0.9],
    [0.32, 0.6],
  ] as const) {
    poly(octagonVertices(R * f))
    ctx.lineWidth = w
    ctx.strokeStyle = 'rgba(8, 18, 20, 0.5)'
    ctx.stroke()
    ctx.lineWidth = w * 0.3
    ctx.strokeStyle = 'rgba(150, 190, 180, 0.14)'
    ctx.stroke()
  }

  ctx.setLineDash([2, 1.4])
  ctx.lineWidth = 0.4
  ctx.strokeStyle = 'rgba(140, 240, 80, 0.14)'
  ctx.beginPath()
  ctx.arc(0, 0, R * 0.53, 0, Math.PI * 2)
  ctx.stroke()
  ctx.setLineDash([])
  ctx.beginPath()
  for (let i = 0; i <= 120; i++) {
    const t = i / 120
    const a = t * Math.PI * 5
    const r = R * 0.16 * (1 - t * 0.85)
    if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r)
    else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r)
  }
  ctx.lineWidth = 0.7
  ctx.strokeStyle = 'rgba(140, 240, 80, 0.2)'
  ctx.stroke()

  const stains: [number, number, number][] = [
    [0.4, 0.86, 2.4],
    [1.9, 0.84, 1.8],
    [2.8, 0.88, 2.8],
    [4.1, 0.85, 2],
    [5.3, 0.87, 2.5],
  ]
  for (const [a, f, r] of stains) {
    ctx.fillStyle = 'rgba(70, 120, 50, 0.25)'
    ctx.beginPath()
    ctx.ellipse(Math.cos(a) * R * f, Math.sin(a) * R * f, r, r * 0.65, a, 0, Math.PI * 2)
    ctx.fill()
  }

  poly(octagonVertices(R - 0.5))
  ctx.lineWidth = 1
  ctx.strokeStyle = '#1b2729'
  ctx.stroke()
  poly(octagonVertices(R - 1.2))
  ctx.lineWidth = 0.3
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)'
  ctx.stroke()
  return canvas
}

/** Cylindre tendu entre deux points */
function rod(a: THREE.Vector3, b: THREE.Vector3, radius: number, material: THREE.Material): THREE.Mesh {
  const d = new THREE.Vector3().subVectors(b, a)
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius * 0.6, d.length(), 8), material)
  mesh.position.copy(a).addScaledVector(d, 0.5)
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())
  return mesh
}

function disposeTree(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose()
      const mats: THREE.Material[] = Array.isArray(obj.material) ? obj.material : [obj.material]
      for (const m of mats) {
        if (m instanceof THREE.MeshStandardMaterial) m.map?.dispose()
        m.dispose()
      }
    }
  })
}

// ---------------------------------------------------------------- Ula'tek

interface Wing {
  pivot: THREE.Group
  membrane: THREE.MeshStandardMaterial
}

class Boss {
  readonly group = new THREE.Group()
  private readonly skin = new THREE.MeshStandardMaterial({
    color: 0x2f4a3d,
    roughness: 0.55,
    emissive: 0x8cf050,
    emissiveIntensity: 0,
  })
  private readonly spots = new THREE.MeshStandardMaterial({ color: 0x5c9a3c, emissive: 0x8cf050, emissiveIntensity: 0.4 })
  private readonly wings: Record<'left' | 'right', Wing>

  constructor() {
    const dark = new THREE.MeshStandardMaterial({ color: 0x17241e, roughness: 0.7 })
    const bone = new THREE.MeshStandardMaterial({ color: 0x132019, roughness: 0.8 })

    // Cou qui sort du venin
    const neck = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, -3, -8),
      new THREE.Vector3(0, 2, -5.5),
      new THREE.Vector3(0, 6, -2.5),
      new THREE.Vector3(0, 9, 1),
    ])
    this.add(new THREE.Mesh(new THREE.TubeGeometry(neck, 24, 2.4, 16), this.skin))

    // Capuchon, légèrement penché en arrière, avec ses ocelles et sa crête
    const hood = new THREE.Group()
    hood.position.set(0, 8, -2.4)
    hood.rotation.x = -0.3
    const hoodShell = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 24), this.skin)
    hoodShell.scale.set(5.6, 6.4, 1.3)
    hood.add(hoodShell)
    for (const side of [-1, 1]) {
      const spot = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), this.spots)
      spot.scale.set(0.9, 1.3, 0.25)
      spot.position.set(side * 2.6, 1.2, 1.05)
      hood.add(spot)
    }
    for (let i = -2; i <= 2; i++) {
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.55, 2.6 - Math.abs(i) * 0.4, 8), dark)
      spike.position.set(i * 1.6, 6.3 - Math.abs(i) * 0.7, -0.3)
      spike.rotation.z = -i * 0.18
      hood.add(spike)
    }
    this.add(hood)

    // Tête tournée vers la plateforme
    const head = new THREE.Group()
    head.position.set(0, 9.6, 2)
    head.rotation.x = 0.35
    const skull = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 18), this.skin)
    skull.scale.set(2.5, 1.8, 3.3)
    head.add(skull)
    const eyeMat = new THREE.MeshStandardMaterial({ color: 0xd4ff5a, emissive: 0xd4ff5a, emissiveIntensity: 1.2 })
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.42, 12, 8), eyeMat)
      eye.scale.set(1, 0.65, 1)
      eye.position.set(side * 1.25, 0.75, 2.2)
      head.add(eye)
      const fang = new THREE.Mesh(new THREE.ConeGeometry(0.22, 1.3, 8), new THREE.MeshStandardMaterial({ color: 0xe9f0d8 }))
      fang.position.set(side * 0.6, -1.4, 2.6)
      fang.rotation.x = Math.PI
      head.add(fang)
    }
    this.add(head)

    // Ailes : la membrane dessinée à plat, puis levée autour de l'axe du corps
    const outline: Vec[] = [
      vec(0, 0),
      vec(6, -1.6),
      vec(13, -3.2),
      vec(11, -0.4),
      vec(14.2, 1.4),
      vec(10.4, 2.5),
      vec(11.2, 5),
      vec(6.4, 4.1),
      vec(3, 3.6),
      vec(0, 2.2),
    ]
    const wingShape = new THREE.Shape(outline.map((p) => new THREE.Vector2(p.x, p.y)))
    const makeWing = (side: Side): Wing => {
      const pivot = new THREE.Group()
      pivot.position.set(side * 4.2, 7, -2.2)
      pivot.scale.x = side
      const membrane = new THREE.MeshStandardMaterial({
        color: 0x264238,
        roughness: 0.7,
        transparent: true,
        opacity: 0.93,
        side: THREE.DoubleSide,
        emissive: 0x8cf050,
        emissiveIntensity: 0,
      })
      const geo = new THREE.ShapeGeometry(wingShape)
      geo.rotateX(Math.PI / 2)
      const sheet = new THREE.Mesh(geo, membrane)
      sheet.castShadow = true
      pivot.add(sheet)
      const wrist = new THREE.Vector3(6, 0, -1.6)
      pivot.add(rod(new THREE.Vector3(0, 0, 0), wrist, 0.35, bone))
      for (const tip of [vec(13, -3.2), vec(14.2, 1.4), vec(11.2, 5)]) {
        pivot.add(rod(wrist, new THREE.Vector3(tip.x, 0, tip.y), 0.22, bone))
      }
      this.group.add(pivot)
      return { pivot, membrane }
    }
    this.wings = { left: makeWing(-1), right: makeWing(1) }
  }

  private add(obj: THREE.Object3D): void {
    obj.traverse((o) => {
      if (o instanceof THREE.Mesh) o.castShadow = true
    })
    this.group.add(obj)
  }

  update(arenaRadius: number, wings: { left: number; right: number }, now: number): void {
    this.group.position.set(0, WATER_Y + Math.sin(now * 0.8) * 0.25, -(arenaRadius + BOSS_OFFSET))
    const glow = Math.max(wings.left, wings.right)
    this.skin.emissiveIntensity = glow * 0.18
    this.spots.emissiveIntensity = 0.4 + glow * 0.8
    for (const [key, side] of [
      ['left', -1],
      ['right', 1],
    ] as const) {
      const raise = wings[key]
      const k = raise * raise * (3 - 2 * raise)
      const wing = this.wings[key]
      // Au repos, l'aile pend un peu ; levée, elle monte presque à la verticale.
      wing.pivot.rotation.z = side * (-0.12 + k * 1.15 + Math.sin(now * 1.1 + side) * 0.03)
      wing.membrane.emissiveIntensity = raise * 0.7
    }
  }
}

// ---------------------------------------------------------------- queue

const TAIL_SEGMENTS = 30
const TAIL_RADIAL = 14

class Tail {
  readonly group = new THREE.Group()
  private readonly geometry = new THREE.BufferGeometry()
  private readonly positions = new Float32Array((TAIL_SEGMENTS + 1) * (TAIL_RADIAL + 1) * 3)
  private readonly material = new THREE.MeshStandardMaterial({
    color: 0x1a3222,
    roughness: 0.55,
    emissive: 0x8cf050,
    emissiveIntensity: 0.04,
  })
  private readonly rattle: THREE.Mesh[] = []
  private readonly eggs: THREE.Mesh[] = []

  constructor() {
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3))
    const index: number[] = []
    const W = TAIL_RADIAL + 1
    for (let i = 0; i < TAIL_SEGMENTS; i++) {
      for (let j = 0; j < TAIL_RADIAL; j++) {
        const a = i * W + j
        index.push(a, a + W, a + 1, a + 1, a + W, a + W + 1)
      }
    }
    this.geometry.setIndex(index)
    const body = new THREE.Mesh(this.geometry, this.material)
    body.castShadow = true
    body.frustumCulled = false
    this.group.add(body)

    const rattleMat = new THREE.MeshStandardMaterial({ color: 0xc9b98a, roughness: 0.5 })
    for (let i = 0; i < 3; i++) {
      const seg = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 10), rattleMat)
      seg.scale.set(0.75 - i * 0.12, 0.75 - i * 0.12, 0.55)
      seg.castShadow = true
      this.rattle.push(seg)
      this.group.add(seg)
    }
    const eggMat = new THREE.MeshStandardMaterial({ color: 0x8fdc3c, emissive: 0x8fdc3c, emissiveIntensity: 0.35, roughness: 0.3 })
    for (const r of [1.2, 1, 1.1, 0.9]) {
      const egg = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 12), eggMat)
      this.eggs.push(egg)
      this.group.add(egg)
    }
  }

  update(T: Side, R: number, now: number, charging: boolean): void {
    const tipY = R * TAIL_TIP_Y_RATIO
    // Tracé en arche : la queue sort du venin, passe au-dessus et retombe au bord.
    const p0 = new THREE.Vector3(T * (R * 0.95 + 3), WATER_Y - 1.5, -R * 0.6)
    const p1 = new THREE.Vector3(T * (R + 10), 8, (-R * 0.6 + tipY) / 2)
    const p2 = new THREE.Vector3(T * (R + 2.4), 1.4, tipY)
    const spine: THREE.Vector3[] = []
    for (let i = 0; i <= TAIL_SEGMENTS; i++) {
      const t = i / TAIL_SEGMENTS
      const u = 1 - t
      const p = new THREE.Vector3()
        .addScaledVector(p0, u * u)
        .addScaledVector(p1, 2 * u * t)
        .addScaledVector(p2, t * t)
      p.x += Math.sin(now * 1.6 + t * 5) * 0.5 * t
      spine.push(p)
    }
    const up = new THREE.Vector3(0, 1, 0)
    const tangent = new THREE.Vector3()
    const n1 = new THREE.Vector3()
    const n2 = new THREE.Vector3()
    let k = 0
    for (let i = 0; i <= TAIL_SEGMENTS; i++) {
      const prev = spine[Math.max(0, i - 1)]
      const next = spine[Math.min(TAIL_SEGMENTS, i + 1)]
      const c = spine[i]
      if (!prev || !next || !c) continue
      tangent.subVectors(next, prev).normalize()
      n1.crossVectors(tangent, up).normalize()
      n2.crossVectors(n1, tangent).normalize()
      const r = (3.3 - (i / TAIL_SEGMENTS) * 2.3) * 0.8
      for (let j = 0; j <= TAIL_RADIAL; j++) {
        const a = (j / TAIL_RADIAL) * Math.PI * 2
        const ca = Math.cos(a) * r
        const sa = Math.sin(a) * r
        this.positions[k++] = c.x + n1.x * ca + n2.x * sa
        this.positions[k++] = c.y + n1.y * ca + n2.y * sa
        this.positions[k++] = c.z + n1.z * ca + n2.z * sa
      }
    }
    ;(this.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true
    this.geometry.computeVertexNormals()
    this.material.emissiveIntensity = charging ? 0.35 + Math.sin(now * 20) * 0.1 : 0.04

    // Sonnette au bout, qui vibre quand la queue va frapper
    const tip = spine[TAIL_SEGMENTS] ?? p2
    const before = spine[TAIL_SEGMENTS - 2] ?? p1
    const dir = new THREE.Vector3().subVectors(tip, before).normalize()
    const shake = charging ? Math.sin(now * 40) * 0.15 : 0
    this.rattle.forEach((seg, i) => {
      seg.position.copy(tip).addScaledVector(dir, 0.6 + i * 0.85)
      seg.position.y += shake * (i + 1)
      seg.lookAt(seg.position.clone().add(dir))
    })

    const eggs: [number, number][] = [
      [3.5, 4],
      [-1.5, 8],
      [6, -3],
      [2, 13],
    ]
    this.eggs.forEach((egg, i) => {
      const [dx, dy] = eggs[i] ?? [0, 0]
      egg.position.set(p0.x + T * dx, WATER_Y + 0.2 + Math.sin(now * 1.4 + i * 1.9) * 0.3, p0.z + dy)
    })
  }

  /** Point le plus haut de l'arche, pour l'étiquette « Queue » */
  labelPoint(T: Side, R: number): THREE.Vector3 {
    return new THREE.Vector3(T * (R + 7), 9, -R * 0.45)
  }
}

// ---------------------------------------------------------------- personnage

class CharacterMesh {
  readonly group = new THREE.Group()
  private readonly material = new THREE.MeshStandardMaterial({ roughness: 0.45, emissiveIntensity: 0.35 })

  constructor() {
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.42, PLAYER_HEIGHT - 0.84, 6, 16), this.material)
    body.position.y = PLAYER_HEIGHT / 2
    body.castShadow = true
    this.group.add(body)
    // Repère d'orientation au niveau du torse
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.55, 10), new THREE.MeshStandardMaterial({ color: 0xffffff }))
    nose.rotation.x = Math.PI / 2
    nose.position.set(0, PLAYER_HEIGHT * 0.62, 0.62)
    this.group.add(nose)
  }

  update(pos: Vec, facing: Vec, z: number, color: number): void {
    this.group.position.set(pos.x, z, pos.y)
    this.group.rotation.y = Math.atan2(facing.x, facing.y)
    this.material.color.setHex(color)
    this.material.emissive.setHex(color)
  }
}

/**
 * Couleurs de classe des autres joueurs. Sans le mage (bleu clair, réservé au joueur)
 * ni le chevalier de la mort (rouge, comme le flash d'un PNJ touché).
 */
const NPC_COLORS = [0xf48cba, 0x0070dd, 0xff7c0a, 0xffffff, 0x8788ee, 0xa330c9, 0x00ff98, 0xc69b6d, 0x33937f, 0xfff468, 0xaad372]
/** Durée du flash rouge d'un PNJ touché (s) */
const NPC_HIT_FLASH = 0.6
const HIT_COLOR = 0xff2020

function npcColor(npc: Npc, time: number): number {
  return time - npc.lastHitAt < NPC_HIT_FLASH ? HIT_COLOR : NPC_COLORS[npc.id % NPC_COLORS.length]!
}

// ---------------------------------------------------------------- rendu

export interface PlayerAnchor {
  x: number
  /** Juste sous le cercle au sol du personnage */
  below: number
  /** Juste au-dessus de sa tête */
  above: number
}

export class Renderer3D {
  readonly rig = new CameraRig()
  private readonly renderer: THREE.WebGLRenderer
  private readonly scene = new THREE.Scene()
  private readonly sun = new THREE.DirectionalLight(0xfff2dc, 2.4)
  /** Les vagues et les repères au sol s'arrêtent au bord de la plateforme. */
  private readonly clip = Array.from({ length: 8 }, () => new THREE.Plane())
  private arena = new THREE.Group()
  private arenaKey = ''
  private readonly boss = new Boss()
  private readonly tail = new Tail()
  private readonly player = new CharacterMesh()
  private readonly npcs: CharacterMesh[] = []
  private readonly waves = new Map<number, WaveMesh>()
  private readonly columns = new Map<number, THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>>()
  private readonly floor: FlatBatch
  private readonly free: FlatBatch

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true })
    this.renderer.localClippingEnabled = true
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFShadowMap

    const scene = this.scene
    scene.background = new THREE.Color(0x0e2208)
    scene.fog = new THREE.Fog(0x13300b, 160, 460)
    scene.add(new THREE.HemisphereLight(0xd8f0e0, 0x2d5a1a, 1.5))
    this.sun.position.set(35, 90, 45)
    this.sun.castShadow = true
    this.sun.shadow.mapSize.set(2048, 2048)
    this.sun.shadow.bias = -0.0004
    this.sun.shadow.normalBias = 0.04
    scene.add(this.sun, this.sun.target)

    const water = new THREE.Mesh(
      new THREE.PlaneGeometry(1400, 1400),
      new THREE.MeshStandardMaterial({ color: 0x3f7d1d, emissive: 0x24520f, emissiveIntensity: 0.7, roughness: 0.3 }),
    )
    water.rotation.x = -Math.PI / 2
    water.position.y = WATER_Y
    water.receiveShadow = true
    scene.add(water)

    const decal = (clipped: boolean) =>
      new THREE.MeshBasicMaterial({
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        toneMapped: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
        clippingPlanes: clipped ? this.clip : null,
      })
    this.floor = new FlatBatch(decal(true))
    this.floor.mesh.renderOrder = 1
    this.free = new FlatBatch(decal(false))
    this.free.mesh.renderOrder = 1
    scene.add(this.arena, this.boss.group, this.tail.group, this.player.group, this.floor.mesh, this.free.mesh)
  }

  setSize(width: number, height: number, dpr: number): void {
    this.renderer.setPixelRatio(dpr)
    this.renderer.setSize(width, height)
    this.rig.setSize(width, height)
  }

  toGround(sx: number, sy: number): Vec {
    return this.rig.toGround(sx, sy)
  }

  playerAnchor(game: Game): PlayerAnchor {
    const p = game.player.pos
    const feet = this.rig.toScreen(p)
    const ring = [vec(p.x, p.y + 1), vec(p.x + 1, p.y), vec(p.x - 1, p.y), vec(p.x, p.y - 1)].map((q) => this.rig.toScreen(q).y)
    return {
      x: feet.x,
      below: Math.max(...ring) + 8,
      above: this.rig.toScreen(p, game.player.z + PLAYER_HEIGHT + 0.3).y - 8,
    }
  }

  draw(game: Game, now: number, overlay: CanvasRenderingContext2D | null, camera: CameraOptions): void {
    const s = game.settings
    this.syncArena(game.arenaRadius)
    this.rig.update(camera, game.player.pos, game.player.z)

    this.boss.update(game.arenaRadius, game.wingRaise(), now)
    this.tail.group.visible = s.tailEnabled
    if (s.tailEnabled) {
      const charging = game.time < game.tailChargeUntil && game.status === 'running'
      this.tail.update(game.tailSide, game.arenaRadius, now, charging)
    }
    this.syncCharacters(game)
    this.syncWaves(game)
    this.syncColumns(game, now)

    this.floor.begin()
    this.free.begin()
    this.paintWater(game, now)
    if (s.showPaths) this.paintPaths(game)
    this.paintWakes(game)
    this.paintTelegraphs(game, now)
    this.paintSoaks(game, now)
    this.paintSplashes(game)
    if (s.pattern === 'p1' && s.tailEnabled && s.showSpawnMarkers) this.paintSpawnMarkers(game, now)
    if (s.mage.enabled && s.showBlinkTarget && game.status !== 'dead') this.paintBlinkTarget(game)
    this.paintTrails(game)
    this.paintNpcs(game)
    this.paintPlayer(game)
    this.floor.end()
    this.free.end()

    this.renderer.render(this.scene, this.rig.camera)
    if (overlay) this.drawOverlay(overlay, game, now)
  }

  dispose(): void {
    for (const w of this.waves.values()) {
      w.mesh.geometry.dispose()
      w.mesh.material.dispose()
    }
    this.waves.clear()
    disposeTree(this.scene)
    this.renderer.dispose()
    this.renderer.forceContextLoss()
  }

  // ---------------------------------------------------------------- personnages

  private syncCharacters(game: Game): void {
    const { pos, facing, z } = game.player
    this.player.update(pos, facing, z, game.settings.mage.enabled ? 0x3fc7eb : 0xf2d184)
    this.player.group.visible = game.status !== 'dead' || Math.floor(game.time * 6) % 2 === 0

    while (this.npcs.length < game.npcs.length) {
      const mesh = new CharacterMesh()
      this.npcs.push(mesh)
      this.scene.add(mesh.group)
    }
    this.npcs.forEach((mesh, i) => {
      const npc = game.npcs[i]
      mesh.group.visible = npc !== undefined
      if (npc) mesh.update(npc.pos, npc.facing, 0, npcColor(npc, game.time))
    })
  }

  // ---------------------------------------------------------------- salle

  /** Plateforme, mur, piliers et passerelle : reconstruits seulement quand la taille change. */
  private syncArena(R: number): void {
    const key = String(R)
    if (key === this.arenaKey) return
    this.arenaKey = key
    this.scene.remove(this.arena)
    disposeTree(this.arena)
    this.arena = new THREE.Group()
    this.scene.add(this.arena)

    // Plans de découpe : on garde ce qui est à l'intérieur de l'octogone (avec une petite marge).
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4
      this.clip[k]?.set(new THREE.Vector3(-Math.cos(a), 0, -Math.sin(a)), R + 0.6)
    }

    const stone = new THREE.MeshStandardMaterial({ color: 0x263335, roughness: 0.9 })
    const texture = new THREE.CanvasTexture(paintFloor(R))
    texture.colorSpace = THREE.SRGBColorSpace
    texture.anisotropy = this.renderer.capabilities.getMaxAnisotropy()
    // Les UV des faces d'une extrusion sont les coordonnées de la forme : on les ramène à [0, 1].
    texture.repeat.set(1 / (2 * R), 1 / (2 * R))
    texture.offset.set(0.5, 0.5)
    const top = new THREE.MeshStandardMaterial({ map: texture, roughness: 0.85 })
    const slabGeo = new THREE.ExtrudeGeometry(octagonShape(R), { depth: 4, bevelEnabled: false })
    slabGeo.rotateX(-Math.PI / 2)
    const slab = new THREE.Mesh(slabGeo, [top, stone])
    slab.position.y = -4
    slab.receiveShadow = true
    this.arena.add(slab)

    // Pointes de pierre aux angles
    const spikeMat = new THREE.MeshStandardMaterial({ color: 0x1d2a2c, roughness: 0.8 })
    for (const v of octagonVertices(R)) {
      const len = Math.hypot(v.x, v.y)
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.9, 2.8, 6), spikeMat)
      spike.position.set(v.x + (v.x / len) * 1.2, 1.4, v.y + (v.y / len) * 1.2)
      spike.castShadow = true
      this.arena.add(spike)
    }

    // Mur octogonal de la salle et piliers aux angles
    const wall = R + 15
    const ringShape = octagonShape(wall + 1.75)
    ringShape.holes.push(octagonPath(wall - 1.75))
    const ringGeo = new THREE.ExtrudeGeometry(ringShape, { depth: 3.5, bevelEnabled: false })
    ringGeo.rotateX(-Math.PI / 2)
    const ring = new THREE.Mesh(ringGeo, new THREE.MeshStandardMaterial({ color: 0x1b2a22, roughness: 0.9 }))
    ring.position.y = WATER_Y - 1
    ring.receiveShadow = true
    this.arena.add(ring)
    const pillarMat = new THREE.MeshStandardMaterial({ color: 0x2a3d31, roughness: 0.8 })
    for (const v of octagonVertices(wall)) {
      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 3.1, 12, 20), pillarMat)
      pillar.position.set(v.x, WATER_Y + 5, v.y)
      pillar.castShadow = true
      this.arena.add(pillar)
    }

    // Passerelle d'entrée au sud
    const bridgeLen = wall - (R - 1)
    const bridge = new THREE.Mesh(
      new THREE.BoxGeometry(12, 1.6, bridgeLen),
      new THREE.MeshStandardMaterial({ color: 0x34474a, roughness: 0.85 }),
    )
    bridge.position.set(0, -0.82, R - 1 + bridgeLen / 2)
    bridge.receiveShadow = true
    this.arena.add(bridge)

    const cam = this.sun.shadow.camera
    const extent = R + 25
    cam.left = -extent
    cam.right = extent
    cam.top = extent
    cam.bottom = -extent
    cam.near = 1
    cam.far = 300
    cam.updateProjectionMatrix()
  }

  // ---------------------------------------------------------------- vagues

  private syncWaves(game: Game): void {
    const alive = new Set<number>()
    for (const w of game.waves) {
      alive.add(w.id)
      let entry = this.waves.get(w.id)
      if (!entry) {
        const shape = { ...Game.waveShape(w), center: vec(0, 0) }
        const material = new THREE.MeshStandardMaterial({
          vertexColors: true,
          emissive: 0x4caf2a,
          emissiveIntensity: 0.45,
          roughness: 0.3,
          transparent: true,
          opacity: 0.92,
          side: THREE.DoubleSide,
          clippingPlanes: this.clip,
          // Sans ça, la partie encore hors de la plateforme projette son ombre sur le venin.
          clipShadows: true,
        })
        const mesh = new THREE.Mesh(buildWaveGeometry(shape), material)
        mesh.castShadow = true
        mesh.renderOrder = 2
        entry = { mesh }
        this.waves.set(w.id, entry)
        this.scene.add(mesh)
      }
      const center = Game.waveShape(w).center
      entry.mesh.position.set(center.x, 0, center.y)
      // Apparition rapide, puis fondu en fin de course : la vague s'enfonce dans le sol.
      const alpha = w.finished ? Math.max(0, w.fade / FADE_TIME) : Math.min(1, w.age / 0.12)
      entry.mesh.material.opacity = 0.92 * alpha
      entry.mesh.scale.y = w.finished ? Math.max(0.05, alpha) : Math.min(1, 0.2 + w.age / 0.15)
    }
    for (const [id, entry] of this.waves) {
      if (alive.has(id)) continue
      this.scene.remove(entry.mesh)
      entry.mesh.geometry.dispose()
      entry.mesh.material.dispose()
      this.waves.delete(id)
    }
  }

  /** Traînée de venin au sol derrière chaque vague */
  private paintWakes(game: Game): void {
    const f = this.floor.at(DECAL_Y)
    for (const w of game.waves) {
      const alpha = w.finished ? Math.max(0, w.fade / FADE_TIME) : Math.min(1, w.age / 0.12)
      const shape = Game.waveShape(w)
      const { center, dir, thickness } = shape
      const half = thickness / 2
      const bend = shape.bend ?? 0
      const t = perp(dir)
      const wake = Math.min(3, thickness)
      const at = (u: number, v: number): Vec => add(center, add(scale(t, u), scale(dir, v)))
      for (const { piece, u0, u1 } of visiblePieces(shape)) {
        const steps = Math.max(6, Math.ceil((u1 - u0) / 2))
        for (let i = 0; i < steps; i++) {
          const ua = u0 + ((u1 - u0) * i) / steps
          const ub = u0 + ((u1 - u0) * (i + 1)) / steps
          const offA = pieceOffset(piece, ua, bend)
          const offB = pieceOffset(piece, ub, bend)
          f.quad(
            at(ua, -half + offA),
            at(ub, -half + offB),
            at(ub, -half + offB - wake),
            at(ua, -half + offA - wake),
            rgba(C.venom, 0.3 * alpha),
            rgba(C.venom, 0.3 * alpha),
            rgba(C.venom, 0),
            rgba(C.venom, 0),
          )
        }
      }
    }
  }

  private paintPaths(game: Game): void {
    const f = this.floor.at(DECAL_Y)
    const sweep = (spec: WaveSpec, from: number) => {
      const t = perp(spec.dir)
      for (const { u0, u1, shift } of waveSteps(spec)) {
        const c0 = add(spec.origin, scale(spec.dir, from + shift))
        const c1 = add(spec.origin, scale(spec.dir, spec.maxTravel + shift))
        f.quad(add(c0, scale(t, u0)), add(c0, scale(t, u1)), add(c1, scale(t, u1)), add(c1, scale(t, u0)), rgba(C.venom, 0.08))
      }
    }
    for (const spec of game.pendingWaves()) sweep(spec, 0)
    for (const w of game.waves) if (!w.finished) sweep(w, w.traveled)
  }

  // ---------------------------------------------------------------- repères au sol

  private paintWater(game: Game, now: number): void {
    const f = this.free.at(WATER_Y + 0.02)
    const R = game.arenaRadius
    for (let i = 0; i < 7; i++) {
      const radius = R + 3 + i * 3.2
      const start = now * 0.06 * (i % 2 ? 1 : -1) + i * 1.7
      f.ring(vec(0, 0), radius - 0.2, radius + 0.2, rgba(C.venomBright, 0.14 + (i % 3) * 0.05), start, start + Math.PI * (0.35 + (i % 3) * 0.15))
    }
    // Remous autour d'Ula'tek
    const boss = vec(0, -(R + BOSS_OFFSET) + 1)
    for (let i = 0; i < 3; i++) {
      const phase = (now * 0.4 + i / 3) % 1
      const r = 7 + phase * 8
      f.ring(boss, r - 0.2, r + 0.2, rgba(C.venom, (1 - phase) * 0.35))
    }
  }

  private paintTelegraphs(game: Game, now: number): void {
    const f = this.floor.at(DECAL_Y)
    for (const tg of game.telegraphs) {
      const progress = clamp((game.time - tg.born) / tg.duration, 0, 1)
      const pulse = 0.55 + Math.sin(now * 10) * 0.2
      const tan = perp(tg.dir)
      const a = add(tg.origin, scale(tan, tg.length / 2))
      const b = sub(tg.origin, scale(tan, tg.length / 2))
      f.dashed(a, b, game.settings.waveThickness * 0.45, 1.6, 1.1, rgba(C.arrow, pulse * 0.6))
      const tip = add(tg.origin, scale(tg.dir, 9))
      f.segment(tg.origin, add(tg.origin, scale(tg.dir, 7)), 0.9, rgba(C.arrow, Math.min(1, pulse + 0.2)))
      f.tri(
        tip,
        add(tip, add(scale(tg.dir, -2.6), scale(tan, 1.8))),
        add(tip, add(scale(tg.dir, -2.6), scale(tan, -1.8))),
        rgba(C.arrow, Math.min(1, pulse + 0.25)),
      )
      f.ring(tg.origin, 1.75, 2.25, rgba(C.arrow, 0.9), -Math.PI / 2, -Math.PI / 2 + progress * Math.PI * 2)
    }
  }

  private paintSoaks(game: Game, now: number): void {
    const f = this.floor.at(DECAL_Y)
    const pickOne = game.settings.soakTarget !== 'any'
    for (const sk of game.soaks) {
      const age = game.time - sk.born
      const left = Math.max(0, 1 - age / sk.duration)
      const r = sk.radius
      const inside = Math.hypot(game.player.pos.x - sk.pos.x, game.player.pos.y - sk.pos.y) <= r
      const dim = (pickOne && !sk.assigned ? 0.45 : 1) * Math.min(1, age / 0.4)
      const pulse = 0.5 + Math.sin(now * 4 + sk.id) * 0.5
      f.disc(sk.pos, r, rgba(C.spectral, (0.4 + pulse * 0.15) * dim), rgba(C.spectral, (inside && sk.assigned ? 0.3 : 0.12) * dim))
      f.ring(sk.pos, r - 0.12, r + 0.12, rgba(C.spectral, 0.6 * dim))
      f.ring(sk.pos, r - 0.65, r - 0.05, rgba(C.spectral, 0.95 * dim), -Math.PI / 2, -Math.PI / 2 + left * Math.PI * 2)
      if (pickOne && sk.assigned) f.dashedRing(sk.pos, r + 0.55, r + 0.85, 1, 0.7, rgba(C.gold, 0.95))
    }
  }

  /** Colonnes spectrales au-dessus des soaks */
  private syncColumns(game: Game, now: number): void {
    const pickOne = game.settings.soakTarget !== 'any'
    const alive = new Set<number>()
    for (const sk of game.soaks) {
      alive.add(sk.id)
      let col = this.columns.get(sk.id)
      if (!col) {
        const geo = new THREE.CylinderGeometry(sk.radius, sk.radius, 9, 48, 1, true)
        const pos = geo.getAttribute('position')
        const colors: number[] = []
        for (let i = 0; i < pos.count; i++) {
          const y = pos.getY(i)
          colors.push(...C.spectral, y < 0 ? 0.4 : 0)
        }
        geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4))
        col = new THREE.Mesh(
          geo,
          new THREE.MeshBasicMaterial({
            vertexColors: true,
            transparent: true,
            depthWrite: false,
            side: THREE.DoubleSide,
            blending: THREE.AdditiveBlending,
            toneMapped: false,
          }),
        )
        col.renderOrder = 3
        this.columns.set(sk.id, col)
        this.scene.add(col)
      }
      col.position.set(sk.pos.x, 4.5, sk.pos.y)
      const age = game.time - sk.born
      col.material.opacity = (pickOne && !sk.assigned ? 0.4 : 1) * Math.min(1, age / 0.4) * (0.8 + Math.sin(now * 4 + sk.id) * 0.2)
    }
    for (const [id, col] of this.columns) {
      if (alive.has(id)) continue
      this.scene.remove(col)
      col.geometry.dispose()
      col.material.dispose()
      this.columns.delete(id)
    }
  }

  private paintSplashes(game: Game): void {
    const f = this.floor.at(DECAL_Y)
    for (const sp of game.splashes) {
      const age = (game.time - sp.born) / 0.9
      const r = 1 + age * 5
      f.ring(sp.pos, r - 0.2, r + 0.2, rgba(C.venomBright, (1 - age) * 0.7))
    }
  }

  /** Pastilles des spawns sur le venin, et l'anneau qui se resserre juste avant le départ. */
  private paintSpawnMarkers(game: Game, now: number): void {
    const f = this.free.at(WATER_Y + 0.05)
    for (const m of this.spawnMarkers(game)) {
      const warning = m.eta <= 1.5 && m.eta > 0
      f.disc(m.pos, 2.2, rgba(C.venom, warning ? 0.75 : 0.35), rgba(C.venom, 0))
      if (warning) {
        const r = 2.5 + m.eta * 3
        f.ring(m.pos, r - 0.25, r + 0.25, rgba(C.venomBright, 0.9 - m.eta * 0.4 + Math.sin(now * 14) * 0.05))
      }
    }
  }

  private spawnMarkers(game: Game): { pos: Vec; label: string; eta: number }[] {
    const cast = game.cast
    const groups = cast?.plan.spawnGroups ?? []
    const elapsed = cast ? game.time - cast.start : 0
    const etaOf = (times: number[]) => {
      const next = times.find((at) => at - elapsed > -2.5) ?? times[times.length - 1]
      return next === undefined ? Infinity : next - elapsed
    }
    const markers = tailSpawnPoints(game.tailSide, game.arenaRadius).map((spawn) => ({
      pos: spawn.pos,
      label: String(spawn.group),
      eta: etaOf(groups.filter((g) => g.group === spawn.group).map((g) => g.at)),
    }))
    const slams = cast?.plan.tailSlams ?? []
    if (cast ? slams.length > 0 : game.settings.tailSlamCount > 0) {
      markers.push({ pos: tailTipPoint(game.tailSide, game.arenaRadius).pos, label: 'Q', eta: etaOf(slams) })
    }
    return markers
  }

  private paintBlinkTarget(game: Game): void {
    const f = this.free.at(DECAL_Y)
    const c = rgba(game.blink.charges > 0 ? C.blink : C.grey, game.blink.charges > 0 ? 0.6 : 0.35)
    const to = game.blinkTarget()
    f.dashed(game.player.pos, to, 0.18, 0.8, 0.6, c)
    f.dashedRing(to, 0.9, 1.08, 0.5, 0.4, c)
  }

  private paintTrails(game: Game): void {
    const f = this.free.at(DECAL_Y + 0.01)
    for (const trail of game.trails) {
      const age = (game.time - trail.born) / 0.45
      f.segment(trail.from, trail.to, 0.9 * (1 - age * 0.5), rgba(C.blink, 0), rgba(C.blinkPale, 0.9 * (1 - age)))
      for (const p of [trail.from, trail.to]) {
        const r = 0.6 + age * 1.8
        f.ring(p, r - 0.1, r + 0.1, rgba(C.blinkPale, 1 - age))
      }
    }
  }

  /** Cercle de 2 m au sol (la largeur du personnage), hitbox réelle et flèche d'orientation. */
  private paintPlayer(game: Game): void {
    const f = this.free.at(DECAL_Y + 0.02)
    const p = game.player.pos
    const color = game.settings.mage.enabled ? C.mage : C.player
    const dir = game.player.facing
    f.ring(p, 0.88, 1, rgba(color, 0.9))
    f.disc(p, 0.88, rgba(color, 0.12))
    f.disc(p, PLAYER_RADIUS, rgba(C.dark, 0.6))
    const side = perp(dir)
    const tip = add(p, scale(dir, 1.9))
    const base = add(p, scale(dir, 1.25))
    f.tri(tip, add(base, scale(side, 0.4)), sub(base, scale(side, 0.4)), rgba(C.white, 0.9))
  }

  /** Au sol, un PNJ n'a que son cercle, plus discret que celui du joueur : on doit se retrouver d'un coup d'œil. */
  private paintNpcs(game: Game): void {
    const f = this.free.at(DECAL_Y + 0.01)
    for (const npc of game.npcs) {
      const hex = npcColor(npc, game.time)
      const color = lin((hex >> 16) & 255, (hex >> 8) & 255, hex & 255)
      f.ring(npc.pos, 0.88, 1, rgba(color, 0.55))
      f.disc(npc.pos, 0.88, rgba(color, 0.08))
    }
  }

  // ---------------------------------------------------------------- textes par-dessus

  private drawOverlay(ctx: CanvasRenderingContext2D, game: Game, now: number): void {
    const { width, height } = this.rig
    ctx.clearRect(0, 0, width, height)
    const s = game.settings

    if (s.pattern === 'p1' && s.tailEnabled && s.showSpawnMarkers) {
      for (const m of this.spawnMarkers(game)) {
        const c = this.rig.toScreen(m.pos, WATER_Y)
        if (!c.inFront) continue
        this.drawMarkerBadge(ctx, c.x, c.y, m.label, m.eta, now)
      }
    }

    if (s.tailEnabled) {
      const q = this.tail.labelPoint(game.tailSide, game.arenaRadius)
      const c = this.rig.toScreen(vec(q.x, q.z), q.y)
      if (c.inFront) {
        ctx.font = "600 14px Georgia, 'Times New Roman', serif"
        ctx.textAlign = 'center'
        ctx.fillStyle = 'rgba(220, 240, 200, 0.75)'
        ctx.fillText('Queue', c.x, c.y)
      }
    }

    const pickOne = s.soakTarget !== 'any'
    for (const sk of game.soaks) {
      const remaining = Math.max(0, sk.duration - (game.time - sk.born))
      const c = this.rig.toScreen(sk.pos, 0)
      const edge = this.rig.toScreen(vec(sk.pos.x, sk.pos.y + sk.radius), 0)
      if (!c.inFront) continue
      ctx.save()
      ctx.globalAlpha = pickOne && !sk.assigned ? 0.5 : 1
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.lineWidth = 3
      ctx.strokeStyle = 'rgba(6, 20, 20, 0.85)'
      ctx.fillStyle = '#eafffb'
      ctx.font = '700 20px system-ui, sans-serif'
      const count = String(Math.ceil(remaining))
      ctx.strokeText(count, c.x, c.y)
      ctx.fillText(count, c.x, c.y)
      ctx.font = '600 12px system-ui, sans-serif'
      const label = sk.side === 'left' ? 'Soak gauche' : 'Soak droite'
      ctx.strokeText(label, c.x, edge.y + 12)
      ctx.fillText(label, c.x, edge.y + 12)
      ctx.restore()
    }

    ctx.save()
    ctx.font = '700 15px system-ui, sans-serif'
    ctx.textAlign = 'center'
    for (const t of game.texts) {
      const age = (game.time - t.born) / t.life
      const c = this.rig.toScreen(t.pos, PLAYER_HEIGHT + 0.8 + age * 2.5)
      if (!c.inFront) continue
      ctx.globalAlpha = Math.min(1, (1 - age) * 1.6)
      ctx.lineWidth = 3
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.8)'
      ctx.strokeText(t.text, c.x, c.y)
      ctx.fillStyle = t.color
      ctx.fillText(t.text, c.x, c.y)
    }
    ctx.restore()

    if (game.hitFlash > 0) {
      const g = ctx.createRadialGradient(width / 2, height / 2, Math.min(width, height) * 0.3, width / 2, height / 2, Math.max(width, height) * 0.75)
      g.addColorStop(0, 'rgba(200, 30, 30, 0)')
      g.addColorStop(1, `rgba(200, 30, 30, ${0.55 * game.hitFlash})`)
      ctx.fillStyle = g
      ctx.fillRect(0, 0, width, height)
    }
  }

  /** Pastille d'un spawn : volute de venin et numéro d'ordre. */
  private drawMarkerBadge(ctx: CanvasRenderingContext2D, x: number, y: number, label: string, eta: number, now: number): void {
    const warning = eta <= 1.5 && eta > 0
    const done = eta <= 0
    const size = 22
    const half = (size * (warning ? 1 + Math.sin(now * 14) * 0.08 : 1)) / 2
    ctx.save()
    ctx.globalAlpha = done && eta > -2.5 ? 0.45 : done ? 0.7 : 1
    ctx.shadowColor = 'rgba(140, 240, 80, 0.95)'
    ctx.shadowBlur = warning ? 16 : 4
    ctx.fillStyle = '#1b2810'
    ctx.strokeStyle = warning ? 'rgb(225, 255, 170)' : 'rgba(30, 40, 15, 0.9)'
    ctx.lineWidth = warning ? 2 : 1.5
    ctx.beginPath()
    ctx.roundRect(x - half, y - half, half * 2, half * 2, size * 0.22)
    ctx.fill()
    ctx.stroke()
    ctx.shadowBlur = 0
    ctx.strokeStyle = '#c9f36b'
    ctx.lineCap = 'round'
    ctx.lineWidth = 2
    ctx.beginPath()
    for (let i = 0; i <= 26; i++) {
      const t = i / 26
      const a = -Math.PI * 0.2 + t * Math.PI * 3.1
      const r = half * 0.72 * (1 - t * 0.78)
      if (i === 0) ctx.moveTo(x + Math.cos(a) * r, y + Math.sin(a) * r * 0.9)
      else ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r * 0.9)
    }
    ctx.stroke()
    ctx.font = '700 12px system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'top'
    ctx.lineWidth = 3
    ctx.strokeStyle = 'rgba(10, 16, 6, 0.9)'
    ctx.fillStyle = warning ? 'rgb(225, 255, 170)' : '#f4f1e4'
    ctx.strokeText(label, x, y + half + 2)
    ctx.fillText(label, x, y + half + 2)
    ctx.restore()
  }
}
