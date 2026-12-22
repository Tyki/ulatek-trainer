# Ula'tek : Caustic Waves trainer

Mini-jeu (SPA Vue 3) pour s'entraîner à esquiver les vagues d'Ula'tek (The Venomous Abyss, patch 12.1, Mythique),
avec un mode mage pour apprendre à Blink à travers les vagues en gérant la recharge.

Projet de fan non officiel. Tous les visuels sont générés par le code (Three.js pour la scène 3D, canvas pour les
textes), aucun asset Blizzard n'est utilisé.

**En ligne : https://tyki.github.io/ulatek-trainer/**

## Lancer le projet

```sh
npm install
npm run dev        # http://localhost:5173
npm run test:unit  # tests Vitest (moteur, géométrie, patterns)
npm run build      # type-check + build de production dans dist/
```

## Mise en ligne

Chaque push sur `main` lance le workflow `.github/workflows/deploy.yml` : tests, build, puis publication sur GitHub
Pages. Le build marche dans n'importe quel dossier (chemins relatifs) et la navigation passe par `#` (`/#/aide`),
donc aucun réglage serveur n'est nécessaire.

**Mise à jour forcée** (`src/update.ts`) : la page se recharge toute seule quand une version plus récente est en ligne.
Elle relit l'`index.html` publié à l'ouverture, à chaque retour sur l'onglet et toutes les 5 minutes, et compare les
fichiers qu'il demande (leur nom contient une empreinte du contenu) à ceux qu'elle a chargés. Pendant une partie,
le rechargement attend la pause, la réinitialisation ou, après une mort, le clic sur « Rejouer » (seule exception : ouvrir
l'aide quand la mise en ligne a remplacé son fichier). Les réglages sont conservés, pas les statistiques de la partie.
Rien de tout cela n'est actif avec `npm run dev`.

## Jouer

- **Déplacement** : ZQSD / WASD (touches physiques, donc AZERTY et QWERTY marchent) ou les flèches.
- **Saut** : `Espace`, comme en jeu : environ 1,5 m de haut, 0,8 s en l'air, direction figée jusqu'à
  l'atterrissage. Maintenue, elle enchaîne les sauts. Sauter n'évite pas les vagues (la hitbox reste au sol).
- **Orientation** : la souris. Le Blink part vers le curseur, ou dans le sens du déplacement selon le réglage.
- **Blink** : `F` par défaut, modifiable dans le panneau (touche ou bouton de souris).
- **Entrée** pour démarrer ou rejouer, **Échap** ou **P** pour la pause.
- **Niveau 2** (option du panneau) : pendant l'entraînement, taper dans l'ordre et à temps des séquences de 3 touches
  tirées au hasard (`1` à `5`, ou `1` à `5` + `E R T G C V`), pour s'entraîner à garder sa rotation en esquivant.
  Chaque touche déclenche un GCD de 1,5 s, avec la spell queue window du jeu (0,4 s). Une mauvaise touche fait
  reprendre la séquence au début et coûte un GCD ; le score « Rotation » compte les séquences réussies.

## Caméra

Le jeu s'affiche en 3D (Three.js). Le moteur, lui, reste plan : les vagues et les collisions se calculent au sol.

- **Inclinaison de la caméra** : de 89° (presque vue de dessus) à 15° (les vagues se lisent en perspective, comme
  en jeu).
- **Clic droit maintenu**, comme en jeu : la souris tourne la caméra (cap et inclinaison), et le personnage se
  tourne avec elle. Les touches de déplacement suivent la caméra : « avancer » part dans l'axe de la caméra.
  Le personnage garde cette orientation jusqu'au prochain mouvement de souris. Si le Blink est relié au clic droit,
  le clic droit reste le Blink.
- **Clic droit + clic gauche maintenus**, comme en jeu : le personnage avance dans l'axe de la caméra, et se dirige à la
  souris. Les touches latérales s'y ajoutent (course en diagonale). Indisponible si le Blink est relié au clic droit.
- **La caméra suit toujours le personnage**, comme en jeu, jusqu'à 35 m de distance.
- Three.js est téléchargé à part, une fois la page affichée : le bouton « Démarrer » attend la fin du chargement.
  Sans WebGL, un message demande d'activer l'accélération matérielle du navigateur.

## Autres joueurs (PNJ)

Sept autres joueurs, aux couleurs de leur classe, sont dans la salle (de 0 à 19, réglable dans « Joueur et aides »). Ils
courent à la même vitesse que le joueur, avec la même hitbox, évitent les vagues et vont se placer dans les soaks.

- **Esquive** : quatre fois par seconde, `src/game/npcs.ts` calcule une carte de survie commune (cases de 1,6 m, 12 s
  d'avance) : pour chaque case et chaque instant, jusqu'à quand on peut éviter toutes les vagues connues. Chaque PNJ va
  ensuite vers un point qu'il peut rejoindre sans rien traverser et d'où la carte dit qu'il s'en sortira.
- **Ce qu'ils savent** : les demi-vagues d'Ula'tek dès l'incantation, celles des spawns 2 s avant leur départ.
- **Ils ne se touchent pas** : ils évitent les places et les trajets des autres, et sont écartés à 2,3 m au besoin (un
  personnage fait 2 m de large). Le joueur, lui, n'est jamais poussé ni bloqué.
- **Ils se trompent parfois** : environ une touche tous les six casts par PNJ avec les réglages par défaut (un cast
  lance une quarantaine de vagues). Un PNJ touché flashe en rouge ; rien n'entre dans les statistiques du joueur.

## Patterns

Pour l'instant, le panneau ne propose que la phase 1 : le sélecteur de pattern est masqué. Les autres patterns
restent dans le code ; pour les remettre, il suffit de les ajouter à `OFFERED_PATTERNS` (`src/game/settings.ts`).

| Pattern | Description |
| --- | --- |
| Phase 1 : demi-vagues + spawns | 5 s d'incantation puis 12 s de canalisé. Une demi-vague en escalier du côté de l'aile levée (60 % du diamètre par défaut), puis l'autre moitié à mi-canalisé. Selon le côté de la queue, 6 points de spawn fixes (numérotés 1, 2, 3 comme sur le plan du raid) lancent chacun un éventail de 3 vagues, dans l'ordre, avec des angles tirés au hasard à chaque fois (toujours vers la plateforme). Le bout de la queue lâche aussi deux éventails, à 4 s d'écart. Ensuite, deux soaks apparaissent au bord, de chaque côté de la queue (Spectral Coils) : il faut finir dedans, pendant que les spawns 1, 2 et 3 relancent leurs éventails. |
| Phase 3 : murs avec trous | Murs pleine largeur. Chaque trou se décale d'une distance qu'on peut toujours parcourir à pied. |
| Phase 3 Mythique : vagues fléchées | Une flèche annonce le point de départ et la direction de chaque vague (Volatile Purge). |
| Mur plein (mode mage) | Mur sans trou, qu'on ne peut traverser qu'au Blink. |

Toutes les valeurs (temps de traversée des vagues, épaisseur, timings, taille de la salle, charges et recharge du
Blink…) se règlent dans le panneau et sont sauvegardées dans le `localStorage`. Dans les cartes « Vagues » et
« Queue d'Ula'tek », seule la largeur des vagues reste visible : le reste est replié sous « Paramètres avancés », avec un
badge « modifiés » quand un réglage caché n'est plus à sa valeur par défaut.

> Les timings de la phase 1 (5 s + 12 s, changement d'aile), la forme des vagues (croissants, demi-vagues du boss en
> escalier, le bord en tête) et leurs proportions viennent d'une VOD de pull Mythique. Une vague met 6 s à traverser toute la plateforme, avec une épaisseur
> d'environ 1/10 de la plateforme. La vitesse se règle donc en temps de traversée, pour garder cette
> proportion quelle que soit la taille choisie. Les points de spawn et leur ordre viennent d'un plan de raid (tables
> `SPAWNS_TAIL_LEFT` et `SPAWNS_TAIL_RIGHT` dans `src/game/patterns.ts`), confirmés par les schémas du guide ONS.
> Les deux éventails du bout de la queue et les vagues pendant les soaks ont été repérés sur la VOD (queue à gauche) ;
> le guide ONS range d'ailleurs ses schémas de spawns sous « First Soaks » / « Second Soaks ». La taille réelle de la salle en mètres et le
> moment de chaque spawn ne sont donnés nulle part : ce sont des estimations à ajuster dans le panneau. Les angles des
> éventails, eux, sont tirés au hasard à chaque spawn, toujours dans un cône qui vise la plateforme.
>
> Les distances sont en vrais mètres (1 yard = 0,9144 m) : course de base à 6,4 m/s (7 yards/s), Blink et Shimmer
> à 18,3 m (20 yards). Seuls les réglages modifiés sont sauvegardés : une nouvelle valeur par défaut s'applique donc à
> tout ce qui n'a pas été touché.

## Structure

```
src/
├── game/                  # moteur pur TypeScript, sans dépendance à Vue (testable)
│   ├── engine.ts          # boucle à pas fixe, collisions, Blink (charges/recharge), casts, stats
│   ├── patterns.ts        # génération des vagues par pattern
│   ├── geometry.ts        # vecteurs, collision cercle/vague, traversée de Blink
│   ├── npcs.ts            # autres joueurs du raid : carte de survie, choix du chemin, écartement
│   ├── renderer3d.ts      # rendu 3D (Three.js) : salle, Ula'tek, queue, vagues, joueurs ; textes sur un calque canvas
│   ├── camera3d.ts        # caméra qui suit le personnage, passage écran ↔ sol
│   ├── settings.ts        # types et valeurs par défaut des réglages
│   ├── keys.ts            # libellés et mapping clavier/souris
│   ├── qte.ts             # niveau 2 : touches et tirage des séquences de rotation
│   └── __tests__/         # tests Vitest
├── stores/settings.ts     # store Pinia (persisté)
├── update.ts              # recharge la page quand une nouvelle version est en ligne
├── components/            # GameCanvas, ConfigPanel, AdvancedSection, BlinkButton, QteBar, CooldownSwipe, CastBar,
│                          # StatsPanel, RangeField
├── views/                 # TrainerView (/) et GuideView (/aide)
└── router/index.ts
```
