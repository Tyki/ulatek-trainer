<script setup lang="ts">
import { OFFERED_PATTERNS } from '@/game/settings'
</script>

<template>
  <article class="guide">
    <h1>Comment utiliser le trainer</h1>

    <section>
      <h2>Contrôles</h2>
      <ul>
        <li>
          <kbd>Z</kbd><kbd>Q</kbd><kbd>S</kbd><kbd>D</kbd> (AZERTY), <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> (QWERTY)
          ou les flèches : déplacement. Les touches sont lues par position physique, donc les deux claviers marchent.
        </li>
        <li>
          <kbd>Espace</kbd> : saut, comme en jeu (environ 1,5 m, direction figée jusqu'à l'atterrissage). Maintenue, elle
          enchaîne les sauts. Sauter n'évite pas les vagues.
        </li>
        <li>Souris : orientation du personnage. Par défaut le Blink part vers le curseur, comme l'orientation en jeu.</li>
        <li>
          Caméra : clic droit maintenu pour la tourner, comme en jeu. Le personnage se tourne avec elle et les
          touches de déplacement suivent la caméra.
        </li>
        <li>
          Clic droit + clic gauche maintenus : le personnage avance dans l'axe de la caméra, comme en jeu (sauf si le
          Blink est relié au clic droit).
        </li>
        <li>
          Blink : <kbd>F</kbd> par défaut. Tu peux le relier à n'importe quelle touche ou à un bouton de souris
          (molette, clic droit, boutons latéraux) dans le panneau.
        </li>
        <li>
          Niveau 2 : <kbd>1</kbd> à <kbd>5</kbd> (rangée de chiffres ou pavé numérique), plus <kbd>E</kbd> <kbd>R</kbd>
          <kbd>T</kbd> <kbd>G</kbd> <kbd>C</kbd> <kbd>V</kbd> si tu choisis les lettres.
        </li>
        <li><kbd>Entrée</kbd> ou clic sur l'arène : démarrer ou rejouer. <kbd>Échap</kbd> ou <kbd>P</kbd> : pause.</li>
      </ul>
    </section>

    <section>
      <h2>Ce qui est représenté</h2>
      <ul>
        <li>
          <strong>La salle</strong> : une plateforme octogonale (côté plat face au boss, entrée au sud), entourée d'un bassin de
          venin et d'un mur à huit piliers. La taille se règle dans le panneau (distance du centre à un côté plat).
        </li>
        <li>
          <strong>Ula'tek</strong> est au nord de la plateforme. <em>Caustic Waves</em>, c'est 5 s d'incantation puis 12 s de
          canalisé. Pendant l'incantation, elle lève une aile. Au début du canalisé, une demi-vague balaie ce côté, du bord
          jusqu'un peu au-delà du centre : cours de l'autre côté. À mi-canalisé, elle baisse cette aile, lève l'autre et envoie l'autre
          moitié : repasse juste derrière la première demi-vague, ou au Blink.
        </li>
        <li>
          <strong>Les vagues</strong> sont des croissants de venin. Les pointes de chaque croissant sont un peu en retrait, et la
          zone qui touche correspond exactement à ce qui est dessiné. Les demi-vagues d'Ula'tek sont en escalier : le
          croissant du bord arrive en premier, chaque marche vers le centre est un peu en retrait.
        </li>
        <li>
          <strong>Ton personnage</strong> fait 2 m de large, à l'échelle de la salle. Le disque sombre au centre est ta
          hitbox (1 m) : une vague ne te touche que si elle l'atteint.
        </li>
        <li>
          <strong>Les autres joueurs</strong> (7 par défaut, réglable de 0 à 19 dans le panneau) sont pilotés par le jeu. Ils
          courent à ta vitesse, cherchent eux aussi à éviter les vagues et vont se placer dans les soaks. Ils ne se touchent
          jamais, et s'écartent si tu leur fonces dessus : ils ne te bloquent pas. Ils ne sont pas parfaits : un flash rouge
          signale celui qui vient de prendre une vague. Leurs touches ne comptent pas dans tes statistiques.
        </li>
        <li>
          <strong>La queue</strong> sort de l'eau au milieu du côté gauche ou droit (vu depuis le raid). Son côté décide de
          6 points de spawn autour de la plateforme, numérotés 1, 2 et 3 comme sur le plan du raid (2 points par numéro).
          Pendant le canalisé, les deux spawns n°1 partent ensemble, puis les n°2, puis les n°3. Chaque spawn lance un
          éventail de 3 grands croissants, dans des angles tirés au hasard à chaque fois, toujours vers la
          plateforme. Le repère d'un spawn pulse juste avant qu'il parte.
          En plus, le bout de la queue (repère «&nbsp;Q&nbsp;») fouette et lâche lui aussi un éventail, deux fois à 4 s
          d'écart (3,2 s puis 7,2 s après le début du canalisé, comme sur la VOD).
          <ul>
            <li>Queue à gauche : 1 = sud-est et sud, 2 = est et sud-ouest, 3 = nord-est et nord (derrière Ula'tek).</li>
            <li>Queue à droite : 1 = sud-ouest et sud-est, 2 = ouest et est (derrière la queue), 3 = nord-ouest et sud.</li>
          </ul>
        </li>
        <li>
          <strong>Les soaks de la queue</strong> sont la destination finale. Environ 2 s après la fin du canalisé, la queue
          incante <em>Spectral Coils</em> et deux soaks apparaissent au bord de la plateforme, un de chaque côté de la
          queue. Il faut être dedans quand le compte à rebours arrive à zéro (environ 10 s). Pendant ce temps, les spawns
          relancent leurs éventails dans l'ordre 1, 2 puis 3 (environ 3, 6 et 9 s après l'apparition des soaks) : il faut
          les esquiver sans sortir de son soak au mauvais moment. Gauche et droite sont vus face à la queue, comme dans les WeakAuras («&nbsp;Left Soak&nbsp;»).
          Choisis ton soak dans le panneau, ou laisse «&nbsp;au choix&nbsp;».
        </li>
        <li v-if="OFFERED_PATTERNS.includes('p3gaps')">
          <strong>Phase 3, murs avec trous</strong> : les vagues couvrent toute la largeur et il faut passer par les trous.
          D'un mur à l'autre, le trou ne se déplace jamais plus loin que ce qu'on peut parcourir à pied.
        </li>
        <li v-if="OFFERED_PATTERNS.includes('mythicArrows')">
          <strong>Phase 3 Mythique, vagues fléchées</strong> : quand Volatile Purge expire sur un soaker, une vague part dans
          la direction de sa flèche. Ici, la position et la direction des flèches sont tirées au hasard.
        </li>
        <li v-if="OFFERED_PATTERNS.includes('blinkWall')">
          <strong>Mur plein</strong> (mode mage) : un mur sans trou, à traverser uniquement au Blink. Il faut être face au
          mur, assez loin du bord de la plateforme, et blinker au bon moment.
        </li>
      </ul>
    </section>

    <section>
      <h2>Mode mage</h2>
      <p>
        Active-le dans le panneau. Le Blink téléporte instantanément (18,3 m par défaut, soit les 20 yards du jeu) et s'arrête au bord de la
        plateforme.
        Une vague ne te touche que si tu te trouves dedans : sauter par-dessus en Blink est donc sans risque, à condition de ne
        pas atterrir dedans. Chaque Blink réussi à travers une vague est compté.
      </p>
      <p>
        Les charges et la recharge se gèrent comme en jeu : la recharge démarre quand tu utilises une charge alors que tu étais
        au maximum. Les valeurs par défaut sont 1 charge et 15 s pour Blink, 2 charges et 25 s pour Shimmer. Elles changent selon
        les talents du patch 12.1, alors règle-les sur tes propres tooltips.
      </p>
    </section>

    <section>
      <h2>Niveau 2 : DPS pendant le dodge</h2>
      <p>
        À activer dans le panneau. En raid, on ne fait pas qu'esquiver : il faut continuer sa rotation. Tant que
        l'entraînement tourne, une séquence de 3 touches tirées au hasard s'affiche sous ton personnage (au-dessus quand
        tu es tout en bas de la plateforme). Tape-la dans l'ordre avant la fin du chrono, puis la suivante arrive. Une
        séquence pas finie à temps compte comme ratée.
      </p>
      <p>
        Comme en jeu, chaque touche déclenche un GCD de 1,5 s, visible par le balayage qui assombrit les touches
        puis les libère dans le sens des aiguilles d'une montre. Pendant le GCD, la prochaine touche s'éteint et se
        rallume dès qu'on peut la presser. Le bouton s'enfonce à chaque appui ; pressé trop tôt, il affiche « Pas encore
        prêt ». Une touche pressée dans
        les 0,4 dernières secondes du GCD est mise en file et part dès sa fin (spell queue window) ; plus tôt, elle ne
        fait rien. Une mauvaise touche fait reprendre la séquence au début et coûte elle aussi un GCD, sans arrêter le
        chrono. Le chrono vaut les GCD de la séquence plus une marge : 3 touches = 2 GCD (3 s) + 2 s par défaut, et il
        ne démarre qu'une fois la première touche disponible.
      </p>
      <p>
        Le score « Rotation » donne les séquences réussies sur le total, et le nombre de fautes. La touche du Blink n'est
        jamais tirée, et une touche maintenue ne compte qu'une fois. Le nombre de touches par séquence, la durée du GCD
        (réduite par la hâte) et la marge se règlent dans le panneau.
      </p>
    </section>

    <section class="warning">
      <h2>À propos des valeurs</h2>
      <p>
        Les timings de la phase 1 (5 s d'incantation, 12 s de canalisé, changement d'aile à mi-canalisé) et la forme en
        croissants viennent d'une VOD de pull Mythique. Une vague met 6 s à traverser toute la plateforme (la première
        demi-vague arrive au bord opposé quand la seconde part) et son épaisseur fait environ 1/10 de la plateforme. C'est
        pour ça que la vitesse se règle en temps de traversée : la proportion reste juste quelle que soit la taille
        choisie. Les points de spawn et
        leur ordre viennent d'un plan de raid. Le reste (taille réelle de la salle en mètres, moment de chaque spawn)
        n'est donné nulle part : ce sont des estimations, et tout se règle dans le panneau. Les angles des éventails ne se
        règlent pas : ils sont tirés au hasard à chaque spawn, toujours vers la plateforme.
      </p>
      <p>
        Les distances sont en vrais mètres. Le jeu compte en yards, que le client français affiche en « mètres » :
        1 yard = 0,9144 m. La course de base fait donc 6,4 m/s (7 yards/s) et le Blink 18,3 m (20 yards).
      </p>
      <p>
        Sources consultées :
        <a href="https://www.method.gg/guides/the-venomous-abyss/ulatek" target="_blank" rel="noopener">Method (Mythique)</a>,
        <a href="https://www.mythictrap.com/en/venomous-abyss/ulatek" target="_blank" rel="noopener">Mythic Trap</a>,
        <a href="https://www.pullcount.gg/boss/the-venomous-abyss/ulatek" target="_blank" rel="noopener">PullCount</a>.
      </p>
      <p class="muted">
        Projet de fan non officiel, sans aucun lien avec Blizzard Entertainment. Tous les visuels sont dessinés en code. Aucun
        asset du jeu n'est utilisé.
      </p>
    </section>
  </article>
</template>

<style scoped>
.guide {
  max-width: 820px;
  margin: 0 auto;
  padding: 8px 4px 48px;
  line-height: 1.6;
}

h1 {
  font-family: var(--font-title);
  color: var(--gold);
}

h2 {
  font-family: var(--font-title);
  color: var(--gold);
  font-size: 1.15rem;
  margin-top: 28px;
}

li {
  margin-bottom: 8px;
}

a {
  color: var(--venom);
}

.warning {
  margin-top: 28px;
  padding: 4px 18px 10px;
  border-radius: 10px;
  background: var(--panel);
  border: 1px solid var(--border);
}

.muted {
  color: var(--text-muted);
  font-size: 0.85rem;
}
</style>
