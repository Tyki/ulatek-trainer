import {
  add,
  circleHitsWave,
  clampToOctagon,
  length,
  normalize,
  rotate,
  scale,
  segmentCrossesWave,
  sub,
  vec,
  type WaveShape,
} from './geometry'
import { createNpc, moveNpc, npcHomes, NpcPlanner, separateNpcs, threatOf, type KnownWave, type Npc, type NpcWorld } from './npcs'
import { buildCast } from './patterns'
import {
  drawQteSequence,
  normalizeQteCode,
  QTE_GAP,
  QTE_QUEUE_WINDOW,
  qteKeyLabel,
  qtePool,
  qteTimeLimit,
} from './qte'
import { cloneSettings, YARD, type Settings } from './settings'
import type {
  BlinkTrail,
  CastPlan,
  FloatingText,
  GameStats,
  GameStatus,
  PlanEvent,
  Side,
  Soak,
  SoakSpec,
  Splash,
  Telegraph,
  Vec,
  Wave,
  WaveSpec,
} from './types'

export const PLAYER_RADIUS = 0.5
export const DEBUFF_DURATION = 10
/** Saut (barre d'espace), avec la physique de WoW : 7,96 yards/s vers le haut, gravité de 19,29 yards/s². */
export const JUMP_SPEED = 7.95554 * YARD
export const GRAVITY = 19.29110527 * YARD
const FIXED_STEP = 1 / 120
const FADE_TIME = 0.35

interface ActiveCast {
  id: number
  plan: CastPlan
  start: number
  pending: PlanEvent[]
  hits: number
}

export interface InputState {
  up: boolean
  down: boolean
  left: boolean
  right: boolean
  /** Barre d'espace maintenue : saute, puis ressaute à chaque atterrissage */
  jump: boolean
  /** Clic droit + clic gauche maintenus : avance, comme en jeu. À part de `up` : lâcher l'un n'arrête pas l'autre. */
  mouseRun: boolean
}

export interface PlayerState {
  pos: Vec
  facing: Vec
  lastMove: Vec
  /**
   * Hauteur des pieds pendant un saut (environ 1,5 m au plus haut, 0,83 s en l'air).
   * Seulement visuel : la hitbox reste au sol, sauter n'évite pas les vagues.
   */
  z: number
  /** Vitesse verticale, en m/s */
  vz: number
  /** Direction figée pendant le saut, comme en jeu (nulle = saut sur place) */
  airMove: Vec
}

export const newPlayer = (pos: Vec): PlayerState => ({
  pos,
  facing: vec(0, -1),
  lastMove: vec(0, -1),
  z: 0,
  vz: 0,
  airMove: vec(0, 0),
})

export const idleInput = (): InputState => ({
  up: false,
  down: false,
  left: false,
  right: false,
  jump: false,
  mouseRun: false,
})

/** Niveau 2 : séquence de touches en cours */
export interface QteState {
  /** Codes des touches (KeyboardEvent.code) ; vide tant qu'aucune séquence n'a été tirée */
  keys: string[]
  /** Prochaine touche à presser */
  index: number
  /** Début du chrono : quand la première touche devient disponible (fin du GCD en cours) */
  startedAt: number
  deadline: number
  /** Séquence terminée : réussie ou expirée (affichée jusqu'à nextAt) */
  result: 'done' | 'missed' | null
  nextAt: number
  /** Dernière mauvaise touche (secousse du HUD) */
  errorAt: number
}

/** Global cooldown de la rotation : il continue d'une séquence à l'autre. */
export interface GcdState {
  start: number
  until: number
  /** Touche pressée dans la spell queue window, lancée à la fin du GCD */
  queued: string | null
  /** « Pas encore prêt » déjà affiché pendant ce GCD */
  warned: boolean
}

const emptyGcd = (): GcdState => ({ start: -Infinity, until: -Infinity, queued: null, warned: false })

const emptyQte = (time = 0): QteState => ({
  keys: [],
  index: 0,
  startedAt: 0,
  deadline: Infinity,
  result: null,
  nextAt: time,
  errorAt: -Infinity,
})

export interface HudSnapshot {
  status: GameStatus
  /** progress : remplissage pendant l'incantation, puis vidage pendant le canalisé */
  cast: { name: string; progress: number; remaining: number; channel: boolean } | null
  blink: {
    enabled: boolean
    charges: number
    maxCharges: number
    /** Temps restant avant la prochaine charge (0 si pleine) */
    remaining: number
    cooldown: number
    keyLabel: string
  }
  stacks: { count: number; remaining: number }
  /** Niveau 2 (null si désactivé ou pas encore de séquence) */
  qte: {
    keys: { code: string; label: string; state: 'done' | 'next' | 'todo'; pressed: boolean }[]
    /** Part du temps restant, de 1 à 0 */
    progress: number
    remaining: number
    result: 'done' | 'missed' | null
    /** Mauvaise touche à l'instant */
    error: boolean
    /** Part du GCD restant, de 1 à 0 (0 = touche disponible) */
    gcd: number
  } | null
  stats: GameStats
  pattern: string
}

const emptyStats = (): GameStats => ({
  elapsed: 0,
  casts: 0,
  cleanCasts: 0,
  streak: 0,
  bestStreak: 0,
  hits: 0,
  blinks: 0,
  blinkThroughs: 0,
  soaks: 0,
  soaksMissed: 0,
  qteDone: 0,
  qteMissed: 0,
  qteErrors: 0,
})

export class Game {
  settings: Settings
  rng: () => number

  status: GameStatus = 'idle'
  time = 0
  private accumulator = 0

  player: PlayerState = newPlayer(vec(0, 0))
  input: InputState = idleInput()
  aim: Vec | null = null
  /**
   * Cap de la caméra 3D, en radians (0 = face à Ula'tek, positif = tournée vers la gauche).
   * Les touches suivent la caméra, comme en jeu : « haut » avance dans l'axe de la caméra.
   */
  moveYaw = 0

  waves: Wave[] = []
  telegraphs: Telegraph[] = []
  soaks: Soak[] = []
  cast: ActiveCast | null = null
  nextCastAt = 0
  wingSide: Side = 1
  tailSide: Side = 1
  /** Le bout de la queue s'illumine jusqu'à ce moment (spawn imminent) */
  tailChargeUntil = -1

  blink = { charges: 1, nextChargeAt: Infinity }
  qte: QteState = emptyQte()
  gcd: GcdState = emptyGcd()
  /** Dernière touche de la rotation pressée, lancée ou non (bouton enfoncé) */
  qtePress = { code: '', at: -Infinity }
  stacks: number[] = []
  stats: GameStats = emptyStats()

  texts: FloatingText[] = []
  trails: BlinkTrail[] = []
  splashes: Splash[] = []
  hitFlash = 0

  /** Autres joueurs du raid, pilotés par le jeu */
  npcs: Npc[] = []
  /** Vagues prises par les PNJ depuis le début de la partie */
  npcHits = 0
  private npcPlanner = new NpcPlanner()

  private nextWaveId = 1
  private nextSoakId = 1
  private nextCastId = 1

  constructor(settings: Settings, rng: () => number = Math.random) {
    this.settings = cloneSettings(settings)
    this.rng = rng
    this.reset()
  }

  get arenaRadius(): number {
    return this.settings.arenaRadius
  }

  setSettings(next: Settings): void {
    const prev = this.settings
    this.settings = cloneSettings(next)
    if (next.tailSide !== prev.tailSide && next.tailSide !== 'random') {
      this.tailSide = next.tailSide === 'left' ? -1 : 1
    }
    const max = this.maxCharges()
    if (next.mage.enabled !== prev.mage.enabled || next.mage.charges !== prev.mage.charges) {
      this.blink = { charges: max, nextChargeAt: Infinity }
    } else if (this.blink.charges > max) {
      this.blink.charges = max
    }
    this.player.pos = clampToOctagon(this.player.pos, this.arenaRadius - PLAYER_RADIUS)
    if (next.npcCount !== prev.npcCount || next.arenaRadius !== prev.arenaRadius) this.placeNpcs()
    // Nouvelles touches possibles ou nouvelle longueur : on retire une séquence tout de suite.
    if (
      next.qteEnabled !== prev.qteEnabled ||
      next.qteLength !== prev.qteLength ||
      qtePool(next).join() !== qtePool(prev).join()
    ) {
      this.qte = emptyQte(this.time)
      this.gcd = emptyGcd()
    }
  }

  reset(): void {
    const s = this.settings
    this.status = 'idle'
    this.time = 0
    this.accumulator = 0
    this.player = newPlayer(vec(0, s.arenaRadius * 0.35))
    this.waves = []
    this.telegraphs = []
    this.soaks = []
    this.cast = null
    this.nextCastAt = 1.5
    this.wingSide = this.rng() < 0.5 ? -1 : 1
    this.tailSide = s.tailSide === 'left' ? -1 : s.tailSide === 'right' ? 1 : this.rng() < 0.5 ? -1 : 1
    this.tailChargeUntil = -1
    this.blink = { charges: this.maxCharges(), nextChargeAt: Infinity }
    this.qte = emptyQte()
    this.gcd = emptyGcd()
    this.qtePress = { code: '', at: -Infinity }
    this.stacks = []
    const best = this.stats.bestStreak
    this.stats = emptyStats()
    this.stats.bestStreak = best
    this.texts = []
    this.trails = []
    this.splashes = []
    this.hitFlash = 0
    this.npcs = []
    this.npcHits = 0
    this.npcPlanner.reset()
    this.placeNpcs()
  }

  /**
   * Ajuste le nombre de PNJ. Ceux qui restent gardent leur position ; les nouveaux arrivent à leur place
   * au repos (un cercle lâche autour du centre).
   */
  private placeNpcs(): void {
    const s = this.settings
    const count = Math.max(0, Math.round(s.npcCount))
    const homes = npcHomes(count, s.arenaRadius)
    this.npcs = homes.map((home, i) => {
      const kept = this.npcs[i]
      if (!kept) return createNpc(i, home)
      kept.home = home
      kept.pos = clampToOctagon(kept.pos, s.arenaRadius - PLAYER_RADIUS)
      kept.target = { ...kept.pos }
      return kept
    })
    separateNpcs(this.npcs, this.player.pos, s.arenaRadius, PLAYER_RADIUS)
  }

  start(): void {
    if (this.status === 'dead') this.reset()
    if (this.status === 'idle' || this.status === 'paused') this.status = 'running'
  }

  togglePause(): void {
    if (this.status === 'running') this.status = 'paused'
    else if (this.status === 'paused') this.status = 'running'
  }

  maxCharges(): number {
    return Math.max(1, Math.round(this.settings.mage.charges))
  }

  /** Avance la simulation de dt secondes (pas fixe interne pour des collisions fiables). */
  step(dt: number): void {
    this.decayEffects(dt)
    if (this.status !== 'running') return
    this.accumulator += Math.min(dt, 0.25)
    while (this.accumulator >= FIXED_STEP) {
      this.accumulator -= FIXED_STEP
      this.tick(FIXED_STEP)
      if (this.status !== 'running') {
        this.accumulator = 0
        break
      }
    }
  }

  private tick(dt: number): void {
    this.time += dt
    this.stats.elapsed += dt

    this.movePlayer(dt)
    this.updateNpcs(dt)
    this.updateBlinkCharges()
    this.updateQte()

    if (!this.cast && this.time >= this.nextCastAt) this.startCast()
    this.processCast()
    this.updateWaves(dt)
    this.updateSoaks()

    this.telegraphs = this.telegraphs.filter((t) => this.time - t.born < t.duration)
    this.stacks = this.stacks.filter((expires) => expires > this.time)

    const cast = this.cast
    if (
      cast &&
      cast.pending.length === 0 &&
      this.time - cast.start >= cast.plan.castTime + cast.plan.channelTime &&
      !this.waves.some((w) => w.castId === cast.id) &&
      !this.soaks.some((sk) => sk.castId === cast.id)
    ) {
      this.finishCast()
    }

    // La queue s'illumine juste avant chaque spawn de vagues.
    const nextTail = this.cast?.pending.find((e) => e.kind === 'wave' && e.spec.source === 'tail')
    if (this.cast && nextTail) {
      const eta = this.cast.start + nextTail.at - this.time
      if (eta < 0.8) this.tailChargeUntil = this.time + eta
    }
  }

  private updateNpcs(dt: number): void {
    if (this.npcs.length === 0) return
    const s = this.settings
    this.npcPlanner.update(this.npcs, this.time, () => this.npcWorld())
    for (const npc of this.npcs) moveNpc(npc, dt, s.moveSpeed)
    separateNpcs(this.npcs, this.player.pos, s.arenaRadius, PLAYER_RADIUS)
  }

  /** Ce que les PNJ savent du combat : les vagues en cours et celles du cast déjà annoncées. */
  private npcWorld(): NpcWorld {
    const waves: KnownWave[] = []
    for (const w of this.waves) {
      if (w.finished) continue
      waves.push({ threat: threatOf(w, w.traveled), spawnAt: this.time - w.age, boss: w.source === 'boss' })
    }
    const cast = this.cast
    if (cast) {
      for (const e of cast.pending) {
        if (e.kind !== 'wave') continue
        const at = cast.start + e.at
        waves.push({ threat: threatOf(e.spec, -(at - this.time) * e.spec.speed), spawnAt: at, boss: e.spec.source === 'boss' })
      }
    }
    return {
      time: this.time,
      arenaRadius: this.arenaRadius,
      speed: this.settings.moveSpeed,
      hitRadius: PLAYER_RADIUS,
      waves,
      soaks: this.soaks,
      player: this.player.pos,
      npcs: this.npcs,
    }
  }

  /** Direction demandée au clavier ou à la souris (unitaire, ou nulle), dans le repère de la caméra. */
  private moveInput(): Vec {
    const { up, down, left, right, mouseRun } = this.input
    const move = normalize(vec((right ? 1 : 0) - (left ? 1 : 0), (down ? 1 : 0) - (up || mouseRun ? 1 : 0)))
    if (move.x === 0 && move.y === 0) return move
    return this.moveYaw ? rotate(move, -this.moveYaw) : move
  }

  airborne(): boolean {
    return this.player.z > 0 || this.player.vz > 0
  }

  private movePlayer(dt: number): void {
    const s = this.settings
    const p = this.player
    const input = this.moveInput()
    // Comme en jeu : on ne saute que depuis le sol, et on ne change plus de direction avant d'atterrir.
    if (this.input.jump && !this.airborne()) {
      p.vz = JUMP_SPEED
      p.airMove = input
    }
    const airborne = this.airborne()
    const move = airborne ? p.airMove : input
    if (move.x !== 0 || move.y !== 0) {
      this.player.lastMove = move
      this.player.pos = clampToOctagon(
        add(this.player.pos, scale(move, s.moveSpeed * dt)),
        s.arenaRadius - PLAYER_RADIUS,
      )
    }
    if (airborne) {
      p.vz -= GRAVITY * dt
      p.z += p.vz * dt
      if (p.z <= 0) {
        p.z = 0
        p.vz = 0
      }
    }
    if (this.aim) {
      const toAim = sub(this.aim, this.player.pos)
      if (length(toAim) > 0.3) this.player.facing = normalize(toAim)
    } else if (move.x !== 0 || move.y !== 0) {
      this.player.facing = move
    }
  }

  private updateBlinkCharges(): void {
    const max = this.maxCharges()
    while (this.blink.charges < max && this.time >= this.blink.nextChargeAt) {
      this.blink.charges++
      this.blink.nextChargeAt =
        this.blink.charges < max ? this.blink.nextChargeAt + this.settings.mage.cooldown : Infinity
    }
  }

  private updateQte(): void {
    const s = this.settings
    if (!s.qteEnabled) return
    const gcd = this.gcd
    if (gcd.queued && this.time >= gcd.until) {
      const key = gcd.queued
      gcd.queued = null
      if (this.qte.keys.length > 0 && this.qte.result === null) this.castQteKey(key)
    }
    const q = this.qte
    if (q.keys.length > 0 && q.result === null) {
      if (this.time >= q.deadline) {
        q.result = 'missed'
        q.nextAt = this.time + QTE_GAP
        this.stats.qteMissed++
      }
      return
    }
    if (this.time >= q.nextAt) {
      const keys = drawQteSequence(qtePool(s), Math.max(1, Math.round(s.qteLength)), this.rng)
      // Le chrono démarre quand la première touche devient disponible.
      const startedAt = Math.max(this.time, gcd.until)
      this.qte = { ...emptyQte(), keys, startedAt, deadline: startedAt + qteTimeLimit(s) }
    }
  }

  /**
   * Touche du niveau 2. Renvoie vrai si la touche fait partie de la rotation (elle est alors consommée).
   * Pendant le GCD, elle ne fait rien, sauf dans la spell queue window où elle part à la fin du GCD
   * (la dernière pressée l'emporte). Comme en jeu, le bouton s'enfonce quand même, et une touche
   * pressée trop tôt affiche « Pas encore prêt ».
   */
  pressQteKey(code: string): boolean {
    const s = this.settings
    if (!s.qteEnabled || this.status !== 'running') return false
    const key = normalizeQteCode(code)
    if (!qtePool(s).includes(key)) return false
    this.qtePress = { code: key, at: this.time }
    const q = this.qte
    // Entre deux séquences : la touche ne compte pas, sans pénalité.
    if (q.keys.length === 0 || q.result !== null) return true
    const gcd = this.gcd
    if (this.time < gcd.until) {
      if (gcd.until - this.time <= QTE_QUEUE_WINDOW) {
        gcd.queued = key
      } else if (!gcd.warned) {
        gcd.warned = true
        this.pushText('Pas encore prêt', '#ffd36b')
      }
      return true
    }
    this.castQteKey(key)
    return true
  }

  /**
   * Lance une touche : bonne ou mauvaise, elle déclenche le GCD, comme un sort lancé par erreur.
   * Mauvaise touche : la séquence reprend au début, le chrono continue.
   */
  private castQteKey(key: string): void {
    const q = this.qte
    this.gcd = { ...emptyGcd(), start: this.time, until: this.time + Math.max(0.1, this.settings.qteGcd) }
    if (key === q.keys[q.index]) {
      q.index++
      if (q.index >= q.keys.length) {
        q.result = 'done'
        q.nextAt = this.time + QTE_GAP
        this.stats.qteDone++
      }
    } else {
      q.index = 0
      q.errorAt = this.time
      this.stats.qteErrors++
    }
  }

  private startCast(): void {
    const s = this.settings
    if (s.pattern === 'p1') this.wingSide = this.wingSide === 1 ? -1 : 1
    const plan = buildCast(s.pattern, {
      settings: s,
      rng: this.rng,
      wingSide: this.wingSide,
      tailSide: this.tailSide,
      player: this.player.pos,
    })
    this.cast = {
      id: this.nextCastId++,
      plan,
      start: this.time,
      pending: [...plan.events].sort((a, b) => a.at - b.at),
      hits: 0,
    }
    this.stats.casts++
  }

  private processCast(): void {
    const cast = this.cast
    if (!cast) return
    const elapsed = this.time - cast.start
    while (cast.pending.length > 0 && (cast.pending[0]?.at ?? Infinity) <= elapsed) {
      const event = cast.pending.shift()
      if (!event) break
      if (event.kind === 'wave') this.spawnWave(event.spec, cast.id)
      else if (event.kind === 'soak') this.spawnSoaks(event.soaks, cast.id)
      else this.telegraphs.push({ ...event.telegraph, born: this.time })
    }
  }

  private spawnWave(spec: WaveSpec, castId: number): void {
    this.waves.push({
      ...spec,
      gaps: spec.gaps.map((g) => ({ ...g })),
      id: this.nextWaveId++,
      castId,
      traveled: 0,
      age: 0,
      hitPlayer: false,
      finished: false,
      fade: 0,
    })
    // Un éventail part d'un seul point : une seule éclaboussure.
    const o = spec.origin
    if (spec.source === 'tail' && !this.splashes.some((sp) => sp.born === this.time && sp.pos.x === o.x && sp.pos.y === o.y)) {
      this.splashes.push({ pos: o, born: this.time })
    }
  }

  private spawnSoaks(specs: SoakSpec[], castId: number): void {
    for (const spec of specs) {
      this.soaks.push({ ...spec, pos: { ...spec.pos }, id: this.nextSoakId++, castId, born: this.time })
    }
  }

  /** Résout les soaks arrivés à terme : il faut se trouver dans un soak qui nous est attribué. */
  private updateSoaks(): void {
    const due = this.soaks.filter((sk) => this.time - sk.born >= sk.duration)
    if (due.length === 0) return
    this.soaks = this.soaks.filter((sk) => !due.includes(sk))
    const groups = new Map<string, Soak[]>()
    for (const sk of due) {
      const key = `${sk.castId}:${sk.born}`
      groups.set(key, [...(groups.get(key) ?? []), sk])
    }
    for (const group of groups.values()) {
      const inside = group.some((sk) => sk.assigned && length(sub(this.player.pos, sk.pos)) <= sk.radius)
      if (inside) {
        this.stats.soaks++
        this.splashes.push({ pos: { ...this.player.pos }, born: this.time })
        this.pushText('Soak réussi', '#7ff0e6')
        continue
      }
      this.stats.soaksMissed++
      const castId = group[0]?.castId
      if (this.cast && this.cast.id === castId) this.cast.hits++
      this.hitFlash = 1
      this.pushText('Soak manqué', '#ff5b5b')
      if (this.settings.hardcore) {
        this.status = 'dead'
        this.stats.streak = 0
      }
    }
  }

  private finishCast(): void {
    const cast = this.cast
    if (!cast) return
    if (cast.hits === 0) {
      this.stats.cleanCasts++
      this.stats.streak++
      this.stats.bestStreak = Math.max(this.stats.bestStreak, this.stats.streak)
    } else {
      this.stats.streak = 0
    }
    this.cast = null
    this.nextCastAt = this.time + this.settings.timeBetweenCasts
    // Toutes les vagues du cast sont passées : plus besoin de s'en souvenir.
    for (const npc of this.npcs) npc.hitBy.clear()
  }

  static waveShape(w: Wave): WaveShape {
    return {
      center: add(w.origin, scale(w.dir, w.traveled)),
      dir: w.dir,
      length: w.length,
      thickness: w.thickness,
      gaps: w.gaps,
      bend: w.bend,
      piece: w.piece,
      step: w.step,
    }
  }

  private updateWaves(dt: number): void {
    for (const w of this.waves) {
      w.age += dt
      if (w.finished) {
        w.fade -= dt
        continue
      }
      w.traveled += w.speed * dt
      if (w.traveled >= w.maxTravel) {
        w.finished = true
        w.fade = FADE_TIME
        continue
      }
      const shape = Game.waveShape(w)
      if (!w.hitPlayer && circleHitsWave(this.player.pos, PLAYER_RADIUS, shape)) {
        this.onHit(w)
      }
      for (const npc of this.npcs) {
        if (npc.hitBy.has(w.id) || !circleHitsWave(npc.pos, PLAYER_RADIUS, shape)) continue
        npc.hitBy.add(w.id)
        npc.lastHitAt = this.time
        this.npcHits++
      }
    }
    this.waves = this.waves.filter((w) => !w.finished || w.fade > 0)
  }

  private onHit(w: Wave): void {
    w.hitPlayer = true
    this.stats.hits++
    if (this.cast && this.cast.id === w.castId) this.cast.hits++
    this.stacks.push(this.time + DEBUFF_DURATION)
    this.hitFlash = 1
    this.pushText(`Caustic Waves (${this.stacks.length})`, '#ff5b5b')
    if (this.settings.hardcore) {
      this.status = 'dead'
      this.stats.streak = 0
    }
  }

  /** Direction du Blink selon le réglage : orientation (souris) ou déplacement en cours. */
  blinkDirection(): Vec {
    if (this.settings.mage.direction === 'movement') {
      const move = this.airborne() ? this.player.airMove : this.moveInput()
      if (move.x !== 0 || move.y !== 0) return move
      return this.player.lastMove
    }
    return this.player.facing
  }

  /** Point d'arrivée du Blink (arrêté au bord de la plateforme). */
  blinkTarget(): Vec {
    const target = add(this.player.pos, scale(this.blinkDirection(), this.settings.mage.distance))
    return clampToOctagon(target, this.arenaRadius - PLAYER_RADIUS)
  }

  tryBlink(): boolean {
    const mage = this.settings.mage
    if (!mage.enabled || this.status !== 'running') return false
    if (this.blink.charges <= 0) {
      this.pushText('Pas encore prêt', '#ffd36b')
      return false
    }
    const from = this.player.pos
    const to = this.blinkTarget()
    let crossed = 0
    for (const w of this.waves) {
      if (w.finished || w.hitPlayer) continue
      const shape = Game.waveShape(w)
      if (
        !circleHitsWave(from, PLAYER_RADIUS, shape) &&
        !circleHitsWave(to, PLAYER_RADIUS, shape) &&
        segmentCrossesWave(from, to, shape)
      ) {
        crossed++
      }
    }
    this.player.pos = to
    if (this.blink.charges === this.maxCharges()) this.blink.nextChargeAt = this.time + mage.cooldown
    this.blink.charges--
    this.stats.blinks++
    this.trails.push({ from, to, born: this.time })
    if (crossed > 0) {
      this.stats.blinkThroughs++
      this.pushText(crossed > 1 ? `Blink à travers ${crossed} vagues !` : 'Blink à travers !', '#7fe3ff')
    }
    return true
  }

  private pushText(text: string, color: string): void {
    this.texts.push({ text, color, pos: { ...this.player.pos }, born: this.time, life: 1.3 })
  }

  private decayEffects(dt: number): void {
    this.hitFlash = Math.max(0, this.hitFlash - dt * 2.5)
    this.texts = this.texts.filter((t) => this.time - t.born < t.life)
    this.trails = this.trails.filter((t) => this.time - t.born < 0.45)
    this.splashes = this.splashes.filter((sp) => this.time - sp.born < 0.9)
  }

  /** Vagues à venir du cast en cours (pour l'aide "trajectoires"). */
  pendingWaves(): WaveSpec[] {
    if (!this.cast) return []
    return this.cast.pending.flatMap((e) => (e.kind === 'wave' ? [e.spec] : []))
  }

  /** Levée de chaque aile (0 → 1) selon les phases du cast en cours. */
  wingRaise(): { left: number; right: number } {
    const out = { left: 0, right: 0 }
    const cast = this.cast
    if (!cast) return out
    const t = this.time - cast.start
    for (const w of cast.plan.wings) {
      let amount = 0
      if (t >= w.from && t <= w.to) amount = Math.min(1, (t - w.from) / 0.5)
      else if (t > w.to) amount = Math.max(0, 1 - (t - w.to) / 0.5)
      if (amount <= 0) continue
      if (w.side !== 1) out.left = Math.max(out.left, amount)
      if (w.side !== -1) out.right = Math.max(out.right, amount)
    }
    return out
  }

  private qteHud(): HudSnapshot['qte'] {
    const q = this.qte
    if (!this.settings.qteEnabled || q.keys.length === 0) return null
    const limit = q.deadline - q.startedAt
    const remaining = q.result === null ? Math.min(limit, Math.max(0, q.deadline - this.time)) : 0
    const gcd = this.gcd.until - this.gcd.start
    return {
      keys: q.keys.map((code, i) => ({
        code,
        label: qteKeyLabel(code),
        state: q.result === 'done' || i < q.index ? 'done' : i === q.index && q.result === null ? 'next' : 'todo',
        pressed: code === this.qtePress.code && this.time - this.qtePress.at < 0.15,
      })),
      progress: q.result === 'done' ? 1 : limit > 0 ? remaining / limit : 0,
      remaining,
      result: q.result,
      error: this.time - q.errorAt < 0.3,
      gcd: gcd > 0 && this.time < this.gcd.until ? (this.gcd.until - this.time) / gcd : 0,
    }
  }

  hud(): HudSnapshot {
    const mage = this.settings.mage
    const cast = this.cast
    let castHud: HudSnapshot['cast'] = null
    if (cast) {
      const elapsed = this.time - cast.start
      const { name, castTime, channelTime } = cast.plan
      if (elapsed < castTime) {
        castHud = { name, progress: elapsed / castTime, remaining: castTime - elapsed, channel: false }
      } else if (elapsed < castTime + channelTime) {
        const remaining = castTime + channelTime - elapsed
        castHud = { name, progress: remaining / channelTime, remaining, channel: true }
      } else {
        // Après le canalisé : la queue incante Spectral Coils jusqu'à la résolution des soaks.
        const soak = this.soaks.find((sk) => sk.castId === cast.id)
        if (soak) {
          const age = this.time - soak.born
          castHud = {
            name: 'Spectral Coils (queue)',
            progress: Math.min(1, age / soak.duration),
            remaining: Math.max(0, soak.duration - age),
            channel: false,
          }
        }
      }
    }
    const maxCharges = this.maxCharges()
    const lastStack = this.stacks.length > 0 ? Math.max(...this.stacks) : 0
    return {
      status: this.status,
      cast: castHud,
      blink: {
        enabled: mage.enabled,
        charges: this.blink.charges,
        maxCharges,
        remaining: this.blink.charges < maxCharges ? Math.max(0, this.blink.nextChargeAt - this.time) : 0,
        cooldown: mage.cooldown,
        keyLabel: mage.keyLabel,
      },
      stacks: { count: this.stacks.length, remaining: Math.max(0, lastStack - this.time) },
      qte: this.qteHud(),
      stats: { ...this.stats },
      pattern: this.settings.pattern,
    }
  }
}
