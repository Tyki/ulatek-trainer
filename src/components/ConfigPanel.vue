<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { useSettingsStore } from '@/stores/settings'
import { NPC_MAX } from '@/game/npcs'
import {
  CAMERA_PITCH_RANGE,
  DEFAULT_SETTINGS,
  MAX_CAMERA_DISTANCE,
  OFFERED_PATTERNS,
  PATTERNS,
  waveSpeed,
  type MageSpell,
  type Settings,
} from '@/game/settings'
import { qteTimeLimit } from '@/game/qte'
import { keyLabel, mouseCode, mouseLabel } from '@/game/keys'
import RangeField from './RangeField.vue'
import AdvancedSection from './AdvancedSection.vue'

const store = useSettingsStore()
const { settings, capturingKey, cameraYaw } = storeToRefs(store)

const pattern = computed(() => PATTERNS.find((p) => p.id === settings.value.pattern))
const offeredPatterns = PATTERNS.filter((p) => OFFERED_PATTERNS.includes(p.id))
const speedHint = computed(
  () => `6 s en jeu, d'un bord à l'autre. Soit ${waveSpeed(settings.value).toFixed(1).replace('.', ',')} m/s avec cette plateforme.`,
)

/** Réglages des vagues rangés dans « Paramètres avancés » : ceux qui comptent pour le pattern choisi. */
function advancedWaveKeys(s: Settings): (keyof Settings)[] {
  const common: (keyof Settings)[] = ['waveCrossTime', 'waveThickness', 'castTime', 'timeBetweenCasts']
  switch (s.pattern) {
    case 'p1':
      return [...common, 'channelTime', 'bossWaveCount', ...(s.bossWaveCount > 1 ? (['bossWaveInterval'] as const) : [])]
    case 'p3gaps':
      return [...common, 'wallCount', 'wallInterval', 'gapCount', 'gapWidth']
    case 'mythicArrows':
      return [...common, 'arrowCount', 'arrowInterval', 'arrowWarnTime', 'arrowWaveLength']
    case 'blinkWall':
      return [...common, 'blinkWallCount', 'wallInterval']
  }
}

/** Réglages de la queue rangés dans « Paramètres avancés » (tout sauf la largeur d'une vague), s'ils sont affichés. */
function advancedTailKeys(s: Settings): (keyof Settings)[] {
  if (!s.tailEnabled) return ['tailEnabled']
  if (s.pattern !== 'p1') return ['tailEnabled', 'tailSide']
  const keys: (keyof Settings)[] = [
    'tailEnabled',
    'tailSide',
    'tailSpawnDelay',
    'tailWaveInterval',
    'tailFanCount',
    'tailSlamCount',
    'showSpawnMarkers',
    'soakEnabled',
  ]
  if (s.tailSlamCount > 0) keys.push('tailSlamDelay', 'tailSlamInterval')
  if (s.soakEnabled) keys.push('soakTarget', 'soakDelay', 'soakDuration', 'soakRadius', 'soakWavesEnabled')
  if (s.soakEnabled && s.soakWavesEnabled) keys.push('soakWavesDelay', 'soakWavesInterval')
  return keys
}

/** Signale, section repliée, qu'un réglage caché n'est plus à sa valeur par défaut. */
function changedFromDefaults(keys: (keyof Settings)[]): boolean {
  return keys.some((key) => settings.value[key] !== DEFAULT_SETTINGS[key])
}

const fmt = (n: number) => String(Math.round(n * 100) / 100).replace('.', ',')
const qteHint = computed(() => {
  const s = settings.value
  const gcds = Math.max(1, Math.round(s.qteLength)) - 1
  return `${fmt(qteTimeLimit(s))} s par séquence : ${gcds} GCD (${fmt(gcds * s.qteGcd)} s) + la marge pour réagir.`
})

// Le mur plein n'a de sens qu'avec le Blink.
watch(
  () => settings.value.mage.enabled,
  (enabled) => {
    if (!enabled && pattern.value?.requiresMage) settings.value.pattern = 'p1'
  },
)

function onSpellChange(event: Event) {
  store.applyMageSpell((event.target as HTMLSelectElement).value as MageSpell)
}

// ------------------------------------------------------------ raccourci Blink
const captureError = ref('')

function startCapture() {
  captureError.value = ''
  capturingKey.value = true

  const stop = () => {
    window.removeEventListener('keydown', onKey, true)
    window.removeEventListener('mousedown', onMouse, true)
    // Laisse passer l'événement en cours avant de rendre la main au jeu.
    setTimeout(() => (capturingKey.value = false), 0)
  }
  const onKey = (e: KeyboardEvent) => {
    e.preventDefault()
    e.stopPropagation()
    if (e.code !== 'Escape') {
      settings.value.mage.keyCode = e.code
      settings.value.mage.keyLabel = keyLabel(e)
    }
    stop()
  }
  const onMouse = (e: MouseEvent) => {
    if (e.button === 0) {
      captureError.value = 'Le clic gauche est réservé à l’interface.'
      stop()
      return
    }
    e.preventDefault()
    e.stopPropagation()
    if (e.button === 2) {
      window.addEventListener('contextmenu', (ev) => ev.preventDefault(), { capture: true, once: true })
    }
    settings.value.mage.keyCode = mouseCode(e.button)
    settings.value.mage.keyLabel = mouseLabel(e.button)
    stop()
  }
  setTimeout(() => {
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('mousedown', onMouse, true)
  }, 0)
}
</script>

<template>
  <div class="config">
    <section class="card">
      <h3>Entraînement</h3>
      <!-- Sélecteur masqué tant qu'un seul pattern est proposé (cf. OFFERED_PATTERNS). -->
      <label v-if="offeredPatterns.length > 1" class="field">
        <span class="field__label">Pattern de vagues</span>
        <select v-model="settings.pattern">
          <option
            v-for="p in offeredPatterns"
            :key="p.id"
            :value="p.id"
            :disabled="p.requiresMage && !settings.mage.enabled"
          >
            {{ p.label }}{{ p.requiresMage && !settings.mage.enabled ? ' (mode mage requis)' : '' }}
          </option>
        </select>
      </label>
      <p v-if="pattern" class="note">{{ pattern.description }}</p>
    </section>

    <section class="card">
      <h3>Caméra</h3>
      <p class="note">
        Clic droit maintenu sur le jeu : la souris tourne la caméra, et le personnage avec. Les touches de
        déplacement suivent la caméra, comme en jeu. Clic droit + clic gauche maintenus : le personnage avance.
      </p>
      <button v-if="Math.abs(cameraYaw) > 0.01" type="button" class="btn btn--ghost" @click="cameraYaw = 0">
        Remettre la caméra face au boss
      </button>
      <RangeField
        v-model="settings.cameraPitch"
        label="Inclinaison de la caméra"
        :min="CAMERA_PITCH_RANGE.min"
        :max="CAMERA_PITCH_RANGE.max"
        unit="°"
        hint="89° : presque vue de dessus. Plus bas, les vagues se lisent en perspective, comme en jeu."
      />
      <RangeField
        v-model="settings.cameraDistance"
        label="Distance de la caméra"
        :min="12"
        :max="MAX_CAMERA_DISTANCE"
        unit="m"
        :hint="`${MAX_CAMERA_DISTANCE} m au maximum.`"
      />
    </section>

    <section class="card card--mage" :class="{ 'card--active': settings.mage.enabled }">
      <label class="toggle toggle--big">
        <input v-model="settings.mage.enabled" type="checkbox" />
        <span>Mode mage : Blink à travers les vagues</span>
      </label>

      <template v-if="settings.mage.enabled">
        <label class="field">
          <span class="field__label">Sort</span>
          <select :value="settings.mage.spell" @change="onSpellChange">
            <option value="blink">Blink</option>
            <option value="shimmer">Shimmer</option>
          </select>
        </label>
        <RangeField v-model="settings.mage.charges" label="Charges" :min="1" :max="3" />
        <RangeField
          v-model="settings.mage.cooldown"
          label="Recharge"
          :min="3"
          :max="30"
          :step="0.5"
          unit="s"
          hint="Ajuste selon tes talents (Flow of Time, 2e charge…)."
        />
        <RangeField
          v-model="settings.mage.distance"
          label="Distance"
          :min="9"
          :max="28"
          :step="0.1"
          unit="m"
          hint="18,3 m = les 20 yards du jeu."
        />

        <div class="field">
          <span class="field__label">Direction du Blink</span>
          <div class="radios">
            <label><input v-model="settings.mage.direction" type="radio" value="facing" /> Vers la souris (orientation)</label>
            <label><input v-model="settings.mage.direction" type="radio" value="movement" /> Sens du déplacement</label>
          </div>
        </div>

        <div class="field">
          <span class="field__label">Raccourci</span>
          <button type="button" class="btn keybind" :class="{ 'keybind--capturing': capturingKey }" @click="startCapture">
            <template v-if="capturingKey">Appuie sur une touche ou un bouton de souris… (Échap pour annuler)</template>
            <template v-else><kbd>{{ settings.mage.keyLabel }}</kbd> Changer</template>
          </button>
          <small v-if="captureError" class="field__error">{{ captureError }}</small>
        </div>

        <label class="toggle">
          <input v-model="settings.showBlinkTarget" type="checkbox" />
          <span>Afficher le point d'arrivée du Blink</span>
        </label>
      </template>
    </section>

    <section class="card card--qte" :class="{ 'card--active': settings.qteEnabled }">
      <label class="toggle toggle--big toggle--qte">
        <input v-model="settings.qteEnabled" type="checkbox" />
        <span>Niveau 2 : DPS pendant le dodge</span>
      </label>
      <p class="note">
        Tant que l'entraînement tourne, tape la séquence de touches affichée sous ton personnage, dans l'ordre et
        avant la fin du chrono, sans te faire toucher. Chaque touche déclenche le GCD : pressée dans ses 0,4 dernières
        secondes, la suivante part dès la fin (spell queue), plus tôt elle ne fait rien. Une mauvaise touche fait
        reprendre la séquence au début, et coûte un GCD.
      </p>
      <template v-if="settings.qteEnabled">
        <div class="field">
          <span class="field__label">Touches</span>
          <div class="radios">
            <label><input v-model="settings.qteKeys" type="radio" value="digits" /> 1 à 5 (barre d'action)</label>
            <label><input v-model="settings.qteKeys" type="radio" value="mixed" /> 1 à 5 + E, R, T, G, C, V</label>
          </div>
          <small v-if="settings.mage.enabled" class="note">La touche du Blink ({{ settings.mage.keyLabel }}) n'est jamais tirée.</small>
        </div>
        <RangeField v-model="settings.qteLength" label="Touches par séquence" :min="2" :max="6" />
        <RangeField
          v-model="settings.qteGcd"
          label="GCD"
          :min="0.75"
          :max="1.5"
          :step="0.05"
          unit="s"
          hint="1,5 s de base. La hâte le réduit, jusqu'à 0,75 s."
        />
        <RangeField
          v-model="settings.qteMargin"
          label="Marge en plus des GCD"
          :min="0.5"
          :max="6"
          :step="0.5"
          unit="s"
          :hint="qteHint"
        />
      </template>
    </section>

    <section class="card">
      <h3>Vagues</h3>
      <RangeField
        v-if="settings.pattern === 'p1'"
        v-model="settings.bossWaveCoverage"
        label="Largeur d'une demi-vague"
        :min="0.3"
        :max="1"
        :step="0.05"
        percent
        hint="Part du diamètre. 50 % = du bord jusqu'au centre ; 60 % par défaut, un peu au-delà."
      />

      <AdvancedSection :changed="changedFromDefaults(advancedWaveKeys(settings))">
        <RangeField
          v-model="settings.waveCrossTime"
          label="Traversée de la plateforme"
          :min="3"
          :max="20"
          :step="0.5"
          unit="s"
          :hint="speedHint"
        />
        <RangeField
          v-model="settings.waveThickness"
          label="Épaisseur"
          :min="1"
          :max="8"
          :step="0.5"
          unit="m"
          hint="Environ 1/10 de la plateforme en VOD."
        />
        <RangeField v-model="settings.castTime" label="Incantation (télégraphe)" :min="0.5" :max="8" :step="0.1" unit="s" />
        <RangeField v-model="settings.timeBetweenCasts" label="Pause entre deux casts" :min="0" :max="15" :step="0.5" unit="s" />

        <template v-if="settings.pattern === 'p1'">
          <RangeField
            v-model="settings.channelTime"
            label="Canalisé"
            :min="2"
            :max="20"
            :step="0.5"
            unit="s"
            hint="12 s observés en Mythique (après 5 s d'incantation)."
          />
          <RangeField
            v-model="settings.bossWaveCount"
            label="Demi-vagues par côté"
            :min="1"
            :max="4"
            hint="1 en Mythique : un côté, puis l'autre à mi-canalisé."
          />
          <RangeField
            v-if="settings.bossWaveCount > 1"
            v-model="settings.bossWaveInterval"
            label="Intervalle"
            :min="0.3"
            :max="3"
            :step="0.1"
            unit="s"
          />
        </template>

        <template v-else-if="settings.pattern === 'p3gaps'">
          <RangeField v-model="settings.wallCount" label="Murs par cast" :min="1" :max="8" />
          <RangeField v-model="settings.wallInterval" label="Intervalle" :min="0.8" :max="4" :step="0.1" unit="s" />
          <RangeField v-model="settings.gapCount" label="Trous par mur" :min="1" :max="3" />
          <RangeField v-model="settings.gapWidth" label="Largeur des trous" :min="3" :max="20" :step="0.5" unit="m" />
        </template>

        <template v-else-if="settings.pattern === 'mythicArrows'">
          <RangeField v-model="settings.arrowCount" label="Flèches par cast" :min="1" :max="6" />
          <RangeField v-model="settings.arrowInterval" label="Intervalle" :min="0.3" :max="3" :step="0.1" unit="s" />
          <RangeField v-model="settings.arrowWarnTime" label="Préavis de la flèche" :min="0.5" :max="4" :step="0.1" unit="s" />
          <RangeField v-model="settings.arrowWaveLength" label="Longueur des vagues" :min="10" :max="60" unit="m" />
        </template>

        <template v-else-if="settings.pattern === 'blinkWall'">
          <RangeField v-model="settings.blinkWallCount" label="Murs par cast" :min="1" :max="3" />
          <RangeField v-model="settings.wallInterval" label="Intervalle" :min="1" :max="6" :step="0.1" unit="s" />
        </template>
      </AdvancedSection>
    </section>

    <section class="card">
      <h3>Queue d'Ula'tek</h3>
      <RangeField
        v-if="settings.tailEnabled && settings.pattern === 'p1'"
        v-model="settings.tailWaveLength"
        label="Largeur d'une vague"
        :min="6"
        :max="40"
        unit="m"
      />

      <AdvancedSection :changed="changedFromDefaults(advancedTailKeys(settings))">
        <label class="toggle">
          <input v-model="settings.tailEnabled" type="checkbox" />
          <span>Queue active</span>
        </label>
        <template v-if="settings.tailEnabled">
          <div class="field">
            <span class="field__label">Côté (vu depuis le raid)</span>
            <div class="radios radios--inline">
              <label><input v-model="settings.tailSide" type="radio" value="left" /> Gauche</label>
              <label><input v-model="settings.tailSide" type="radio" value="right" /> Droite</label>
              <label><input v-model="settings.tailSide" type="radio" value="random" /> Aléatoire</label>
            </div>
          </div>
          <template v-if="settings.pattern === 'p1'">
            <p class="note">
              Le côté de la queue décide des 6 points de spawn (2 par numéro), comme sur le plan du raid. Le bout de
              la queue (repère « Q ») lâche en plus ses propres éventails.
            </p>
            <RangeField
              v-model="settings.tailSpawnDelay"
              label="Spawn n°1 après le début du canalisé"
              :min="0"
              :max="10"
              :step="0.1"
              unit="s"
            />
            <RangeField
              v-model="settings.tailWaveInterval"
              label="Entre les spawns 1 → 2 → 3"
              :min="0.3"
              :max="10"
              :step="0.1"
              unit="s"
            />
            <RangeField v-model="settings.tailFanCount" label="Vagues par spawn (éventail)" :min="1" :max="5" />
            <RangeField
              v-model="settings.tailSlamCount"
              label="Éventails lâchés par le bout de la queue"
              :min="0"
              :max="4"
              hint="En plus des 6 spawns. VOD : 2, à 4 s d'écart."
            />
            <template v-if="settings.tailSlamCount > 0">
              <RangeField
                v-model="settings.tailSlamDelay"
                label="1er coup de queue après le début du canalisé"
                :min="0"
                :max="12"
                :step="0.1"
                unit="s"
              />
              <RangeField
                v-model="settings.tailSlamInterval"
                label="Entre deux coups de queue"
                :min="0.5"
                :max="10"
                :step="0.1"
                unit="s"
              />
            </template>
            <label class="toggle">
              <input v-model="settings.showSpawnMarkers" type="checkbox" />
              <span>Afficher les repères numérotés</span>
            </label>

            <label class="toggle">
              <input v-model="settings.soakEnabled" type="checkbox" />
              <span>Soaks de la queue (Spectral Coils)</span>
            </label>
            <template v-if="settings.soakEnabled">
              <p class="note">
                Après les vagues, deux soaks apparaissent au bord, de chaque côté de la queue : finis dedans.
              </p>
              <div class="field">
                <span class="field__label">Ton soak (vu face à la queue)</span>
                <div class="radios radios--inline">
                  <label><input v-model="settings.soakTarget" type="radio" value="any" /> Au choix</label>
                  <label><input v-model="settings.soakTarget" type="radio" value="left" /> Gauche</label>
                  <label><input v-model="settings.soakTarget" type="radio" value="right" /> Droite</label>
                </div>
              </div>
              <RangeField
                v-model="settings.soakDelay"
                label="Apparition après le canalisé"
                :min="0"
                :max="8"
                :step="0.5"
                unit="s"
              />
              <RangeField
                v-model="settings.soakDuration"
                label="Temps pour rejoindre son soak"
                :min="2"
                :max="15"
                :step="0.5"
                unit="s"
                hint="~10 s en VOD."
              />
              <RangeField v-model="settings.soakRadius" label="Rayon des soaks" :min="2" :max="10" :step="0.5" unit="m" />
              <label class="toggle">
                <input v-model="settings.soakWavesEnabled" type="checkbox" />
                <span>Vagues pendant les soaks (spawns 1 → 2 → 3)</span>
              </label>
              <template v-if="settings.soakWavesEnabled">
                <RangeField
                  v-model="settings.soakWavesDelay"
                  label="Spawn n°1 après l'apparition des soaks"
                  :min="0"
                  :max="10"
                  :step="0.1"
                  unit="s"
                />
                <RangeField
                  v-model="settings.soakWavesInterval"
                  label="Entre les spawns 1 → 2 → 3"
                  :min="0.5"
                  :max="8"
                  :step="0.1"
                  unit="s"
                  hint="VOD : des vagues traversent vers les soaks de ~3 s à ~9 s après leur apparition."
                />
              </template>
            </template>
          </template>
          <p v-else-if="settings.pattern === 'blinkWall'" class="note">Les murs viennent du boss ou de la queue, au hasard.</p>
        </template>
      </AdvancedSection>
    </section>

    <section class="card">
      <h3>Joueur et aides</h3>
      <RangeField
        v-model="settings.moveSpeed"
        label="Vitesse de course"
        :min="4"
        :max="11"
        :step="0.1"
        unit="m/s"
        hint="6,4 m/s (7 yards/s) = course de base sans bonus."
      />
      <RangeField
        v-model="settings.arenaRadius"
        label="Taille de la plateforme (centre → bord)"
        :min="25"
        :max="60"
        unit="m"
        hint="Plateforme octogonale. Distance du centre à un côté plat."
      />
      <RangeField
        v-model="settings.npcCount"
        label="Autres joueurs (PNJ)"
        :min="0"
        :max="NPC_MAX"
        hint="Ils esquivent les vagues à ta vitesse, vont aux soaks et ne se touchent jamais. 0 = seul dans la salle."
      />
      <label class="toggle">
        <input v-model="settings.showPaths" type="checkbox" />
        <span>Afficher les trajectoires des vagues</span>
      </label>
      <label class="toggle">
        <input v-model="settings.hardcore" type="checkbox" />
        <span>Mort au premier contact (réaliste en Mythique)</span>
      </label>
    </section>

    <button type="button" class="btn btn--ghost reset" @click="store.resetDefaults()">Valeurs par défaut</button>
  </div>
</template>

<style scoped>
.config {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.card {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 14px;
  border-radius: 10px;
  background: var(--panel);
  border: 1px solid var(--border);
}

.card h3 {
  margin: 0;
  font-family: var(--font-title);
  font-size: 1rem;
  color: var(--gold);
}

.card--mage.card--active {
  border-color: rgba(63, 199, 235, 0.55);
  box-shadow: 0 0 0 1px rgba(63, 199, 235, 0.2), 0 0 24px rgba(63, 199, 235, 0.08);
}

.card--qte.card--active {
  border-color: rgba(255, 211, 107, 0.55);
  box-shadow: 0 0 0 1px rgba(255, 211, 107, 0.2), 0 0 24px rgba(255, 211, 107, 0.08);
}

.toggle--big.toggle--qte {
  color: #ffd36b;
}

.toggle--big.toggle--qte input {
  accent-color: #ffd36b;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.field__label {
  font-size: 0.85rem;
}

.field__error {
  color: #ff8a8a;
  font-size: 0.75rem;
}

select {
  padding: 6px 8px;
  border-radius: 6px;
  border: 1px solid var(--border);
  background: #0c1512;
  color: var(--text);
}

.note {
  margin: 0;
  color: var(--text-muted);
  font-size: 0.8rem;
  line-height: 1.45;
}

.toggle {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 0.85rem;
  cursor: pointer;
}

.toggle input {
  accent-color: var(--venom);
}

.toggle--big {
  font-weight: 700;
  font-size: 0.95rem;
  color: #9fdfff;
}

.toggle--big input {
  width: 18px;
  height: 18px;
  accent-color: #3fc7eb;
}

.radios {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 0.82rem;
}

.radios--inline {
  flex-direction: row;
  gap: 12px;
}

.radios input {
  accent-color: var(--venom);
}

.keybind {
  justify-content: flex-start;
  gap: 8px;
}

.keybind--capturing {
  border-color: #3fc7eb;
  color: #9fdfff;
  animation: pulse 1s ease-in-out infinite;
}

@keyframes pulse {
  50% {
    box-shadow: 0 0 12px rgba(63, 199, 235, 0.5);
  }
}

.reset {
  align-self: flex-start;
}
</style>
