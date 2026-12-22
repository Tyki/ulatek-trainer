<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { useSettingsStore } from '@/stores/settings'
import { Game, idleInput } from '@/game/engine'
import { computeView, playerIconRadius, Renderer, screenToWorld, type View } from '@/game/renderer'
import { mouseCode, MOVE_KEYS } from '@/game/keys'
import { add, clamp, groundForward, scale } from '@/game/geometry'
import { CAMERA_PITCH_RANGE, PATTERNS } from '@/game/settings'
import type { Vec } from '@/game/types'
// Types seulement : Three.js n'est chargé qu'à l'activation de la vue 3D.
import type { Renderer3D } from '@/game/renderer3d'
import type { CameraOptions } from '@/game/camera3d'
import CastBar from './CastBar.vue'
import BlinkButton from './BlinkButton.vue'
import StatsPanel from './StatsPanel.vue'
import QteBar from './QteBar.vue'

const store = useSettingsStore()
const container = ref<HTMLDivElement | null>(null)
const canvas = ref<HTMLCanvasElement | null>(null)
/** Canvas WebGL de la vue 3D, sous le canvas 2D qui garde les textes et reçoit la souris */
const glCanvas = ref<HTMLCanvasElement | null>(null)

const game = new Game(store.settings)
const hud = shallowRef(game.hud())
const qteAnchor = ref<HTMLDivElement | null>(null)
/** Position écran de la rotation du niveau 2 (centre haut du bloc) */
const qteAt = shallowRef({ x: 0, y: 0 })

let renderer: Renderer | null = null
let ctx2d: CanvasRenderingContext2D | null = null
let scene3d: Renderer3D | null = null
/** Invalide un chargement de la vue 3D encore en cours quand on la désactive entre-temps */
let scene3dToken = 0
/** Dernière position de la souris sur le canvas : en vue 3D qui suit le personnage, le point visé bouge avec la caméra. */
let mouse: { x: number; y: number } | null = null

/** Clic droit maintenu en vue 3D : la souris tourne la caméra, et le personnage avec, comme en jeu. */
let mouselook = false
/** Inclinaison pendant le clic droit ; enregistrée dans les réglages au relâchement seulement. */
let lookPitch: number | null = null
/** Après un clic droit, le personnage garde l'axe de la caméra jusqu'au prochain mouvement de souris. */
let faceCamera = false
/** Rotation de la caméra, en degrés par pixel de souris */
const LOOK_SPEED = 0.3
let view: View = computeView(800, 600, game.arenaRadius)
let raf = 0
let last = 0
let observer: ResizeObserver | null = null

const patternLabel = computed(() => PATTERNS.find((p) => p.id === hud.value.pattern)?.label ?? '')

watch(
  () => store.settings,
  (s) => game.setSettings(s),
  { deep: true },
)

function resize() {
  const el = container.value
  const cv = canvas.value
  if (!el || !cv) return
  const dpr = window.devicePixelRatio || 1
  const w = el.clientWidth
  const h = el.clientHeight
  cv.width = Math.round(w * dpr)
  cv.height = Math.round(h * dpr)
  cv.style.width = `${w}px`
  cv.style.height = `${h}px`
  cv.getContext('2d')?.setTransform(dpr, 0, 0, dpr, 0, 0)
  scene3d?.setSize(w, h, dpr)
}

function toWorld(x: number, y: number): Vec {
  return scene3d ? scene3d.toGround(x, y) : screenToWorld(view, x, y)
}

function cameraOptions(): CameraOptions {
  const s = store.settings
  return { yaw: store.cameraYaw, pitch: lookPitch ?? s.cameraPitch, distance: s.cameraDistance }
}

function frame(now: number) {
  const dt = last ? (now - last) / 1000 : 0
  last = now
  game.moveYaw = scene3d ? store.cameraYaw : 0
  // Personnage tourné dans l'axe de la caméra : on vise un point loin devant elle.
  if (scene3d && faceCamera) game.aim = add(game.player.pos, scale(groundForward(store.cameraYaw), 500))
  else if (mouse) game.aim = toWorld(mouse.x, mouse.y)
  game.step(dt)
  const el = container.value
  if (el) view = computeView(el.clientWidth, el.clientHeight, game.arenaRadius)
  if (scene3d) scene3d.draw(game, now / 1000, ctx2d, cameraOptions())
  else renderer?.draw(game, view, now / 1000)
  hud.value = game.hud()
  if (hud.value.qte) qteAt.value = placeQte()
  raf = requestAnimationFrame(frame)
}

/** Sous le personnage, ou au-dessus quand il n'y a plus la place en bas de l'arène. */
function placeQte(): { x: number; y: number } {
  const w = qteAnchor.value?.offsetWidth ?? 0
  const h = qteAnchor.value?.offsetHeight ?? 0
  let px: number
  let below: number
  let above: number
  if (scene3d) {
    const anchor = scene3d.playerAnchor(game)
    px = anchor.x
    below = anchor.below
    above = anchor.above - h
  } else {
    const p = game.player.pos
    px = view.cx + p.x * view.scale
    const py = view.cy + p.y * view.scale
    // Rayon du personnage dessiné (2 m de large), plus de quoi laisser passer sa flèche d'orientation.
    const gap = playerIconRadius(view) + 10
    below = py + gap
    above = py - gap - h
  }
  const x = Math.min(Math.max(px, w / 2 + 4), view.width - w / 2 - 4)
  return { x, y: below + h > view.height - 6 ? above : below }
}

// ------------------------------------------------------------------ vue 3D

async function enable3d() {
  const token = ++scene3dToken
  store.cameraYaw = 0
  try {
    const { Renderer3D } = await import('@/game/renderer3d')
    await nextTick()
    if (token !== scene3dToken || scene3d || !glCanvas.value) return
    scene3d = new Renderer3D(glCanvas.value)
  } catch (err) {
    console.error('Vue 3D indisponible (WebGL désactivé ?)', err)
    if (token === scene3dToken) store.settings.view3d = false
    return
  }
  resize()
}

function disable3d() {
  stopMouselook()
  faceCamera = false
  scene3dToken++
  scene3d?.dispose()
  scene3d = null
}

watch(
  () => store.settings.view3d,
  (on) => (on ? void enable3d() : disable3d()),
)

// ------------------------------------------------------------------ entrées

function isTextInput(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true
  if (target instanceof HTMLInputElement) return !['range', 'checkbox', 'radio', 'button'].includes(target.type)
  return false
}

function onKeyDown(e: KeyboardEvent) {
  if (store.capturingKey || isTextInput(e.target)) return
  const running = game.status === 'running'

  if (store.settings.mage.enabled && e.code === store.settings.mage.keyCode) {
    if (!e.repeat) game.tryBlink()
    if (running) e.preventDefault()
    return
  }
  // Saut (Espace), sauf si le Blink est relié à cette touche.
  if (e.code === 'Space') {
    game.input.jump = true
    if (running) e.preventDefault()
    return
  }
  const dir = MOVE_KEYS[e.code]
  if (dir) {
    game.input[dir] = true
    if (running) e.preventDefault()
    return
  }
  // Niveau 2 : touches de la rotation (une touche maintenue ne compte qu'une fois).
  if (!e.repeat && game.pressQteKey(e.code)) {
    e.preventDefault()
    return
  }
  if (e.code === 'Escape' || e.code === 'KeyP') {
    game.togglePause()
    return
  }
  if (e.code === 'Enter' || e.code === 'NumpadEnter') {
    if (game.status !== 'running') {
      game.start()
      e.preventDefault()
    }
  }
}

function onKeyUp(e: KeyboardEvent) {
  if (e.code === 'Space') game.input.jump = false
  const dir = MOVE_KEYS[e.code]
  if (dir) game.input[dir] = false
}

function onWindowBlur() {
  stopMouselook()
  game.input = idleInput()
  if (game.status === 'running') game.togglePause()
}

function onMouseMove(e: MouseEvent) {
  if (mouselook) return
  // Après un clic droit, le curseur ne reprend l'orientation que s'il bouge vraiment.
  if (faceCamera && e.movementX === 0 && e.movementY === 0) return
  faceCamera = false
  mouse = { x: e.offsetX, y: e.offsetY }
  game.aim = toWorld(mouse.x, mouse.y)
}

/** Le Blink relié au clic droit garde la priorité sur la caméra. */
function blinkOnRightClick(): boolean {
  const mage = store.settings.mage
  return mage.enabled && mage.keyCode === mouseCode(2)
}

function onCanvasMouseDown(e: MouseEvent) {
  // Rend le focus au jeu (un curseur de réglage garderait sinon les flèches du clavier).
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  if (e.button === 0 && game.status !== 'running') game.start()
  if (e.button === 2 && scene3d && !blinkOnRightClick()) startMouselook()
}

function startMouselook() {
  mouselook = true
  faceCamera = true
  lookPitch = store.settings.cameraPitch
  // Curseur caché et rotation sans limite. Si le navigateur refuse, la rotation marche quand même.
  canvas.value?.requestPointerLock()?.catch(() => {})
}

function stopMouselook() {
  if (!mouselook) return
  mouselook = false
  if (lookPitch !== null) store.settings.cameraPitch = Math.round(lookPitch)
  lookPitch = null
  if (document.pointerLockElement) document.exitPointerLock()
}

/** Comme en jeu : souris à droite, la caméra tourne à droite ; souris vers soi, elle plonge. */
function onWindowMouseMove(e: MouseEvent) {
  if (!mouselook) return
  const yaw = store.cameraYaw - (e.movementX * LOOK_SPEED * Math.PI) / 180
  store.cameraYaw = Math.atan2(Math.sin(yaw), Math.cos(yaw))
  const pitch = (lookPitch ?? store.settings.cameraPitch) + e.movementY * LOOK_SPEED
  lookPitch = clamp(pitch, CAMERA_PITCH_RANGE.min, CAMERA_PITCH_RANGE.max)
}

function onWindowMouseDown(e: MouseEvent) {
  if (store.capturingKey || e.button === 0) return
  if (mouseCode(e.button) === store.settings.mage.keyCode && game.status === 'running') {
    e.preventDefault()
    game.tryBlink()
  }
}

function onWindowMouseUp(e: MouseEvent) {
  if (e.button === 2) stopMouselook()
  // Empêche les boutons latéraux de déclencher "page précédente/suivante" s'ils servent au Blink.
  if ((e.button === 3 || e.button === 4) && mouseCode(e.button) === store.settings.mage.keyCode) {
    e.preventDefault()
  }
}

function start() {
  game.start()
}

function restart() {
  game.reset()
  game.start()
}

function reset() {
  game.reset()
}

onMounted(() => {
  ctx2d = canvas.value?.getContext('2d') ?? null
  if (ctx2d) renderer = new Renderer(ctx2d)
  resize()
  if (store.settings.view3d) void enable3d()
  observer = new ResizeObserver(resize)
  if (container.value) observer.observe(container.value)
  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('keyup', onKeyUp)
  window.addEventListener('blur', onWindowBlur)
  window.addEventListener('mousedown', onWindowMouseDown)
  window.addEventListener('mouseup', onWindowMouseUp)
  window.addEventListener('mousemove', onWindowMouseMove)
  raf = requestAnimationFrame(frame)
})

onBeforeUnmount(() => {
  cancelAnimationFrame(raf)
  disable3d()
  observer?.disconnect()
  window.removeEventListener('keydown', onKeyDown)
  window.removeEventListener('keyup', onKeyUp)
  window.removeEventListener('blur', onWindowBlur)
  window.removeEventListener('mousedown', onWindowMouseDown)
  window.removeEventListener('mouseup', onWindowMouseUp)
  window.removeEventListener('mousemove', onWindowMouseMove)
})
</script>

<template>
  <div ref="container" class="arena">
    <canvas v-if="store.settings.view3d" ref="glCanvas" class="arena__gl" />
    <canvas
      ref="canvas"
      class="arena__canvas"
      @mousemove="onMouseMove"
      @mousedown="onCanvasMouseDown"
      @contextmenu.prevent
    />

    <div
      v-if="hud.qte"
      ref="qteAnchor"
      class="qte-anchor"
      :style="{ transform: `translate(calc(${qteAt.x}px - 50%), ${qteAt.y}px)` }"
    >
      <QteBar :qte="hud.qte" />
    </div>

    <div class="hud hud--top-left">
      <div class="hud__mode">{{ patternLabel }}</div>
      <StatsPanel :stats="hud.stats" />
    </div>

    <div class="hud hud--top-right">
      <button type="button" class="btn btn--ghost" @click="game.togglePause()" :disabled="hud.status === 'idle' || hud.status === 'dead'">
        {{ hud.status === 'paused' ? 'Reprendre' : 'Pause' }}
      </button>
      <button type="button" class="btn btn--ghost" @click="reset">Réinitialiser</button>
    </div>

    <div class="hud hud--boss">
      <div class="boss-frame">Ula'tek</div>
      <CastBar
        v-if="hud.cast"
        :name="hud.cast.name"
        :progress="hud.cast.progress"
        :remaining="hud.cast.remaining"
        :channel="hud.cast.channel"
      />
    </div>

    <div class="hud hud--bottom">
      <div v-if="hud.stacks.count > 0" class="debuff" title="Caustic Waves : DoT cumulable">
        <span class="debuff__icon">☣</span>
        <span class="debuff__count">{{ hud.stacks.count }}</span>
        <span class="debuff__time">{{ Math.ceil(hud.stacks.remaining) }}s</span>
      </div>
      <BlinkButton v-if="hud.blink.enabled" :blink="hud.blink" :spell="store.settings.mage.spell" />
    </div>

    <div v-if="hud.status !== 'running'" class="overlay">
      <div class="overlay__card">
        <template v-if="hud.status === 'idle'">
          <h2>Caustic Waves : entraînement</h2>
          <p class="overlay__keys">
            <kbd>Z</kbd><kbd>Q</kbd><kbd>S</kbd><kbd>D</kbd> / <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> ou
            flèches pour se déplacer · <kbd>Espace</kbd> pour sauter · souris pour s'orienter
            <template v-if="store.settings.view3d">· clic droit maintenu pour tourner la caméra</template>
            <template v-if="store.settings.mage.enabled">
              · <kbd>{{ store.settings.mage.keyLabel }}</kbd> pour {{ store.settings.mage.spell === 'shimmer' ? 'Shimmer' : 'Blink' }}
            </template>
            <template v-if="store.settings.qteEnabled">
              · <span class="nowrap"><kbd>1</kbd> à <kbd>5</kbd></span>
              <template v-if="store.settings.qteKeys === 'mixed'"> + lettres</template> : rotation du niveau 2
            </template>
            · <kbd>Échap</kbd> pause
          </p>
          <button type="button" class="btn btn--primary" @click="start">Démarrer (Entrée)</button>
        </template>
        <template v-else-if="hud.status === 'paused'">
          <h2>Pause</h2>
          <button type="button" class="btn btn--primary" @click="start">Reprendre (Échap)</button>
        </template>
        <template v-else>
          <h2 class="overlay__dead">Tu es mort</h2>
          <p>
            Touché par Caustic Waves après {{ Math.floor(hud.stats.elapsed) }} s,
            {{ hud.stats.cleanCasts }} cast(s) esquivé(s).
            <template v-if="store.settings.qteEnabled">
              Rotation : {{ hud.stats.qteDone }} / {{ hud.stats.qteDone + hud.stats.qteMissed }} séquence(s).
            </template>
          </p>
          <button type="button" class="btn btn--primary" @click="restart">Rejouer (Entrée)</button>
        </template>
      </div>
    </div>
  </div>
</template>

<style scoped>
.arena {
  position: relative;
  width: 100%;
  height: 100%;
  min-height: 420px;
  overflow: hidden;
  border-radius: 12px;
  background: #040d09;
  box-shadow: inset 0 0 0 1px rgba(232, 210, 150, 0.12);
}

.arena__canvas {
  /* Positionné pour passer au-dessus du canvas 3D, et sous le HUD qui le suit dans le DOM. */
  position: relative;
  display: block;
  cursor: crosshair;
}

.arena__gl {
  position: absolute;
  top: 0;
  left: 0;
  display: block;
}

/* Suit le personnage ; ne capte pas la souris (l'orientation se lit sur le canvas). */
.qte-anchor {
  position: absolute;
  top: 0;
  left: 0;
  pointer-events: none;
  will-change: transform;
}

.hud {
  position: absolute;
  pointer-events: none;
}

.hud > * {
  pointer-events: auto;
}

.hud--top-left {
  top: 12px;
  left: 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.hud__mode {
  font-family: var(--font-title);
  color: var(--gold);
  font-size: 0.95rem;
  text-shadow: 0 1px 2px #000;
}

.hud--top-right {
  top: 12px;
  right: 12px;
  display: flex;
  gap: 8px;
}

.hud--boss {
  top: 8px;
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
}

.boss-frame {
  font-family: var(--font-title);
  font-size: 1.05rem;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--gold);
  text-shadow: 0 1px 3px #000, 0 0 8px #000;
  pointer-events: none;
}

/* Coin bas-droit : le bas-centre est occupé par le spawn sud de la phase 1. */
.hud--bottom {
  bottom: 22px;
  right: 16px;
  display: flex;
  align-items: flex-end;
  gap: 16px;
}

.debuff {
  position: relative;
  width: 44px;
  height: 44px;
  border-radius: 6px;
  border: 2px solid #b33;
  background: radial-gradient(circle at 40% 35%, #9be35a, #2b5a1a);
  display: grid;
  place-items: center;
  box-shadow: 0 0 12px rgba(255, 60, 60, 0.4);
}

.debuff__icon {
  font-size: 1.4rem;
  color: #10230a;
}

.debuff__count {
  position: absolute;
  right: 3px;
  bottom: 1px;
  font-weight: 800;
  color: #fff;
  text-shadow: 0 0 3px #000, 0 0 3px #000;
}

.debuff__time {
  position: absolute;
  bottom: -18px;
  left: 0;
  right: 0;
  text-align: center;
  font-size: 0.75rem;
  color: #ffd36b;
}

.overlay {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  background: rgba(2, 8, 5, 0.55);
  backdrop-filter: blur(2px);
}

.overlay__card {
  max-width: 460px;
  padding: 24px 28px;
  border-radius: 12px;
  background: rgba(14, 22, 19, 0.94);
  border: 1px solid rgba(232, 210, 150, 0.25);
  text-align: center;
  box-shadow: 0 20px 50px rgba(0, 0, 0, 0.6);
}

.overlay__card h2 {
  margin: 0 0 10px;
  font-family: var(--font-title);
  color: var(--gold);
}

.overlay__dead {
  color: #ff6b6b !important;
}

.overlay__keys {
  line-height: 2;
  color: var(--text-muted);
}

.nowrap {
  white-space: nowrap;
}
</style>
