# Page « Plugins AuraCode » pour le site ia-vthgroup

Fichiers prêts pour le dépôt `https://github.com/Grungyyt/ia-vthgroup` (page `https://ai.vth-mc.fr/auracode/skills`).

## À copier dans le dépôt du site

1. `auracode/skills/page.tsx` → `app/auracode/skills/page.tsx`
   (ou `src/app/auracode/skills/page.tsx` si le site utilise un dossier `src/app`).
2. Tout le dossier `public/auracode/skills/` (catalogue `catalog.json` + les 10 plugins `.md` locaux ; le 11e, UI/UX Pro Max, est servi depuis son dépôt GitHub via son URL dans le catalogue) → `public/auracode/skills/`.

La page lit `/auracode/skills/catalog.json` et se rabat sur le dépôt `auracode` si le fichier local manque.
Le catalogue et les plugins sont aussi servis par GitHub, ce qui fait fonctionner `/skills` dans AuraCode avant même la mise en ligne du site.

## Lien depuis la page AuraCode (conseillé)

Sur la page `/auracode` du site, ajouter un lien vers `/auracode/skills` (bouton « Voir les plugins » ou entrée de navigation).

## Page Cowork (`/auracode/link?id=…`)

1. `auracode/link/page.tsx` → `app/auracode/link/page.tsx`
   (ou `src/app/auracode/link/page.tsx`).
2. Aucun fichier public supplémentaire : la page utilise le relais temps réel `ntfy.sh` (SSE + POST) déjà configuré côté AuraCode.

La page lit l'identifiant du salon dans l'URL (`?id=…`), affiche le compte à rebours (15 minutes maximum), le chat partagé et répond aux messages de l'hôte et d'Aura. Une fois le fichier copié et le site redéployé, le lien donné par `/cowork` s'ouvre directement dans le navigateur.

Tant que la page n'est pas en ligne, les deux PC peuvent quand même partager le chat avec AuraCode : sur l'autre PC, lancer `auracode --cowork <id>` ou taper `/cowork join <id>` dans AuraCode.
