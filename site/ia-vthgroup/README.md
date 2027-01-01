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
