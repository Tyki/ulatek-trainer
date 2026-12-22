import { Game, PLAYER_RADIUS } from './engine'
import {
  add,
  clamp,
  insideOctagon,
  octagonVertices,
  perp,
  scale,
  solidIntervals,
  splitPieces,
  sub,
  vec,
  type WaveShape,
} from './geometry'
import { TAIL_TIP_Y_RATIO, tailSpawnPoints, tailTipPoint } from './patterns'
import type { Side, Vec, WaveSpec } from './types'

export interface View {
  cx: number
  cy: number
  /** pixels par mètre */
  scale: number
  width: number
  height: number
}

/** Marges autour de la plateforme : le boss et ses ailes au nord, la queue sur les côtés. */
const MARGIN_X = 14
const MARGIN_TOP = 22
const MARGIN_BOTTOM = 11
const BOSS_OFFSET = 6

export function computeView(width: number, height: number, arenaRadius: number): View {
  const top = -(arenaRadius + MARGIN_TOP)
  const bottom = arenaRadius + MARGIN_BOTTOM
  const s = Math.min(width / (2 * (arenaRadius + MARGIN_X)), height / (bottom - top))
  return { cx: width / 2, cy: height / 2 - (s * (top + bottom)) / 2, scale: s, width, height }
}

/** Le personnage fait 2 m de large à l'écran. Sa hitbox (PLAYER_RADIUS) est plus petite. */
export const PLAYER_ICON_RADIUS = 1

/** Rayon du personnage dessiné, en pixels : 1 m, avec un plancher pour les tout petits écrans. */
export function playerIconRadius(view: View): number {
  return Math.max(PLAYER_ICON_RADIUS * view.scale, 4)
}

export function screenToWorld(view: View, sx: number, sy: number): Vec {
  return vec((sx - view.cx) / view.scale, (sy - view.cy) / view.scale)
}

const PALETTE = {
  venom: '140, 240, 80',
  venomBright: '225, 255, 170',
  bossBody: '#2f4a3d',
  bossDark: '#17241e',
  membrane: 'rgba(38, 66, 56, 0.93)',
  bone: '#132019',
  mage: '#3fc7eb',
  player: '#f2d184',
  arrow: '255, 170, 60',
  spectral: '120, 235, 225',
}

interface Bubble {
  x: number
  y: number
  r: number
  phase: number
  speed: number
}

export class Renderer {
  private readonly bubbles: Bubble[]

  constructor(private readonly ctx: CanvasRenderingContext2D) {
    // Pseudo-aléatoire déterministe pour un décor stable.
    let seed = 7
    const rand = () => {
      seed = (seed * 16807) % 2147483647
      return seed / 2147483647
    }
    this.bubbles = Array.from({ length: 46 }, () => ({
      x: rand() * 2 - 1,
      y: rand() * 2 - 1,
      r: 0.4 + rand() * 1.2,
      phase: rand(),
      speed: 0.15 + rand() * 0.35,
    }))
  }

  private w2s(view: View, p: Vec): Vec {
    return vec(view.cx + p.x * view.scale, view.cy + p.y * view.scale)
  }

  /** Passe le contexte en coordonnées monde (mètres) autour d'un point. */
  private enterWorld(view: View, at: Vec = vec(0, 0)): void {
    const s = this.w2s(view, at)
    this.ctx.save()
    this.ctx.translate(s.x, s.y)
    this.ctx.scale(view.scale, view.scale)
  }

  draw(game: Game, view: View, now: number): void {
    const ctx = this.ctx
    ctx.clearRect(0, 0, view.width, view.height)

    this.drawWater(game, view, now)
    this.drawRoom(game, view)
    this.drawPlatform(game, view, now)
    if (game.settings.showPaths) this.drawPaths(game, view)
    this.drawTelegraphs(game, view, now)
    this.drawSoaks(game, view, now)
    if (game.settings.tailEnabled) this.drawTail(game, view, now)
    this.drawWaves(game, view, now)
    this.drawSplashes(game, view)
    this.drawBoss(game, view, now)
    this.drawSoakLabels(game, view)
    const s = game.settings
    if (s.pattern === 'p1' && s.tailEnabled && s.showSpawnMarkers) this.drawSpawnMarkers(game, view, now)
    if (game.settings.mage.enabled && game.settings.showBlinkTarget && game.status !== 'dead') {
      this.drawBlinkTarget(game, view)
    }
    this.drawTrails(game, view)
    this.drawPlayer(game, view)
    this.drawTexts(game, view)
    this.drawHitFlash(game, view)
  }

  // ---------------------------------------------------------------- décor

  private drawWater(game: Game, view: View, now: number): void {
    const ctx = this.ctx
    const R = game.arenaRadius
    const g = ctx.createRadialGradient(view.cx, view.cy, 0, view.cx, view.cy, Math.max(view.width, view.height) * 0.75)
    g.addColorStop(0, '#5fa12b')
    g.addColorStop(0.5, '#3f7d1d')
    g.addColorStop(1, '#16300a')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, view.width, view.height)

    this.enterWorld(view)
    ctx.lineWidth = 0.35
    for (let i = 0; i < 7; i++) {
      const radius = R + 3 + i * 3.2
      const start = now * 0.06 * (i % 2 ? 1 : -1) + i * 1.7
      ctx.strokeStyle = `rgba(${PALETTE.venomBright}, ${0.12 + (i % 3) * 0.04})`
      ctx.beginPath()
      ctx.arc(0, 0, radius, start, start + Math.PI * (0.35 + (i % 3) * 0.15))
      ctx.stroke()
    }
    const extent = R + MARGIN_X + 4
    for (const b of this.bubbles) {
      const p = vec(b.x * extent, b.y * extent)
      if (insideOctagon(p, R + 1.5)) continue
      const phase = (now * b.speed + b.phase) % 1
      ctx.strokeStyle = `rgba(${PALETTE.venomBright}, ${(1 - phase) * 0.55})`
      ctx.lineWidth = 0.18
      ctx.beginPath()
      ctx.arc(p.x, p.y, b.r * phase + 0.1, 0, Math.PI * 2)
      ctx.stroke()
    }
    ctx.restore()
  }

  /** Mur octogonal de la salle, piliers aux angles et passerelle d'entrée au sud. */
  private drawRoom(game: Game, view: View): void {
    const ctx = this.ctx
    const R = game.arenaRadius
    const wall = R + 15
    this.enterWorld(view)

    // Passerelle d'entrée (sud)
    const bridge = ctx.createLinearGradient(-6, 0, 6, 0)
    bridge.addColorStop(0, '#223033')
    bridge.addColorStop(0.5, '#34474a')
    bridge.addColorStop(1, '#223033')
    ctx.fillStyle = bridge
    ctx.fillRect(-6, R - 1, 12, wall - R + 1)
    ctx.strokeStyle = 'rgba(8, 18, 20, 0.6)'
    ctx.lineWidth = 0.3
    for (let y = R + 2; y < wall; y += 3) {
      ctx.beginPath()
      ctx.moveTo(-6, y)
      ctx.lineTo(6, y)
      ctx.stroke()
    }

    // Mur extérieur
    this.fillPolygon(octagonVertices(wall))
    ctx.lineWidth = 3.5
    ctx.strokeStyle = '#17241d'
    ctx.stroke()
    this.fillPolygon(octagonVertices(wall - 1.9))
    ctx.lineWidth = 0.35
    ctx.strokeStyle = 'rgba(200, 255, 130, 0.18)'
    ctx.stroke()

    // Piliers aux angles
    for (const v of octagonVertices(wall)) {
      const g = ctx.createRadialGradient(v.x - 0.8, v.y - 0.8, 0.3, v.x, v.y, 2.8)
      g.addColorStop(0, '#3b5143')
      g.addColorStop(1, '#0d1610')
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.arc(v.x, v.y, 2.8, 0, Math.PI * 2)
      ctx.fill()
      ctx.strokeStyle = 'rgba(200, 255, 130, 0.25)'
      ctx.lineWidth = 0.2
      ctx.stroke()
    }
    ctx.restore()
  }

  private drawPlatform(game: Game, view: View, now: number): void {
    const ctx = this.ctx
    const R = game.arenaRadius
    const outline = octagonVertices(R)
    this.enterWorld(view)

    ctx.save()
    ctx.shadowColor = 'rgba(0, 0, 0, 0.75)'
    ctx.shadowBlur = 40
    const g = ctx.createRadialGradient(0, -R * 0.3, R * 0.1, 0, 0, R * 1.05)
    g.addColorStop(0, '#5b6d6e')
    g.addColorStop(0.7, '#3d4f51')
    g.addColorStop(1, '#263335')
    ctx.fillStyle = g
    this.fillPolygon(outline)
    ctx.fill()
    ctx.restore()

    // Dalles : octogones concentriques, joints décalés d'un anneau à l'autre.
    const rings = [0.2, 0.42, 0.64, 0.84, 1]
    ctx.strokeStyle = 'rgba(8, 18, 20, 0.45)'
    ctx.lineWidth = 0.25
    for (const f of rings.slice(0, -1)) {
      this.fillPolygon(octagonVertices(R * f))
      ctx.stroke()
    }
    for (let k = 0; k < rings.length - 1; k++) {
      const inner = octagonVertices(R * (rings[k] ?? 0))
      const outer = octagonVertices(R * (rings[k + 1] ?? 1))
      const divisions = k + 1
      for (let j = 0; j < 8; j++) {
        const i0 = inner[j]
        const i1 = inner[(j + 1) % 8]
        const o0 = outer[j]
        const o1 = outer[(j + 1) % 8]
        if (!i0 || !i1 || !o0 || !o1) continue
        for (let m = 0; m < divisions; m++) {
          const t = (m + (k % 2 ? 0.5 : 0)) / divisions
          const a = vec(i0.x + (i1.x - i0.x) * t, i0.y + (i1.y - i0.y) * t)
          const b = vec(o0.x + (o1.x - o0.x) * t, o0.y + (o1.y - o0.y) * t)
          ctx.beginPath()
          ctx.moveTo(a.x, a.y)
          ctx.lineTo(b.x, b.y)
          ctx.stroke()
        }
      }
    }

    // Octogones incrustés (motif du sol)
    for (const [f, w] of [
      [0.74, 0.9],
      [0.32, 0.6],
    ] as const) {
      this.fillPolygon(octagonVertices(R * f))
      ctx.lineWidth = w
      ctx.strokeStyle = 'rgba(8, 18, 20, 0.5)'
      ctx.stroke()
      ctx.lineWidth = w * 0.3
      ctx.strokeStyle = 'rgba(150, 190, 180, 0.12)'
      ctx.stroke()
    }

    // Cercle runique et serpent enroulé au centre.
    ctx.save()
    ctx.strokeStyle = `rgba(${PALETTE.venom}, ${0.1 + Math.sin(now * 1.3) * 0.03})`
    ctx.lineWidth = 0.4
    ctx.setLineDash([2, 1.4])
    ctx.lineDashOffset = now * 0.8
    ctx.beginPath()
    ctx.arc(0, 0, R * 0.53, 0, Math.PI * 2)
    ctx.stroke()
    ctx.setLineDash([])
    ctx.beginPath()
    for (let i = 0; i <= 120; i++) {
      const t = i / 120
      const a = t * Math.PI * 5
      const r = R * 0.16 * (1 - t * 0.85)
      const x = Math.cos(a) * r
      const y = Math.sin(a) * r
      if (i === 0) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    }
    ctx.lineWidth = 0.7
    ctx.strokeStyle = `rgba(${PALETTE.venom}, 0.16)`
    ctx.stroke()
    ctx.restore()

    // Taches de venin séché près du bord.
    const stains: [number, number, number][] = [
      [0.4, 0.86, 2.4],
      [1.9, 0.84, 1.8],
      [2.8, 0.88, 2.8],
      [4.1, 0.85, 2],
      [5.3, 0.87, 2.5],
    ]
    for (const [a, f, r] of stains) {
      ctx.fillStyle = 'rgba(70, 120, 50, 0.22)'
      ctx.beginPath()
      ctx.ellipse(Math.cos(a) * R * f, Math.sin(a) * R * f, r, r * 0.65, a, 0, Math.PI * 2)
      ctx.fill()
    }

    // Rebord
    this.fillPolygon(outline)
    ctx.lineWidth = 1.3
    ctx.strokeStyle = '#172224'
    ctx.stroke()
    this.fillPolygon(octagonVertices(R - 0.9))
    ctx.lineWidth = 0.3
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)'
    ctx.stroke()

    // Petites pointes de pierre aux angles
    for (const v of outline) {
      const len = Math.hypot(v.x, v.y)
      const dir = vec(v.x / len, v.y / len)
      const side = vec(-dir.y, dir.x)
      ctx.fillStyle = '#1d2a2c'
      this.fillPolygon([
        add(v, scale(side, 1.4)),
        add(v, scale(dir, 2.6)),
        add(v, scale(side, -1.4)),
      ])
      ctx.fill()
    }
    ctx.restore()
  }

  // ---------------------------------------------------------------- vagues

  private bandPolygon(origin: Vec, dir: Vec, from: number, to: number, a: number, b: number): Vec[] {
    const t = perp(dir)
    const c0 = add(origin, scale(dir, from))
    const c1 = add(origin, scale(dir, to))
    return [add(c0, scale(t, a)), add(c0, scale(t, b)), add(c1, scale(t, b)), add(c1, scale(t, a))]
  }

  private fillPolygon(points: Vec[]): void {
    const ctx = this.ctx
    ctx.beginPath()
    points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)))
    ctx.closePath()
  }

  /** Limite le dessin à la plateforme (le venin ne s'affiche que sur la zone jouable). */
  private clipToPlatform(apothem: number): void {
    this.fillPolygon(octagonVertices(apothem))
    this.ctx.clip()
  }

  private drawPaths(game: Game, view: View): void {
    const ctx = this.ctx
    this.enterWorld(view)
    this.clipToPlatform(game.arenaRadius)
    const sweep = (spec: WaveSpec, from: number) => {
      for (const [a, b] of solidIntervals(spec.length, spec.gaps)) {
        this.fillPolygon(this.bandPolygon(spec.origin, spec.dir, from, spec.maxTravel, a, b))
        ctx.fillStyle = `rgba(${PALETTE.venom}, 0.06)`
        ctx.fill()
        ctx.setLineDash([1.2, 1])
        ctx.lineWidth = 0.2
        ctx.strokeStyle = `rgba(${PALETTE.venom}, 0.3)`
        ctx.stroke()
        ctx.setLineDash([])
      }
    }
    for (const spec of game.pendingWaves()) sweep(spec, 0)
    for (const w of game.waves) if (!w.finished) sweep(w, w.traveled)
    ctx.restore()
  }

  private drawTelegraphs(game: Game, view: View, now: number): void {
    const ctx = this.ctx
    this.enterWorld(view)
    for (const t of game.telegraphs) {
      const progress = clamp((game.time - t.born) / t.duration, 0, 1)
      const pulse = 0.55 + Math.sin(now * 10) * 0.2
      const tan = perp(t.dir)
      const a = add(t.origin, scale(tan, t.length / 2))
      const b = sub(t.origin, scale(tan, t.length / 2))
      ctx.lineCap = 'round'
      ctx.setLineDash([1.6, 1.1])
      ctx.lineWidth = game.settings.waveThickness * 0.45
      ctx.strokeStyle = `rgba(${PALETTE.arrow}, ${pulse * 0.6})`
      ctx.beginPath()
      ctx.moveTo(a.x, a.y)
      ctx.lineTo(b.x, b.y)
      ctx.stroke()
      ctx.setLineDash([])

      // Flèche
      const shaftLen = 9
      const tip = add(t.origin, scale(t.dir, shaftLen))
      ctx.lineWidth = 0.9
      ctx.strokeStyle = `rgba(${PALETTE.arrow}, ${pulse + 0.2})`
      ctx.beginPath()
      ctx.moveTo(t.origin.x, t.origin.y)
      ctx.lineTo(tip.x, tip.y)
      ctx.stroke()
      const head1 = add(tip, add(scale(t.dir, -2.6), scale(tan, 1.8)))
      const head2 = add(tip, add(scale(t.dir, -2.6), scale(tan, -1.8)))
      ctx.fillStyle = `rgba(${PALETTE.arrow}, ${pulse + 0.25})`
      this.fillPolygon([tip, head1, head2])
      ctx.fill()

      // Compte à rebours circulaire
      ctx.lineWidth = 0.5
      ctx.strokeStyle = `rgba(${PALETTE.arrow}, 0.9)`
      ctx.beginPath()
      ctx.arc(t.origin.x, t.origin.y, 2, -Math.PI / 2, -Math.PI / 2 + progress * Math.PI * 2)
      ctx.stroke()
    }
    ctx.lineCap = 'butt'
    ctx.restore()
  }

  private drawWaves(game: Game, view: View, now: number): void {
    const ctx = this.ctx
    this.enterWorld(view)
    this.clipToPlatform(game.arenaRadius + 0.6)
    for (const w of game.waves) {
      const alpha = w.finished ? Math.max(0, w.fade / 0.35) : Math.min(1, w.age / 0.12)
      this.drawWaveBody(Game.waveShape(w), alpha, now, w.id)
    }
    ctx.restore()
  }

  private drawWaveBody(shape: WaveShape, alpha: number, now: number, seed: number): void {
    const ctx = this.ctx
    const { center, dir, thickness } = shape
    const half = thickness / 2
    const bend = shape.bend ?? 0
    const t = perp(dir)
    const wake = Math.min(3, thickness)
    const at = (u: number, v: number): Vec => add(center, add(scale(t, u), scale(dir, v)))
    // Petit jour visuel entre deux croissants : la hitbox, elle, reste continue.
    const inset = bend > 0 ? 0.25 : 0

    for (const [a, b] of solidIntervals(shape.length, shape.gaps)) {
      const pieces: [number, number][] = bend > 0 ? splitPieces(a, b, shape.piece ?? 5) : [[a, b]]
      for (const [p0, p1] of pieces) {
        const mid = (p0 + p1) / 2
        const hl = (p1 - p0) / 2
        const u0 = p0 === a ? p0 : p0 + inset
        const u1 = p1 === b ? p1 : p1 - inset
        const lead: Vec[] = []
        const trail: Vec[] = []
        const tail: Vec[] = []
        // Une longue vague d'un seul tenant a besoin de plus de points pour rester lisse.
        const steps = Math.max(10, Math.ceil((u1 - u0) / 1.5))
        for (let i = 0; i <= steps; i++) {
          const u = u0 + ((u1 - u0) * i) / steps
          const sN = hl > 0 ? (u - mid) / hl : 0
          const back = bend * sN * sN
          lead.push(at(u, half - back))
          trail.push(at(u, -half - back))
          tail.push(at(u, -half - back - wake))
        }

        // Traînée de venin
        const w0 = at(mid, -half - wake)
        const w1 = at(mid, -half)
        const gw = ctx.createLinearGradient(w0.x, w0.y, w1.x, w1.y)
        gw.addColorStop(0, `rgba(${PALETTE.venom}, 0)`)
        gw.addColorStop(1, `rgba(${PALETTE.venom}, ${0.2 * alpha})`)
        this.fillPolygon([...trail, ...[...tail].reverse()])
        ctx.fillStyle = gw
        ctx.fill()

        // Corps du croissant (= hitbox)
        const b0 = at(mid, -half - bend)
        const b1 = at(mid, half)
        const gb = ctx.createLinearGradient(b0.x, b0.y, b1.x, b1.y)
        gb.addColorStop(0, `rgba(${PALETTE.venom}, ${0.5 * alpha})`)
        gb.addColorStop(0.65, `rgba(${PALETTE.venom}, ${0.85 * alpha})`)
        gb.addColorStop(1, `rgba(${PALETTE.venomBright}, ${0.95 * alpha})`)
        this.fillPolygon([...lead, ...[...trail].reverse()])
        ctx.fillStyle = gb
        ctx.fill()

        // Crête lumineuse
        ctx.save()
        ctx.shadowColor = `rgba(${PALETTE.venom}, ${0.9 * alpha})`
        ctx.shadowBlur = 12
        ctx.lineWidth = 0.35
        ctx.strokeStyle = `rgba(${PALETTE.venomBright}, ${alpha})`
        ctx.beginPath()
        lead.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)))
        ctx.stroke()
        ctx.restore()

        // Écume
        ctx.fillStyle = `rgba(240, 255, 210, ${0.55 * alpha})`
        for (let i = 1; i < lead.length - 1; i += 3) {
          const p = lead[i]
          if (!p) continue
          const flicker = Math.sin(now * 9 + i * 1.7 + seed + p0)
          ctx.beginPath()
          ctx.arc(p.x - dir.x * 0.4, p.y - dir.y * 0.4, 0.22 + (flicker + 1) * 0.08, 0, Math.PI * 2)
          ctx.fill()
        }
      }
    }
  }

  private drawSplashes(game: Game, view: View): void {
    const ctx = this.ctx
    this.enterWorld(view)
    for (const sp of game.splashes) {
      const age = (game.time - sp.born) / 0.9
      ctx.strokeStyle = `rgba(${PALETTE.venomBright}, ${(1 - age) * 0.7})`
      ctx.lineWidth = 0.4
      ctx.beginPath()
      ctx.arc(sp.pos.x, sp.pos.y, 1 + age * 5, 0, Math.PI * 2)
      ctx.stroke()
    }
    ctx.restore()
  }

  // ---------------------------------------------------------------- Ula'tek

  private drawWing(side: Side, raise: number, glow: number): void {
    const ctx = this.ctx
    const k = raise * raise * (3 - 2 * raise) // smoothstep
    ctx.save()
    ctx.translate(side * 4, -1)
    ctx.scale(side, 1)
    ctx.rotate(-k * 0.95)

    const membrane: Vec[] = [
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
    ctx.save()
    if (glow > 0) {
      ctx.shadowColor = `rgba(${PALETTE.venom}, ${glow})`
      ctx.shadowBlur = 25
    }
    this.fillPolygon(membrane)
    ctx.fillStyle = PALETTE.membrane
    ctx.fill()
    ctx.lineWidth = 0.35
    ctx.strokeStyle = glow > 0 ? `rgba(${PALETTE.venomBright}, ${0.3 + glow * 0.7})` : 'rgba(10, 20, 15, 0.9)'
    ctx.stroke()
    ctx.restore()

    ctx.strokeStyle = PALETTE.bone
    ctx.lineWidth = 0.6
    ctx.lineCap = 'round'
    const wrist = vec(6, -1.6)
    ctx.beginPath()
    ctx.moveTo(0, 0)
    ctx.lineTo(wrist.x, wrist.y)
    for (const tip of [vec(13, -3.2), vec(14.2, 1.4), vec(11.2, 5)]) {
      ctx.moveTo(wrist.x, wrist.y)
      ctx.lineTo(tip.x, tip.y)
    }
    ctx.stroke()
    ctx.restore()
  }

  private drawBoss(game: Game, view: View, now: number): void {
    const ctx = this.ctx
    const R = game.arenaRadius
    const pos = vec(0, -R - BOSS_OFFSET)
    const wings = game.wingRaise()
    const castGlow = Math.max(wings.left, wings.right)
    this.enterWorld(view, pos)

    // Remous autour du corps
    for (let i = 0; i < 3; i++) {
      const phase = (now * 0.4 + i / 3) % 1
      ctx.strokeStyle = `rgba(${PALETTE.venom}, ${(1 - phase) * 0.25})`
      ctx.lineWidth = 0.3
      ctx.beginPath()
      ctx.ellipse(0, 1, 7 + phase * 8, 4 + phase * 4, 0, 0, Math.PI * 2)
      ctx.stroke()
    }

    for (const side of [-1, 1] as Side[]) {
      const raised = side === -1 ? wings.left : wings.right
      this.drawWing(side, raised, raised)
    }

    // Capuchon / corps
    const body = ctx.createRadialGradient(0, -1, 1, 0, 0, 7)
    body.addColorStop(0, '#46695a')
    body.addColorStop(1, PALETTE.bossDark)
    ctx.save()
    if (castGlow > 0) {
      ctx.shadowColor = `rgba(${PALETTE.venom}, ${castGlow * 0.8})`
      ctx.shadowBlur = 20
    }
    ctx.fillStyle = body
    ctx.beginPath()
    ctx.ellipse(0, 0, 5.6, 6.4, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()

    // Écailles
    ctx.strokeStyle = 'rgba(10, 18, 14, 0.55)'
    ctx.lineWidth = 0.18
    for (let row = -4; row <= 4; row += 1.6) {
      const w = Math.sqrt(Math.max(0, 1 - (row / 6.4) ** 2)) * 5.2
      for (let x = -w + 0.8; x < w; x += 1.6) {
        ctx.beginPath()
        ctx.arc(x, row, 0.8, 0.15 * Math.PI, 0.85 * Math.PI)
        ctx.stroke()
      }
    }
    // Ocelles du capuchon
    for (const side of [-1, 1]) {
      ctx.fillStyle = `rgba(${PALETTE.venom}, ${0.35 + castGlow * 0.5})`
      ctx.beginPath()
      ctx.ellipse(side * 2.6, -1.5, 0.9, 1.3, side * 0.3, 0, Math.PI * 2)
      ctx.fill()
    }
    // Crête
    ctx.fillStyle = PALETTE.bossDark
    for (let i = -2; i <= 2; i++) {
      const x = i * 1.6
      ctx.beginPath()
      ctx.moveTo(x - 0.6, -5.8 + Math.abs(i) * 0.4)
      ctx.lineTo(x, -8.2 + Math.abs(i) * 0.7)
      ctx.lineTo(x + 0.6, -5.8 + Math.abs(i) * 0.4)
      ctx.fill()
    }

    // Tête tournée vers la plateforme
    ctx.fillStyle = PALETTE.bossBody
    ctx.beginPath()
    ctx.ellipse(0, 5.6, 2.7, 3.3, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = PALETTE.bossDark
    ctx.lineWidth = 0.3
    ctx.stroke()
    ctx.fillStyle = '#e9f0d8'
    for (const side of [-1, 1]) {
      ctx.beginPath()
      ctx.moveTo(side * 0.9, 8.2)
      ctx.lineTo(side * 0.6, 9.6)
      ctx.lineTo(side * 0.3, 8.3)
      ctx.fill()
    }
    ctx.save()
    ctx.shadowColor = '#d4ff5a'
    ctx.shadowBlur = 10
    ctx.fillStyle = '#d4ff5a'
    for (const side of [-1, 1]) {
      ctx.beginPath()
      ctx.ellipse(side * 1.15, 6.1, 0.45, 0.28, side * 0.4, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.restore()
    ctx.restore()
  }

  private drawTail(game: Game, view: View, now: number): void {
    const ctx = this.ctx
    const R = game.arenaRadius
    const T = game.tailSide
    // Comme sur le plan du raid : le bout de la queue au milieu de son côté plat.
    const tipY = R * TAIL_TIP_Y_RATIO

    const p0 = vec(T * (R * 0.95 + 3), -R * 0.6)
    const p1 = vec(T * (R + 10), (p0.y + tipY) / 2)
    const p2 = vec(T * (R + 2.4), tipY)
    const bezier = (t: number): Vec => {
      const u = 1 - t
      return vec(
        u * u * p0.x + 2 * u * t * p1.x + t * t * p2.x,
        u * u * p0.y + 2 * u * t * p1.y + t * t * p2.y,
      )
    }

    this.enterWorld(view)

    // Oeufs qui flottent dans le venin près de la queue
    const eggs: [number, number, number][] = [
      [3.5, 4, 1.2],
      [-1.5, 8, 1],
      [6, -3, 1.1],
      [2, 13, 0.9],
    ]
    eggs.forEach(([dx, dy, r], i) => {
      const x = p0.x + T * dx
      const y = p0.y + dy + Math.sin(now * 1.4 + i * 1.9) * 0.35
      const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.35, r * 0.1, x, y, r)
      g.addColorStop(0, '#f1ffb8')
      g.addColorStop(0.45, '#8fdc3c')
      g.addColorStop(1, 'rgba(40, 90, 20, 0.95)')
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.arc(x, y, r, 0, Math.PI * 2)
      ctx.fill()
    })

    // Remous à la sortie du venin
    const phase = (now * 0.5) % 1
    ctx.strokeStyle = `rgba(${PALETTE.venomBright}, ${(1 - phase) * 0.5})`
    ctx.lineWidth = 0.3
    ctx.beginPath()
    ctx.ellipse(p0.x, p0.y, 3.5 + phase * 4, 2.4 + phase * 2, 0, 0, Math.PI * 2)
    ctx.stroke()

    const charging = game.time < game.tailChargeUntil && game.status === 'running'
    const segments = 26
    const spine: Vec[] = []
    for (let i = 0; i <= segments; i++) {
      const t = i / segments
      const p = bezier(t)
      const sway = Math.sin(now * 1.6 + t * 5) * 0.5 * t
      const c = vec(p.x + sway, p.y)
      spine.push(c)
      const r = 3.3 - t * 2.3
      ctx.save()
      if (charging && t > 0.6) {
        ctx.shadowColor = `rgba(${PALETTE.venom}, 0.9)`
        ctx.shadowBlur = 18
      }
      const g = ctx.createRadialGradient(c.x - r * 0.3, c.y - r * 0.3, r * 0.15, c.x, c.y, r)
      g.addColorStop(0, '#3f6247')
      g.addColorStop(1, '#101c13')
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.arc(c.x, c.y, r, 0, Math.PI * 2)
      ctx.fill()
      ctx.restore()

      // Écailles en losange
      if (i % 2 === 0 && i < segments) {
        const next = bezier(Math.min(1, t + 1 / segments))
        const ang = Math.atan2(next.y - p.y, next.x - p.x)
        ctx.save()
        ctx.translate(c.x, c.y)
        ctx.rotate(ang)
        ctx.strokeStyle = 'rgba(180, 255, 90, 0.35)'
        ctx.lineWidth = 0.12
        for (const off of [-0.45, 0.45]) {
          ctx.beginPath()
          ctx.moveTo(0, off * r - r * 0.25)
          ctx.lineTo(r * 0.35, off * r)
          ctx.lineTo(0, off * r + r * 0.25)
          ctx.lineTo(-r * 0.35, off * r)
          ctx.closePath()
          ctx.stroke()
        }
        ctx.restore()
      }
    }

    // Arête lumineuse
    ctx.strokeStyle = `rgba(${PALETTE.venomBright}, ${charging ? 0.8 : 0.4})`
    ctx.lineWidth = 0.22
    ctx.beginPath()
    spine.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)))
    ctx.stroke()

    // Sonnette au bout de la queue
    const tip = spine[spine.length - 1] ?? p2
    const before = spine[spine.length - 3] ?? p1
    const angle = Math.atan2(tip.y - before.y, tip.x - before.x)
    ctx.save()
    ctx.translate(tip.x, tip.y)
    ctx.rotate(angle)
    const rattle = charging ? Math.sin(now * 40) * 0.15 : 0
    ctx.fillStyle = '#c9b98a'
    ctx.strokeStyle = '#6d6146'
    ctx.lineWidth = 0.15
    for (let i = 0; i < 3; i++) {
      ctx.beginPath()
      ctx.ellipse(0.7 + i * 0.85, rattle * (i + 1), 0.55, 0.75 - i * 0.12, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
    }
    ctx.restore()
    ctx.restore()

    const label = this.w2s(view, vec(T * (R + 8), -R * 0.6 - 4.5))
    ctx.font = `600 ${Math.max(10, view.scale * 1.1)}px Georgia, 'Times New Roman', serif`
    ctx.textAlign = 'center'
    ctx.fillStyle = 'rgba(20, 30, 12, 0.85)'
    ctx.fillText('Queue', label.x, label.y)
  }

  // ---------------------------------------------------------------- soaks de la queue

  /** Zones de Spectral Coils : anneau qui se vide jusqu'à la résolution, la sienne cerclée d'or. */
  private drawSoaks(game: Game, view: View, now: number): void {
    if (game.soaks.length === 0) return
    const ctx = this.ctx
    const pickOne = game.settings.soakTarget !== 'any'
    this.enterWorld(view)
    for (const sk of game.soaks) {
      const age = game.time - sk.born
      const left = Math.max(0, 1 - age / sk.duration)
      const { x, y } = sk.pos
      const r = sk.radius
      const inside = Math.hypot(game.player.pos.x - x, game.player.pos.y - y) <= r
      const dim = pickOne && !sk.assigned ? 0.45 : 1
      const pulse = 0.5 + Math.sin(now * 4 + sk.id) * 0.5
      const appear = Math.min(1, age / 0.4)

      ctx.save()
      ctx.globalAlpha = dim * appear
      // Colonne spectrale vue du dessus : coeur lumineux et halo.
      const g = ctx.createRadialGradient(x, y, 0, x, y, r)
      g.addColorStop(0, `rgba(${PALETTE.spectral}, ${0.45 + pulse * 0.15})`)
      g.addColorStop(0.35, `rgba(${PALETTE.spectral}, 0.16)`)
      g.addColorStop(1, `rgba(${PALETTE.spectral}, ${inside && sk.assigned ? 0.3 : 0.1})`)
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.arc(x, y, r, 0, Math.PI * 2)
      ctx.fill()

      ctx.lineWidth = 0.25
      ctx.strokeStyle = `rgba(${PALETTE.spectral}, 0.55)`
      ctx.beginPath()
      ctx.arc(x, y, r, 0, Math.PI * 2)
      ctx.stroke()

      // Compte à rebours : l'anneau se vide.
      ctx.lineWidth = 0.6
      ctx.lineCap = 'round'
      ctx.strokeStyle = `rgba(${PALETTE.spectral}, 0.95)`
      ctx.beginPath()
      ctx.arc(x, y, r - 0.35, -Math.PI / 2, -Math.PI / 2 + left * Math.PI * 2)
      ctx.stroke()
      ctx.lineCap = 'butt'

      if (pickOne && sk.assigned) {
        ctx.setLineDash([1, 0.7])
        ctx.lineWidth = 0.3
        ctx.strokeStyle = 'rgba(232, 210, 150, 0.95)'
        ctx.beginPath()
        ctx.arc(x, y, r + 0.7, 0, Math.PI * 2)
        ctx.stroke()
        ctx.setLineDash([])
      }
      ctx.restore()
    }
    ctx.restore()
  }

  /** Compte à rebours et nom des soaks, dessinés au-dessus des vagues pour rester lisibles. */
  private drawSoakLabels(game: Game, view: View): void {
    const ctx = this.ctx
    const pickOne = game.settings.soakTarget !== 'any'
    for (const sk of game.soaks) {
      const remaining = Math.max(0, sk.duration - (game.time - sk.born))
      const c = this.w2s(view, sk.pos)
      const size = clamp(view.scale * 1.9, 13, 22)
      ctx.save()
      ctx.globalAlpha = pickOne && !sk.assigned ? 0.5 : 1
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.lineWidth = 3
      ctx.strokeStyle = 'rgba(6, 20, 20, 0.85)'
      ctx.fillStyle = '#eafffb'
      ctx.font = `700 ${Math.round(size)}px system-ui, sans-serif`
      const count = String(Math.ceil(remaining))
      ctx.strokeText(count, c.x, c.y)
      ctx.fillText(count, c.x, c.y)
      ctx.font = `600 ${Math.round(size * 0.55)}px system-ui, sans-serif`
      const label = sk.side === 'left' ? 'Soak gauche' : 'Soak droite'
      const ly = c.y + sk.radius * view.scale + size * 0.6
      ctx.strokeText(label, c.x, ly)
      ctx.fillText(label, c.x, ly)
      ctx.restore()
    }
  }

  // ---------------------------------------------------------------- spawns numérotés (phase 1)

  /** Repères façon plan de raid : icône de vague + numéro d'ordre, qui pulse juste avant le spawn. */
  private drawSpawnMarkers(game: Game, view: View, now: number): void {
    const ctx = this.ctx
    const cast = game.cast
    const groups = cast?.plan.spawnGroups ?? []
    const elapsed = cast ? game.time - cast.start : 0
    const size = clamp(view.scale * 2.8, 18, 30)
    const radius = size * 0.22

    // Un repère peut partir plusieurs fois par cast : on suit son prochain départ
    // (le dernier reste « parti » 2,5 s avant de passer au suivant).
    const etaOf = (times: number[]) => {
      const next = times.find((at) => at - elapsed > -2.5) ?? times[times.length - 1]
      return next === undefined ? Infinity : next - elapsed
    }
    // Les 6 spawns numérotés, plus le bout de la queue (« Q ») qui lâche ses propres éventails.
    const markers = tailSpawnPoints(game.tailSide, game.arenaRadius).map((spawn) => ({
      pos: spawn.pos,
      label: String(spawn.group),
      eta: etaOf(groups.filter((g) => g.group === spawn.group).map((g) => g.at)),
    }))
    const slams = cast?.plan.tailSlams ?? []
    if (cast ? slams.length > 0 : game.settings.tailSlamCount > 0) {
      markers.push({ pos: tailTipPoint(game.tailSide, game.arenaRadius).pos, label: 'Q', eta: etaOf(slams) })
    }

    for (const { pos, label, eta } of markers) {
      const warning = eta <= 1.5 && eta > 0
      const done = eta <= 0
      const c = this.w2s(view, pos)
      const pulse = warning ? 1 + Math.sin(now * 14) * 0.08 : 1
      const half = (size * pulse) / 2

      ctx.save()
      ctx.globalAlpha = done && eta > -2.5 ? 0.45 : done ? 0.7 : 1

      // Anneau qui se resserre pendant le préavis.
      if (warning) {
        ctx.strokeStyle = `rgba(${PALETTE.venomBright}, ${0.9 - eta * 0.4})`
        ctx.lineWidth = 2
        ctx.beginPath()
        ctx.arc(c.x, c.y, half + 4 + eta * size * 0.8, 0, Math.PI * 2)
        ctx.stroke()
      }

      // Pastille
      ctx.shadowColor = `rgba(${PALETTE.venom}, 0.95)`
      ctx.shadowBlur = warning ? 16 : 4
      ctx.fillStyle = '#1b2810'
      ctx.strokeStyle = warning ? `rgb(${PALETTE.venomBright})` : 'rgba(30, 40, 15, 0.9)'
      ctx.lineWidth = warning ? 2 : 1.5
      ctx.beginPath()
      ctx.roundRect(c.x - half, c.y - half, half * 2, half * 2, radius)
      ctx.fill()
      ctx.stroke()
      ctx.shadowBlur = 0

      // Volute de venin
      ctx.strokeStyle = '#c9f36b'
      ctx.lineCap = 'round'
      ctx.lineWidth = Math.max(1.6, size * 0.09)
      ctx.beginPath()
      const turns = 26
      for (let i = 0; i <= turns; i++) {
        const t = i / turns
        const a = -Math.PI * 0.2 + t * Math.PI * 3.1
        const r = half * 0.72 * (1 - t * 0.78)
        const x = c.x + Math.cos(a) * r
        const y = c.y + Math.sin(a) * r * 0.9
        if (i === 0) ctx.moveTo(x, y)
        else ctx.lineTo(x, y)
      }
      ctx.stroke()
      ctx.lineCap = 'butt'

      // Numéro d'ordre
      ctx.font = `700 ${Math.round(size * 0.55)}px system-ui, sans-serif`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'top'
      ctx.lineWidth = 3
      ctx.strokeStyle = 'rgba(10, 16, 6, 0.9)'
      ctx.fillStyle = warning ? `rgb(${PALETTE.venomBright})` : '#f4f1e4'
      ctx.strokeText(label, c.x, c.y + half + 2)
      ctx.fillText(label, c.x, c.y + half + 2)
      ctx.textBaseline = 'alphabetic'
      ctx.restore()
    }
  }

  // ---------------------------------------------------------------- joueur

  private drawBlinkTarget(game: Game, view: View): void {
    const ctx = this.ctx
    const ready = game.blink.charges > 0
    const from = this.w2s(view, game.player.pos)
    const to = this.w2s(view, game.blinkTarget())
    const color = ready ? 'rgba(127, 227, 255, 0.55)' : 'rgba(160, 160, 170, 0.3)'
    ctx.save()
    ctx.setLineDash([5, 5])
    ctx.strokeStyle = color
    ctx.lineWidth = 1.2
    ctx.beginPath()
    ctx.moveTo(from.x, from.y)
    ctx.lineTo(to.x, to.y)
    ctx.stroke()
    ctx.setLineDash([3, 3])
    ctx.beginPath()
    ctx.arc(to.x, to.y, playerIconRadius(view), 0, Math.PI * 2)
    ctx.stroke()
    ctx.restore()
  }

  private drawTrails(game: Game, view: View): void {
    const ctx = this.ctx
    for (const trail of game.trails) {
      const age = (game.time - trail.born) / 0.45
      const a = this.w2s(view, trail.from)
      const b = this.w2s(view, trail.to)
      const g = ctx.createLinearGradient(a.x, a.y, b.x, b.y)
      g.addColorStop(0, `rgba(127, 227, 255, 0)`)
      g.addColorStop(1, `rgba(190, 240, 255, ${0.9 * (1 - age)})`)
      ctx.strokeStyle = g
      ctx.lineWidth = Math.max(3, view.scale * 0.9) * (1 - age * 0.5)
      ctx.lineCap = 'round'
      ctx.beginPath()
      ctx.moveTo(a.x, a.y)
      ctx.lineTo(b.x, b.y)
      ctx.stroke()
      ctx.strokeStyle = `rgba(160, 230, 255, ${1 - age})`
      ctx.lineWidth = 2
      for (const p of [a, b]) {
        ctx.beginPath()
        ctx.arc(p.x, p.y, 6 + age * 14, 0, Math.PI * 2)
        ctx.stroke()
      }
    }
    ctx.lineCap = 'butt'
  }

  private drawPlayer(game: Game, view: View): void {
    const ctx = this.ctx
    const p = this.w2s(view, game.player.pos)
    const r = playerIconRadius(view)
    const color = game.settings.mage.enabled ? PALETTE.mage : PALETTE.player
    const f = game.player.facing

    ctx.save()
    // Pas d'anneau autour : le disque fait exactement 2 m de large.
    ctx.shadowColor = color
    ctx.shadowBlur = 12
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2)
    ctx.fill()
    ctx.shadowBlur = 0
    ctx.strokeStyle = '#08121a'
    ctx.lineWidth = 2
    ctx.stroke()

    // Orientation
    const tip = vec(p.x + f.x * (r + 9), p.y + f.y * (r + 9))
    const side = vec(-f.y, f.x)
    const base = vec(p.x + f.x * (r + 3), p.y + f.y * (r + 3))
    ctx.fillStyle = '#ffffff'
    ctx.beginPath()
    ctx.moveTo(tip.x, tip.y)
    ctx.lineTo(base.x + side.x * 4, base.y + side.y * 4)
    ctx.lineTo(base.x - side.x * 4, base.y - side.y * 4)
    ctx.closePath()
    ctx.fill()

    // Hitbox réelle (PLAYER_RADIUS), à sa vraie taille
    ctx.fillStyle = 'rgba(8, 18, 26, 0.75)'
    ctx.beginPath()
    ctx.arc(p.x, p.y, Math.max(1.5, PLAYER_RADIUS * view.scale), 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
  }

  private drawTexts(game: Game, view: View): void {
    const ctx = this.ctx
    ctx.save()
    ctx.font = `700 ${Math.max(13, view.scale * 1.6)}px system-ui, sans-serif`
    ctx.textAlign = 'center'
    for (const t of game.texts) {
      const age = (game.time - t.born) / t.life
      const p = this.w2s(view, vec(t.pos.x, t.pos.y - 3 - age * 4))
      ctx.globalAlpha = Math.min(1, (1 - age) * 1.6)
      ctx.lineWidth = 3
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.8)'
      ctx.strokeText(t.text, p.x, p.y)
      ctx.fillStyle = t.color
      ctx.fillText(t.text, p.x, p.y)
    }
    ctx.restore()
  }

  private drawHitFlash(game: Game, view: View): void {
    if (game.hitFlash <= 0) return
    const ctx = this.ctx
    const g = ctx.createRadialGradient(
      view.width / 2,
      view.height / 2,
      Math.min(view.width, view.height) * 0.3,
      view.width / 2,
      view.height / 2,
      Math.max(view.width, view.height) * 0.75,
    )
    g.addColorStop(0, 'rgba(200, 30, 30, 0)')
    g.addColorStop(1, `rgba(200, 30, 30, ${0.55 * game.hitFlash})`)
    ctx.fillStyle = g
    ctx.fillRect(0, 0, view.width, view.height)
  }
}
