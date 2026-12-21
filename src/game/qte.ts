/**
 * Niveau 2 : une « rotation » à taper pendant qu'on esquive. Une séquence de touches au hasard
 * à presser dans l'ordre avant la fin du chrono, puis la suivante, tant que l'entraînement tourne.
 */
import type { Settings } from './settings'

/** Séquence réussie ou expirée : temps d'affichage du résultat avant la suivante. */
export const QTE_GAP = 0.4

/**
 * Spell queue window du jeu (400 ms par défaut) : une touche pressée juste avant la fin du GCD
 * part dès qu'il se termine. Plus tôt, elle ne fait rien.
 */
export const QTE_QUEUE_WINDOW = 0.4

/** Temps accordé pour une séquence : un GCD entre deux touches, plus la marge. */
export function qteTimeLimit(s: Pick<Settings, 'qteLength' | 'qteGcd' | 'qteMargin'>): number {
  return (Math.max(1, Math.round(s.qteLength)) - 1) * s.qteGcd + Math.max(0.5, s.qteMargin)
}

/** Barre d'action : 1 à 5 (KeyboardEvent.code, donc la même touche physique en AZERTY). */
const DIGITS = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5']

/**
 * Lettres autour de ZQSD / WASD qui portent la même lettre en AZERTY, QWERTY et QWERTZ.
 * Pas de A/Q/Z/W, dont la lettre change selon le clavier, ni de P (pause).
 */
const LETTERS = ['KeyE', 'KeyR', 'KeyT', 'KeyG', 'KeyC', 'KeyV']

/** Touches possibles. Celle du Blink en est retirée : elle sert déjà. */
export function qtePool(s: Pick<Settings, 'qteKeys' | 'mage'>): string[] {
  const base = s.qteKeys === 'mixed' ? [...DIGITS, ...LETTERS] : DIGITS
  return base.filter((code) => !(s.mage.enabled && code === s.mage.keyCode))
}

/** Le pavé numérique compte comme la rangée de chiffres. */
export function normalizeQteCode(code: string): string {
  const numpad = /^Numpad(\d)$/.exec(code)
  return numpad ? `Digit${numpad[1]}` : code
}

export function qteKeyLabel(code: string): string {
  return code.replace(/^Digit|^Key/, '')
}

/** Tire une séquence au hasard, sans deux fois la même touche d'affilée. */
export function drawQteSequence(pool: string[], length: number, rng: () => number): string[] {
  const keys: string[] = []
  for (let i = 0; i < length; i++) {
    const prev = keys[i - 1]
    const choices = pool.length > 1 ? pool.filter((code) => code !== prev) : pool
    const pick = choices[Math.min(choices.length - 1, Math.floor(rng() * choices.length))]
    if (pick) keys.push(pick)
  }
  return keys
}
