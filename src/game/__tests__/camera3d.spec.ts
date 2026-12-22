import { describe, expect, it } from 'vitest'
import { CameraRig } from '../camera3d'
import { groundForward, solidIntervals, vec } from '../geometry'
import { buildWaveGeometry, waveHeight } from '../renderer3d'

function rig(width: number, height: number, pitch: number, player = vec(0, 14), yaw = 0, distance = 35) {
  const r = new CameraRig()
  r.setSize(width, height)
  r.update({ yaw, pitch, distance }, player)
  return r
}

describe('caméra 3D : visée à la souris', () => {
  it('retrouve sous le curseur le point du sol qui y est affiché', () => {
    for (const [pitch, yaw, distance] of [
      [55, 0, 35],
      [89, 0, 35],
      [45, 0, 20],
      [25, 0, 35],
      [40, 1.2, 30],
      [50, -2.5, 15],
    ] as const) {
      const player = vec(-8, 14)
      const r = rig(1200, 800, pitch, player, yaw, distance)
      for (const p of [vec(-8, 14), vec(-20, 5), vec(5, 2), vec(-3, 20)]) {
        const s = r.toScreen(p)
        if (!s.inFront) continue
        const back = r.toGround(s.x, s.y)
        expect(back.x).toBeCloseTo(p.x, 3)
        expect(back.y).toBeCloseTo(p.y, 3)
      }
    }
  })

  it('vise loin dans la bonne direction quand le curseur est au-dessus de l’horizon', () => {
    const r = rig(1200, 800, 25)
    const p = r.toGround(600, 0)
    // Vers le nord (le boss), bien au-delà de la plateforme.
    expect(p.y).toBeLessThan(-40)
    expect(Math.abs(p.x)).toBeLessThan(1)
  })
})

describe('caméra 3D : suit le personnage', () => {
  it('le garde au centre de l’écran, où qu’il soit', () => {
    for (const player of [vec(-20, 10), vec(30, -25), vec(0, 0)]) {
      const r = rig(1200, 800, 50, player)
      const s = r.toScreen(player, 1.2)
      expect(s.x).toBeCloseTo(600, 3)
      expect(s.y).toBeCloseTo(400, 3)
    }
  })

  it('regarde dans la direction de son cap', () => {
    for (const yaw of [0, 0.7, -1.9, Math.PI]) {
      const player = vec(5, -3)
      const r = rig(1200, 800, 40, player, yaw)
      // Un point devant la caméra, sur l'axe, reste au milieu de l'écran et au-dessus du personnage.
      const ahead = groundForward(yaw)
      const p = r.toScreen(vec(player.x + ahead.x * 10, player.y + ahead.y * 10))
      const feet = r.toScreen(player)
      expect(p.x).toBeCloseTo(600, 3)
      expect(p.y).toBeLessThan(feet.y)
    }
  })

  it('tournée vers la gauche, elle met le nord à droite de l’écran', () => {
    const r = rig(1200, 800, 40, vec(0, 0), Math.PI / 2)
    expect(r.toScreen(vec(0, -10)).x).toBeGreaterThan(600)
  })

  it('ne recule pas au-delà de 35 m', () => {
    const far = rig(1200, 800, 40, vec(0, 0), 0, 80)
    const max = rig(1200, 800, 40, vec(0, 0), 0, 35)
    const pos = max.camera.position
    expect(far.camera.position.distanceTo(pos)).toBeCloseTo(0, 6)
    // Distance mesurée depuis le point regardé (le torse, à 1,2 m du sol).
    expect(Math.hypot(pos.x, pos.y - 1.2, pos.z)).toBeCloseTo(35, 6)
  })
})

describe('vagues en 3D', () => {
  it('posent leur base exactement sur la hitbox', () => {
    const shape = { center: vec(0, 0), dir: vec(0, 1), length: 30, thickness: 4, gaps: [{ from: -2, to: 3 }], bend: 0 }
    const geo = buildWaveGeometry(shape)
    const pos = geo.getAttribute('position')
    let minV = Infinity
    let maxV = -Infinity
    let maxH = 0
    const us: number[] = []
    for (let i = 0; i < pos.count; i++) {
      // dir = sud (+z), le long de la vague = perp(dir) = -x
      const v = pos.getZ(i)
      const u = -pos.getX(i)
      minV = Math.min(minV, v)
      maxV = Math.max(maxV, v)
      maxH = Math.max(maxH, pos.getY(i))
      us.push(u)
    }
    expect(minV).toBeCloseTo(-2, 5)
    expect(maxV).toBeCloseTo(2, 5)
    expect(maxH).toBeCloseTo(waveHeight(4), 5)
    // Aucun sommet dans le trou
    for (const u of us) expect(u <= -2 + 1e-6 || u >= 3 - 1e-6).toBe(true)
    expect(solidIntervals(30, shape.gaps)).toHaveLength(2)
  })
})
