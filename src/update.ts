/**
 * Mise à jour forcée : recharge la page quand une version plus récente est en ligne.
 *
 * Pas de numéro de version à tenir à jour : Vite met une empreinte du contenu dans le nom des fichiers
 * (`assets/index-4Gj4_PGK.js`). Si l'index.html en ligne demande un script ou une feuille de style que cette page n'a
 * pas chargé, c'est qu'une autre version a été publiée.
 */

/** Temps entre deux vérifications, en ms. S'y ajoutent l'ouverture de la page et chaque retour sur l'onglet. */
const CHECK_EVERY = 5 * 60_000
/** Délai avant de recharger de nouveau pour la même version, en ms (durée de cache de GitHub Pages). */
export const RETRY_AFTER = 10 * 60_000
const STORAGE_KEY = 'ulatek-trainer:update'

/** Script principal et feuilles de style demandés par une page. */
export function pageAssets(doc: Document): string[] {
  const urls: string[] = []
  for (const el of doc.querySelectorAll('script[type="module"][src]')) urls.push(el.getAttribute('src') ?? '')
  for (const el of doc.querySelectorAll('link[rel="stylesheet"][href]')) urls.push(el.getAttribute('href') ?? '')
  return urls
}

/**
 * Fichiers de la version en ligne s'ils ne sont pas tous dans la page ouverte, sinon `null`.
 * La page ouverte peut en avoir d'autres (morceaux chargés à la demande, extensions du navigateur).
 */
export function newerVersion(open: Document, onlineHtml: string): string | null {
  const online = new DOMParser().parseFromString(onlineHtml, 'text/html')
  // Page d'erreur ou de connexion à un réseau : ce n'est pas l'application.
  if (!online.querySelector('#app') || !online.querySelector('script[type="module"][src]')) return null
  const loaded = new Set(pageAssets(open))
  const wanted = pageAssets(online)
  return wanted.every((url) => loaded.has(url)) ? null : wanted.join(' ')
}

/** Ce dont le suivi a besoin du navigateur (remplacé dans les tests). */
export interface UpdateHost {
  /** index.html en ligne, sans passer par le cache */
  fetchPage(): Promise<string>
  reload(): void
  now(): number
}

const browser: UpdateHost = {
  async fetchPage() {
    // `reload` remplace aussi la copie en cache : le rechargement qui suit part de la bonne page.
    const res = await fetch(window.location.href.replace(/#.*$/, ''), { cache: 'reload' })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return res.text()
  },
  reload: () => window.location.reload(),
  now: () => Date.now(),
}

export class Updater {
  /** Version en ligne plus récente que la page ouverte */
  private newer: string | null = null
  private held = false

  constructor(private readonly host: UpdateHost = browser) {}

  /**
   * Vérifie la version en ligne et recharge si besoin, même pendant une partie avec `force`.
   * Hors ligne ou en cas d'erreur, ne fait rien.
   */
  async check(force = false): Promise<void> {
    try {
      this.newer = newerVersion(document, await this.host.fetchPage())
    } catch {
      return
    }
    if (force || !this.held) this.apply()
  }

  /** Tant que c'est retenu (partie en cours), une nouvelle version attend. */
  hold(on: boolean): void {
    this.held = on
    if (!on) this.apply()
  }

  /** Recharge si une nouvelle version attend. Renvoie `true` si la page va se recharger. */
  apply(): boolean {
    if (!this.newer || !this.claim(this.newer)) return false
    this.host.reload()
    return true
  }

  /**
   * Évite de recharger en boucle si le serveur renvoie encore l'ancienne page juste après une mise en ligne :
   * une seule fois par version, puis on attend. Sans sessionStorage, on ne pourrait pas le savoir : on ne recharge pas.
   */
  private claim(version: string): boolean {
    try {
      const last = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? 'null') as { version: string; at: number } | null
      if (last?.version === version && this.host.now() - last.at < RETRY_AFTER) return false
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ version, at: this.host.now() }))
      return true
    } catch {
      return false
    }
  }

  /** Vérifie maintenant, à chaque retour sur l'onglet, puis régulièrement. */
  start(): void {
    void this.check()
    window.setInterval(() => void this.check(), CHECK_EVERY)
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') void this.check()
    })
    // Morceau chargé à la demande introuvable (3D, page d'aide) : une mise en ligne l'a sans doute remplacé. On
    // recharge même pendant une partie : le joueur vient de cliquer sur « Aide », et le lien ne marcherait pas.
    window.addEventListener('vite:preloadError', () => void this.check(true))
  }
}

export const updater = new Updater()
