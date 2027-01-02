# AuraCode

L'IA qui pilote ton PC — propulsée par AutoAI, un produit de VTH AI.

## Installation (Windows, une commande)

Dans PowerShell :

```powershell
irm https://raw.githubusercontent.com/Grungyyt/auracode/main/scripts/install.ps1 | iex
```

Ouvre ensuite un **nouveau** terminal et tape :

```powershell
auracode
```

(Pas besoin de release GitHub : l'installeur télécharge directement les fichiers du repo. Node.js est installé automatiquement s'il manque.)

## Mise à jour automatique

AuraCode vérifie les nouvelles versions au démarrage. Pour mettre à jour :

```powershell
auracode update
```

Dans l'interface, `/update` affiche une barre de progression animée pendant au moins 3 secondes, met à jour AuraCode puis le relance automatiquement.

### Mises à jour de sécurité obligatoires

Le fichier `security.json` du dépôt indique la version minimale obligatoire (`minVersion`). Quand une mise à jour de sécurité sort et que ta version est plus ancienne, **Aura n'est plus utilisable** : le chat et les commandes sont bloqués. En ligne de commande, seuls `auracode update`, `auracode uninstall`, `--help` et `--version` fonctionnent encore ; dans l'interface, seuls `/update`, `/exit`, `/quit`, `/q` (ou `Ctrl+C`) fonctionnent. En terminal interactif, AuraCode tente la mise à jour automatique au démarrage ; sinon, lance `auracode update` puis relance AuraCode. Pendant une session, la sécurité est revérifiée toutes les 30 secondes ; au moindre blocage, la file d'attente est vidée, la réponse en cours est arrêtée, Cowork est fermé et les raccourcis (F1, F2, F3, Ctrl+P, Ctrl+O) sont désactivés. La dernière politique de sécurité connue est gardée sur le PC : sans réseau, si elle exige une version plus récente, Aura reste bloquée. Un plancher de version est aussi intégré au programme : une version plus ancienne reste bloquée même sans réseau ni fichier de cache ; à partir de **27.2.1.0.4**, chaque mise à jour de sécurité bloque les versions précédentes. Dernière mise à jour de sécurité : **27.2.2.0.4**. Le plancher intégré ne s'applique qu'aux versions qui le contiennent (27.2.2.0.4 et plus) : une version 27.2.1.0.4 sans réseau et sans fichier de cache peut encore démarrer.

## Utilisation

```powershell
auracode                  # plein écran : chat + autocomplétion /
auracode "ma question"    # réponse unique, sans interface
auracode setup            # assistant d'installation pastel
```

Dans l'interface : `/new` `/delete` `/effort` `/quota` `/image` `/copy` `/export` `/theme` `/queue` `/clear` `/help` — tape `/` pour les suggestions. La molette ou `PgUp/PgDn` remonte le chat. Pendant qu'Aura travaille, écris tes messages : `Entrée` les ajoute à la file d'attente (`/queue` pour voir, `/queue clear` pour vider). Un clic sur un lien ou un chemin de fichier existant l'ouvre dans le navigateur ou le programme par défaut (ils sont soulignés dans les messages). L'IA s'appelle **Aura** ; aucun nom de modèle n'est affiché.

**F2** affiche l'API actuelle : **AutoAI** (raison : VTH AI est down). AutoAI est un produit de VTH AI.

## Lignes et copie

Pour écrire un message sur plusieurs lignes : `Ctrl+J`, `Shift+Entrée` (si ton terminal l'envoie), `Alt+Entrée`, ou tape `\` puis `Entrée`. Pour un message qui finit par un antislash (par exemple `C:\Users\`), tape deux antislashs à la fin puis `Entrée` deux fois : le premier passe à la ligne, le second envoie le texte avec un seul antislash final. Un collage de plusieurs lignes garde les retours à la ligne sans envoyer le message. `Entrée` envoie le message complet.

`/copy` copie la dernière réponse **en entier** (même pendant qu'Aura l'écrit), avec ses retours à la ligne. `/copy 2` copie la réponse précédente et `/copy all` (ou `/copy tout`) copie toute la conversation. Sous Windows, le texte est transmis à PowerShell en Unicode et les fins de ligne sont mises en CRLF pour être collées avec les bons sauts de ligne.

## Internet

Aura peut chercher sur internet et lire des pages web. Demande par exemple « cherche sur internet … » ou « lis cette page : https://… ». Deux outils sont utilisés : `web_search` (titre, lien et extrait des résultats) et `fetch_url` (texte de la page, 8 000 caractères maximum). Sans clé, la recherche passe par DuckDuckGo Lite puis Bing ; pour une recherche plus fiable, tu peux définir la variable d'environnement `BRAVE_API_KEY` (clé de l'API Brave Search). Les liens vers le réseau local (localhost, adresses privées) sont refusés.

## Git : pull et push avec Aura

Aura sait récupérer et envoyer ton code avec Git. Demande par exemple « fais un pull », « récupère les derniers commits » ou « push mon code sur GitHub ». Deux outils sont utilisés : `git_pull` (`git pull`) et `git_push` (`git push`, avec mise en place automatique du suivi de branche au premier envoi). Aucun envoi forcé (`--force`) n'est fait et un push ne crée pas de commit à ta place. Par défaut, chaque pull ou push demande confirmation ; pour les autoriser sans confirmation : `/auto git_pull allow` et `/auto git_push allow` (ou `/auto <outil> deny|ask`). Git doit être installé et connecté à ton compte (Git Credential Manager, `gh auth login` ou clé SSH). Les modifications non commitées restent locales et sont signalées après le push.

## Nouvel An 2027

Du 31 décembre 2026 au 7 janvier 2027, AuraCode affiche des feux d'artifice au lancement pour souhaiter une bonne année 2027. Une touche passe l'animation.

## Conversations sauvegardées

Les conversations sont enregistrées sur ton PC dans `~/.auracode/conversations.json`. Quand tu relances `auracode` dans le même dossier, Aura reprend la dernière conversation avec ses messages. `/sessions` (ou `/conv`, ou Ctrl+O) ouvre la liste des conversations : choisis avec ↑↓, tape un mot pour filtrer, puis Entrée ouvre la conversation ou en crée une nouvelle. `/sessions panel` affiche le panneau latéral (Alt+n pour changer). `/resume [n]` reprend directement la n-ième conversation. `/new` démarre une conversation vide et `/clear` efface l'écran et la mémoire locale de la conversation affichée. `/delete` ouvre la liste des conversations à supprimer : choisis avec ↑↓, tape un mot pour filtrer, puis Entrée et confirme avec `o`. `/delete <n>` (1 = la plus récente) ou `/delete <début de l'identifiant>` supprime directement la conversation après confirmation. Si tu supprimes la conversation affichée, une nouvelle conversation vide s'ouvre. Les 40 dernières conversations sont conservées.

## Cowork (`/cowork`)

`/cowork` crée un chat partagé entre deux PC et un lien **https://ai.vth-mc.fr/auracode/link?id=…** valable **15 minutes maximum** (fermeture automatique à l'expiration). AuraCode ouvre aussi un nouvel onglet PowerShell avec AuraCode en mode Cowork. L'autre PC rejoint le salon avec le lien dans son navigateur, ou avec `/cowork join <id>` / `auracode --cowork <id>`. Aura répond depuis le PC hôte et tout le monde voit les mêmes messages. Commandes : `/cowork status` et `/cowork stop`.

## Plugins (`/skills`)

AuraCode a des plugins (compétences) qui donnent à Aura une méthode de travail pour un domaine : développement web, chasse de bugs, rédaction, données, terminal, Git, référencement, design, apprentissage, UI/UX Pro Max, etc. Le catalogue est sur **https://ai.vth-mc.fr/auracode/skills**.

- `/skills` ouvre le panneau des plugins : sélectionne un plugin pour l'activer ou le désactiver, ou choisis « Installer un plugin » pour prendre un plugin du catalogue en ligne. « Créer / importer mon plugin (.md) » propose un fichier ou un lien.
- `/skills install <id>` installe et active un plugin (exemple : `/skills install web-dev` ou `/skills install ui-ux-pro-max`). Un lien direct vers un fichier `.md` marche aussi : `/skills install https://…/mon-skill.md`.
- `/skills import <chemin.md>` (ou `/skills upload <chemin.md>`) installe et active un plugin depuis un fichier `.md` de ton PC. Tu peux aussi glisser-déposer le fichier dans le terminal pour obtenir son chemin.
- `/skills on <id>`, `/skills off [id]` et `/skills remove <id>` activent, désactivent ou suppriment un plugin. Plusieurs plugins peuvent être actifs en même temps.
- Ton propre plugin est un simple fichier `.md` : un titre `# Nom`, une ligne `> Description`, puis tes consignes. Les plugins sont enregistrés dans `~/.auracode/skills`. Aucun code n'est exécuté : leurs consignes sont ajoutées au prompt d'Aura. L'ancien `/skill <nom>` reste disponible.

## Notifications

AuraCode envoie une notification quand Aura termine une tâche et quand elle attend une réponse (question dans sa réponse ou confirmation avant une action). Notification système : toast Windows, centre de notifications macOS, `notify-send` sous Linux ; plus une cloche et une notification du terminal. Pour les couper : variable d'environnement `AURACODE_NO_NOTIF=1`.

## Première utilisation

Aucun compte ni connexion VTH : AuraCode utilise AutoAI (`https://autoai.vth-game.fun/v1`) avec une clé de service intégrée.

Pour utiliser une autre clé ou une autre URL : définis `AUTOAI_API_KEY` et/ou `AUTOAI_API_URL` dans ton environnement.

## Alternative (npm, tous OS avec Node 18+)

```powershell
npm i -g auracode
auracode
```

## Développement

- `cli/src/` : le vrai code — `shared.js` (commun), `backend.js` (API/agent/outils), `ui.js` (affichage terminal), `main.js` (commandes). Zéro dépendance, Node 18+.
- `cli/bin/auracode.js` : FICHIER GÉNÉRÉ (bundle) — ne pas éditer, lancer `npm run build` dans `cli/` après chaque modif de `src/`.
- `web/` : la landing page (Vercel).
- `scripts/build-exe.js` : construit `auracode.exe` via Node SEA (optionnel).
- Tests : `node cli/test-aura.js` (harnais maison, sans réseau réel, HOME isolé). Options : `--filter mot`, `--list`, `--verbose`, `--bail`, `--timeout ms`.
- Un push sur `main` avec une nouvelle version dans `cli/package.json` publie le `.exe` et la release GitHub automatiquement (un tag `vX.Y.Z` déclenche aussi le build).
