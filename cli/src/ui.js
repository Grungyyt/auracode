// cli/src/ui.js — affichage terminal : Screen, splash, modales, canvas.
// Bundlé : symboles partagés fournis par shared.js (même portée finale).

// Souligne des plages (offsets en caractères visibles) dans une ligne déjà colorée.
function underlineSpans(ansi, spans) {
  const ranges = [];
  for (const sp of (spans || []).slice().sort((a, b) => a.start - b.start)) {
    if (!sp || sp.end <= sp.start) continue;
    const last = ranges[ranges.length - 1];
    if (last && sp.start <= last.end) last.end = Math.max(last.end, sp.end);
    else ranges.push({ start: sp.start, end: sp.end });
  }
  const src = String(ansi || "");
  if (!ranges.length) return src;
  let out = "", col = 0, ri = 0, active = false, i = 0;
  while (i < src.length) {
    if (src[i] === "\x1b" && src[i + 1] === "[") {
      const m = /^\x1b\[[0-9;]*m/.exec(src.slice(i));
      if (m) {
        out += m[0];
        i += m[0].length;
        if (active) {
          const params = m[0].slice(2, -1).split(";");
          if (params.includes("0") || params.includes("24")) out += "\x1b[4m";
        }
        continue;
      }
    }
    while (active && ri < ranges.length && col >= ranges[ri].end) { out += "\x1b[24m"; active = false; ri++; }
    if (!active && ri < ranges.length && col >= ranges[ri].start && col < ranges[ri].end) { out += "\x1b[4m"; active = true; }
    out += src[i];
    col++; i++;
  }
  if (active) out += "\x1b[24m";
  return out;
}

function adLine(W) {
  const txt = "✨ Propulsé par AutoAI, un produit de VTH AI — Aura à ton service !";
  const pad = " ".repeat(Math.max(0, Math.floor((W - txt.length) / 2)));
  return pad + P.bold + P.butter + txt + P.reset;
}

function brandLine(W) {
  const plain = "Aura by VTH Group";
  const pad = " ".repeat(Math.max(0, Math.floor((W - plain.length) / 2)));
  return pad + P.bold + P.pink + "Aura" + P.reset + P.dim + " by " + P.reset + P.bold + P.sky + "VTH Group" + P.reset;
}

const PARTY_COLS = () => [P.pink, P.butter, P.mint, P.aqua, P.lavender, P.lilac, P.lemon, P.coral];
const PARTY_CH = ["*", "+", "✦", "·", "•", "×"];
// Couleur RGB pastel animée (HSL → ANSI true color) pour les titres.
const pastelColor = (deg) => {
  const h = ((((deg % 360) + 360) % 360) / 360), s = 0.85, l = 0.78;
  const f = (n) => {
    const k = (n + h * 12) % 12;
    const a = s * Math.min(l, 1 - l);
    return Math.round((l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))) * 255);
  };
  return `\x1b[38;2;${f(0)};${f(8)};${f(4)}m`;
};
const explodeRocket = (r, cols, chs) => {
  const sparks = [];
  const n = 8 + Math.floor(Math.random() * 7);
  const col = cols[Math.floor(Math.random() * cols.length)];
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const sp = 0.3 + Math.random() * 0.8;
    sparks.push({ x: r.x, y: r.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 0.2, life: 8 + Math.floor(Math.random() * 9), col, ch: chs[Math.floor(Math.random() * chs.length)] });
  }
  return sparks;
};
// Largeur d'affichage d'un caractère (emoji/CJK = 2 colonnes, marques combinantes = 0).
const charDisplayWidth = (ch) => {
  const cp = ch.codePointAt(0);
  if (cp === 0x200d || (cp >= 0x300 && cp <= 0x36f) || (cp >= 0xfe00 && cp <= 0xfe0f)) return 0;
  if ((cp >= 0x1100 && cp <= 0x115f) || (cp >= 0x2e80 && cp <= 0xa4cf) || (cp >= 0xac00 && cp <= 0xd7a3) || (cp >= 0xf900 && cp <= 0xfaff) || (cp >= 0xfe30 && cp <= 0xfe6f) || (cp >= 0xff00 && cp <= 0xff60) || (cp >= 0xffe0 && cp <= 0xffe6) || (cp >= 0x1f000 && cp <= 0x1faff)) return 2;
  return 1;
};
// Découpe un titre en caractères entiers (jamais de demi-paire seule) pour un rendu fiable.
const fireworksTitleCells = (title) => {
  const cells = [];
  for (const ch of String(title || "")) {
    const w = charDisplayWidth(ch);
    if (w === 0) { if (cells.length) cells[cells.length - 1].s += ch; continue; }
    cells.push({ s: ch, w });
  }
  return { cells, width: cells.reduce((n, c) => n + c.w, 0) };
};
async function runFireworks(screen, seconds = 7, title = "🎆 Aura 1.3 est là ! 🎆") {
  if (!process.stdout.isTTY) return;
  const W = process.stdout.columns || 80, H = process.stdout.rows || 24;
  const cols = PARTY_COLS(), chs = PARTY_CH;
  let rockets = [], sparks = [];
  let stopped = false;
  let cleanupKeys = null;
  if (screen) {
    screen.celebrating = true;
  } else if (process.stdin.isTTY) {
    try {
      readline.emitKeypressEvents(process.stdin);
      process.stdin.setRawMode(true);
      process.stdin.resume();
      const onKey = () => { stopped = true; };
      process.stdin.on("keypress", onKey);
      cleanupKeys = () => {
        try { process.stdin.removeListener("keypress", onKey); } catch { /* ignore */ }
        try { if (process.stdin.isTTY) process.stdin.setRawMode(false); } catch { /* ignore */ }
        try { process.stdin.pause(); } catch { /* ignore */ }
      };
    } catch { /* ignore */ }
  }
  const t0 = Date.now();
  process.stdout.write("\x1b[?25l");
  try {
    while (!stopped && !(screen && !screen.celebrating) && Date.now() - t0 < seconds * 1000) {
      if (rockets.length < 3 && Math.random() < 0.35) {
        const left = Math.random() < 0.5;
        rockets.push({ x: left ? 1 + Math.random() * 3 : W - 4 + Math.random() * 3, y: H - 1, vy: -(0.7 + Math.random() * 0.5), fuse: 6 + Math.floor(Math.random() * 6) });
      }
      const grid = Array.from({ length: H }, () => new Array(W).fill(" "));
      const put = (x, y, s) => {
        const xi = Math.round(x), yi = Math.round(y);
        if (xi >= 0 && xi < W && yi >= 0 && yi < H) grid[yi][xi] = s;
      };
      const nextRockets = [];
      for (const r of rockets) {
        r.y += r.vy; r.fuse--;
        if (r.fuse <= 0 || r.y < H * 0.2) sparks.push(...explodeRocket(r, cols, chs));
        else { put(r.x, r.y, P.butter + "↑" + P.reset); nextRockets.push(r); }
      }
      rockets = nextRockets;
      sparks = sparks.filter((p) => p.life > 0 && p.y < H && p.x > -2 && p.x < W + 2);
      for (const p of sparks) {
        p.x += p.vx; p.y += p.vy; p.vy += 0.05; p.life--;
        put(p.x, p.y, (p.life < 4 ? P.dim : p.col) + p.ch + P.reset);
      }
      const frame = Math.floor((Date.now() - t0) / 110);
      const tc = fireworksTitleCells(title);
      const row = grid[Math.floor(H / 2)];
      let tx = Math.floor((W - tc.width) / 2);
      for (let i = 0; i < tc.cells.length; i++) {
        const c = tc.cells[i];
        // Texte RGB pastel : chaque lettre a sa teinte, qui glisse à chaque frame.
        const col = pastelColor((i / Math.max(1, tc.cells.length)) * 360 + frame * 40);
        if (c.w === 2) {
          if (tx >= 0 && tx + 1 < W) { row[tx] = P.bold + col + c.s + P.reset; row[tx + 1] = ""; }
        } else if (tx >= 0 && tx < W) {
          row[tx] = P.bold + col + c.s + P.reset;
        }
        tx += c.w;
      }
      process.stdout.write("\x1b[H" + grid.map((row) => row.join("")).join("\n"));
      await sleep(110);
    }
  } finally {
    if (screen) screen.celebrating = false;
    if (cleanupKeys) cleanupKeys();
    process.stdout.write("\x1b[?25h");
  }
}

const TIPS = [
  "Astuce : / + Tab complète les commandes",
  "Astuce : @fichier joint un fichier au message",
  "Astuce : Ctrl+P palette • F1 aide • F2 API",
  "Astuce : /timer 25m + /todo pour rester focus",
  "Astuce : Échap interrompt une réponse en cours",
  "Astuce : /export html sauve la conversation",
];

async function splash(securityPromise = checkSecurityUpdate()) {
  // Écran de lancement plein écran : logo centré + vérifications auto (mise à jour, sécurité).
  // Retourne { latest, security } : dernière version dispo et éventuel blocage de sécurité.
  if (!process.stdout.isTTY) {
    console.log(`AuraCode v${PKG.version}`);
    const [latest, security] = await Promise.all([checkUpdate(), Promise.resolve(securityPromise).catch(() => undefined)]);
    return { latest, security };
  }
  const W = process.stdout.columns || 80;
  const H = process.stdout.rows || 24;
  const center = (text, color) => {
    const pad = " ".repeat(Math.max(0, Math.floor((W - text.length) / 2)));
    return pad + (color ? P[color] + text + P.reset : text);
  };
  const block = [
    ...ART_LINES.map((ln) => {
      const pad = " ".repeat(Math.max(0, Math.floor((W - ln.length) / 2)));
      return pad + gradText(ln);
    }),
    center("L'IA qui pilote (vraiment) ton PC — By VTH Group", "sky"),
    "",
    center(`v${PKG.version}`, "dim"),
    center(`build ${buildId()}`, "dim"),
    center(TIPS[Math.floor(Math.random() * TIPS.length)], "dim"),
    "",
  ];
  block.splice(block.length - 1, 0, brandLine(W));
  block.splice(block.length - 1, 0, adLine(W));
  const topPad = Math.max(0, Math.floor((H - block.length - 1) / 2));
  const statusRow = topPad + block.length + 1;
  process.stdout.write("\x1b[?25l\x1b[2J\x1b[H");
  process.stdout.write("\n".repeat(topPad));
  for (const ln of block) process.stdout.write(ln + "\n");
  const setStatus = (txt, color, rowOff = 0) => {
    const pad = " ".repeat(Math.max(0, Math.floor((W - txt.length) / 2)));
    process.stdout.write(`\x1b[${statusRow + rowOff};1H\x1b[K` + pad + (color ? P[color] + txt + P.reset : txt));
  };
  const frames = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
  const BAR_W = 26;
  const bar = (p) => "█".repeat(Math.round(p * BAR_W)) + "─".repeat(BAR_W - Math.round(p * BAR_W));
  // Phase 1 (2 s) : connexion à AutoAI (produit de VTH AI) + barre de progression.
  const healthP = autoaiHealth(5000);
  const t0 = Date.now();
  await new Promise((res) => {
    const iv = setInterval(() => {
      const p = Math.min(1, (Date.now() - t0) / 2000);
      const fi = Math.floor(Date.now() / 80) % frames.length;
      setStatus(`${frames[fi]} Vérification AutoAI (produit de VTH AI)  ${bar(p)}`, "lavender", 0);
      if (p >= 1) { clearInterval(iv); res(); }
    }, 50);
  });
  const cloudOk = await healthP;
  setStatus(cloudOk ? "✓ AutoAI prêt — produit de VTH AI" : "… AutoAI injoignable — vérifie ta connexion", cloudOk ? "mint" : "peach", 0);
  // Phase 2 (2 s) : vérification des mises à jour et de la sécurité.
  let latest = undefined, security = undefined, done = false, secDone = false;
  const t1 = Date.now();
  checkUpdate().then((v) => { latest = v; done = true; });
  Promise.resolve(securityPromise).then((v) => { security = v; secDone = true; }, () => { secDone = true; });
  await new Promise((res) => {
    const iv = setInterval(() => {
      if (done && secDone && Date.now() - t1 >= 2000) { clearInterval(iv); res(); return; }
      const fi = Math.floor(Date.now() / 80) % frames.length;
      setStatus(`${frames[fi]} Vérification des mises à jour et de la sécurité…`, "lavender", 1);
    }, 80);
  });
  if (security) setStatus(`⛔ Mise à jour de sécurité ${security.version} obligatoire — installation...`, "peach", 1);
  else if (latest === undefined) setStatus("? Impossible de vérifier (hors ligne ?)", "peach", 1);
  else if (latest) setStatus(`↓ Mise à jour ${latest} disponible — tape /update dans le chat`, "lemon", 1);
  else setStatus(`✓ À jour (v${PKG.version})`, "mint", 1);
  await sleep(900);
  process.stdout.write("\x1b[?25h");
  return { latest, security };
}

function choose(prompt, options) {
  const pickNumbered = () => new Promise((resolve) => {
    console.log(pastel("lavender", "◆ " + prompt));
    options.forEach((o, i) => console.log(`  ${i + 1}. ${o.label}${o.desc ? "  —  " + o.desc : ""}`));
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.question("Numéro : ", (a) => {
      rl.close();
      const n = parseInt(a.trim(), 10);
      resolve(n >= 1 && n <= options.length ? options[n - 1].value : null);
    });
  });
  if (!process.stdin.isTTY) return pickNumbered();
  return new Promise((resolve) => {
    let idx = 0;
    readline.emitKeypressEvents(process.stdin);
    process.stdin.setRawMode(true);
    const render = () => {
      console.clear();
      console.log(P.bold + P.lavender + "◆ " + prompt + P.reset + "\n");
      options.forEach((o, i) => {
        const active = i === idx;
        const prefix = active ? pastel("pink", "❯ ") : "  ";
        const name = active ? P.bold + P.lemon + o.label + P.reset : P.dim + o.label + P.reset;
        console.log(prefix + name + (o.desc ? P.dim + "  —  " + o.desc + P.reset : ""));
      });
      console.log("\n" + P.dim + "↑↓ naviguer • Entrée valider • Échap annuler" + P.reset);
    };
    const cleanup = () => {
      process.stdin.removeListener("keypress", onKey);
      if (process.stdin.isTTY) process.stdin.setRawMode(false);
    };
    const onKey = (str, key) => {
      if (key.name === "up") { idx = (idx - 1 + options.length) % options.length; render(); }
      else if (key.name === "down") { idx = (idx + 1) % options.length; render(); }
      else if (key.name === "return") { cleanup(); console.clear(); resolve(options[idx].value); }
      else if (key.name === "escape" || (key.ctrl && key.name === "c")) { cleanup(); console.clear(); resolve(null); }
    };
    process.stdin.on("keypress", onKey);
    render();
  });
}

// ---------- Écran d'installation ----------
async function cmdSetup() {
  console.clear();
  pastelBox("Bienvenue dans AuraCode — installation", [
    pastel("sky", "Configuration en 2 étapes, couleurs pastel incluses."),
    "",
  ]);
  // 1. AutoAI : clé de service intégrée (produit de VTH AI), aucune saisie nécessaire.
  console.log("\n" + pastel("lavender", `◆ Étape 1/2 — ${AUTOAI_PRODUCT} (produit de ${AUTOAI_VENDOR}) : clé de service intégrée`));
  console.log(pastel("sky", `  API : ${API}`));
  const key = getKey();
  if (!key) { console.log(pastel("pink", "Clé AutoAI absente, installation annulée.")); return; }

  // 2. Effort (avec temps et coût visibles). Aucun nom de modèle affiché : l'IA s'appelle Aura.
  console.log("");
  let effort = "middle";
  if (process.stdin.isTTY) {
    effort = (await choose("Étape 2/2 — Niveau de réflexion", [
      { value: "low", label: "Low", desc: "~5-10s • 256 tokens • coût x1 • réponses courtes" },
      { value: "middle", label: "Middle", desc: "~15-30s • 512 tokens • coût x1 • équilibré" },
      { value: "high", label: "High", desc: "~1-2 min • 1024 tokens • coût x1.5 • détaillé" },
      { value: "xhigh", label: "XHigh", desc: "~2-4 min • 1536 tokens • coût x2 • réflexion maximale" },
    ])) || "middle";
  } else {
    console.log(pastel("sky", `  Mode non interactif : effort ${effort}.`));
  }

  const cfg = loadJson(CONFIG_FILE, {});
  if (!cfg.model) cfg.model = AUTOAI_DEFAULT_MODEL;
  cfg.effort = effort;
  saveJson(CONFIG_FILE, cfg);

  console.log("\n" + pastel("sky", "◆ Test d'AutoAI..."));
  try {
    const ok = await autoaiHealth(8000);
    if (!ok) throw new Error("AutoAI injoignable");
    console.log(pastel("mint", `✓ ${AUTOAI_PRODUCT} opérationnel — produit de ${AUTOAI_VENDOR}. Aucune connexion VTH requise.`));
  } catch (e) {
    console.log(pastel("pink", "✗ Échec : " + e.message + " (vérifie ta connexion)"));
    return;
  }
  pastelBox("Installation terminée ✓", [
    `${AURA_NAME} est prête — effort : ${pastel("lemon", effort)}`,
    "",
    "Lance " + P.bold + "auracode" + P.reset + " pour discuter avec ton PC.",
  ]);
}

// ---------- Commandes slash (avec autocomplétion) ----------
const COMMANDS = [
  { name: "/new", desc: "Nouvelle conv" },
  { name: "/delete", desc: "Supprimer une conversation : /delete [n|id]" },
  { name: "/effort", desc: "Voir / changer l'effort", values: ["low", "middle", "high", "xhigh"] },
  { name: "/lang", desc: "Langue des réponses", values: ["fr", "en"] },
  { name: "/theme", desc: "Thème de couleur", values: ["pastel", "sunset", "ocean", "mono", "opencode"] },
  { name: "/sessions", desc: "Changer de conversation (Entrée ouvrir)" },
  { name: "/account", desc: "Panneau de session (F3)" },
  { name: "/retry", desc: "Relancer la dernière réponse" },
  { name: "/compact", desc: "Garder les N derniers blocs (/compact 20)" },
  { name: "/queue", desc: "File d'attente : /queue [clear]" },
  { name: "/stats", desc: "Stats de la session" },
  { name: "/doctor", desc: "Diagnostic connexion" },
  { name: "/quota", desc: "Afficher ton quota global" },
  { name: "/image", desc: "Générer une image : /image <texte>" },
  { name: "/image13", desc: "Image flagship : /image13 <texte>" },
  { name: "/bash", desc: "Commande shell (confirmation)" },
  { name: "/read", desc: "Lire un fichier : /read <chemin>", files: true },
  { name: "/ls", desc: "Lister un dossier : /ls [dossier]", files: true },
  { name: "/write", desc: "Écrire un fichier : /write <chemin> … /end", files: true },
  { name: "/run", desc: "Exécuter le dernier bloc de code" },
  { name: "/undo", desc: "Annuler la dernière écriture" },
  { name: "/search", desc: "Chercher du texte : /search <motif>" },
  { name: "/open", desc: "Ouvrir fichier/dossier", files: true },
  { name: "/sysinfo", desc: "Infos du PC" },
  { name: "/copy", desc: "Copier une réponse ou tout : /copy [n|all]" },
  { name: "/export", desc: "Sauver en markdown : /export [fichier]" },
  { name: "/update", desc: "Mettre à jour et relancer" },
  { name: "/uninstall", desc: "Désinstaller le programme" },
  { name: "/calc", desc: "Calculatrice : /calc (2+3)*4" },
  { name: "/meteo", desc: "Météo : /meteo [ville]" },
  { name: "/trad", desc: "Traduire : /trad fr en bonjour" },
  { name: "/timer", desc: "Minuteur : /timer 25m repos" },
  { name: "/stoptimer", desc: "Arrêter le minuteur" },
  { name: "/note", desc: "Noter vite : /note <texte>" },
  { name: "/notes", desc: "Voir les notes" },
  { name: "/unnote", desc: "Supprimer une note : /unnote <n>" },
  { name: "/todo", desc: "Tâche : /todo <texte>" },
  { name: "/todos", desc: "Voir les tâches" },
  { name: "/todook", desc: "Cocher : /todook <n>" },
  { name: "/tododel", desc: "Supprimer : /tododel <n>" },
  { name: "/ping", desc: "Latence API" },
  { name: "/top", desc: "Gros fichiers du dossier" },
  { name: "/find", desc: "Chercher dans l'historique" },
  { name: "/whoami", desc: "Utilisateur local (sans compte)" },
  { name: "/banner", desc: "Logo AuraCode" },
  { name: "/de", desc: "Lancer un dé" },
  { name: "/piece", desc: "Pile ou face" },
  { name: "/bg", desc: "Tâche shell en fond : /bg <cmd>" },
  { name: "/jobs", desc: "Tâches de fond" },
  { name: "/fg", desc: "Voir sortie : /fg <id>" },
  { name: "/plan", desc: "Plan d'action : /plan <tâche>" },
  { name: "/go", desc: "Exécute l'étape suivante" },
  { name: "/goall", desc: "Exécute tout le plan" },
  { name: "/macro", desc: "Macros : /macro add <nom> <texte>" },
  { name: "/conv", desc: "Conversations locales (modale)" },
  { name: "/review", desc: "Relit du code : /review [fichier]" },
  { name: "/persona", desc: "Instructions perso : /persona <texte>" },
  { name: "/head", desc: "Début de fichier : /head [n] <f>" },
  { name: "/tail", desc: "Fin de fichier : /tail [n] <f>" },
  { name: "/wc", desc: "Lignes/mots : /wc <f>" },
  { name: "/diff", desc: "Diff de 2 fichiers" },
  { name: "/env", desc: "Variables d'environnement" },
  { name: "/disk", desc: "Poids du dossier" },
  { name: "/count", desc: "Lignes de code par langage" },
  { name: "/tree", desc: "Arbre du dossier" },
  { name: "/recent", desc: "Fichiers récents" },
  { name: "/zip", desc: "Archive : /zip <src> [dest]" },
  { name: "/unzip", desc: "Extrait : /unzip <f> [dir]" },
  { name: "/serve", desc: "Serveur fichiers : /serve [port]" },
  { name: "/unserve", desc: "Coupe le serveur" },
  { name: "/explain", desc: "Explique du code : /explain [f]" },
  { name: "/test", desc: "Lance les tests du projet" },
  { name: "/git", desc: "État git" },
  { name: "/commit", desc: "Propose un message de commit" },
  { name: "/history", desc: "Historique des prompts" },
  { name: "/share", desc: "Partage la conversation (lien)" },
  { name: "/cowork", desc: "Chat partagé (lien 15 min max)", values: ["join", "status", "stop"] },
  { name: "/uptime", desc: "Durée session + versions" },
  { name: "/prompt", desc: "Voir le protocole envoyé" },
  { name: "/fix", desc: "Répare : session, update" },
  { name: "/date", desc: "Date et heure" },
  { name: "/uuid", desc: "UUID aléatoire" },
  { name: "/pass", desc: "Mot de passe sûr : /pass [n]" },
  { name: "/encode", desc: "Encode : /encode b64|url|hex <t>" },
  { name: "/decode", desc: "Décode : /decode b64|url|hex <t>" },
  { name: "/json", desc: "Valide/embellit du JSON" },
  { name: "/upper", desc: "MAJUSCULES" },
  { name: "/lower", desc: "minuscules" },
  { name: "/len", desc: "Taille d'un texte" },
  { name: "/slug", desc: "Slugifie : /slug <texte>" },
  { name: "/sort", desc: "Trie : /sort a,b,c" },
  { name: "/shuffle", desc: "Mélange : /shuffle a,b,c" },
  { name: "/cal", desc: "Calendrier du mois" },
  { name: "/chrono", desc: "Chronomètre" },
  { name: "/table", desc: "Tableau : /table a,b;c,d" },
  { name: "/tva", desc: "TTC : /tva <prix> [taux]" },
  { name: "/8ball", desc: "Boule magique" },
  { name: "/lorem", desc: "Faux texte : /lorem [n]" },
  { name: "/rainbow", desc: "Texte arc-en-ciel" },
  { name: "/cowsay", desc: "Vache qui parle" },
  { name: "/feux-artifice-test", desc: "Feux d'artifice (démo)" },
  { name: "/mkdir", desc: "Crée un dossier : /mkdir <chemin>", files: true },
  { name: "/touch", desc: "Crée un fichier vide : /touch <chemin>", files: true },
  { name: "/resume", desc: "Reprend : /resume [n] (défaut dernière)" },
  { name: "/rewind", desc: "Annule une écriture : /rewind [n|liste]" },
  { name: "/init", desc: "Crée AURA.md (mémoire projet)" },
  { name: "/cost", desc: "Coût estimé de la session" },
  { name: "/skills", desc: "Plugins : installer, activer, créer", values: ["list", "install", "import", "create", "on", "off", "remove", "catalog", "web"] },
  { name: "/skill", desc: "Alias : activer un plugin", skills: true },
  { name: "/auto", desc: "Règle auto : /auto <outil> <allow|deny|ask>" },
  { name: "/permissions", desc: "Voir les règles auto" },
  { name: "/admin-stats", desc: "Indisponible avec AutoAI" },
  { name: "/admin-sandbox", desc: "Indisponible avec AutoAI" },
  { name: "/reach", desc: "Test RPC Discord (diagnostic)" },
  { name: "/allow", desc: "Toujours autoriser : /allow <outil>" },
  { name: "/deny", desc: "Toujours refuser : /deny <outil>" },
  { name: "/clear", desc: "Effacer l'écran" },
  { name: "/help", desc: "Aide" },
  { name: "/exit", desc: "Quitter" },
];

// Commande traitée tout de suite même quand Aura travaille (le reste va dans la file).
function handleBusyCommand(screen, line) {
  if (/^\/queue\s+(clear|vider|vide|reset)\s*$/i.test(line)) {
    const n = screen.queue.length;
    screen.queue = [];
    screen.sys(n ? `File d'attente vidée (${n}).` : "File d'attente déjà vide.");
    return true;
  }
  return false;
}

// Arguments d'une commande /skills : guillemets et\ escapés gardent les espaces (/skills import "/tmp/Mon Plugin.md" ou Mon\ Plugin.md).
function parseSkillArgs(s) {
  const out = [];
  const str = String(s || "");
  let cur = "", quote = "", has = false;
  for (let i = 0; i < str.length; i++) {
    const c = str[i];
    if (quote) {
      if (c === quote) { quote = ""; continue; }
      if (c === "\\" && quote === '"' && i + 1 < str.length && (str[i + 1] === '"' || str[i + 1] === "\\")) { cur += str[++i]; continue; }
      cur += c;
      continue;
    }
    if ((c === '"' || c === "'") && !has) { quote = c; has = true; continue; }
    if (c === "\\" && i + 1 < str.length && /[\s"'\\]/.test(str[i + 1])) { cur += str[++i]; has = true; continue; }
    if (/\s/.test(c)) { if (has) { out.push(cur); cur = ""; has = false; } continue; }
    cur += c;
    has = true;
  }
  if (has) out.push(cur);
  return out;
}

async function handleSkillsCommand(screen, arg) {
  // /skills : panneau des plugins installés, catalogue en ligne, activation, retrait.
  const parts = parseSkillArgs(arg);
  const sub = (parts[0] || "").toLowerCase();
  const rest = parts.slice(1);
  const siteLabel = "🌐 Ouvrir " + SKILLS_SITE.replace(/^https?:\/\//, "");
  const isOn = (id) => skillsIsActive(id);
  const openSite = async () => {
    screen.sys("Catalogue des plugins : " + SKILLS_SITE);
    try { await openUrl(SKILLS_SITE); screen.sys("Page ouverte dans ton navigateur."); }
    catch { screen.sys("Ouvre ce lien dans ton navigateur pour parcourir les plugins."); }
  };
  const printList = () => {
    const all = listSkills();
    if (!all.length) {
      screen.sys("Aucun plugin installé. Ouvre " + SKILLS_SITE + " ou tape /skills pour en installer un.");
      return;
    }
    screen.sys(`Plugins installés (${all.length}) — ● actif, ○ inactif :`);
    all.forEach((s) => screen.sys(`  ${isOn(s.id) ? "●" : "○"} ${s.id} — ${s.name}${s.desc ? " : " + s.desc : ""}`));
    screen.sys("Activer/désactiver : /skills on <id> | /skills off <id> · Panneau : /skills");
  };
  function showOwnMenu() {
    // Créer son propre plugin : un simple fichier .md, importé du PC ou pris par son lien direct.
    const items = [
      { label: "📄 Importer un fichier .md (chemin local)", value: "own:file" },
      { label: "🔗 Installer avec un lien .md", value: "own:link" },
    ];
    screen.openModal("Mon plugin (.md) — Entrée choisir", items, async (v) => {
      if (!v) { screen.render(); return; }
      if (v === "own:file") {
        screen.sys("Import : tape le chemin d'un fichier .md (ou glisse le fichier dans le terminal), puis Entrée.");
        if (screen.input !== undefined) {
          screen.input = "/skills import ";
          screen.cursor = screen.input.length;
          if (typeof screen.updateCompletion === "function") screen.updateCompletion();
          screen.render();
        }
        return;
      }
      if (v === "own:link") {
        screen.sys("Lien : colle l'adresse directe d'un fichier .md (https://…/mon-skill.md), puis Entrée.");
        if (screen.input !== undefined) {
          screen.input = "/skills install ";
          screen.cursor = screen.input.length;
          if (typeof screen.updateCompletion === "function") screen.updateCompletion();
          screen.render();
        }
      }
    });
  }
  function showInstalled() {
    const items = listSkills().map((s) => ({
      label: `${isOn(s.id) ? "●" : "○"} ${s.id} — ${s.name}`.slice(0, 56),
      value: "toggle:" + s.id,
    }));
    items.push({ label: "＋ Installer un plugin (catalogue)", value: "__catalog" });
    items.push({ label: "＋ Créer / importer mon plugin (.md)", value: "__own" });
    items.push({ label: siteLabel, value: "__site" });
    screen.openModal("Plugins — Entrée activer/désactiver", items, async (v) => {
      if (!v) { screen.render(); return; }
      if (v === "__site") { await openSite(); return; }
      if (v === "__catalog") { await showCatalog(); return; }
      if (v === "__own") { showOwnMenu(); return; }
      if (!v.startsWith("toggle:")) return;
      const id = v.slice(7);
      const on = !isOn(id);
      skillsActivate(id, on);
      const hit = listSkills().find((s) => s.id.toLowerCase() === id.toLowerCase());
      screen.sys(`${on ? "Plugin activé" : "Plugin désactivé"} : ${id}${hit ? " — " + hit.name : ""}`);
      showInstalled();
    });
  }
  async function showCatalog() {
    screen.busy = true; screen.render();
    let cat = null;
    try { cat = await skillsCatalogFetch(); }
    catch (e) {
      screen.busy = false;
      screen.sys("Catalogue indisponible (" + e.message + "). Ouvre " + SKILLS_SITE + " ou tape /skills install <id>.");
      return;
    }
    screen.busy = false;
    const renderCatalog = () => {
      const installed = new Set(listSkills().map((s) => s.id.toLowerCase()));
      const items = cat.plugins.map((p) => {
        const have = installed.has(p.id.toLowerCase());
        const mark = !have ? "＋" : isOn(p.id) ? "●" : "○";
        const label = `${mark} ${p.icon ? p.icon + " " : ""}${p.name} — ${p.desc || p.id}`;
        return { label: label.slice(0, 56), value: "install:" + p.id };
      });
      items.push({ label: siteLabel, value: "__site" });
      screen.openModal("Plugins en ligne — Entrée installer", items, async (v) => {
        if (!v) { screen.render(); return; }
        if (v === "__site") { await openSite(); return; }
        if (!v.startsWith("install:")) return;
        const id = v.slice(8);
        if (installed.has(id.toLowerCase())) {
          screen.sys(`Déjà installé : ${id} — active-le ou désactive-le avec /skills.`);
          renderCatalog();
          return;
        }
        screen.busy = true; screen.render();
        try {
          const r = await skillsInstall(id);
          screen.busy = false;
          screen.sys(`Plugin installé et activé : ${r.id} — ${r.name}${r.desc ? " : " + r.desc : ""}`);
        } catch (e) {
          screen.busy = false;
          screen.sys("Installation impossible : " + e.message);
        }
        renderCatalog();
      });
    };
    renderCatalog();
  }
  if (!sub) { showInstalled(); return; }
  if (["list", "ls", "status", "liste"].includes(sub)) { printList(); return; }
  if (["help", "aide", "?"].includes(sub)) {
    screen.sys("Plugins : /skills [list | install <id|lien.md|fichier.md> | import <fichier.md> | create | on <id> | off [id] | remove <id> | catalog | web]");
    screen.sys("Mon plugin : un simple fichier .md (titre # Nom, ligne > Description, consignes).");
    screen.sys("Sans argument : panneau (Entrée active/désactiver). Catalogue : " + SKILLS_SITE);
    return;
  }
  if (["catalog", "catalogue", "browse", "online", "get"].includes(sub)) { await showCatalog(); return; }
  if (["site", "web", "open", "browser", "ouvrir", "page"].includes(sub)) { await openSite(); return; }
  const ownSubs = ["install", "add", "ajouter", "import", "upload", "importer", "create", "créer", "creer", "new", "nouveau"];
  if (ownSubs.includes(sub)) {
    const isCreate = ["create", "créer", "creer", "new", "nouveau"].includes(sub);
    const isImport = ["import", "upload", "importer"].includes(sub);
    if (!rest.length) {
      if (isCreate) { showOwnMenu(); return; }
      if (isImport) { screen.sys("Usage : /skills import <chemin.md>  (glisse le fichier .md dans le terminal pour obtenir son chemin)"); return; }
      await showCatalog(); return;
    }
    screen.busy = true; screen.render();
    // Un chemin local non échappé avec espaces (/skills import /tmp/Mon Plugin.md) est reconstitué.
    const tokens = isImport && rest.length > 1 && !/\.(md|markdown)$/i.test(rest[0]) ? [rest.join(" ")] : rest;
    for (const token of tokens) {
      try {
        const r = await skillsInstall(token);
        screen.sys(`${r.replaced ? "Plugin remplacé et activé" : "Plugin installé et activé"} : ${r.id} — ${r.name}.`);
      } catch (e) { screen.sys(`Échec (${token}) : ${e.message}`); }
    }
    screen.busy = false; screen.render();
    return;
  }
  if (["on", "enable", "activer", "off", "disable", "désactiver", "desactiver"].includes(sub)) {
    const on = ["on", "enable", "activer"].includes(sub);
    if (!rest.length) {
      if (on) { screen.sys("Usage : /skills on <id>"); return; }
      skillsSetActive([]);
      screen.sys("Tous les plugins sont désactivés.");
      return;
    }
    for (const token of rest) {
      const hit = skillsFind(token);
      if (!hit) {
        if (on) screen.sys(`Plugin non installé : ${token}. Installe-le avec /skills install ${cleanSkillId(token) || token}.`);
        else screen.sys(`Plugin non installé : ${token}`);
        continue;
      }
      if (isOn(hit.id) === on) { screen.sys(`${on ? "Déjà actif" : "Déjà inactif"} : ${hit.id} — ${hit.name}`); continue; }
      skillsActivate(hit.id, on);
      screen.sys(on ? `Plugin activé : ${hit.id} — ${hit.name} (injecté à chaque réponse).` : `Plugin désactivé : ${hit.id} — ${hit.name}`);
    }
    screen.render();
    return;
  }
  if (["remove", "rm", "uninstall", "delete", "del", "supprimer"].includes(sub)) {
    if (!rest.length) { screen.sys("Usage : /skills remove <id>"); return; }
    for (const token of rest) {
      const hit = skillsFind(token);
      if (!hit) { screen.sys(`Plugin non installé : ${token}`); continue; }
      skillRemove(hit.id);
      screen.sys(`Plugin supprimé : ${hit.id} — ${hit.name}`);
    }
    screen.render();
    return;
  }
  screen.sys("Usage : /skills [list | install <id|lien.md|fichier.md> | import <fichier.md> | create | on <id> | off [id] | remove <id> | catalog | web]");
}

// Progression (%) de la barre de /update : 0→95 % sur la durée minimale, puis 95→100 % quand le travail est fini.
const updateProgressPct = (elapsedMs, minMs, finishStartMs = null, finishMs = 320) => {
  const min = Math.max(1, Number(minMs) || 3000);
  const t = Math.max(0, Number(elapsedMs) || 0);
  const start = finishStartMs == null ? t : Math.max(0, Number(finishStartMs) || 0);
  const k0 = Math.min(1, start / min);
  const base = 95 * (1 - Math.pow(1 - k0, 3));
  if (finishStartMs == null) return Math.round(base);
  const k = Math.min(1, Math.max(0, (t - start) / Math.max(1, Number(finishMs) || 320)));
  return Math.round(base + (100 - base) * k);
};

// Anime la barre de mise à jour sur l'écran TUI ; attend la fin du travail ET au moins minMs (3000 par défaut).
// En cas d'erreur : étape « Échec de la mise à jour… », barre plafonnée à 95 %, pas de 100 % ni de « Redémarrage ».
async function runUpdateAnimation(screen, work, opts = {}) {
  const minMs = Math.max(0, opts.minMs != null ? Number(opts.minMs) : 3000);
  const finishMs = Math.max(1, opts.finishMs != null ? Number(opts.finishMs) : 320);
  const frameMs = Math.max(1, opts.frameMs != null ? Number(opts.frameMs) : 70);
  const title = opts.title || "Mise à jour d'AuraCode";
  const doneStage = opts.doneStage || "Redémarrage d'AuraCode…";
  const errorStage = opts.errorStage || "Échec de la mise à jour…";
  const t0 = Date.now();
  let workDone = false, workErr = null, result;
  Promise.resolve(work).then((r) => { result = r; workDone = true; }, (e) => { workErr = e; workDone = true; });
  let finishStart = null, frame = 0, failedFinal = false;
  const getStage = () => {
    try { return typeof opts.getStage === "function" ? String(opts.getStage() || "") : (opts.stage || "Recherche de mise à jour…"); }
    catch { return "Mise à jour…"; }
  };
  for (;;) {
    if (screen && screen.stopped) return { result, error: workErr, cancelled: true, failed: false, elapsedMs: Date.now() - t0 };
    const now = Date.now();
    const elapsed = now - t0;
    const failed = workDone && (workErr || (typeof opts.isFailure === "function" && !!opts.isFailure(result)));
    if (finishStart === null && workDone && elapsed >= minMs) {
      if (failed) {
        // Dernière trame d'échec (sans 100 % ni étape de redémarrage) puis fin de l'animation.
        const pctErr = updateProgressPct(elapsed, minMs, null, finishMs);
        if (screen) screen.updatePanel = { title, pct: pctErr, elapsed, frame, stage: errorStage };
        if (screen && typeof screen.render === "function") screen.render();
        failedFinal = true;
        break;
      }
      finishStart = now;
    }
    const pct = updateProgressPct(elapsed, minMs, finishStart, finishMs);
    const stage = failed ? errorStage : (finishStart !== null ? doneStage : getStage());
    if (screen) screen.updatePanel = { title, pct, elapsed, frame, stage };
    if (screen && typeof screen.render === "function") screen.render();
    if (finishStart !== null && now - finishStart >= finishMs) break;
    frame++;
    await sleep(Math.min(frameMs, Math.max(1, finishMs)));
  }
  const elapsed = Date.now() - t0;
  if (screen && !failedFinal) {
    screen.updatePanel = { title, pct: 100, elapsed, frame, stage: doneStage };
    if (typeof screen.render === "function") screen.render();
  }
  return { result, error: workErr, cancelled: false, failed: failedFinal, elapsedMs: elapsed };
}

// Séquence d'Entrée modifiée selon le terminal : CSI-u (13;mod u) ou modifyOtherKeys (27;mod;13 ~).
// Retourne true (Entrée modifiée = saut de ligne), false (Entrée simple) ou null (séquence non reconnue).
const parseModifiedEnter = (seq) => {
  let m = /^\x1b\[13;(\d+)u$/.exec(seq);
  if (!m) m = /^\x1b\[27;(\d+);13~$/.exec(seq);
  return m ? parseInt(m[1], 10) > 1 : null;
};

class Screen {
  constructor(state, updateAvailable) {
    this.state = state;
    this.updateAvailable = updateAvailable;
    this.securityRequired = null;
    this.W = 80; this.H = 24;
    this.messages = [];
    this.input = "";
    this.cursor = 0;
    this.offset = 0;
    this.scroll = 0;
    this.stuck = true;
    this.completion = null;
    this.confirmState = null;
    this.notify = notifyQuestion;
    this.persist = null;
    this.busy = false;
    this.stopped = false;
    this.queue = [];
    this.viewTop = 0;
    this.lastMaxScroll = 0;
    this.lastViewH = 10;
    this._mouseBuf = null;
    this._keySeqBuf = null;
    this.pasting = false;
    this._pasteCR = false;
    this._clickTargets = [];
    this.thinkSec = null;
    this.quotaText = "";
    this.quotaPct = 0;
    this.hist = loadJson(HIST_FILE, []);
    this.histIdx = -1;
    this.draft = "";
    this.modal = null;
    this.sidebar = false;
    this.apiPanel = false;
    this.sessionsCache = [];
    this.account = false;
    this.accountCache = {};
    this.pendingWrite = null;
    this.timer = null;
    this.celebrating = false;
    this.plan = null;
    this.jobs = [];
    this.jobSeq = 0;
    this.watchers = [];
    this.serve = null;
    this.servePort = 0;
    this.chronoT = null;
    this.lastPrompt = null;
    this.cancelled = false;
    this.abort = null;
    this.typingMsg = null;
    this.undoStack = [];
    this.permits = {};
    this.denied = {};
    this.done = null;
    this.onLine = null;
    this.typeTimer = null;
    this.boundKey = null;
    this.boundResize = null;
    this.updatePanel = null;
  }

  start() {
    readline.emitKeypressEvents(process.stdin);
    process.stdin.setRawMode(true);
    process.stdin.resume();
    this.boundKey = (s, k) => this.handleKey(s || "", k || {});
    process.stdin.on("keypress", this.boundKey);
    this.boundResize = () => this.render();
    process.stdout.on("resize", this.boundResize);
    this.boundExit = () => { try { process.stdout.write("\x1b[?2004l\x1b[?1006l\x1b[?1000l\x1b[?25h\x1b[?1049l"); } catch { /* ignore */ } };
    process.on("exit", this.boundExit);
    // Écran alterné + molette souris (SGR) + collage entre crochets + effacement complet.
    process.stdout.write("\x1b[?1049h\x1b[?1000h\x1b[?1006h\x1b[?2004h\x1b[2J\x1b[H");
    this.render();
  }

  stop() {
    try {
      this.stopped = true;
      if (this.typeTimer) { clearInterval(this.typeTimer); this.typeTimer = null; }
      if (this.timer) { try { clearInterval(this.timer.iv); } catch { /* ignore */ } this.timer = null; }
      try { (this.watchers || []).forEach((w) => { try { w.watcher.close(); } catch { /* ignore */ } }); } catch { /* ignore */ }
      try { if (this.serve) this.serve.close(); } catch { /* ignore */ }
      process.stdout.write("\x1b[?2004l\x1b[?1006l\x1b[?1000l\x1b[?25h");
      if (this.boundKey) process.stdin.removeListener("keypress", this.boundKey);
      if (this.boundResize) process.stdout.removeListener("resize", this.boundResize);
      if (this.boundExit) process.removeListener("exit", this.boundExit);
      if (process.stdin.isTTY) process.stdin.setRawMode(false);
      process.stdout.write("\x1b[?1049l");
      process.stdin.pause();
    } catch { /* ignore */ }
  }

  loop() {
    return new Promise((resolve) => { this.done = resolve; });
  }

  quit() {
    const d = this.done;
    this.done = null;
    this.stop();
    if (d) d();
  }

  sys(text, dim) {
    this.messages.push({ role: "system", text: String(text), dim: !!dim });
    if (this.messages.length > 300) this.messages.splice(0, this.messages.length - 300);
    this.render();
  }

  assistant(text, meta = null) {
    const m = { role: "assistant", text: "", full: String(text), time: timeStr(), meta };
    this.messages.push(m);
    if (this.messages.length > 300) this.messages.splice(0, this.messages.length - 300);
    try { if (typeof this.persist === "function") this.persist(); } catch { /* ignore */ }
    if (this.typeTimer) clearInterval(this.typeTimer);
    this.typingMsg = m;
    this.typeTimer = setInterval(() => {
      const next = Math.min(m.full.length, m.text.length + 40);
      m.text = m.full.slice(0, next);
      this.render();
      if (next >= m.full.length) {
        clearInterval(this.typeTimer);
        this.typeTimer = null;
        this.typingMsg = null;
      }
    }, 40);
    this.render();
  }

  tool(name, ok, ms, output) {
    this.lastTool = name;
    this.messages.push({ role: "tool", name: String(name), ok: !!ok, ms: ms == null ? null : ms, output: String(output || "").slice(0, 2000), time: timeStr() });
    if (this.messages.length > 300) this.messages.splice(0, this.messages.length - 300);
    try { if (typeof this.persist === "function") this.persist(); } catch { /* ignore */ }
    this.render();
  }

  openModal(title, items, onPick, filterable = false) {
    this.modal = { title, items: items || [], sel: 0, onPick, filter: "", filterable: !!filterable };
    this.completion = null;
    this.render();
  }

  modalItems() {
    const m = this.modal;
    if (!m || !m.filterable || !m.filter) return (m && m.items) || [];
    const f = m.filter.toLowerCase();
    return m.items.filter((it) => String(it.label || "").toLowerCase().includes(f));
  }

  openPalette() {
    this.openModal("Commandes", COMMANDS.map((c) => ({ label: `${c.name}  —  ${c.desc}`, value: c.name })), (v) => {
      if (!v) { this.render(); return; }
      this.input = v + " ";
      this.cursor = this.input.length;
      this.completion = null;
      this.updateCompletion();
      this.render();
    });
  }

  openHelp() {
    const rows = [
      "↑↓ historique • Tab compléter • Ctrl+P palette • F1 aide",
      "Nouvelle ligne : Ctrl+J ou \\+Entrée, Shift+Entrée si géré",
      "Antislash final : tape \\\\ puis Entrée (2 fois)",
      "F2 API • F3 session • /copy [n|all] copie une réponse ou tout",
      "Molette / PgUp PgDn : remonter le chat • Échap annuler",
      "Pendant une réponse : Entrée ajoute à la file d'attente",
      "Internet : « cherche sur internet … » ou « lis https://… »",
      "Clic sur un lien ou un chemin : ouvrir",
      "Shift + souris : sélectionner/copier le texte",
      "Ctrl+C quitter • @fichier joindre • /help commandes",
    ];
    this.openModal("Aide — raccourcis", rows.map((r) => ({ label: r, value: "__close" })), () => this.render());
  }

  async toggleSidebar() {
    this.sidebar = !this.sidebar;
    if (this.sidebar) {
      this.account = false;
      this.apiPanel = false;
      try {
        const d = await api("/api/sessions", null, this.state.key, "GET");
        this.sessionsCache = (d.sessions || []).slice(-9);
      } catch { this.sessionsCache = []; }
    }
    this.render();
  }

  async toggleAccount() {
    this.account = !this.account;
    if (this.account) {
      this.sidebar = false;
      this.apiPanel = false;
      try {
        const me = await api("/api/me", null, this.state.key, "GET");
        this.accountCache = me || {};
      } catch { this.accountCache = {}; }
    }
    this.render();
  }

  toggleApiPanel() {
    this.apiPanel = !this.apiPanel;
    if (this.apiPanel) { this.sidebar = false; this.account = false; }
    this.render();
  }

  apiRows(h) {
    const sbW = Math.min(40, Math.max(32, Math.floor(this.W * 0.4)));
    const [l1, l2, l3] = autoaiInfoLines();
    const rows = [
      " " + l1,
      "─".repeat(sbW),
      " " + l2,
      "",
      " " + l3,
      "",
      " API : " + String(API).replace(/^https?:\/\//, ""),
    ];
    while (rows.length < h - 1) rows.push("");
    rows.push("F2 fermer");
    const base = rows.map((r) => r.slice(0, sbW));
    const tinted = base.map((r, i) => {
      if (i === 0) return P.lavender + r + P.reset;
      if (i === 1 || i === base.length - 2 || i === base.length - 1) return P.dim + r + P.reset;
      if (i === 2) return P.butter + r + P.reset;
      if (i === 4) return P.mint + r + P.reset;
      return P.sky + r + P.reset;
    });
    return { sbW, rows: tinted.slice(0, h) };
  }

  accountRows(h) {
    const sbW = Math.min(30, Math.max(20, Math.floor(this.W * 0.3)));
    const me = this.accountCache || {};
    const k = this.state.key || "";
    const keyType = !k ? "—" : k.startsWith("autoai-svc-") ? "clé de service AutoAI" : "AUTOAI_API_KEY";
    const rows = [
      " Session",
      "─".repeat(sbW),
      " local • sans compte VTH",
      ` conv ${(getSessionId() || "—").slice(0, 8)} • ${me.sessions ?? "?"} locale(s)`,
      ` msgs ${this.messages.length}`,
      ` quota ${String(this.quotaText || "?").slice(0, Math.max(8, sbW - 9))}`,
      ` ${AURA_NAME} • ${this.state.effort} • ${this.state.lang || "fr"}`,
      ` thème ${this.state.theme || "pastel"} • v${PKG.version}`,
      ` accès ${keyType}`,
    ];
    while (rows.length < h - 1) rows.push("");
    rows.push("F3 fermer");
    const base = rows.map((r) => r.slice(0, sbW));
    const tinted = base.map((r, i) => {
      if (i === 0) return P.lavender + r + P.reset;
      if (i === 1 || i === base.length - 1) return P.dim + r + P.reset;
      return P.butter + r + P.reset;
    });
    return { sbW, rows: tinted.slice(0, h) };
  }

  // État propre à une conversation : à vider quand on en change ou qu'on repart de zéro.
  resetConversationView() {
    this.messages = [];
    this.stuck = true;
    this.scroll = 0;
    this.lastPrompt = null;
    this.plan = null;
    this.cancelled = false;
  }

  // Charge l'affichage enregistré d'une conversation et remet l'état lié (prompt à relancer, plan).
  loadConversationHistory(sid) {
    const restored = localConversationLoad(sid);
    this.messages = restored;
    this.stuck = true;
    this.scroll = 0;
    this.plan = null;
    this.cancelled = false;
    let lp = null;
    for (let i = restored.length - 1; i >= 0; i--) {
      if (restored[i].role === "user" && String(restored[i].text || "").trim()) { lp = restored[i].text; break; }
    }
    this.lastPrompt = lp;
    return restored;
  }

  // Active une session : enregistre l'id, reprend son modèle (et la config) puis son affichage.
  applySession(sid, list) {
    const id = String(sid || "").trim();
    if (!id) return { found: null, restored: [] };
    setSessionId(id);
    const found = (Array.isArray(list) ? list : []).find((s) => s && s.session_id === id) || null;
    if (found && found.model) {
      this.state.model = found.model;
      try {
        const c = loadJson(CONFIG_FILE, {});
        c.model = this.state.model; c.effort = this.state.effort;
        c.lang = this.state.lang; c.theme = this.state.theme;
        saveJson(CONFIG_FILE, c);
      } catch { /* ignore */ }
    }
    const restored = this.loadConversationHistory(id);
    return { found, restored };
  }

  async switchSession(i) {
    const s = this.sessionsCache[i];
    if (!s || !s.session_id) return;
    const { restored } = this.applySession(s.session_id, this.sessionsCache);
    this.sys(`Session : ${String(s.session_id).slice(0, 8)}${restored.length ? ` • ${restored.length} messages` : ""}`);
    await this.refreshQuota();
    this.render();
  }

  // Liste des conversations locales (la plus récente en premier).
  async loadSessionList() {
    const d = await api("/api/sessions", null, this.state.key, "GET");
    return d && Array.isArray(d.sessions) ? d.sessions.slice().reverse() : [];
  }

  sessionItems(list) {
    const cur = getSessionId();
    return (Array.isArray(list) ? list : []).map((s) => {
      const id = String(s.session_id || "");
      const n = Math.max(0, Number(s.messages_used) || 0);
      return { label: `${id === cur ? "● " : "  "}${this.sessionTitle(s, 26)} — ${id.slice(0, 8)} • ${n} msg${n > 1 ? "s" : ""}`, value: id };
    });
  }

  // Liste des conversations locales (la plus récente en premier) : ↑↓ + Entrée
  // change de chat, la frappe filtre par titre ou par identifiant.
  async openSessionsPicker() {
    let list = [];
    try { list = await this.loadSessionList(); } catch (e) { this.sys("Erreur : " + e.message); return; }
    if (!list.length) { this.sys("Aucune conversation. Tape /new pour commencer."); return; }
    const items = this.sessionItems(list);
    items.push({ label: "＋ Nouvelle conversation", value: "__new" });
    this.openModal("Conversations — Entrée ouvrir", items, async (v) => {
      if (!v) { this.render(); return; }
      try {
        try { if (typeof this.persist === "function") this.persist(); } catch { /* ignore */ }
        if (v === "__new") {
          const id = await newSession(this.state.key, this.state.model);
          this.resetConversationView();
          this.sys("Nouvelle conversation : " + String(id).slice(0, 8));
        } else {
          const { found, restored } = this.applySession(v, list);
          this.sys(`Conversation : ${String(v).slice(0, 8)}${found && found.title ? " • " + this.sessionTitle(found, 40) : ""}${restored.length ? ` • ${restored.length} messages` : ""}`);
        }
        await this.refreshQuota();
        this.render();
      } catch (e) { this.sys("Erreur : " + e.message); }
    }, true);
  }

  // Titre d'une conversation sans contrôle terminal, borné pour l'affichage.
  sessionTitle(s, max = 40) {
    const clean = String((s && s.title) || "conversation").replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "").replace(/[\x00-\x1f\x7f]/g, " ").replace(/\s+/g, " ").trim() || "conversation";
    const chars = Array.from(clean);
    return chars.length > max ? chars.slice(0, max - 1).join("") + "…" : clean;
  }

  // Supprime une conversation du PC. Si c'est celle affichée, ouvre une conversation neuve.
  async deleteConversation(sid) {
    const id = String(sid || "").trim();
    if (!id) return false;
    const wasCurrent = getSessionId() === id;
    if (!localConversationDelete(id)) {
      let stillListed = false;
      try { stillListed = localSessions().some((s) => s && s.session_id === id); } catch { /* ignore */ }
      this.sys(stillListed ? `Suppression impossible : ${id.slice(0, 8)} (écriture refusée)` : `Conversation introuvable : ${id.slice(0, 8)}`);
      this.render();
      return false;
    }
    this.sessionsCache = (this.sessionsCache || []).filter((s) => !s || s.session_id !== id);
    if (wasCurrent) {
      try {
        const nid = await newSession(this.state.key, this.state.model);
        this.resetConversationView();
        this.sys(`Conversation supprimée. Nouvelle conversation : ${String(nid).slice(0, 8)}`);
        await this.refreshQuota();
      } catch (e) {
        this.resetConversationView();
        this.sys("Conversation supprimée. Nouvelle session impossible : " + e.message);
      }
    } else {
      this.sys(`Conversation supprimée : ${id.slice(0, 8)}`);
    }
    this.render();
    return true;
  }

  // Demande confirmation puis supprime la conversation choisie.
  async confirmDeleteSession(s) {
    if (!s || !s.session_id) return false;
    const id = String(s.session_id);
    const ok = await this.confirm(`Supprimer définitivement « ${this.sessionTitle(s)} » (${id.slice(0, 8)}) ?`);
    if (!ok) { this.sys("Suppression annulée."); this.render(); return false; }
    return this.deleteConversation(id);
  }

  async openDeletePicker() {
    let list = [];
    try { list = await this.loadSessionList(); } catch (e) { this.sys("Erreur : " + e.message); return; }
    if (!list.length) { this.sys("Aucune conversation à supprimer."); this.render(); return; }
    this.openModal("Supprimer une conversation — Entrée choisir", this.sessionItems(list), async (v) => {
      if (!v) { this.render(); return; }
      const s = list.find((x) => String(x.session_id) === v);
      if (s) await this.confirmDeleteSession(s);
      else this.render();
    }, true);
  }

  // /delete [n|id] : n = 1 pour la plus récente ; id complet ou début non ambigu.
  async handleDeleteCommand(rawArg) {
    const arg = String(rawArg || "").trim();
    if (!arg) { await this.openDeletePicker(); return; }
    let ordered = [];
    try { ordered = await this.loadSessionList(); } catch (e) { this.sys("Erreur : " + e.message); return; }
    if (!ordered.length) { this.sys("Aucune conversation à supprimer."); this.render(); return; }
    let target = null;
    if (/^\d+$/.test(arg)) {
      const n = parseInt(arg, 10);
      if (n < 1 || n > ordered.length) { this.sys(`Numéro hors plage (1 = plus récente, max ${ordered.length}).`); this.render(); return; }
      target = ordered[n - 1];
    } else {
      const key = arg.toLowerCase();
      const exact = ordered.find((s) => String(s.session_id || "").toLowerCase() === key);
      if (exact) target = exact;
      else {
        const hits = ordered.filter((s) => String(s.session_id || "").toLowerCase().startsWith(key));
        if (hits.length === 1) target = hits[0];
        else if (hits.length > 1) { this.sys(`Préfixe ambigu (${hits.length} conversations) : précise l'identifiant.`); this.render(); return; }
      }
    }
    if (!target) { this.sys(`Conversation introuvable : ${arg} (/delete pour voir la liste)`); this.render(); return; }
    await this.confirmDeleteSession(target);
  }

  sidebarRows(h) {
    const sbW = Math.min(30, Math.max(20, Math.floor(this.W * 0.3)));
    const rows = [];
    const n = this.sessionsCache.length;
    const cur = getSessionId();
    rows.push(` Sessions (${n})`);
    rows.push("─".repeat(sbW));
    for (let i = 0; i < Math.min(9, n); i++) {
      const s = this.sessionsCache[i] || {};
      const id = String(s.session_id || "?").slice(0, 8);
      const mark = s.session_id && s.session_id === cur ? "●" : " ";
      const pct = Math.max(0, Math.min(100, Number(s.usage_percent) || 0));
      const head = `${mark}${i + 1} ${id} ${stripAnsi(vbar(pct, 5))}`;
      const title = String(s.title || "").replace(/\s+/g, " ").trim();
      const room = sbW - head.length - 1;
      rows.push(head + (title && room > 1 ? " " + truncVis(title, room) : ""));
    }
    while (rows.length < h - 1) rows.push("");
    rows.push("Alt+n • Échap fermer".slice(0, sbW));
    const tinted = rows.map((r, i) => {
      if (i === 0) return P.lavender + r + P.reset;
      if (i === rows.length - 1) return P.dim + r + P.reset;
      if (r.includes("●")) return P.mint + r + P.reset;
      return P.butter + r + P.reset;
    });
    return { sbW, rows: tinted.slice(0, h) };
  }

  inputRows(fieldW, maxRows = 5) {
    const paras = this.input.split("\n");
    const rows = [];
    let base = 0, crow = 0, ccol = 0;
    paras.forEach((p) => {
      for (const r of wrapRows(p, fieldW)) {
        const gstart = base + r.start;
        const gi = rows.length;
        rows.push({ text: r.text, gi });
        if (this.cursor >= gstart) { crow = gi; ccol = Math.min(this.cursor - gstart, r.text.length); }
      }
      base += p.length + 1;
    });
    if (!rows.length) rows.push({ text: "", gi: 0 });
    const maxR = Math.max(1, maxRows || 5);
    const start = rows.length <= maxR ? 0 : Math.max(0, Math.min(rows.length - maxR, crow - 2));
    return { rows, crow, ccol, start, shown: rows.slice(start, start + maxR) };
  }

  scrollBy(delta) {
    const m = this.lastMaxScroll || 0;
    if (m <= 0 || this.modal) { return; }
    if (this.stuck) { this.stuck = false; this.viewTop = m; }
    this.viewTop = Math.max(0, Math.min(m, this.viewTop - delta));
    this.scroll = m - this.viewTop;
    if (this.scroll <= 0) { this.stuck = true; this.scroll = 0; this.viewTop = m; }
    this.render();
  }

  openClickTarget(t) {
    if (!t) return;
    const fail = (e) => { try { this.sys("Ouvrir impossible : " + (e && e.message ? e.message : String(e))); } catch { /* ignore */ } };
    try {
      const p = t.kind === "url" ? openUrl(t.target) : openPath(t.target);
      if (p && typeof p.catch === "function") p.catch(fail);
    } catch (e) { fail(e); }
  }

  handleClick(col, row) {
    if (this.modal) return;
    const li = row - 2; // ligne 1 = en-tête, lignes 2.. = zone de chat
    const c = col - 1;
    if (li < 0 || li >= (this.lastViewH || 0) || c < 0) return;
    const hit = (this._clickTargets || []).find((t) => t.line === li && c >= t.start && c < t.end);
    if (hit) this.openClickTarget(hit);
  }

  thinking(sec) {
    this.thinkSec = sec;
    this.render();
  }

  confirm(q, allowAlways = false) {
    try { if (typeof this.notify === "function") this.notify(q); } catch { /* la notification ne bloque jamais la question */ }
    return new Promise((resolve) => {
      this.confirmState = { q: String(q), resolve, always: !!allowAlways };
      this.render();
    });
  }

  resolveConfirm(v) {
    const r = this.confirmState && this.confirmState.resolve;
    this.confirmState = null;
    this.render();
    if (r) r(v);
  }

  async refreshQuota() {
    try {
      const sid = getSessionId();
      if (!sid) { this.quotaText = ""; this.quotaPct = 0; return; }
      const q = await api("/api/quota/" + sid, null, this.state.key, "GET");
      if (q && q.unlimited) { this.quotaText = AUTOAI_PRODUCT; this.quotaPct = 0; return; }
      this.quotaText = `Tokens ${q.tokens_remaining}/${q.token_limit}`;
      this.quotaPct = Math.max(0, Math.min(100, Number(q.usage_percent) || 0));
    } catch { this.quotaText = ""; this.quotaPct = 0; }
  }

  renderUpdatePanel() {
    // Plein écran animé pour /update : titre, étapes, fusée et barre de progression pastel.
    // S'adapte aux terminaux étroits et bas (troncature, lignes décoratives retirées, pas de défilement).
    const W = this.W = process.stdout.columns || 80;
    const H = this.H = process.stdout.rows || 24;
    const u = this.updatePanel || {};
    const pct = Math.max(0, Math.min(100, Math.round(Number(u.pct) || 0)));
    const frame = Math.max(0, Math.floor(Number(u.frame) || 0));
    const barW = Math.max(1, Math.min(52, W - 8));
    const filled = Math.round((pct / 100) * barW);
    let bar = "";
    for (let i = 0; i < barW; i++) {
      if (i < filled) bar += pastelColor((i / Math.max(1, barW - 1)) * 260 + frame * 7) + "█";
      else bar += P.dim + "░";
    }
    bar += P.reset;
    const spins = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
    const spin = W >= 8 ? spins[frame % spins.length] + " " : "";
    const rawTitle = String(u.title || "Mise à jour d'AuraCode");
    const title = rawTitle.length > W ? rawTitle.slice(0, Math.max(1, W)) : rawTitle;
    const rawStage = String(u.stage || "Recherche de mise à jour…");
    const maxStage = Math.max(1, W - spin.length);
    const stage = rawStage.length > maxStage ? rawStage.slice(0, Math.max(1, maxStage - 1)) + "…" : rawStage;
    const secs = ((Number(u.elapsed) || 0) / 1000).toFixed(1).replace(".", ",");
    const center = (plainLen, out) => " ".repeat(Math.max(0, Math.floor((W - plainLen) / 2))) + out;
    const boxOuter = barW + 4;
    const rocketCol = Math.floor((pct / 100) * Math.max(0, barW - 1));
    const above = " ".repeat(rocketCol) + P.bold + pastelColor(frame * 24) + "✦" + P.reset;
    const titleLine = center(title.length, gradText(title));
    const stageLine = center(spin.length + stage.length, P.lavender + spin + stage + P.reset);
    const topLine = center(boxOuter, P.dim + "╭" + "─".repeat(barW + 2) + "╮" + P.reset);
    const midLine = center(boxOuter, P.dim + "│ " + P.reset + bar + P.dim + " │" + P.reset);
    const botLine = center(boxOuter, P.dim + "╰" + "─".repeat(barW + 2) + "╯" + P.reset);
    const pctLine = center(5, P.bold + P.lemon + String(pct).padStart(3, " ") + " %" + P.reset);
    const aboveLine = center(barW, above);
    const foot = "AuraCode • " + secs + " s";
    const footLine = center(foot.length, P.dim + foot + P.reset);
    let lines;
    if (H >= 12) lines = ["", titleLine, "", stageLine, "", aboveLine, topLine, midLine, botLine, pctLine, "", footLine];
    else if (H >= 9) lines = ["", titleLine, stageLine, aboveLine, topLine, midLine, botLine, pctLine, footLine];
    else lines = [titleLine, stageLine, topLine, midLine, botLine, pctLine];
    if (lines.length > H) {
      lines = H >= 6 ? lines.slice(0, H) : [titleLine, stageLine, topLine, midLine, botLine, pctLine].slice(0, Math.max(1, H - 1));
    }
    const topPad = Math.max(0, Math.floor((H - lines.length) / 2));
    let out = "\x1b[?2026h\x1b[?25l\x1b[H" + "\n".repeat(topPad);
    out += lines.map((ln) => ln + "\x1b[K").join("\n");
    out += "\x1b[J\x1b[?2026l";
    process.stdout.write(out);
  }

  render() {
    if (this.updatePanel) { this.renderUpdatePanel(); return; }
    this.W = process.stdout.columns || 80;
    this.H = process.stdout.rows || 24;
    const W = this.W, H = this.H;
    const nl = (s) => s + (stripAnsi(s).length < W ? "\x1b[K" : "") + "\n";
    const compItems = this.completion ? this.completion.items.slice(0, Math.max(0, Math.min(6, H - 8))) : [];
    const compH = compItems.length;
    const fieldW = Math.max(1, W - 6);
    const q = this.queue || [];
    let qShown = Math.min(q.length, 3);
    let qOverflowRow = q.length > qShown;
    let queueH = q.length ? 1 + qShown + (qOverflowRow ? 1 : 0) : 0;
    // Terminal bas : la file ne doit pas écraser le chat ni la boîte de saisie.
    const maxQueueH = Math.max(0, H - 6 - compH);
    if (queueH > maxQueueH) {
      qOverflowRow = false;
      if (maxQueueH <= 0) { qShown = 0; queueH = 0; }
      else if (maxQueueH === 1) { qShown = 0; queueH = 1; }
      else { qShown = Math.min(qShown, maxQueueH - 1); queueH = 1 + qShown; }
    }
    const qOverflow = q.length - qShown;
    // Laisse toujours au moins une ligne de chat, même sur un terminal bas.
    const maxInputRows = Math.max(1, Math.min(5, H - 9 - compH - queueH));
    const inR = this.confirmState ? null : this.inputRows(fieldW, maxInputRows);
    const boxH = inR ? inR.shown.length + 2 : 1;
    const viewH = Math.max(1, H - 1 - boxH - 1 - compH - queueH);
    this.lastViewH = viewH;
    const sb = !this.modal ? (this.apiPanel ? this.apiRows(viewH) : this.sidebar ? this.sidebarRows(viewH) : this.account ? this.accountRows(viewH) : null) : null;
    const chatW = sb ? W - sb.sbW - 1 : W;

    const boxW = Math.min(64, Math.max(12, chatW - 8));
    const innerW = Math.max(8, boxW - 4);
    const lines = [];
    const push = (vis, out, targets) => lines.push({ vis, out: out === undefined ? vis : out, targets: targets && targets.length ? targets : null });
    for (const m of this.messages) {
      if (m.role === "art") {
        for (const wl of String(m.text || "").split("\n")) {
          const t = truncVis(wl, Math.max(4, chatW - 2));
          const plain = stripAnsi(t);
          const pad = " ".repeat(Math.max(0, Math.floor((chatW - plain.length) / 2)));
          push(pad + plain, pad + gradText(plain));
        }
        push("", "");
        continue;
      }
      if (m.role === "system") {
        // Bloc centré d'un seul tenant : les lignes coupées restent alignées entre elles.
        const sysSrc = "· " + String(m.text == null ? "" : m.text);
        const found = findClickTargets(sysSrc.replace(/\t/g, "    "));
        const swl = wrapLines(sysSrc, Math.max(8, chatW - 8));
        const swMax = Math.max(...swl.map((l) => l.text.length), 0);
        const spad = " ".repeat(Math.max(0, Math.floor((chatW - swMax) / 2)));
        for (const wl of swl) {
          const ts = [];
          const lineEnd = wl.start + wl.text.length;
          for (const t of found) {
            const a = Math.max(t.start, wl.start), b = Math.min(t.end, lineEnd);
            if (b > a) ts.push({ start: a - wl.start + spad.length, end: b - wl.start + spad.length, kind: t.kind, target: t.target });
          }
          push(spad + wl.text, P.dim + spad + wl.text + P.reset, ts);
        }
        push("", "");
        continue;
      }
      if (m.role === "tool") {
        const icol = m.ok ? P.mint : P.pink;
        const icon = m.ok ? "✓" : "✗";
        const outStr = stripAnsi(String(m.output == null ? "" : m.output)).replace(/\r/g, "");
        const outAll = outStr ? outStr.split("\n") : [];
        const nOut = outAll.length;
        push("", ` ${icol}⏺ ${P.reset + P.bold + P.aqua}${m.name}${P.reset + icol} ${icon}${m.ms != null ? ` ${m.ms.toFixed(1)}s` : ""} ${P.dim}· ${nOut}l${P.reset}`);
        const outs = outAll.slice(0, 12);
        const maxCols = Math.max(8, chatW - 6);
        for (const ol of outs) {
          const t = ol.slice(0, maxCols);
          const ts = findClickTargets(t).map((x) => ({ ...x, start: x.start + 4, end: x.end + 4 }));
          push("  " + t, P.dim + "  ⎿ " + P.reset + P.dim + t + P.reset, ts);
        }
        const rest = outAll.length - outs.length;
        if (rest > 0) push("", P.dim + `  ⎿ … +${rest} lignes` + P.reset);
        push("", "");
        continue;
      }
      const mine = m.role === "user";
      const nameColor = mine ? P.sky : P.mint;
      const border = mine ? P.pink : P.mint;
      const segParts = [];
      if (!mine) {
        const re = /```(\w*)\n([\s\S]*?)```/g;
        let last = 0, mm;
        let hasCode = false;
        while ((mm = re.exec(m.text || ""))) {
          hasCode = true;
          if (mm.index > last) segParts.push({ t: "text", s: m.text.slice(last, mm.index) });
          segParts.push({ t: "code", lang: (mm[1] || "").toLowerCase(), s: mm[2].replace(/\n$/, "") });
          last = mm.index + mm[0].length;
        }
        if (hasCode && last < (m.text || "").length) segParts.push({ t: "text", s: m.text.slice(last) });
      }
      if (!segParts.length) segParts.push({ t: "text", s: m.text });
      const wrapped = [];
      const cutTargets = (targets, wl) => {
        const outT = [];
        const lineEnd = wl.start + wl.text.length;
        for (const t of targets) {
          const a = Math.max(t.start, wl.start), b = Math.min(t.end, lineEnd);
          if (b > a) outT.push({ start: a - wl.start, end: b - wl.start, kind: t.kind, target: t.target });
        }
        return outT;
      };
      for (const sg of segParts) {
        const src = String(sg.s == null ? "" : sg.s).replace(/\t/g, "    ");
        const targets = findClickTargets(src);
        if (sg.t === "code") {
          wrapped.push({ fence: true, lang: sg.lang, label: true });
          for (const wl of wrapLines(sg.s, innerW)) wrapped.push({ fence: true, lang: sg.lang, line: wl.text, targets: cutTargets(targets, wl) });
          wrapped.push({ fence: true, lang: sg.lang, end: true });
        } else {
          for (const wl of wrapLines(sg.s, innerW)) wrapped.push({ fence: false, line: wl.text, targets: cutTargets(targets, wl) });
        }
      }
      if (!wrapped.length) wrapped.push({ fence: false, line: "" });
      // La largeur du cadre tient compte aussi des étiquettes « ◈ langage ».
      const bw = Math.min(innerW, Math.max(...wrapped.map((l) => (l.label ? ("◈ " + (l.lang || "code")).length : (l.line || "").length)), 0));
      const padEnd = (s) => s + " ".repeat(Math.max(0, bw - s.length));
      const top = "╭" + "─".repeat(bw + 2) + "╮";
      const bot = "╰" + "─".repeat(bw + 2) + "╯";
      const senderName = mine ? (m.remote ? (m.author || "Invité") : "Toi") : "Aura";
      const headPlain = `${senderName} • ${m.time || ""}`;
      const headOut = nameColor + P.bold + senderName + P.reset + P.dim + ` • ${m.time || ""}` + P.reset;
      const rowsV = [headPlain, top];
      const rowsT = [[], []];
      const fmt = (wl) => (m.role === "assistant" ? mdInline(wl) : wl);
      const rowsO = [headOut, border + top + P.reset];
      for (const w of wrapped) {
        if (w.label) {
          const lbl = ("◈ " + (w.lang || "code")).slice(0, bw);
          rowsV.push(`│ ${padEnd(lbl)} │`);
          rowsO.push(border + "│ " + P.reset + P.bold + P.lavender + padEnd(lbl) + P.reset + border + " │" + P.reset);
          rowsT.push([]);
        } else if (w.end) {
          rowsV.push(bot);
          rowsO.push(border + bot + P.reset);
          rowsT.push([]);
        } else if (w.fence) {
          rowsV.push(`│ ${padEnd(w.line)} │`);
          rowsO.push(border + "│ " + P.reset + P.lemon + padEnd(w.line) + P.reset + border + " │" + P.reset);
          rowsT.push((w.targets || []).map((t) => ({ ...t, start: t.start + 2, end: t.end + 2 })));
        } else {
          const wl = w.line;
          const padded = padEnd(wl);
          const shown = fmt(padded);
          rowsV.push(`│ ${padEnd(wl)} │`);
          rowsO.push(border + "│ " + P.reset + shown + border + " │" + P.reset);
          // mdInline retire les marqueurs Markdown : on retrouve chaque morceau cliquable dans le texte affiché.
          const dispPlain = stripAnsi(shown);
          const mapped = [];
          let cursor = 0;
          for (const t of (w.targets || [])) {
            const piece = wl.slice(t.start, t.end);
            if (!piece) continue;
            const idx = dispPlain.indexOf(piece, cursor);
            if (idx < 0) continue;
            mapped.push({ start: idx + 2, end: idx + piece.length + 2, kind: t.kind, target: t.target });
            cursor = idx + piece.length;
          }
          rowsT.push(mapped);
        }
      }
      // Un bloc de code en fin de bulle ferme déjà le cadre (w.end) : pas de double bordure.
      if (!(wrapped.length && wrapped[wrapped.length - 1].end)) {
        rowsV.push(bot);
        rowsO.push(border + bot + P.reset);
        rowsT.push([]);
      }
      rowsV.push("");
      rowsO.push("");
      rowsT.push([]);
      if (m.meta && !mine) {
        const meta = `${m.time || ""} · ${(m.meta.ms || 0).toFixed(1)}s · ~${m.meta.tok || 0} tok`;
        rowsV.push("  " + meta, "");
        rowsO.push("  " + P.dim + meta + P.reset, "");
        rowsT.push([], []);
      } else {
        rowsV.push("");
        rowsO.push("");
        rowsT.push([]);
      }
      rowsV.forEach((v, i) => {
        const left = mine ? " ".repeat(Math.max(0, chatW - v.length - 1)) : " ";
        const ts = (rowsT[i] || []).map((t) => ({ ...t, start: t.start + left.length, end: t.end + left.length }));
        push(left + v, left + rowsO[i], ts);
      });
    }
    const total = lines.length;
    const maxScroll = Math.max(0, total - viewH);
    this.lastMaxScroll = maxScroll;
    // En bas (stuck) on suit les nouveaux messages ; en haut on garde la même
    // portion visible même quand Aura ajoute du texte en dessous.
    if (this.stuck) { this.scroll = 0; this.viewTop = maxScroll; }
    else {
      this.viewTop = Math.max(0, Math.min(this.viewTop, maxScroll));
      this.scroll = maxScroll - this.viewTop;
      if (this.scroll <= 0) { this.stuck = true; this.scroll = 0; this.viewTop = maxScroll; }
    }
    const start = Math.max(0, maxScroll - this.scroll);
    const visible = lines.slice(start, start + viewH);
    while (visible.length < viewH) visible.unshift(null);

    if (!this.messages.length && !this.modal) {
      const wRow = [
        P.bold + gradText("◤  A U R A C O D E"),
        P.sky + "L'IA qui pilote ton PC" + P.reset,
        "",
        `Tape ton message + ${kbd("Entrée")}  •  ${kbd("/")} commandes  •  ${kbd("Ctrl+P")} palette`,
        `${kbd("@fichier")} joint un fichier  •  ${kbd("F1")} aide  •  ${kbd("F2")} API`,
        `${kbd("PgUp/PgDn")} ou la molette pour remonter le chat`,
        "",
        P.dim + `${AURA_NAME} • ${this.state.effort} • ${this.state.lang || "fr"}` + P.reset,
      ];
      const ws = Math.max(0, Math.floor((viewH - wRow.length) / 2));
      wRow.forEach((r, i) => {
        const plain = stripAnsi(r);
        const left = " ".repeat(Math.max(0, Math.floor((chatW - plain.length) / 2)));
        const idx = ws + i;
        if (idx < visible.length) visible[idx] = { vis: "", out: left + r };
      });
    }

    if (this.modal) {
      const mw = Math.max(8, Math.min(62, W - 4));
      const iw = Math.max(4, mw - 4);
      const fit = (s) => { const t = String(s).slice(0, iw); return t + " ".repeat(Math.max(0, iw - t.length)); };
      const mRows = [];
      mRows.push(P.dim + "╭" + "─".repeat(mw - 2) + "╮" + P.reset);
      mRows.push(P.dim + "│ " + P.reset + P.bold + P.pink + fit("◆ " + this.modal.title) + P.reset + P.dim + " │" + P.reset);
      mRows.push(P.dim + "├" + "─".repeat(mw - 2) + "┤" + P.reset);
      const list = this.modalItems();
      if (this.modal.sel >= list.length) this.modal.sel = Math.max(0, list.length - 1);
      const windowH = Math.max(1, viewH - 6);
      let first = 0;
      if (list.length > windowH) {
        first = Math.max(0, Math.min(list.length - windowH, this.modal.sel - Math.floor(windowH / 2)));
        if (this.modal.sel < first) first = this.modal.sel;
        if (this.modal.sel >= first + windowH) first = this.modal.sel - windowH + 1;
      }
      const mItems = list.slice(first, first + windowH);
      mItems.forEach((it, i) => {
        const sel = first + i === this.modal.sel;
        const txt = ((sel ? "❯ " : "  ") + (it.label || "")).slice(0, iw);
        const colored = sel
          ? P.bold + P.pink + "❯ " + P.reset + P.lemon + txt.slice(2) + P.reset
          : P.dim + txt + P.reset;
        mRows.push(P.dim + "│ " + P.reset + colored + " ".repeat(Math.max(0, iw - txt.length)) + P.dim + " │" + P.reset);
      });
      if (!mItems.length) {
        const txt = ("  " + (this.modal.filterable ? "Aucune correspondance" : "Aucun élément")).slice(0, iw);
        mRows.push(P.dim + "│ " + P.reset + P.dim + txt + " ".repeat(Math.max(0, iw - txt.length)) + P.reset + P.dim + " │" + P.reset);
      }
      // Le compteur x/y reste toujours visible : on raccourcit le reste du pied avant lui.
      // Modale filtrable : le filtre passe en premier et le pied est compact pour rester lisible.
      const fpieces = this.modal.filterable
        ? [this.modal.filter ? `filtre : ${this.modal.filter}` : "taper pour filtrer", `${kbd("↑↓")}choisir`, `${kbd("Entrée")}valider`, `${kbd("Échap")}fermer`]
        : [`${kbd("↑↓")} choisir`, `${kbd("Entrée")} valider`, `${kbd("Échap")} fermer`];
      let baseFoot = fpieces.join(this.modal.filterable ? "" : "   ");
      const posTxt = list.length > windowH ? `${this.modal.sel + 1}/${list.length}` : "";
      const posLen = stripAnsi(posTxt).length;
      let foot;
      if (posTxt && posLen <= iw) {
        const sepLen = iw >= posLen + 3 ? 3 : 0;
        const limit = Math.max(0, iw - posLen - sepLen);
        if (stripAnsi(baseFoot).length > limit) baseFoot = truncVis(baseFoot, limit);
        const baseLen = stripAnsi(baseFoot).length;
        foot = baseLen ? baseFoot + (sepLen ? "   " : "") + posTxt : posTxt;
      } else {
        foot = stripAnsi(baseFoot).length > iw ? truncVis(baseFoot, iw) : baseFoot;
      }
      const footPlain = stripAnsi(foot);
      const footPad = Math.max(0, Math.floor((iw - footPlain.length) / 2));
      mRows.push(P.dim + "├" + "─".repeat(mw - 2) + "┤" + P.reset);
      mRows.push(P.dim + "│ " + P.reset + " ".repeat(footPad) + foot + " ".repeat(Math.max(0, iw - footPlain.length - footPad)) + P.dim + " │" + P.reset);
      mRows.push(P.dim + "╰" + "─".repeat(mw - 2) + "╯" + P.reset);
      const mStart = Math.max(0, Math.floor((viewH - mRows.length) / 2));
      const mLeft = " ".repeat(Math.max(0, Math.floor((W - mw) / 2)));
      mRows.forEach((r, i) => {
        const idx = mStart + i;
        if (idx < visible.length) visible[idx] = { vis: "", out: mLeft + r + P.dim + "░░" + P.reset };
      });
      if (mStart + mRows.length < visible.length) {
        visible[mStart + mRows.length] = { vis: "", out: mLeft + " " + P.dim + "░".repeat(mw) + P.reset };
      }
    }

    const HB = "\x1b[48;2;38;36;34m";
    const HF = "\x1b[38;2;216;210;196m";
    const sid8 = (getSessionId() || "").slice(0, 8);
    const midFull = `${sid8 ? sid8 + "  " : ""}${AURA_NAME} • ${this.state.effort}`;
    const barColored = this.quotaPct > 0 ? vbar(this.quotaPct, 8).split(P.reset).join(P.reset + HB + HF) : "";
    let qTxt = this.quotaText || "";
    let barOn = !!barColored;
    const baseHeadW = 14; // " ◤ auracode │ "
    const rightLen = () => (qTxt ? qTxt.length + (barOn ? 9 : 0) : 0);
    // Priorités : marque + quota ; le milieu (session/Aura/effort) se raccourcit d'abord.
    if (baseHeadW + 4 + 1 + rightLen() > W) barOn = false;
    if (baseHeadW + 1 + rightLen() > W) qTxt = "";
    let midTxt = midFull;
    const availMid = Math.max(0, W - baseHeadW - 1 - rightLen());
    if (midTxt.length > availMid) midTxt = availMid >= 4 ? midTxt.slice(0, availMid) : "";
    let header;
    if (W < 14) {
      header = HB + HF + stripAnsi(truncVis(" ◤ auracode", Math.max(0, W)));
    } else {
      const padN = Math.max(0, W - baseHeadW - midTxt.length - rightLen());
      let h = HB + HF + " " + P.bold + P.pink + "◤ auracode" + P.reset + HB + HF + " " + P.dim + "│" + P.reset + HB + HF + " ";
      if (midTxt) h += P.lavender + midTxt + P.reset + HB + HF;
      h += " ".repeat(padN);
      if (qTxt) h += P.mint + qTxt + P.reset + HB + HF;
      if (barOn) h += " " + barColored;
      header = h + P.reset;
    }

    let out = "\x1b[?25l\x1b[?2026h\x1b[H";
    out += nl(header);
    const msgW = chatW;
    const showBar = !sb && !this.modal && maxScroll > 0;
    const thumbAt = showBar ? Math.round((this.viewTop / Math.max(1, maxScroll)) * (viewH - 1)) : -1;
    this._clickTargets = [];
    visible.forEach((l, i) => {
      const limitW = sb ? msgW : showBar ? W - 1 : W;
      const chatRow = truncVis(l ? l.out : "", limitW);
      let spans = null;
      if (!this.modal && l) {
        const clip = (t) => ({ ...t, end: Math.min(t.end, limitW) });
        const usable = (t) => t.start < limitW && t.end > t.start;
        spans = (l.targets && l.targets.length ? l.targets.map(clip) : findClickTargets(stripAnsi(chatRow)).map(clip)).filter(usable);
      }
      let row = chatRow;
      if (spans && spans.length) {
        for (const sp of spans) this._clickTargets.push({ line: i, start: sp.start, end: sp.end, kind: sp.kind, target: sp.target });
        row = underlineSpans(chatRow, spans);
      }
      if (sb) {
        const vlen = Math.min(stripAnsi(chatRow).length, msgW);
        row = row + " ".repeat(Math.max(0, msgW - vlen)) + P.dim + "▏" + P.reset + (sb.rows[i] || "");
      } else if (showBar) {
        const vlen = Math.min(stripAnsi(chatRow).length, W - 1);
        row = row + " ".repeat(Math.max(0, W - 1 - vlen)) + (i === thumbAt ? P.lavender + "█" + P.reset : P.dim + "│" + P.reset);
      }
      out += nl(row);
    });
    // File d'attente : messages saisis pendant que Aura travaille.
    if (q.length && queueH > 0) {
      const qTitle = W >= 44 ? ` ⏳ File d'attente (${q.length}) — envoi auto après la réponse` : ` ⏳ File (${q.length})`;
      out += nl(P.dim + truncVis(qTitle, W));
      for (let i = 0; i < qShown; i++) {
        const msg = String(q[i]).replace(/\s+/g, " ");
        const line = " " + P.lemon + `${i + 1}.` + P.reset + " " + P.dim + truncVis(msg, Math.max(4, W - 6));
        out += nl(line);
      }
      if (qOverflowRow && qOverflow > 0) out += nl(P.dim + truncVis(` … +${qOverflow} autre${qOverflow > 1 ? "s" : ""} en attente (/queue)`, W));
    }
    compItems.forEach((it, i) => {
      const sel = i === this.completion.sel;
      const row = sel ? P.bold + P.pink + "> " + P.lemon + it.display + P.reset : P.dim + "  " + it.display + P.reset;
      out += nl(truncVis(row, W));
    });

    let cursorCol = -1, cursorRowOff = 0;
    if (this.confirmState) {
      let chips = this.confirmState.always ? " " + kbd("o") + " " + kbd("t") + " " + kbd("N") : " " + kbd("o") + " " + kbd("N");
      if (stripAnsi(chips).length > Math.max(0, W - 8)) chips = "";
      const chipLen = stripAnsi(chips).length;
      const q = (`? ${this.confirmState.q}`).slice(0, Math.max(1, W - 4 - chipLen));
      out += nl("│ " + P.lemon + q + P.reset + chips + " ".repeat(Math.max(0, W - 4 - q.length - chipLen)) + " │");
    } else {
      const inLen = this.input.length;
      let boxTitle = this.busy
        ? `─ Écris ton message… (${inLen}) ── Entrée = ajouter à la file `
        : `─ Écris ton message… (${inLen}) ── Ctrl+J ou \\+Entrée = ligne, @fichier `;
      let boxTitleOut = this.busy
        ? `${P.dim}─ Écris ton message… ${P.reset + P.lavender}(${inLen})${P.reset + P.dim} ── Entrée = ajouter à la file `
        : `${P.dim}─ Écris ton message… ${P.reset + P.lavender}(${inLen})${P.reset + P.dim} ── Ctrl+J ou \\+Entrée = ligne, @fichier `;
      if (inR.rows.length > inR.shown.length) {
        boxTitle = `─ ↑↓ ${inR.start + 1}-${inR.start + inR.shown.length}/${inR.rows.length} ─ `;
        boxTitleOut = P.dim + boxTitle;
      }
      const titleMax = Math.max(0, W - 2);
      if (boxTitle.length > titleMax) {
        boxTitle = `─ Message (${inLen}) `;
        boxTitleOut = `${P.dim}─ Message ${P.reset + P.lavender}(${inLen})${P.reset + P.dim} `;
        if (boxTitle.length > titleMax) { boxTitle = boxTitle.slice(0, titleMax); boxTitleOut = P.dim + boxTitle; }
      }
      out += nl(P.dim + "╭" + boxTitleOut + "─".repeat(Math.max(0, W - 2 - boxTitle.length)) + "╮" + P.reset);
      inR.shown.forEach((r, i) => {
        const gi = inR.start + i;
        const pre = gi === 0 ? "> " : "  ";
        out += nl("│ " + P.bold + P.pink + pre + P.reset + r.text + " ".repeat(Math.max(0, fieldW - r.text.length)) + " │");
        if (gi === inR.crow) { cursorCol = 4 + inR.ccol; cursorRowOff = i; }
      });
      out += nl(P.dim + "╰" + "─".repeat(Math.max(0, W - 2)) + "╯" + P.reset);
    }

    let sL, sR = "";
    const br = gitBranch();
    const cwd = path.basename(process.cwd()) || process.cwd();
    if (this.securityRequired) {
      sL = `⛔ MAJ sécurité ${this.securityRequired.version} obligatoire • /update`;
    } else if (this.updateAvailable) {
      sL = `↓ MAJ ${this.updateAvailable} • /update`;
    } else if (this.busy && this.thinkSec !== null && this.thinkSec !== undefined) {
      sL = `✻ Réflexion… ${this.thinkSec.toFixed(0)}s${this.lastTool ? ` · ${this.lastTool}` : ""} (Échap = stop)` + (q.length ? ` • ${q.length} en file` : "");
    } else if (this.busy) {
      sL = "Travail en cours... (Échap = stop)" + (q.length ? ` • ${q.length} en file` : "");
    } else if (this.typeTimer) {
      sL = "Aura écrit" + "●".repeat(1 + (Math.floor(Date.now() / 400) % 3));
    } else {
      sL = `${AURA_NAME} • ${this.state.effort} • ${this.state.lang || "fr"}`;
    }
    const rParts = [];
    if (this.timer) {
      const left = Math.max(0, this.timer.until - Date.now());
      const mm = String(Math.floor(left / 60000)).padStart(2, "0");
      const ss = String(Math.floor((left % 60000) / 1000)).padStart(2, "0");
      rParts.push(`⏱ ${mm}:${ss} ${this.timer.label}`);
    }
    if (this.serve) rParts.push(`srv:${this.servePort}`);
    let tokSum = 0;
    for (const m of this.messages) {
      if (m.meta && m.meta.tok) tokSum += m.meta.tok;
      else if (m.role === "user" || m.role === "assistant") tokSum += Math.round(String(m.text || "").length / 4);
    }
    if (tokSum > 0) rParts.push(`~${tokSum >= 1000 ? (tokSum / 1000).toFixed(1) + "k" : tokSum} tok`);
    rParts.push(this.quotaText, br ? `⎇ ${br}` : "", cwd);
    sR = rParts.filter(Boolean).join(" • ");
    // Indicateurs prioritaires en tête de la partie droite (la fin est tronquée si étroit).
    if (this.scroll > 0) sR = `↑ ${Math.round((this.scroll / Math.max(1, maxScroll)) * 100)}% • PgDn : bas` + (sR ? " • " + sR : "");
    if (this.securityRequired) sR = "Tape /update" + (sR ? " • " + sR : "");
    else if (this.updateAvailable && !this.busy) sR = "Tape /update" + (sR ? " • " + sR : "");
    let sLine = sL;
    if (stripAnsi(sLine).length >= W) sLine = truncVis(sL, W);
    else if (sR) {
      const room = W - stripAnsi(sLine).length - 1;
      const rTxt = stripAnsi(sR).length > room ? (room >= 4 ? truncVis(sR, room) : "") : sR;
      if (rTxt) sLine += " ".repeat(Math.max(1, W - stripAnsi(sLine).length - stripAnsi(rTxt).length)) + rTxt;
    }
    const sLen = stripAnsi(sLine).length;
    if (sLen < W) sLine += " ".repeat(W - sLen);
    const thinking = this.busy && this.thinkSec !== null && this.thinkSec !== undefined;
    out += HB + (thinking ? P.lavender : HF) + sLine + P.reset;
    if (cursorCol >= 0 && !this.modal) {
      const inputRow = viewH + queueH + compH + 2 + cursorRowOff;
      out += `\x1b[${inputRow + 1};${cursorCol + 1}H\x1b[?25h`;
    }
    out += "\x1b[?2026l";
    process.stdout.write(out);
  }

  updateCompletion() {
    const m1 = /^\/([a-z]*)$/.exec(this.input);
    if (m1) {
      const items = COMMANDS
        .filter((c) => c.name.startsWith("/" + m1[1]))
        .map((c) => ({ insert: c.name + " ", display: `${c.name}  —  ${c.desc}` }));
      this.completion = items.length ? { items, sel: 0 } : null;
      return;
    }
    // Complétion des chemins de fichiers pour /skills import|upload|importer <chemin.md>.
    const mf = /^\/skills\s+(import|upload|importer)\s+(.*)$/i.exec(this.input);
    if (mf) {
      const frag = mf[2].toLowerCase();
      const items = scanFiles()
        .filter((f) => f.toLowerCase().includes(frag))
        .slice(0, 8)
        .map((f) => ({ insert: `/skills ${mf[1]} ${f}`, display: f }));
      this.completion = items.length ? { items, sel: 0 } : null;
      return;
    }
    const m2 = /^\/(\w+)\s+(\S*)$/.exec(this.input);
    if (m2) {
      const cmd = COMMANDS.find((c) => c.name === "/" + m2[1]);
      if (cmd && cmd.values) {
        const items = cmd.values
          .filter((v) => v.startsWith(m2[2]))
          .map((v) => ({ insert: `/${m2[1]} ${v}`, display: v }));
        this.completion = items.length ? { items, sel: 0 } : null;
        return;
      }
      if (cmd && cmd.files) {
        const frag = m2[2].toLowerCase();
        const items = scanFiles()
          .filter((f) => f.toLowerCase().includes(frag))
          .slice(0, 8)
          .map((f) => ({ insert: `/${m2[1]} ${f}`, display: f }));
        this.completion = items.length ? { items, sel: 0 } : null;
        return;
      }
      if (cmd && cmd.skills) {
        const frag = m2[2].toLowerCase();
        const items = listSkills()
          .filter((s) => (s.id + " " + s.name).toLowerCase().includes(frag))
          .slice(0, 8)
          .map((s) => ({ insert: `/${m2[1]} ${s.id}`, display: `${s.id}  —  ${s.name}` }));
        this.completion = items.length ? { items, sel: 0 } : null;
        return;
      }
    }
    const before = this.input.slice(0, this.cursor);
    const ma = /(^|[\s(])@([\w.\-/:\\]*)$/.exec(before);
    if (ma) {
      const frag = ma[2].toLowerCase();
      const head = before.slice(0, before.length - ma[2].length);
      const tail = this.input.slice(this.cursor);
      const items = scanFiles()
        .filter((f) => f.toLowerCase().includes(frag))
        .slice(0, 8)
        .map((f) => ({ insert: head + f + " " + tail, cursor: (head + f + " ").length, display: "@" + f }));
      this.completion = items.length ? { items, sel: 0 } : null;
      return;
    }
    this.completion = null;
  }

  acceptCompletion() {
    if (!this.completion || !this.completion.items.length) return false;
    const it = this.completion.items[Math.min(this.completion.sel, this.completion.items.length - 1)];
    this.input = it.insert;
    this.cursor = it.cursor != null ? Math.min(it.cursor, this.input.length) : this.input.length;
    this.updateCompletion();
    this.render();
    return true;
  }

  onEdit() {
    this.updateCompletion();
    this.render();
  }

  histPrev() {
    if (!this.hist.length) return;
    if (this.histIdx === -1) { this.draft = this.input; this.histIdx = this.hist.length - 1; }
    else if (this.histIdx > 0) this.histIdx--;
    this.input = this.hist[this.histIdx];
    this.cursor = this.input.length;
    this.onEdit();
  }

  histNext() {
    if (this.histIdx === -1) return;
    if (this.histIdx >= this.hist.length - 1) { this.histIdx = -1; this.input = this.draft; }
    else { this.histIdx++; this.input = this.hist[this.histIdx]; }
    this.cursor = this.input.length;
    this.onEdit();
  }

  // Bloque Aura quand une mise à jour de sécurité obligatoire est disponible.
  // Retourne true si le verrou est posé ou renforcé.
  lockForSecurity(info) {
    const v = info && info.version ? String(info.version).trim() : "";
    if (!v) return false;
    if (this.securityRequired && cmpVer(this.securityRequired.version, v) >= 0) return false;
    this.securityRequired = {
      version: v,
      message: (info && info.message) || "Mise à jour de sécurité obligatoire.",
    };
    this.queue = [];
    this.pendingWrite = null;
    this.completion = null;
    this.modal = null;
    this.sidebar = false;
    this.apiPanel = false;
    this.account = false;
    this.celebrating = false;
    if (this.confirmState) this.resolveConfirm(false);
    if (this.typeTimer) {
      if (this.typingMsg) this.typingMsg.text = this.typingMsg.full;
      clearInterval(this.typeTimer);
      this.typeTimer = null;
      this.typingMsg = null;
    }
    if (this.busy && !this.cancelled) {
      this.cancelled = true;
      try { if (this.abort) this.abort.abort(); } catch { /* ignore */ }
    }
    this.render();
    return true;
  }

  submit() {
    let line = this.input.trim();
    if (line.startsWith("!")) {
      const sp = line.indexOf(" ");
      const name = sp < 0 ? line.slice(1) : line.slice(1, sp);
      const rest = sp < 0 ? "" : line.slice(sp + 1);
      const hit = loadList(MACROS_FILE).find((x) => x.name === name);
      if (!hit) {
        // Pas de macro : !cmd devient une commande shell directe (style Claude Code).
        line = ("/bash " + line.slice(1)).trim();
      } else {
        line = (hit.text + " " + rest).trim();
      }
    }
    this.completion = null;
    if (!line) { this.render(); return; }
    if (this.securityRequired && !securityCommandAllowed(line)) {
      this.input = "";
      this.cursor = 0;
      this.offset = 0;
      this.sys(securityBlockedNotice(this.securityRequired));
      return;
    }
    if (this.hist[this.hist.length - 1] !== line) this.hist.push(line);
    if (this.hist.length > 200) this.hist.splice(0, this.hist.length - 200);
    try { saveJson(HIST_FILE, this.hist); } catch { /* ignore */ }
    this.histIdx = -1;
    this.input = "";
    this.cursor = 0;
    this.offset = 0;
    this.stuck = true;
    this.scroll = 0;
    if (this.busy) {
      // Commande immédiate gérée par main.js (ex : /queue clear), sinon mise en file.
      if (typeof this.onBusyCommand === "function" && this.onBusyCommand(line)) return;
      this.queue.push(line);
      this.render();
      return;
    }
    if (this.typeTimer) {
      if (this.typingMsg) this.typingMsg.text = this.typingMsg.full;
      clearInterval(this.typeTimer);
      this.typeTimer = null;
      this.typingMsg = null;
    }
    this.render();
    if (this.onLine && !this.stopped) this.onLine(line);
  }

  insertInputNewline() {
    this.input = this.input.slice(0, this.cursor) + "\n" + this.input.slice(this.cursor);
    this.cursor++;
    this.onEdit();
  }

  applyEnterSequence(mod) {
    if (this.modal || this.confirmState) return;
    if (mod) this.insertInputNewline();
    else this.submit();
  }

  handleKey(str, key) {
    // Événements souris SGR (molette) : \x1b[<bouton;col;ligneM|m
    if (this._mouseBuf !== null) {
      if (str && /^[0-9;Mm]$/.test(str)) {
        this._mouseBuf += str;
        const mm = /^(\d+);(\d+);(\d+)([Mm])$/.exec(this._mouseBuf);
        if (mm) {
          const rawBtn = parseInt(mm[1], 10);
          const btn = rawBtn & ~28;
          this._mouseBuf = null;
          if (btn === 64) this.scrollBy(3);
          else if (btn === 65) this.scrollBy(-3);
          else if (rawBtn === 0 && mm[4] === "M") this.handleClick(parseInt(mm[2], 10), parseInt(mm[3], 10));
          return;
        }
        if (this._mouseBuf.length > 24) this._mouseBuf = null;
        return;
      }
      this._mouseBuf = null;
    }
    if (key.sequence === "\x1b[<") { this._mouseBuf = ""; return; }
    // Collage entre crochets : les retours à la ligne restent dans la saisie.
    if (key.name === "paste-start") { this.pasting = true; this._pasteCR = false; return; }
    if (key.name === "paste-end") { this.pasting = false; this._pasteCR = false; return; }
    const wasPasteCR = this._pasteCR;
    this._pasteCR = false;
    // Shift/Ctrl/Alt+Entrée selon le terminal (séquences CSI-u ou modifyOtherKeys).
    if (this._keySeqBuf !== null) {
      const piece = key.sequence && !str ? String(key.sequence) : String(str || key.sequence || "");
      this._keySeqBuf += piece;
      const mod = parseModifiedEnter(this._keySeqBuf);
      if (mod !== null) { this._keySeqBuf = null; this.applyEnterSequence(mod); return; }
      if (this._keySeqBuf.length > 24 || !/^\x1b\[(?:13|27);[0-9;]*$/.test(this._keySeqBuf)) this._keySeqBuf = null;
      return;
    }
    const rawSeq = String(key.sequence || str || "");
    // Node readline peut mettre key.name à undefined ou à la chaîne "undefined" pour une séquence inconnue.
    const noName = !key.name || key.name === "undefined";
    if (noName && /^\x1b\[(?:13|27);[0-9;]*$/.test(rawSeq)) { this._keySeqBuf = rawSeq; return; }
    const seqMod = noName ? parseModifiedEnter(rawSeq) : null;
    if (seqMod !== null) { this.applyEnterSequence(seqMod); return; }
    if (key.ctrl && (key.name === "c" || key.name === "d")) { this.quit(); return; }
    if (this.updatePanel) return;
    // Aura verrouillée : pas de panneaux, palette, aide ni changement de conversation.
    if (this.securityRequired && (key.name === "f1" || key.name === "f2" || key.name === "f3" || (key.ctrl && (key.name === "p" || key.name === "o")))) return;
    const pageStep = Math.max(3, (this.lastViewH || 10) - 2);
    if (key.name === "pageup") { this.scrollBy(pageStep); return; }
    if (key.name === "pagedown") { this.scrollBy(-pageStep); return; }
    if (this.celebrating) { this.celebrating = false; return; }
    if (this.modal) {
      const list = this.modalItems();
      const n = list.length || 1;
      if (key.name === "up") { this.modal.sel = (this.modal.sel - 1 + n) % n; this.render(); return; }
      if (key.name === "down") { this.modal.sel = (this.modal.sel + 1) % n; this.render(); return; }
      if (key.name === "return" || key.name === "tab") {
        if (!list.length) { this.render(); return; }
        const it = list[Math.min(this.modal.sel, list.length - 1)];
        const cb = this.modal.onPick;
        this.modal = null;
        if (cb) cb(it ? it.value : null);
        else this.render();
        if (typeof this.pumpQueue === "function") this.pumpQueue();
        return;
      }
      if (key.name === "escape") {
        if (this.modal.filter) { this.modal.filter = ""; this.modal.sel = 0; this.render(); return; }
        const cb = this.modal.onPick;
        this.modal = null;
        if (cb) cb(null);
        else this.render();
        if (typeof this.pumpQueue === "function") this.pumpQueue();
        return;
      }
      if (this.modal.filterable && str && str.length === 1 && !key.ctrl && !key.meta && str >= " ") {
        this.modal.filter += str;
        this.modal.sel = 0;
        this.render();
        return;
      }
      if (this.modal.filterable && key.name === "backspace" && this.modal.filter) {
        this.modal.filter = this.modal.filter.slice(0, -1);
        this.modal.sel = 0;
        this.render();
        return;
      }
      return;
    }
    if (this.sidebar && key.meta && str && /^[1-9]$/.test(str)) {
      this.switchSession(parseInt(str, 10) - 1);
      return;
    }
    // F2 (API actuelle) reste disponible même pendant une réponse ou une confirmation.
    if (key.name === "f2") { this.toggleApiPanel(); return; }
    if (this.confirmState) {
      const c = (str || "").toLowerCase();
      if (c === "y" || c === "o") this.resolveConfirm(true);
      else if (c === "t" && this.confirmState.always) this.resolveConfirm("always");
      else if (c === "n" || key.name === "escape" || key.name === "return") this.resolveConfirm(false);
      return;
    }
    // Pendant une réponse, on peut continuer à écrire : Entrée met le message en file.
    if (this.busy || this.typeTimer) {
      if (key.name === "escape") {
        if (this.typeTimer && this.typingMsg) {
          this.typingMsg.text = this.typingMsg.full;
          clearInterval(this.typeTimer);
          this.typeTimer = null;
          this.typingMsg = null;
          this.render();
        } else if (this.busy) {
          this.cancelled = true;
          try { if (this.abort) this.abort.abort(); } catch { /* ignore */ }
        }
        return;
      }
    }
    if (key.ctrl && key.name === "p") { this.openPalette(); return; }
    if (key.ctrl && key.name === "o") { if (typeof this.onQuickSwitch === "function") this.onQuickSwitch(); else { this.input = "/conv "; this.cursor = this.input.length; this.onEdit(); } return; }
    if (key.name === "f1") { this.openHelp(); return; }
    if (key.name === "f3") { this.toggleAccount(); return; }
    const enterKey = key.name === "return" || key.name === "enter";
    if (str === "\n" || (enterKey && (key.meta || key.ctrl || key.shift)) || (this.pasting && enterKey)) {
      // Collage CRLF : un seul saut de ligne pour un retour Windows.
      if (this.pasting && wasPasteCR && key.name === "enter" && str === "\n") return;
      this.insertInputNewline();
      if (this.pasting && str === "\r") this._pasteCR = true;
      return;
    }
    if (enterKey) {
      // « \ » en fin de ligne puis Entrée = continuer sur la ligne suivante.
      if (key.name === "return" && this.cursor > 0 && this.input[this.cursor - 1] === "\\") {
        this.input = this.input.slice(0, this.cursor - 1) + "\n" + this.input.slice(this.cursor);
        this.onEdit();
        return;
      }
      this.submit();
      return;
    }
    switch (key.name) {
      case "backspace":
        if (this.cursor > 0) {
          this.input = this.input.slice(0, this.cursor - 1) + this.input.slice(this.cursor);
          this.cursor--;
          this.onEdit();
        }
        return;
      case "delete":
        this.input = this.input.slice(0, this.cursor) + this.input.slice(this.cursor + 1);
        this.onEdit();
        return;
      case "left": if (this.cursor > 0) this.cursor--; this.render(); return;
      case "right": if (this.cursor < this.input.length) this.cursor++; this.render(); return;
      case "home": this.cursor = 0; this.render(); return;
      case "end": this.cursor = this.input.length; this.render(); return;
      case "up":
        if (this.completion) {
          const n = this.completion.items.length;
          this.completion.sel = (this.completion.sel - 1 + n) % n;
          this.render();
          return;
        }
        this.histPrev();
        return;
      case "down":
        if (this.completion) {
          this.completion.sel = (this.completion.sel + 1) % this.completion.items.length;
          this.render();
          return;
        }
        this.histNext();
        return;
      case "tab": this.acceptCompletion(); return;
      case "escape":
        if (this.apiPanel || this.sidebar || this.account) { this.apiPanel = false; this.sidebar = false; this.account = false; this.render(); }
        else if (this.completion) { this.completion = null; this.render(); }
        else if (this.input) { this.input = ""; this.cursor = 0; this.render(); }
        return;
    }
    if (str && str.length === 1 && !key.ctrl && !key.meta) {
      this.input = this.input.slice(0, this.cursor) + str + this.input.slice(this.cursor);
      this.cursor += str.length;
      this.onEdit();
    }
  }
}

