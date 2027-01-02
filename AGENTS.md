# AGENTS.md — Guide pour les assistants IA sur AuraCode

Ce fichier explique les règles du projet AuraCode aux assistants IA (agents) qui modifient le code.

## Présentation

- AuraCode est un assistant IA en terminal créé par VTH Group.
- L'IA s'appelle **Aura**. Ne jamais afficher de nom de modèle technique.
- Réponds à l'utilisateur en français, simplement et brièvement (ASD-STE100).
- Dépôt GitHub : `Grungyyt/auracode`. Branche principale : `main`.
- Node.js 18+ obligatoire, **zéro dépendance npm** : utiliser seulement les modules intégrés de Node.

## Structure du projet

- `cli/src/shared.js` : helpers communs, constantes, export, presse-papiers.
- `cli/src/backend.js` : API AutoAI, agent, outils, sessions, mises à jour (`checkUpdate`, `selfUpdate`, `checkSecurityUpdate`).
- `cli/src/ui.js` : interface terminal (`Screen`, `splash`, commandes, aide).
- `cli/src/main.js` : commandes CLI, `runTUI`, boucle principale.
- `cli/bin/auracode.js` : bundle généré. **Ne pas éditer à la main.**
- `cli/test-aura.js` : suite de tests (harnais maison, sans réseau réel).
- `cli/test/harness.js` : mini-harnais de tests.
- `scripts/bundle.js` : concatène `shared.js`, `backend.js`, `ui.js`, `main.js` dans `cli/bin/auracode.js` et injecte la version.
- `security.json` : politique de sécurité (version minimale obligatoire).
- `README.md` : documentation des utilisateurs.
- `.github/workflows/release-exe.yml` : lance les tests, construit `auracode.exe` et publie la release GitHub à chaque nouvelle version sur `main`.

## Règles de développement

1. Modifier les sources dans `cli/src/`, jamais `cli/bin/auracode.js` directement.
2. Après chaque modification : régénérer le bundle avec `node scripts/bundle.js` (ou `npm run build` dans `cli/`).
3. Lancer les tests : `node cli/test-aura.js` (filtre possible : `node cli/test-aura.js --filter mot`). Le test « bundle identique » échoue si le bundle n'est pas régénéré.
4. Garder la version dans `cli/package.json` au format `A.B.C.D` (exemple : `27.2.1.0.4`).
5. Ne pas ajouter de dépendance npm. Ne pas committer de secrets, jetons, `node_modules` ou fichiers temporaires.
6. Mettre à jour `README.md` pour chaque changement visible par l'utilisateur.
7. Pour livrer : commit clair en français, puis push sur `main` (le workflow publie la release). Ne pas pousser sans demande explicite.

## Mises à jour de sécurité

- `security.json` contient `minVersion` (version minimale obligatoire) et `message`.
- Au démarrage et pendant la session, le client lit `security.json`. Si la version installée est plus ancienne que le plus grand entre `minVersion` et `SECURITY_FLOOR` (plancher intégré dans `backend.js`), **Aura est bloquée** : en ligne de commande, seuls `auracode update`, `auracode uninstall`, `--help` et `--version` fonctionnent ; dans l'interface, seuls `/update`, `/exit`, `/quit`, `/q` (ou `Ctrl+C`) fonctionnent. En terminal interactif, AuraCode tente la mise à jour automatiquement au démarrage.
- Pendant une session, la sécurité est revérifiée toutes les 30 secondes. Au verrouillage : file d'attente vidée, réponse en cours annulée, Cowork arrêté, modales/confirmations fermées, raccourcis F1/F2/F3/Ctrl+P/Ctrl+O bloqués.
- La dernière politique de sécurité connue est mise en cache dans `~/.auracode/security-policy.json`. Si `security.json` est inaccessible (hors ligne, erreur HTTP), le client applique le plancher intégré puis ce cache : Aura reste bloquée si la version en cache exige une version plus récente, sinon Aura reste utilisable. Ne jamais bloquer sans politique connue ni plancher applicable.
- Ne pas ajouter de variable d'environnement ni d'option qui désactive, détourne ou modifie ce contrôle de sécurité.
- Le plancher intégré ne s'applique qu'aux versions qui le contiennent (`27.2.2.0.4` et plus) : une version `27.2.1.0.4` sans réseau et sans fichier de cache peut encore démarrer.
- Première mise à jour de sécurité : **27.2.1.0.4**. Dernière mise à jour de sécurité : **27.2.2.0.4**. Format d'une mise à jour de sécurité : `27.2.<n>.0.4` (le troisième nombre augmente à chaque mise à jour de sécurité).
- Pour publier une nouvelle mise à jour de sécurité :
  1. Augmenter la version dans `cli/package.json` (exemple : `27.2.3.0.4`).
  2. Mettre `minVersion` dans `security.json` à la même version et adapter le `message`.
  3. Mettre `SECURITY_FLOOR` dans `cli/src/backend.js` à la même version (plancher intégré qui bloque aussi les versions modifiées localement).
  4. Régénérer le bundle, lancer les tests, committer et pousser sur `main`.
  5. Le workflow publie la release ; les versions plus anciennes bloquent Aura et proposent la mise à jour.

## Tests et vérifications

- Suite complète : `node cli/test-aura.js`.
- Un seul test ou groupe : `node cli/test-aura.js --filter "sécurité"`.
- Pour vérifier l'interface : lancer le bundle dans un terminal (`node cli/bin/auracode.js`) ou utiliser un test PTY.
- Ne pas lancer de vrais appels AutoAI dans les tests : utiliser `t.mockFetch`.
