const MOUSE_LABELS: Record<number, string> = {
  1: 'Clic molette',
  2: 'Clic droit',
  3: 'Souris 4',
  4: 'Souris 5',
}

const CODE_LABELS: Record<string, string> = {
  Space: 'Espace',
  ShiftLeft: 'Maj G',
  ShiftRight: 'Maj D',
  ControlLeft: 'Ctrl G',
  ControlRight: 'Ctrl D',
  AltLeft: 'Alt',
  AltRight: 'Alt Gr',
  Tab: 'Tab',
  CapsLock: 'Verr. Maj',
  Backquote: '²',
}

export const mouseCode = (button: number) => `Mouse${button}`

export function mouseLabel(button: number): string {
  return MOUSE_LABELS[button] ?? `Souris ${button + 1}`
}

/** Libellé lisible d'une touche, selon la disposition du clavier (AZERTY affiche "A" pour KeyQ). */
export function keyLabel(e: KeyboardEvent): string {
  const known = CODE_LABELS[e.code]
  if (known) return known
  if (e.key.length === 1) return e.key.toUpperCase()
  return e.code.replace(/^Key|^Digit/, '')
}

/** Touches de déplacement, par position physique : ZQSD en AZERTY = WASD en QWERTY. */
export const MOVE_KEYS: Record<string, 'up' | 'down' | 'left' | 'right'> = {
  KeyW: 'up',
  KeyS: 'down',
  KeyA: 'left',
  KeyD: 'right',
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
}
