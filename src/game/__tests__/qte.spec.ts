import { describe, expect, it } from 'vitest'
import { Game } from '../engine'
import { drawQteSequence, normalizeQteCode, QTE_GAP, qteKeyLabel, qtePool, qteTimeLimit } from '../qte'
import { cloneSettings, DEFAULT_SETTINGS, type Settings } from '../settings'
import { MOVE_KEYS } from '../keys'

/** Générateur pseudo-aléatoire reproductible (mulberry32). */
function seeded(seed: number): () => number {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function settingsWith(patch: Partial<Settings>, magePatch: Partial<Settings['mage']> = {}): Settings {
  const s = { ...cloneSettings(DEFAULT_SETTINGS), ...patch }
  s.mage = { ...s.mage, ...magePatch }
  return s
}

function makeGame(patch: Partial<Settings> = {}, seed = 1) {
  const game = new Game(settingsWith({ qteEnabled: true, ...patch }), seeded(seed))
  game.start()
  return game
}

function run(game: Game, seconds: number) {
  for (let t = 0; t < seconds; t += 1 / 60) game.step(1 / 60)
}

const expected = (game: Game) => game.qte.keys[game.qte.index] as string
const wrongKey = (game: Game) => qtePool(game.settings).find((code) => code !== expected(game)) as string

/** Tape la touche attendue, puis attend la fin du GCD. */
function typeNext(game: Game) {
  game.pressQteKey(expected(game))
  run(game, game.settings.qteGcd + 0.02)
}

describe('niveau 2 : touches de la rotation', () => {
  it('tire 1 à 5 par défaut, et 1 à 5 + lettres en mode mixte', () => {
    expect(qtePool(DEFAULT_SETTINGS).map(qteKeyLabel)).toEqual(['1', '2', '3', '4', '5'])
    expect(qtePool(settingsWith({ qteKeys: 'mixed' })).map(qteKeyLabel)).toEqual([
      '1', '2', '3', '4', '5', 'E', 'R', 'T', 'G', 'C', 'V',
    ])
  })

  it('ne tire ni une touche de déplacement, ni la pause, ni la touche du Blink', () => {
    const pool = qtePool(settingsWith({ qteKeys: 'mixed' }, { enabled: true, keyCode: 'KeyE' }))
    expect(pool).not.toContain('KeyE')
    for (const code of [...Object.keys(MOVE_KEYS), 'KeyP', 'Escape', 'Enter']) expect(pool).not.toContain(code)
    // Sans le mode mage, la touche du Blink est libre.
    expect(qtePool(settingsWith({ qteKeys: 'mixed' }, { enabled: false, keyCode: 'KeyE' }))).toContain('KeyE')
  })

  it('accepte le pavé numérique', () => {
    expect(normalizeQteCode('Numpad3')).toBe('Digit3')
    expect(normalizeQteCode('KeyR')).toBe('KeyR')
  })

  it("tire des séquences de la bonne longueur, sans deux fois la même touche d'affilée", () => {
    const pool = qtePool(DEFAULT_SETTINGS)
    const rng = seeded(42)
    for (let n = 0; n < 200; n++) {
      const keys = drawQteSequence(pool, 3, rng)
      expect(keys).toHaveLength(3)
      for (const [i, key] of keys.entries()) {
        expect(pool).toContain(key)
        if (i > 0) expect(key).not.toBe(keys[i - 1])
      }
    }
    // Même avec un tirage constant (tests), pas de doublon ni de boucle infinie.
    const fixed = drawQteSequence(pool, 4, () => 0)
    expect(fixed).toEqual(['Digit1', 'Digit2', 'Digit1', 'Digit2'])
  })
})

describe('niveau 2 : la rotation pendant le dodge', () => {
  it('est désactivé par défaut', () => {
    const game = new Game(cloneSettings(DEFAULT_SETTINGS), seeded(1))
    game.start()
    run(game, 1)
    expect(game.hud().qte).toBeNull()
    expect(game.pressQteKey('Digit1')).toBe(false)
    expect(game.stats.qteErrors).toBe(0)
  })

  it('affiche une séquence de 3 touches dès le début de l’entraînement, rien avant', () => {
    const idle = new Game(settingsWith({ qteEnabled: true }), seeded(1))
    idle.step(1)
    expect(idle.hud().qte).toBeNull()

    const game = makeGame()
    run(game, 0.1)
    const qte = game.hud().qte
    expect(qte?.keys.map((k) => k.state)).toEqual(['next', 'todo', 'todo'])
    expect(qte?.gcd).toBe(0)
    // 2 GCD de 1,5 s + 2 s de marge.
    expect(qteTimeLimit(DEFAULT_SETTINGS)).toBe(5)
    expect(qte?.remaining).toBeCloseTo(5 - 0.1, 1)
  })

  it('compte une séquence tapée dans l’ordre, au rythme du GCD, puis en tire une nouvelle', () => {
    const game = makeGame()
    run(game, 0.1)
    typeNext(game)
    typeNext(game)
    game.pressQteKey(expected(game))
    expect(game.stats.qteDone).toBe(1)
    expect(game.hud().qte?.result).toBe('done')
    expect(game.hud().qte?.keys.every((k) => k.state === 'done')).toBe(true)

    // Entre deux séquences, une touche ne compte pas.
    expect(game.pressQteKey('Digit1')).toBe(true)
    expect(game.stats.qteErrors).toBe(0)

    run(game, QTE_GAP + 0.05)
    expect(game.hud().qte?.result).toBeNull()
    expect(game.qte.index).toBe(0)
    expect(game.qte.keys).toHaveLength(3)
  })

  it('pendant le GCD, une touche pressée trop tôt ne fait rien', () => {
    const game = makeGame()
    run(game, 0.1)
    game.pressQteKey(expected(game))
    expect(game.hud().qte?.gcd).toBeCloseTo(1, 1)
    // Encore 1,5 s de GCD : hors de la spell queue window.
    expect(game.pressQteKey(expected(game))).toBe(true)
    expect(game.pressQteKey(wrongKey(game))).toBe(true)
    expect(game.qte.index).toBe(1)
    expect(game.stats.qteErrors).toBe(0)
    run(game, 0.75)
    expect(game.hud().qte?.gcd).toBeCloseTo(0.5, 1)
    run(game, 0.8)
    // Rien n'est parti à la fin du GCD.
    expect(game.qte.index).toBe(1)
    expect(game.hud().qte?.gcd).toBe(0)
    game.pressQteKey(expected(game))
    expect(game.qte.index).toBe(2)
  })

  it('une touche pressée dans les 0,4 dernières secondes du GCD part dès sa fin (spell queue)', () => {
    const game = makeGame()
    run(game, 0.1)
    game.pressQteKey(expected(game))
    run(game, 1.2)
    // La dernière touche pressée dans la fenêtre l'emporte.
    game.pressQteKey(wrongKey(game))
    game.pressQteKey(expected(game))
    expect(game.qte.index).toBe(1)
    run(game, 0.35)
    expect(game.qte.index).toBe(2)
    expect(game.stats.qteErrors).toBe(0)
    // Elle a relancé le GCD.
    expect(game.hud().qte?.gcd).toBeGreaterThan(0.9)
  })

  it('une mauvaise touche fait reprendre la séquence au début et coûte un GCD', () => {
    const game = makeGame({ qteMargin: 6 })
    run(game, 0.1)
    const keys = [...game.qte.keys]
    typeNext(game)
    game.pressQteKey(wrongKey(game))
    expect(game.qte.index).toBe(0)
    expect(game.qte.keys).toEqual(keys)
    expect(game.stats.qteErrors).toBe(1)
    expect(game.hud().qte?.error).toBe(true)
    // GCD déclenché par l'erreur : la bonne touche ne part pas tout de suite.
    game.pressQteKey(expected(game))
    expect(game.qte.index).toBe(0)
    run(game, 1.52)
    typeNext(game)
    typeNext(game)
    game.pressQteKey(expected(game))
    expect(game.stats.qteDone).toBe(1)
  })

  it('une séquence pas finie à temps est ratée', () => {
    const game = makeGame({ qteMargin: 0.5 })
    run(game, 0.1)
    typeNext(game)
    // 2 GCD + 0,5 s : il reste moins d'un GCD et demi pour 2 touches.
    run(game, 2)
    expect(game.stats.qteMissed).toBe(1)
    expect(game.hud().qte?.result).toBe('missed')
    run(game, QTE_GAP + 0.05)
    expect(game.hud().qte?.result).toBeNull()
  })

  it('le chrono de la séquence suivante démarre à la fin du GCD', () => {
    const game = makeGame()
    run(game, 0.1)
    typeNext(game)
    typeNext(game)
    const last = game.time
    game.pressQteKey(expected(game))
    run(game, QTE_GAP + 0.05)
    expect(game.qte.startedAt).toBeCloseTo(last + 1.5, 5)
    expect(game.qte.deadline - game.qte.startedAt).toBeCloseTo(5, 5)
    expect(game.hud().qte?.progress).toBe(1)
  })

  it('enfonce le bouton à chaque appui, même pendant le GCD, et prévient une fois par GCD', () => {
    const game = makeGame()
    run(game, 0.1)
    const [first, second] = game.qte.keys as [string, string]
    game.pressQteKey(first)
    expect(game.hud().qte?.keys[0]).toMatchObject({ code: first, pressed: true, state: 'done' })
    run(game, 0.2)
    expect(game.hud().qte?.keys[0]?.pressed).toBe(false)

    // Trop tôt : le bouton s'enfonce, rien ne part, « Pas encore prêt » une seule fois.
    const warnings = () => game.texts.filter((t) => t.text === 'Pas encore prêt').length
    game.pressQteKey(second)
    expect(game.hud().qte?.keys[1]).toMatchObject({ pressed: true, state: 'next' })
    expect(game.qte.index).toBe(1)
    expect(warnings()).toBe(1)
    game.pressQteKey(second)
    expect(warnings()).toBe(1)

    // Dans la spell queue window : mise en file, sans avertissement.
    run(game, 1.0)
    const before = game.texts.length
    game.pressQteKey(second)
    expect(game.texts.length).toBe(before)
    run(game, 0.4)
    expect(game.qte.index).toBe(2)
  })

  it('suit la durée du GCD réglée (hâte)', () => {
    const game = makeGame({ qteGcd: 0.75 })
    run(game, 0.1)
    expect(qteTimeLimit(game.settings)).toBe(3.5)
    game.pressQteKey(expected(game))
    run(game, 0.77)
    game.pressQteKey(expected(game))
    expect(game.qte.index).toBe(2)
  })

  it('ignore les touches hors rotation, et toute touche quand le jeu ne tourne pas', () => {
    const game = makeGame()
    run(game, 0.1)
    expect(game.pressQteKey('KeyW')).toBe(false)
    expect(game.pressQteKey('KeyE')).toBe(false) // lettres seulement en mode mixte
    expect(game.stats.qteErrors).toBe(0)

    game.togglePause()
    const remaining = game.hud().qte?.remaining
    expect(game.pressQteKey(expected(game))).toBe(false)
    run(game, 10)
    expect(game.hud().qte?.remaining).toBe(remaining)
    expect(game.stats.qteMissed).toBe(0)
  })

  it('suit le réglage en cours de partie, et repart de zéro à la réinitialisation', () => {
    const game = makeGame({ qteEnabled: false })
    run(game, 0.5)
    expect(game.hud().qte).toBeNull()

    game.setSettings(settingsWith({ qteEnabled: true, qteLength: 4, qteMargin: 4 }))
    run(game, 0.05)
    expect(game.hud().qte?.keys).toHaveLength(4)
    for (let i = 0; i < 3; i++) typeNext(game)
    game.pressQteKey(expected(game))
    expect(game.stats.qteDone).toBe(1)

    game.setSettings(settingsWith({ qteEnabled: false }))
    expect(game.hud().qte).toBeNull()
    expect(game.pressQteKey('Digit1')).toBe(false)

    game.reset()
    expect(game.stats.qteDone).toBe(0)
    expect(game.qte.keys).toEqual([])
    expect(game.gcd.until).toBe(-Infinity)
  })
})
