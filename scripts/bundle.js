// Regénère cli/bin/auracode.js depuis cli/src/*.js — NE PAS ÉDITER bin/auracode.js À LA MAIN.
// Usage : node scripts/bundle.js  (ou `npm run build` dans cli/)
// La concaténation partage une seule portée (comme l'ancien monolithe) :
// aucun require() entre les morceaux, juste des builtins Node.
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..", "cli");
const PARTS = ["shared.js", "backend.js", "ui.js", "main.js"];

const BANNER = [
  "#!/usr/bin/env node",
  "/* AuraCode — agent terminal propulsé par AutoAI (https://autoai.vth-game.fun/v1), produit de VTH AI.",
  " * Zéro dépendance, Node 18+. Stockage privé : sessions sur ton VPS.",
  " * FICHIER GÉNÉRÉ — ne pas éditer. Sources : cli/src/shared.js (commun),",
  " * backend.js (API/agent/outils/auth), ui.js (affichage terminal), main.js (commandes).",
  " * Régénérer : node scripts/bundle.js (ou `npm run build` dans cli/).",
  " */",
  "",
].join("\n");

// Construit le bundle en mémoire (utilisé par le script et par les tests).
function build() {
  // Version unique : cli/package.json. Injectée dans le bundle (PKG) pour que
  // bin/auracode.js et build-exe.js soient toujours synchronisés.
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  let out = BANNER;
  for (const p of PARTS) {
    // Sortie canonique en LF, quel que soit le système (checkout Windows CRLF).
    let src = fs.readFileSync(path.join(ROOT, "src", p), "utf8").replace(/\r\n/g, "\n").replace(/\s+$/, "");
    if (p === "shared.js") {
      src = src.replace(/const PKG = \{ version: "[^"]*" \};/, `const PKG = { version: "${pkg.version}" };`);
    }
    if (!src) throw new Error("morceau vide : " + p);
    out += src + "\n";
  }
  if (!out.endsWith("\n")) out += "\n";
  return out;
}

if (require.main === module) {
  fs.writeFileSync(path.join(ROOT, "bin", "auracode.js"), build());
  console.log("OK: cli/bin/auracode.js régénéré depuis " + PARTS.join(", "));
}

module.exports = { build, PARTS };
