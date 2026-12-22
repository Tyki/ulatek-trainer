import { describe, expect, it } from 'vitest'
import {
  buildPhase1,
  buildPhase3Gaps,
  FAN_AIM_RATIO,
  fanAngles,
  HALF_WAVE_STEP_RATIO,
  tailTipPoint,
  type PlanContext,
} from '../patterns'
import { cloneSettings, DEFAULT_SETTINGS, type Settings } from '../settings'
import { add, dot, insideOctagon, normalize, perp, scale, vec, wavePieces } from '../geometry'
import type { Vec } from '../types'

function seeded(seed: number) {
  return () => {
    seed = (seed * 16807) % 2147483647
    return seed / 2147483647
  }
}

const ctx = (patch: Partial<Settings>, extra: Partial<PlanContext> = {}): PlanContext => ({
  settings: { ...cloneSettings(DEFAULT_SETTINGS), ...patch },
  rng: seeded(42),
  wingSide: 1,
  tailSide: -1,
  player: vec(0, 0),
  ...extra,
})

const R = DEFAULT_SETTINGS.arenaRadius
const waveEvents = (plan: ReturnType<typeof buildPhase1>, source: 'boss' | 'tail') =>
  plan.events.flatMap((e) => (e.kind === 'wave' && e.spec.source === source ? [e] : []))
const angleOf = (p: { x: number; y: number }) => Math.round((Math.atan2(p.y, p.x) * 180) / Math.PI)
const deg = (rad: number) => (rad * 180) / Math.PI
const rad = (d: number) => (d * Math.PI) / 180
/** Angle signé (degrés) d'une vague partie de `from`, par rapport à la direction du centre. */
const angleToCenter = (from: Vec, dir: Vec) => {
  const c = normalize(vec(-from.x, -from.y))
  return deg(Math.atan2(c.x * dir.y - c.y * dir.x, dot(c, dir)))
}
/** Distance entre le centre de la plateforme et la ligne suivie par une vague. */
const missDistance = (from: Vec, dir: Vec) => Math.abs(from.x * dir.y - from.y * dir.x)

describe('Phase 1 : demi-vagues', () => {
  it("envoie une demi-vague du côté de l'aile levée, puis une de l'autre côté à mi-canalisé", () => {
    for (const wingSide of [-1, 1] as const) {
      const s = { tailEnabled: false, castTime: 5, channelTime: 12, bossWaveCount: 1 }
      const plan = buildPhase1(ctx(s, { wingSide }))
      expect(plan.castTime).toBe(5)
      expect(plan.channelTime).toBe(12)
      const [first, second, ...rest] = waveEvents(plan, 'boss')
      expect(rest).toHaveLength(0)
      expect(first?.at).toBe(5)
      expect(second?.at).toBe(11)
      expect(Math.sign(first!.spec.origin.x)).toBe(wingSide)
      expect(Math.sign(second!.spec.origin.x)).toBe(-wingSide)
      for (const { spec } of [first!, second!]) {
        expect(spec.dir).toEqual(vec(0, 1))
        // Par défaut 60 % du diamètre : de l'autre côté du centre (10 % du diamètre) jusqu'au-delà du bord.
        const inner = Math.abs(spec.origin.x) - spec.length / 2
        const outer = Math.abs(spec.origin.x) + spec.length / 2
        expect(inner).toBeCloseTo(-0.2 * R)
        expect(outer).toBeGreaterThan(R)
      }
      // L'aile du premier côté se baisse avant que l'autre ne se lève.
      const [a, b] = plan.wings
      expect(a?.side).toBe(wingSide)
      expect(b?.side).toBe(-wingSide)
      expect(a!.to).toBeLessThanOrEqual(b!.from)
    }
  })

  it("forme chaque demi-vague en escalier, le croissant du bord en tête", () => {
    for (const wingSide of [-1, 1] as const) {
      const plan = buildPhase1(ctx({ tailEnabled: false, bossWaveCount: 1 }, { wingSide }))
      for (const { spec } of waveEvents(plan, 'boss')) {
        const tan = perp(spec.dir)
        // Du bord vers le centre : distance au centre de chaque croissant, et son retrait.
        const pieces = wavePieces(spec)
          .map((p) => ({ x: Math.abs(spec.origin.x + tan.x * ((p.u0 + p.u1) / 2)), shift: p.shift }))
          .sort((p, q) => q.x - p.x)
        expect(pieces).toHaveLength(5)
        expect(pieces[0]?.shift).toBeCloseTo(0)
        pieces.slice(1).forEach((p, i) => {
          expect(pieces[i]!.shift - p.shift).toBeCloseTo(spec.thickness * HALF_WAVE_STEP_RATIO)
        })
        expect(spec.bend).toBeGreaterThan(0)
        // La dernière marche, la plus en retrait, sort quand même de la plateforme.
        const last = pieces[pieces.length - 1]!
        expect(spec.origin.y + spec.maxTravel + last.shift - spec.bend - spec.thickness / 2).toBeGreaterThan(R)
      }
    }
  })
})

describe('vitesse des vagues', () => {
  it('traverse la plateforme en 6 s par défaut, quelle que soit sa taille', () => {
    expect(DEFAULT_SETTINGS.waveCrossTime).toBe(6)
    for (const arenaRadius of [25, 40, 55]) {
      const plan = buildPhase1(ctx({ arenaRadius, tailEnabled: false }))
      const spec = waveEvents(plan, 'boss')[0]!.spec
      expect((2 * arenaRadius) / spec.speed).toBeCloseTo(6)
    }
  })
})

describe('Phase 1 : spawns selon la queue', () => {
  // Les éventails du bout de la queue sont testés à part.
  const s = {
    tailEnabled: true,
    castTime: 5,
    tailSpawnDelay: 2,
    tailWaveInterval: 4,
    tailFanCount: 3,
    tailSlamCount: 0,
    soakWavesEnabled: false,
  }
  const spawnsByGroup = (tailSide: -1 | 1) => {
    const plan = buildPhase1(ctx(s, { tailSide }))
    const out = new Map<number, Set<number>>()
    for (const [group, at] of [
      [1, 7],
      [2, 11],
      [3, 15],
    ] as const) {
      const waves = waveEvents(plan, 'tail').filter((e) => e.at === at)
      expect(waves).toHaveLength(2 * 3)
      out.set(group, new Set(waves.map((e) => angleOf(e.spec.origin))))
    }
    return { plan, out }
  }

  it('queue à gauche : 1 = sud-est + sud, 2 = est + sud-ouest, 3 = nord-est + nord', () => {
    const { plan, out } = spawnsByGroup(-1)
    expect(waveEvents(plan, 'tail')).toHaveLength(18)
    expect(out.get(1)).toEqual(new Set([45, 90]))
    expect(out.get(2)).toEqual(new Set([0, 135]))
    expect(out.get(3)).toEqual(new Set([-45, -90]))
    expect(plan.spawnGroups).toEqual([
      { group: 1, at: 7 },
      { group: 2, at: 11 },
      { group: 3, at: 15 },
    ])
  })

  it('queue à droite : 1 = sud-ouest + sud-est, 2 = ouest + est (derrière la queue), 3 = nord-ouest + sud', () => {
    const { plan, out } = spawnsByGroup(1)
    expect(out.get(1)).toEqual(new Set([135, 45]))
    expect(out.get(2)).toEqual(new Set([180, 0]))
    expect(out.get(3)).toEqual(new Set([-135, 90]))
    const behindTail = waveEvents(plan, 'tail').find((e) => angleOf(e.spec.origin) === 0)
    expect(behindTail!.spec.origin.x).toBeGreaterThan(R + 6)
  })

  it('chaque spawn lance un éventail de 3 vagues, dans des angles tirés au hasard qui visent la plateforme', () => {
    const seen = new Set<number>()
    for (const tailSide of [-1, 1] as const) {
      for (const seed of [1, 2, 3, 4, 5, 6]) {
        const plan = buildPhase1({ ...ctx(s, { tailSide }), rng: seeded(seed) })
        const bySpawn = new Map<string, { pos: Vec; dirs: Vec[] }>()
        for (const { spec } of waveEvents(plan, 'tail')) {
          const key = `${spec.origin.x},${spec.origin.y}`
          const entry = bySpawn.get(key) ?? { pos: spec.origin, dirs: [] }
          entry.dirs.push(spec.dir)
          bySpawn.set(key, entry)
          expect(insideOctagon(spec.origin, R)).toBe(false)
        }
        expect(bySpawn.size).toBe(6)
        for (const { pos, dirs } of bySpawn.values()) {
          const angles = dirs.map((d) => angleToCenter(pos, d)).sort((a, b) => a - b)
          expect(angles).toHaveLength(3)
          // Toujours un éventail ouvert : une vague de chaque côté, jamais deux vagues confondues.
          expect(angles[0]).toBeLessThan(-20)
          expect(angles[2]).toBeGreaterThan(20)
          expect(angles[1]! - angles[0]!).toBeGreaterThan(10)
          expect(angles[2]! - angles[1]!).toBeGreaterThan(10)
          // Chaque ligne passe assez près du centre pour traverser la plateforme.
          for (const d of dirs) expect(missDistance(pos, d)).toBeLessThanOrEqual(FAN_AIM_RATIO * R + 1e-6)
          for (const a of angles) seen.add(Math.round(a))
        }
      }
    }
    // Plus de 3 axes fixes : les angles changent à chaque spawn.
    expect(seen.size).toBeGreaterThan(40)
  })

  it('tire chaque vague au hasard dans son secteur du cône, sans en sortir', () => {
    const round = (angles: number[]) => angles.map((a) => Math.round(deg(a)))
    // Cône de ±60° en 3 secteurs de 40°, 6° de marge de chaque côté d'une frontière.
    expect(round(fanAngles(3, rad(60), () => 0))).toEqual([-60, -14, 26])
    expect(round(fanAngles(3, rad(60), () => 1))).toEqual([-26, 14, 60])
    // Une seule vague : n'importe où dans le cône.
    expect(round(fanAngles(1, rad(60), () => 0))).toEqual([-60])
    expect(round(fanAngles(1, rad(60), () => 1))).toEqual([60])
    const draws = seeded(7)
    for (let k = 0; k < 50; k++) {
      const angles = fanAngles(5, rad(55), draws)
      for (const a of angles) expect(Math.abs(a)).toBeLessThanOrEqual(rad(55) + 1e-9)
      for (let i = 1; i < angles.length; i++) expect(angles[i]!).toBeGreaterThan(angles[i - 1]!)
    }
  })

  it("chaque vague d'éventail passe sur la plateforme", () => {
    for (const tailSide of [-1, 1] as const) {
      const plan = buildPhase1(ctx(s, { tailSide }))
      for (const { spec } of waveEvents(plan, 'tail')) {
        const tan = perp(spec.dir)
        let touches = false
        for (let t = 0; t <= spec.maxTravel && !touches; t += 0.5) {
          for (const u of [-spec.length / 2, 0, spec.length / 2]) {
            const p = add(spec.origin, add(scale(spec.dir, t), scale(tan, u)))
            if (insideOctagon(p, R)) touches = true
          }
        }
        expect(touches).toBe(true)
      }
    }
  })

  it("donne à chaque vague d'éventail la forme d'un seul grand croissant", () => {
    const plan = buildPhase1(ctx({ ...s, tailWaveLength: 16 }))
    for (const { spec } of waveEvents(plan, 'tail')) {
      expect(spec.piece).toBe(16)
      expect(spec.bend).toBeGreaterThan(1.5)
    }
  })

  it("ne lance aucun spawn si la queue est désactivée", () => {
    const plan = buildPhase1(ctx({ tailEnabled: false }))
    expect(waveEvents(plan, 'tail')).toHaveLength(0)
    expect(plan.spawnGroups).toBeUndefined()
    expect(plan.tailSlams).toBeUndefined()
  })
})

describe('Phase 1 : éventails du bout de la queue', () => {
  const s = { tailEnabled: true, castTime: 5, tailFanCount: 3, soakWavesEnabled: false }
  const fromTip = (plan: ReturnType<typeof buildPhase1>, tailSide: -1 | 1) => {
    const tip = tailTipPoint(tailSide, R).pos
    return waveEvents(plan, 'tail').filter((e) => e.spec.origin.x === tip.x && e.spec.origin.y === tip.y)
  }

  it('par défaut, deux éventails à 4 s d\'écart, 3,2 s après le début du canalisé (VOD)', () => {
    const plan = buildPhase1(ctx(s))
    expect(plan.tailSlams).toEqual([8.2, 12.2])
    const waves = fromTip(plan, -1)
    expect(waves).toHaveLength(2 * 3)
    expect(new Set(waves.map((e) => e.at))).toEqual(new Set([8.2, 12.2]))
    // En plus des 6 spawns numérotés
    expect(waveEvents(plan, 'tail')).toHaveLength(18 + 6)
  })

  it('part du bout de la queue, au bord de son côté, en éventail vers la plateforme', () => {
    for (const tailSide of [-1, 1] as const) {
      const waves = fromTip(buildPhase1(ctx(s, { tailSide })), tailSide)
      expect(waves.length).toBeGreaterThan(0)
      for (const { spec } of waves) {
        expect(Math.sign(spec.origin.x)).toBe(tailSide)
        expect(Math.abs(spec.origin.x)).toBeGreaterThan(R)
        expect(Math.abs(spec.origin.y)).toBeLessThan(R * 0.2)
        expect(insideOctagon(spec.origin, R)).toBe(false)
      }
      const angles = waves
        .slice(0, 3)
        .map((e) => angleToCenter(e.spec.origin, e.spec.dir))
        .sort((a, b) => a - b)
      expect(angles[0]).toBeLessThan(-20)
      expect(angles[2]).toBeGreaterThan(20)
      for (const { spec } of waves) expect(missDistance(spec.origin, spec.dir)).toBeLessThanOrEqual(FAN_AIM_RATIO * R + 1e-6)
    }
  })

  it('suit le nombre, le délai et l\'intervalle réglés', () => {
    const plan = buildPhase1(ctx({ ...s, tailSlamCount: 3, tailSlamDelay: 1, tailSlamInterval: 2.5 }))
    expect(plan.tailSlams).toEqual([6, 8.5, 11])
    expect(fromTip(plan, -1)).toHaveLength(9)
    const none = buildPhase1(ctx({ ...s, tailSlamCount: 0 }))
    expect(none.tailSlams).toEqual([])
    expect(fromTip(none, -1)).toHaveLength(0)
  })
})

describe('Phase 1 : soaks de la queue', () => {
  const soakEvents = (plan: ReturnType<typeof buildPhase1>) =>
    plan.events.flatMap((e) => (e.kind === 'soak' ? [e] : []))

  it('place deux soaks au bord, de chaque côté de la queue, après le canalisé', () => {
    for (const tailSide of [-1, 1] as const) {
      const s = { castTime: 5, channelTime: 12, soakDelay: 2, soakRadius: 5 }
      const [event, ...rest] = soakEvents(buildPhase1(ctx(s, { tailSide })))
      expect(rest).toHaveLength(0)
      expect(event?.at).toBe(19)
      const left = event!.soaks.find((sk) => sk.side === 'left')!
      const right = event!.soaks.find((sk) => sk.side === 'right')!
      for (const sk of [left, right]) {
        expect(Math.sign(sk.pos.x)).toBe(tailSide)
        expect(Math.abs(sk.pos.x)).toBeGreaterThan(R * 0.75)
        expect(insideOctagon(sk.pos, R - sk.radius * 0.6)).toBe(true)
      }
      // Face à la queue à l'ouest, la gauche est au sud (y plus grand) ; à l'est, c'est l'inverse.
      expect(Math.sign(left.pos.y - right.pos.y)).toBe(-tailSide)
    }
  })

  it('attribue le soak choisi, ou les deux au choix', () => {
    const assigned = (soakTarget: Settings['soakTarget']) =>
      soakEvents(buildPhase1(ctx({ soakTarget })))[0]!.soaks.map((sk) => [sk.side, sk.assigned])
    expect(assigned('any')).toEqual([['left', true], ['right', true]])
    expect(assigned('left')).toEqual([['left', true], ['right', false]])
    expect(assigned('right')).toEqual([['left', false], ['right', true]])
  })

  it('ne pose pas de soak sans la queue ou si les soaks sont désactivés', () => {
    expect(soakEvents(buildPhase1(ctx({ tailEnabled: false })))).toHaveLength(0)
    expect(soakEvents(buildPhase1(ctx({ soakEnabled: false })))).toHaveLength(0)
  })
})

describe('Phase 3 : murs avec trous', () => {
  it('déplace les trous d’une distance faisable à pied', () => {
    const settings: Partial<Settings> = { wallCount: 8, wallInterval: 1.5, moveSpeed: 6.4, gapWidth: 6 }
    const plan = buildPhase3Gaps(ctx(settings))
    const centers = plan.events.flatMap((e) =>
      e.kind === 'wave' ? e.spec.gaps.map((g) => (g.from + g.to) / 2) : [],
    )
    expect(centers).toHaveLength(8)
    const maxShift = 6.4 * 1.5 * 0.7
    for (let i = 1; i < centers.length; i++) {
      expect(Math.abs((centers[i] ?? 0) - (centers[i - 1] ?? 0))).toBeLessThanOrEqual(maxShift + 1e-9)
    }
    for (const c of centers) expect(Math.abs(c)).toBeLessThanOrEqual(DEFAULT_SETTINGS.arenaRadius * 0.65)
  })
})

describe('Phase 1 : vagues pendant les soaks', () => {
  // Canalisé 5 → 17 s, soaks à 19 s.
  const s = { tailEnabled: true, soakEnabled: true, castTime: 5, channelTime: 12, soakDelay: 2, tailSlamCount: 0 }
  const soakEvent = (plan: ReturnType<typeof buildPhase1>) => plan.events.find((e) => e.kind === 'soak')!

  it('relance les spawns 1 → 2 → 3 pendant les soaks, aux mêmes points', () => {
    const plan = buildPhase1(ctx({ ...s, soakWavesDelay: 3, soakWavesInterval: 3 }))
    expect(soakEvent(plan).at).toBe(19)
    expect(plan.spawnGroups).toEqual([
      { group: 1, at: 7 },
      { group: 2, at: 11 },
      { group: 3, at: 15 },
      { group: 1, at: 22 },
      { group: 2, at: 25 },
      { group: 3, at: 28 },
    ])
    const tail = waveEvents(plan, 'tail')
    expect(tail).toHaveLength(2 * 18)
    const origins = (at: number) => new Set(tail.filter((e) => e.at === at).map((e) => angleOf(e.spec.origin)))
    expect(origins(22)).toEqual(origins(7))
    expect(origins(25)).toEqual(origins(11))
    expect(origins(28)).toEqual(origins(15))
    // Toutes ces vagues partent pendant que les soaks sont posés.
    const duringSoak = tail.filter((e) => e.at > soakEvent(plan).at)
    expect(duringSoak).toHaveLength(18)
  })

  it("n'en lance pas si l'option ou les soaks sont désactivés", () => {
    expect(waveEvents(buildPhase1(ctx({ ...s, soakWavesEnabled: false })), 'tail')).toHaveLength(18)
    expect(waveEvents(buildPhase1(ctx({ ...s, soakEnabled: false })), 'tail')).toHaveLength(18)
  })
})
