import { describe, expect, it } from 'vitest'
import { Game, PLAYER_RADIUS } from '../engine'
import { circleHitsWave, insideOctagon, vec } from '../geometry'
import { dangerWindow, hitOnTheWay, NPC_MAX, NPC_SPACING, threatOf } from '../npcs'
import { cloneSettings, DEFAULT_SETTINGS, mergeSettings, type Settings } from '../settings'
import type { Vec } from '../types'

function seeded(seed: number) {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647
}

function makeGame(patch: Partial<Settings> = {}, seed = 7919) {
  const game = new Game({ ...cloneSettings(DEFAULT_SETTINGS), ...patch }, seeded(seed))
  game.start()
  return game
}

const gap = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y)

/** Joue `seconds` secondes et relève les écarts entre personnages et les sorties de plateforme. */
function watch(game: Game, seconds: number, move?: (t: number) => void) {
  let between = Infinity
  let toPlayer = Infinity
  let outside = 0
  let casts = 0
  let casting = false
  for (let i = 0; i < seconds * 60; i++) {
    move?.(i / 60)
    game.step(1 / 60)
    if (game.cast && !casting) casts++
    casting = game.cast !== null
    game.npcs.forEach((a, k) => {
      toPlayer = Math.min(toPlayer, gap(a.pos, game.player.pos))
      if (!insideOctagon(a.pos, game.arenaRadius - PLAYER_RADIUS + 0.01)) outside++
      for (const b of game.npcs.slice(k + 1)) between = Math.min(between, gap(a.pos, b.pos))
    })
  }
  return { between, toPlayer, outside, casts }
}

describe('prévision des vagues', () => {
  // Un cast de la phase 1 a de tout : demi-vagues en escalier et éventails courbés, dans tous les sens.
  const game = makeGame({ npcCount: 0 })
  while (!game.cast) game.step(1 / 60)
  const specs = game.cast.pending.flatMap((e) => (e.kind === 'wave' ? [e.spec] : []))
  const rng = seeded(42)
  const somewhere = () => vec((rng() - 0.5) * 70, (rng() - 0.5) * 70)
  const touches = (spec: (typeof specs)[number], p: Vec, r: number, t: number) => {
    const travel = spec.speed * t
    if (travel < 0 || travel > spec.maxTravel) return false
    const center = vec(spec.origin.x + spec.dir.x * travel, spec.origin.y + spec.dir.y * travel)
    return circleHitsWave(p, r, { ...spec, center })
  }

  it('annonce le passage sur un point immobile, comme les collisions du moteur', () => {
    let hits = 0
    for (const spec of specs) {
      for (let k = 0; k < 20; k++) {
        const p = somewhere()
        const w = dangerWindow(threatOf(spec, 0), p, 0.5)
        for (let t = 0; t < 8; t += 0.05) {
          const hit = touches(spec, p, 0.5, t)
          if (hit) hits++
          // Hors des bords de l'intervalle, où un pas d'arrondi suffit à changer la réponse.
          if (w && Math.min(Math.abs(t - w.from), Math.abs(t - w.to)) < 0.01) continue
          expect(hit).toBe(w !== null && t > w.from && t < w.to)
        }
      }
    }
    expect(hits).toBeGreaterThan(100)
  })

  it('annonce le premier contact sur un trajet, comme les collisions du moteur', () => {
    let hits = 0
    for (const spec of specs) {
      const threats = [threatOf(spec, 0)]
      for (let k = 0; k < 40; k++) {
        const from = somewhere()
        const to = somewhere()
        const start = rng() * 4
        const end = gap(from, to) / 6.4
        const at = (tau: number) => vec(from.x + ((to.x - from.x) * tau) / end, from.y + ((to.y - from.y) * tau) / end)
        let first = Infinity
        for (let tau = 0; tau <= end && first === Infinity; tau += 0.005) if (touches(spec, at(tau), 0.5, start + tau)) first = tau
        const said = hitOnTheWay(threats, from, to, start, 6.4, 0.5)
        if (first === Infinity) {
          // Un contact annoncé que l'échantillonnage n'a pas vu ne peut être qu'un frôlement.
          if (said !== Infinity) expect(touches(spec, at(said), 0.55, start + said)).toBe(true)
          continue
        }
        hits++
        if (said === Infinity) expect(touches(spec, at(first), 0.45, start + first)).toBe(false)
        else expect(Math.abs(said - first)).toBeLessThan(0.03)
      }
    }
    expect(hits).toBeGreaterThan(50)
  })
})

describe('autres joueurs', () => {
  it('sont 7 par défaut, au repos sans se toucher', () => {
    const game = makeGame()
    expect(game.npcs).toHaveLength(7)
    expect(watch(game, 0.1).between).toBeGreaterThanOrEqual(2)
  })

  it('ne se touchent jamais, ne touchent pas le joueur et restent sur la plateforme', () => {
    const seen = watch(makeGame(), 60)
    // Un personnage fait 2 m de large.
    expect(seen.between).toBeGreaterThan(2)
    expect(seen.toPlayer).toBeGreaterThan(2)
    expect(seen.outside).toBe(0)
  }, 20_000)

  it('ne se touchent pas non plus quand la salle est pleine et que le joueur leur fonce dessus', () => {
    const game = makeGame({ npcCount: NPC_MAX, arenaRadius: 25 })
    const seen = watch(game, 40, (t) => {
      game.input.up = Math.floor(t) % 4 === 0
      game.input.right = Math.floor(t) % 4 === 1
      game.input.down = Math.floor(t) % 4 === 2
      game.input.left = Math.floor(t) % 4 === 3
    })
    expect(seen.between).toBeGreaterThan(2)
    expect(seen.toPlayer).toBeGreaterThan(2)
    expect(seen.outside).toBe(0)
  }, 30_000)

  it('évitent les vagues : bien moins touchés que des joueurs immobiles', () => {
    let hits = 0
    let casts = 0
    for (const seed of [7919, 15838, 23757]) {
      const game = makeGame({}, seed)
      casts += watch(game, 60).casts
      hits += game.npcHits
    }
    const perCast = hits / casts / 7
    // Environ 0,16 en moyenne sur 180 casts. Sans bouger, on en prend plus de 6.
    expect(perCast).toBeLessThan(0.6)
  }, 40_000)

  it('vont dans les soaks', () => {
    const game = makeGame()
    let best = 0
    for (let i = 0; i < 60 * 40; i++) {
      game.step(1 / 60)
      const inside = game.npcs.filter((n) => game.soaks.some((sk) => gap(n.pos, sk.pos) <= sk.radius)).length
      best = Math.max(best, inside)
    }
    expect(best).toBeGreaterThanOrEqual(5)
  }, 20_000)

  it('ne changent rien à la partie du joueur : mêmes vagues, mêmes statistiques', () => {
    const alone = makeGame({ npcCount: 0 })
    const raid = makeGame()
    watch(alone, 30)
    watch(raid, 30)
    expect(raid.stats).toEqual(alone.stats)
    expect(raid.waves.map((w) => [w.origin, w.dir])).toEqual(alone.waves.map((w) => [w.origin, w.dir]))
  }, 20_000)

  it('changent de nombre en cours de partie, sans déplacer ceux qui restent', () => {
    const game = makeGame()
    watch(game, 8)
    const before = game.npcs.slice(0, 3).map((n) => ({ ...n.pos }))
    game.setSettings({ ...game.settings, npcCount: 3 })
    expect(game.npcs.map((n) => n.pos)).toEqual(before)
    game.setSettings({ ...game.settings, npcCount: 12 })
    expect(game.npcs).toHaveLength(12)
    expect(watch(game, 5).between).toBeGreaterThan(2)
    game.setSettings({ ...game.settings, npcCount: 0 })
    expect(game.npcs).toHaveLength(0)
  })

  it('gardent un nombre valide même si la sauvegarde est abîmée', () => {
    expect(mergeSettings({ npcCount: 50 }).npcCount).toBe(NPC_MAX)
    expect(mergeSettings({ npcCount: -2 }).npcCount).toBe(0)
    expect(mergeSettings({ npcCount: 3.4 }).npcCount).toBe(3)
    expect(NPC_SPACING).toBeGreaterThan(2)
  })
})
