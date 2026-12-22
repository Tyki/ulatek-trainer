import { describe, expect, it } from 'vitest'
import { Game } from '../engine'
import { cloneSettings, DEFAULT_SETTINGS, MAGE_PRESETS, type Settings } from '../settings'
import { insideOctagon, vec } from '../geometry'

/** Les timings de ces tests sont calés sur des vagues à 11 m/s et 3 m d'épaisseur. */
const TIMING: Partial<Settings> = { waveCrossTime: 80 / 11, waveThickness: 3 }

function makeGame(patch: Partial<Settings>, magePatch: Partial<Settings['mage']> = {}, base = TIMING) {
  const settings = { ...cloneSettings(DEFAULT_SETTINGS), ...base, ...patch }
  settings.mage = { ...settings.mage, ...magePatch }
  // rng fixe : aile initiale à gauche, donc le premier cast lève l'aile droite.
  const game = new Game(settings, () => 0.1)
  game.start()
  return game
}

function run(game: Game, seconds: number) {
  for (let t = 0; t < seconds; t += 1 / 60) game.step(1 / 60)
}

describe('Caustic Waves, phase 1', () => {
  it("touche une seule fois un joueur immobile du côté de l'aile levée", () => {
    const game = makeGame({ tailEnabled: false, bossWaveCount: 1 })
    game.player.pos = vec(20, 0)
    run(game, 12)
    expect(game.stats.hits).toBe(1)
    expect(game.stats.casts).toBeGreaterThanOrEqual(1)
  })

  it("ne touche pas le joueur qui repasse derrière la première demi-vague", () => {
    const game = makeGame({ tailEnabled: false })
    game.player.pos = vec(-20, 0)
    // Cast à 1,5 s, demi-vague droite à 6,5 s (passée vers 11 s), gauche à 12,5 s.
    run(game, 12)
    expect(game.stats.hits).toBe(0)
    // La demi-vague droite est passée : on traverse avant que la gauche n'arrive.
    game.player.pos = vec(20, 0)
    run(game, 14)
    expect(game.stats.hits).toBe(0)
    expect(game.stats.cleanCasts).toBe(1)
  })

  it('touche forcément le joueur qui reste immobile', () => {
    const game = makeGame({ tailEnabled: false })
    game.player.pos = vec(-20, 0)
    run(game, 26)
    expect(game.stats.hits).toBe(1)
    expect(game.stats.cleanCasts).toBe(0)
  })

  it('un spawn n°1 touche le joueur placé devant lui', () => {
    // Queue à droite : le spawn n°1 sud-ouest tire vers la plateforme à 8,5 s (1,5 + 5 + 2).
    // À 23 m du spawn, la vague du milieu (±14° au plus) passe sur le joueur quel que soit son angle tiré.
    const game = makeGame({ tailEnabled: true, tailSide: 'right', tailSpawnDelay: 2 })
    game.player.pos = vec(-15, 15)
    run(game, 8.4)
    expect(game.stats.hits).toBe(0)
    run(game, 3)
    expect(game.stats.hits).toBe(1)
  })

  it('avec les réglages par défaut, une vague traverse toute la plateforme en 6 s', () => {
    // Demi-vague droite lancée à 6,5 s (1,5 + 5) depuis le bord nord : son croissant de tête, au bord,
    // passe le milieu de la plateforme ~3 s plus tard (les marches vers le centre suivent un peu après).
    const game = makeGame({ tailEnabled: false }, {}, {})
    game.player.pos = vec(38, 0)
    run(game, 9.3)
    expect(game.stats.hits).toBe(0)
    run(game, 0.6)
    expect(game.stats.hits).toBe(1)
  })

  it('affiche une incantation puis un canalisé', () => {
    const game = makeGame({ tailEnabled: false, castTime: 5, channelTime: 12 })
    run(game, 1.5 + 2)
    expect(game.hud().cast?.channel).toBe(false)
    run(game, 5)
    const hud = game.hud().cast
    expect(hud?.channel).toBe(true)
    expect(hud?.remaining).toBeGreaterThan(8)
  })

  it('arrête la partie au premier contact en mode hardcore', () => {
    const game = makeGame({ tailEnabled: false, bossWaveCount: 1, hardcore: true })
    game.player.pos = vec(20, 0)
    run(game, 12)
    expect(game.status).toBe('dead')
  })
})

describe('soaks de la queue', () => {
  function untilSoaks(game: Game) {
    let guard = 0
    while (game.soaks.length === 0 && guard++ < 60 * 40) game.step(1 / 60)
    expect(game.soaks).toHaveLength(2)
  }
  function untilResolved(game: Game) {
    let guard = 0
    while (game.soaks.length > 0 && guard++ < 60 * 20) game.step(1 / 60)
    expect(game.soaks).toHaveLength(0)
  }

  it('compte le soak réussi si on finit dedans', () => {
    const game = makeGame({ tailSide: 'left', soakTarget: 'any' })
    untilSoaks(game)
    expect(game.hud().cast?.name).toContain('Spectral Coils')
    game.player.pos = { ...game.soaks[0]!.pos }
    untilResolved(game)
    expect(game.stats.soaks).toBe(1)
    expect(game.stats.soaksMissed).toBe(0)
  })

  it('compte le soak manqué si on finit ailleurs', () => {
    const game = makeGame({ tailSide: 'left', soakTarget: 'any' })
    untilSoaks(game)
    game.player.pos = vec(30, 0)
    untilResolved(game)
    expect(game.stats.soaks).toBe(0)
    expect(game.stats.soaksMissed).toBe(1)
  })

  it("n'accepte que son propre soak quand un côté est choisi", () => {
    const game = makeGame({ tailSide: 'right', soakTarget: 'left' })
    untilSoaks(game)
    const other = game.soaks.find((sk) => sk.side === 'right')!
    game.player.pos = { ...other.pos }
    untilResolved(game)
    expect(game.stats.soaksMissed).toBe(1)
  })

  it('ne termine le cast qu’après la résolution des soaks', () => {
    const game = makeGame({ tailSide: 'left' })
    untilSoaks(game)
    expect(game.cast).not.toBeNull()
    untilResolved(game)
    run(game, 30)
    expect(game.stats.casts).toBeGreaterThanOrEqual(1)
    expect(game.stats.soaks + game.stats.soaksMissed).toBeGreaterThanOrEqual(1)
  })
})

describe('Blink', () => {
  const wallGame = () =>
    makeGame({ pattern: 'blinkWall', tailEnabled: false, blinkWallCount: 1 }, { enabled: true, ...MAGE_PRESETS.blink })

  it('traverse un mur plein si le timing est bon', () => {
    const game = wallGame()
    game.player.pos = vec(0, 10)
    game.aim = vec(0, -30)
    // On attend que le mur soit à ~7 m devant le joueur.
    let guard = 0
    while (!game.waves.some((w) => Game.waveShape(w).center.y >= 3) && guard++ < 2000) game.step(1 / 60)
    expect(game.tryBlink()).toBe(true)
    expect(game.player.pos.y).toBeCloseTo(10 - MAGE_PRESETS.blink.distance)
    run(game, 10)
    expect(game.stats.hits).toBe(0)
    expect(game.stats.blinkThroughs).toBe(1)
  })

  it('sans Blink, le mur plein touche forcément', () => {
    const game = wallGame()
    game.player.pos = vec(0, 10)
    run(game, 12)
    expect(game.stats.hits).toBe(1)
  })

  it('respecte le temps de recharge', () => {
    const game = makeGame({ timeBetweenCasts: 60 }, { enabled: true, charges: 1, cooldown: 15 })
    expect(game.tryBlink()).toBe(true)
    expect(game.tryBlink()).toBe(false)
    run(game, 14.5)
    expect(game.tryBlink()).toBe(false)
    run(game, 0.6)
    expect(game.tryBlink()).toBe(true)
  })

  it('gère les charges multiples (Shimmer)', () => {
    const game = makeGame({ timeBetweenCasts: 60 }, { enabled: true, ...MAGE_PRESETS.shimmer })
    expect(game.tryBlink()).toBe(true)
    expect(game.tryBlink()).toBe(true)
    expect(game.tryBlink()).toBe(false)
    run(game, 25.1)
    expect(game.blink.charges).toBe(1)
    run(game, 25)
    expect(game.blink.charges).toBe(2)
  })

  it("s'arrête au bord de la plateforme", () => {
    const game = makeGame({ timeBetweenCasts: 60 }, { enabled: true })
    game.player.pos = vec(0, -35)
    game.aim = vec(0, -100)
    game.step(1 / 60)
    game.tryBlink()
    expect(insideOctagon(game.player.pos, DEFAULT_SETTINGS.arenaRadius)).toBe(true)
    expect(game.player.pos.y).toBeCloseTo(-DEFAULT_SETTINGS.arenaRadius + 0.5)
  })

  it('ne fait rien si le mode mage est désactivé', () => {
    const game = makeGame({}, { enabled: false })
    expect(game.tryBlink()).toBe(false)
  })
})

describe('forme des vagues', () => {
  it('transmet la forme en croissants au rendu et aux collisions', () => {
    const game = makeGame({ tailEnabled: false })
    run(game, 7)
    const wave = game.waves[0]
    expect(wave).toBeDefined()
    const shape = Game.waveShape(wave!)
    expect(shape.bend).toBeGreaterThan(0)
    expect(shape.piece).toBeGreaterThan(0)
    expect(shape.step).not.toBe(0)
  })

  it("la demi-vague en escalier touche le bord de la plateforme avant le centre", () => {
    const firstHit = (x: number) => {
      const game = makeGame({ tailEnabled: false, bossWaveCount: 1 })
      game.player.pos = vec(x, 0)
      for (let i = 0; i < 60 * 15; i++) {
        game.step(1 / 60)
        if (game.stats.hits > 0) return game.time
      }
      return Infinity
    }
    const edge = firstHit(36)
    const center = firstHit(4)
    expect(edge).toBeLessThan(15)
    // 3 marches de 2,25 m (3/4 de l'épaisseur) à 11 m/s : ~0,6 s d'écart.
    expect(center - edge).toBeGreaterThan(0.45)
    expect(center - edge).toBeLessThan(0.8)
  })
})

describe('vue 3D : déplacement relatif à la caméra', () => {
  it('avance dans l’axe de la caméra, quel que soit son cap', () => {
    const game = makeGame({ tailEnabled: false })
    game.player.pos = vec(0, 0)
    // Caméra tournée d'un quart de tour vers la gauche : elle regarde l'ouest.
    game.moveYaw = Math.PI / 2
    game.input.up = true
    run(game, 1)
    expect(game.player.pos.x).toBeLessThan(-5)
    expect(Math.abs(game.player.pos.y)).toBeLessThan(1e-6)
  })

  it('clic droit + clic gauche : avance aussi dans l’axe de la caméra, sans doubler la vitesse', () => {
    const distance = (input: Partial<Game['input']>) => {
      const game = makeGame({ tailEnabled: false })
      game.player.pos = vec(0, 0)
      game.moveYaw = Math.PI / 2
      Object.assign(game.input, input)
      run(game, 1)
      return game.player.pos
    }
    const mouse = distance({ mouseRun: true })
    expect(mouse.x).toBeLessThan(-5)
    expect(Math.abs(mouse.y)).toBeLessThan(1e-6)
    expect(distance({ mouseRun: true, up: true }).x).toBeCloseTo(mouse.x, 6)
    expect(distance({ mouseRun: true, down: true }).x).toBeCloseTo(0, 6)
  })

  it('pas de changement en 2D (cap nul)', () => {
    const game = makeGame({ tailEnabled: false })
    game.player.pos = vec(0, 0)
    game.input.right = true
    run(game, 1)
    expect(game.player.pos.x).toBeGreaterThan(5)
    expect(Math.abs(game.player.pos.y)).toBeLessThan(1e-6)
  })

  it('le Blink « dans le sens du déplacement » suit aussi la caméra', () => {
    const game = makeGame({ tailEnabled: false }, { enabled: true, direction: 'movement' })
    game.moveYaw = -Math.PI / 2
    game.input.up = true
    const dir = game.blinkDirection()
    expect(dir.x).toBeCloseTo(1, 6)
    expect(dir.y).toBeCloseTo(0, 6)
  })
})

describe('saut (Espace)', () => {
  /** Saute une fois depuis le sol et mesure la hauteur atteinte et le temps passé en l'air. */
  function jumpOnce(game: Game) {
    game.input.jump = true
    run(game, 1 / 60)
    game.input.jump = false
    let top = 0
    let air = 1 / 60
    while (game.player.z > 0 && air < 3) {
      top = Math.max(top, game.player.z)
      run(game, 1 / 60)
      air += 1 / 60
    }
    return { top, air }
  }

  it('monte à environ 1,5 m et retombe en un peu plus de 0,8 s, comme en jeu', () => {
    const game = makeGame({ tailEnabled: false })
    const { top, air } = jumpOnce(game)
    expect(top).toBeGreaterThan(1.4)
    expect(top).toBeLessThan(1.6)
    expect(air).toBeGreaterThan(0.78)
    expect(air).toBeLessThan(0.88)
    expect(game.player.z).toBe(0)
  })

  it('garde sa direction jusqu’à l’atterrissage', () => {
    const game = makeGame({ tailEnabled: false })
    game.player.pos = vec(0, 0)
    game.input.right = true
    game.input.jump = true
    run(game, 0.1)
    game.input.jump = false
    // En l'air, on part à gauche : rien ne change avant de toucher le sol.
    game.input.right = false
    game.input.left = true
    const x = game.player.pos.x
    run(game, 0.3)
    expect(game.player.pos.x).toBeGreaterThan(x)
    run(game, 1.5)
    expect(game.player.pos.x).toBeLessThan(x)
  })

  it('ressaute tant qu’Espace est maintenue, sans double saut en l’air', () => {
    const game = makeGame({ tailEnabled: false })
    game.input.jump = true
    let landings = 0
    let wasUp = false
    let top = 0
    for (let t = 0; t < 2.6; t += 1 / 60) {
      run(game, 1 / 60)
      top = Math.max(top, game.player.z)
      if (wasUp && game.player.z === 0) landings++
      wasUp = game.player.z > 0
    }
    expect(landings).toBe(3)
    expect(top).toBeLessThan(1.6)
  })

  it('n’évite pas les vagues : la hitbox reste au sol', () => {
    const game = makeGame({ tailEnabled: false, bossWaveCount: 1 })
    game.player.pos = vec(20, 0)
    game.input.jump = true
    run(game, 12)
    expect(game.stats.hits).toBe(1)
  })
})
