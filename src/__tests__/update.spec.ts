import { beforeEach, describe, expect, it, vi } from 'vitest'
import { newerVersion, RETRY_AFTER, Updater } from '@/update'

/** index.html tel que Vite le produit */
function page(script: string, style = 'index-css1.css'): string {
  return `<!DOCTYPE html><html><head><link rel="icon" href="./favicon.ico">
    <script type="module" crossorigin src="./assets/${script}"></script>
    <link rel="stylesheet" crossorigin href="./assets/${style}"></head><body><div id="app"></div></body></html>`
}

const OLD = page('index-old.js')
const NEW = page('index-new.js')

/** Ouvre une page dans le document du test. */
function open(html: string) {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  document.head.innerHTML = doc.head.innerHTML
}

function setup(online = NEW) {
  const host = {
    online,
    time: 1_000_000,
    fetchPage: vi.fn(async () => host.online),
    reload: vi.fn(),
    now: () => host.time,
  }
  return { host, updater: new Updater(host) }
}

beforeEach(() => {
  sessionStorage.clear()
  open(OLD)
})

describe('newerVersion', () => {
  it('ne signale rien quand la page ouverte est celle en ligne', () => {
    expect(newerVersion(document, OLD)).toBeNull()
  })

  it('repère un nouveau script ou une nouvelle feuille de style', () => {
    expect(newerVersion(document, NEW)).toContain('index-new.js')
    expect(newerVersion(document, page('index-old.js', 'index-css2.css'))).toContain('index-css2.css')
  })

  it('ignore les fichiers ajoutés à la page ouverte (morceau à la demande, extension)', () => {
    document.head.insertAdjacentHTML('beforeend', '<link rel="stylesheet" href="/assets/GuideView-x.css">')
    document.head.insertAdjacentHTML('beforeend', '<script type="module" src="chrome-extension://x/y.js"></script>')
    expect(newerVersion(document, OLD)).toBeNull()
  })

  it("ignore une réponse qui n'est pas l'application", () => {
    expect(newerVersion(document, '')).toBeNull()
    expect(newerVersion(document, '<h1>404</h1>')).toBeNull()
    expect(newerVersion(document, '<script type="module" src="/login.js"></script><p>Wi-Fi</p>')).toBeNull()
  })
})

describe('Updater', () => {
  it('recharge quand une nouvelle version est en ligne, pas sinon', async () => {
    const same = setup(OLD)
    await same.updater.check()
    expect(same.host.reload).not.toHaveBeenCalled()

    const { host, updater } = setup(NEW)
    await updater.check()
    expect(host.reload).toHaveBeenCalledTimes(1)
  })

  it('ne fait rien hors ligne', async () => {
    const { host, updater } = setup()
    host.fetchPage.mockRejectedValueOnce(new Error('hors ligne'))
    await updater.check()
    expect(host.reload).not.toHaveBeenCalled()
  })

  it('attend la fin de la partie', async () => {
    const { host, updater } = setup()
    updater.hold(true)
    await updater.check()
    expect(host.reload).not.toHaveBeenCalled()
    updater.hold(false)
    expect(host.reload).toHaveBeenCalledTimes(1)
  })

  it('recharge au clic sur « Rejouer » si une version attend, sinon laisse jouer', async () => {
    const { host, updater } = setup(OLD)
    updater.hold(true)
    await updater.check()
    expect(updater.apply()).toBe(false)
    host.online = NEW
    await updater.check()
    expect(updater.apply()).toBe(true)
    expect(host.reload).toHaveBeenCalledTimes(1)
  })

  it('recharge même en jeu si un morceau de la page a disparu', async () => {
    const { host, updater } = setup()
    updater.hold(true)
    await updater.check(true)
    expect(host.reload).toHaveBeenCalledTimes(1)
  })

  it("ne recharge pas en boucle si le serveur renvoie encore l'ancienne page", async () => {
    const first = setup()
    await first.updater.check()
    expect(first.host.reload).toHaveBeenCalledTimes(1)

    // Après le rechargement, la page ouverte est toujours l'ancienne.
    const { host, updater } = setup()
    await updater.check()
    expect(host.reload).not.toHaveBeenCalled()
    expect(updater.apply()).toBe(false)

    host.time += RETRY_AFTER
    await updater.check()
    expect(host.reload).toHaveBeenCalledTimes(1)
  })

  it('recharge tout de suite pour une version encore plus récente', async () => {
    await setup().updater.check()
    const { host, updater } = setup(page('index-newer.js'))
    await updater.check()
    expect(host.reload).toHaveBeenCalledTimes(1)
  })

  it('ne recharge pas sans sessionStorage (boucle impossible à éviter)', async () => {
    const spy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('refusé')
    })
    const { host, updater } = setup()
    await updater.check()
    spy.mockRestore()
    expect(host.reload).not.toHaveBeenCalled()
  })
})
