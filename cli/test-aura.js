// cli/test-aura.js — suite de tests AuraCode (harnais maison, sans réseau réel).
// Usage : node cli/test-aura.js [--filter mot] [--list] [--verbose] [--bail] [--timeout ms]
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const { createHarness, jsonResponse, textResponse } = require("./test/harness");

const ROOT = __dirname; // dossier cli/
const REPO = path.join(ROOT, "..");
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));

// ---------- Options en ligne de commande ----------
const argv = process.argv.slice(2);
if (argv.includes("--help") || argv.includes("-h")) {
  console.log(
    "Usage : node cli/test-aura.js [options]\n" +
    "  --filter mot   ne lance que les tests dont le nom contient mot\n" +
    "  --list         liste les tests sans les lancer\n" +
    "  --verbose      affiche le détail des piles d'erreurs\n" +
    "  --bail         arrête au premier échec\n" +
    "  --timeout ms   délai maximum par test (défaut : 15000)"
  );
  process.exit(0);
}
const argValue = (name) => {
  const i = argv.indexOf(name);
  if (i >= 0 && argv[i + 1] && !argv[i + 1].startsWith("--")) return argv[i + 1];
  const eq = argv.find((a) => a.startsWith(name + "="));
  return eq ? eq.slice(name.length + 1) : "";
};
const harness = createHarness({
  filter: argValue("--filter") || argValue("-k"),
  bail: argv.includes("--bail"),
  verbose: argv.includes("--verbose") || argv.includes("-v"),
  list: argv.includes("--list"),
  timeout: Number(argValue("--timeout")) || 15000,
});
const { group, test } = harness;

// ---------- Environnement isolé : jamais le ~/.auracode réel ----------
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), "auracode-suite-"));
const FAKE_HOME = path.join(SANDBOX, "home");
fs.mkdirSync(FAKE_HOME, { recursive: true });
process.env.HOME = FAKE_HOME;
process.env.USERPROFILE = FAKE_HOME;
for (const k of ["AUTOAI_API_URL", "AURA_API", "AUTOAI_API_KEY"]) delete process.env[k];
// Aucune notification système pendant les tests (les tests dédiés passent leurs propres options).
process.env.AURACODE_NO_NOTIF = "1";
process.on("exit", () => { try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* ignore */ } });

// ---------- Chargement de l'application (vraies sources, sans main.js) ----------
const srcPath = (p) => path.join(ROOT, "src", p);
const readSrc = (p) => fs.readFileSync(srcPath(p), "utf8");
const EXPORTS = [
  "PKG", "HOME", "HIST_FILE", "API", "AUTOAI_PRODUCT", "AUTOAI_VENDOR", "AURA_NAME", "AURACODE_ABOUT", "SYSTEM",
  "autoaiSystemPrompt", "autoaiInfoLines", "autoaiModel", "autoaiChat", "agentTurn",
  "trimChatMessages", "wantsAction", "serializeTool", "extractTool",
  "skillParse", "listSkills", "backupList", "snapshotFile", "sessionSpend",
  "SKILLS_SITE", "SKILLS_CATALOG_FALLBACK", "cleanSkillId", "skillsCatalogParse", "skillsCatalogFetch",
  "skillsDownload", "skillWrite", "skillRemove", "skillsActiveIds", "skillsSetActive", "skillsEnabled",
  "skillsFind", "skillsIsActive", "skillsActivate", "activeSkillsPrompt", "skillsInstall", "skillsImportFile", "openUrl",
  "parseSkillArgs", "handleSkillsCommand",
  "denyHit", "DENY_MSG", "formatAdminStats", "sandboxSpawnArgs", "unavailableText", "auraFile",
  "checkUpdate", "selfUpdate", "checkSecurityUpdate", "securityRequirement", "SECURITY_FLOOR", "securityBlockLines", "securityLockMessage", "securityCommandAllowed", "securityBlockedNotice", "localChatLoad", "localChatSave", "localChatClear", "TOOLS",
  "getSessionId", "setSessionId", "localSessions", "localConversationLoad", "localConversationSave", "localConversationClear", "localConversationDelete", "CONVERSATIONS_FILE",
  "cmpVer", "stripAnsi", "wrapText", "wrapRows", "mdInline", "truncVis", "vbar", "calcExpr", "parseDur",
  "exportTxt", "exportHtml", "findMatches", "fmtSize", "loadJson", "saveJson",
  "fullMessageText", "copyPayload", "clipboardFormat", "clipboardPlan", "copyToClipboard",
  "notifClean", "extractQuestion", "replyAsksQuestion", "notifTerminalSeq", "notifCommand", "sendNotification", "notifyTaskDone", "notifyTurnEnd", "notifyQuestion",
  "Screen", "COMMANDS", "handleBusyCommand", "CONFIG_FILE",
  "findClickTargets", "wrapLines", "openPath", "underlineSpans",
  "buildExeRelaunchPs", "updateRelaunchPlan", "updateProgressPct", "runUpdateAnimation",
  "COWORK_TTL_MS", "coworkRelayBase", "coworkMakeId", "coworkParseId", "coworkLink", "coworkTopic", "coworkHostId", "coworkFitChatPayload", "coworkFormatLeft",
  "coworkCleanName", "coworkCleanText", "coworkParseMessage", "coworkHistoryChunks", "startCoworkRelay", "buildCoworkTabSpec",
  "newYear2027Party", "NEW_YEAR_2027_TITLE", "fireworksTitleCells",
  "webSearch", "webReadUrl", "webFetchPage", "webParseDdgLite", "webParseBing", "webCleanResultUrl", "webHtmlToText", "webNormUrl",
];
function loadApp(opts = {}) {
  const parts = opts.parts || ["shared.js", "backend.js", "ui.js"];
  let code = parts.map(readSrc).join("\n");
  // Même injection que scripts/bundle.js : la version vient de cli/package.json.
  code = code.replace(/const PKG = \{ version: "[^"]*" \};/, `const PKG = { version: "${pkg.version}" };`);
  code += `\nreturn { ${(opts.exports || EXPORTS).join(", ")} };`;
  const filename = opts.filename || path.join(SANDBOX, "virtual-auracode.js");
  // new Function partage une seule portée, comme le bundle ; require/__filename restent fournis.
  return new Function("require", "__filename", "__dirname", code)(require, filename, path.dirname(filename));
}
const app = loadApp();
const {
  PKG, HOME, API, AUTOAI_PRODUCT, AUTOAI_VENDOR, AURA_NAME, AURACODE_ABOUT, SYSTEM,
  autoaiSystemPrompt, autoaiInfoLines, autoaiModel, autoaiChat, agentTurn,
  trimChatMessages, wantsAction, serializeTool, extractTool,
  skillParse, listSkills, backupList, snapshotFile, sessionSpend,
  SKILLS_SITE, SKILLS_CATALOG_FALLBACK, cleanSkillId, skillsCatalogParse, skillsCatalogFetch,
  skillsDownload, skillWrite, skillRemove, skillsActiveIds, skillsSetActive, skillsEnabled,
  skillsFind, skillsIsActive, skillsActivate, activeSkillsPrompt, skillsInstall, skillsImportFile, openUrl,
  parseSkillArgs, handleSkillsCommand,
  denyHit, DENY_MSG, formatAdminStats, sandboxSpawnArgs, unavailableText, auraFile,
  checkUpdate, selfUpdate, checkSecurityUpdate, securityRequirement, SECURITY_FLOOR, securityBlockLines, securityLockMessage, securityCommandAllowed, securityBlockedNotice, localChatLoad, localChatSave, localChatClear, TOOLS,
  getSessionId, setSessionId, localSessions, localConversationLoad, localConversationSave, localConversationClear, localConversationDelete, CONVERSATIONS_FILE,
  cmpVer, stripAnsi, wrapText, wrapRows, mdInline, truncVis, vbar, calcExpr, parseDur,
  exportTxt, exportHtml, findMatches, fmtSize, loadJson, saveJson,
  fullMessageText, copyPayload, clipboardFormat, clipboardPlan, copyToClipboard,
  notifClean, extractQuestion, replyAsksQuestion, notifTerminalSeq, notifCommand, sendNotification, notifyTaskDone, notifyTurnEnd, notifyQuestion,
  Screen, COMMANDS, handleBusyCommand, CONFIG_FILE,
  findClickTargets, wrapLines, openPath, underlineSpans,
  buildExeRelaunchPs, updateRelaunchPlan, updateProgressPct, runUpdateAnimation,
  COWORK_TTL_MS, coworkRelayBase, coworkMakeId, coworkParseId, coworkLink, coworkTopic, coworkHostId, coworkFitChatPayload, coworkFormatLeft,
  coworkCleanName, coworkCleanText, coworkParseMessage, coworkHistoryChunks, startCoworkRelay, buildCoworkTabSpec,
  newYear2027Party, NEW_YEAR_2027_TITLE, fireworksTitleCells,
  webSearch, webReadUrl, webFetchPage, webParseDdgLite, webParseBing, webCleanResultUrl, webHtmlToText, webNormUrl,
} = app;

// ---------- Petits helpers de test ----------
const sgr = (s) => stripAnsi(String(s || ""));
// Retire toutes les séquences ANSI (couleurs, curseur, effacement) pour mesurer le texte visible.
const plain = (s) => String(s || "").replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "");
const escapeRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const nextVersion = (() => {
  const m = /^(.*\.)(\d+)$/.exec(pkg.version);
  return m ? m[1] + (Number(m[2]) + 1) : pkg.version + ".1";
})();
const oldVersion = "0.0.0.1";
const rawBase = "https://raw.githubusercontent.com/Grungyyt/auracode/main";

const makeUi = (opts = {}) => {
  const logs = [], confirms = [], tools = [], answers = [];
  const ui = {
    logs, confirms, tools, answers,
    denied: { ...(opts.denied || {}) },
    permits: {},
    thinking() {},
    sys(text) { logs.push(String(text)); },
    assistant(text) { answers.push(String(text)); },
    tool(name, ok, ms, out) { tools.push({ name, ok, ms, out: String(out) }); },
    confirm: async (q, always) => { confirms.push({ q, always }); return opts.confirm === undefined ? false : opts.confirm; },
    permitted: (n) => !!ui.permits[n],
    permit: (n) => { ui.permits[n] = true; },
    signal: null,
    cancelled: () => false,
  };
  return ui;
};

const makeScreen = (t, { cols = 100, rows = 30, state = {} } = {}) => {
  t.terminal(cols, rows);
  const s = new Screen({ key: "sk-test", effort: "middle", lang: "fr", theme: "pastel", model: "prumagpt-5.6", ...state }, null);
  s.hist = [];
  return s;
};
const renderPlain = async (t, s) => plain(await t.captureStdout(() => s.render()));
// Lignes visibles d'une frame complète (la dernière ligne, la barre de statut, n'a pas de saut de ligne final).
const frameLines = (out) => {
  const rows = plain(out).split("\n");
  if (rows[rows.length - 1] === "") rows.pop();
  return rows;
};

// =====================================================================
// 1. Helpers purs (shared.js)
// =====================================================================
group("helpers partagés (shared.js)", () => {
  test("cmpVer compare les versions numériquement", (t) => {
    t.ok(cmpVer("27.1.0.0.24", "1.4.0.0.26") > 0, "27.1.0.0.24 > 1.4.0.0.26");
    t.eq(cmpVer("v27.1.0.0.24", "27.1.0.0.24"), 0, "préfixe v ignoré");
    t.eq(cmpVer("1.4", "1.4.0.0"), 0, "zéros implicites");
    t.ok(cmpVer("1.2.0", "1.10.0") < 0, "comparaison numérique");
  });

  test("parseDur convertit les durées", (t) => {
    t.eq(parseDur("25m"), 25 * 60000);
    t.eq(parseDur("1h30m"), 90 * 60000);
    t.eq(parseDur("45s"), 45000);
    t.eq(parseDur("90"), 90 * 60000, "sans unité = minutes");
    t.throws(() => parseDur("n'importe quoi"), /durée/);
    t.throws(() => parseDur("0s"), /durée/);
  });

  test("calcExpr évalue sans eval", (t) => {
    t.eq(calcExpr("(2+3)*4"), 20);
    t.eq(calcExpr("2^3 + 1"), 9);
    t.eq(calcExpr("sqrt(16)"), 4);
    t.throws(() => calcExpr("process.exit(1)"), /inconnu/);
  });

  test("wrapRows découpe sans perdre les offsets", (t) => {
    const rows = wrapRows("bonjour le monde", 8);
    t.ok(rows.length >= 2);
    t.eq(rows[0].text, "bonjour");
    t.eq(rows[0].start, 0);
    t.eq(rows[1].start, 8);
    t.deepEq(wrapRows("abcdef", 2).map((r) => r.text), ["ab", "cd", "ef"]);
    t.eq(wrapRows("", 10)[0].text, "");
    t.eq(wrapRows("abc", 0).length, 3, "largeur 0 ramenée à 1");
  });

  test("wrapText gère les tabulations et la largeur", (t) => {
    const lines = wrapText("a\tb", 20);
    t.eq(lines.length, 1);
    t.includes(lines[0], "a    b");
    const many = wrapText("mot ".repeat(20), 20);
    t.ok(many.length > 1);
    t.ok(many.every((l) => l.length <= 20));
  });

  test("mdInline, truncVis et vbar", (t) => {
    t.includes(mdInline("**gras** et `code`"), "gras");
    t.includes(mdInline("# Titre"), "Titre");
    t.ok(!sgr(mdInline("**gras**")).includes("**"), "marqueurs retirés");
    t.eq(sgr(truncVis("abcdef", 3)), "abc");
    t.eq(sgr(vbar(50, 10)), "█████░░░░░");
  });

  test("skillParse et listSkills", (t) => {
    const s1 = skillParse("# Ma Comp\n> Fait des trucs\ncorps ici");
    t.eq(s1.name, "Ma Comp");
    t.eq(s1.desc, "Fait des trucs");
    t.eq(skillParse("juste une ligne").name, "juste une ligne");
    const dir = t.tmpDir("skills");
    fs.writeFileSync(path.join(dir, "b.md"), "# Bee\n> fait b\nxxx");
    fs.writeFileSync(path.join(dir, "a.md"), "# Aye\n> fait a\nyyy");
    fs.writeFileSync(path.join(dir, "skip.txt"), "ignoré");
    const sk = listSkills(dir);
    t.eq(sk.length, 2, "seuls les .md");
    t.deepEq(sk.map((x) => x.id), ["a", "b"]);
    t.eq(sk[0].desc, "fait a");
  });

  test("backupList et snapshotFile", (t) => {
    const root = t.tmpDir("backups");
    const writeBak = (name, time) => fs.writeFileSync(path.join(root, name),
      JSON.stringify({ file: "/x/" + name, rel: name, time, session: "s", existed: true, content: "c" }));
    writeBak("old.bak.json", 1000);
    writeBak("new.bak.json", 2000);
    fs.writeFileSync(path.join(root, "note.txt"), "ignoré");
    const bl = backupList(root);
    t.eq(bl.length, 2, "2 backups (.txt ignoré)");
    t.eq(bl[0].time, 2000, "plus récent d'abord");
    t.eq(bl[0].n, 1);
    t.eq(bl[1].n, 2);
    const snapRoot = t.tmpDir("snap");
    const target = path.join(snapRoot, "doc.txt");
    fs.writeFileSync(target, "v1");
    const fp1 = snapshotFile(target, "sess1", snapRoot);
    const m1 = JSON.parse(fs.readFileSync(fp1, "utf8"));
    t.eq(m1.existed, true);
    t.eq(m1.content, "v1");
    const fp2 = snapshotFile(path.join(snapRoot, "neuf.txt"), "sess1", snapRoot);
    const m2 = JSON.parse(fs.readFileSync(fp2, "utf8"));
    t.eq(m2.existed, false, "fichier nouveau marqué");
    t.eq(m2.content, null);
    const sub = path.join(snapRoot, "sub");
    fs.mkdirSync(sub);
    for (let i = 0; i < 55; i++) {
      fs.writeFileSync(path.join(sub, "f" + i + ".bak.json"),
        JSON.stringify({ file: target, rel: "doc.txt", time: 1000 + i, session: "s", existed: true, content: "v" + i }));
    }
    snapshotFile(target, "sess1", snapRoot);
    t.eq(backupList(snapRoot).length, 50, "prune à 50");
  });

  test("sessionSpend, denyHit et DENY_MSG", (t) => {
    const msgs = [
      { role: "user", text: "abcdefgh", meta: {} },
      { role: "assistant", text: "x".repeat(40), meta: { tok: 25 } },
      { role: "system", text: "y".repeat(100) },
    ];
    t.eq(sessionSpend(msgs), 27, "meta.tok sinon len/4, système ignoré");
    t.eq(denyHit({ denied: { exec: true } }, "exec"), true);
    t.eq(denyHit({}, "exec"), false);
    t.eq(denyHit(null, "exec"), false);
    t.includes(DENY_MSG("exec"), "exec");
  });

  test("formatAdminStats résume les statistiques", (t) => {
    const fake = {
      days: 14,
      totals: { requests: 100, tokens: 5000, errors: 2, users_active: 3, users_total: 5, locked_now: 1, avg_latency_ms: 42.5 },
      per_model: [{ model: "aura-1.1", requests: 90, tokens: 4000, errors: 1 }],
      per_day: [{ day: "2026-10-11", requests: 10, tokens: 500, users: 2 }],
      top_users: [{ user_id: "vth:1", requests: 50, tokens: 3000, images: 2 }],
    };
    const txt = formatAdminStats(fake);
    t.includes(txt, "100");
    t.includes(txt, "aura-1.1");
    t.includes(txt, "vth:1");
    t.includes(txt, "2026-10-11");
    t.eq(typeof formatAdminStats(null), "string", "robuste au vide");
  });

  test("sandboxSpawnArgs prépare cmd.exe", (t) => {
    const sb = sandboxSpawnArgs();
    t.eq(sb.launcher, "cmd.exe");
    t.eq(sb.args[0], "/c");
    t.eq(sb.args[1], "start");
    t.includes(sb.args, "--sandbox");
    t.includes(sb.args, "/k");
    t.ok(sb.args.some((a) => String(a).includes("Sandbox")));
  });

  test("unavailableText et auraFile", (t) => {
    t.includes(unavailableText("aura-1.3").join(" "), "préparons Aura 1.3");
    t.includes(unavailableText("aura-2").join(" "), "préparons Aura 2");
    const cwd = process.cwd();
    const dir = t.tmpDir("aura");
    try {
      process.chdir(dir);
      t.eq(auraFile(), "", "sans AURA.md");
      fs.writeFileSync(path.join(dir, "AURA.md"), "Mémoire projet");
      t.eq(auraFile(), "Mémoire projet", "lit AURA.md du dossier courant");
      fs.writeFileSync(path.join(dir, "AURA.md"), "x".repeat(3000));
      t.eq(auraFile().length, 1500, "tronqué à 1500 caractères");
    } finally { process.chdir(cwd); }
  });

  test("exportTxt, exportHtml et findMatches", (t) => {
    const msgs = [
      { role: "user", text: "Bonjour <b>" },
      { role: "assistant", text: "Salut" },
      { role: "tool", name: "read_file", output: "ok" },
    ];
    const txt = exportTxt(msgs);
    t.includes(txt, "Toi : Bonjour <b>");
    t.includes(txt, "Aura : Salut");
    t.includes(exportHtml(msgs), "Bonjour &lt;b&gt;");
    t.eq(findMatches(msgs, "salut").length, 1);
    t.eq(findMatches(msgs, "").length, 0);
  });

  test("fmtSize affiche o, Ko et Mo", (t) => {
    t.eq(fmtSize(512), "512 o");
    t.eq(fmtSize(2048), "2.0 Ko");
    t.eq(fmtSize(1048576 * 2), "2.0 Mo");
  });
});

// =====================================================================
// 2. Prompts, identité et AutoAI
// =====================================================================
group("prompts, identité et AutoAI", () => {
  test("autoaiInfoLines présente AutoAI", (t) => {
    const info = autoaiInfoLines();
    t.includes(info, "API Actuelle : AutoAI");
    t.includes(info, "reason : VTH AI est down");
    t.includes(info, "AutoAI est un produit de VTH AI");
  });

  test("autoaiModel applique les alias", (t) => {
    t.eq(autoaiModel("aura-1.1"), "prumagpt-5.6");
    t.eq(autoaiModel("prumagpt-5.6"), "prumagpt-5.6");
    t.eq(autoaiModel(""), "prumagpt-5.6");
    t.eq(autoaiModel("autre-modele"), "autre-modele");
  });

  test("trimChatMessages garde le prompt système et les messages récents", (t) => {
    const tr = trimChatMessages([
      { role: "system", content: "sys" },
      { role: "user", content: "u1" },
      { role: "assistant", content: "a1" },
      { role: "user", content: "u2" },
    ], 2, 10000);
    t.eq(tr[0].role, "system");
    t.eq(tr.length, 3);
    t.eq(tr[2].content, "u2");
    const big = trimChatMessages([
      { role: "system", content: "sys" },
      { role: "user", content: "x".repeat(500) },
      { role: "assistant", content: "y".repeat(500) },
      { role: "user", content: "fin" },
    ], 10, 600);
    t.eq(big[0].content, "sys", "le prompt système reste");
    t.eq(big[big.length - 1].content, "fin");
  });

  test("wantsAction distingue action et question", (t) => {
    t.eq(wantsAction("Crée le fichier hello.txt avec le contenu bonjour"), true);
    t.eq(wantsAction("Lis le fichier README.md"), true);
    t.eq(wantsAction("Quel fichier as-tu créé ?"), false);
    t.eq(wantsAction("Explique-moi ce que fait ce script"), false);
    t.eq(wantsAction("Cherche sur internet la météo à Paris"), true);
    t.eq(wantsAction("Ouvre le lien https://example.com"), true);
    t.eq(wantsAction("Comment chercher sur internet ?"), false);
    t.eq(wantsAction("Push mon code sur GitHub"), true, "push demandé");
    t.eq(wantsAction("Fais un pull du dépôt"), true, "pull demandé");
    t.eq(wantsAction("Récupère les derniers commits"), true);
    t.eq(wantsAction("Envoie le projet sur GitHub"), true);
    t.eq(wantsAction("Tu peux push ?"), false, "question sur push");
    t.eq(wantsAction("Comment faire un pull ?"), false, "question sur pull");
    t.eq(wantsAction(""), false);
  });

  test("feux d'artifice du Nouvel An 2027", (t) => {
    t.includes(NEW_YEAR_2027_TITLE, "2027");
    t.eq(newYear2027Party(new Date(2026, 11, 30, 23, 59, 59).getTime()), false, "avant la fête");
    t.eq(newYear2027Party(new Date(2026, 11, 31, 0, 0, 0).getTime()), true, "réveillon");
    t.eq(newYear2027Party(new Date(2027, 0, 1, 12, 0, 0).getTime()), true, "jour de l'an");
    t.eq(newYear2027Party(new Date(2027, 0, 1).getTime()), true, "objet Date accepté");
    t.eq(newYear2027Party(new Date(2027, 0, 7, 23, 59, 59).getTime()), true, "fin de fenêtre");
    t.eq(newYear2027Party(new Date(2027, 0, 8, 0, 0, 0).getTime()), false, "après la fenêtre");
    t.eq(newYear2027Party(new Date(2027, 5, 15).getTime()), false, "milieu d'année");
    t.eq(newYear2027Party("pas une date"), false, "date invalide");
    const cells = fireworksTitleCells(NEW_YEAR_2027_TITLE);
    t.eq(cells.width, 24, "largeur visible du titre");
    t.eq(cells.cells.filter((c) => c.s === "🎆").length, 2, "emojis entiers");
    t.ok(cells.cells.every((c) => !/[\uD800-\uDFFF]/.test(c.s.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, ""))), "aucune demi-paire isolée");
    const small = fireworksTitleCells("🎆ab");
    t.eq(small.width, 4, "emoji large compté 2 colonnes");
    t.eq(small.cells[0].s, "🎆", "emoji non coupé");
    const mainSrc = readSrc("main.js");
    t.includes(mainSrc, "newYear2027Party()");
    t.includes(mainSrc, "NEW_YEAR_2027_TITLE");
  });

  test("serializeTool et extractTool font l'aller-retour", (t) => {
    const s = serializeTool("write_file", { path: "a.txt", content: "x" });
    const ex = extractTool("bla " + s + " suite");
    t.eq(ex.name, "write_file");
    t.deepEq(ex.args, { path: "a.txt", content: "x" });
    t.eq(extractTool("aucun outil"), null);
    const bad = extractTool('<tool name="x">{pas du json}</tool>');
    t.eq(bad.name, "x");
    t.deepEq(bad.args, {});
    t.includes(bad._raw, "pas du json");
  });

  test("l'IA s'appelle Aura et connaît AuraCode", (t) => {
    t.eq(AURA_NAME, "Aura");
    const p = autoaiSystemPrompt("français");
    t.includes(p, "Ton nom est Aura");
    t.includes(SYSTEM, "Tu es Aura");
    t.includes(SYSTEM, "Ton nom est Aura");
    t.includes(AURACODE_ABOUT, "AuraCode (version " + pkg.version + ")");
    for (const [label, txt] of [["prompt direct", p], ["prompt agent", SYSTEM]]) {
      t.includes(txt, "AuraCode (version " + pkg.version + ")", label + " : version");
      t.includes(txt, "créé par VTH Group", label + " : créateur");
      t.includes(txt, "AutoAI", label + " : AutoAI");
      t.includes(txt, "produit de VTH AI", label + " : VTH AI");
      t.includes(txt, "assistant IA en terminal", label + " : type");
      t.includes(txt, "réponse directe", label + " : mode direct");
      t.includes(txt, "demande confirmation", label + " : confirmations");
      t.includes(txt, "chercher sur internet", label + " : internet");
      t.notMatch(txt, /aura-[0-9]|prumagpt/i, label + " : aucun nom de modèle");
    }
    t.includes(p, "/queue");
    t.includes(p, "/update");
    t.includes(p, "Réponds en français");
    t.includes(autoaiSystemPrompt("English"), "Réponds en English");
  });

  test("autoaiChat envoie le prompt AuraCode et lit la réponse", async (t) => {
    const mock = t.mockFetch((url, init) => {
      t.eq(url, API + "/chat/completions", "URL AutoAI");
      const body = JSON.parse(init.body);
      t.eq(body.model, "prumagpt-5.6", "alias résolu");
      t.eq(body.messages[0].role, "system");
      t.includes(body.messages[0].content, "créé par VTH Group");
      t.includes(body.messages[0].content, "Réponds en English");
      t.eq(body.messages[body.messages.length - 1].content, "Who are you?");
      t.eq(init.headers.Authorization, "Bearer sk-test");
      return jsonResponse({
        model: "prumagpt-5.6",
        choices: [{ message: { content: "  Bonjour  " } }],
        usage: { prompt_tokens: 10, completion_tokens: 4, total_tokens: 14 },
      });
    });
    const res = await autoaiChat({ message: "Who are you?", model: "aura-1.1", lang: "en" }, "sk-test");
    t.eq(mock.calls.length, 1);
    t.eq(res.reply, "Bonjour");
    t.eq(res.model, "prumagpt-5.6");
    t.deepEq(res.usage, { prompt_tokens: 10, completion_tokens: 4, total_tokens: 14 });
    t.eq(res.tool_calls.length, 0);
  });

  test("autoaiChat normalise les tool_calls OpenAI", async (t) => {
    t.mockFetch(() => jsonResponse({
      choices: [{
        message: {
          content: null,
          tool_calls: [
            { type: "function", function: { name: "read_file", arguments: '{"path":"a.txt"}' } },
            { type: "function", function: { name: "write_file", arguments: "{invalide" } },
            { type: "function", function: { name: "", arguments: "{}" } },
          ],
        },
      }],
    }));
    const res = await autoaiChat({ message: "fais", history: [{ role: "system", content: "sys" }] }, "sk-test");
    t.eq(res.reply, "");
    t.deepEq(res.tool_calls, [
      { name: "read_file", args: { path: "a.txt" } },
      { name: "write_file", args: {} },
    ], "JSON invalide → {}, entrée sans nom ignorée");
    t.includes(serializeTool("read_file", res.tool_calls[0].args), "read_file");
  });

  test("autoaiChat mémorise l'historique local (remember)", async (t) => {
    const sid = "sess-remember-" + Date.now();
    const mock = t.mockFetch((url, init) => {
      const body = JSON.parse(init.body);
      const last = body.messages[body.messages.length - 1];
      return jsonResponse({ choices: [{ message: { content: "réponse à " + last.content } }] });
    });
    const first = await autoaiChat({ message: "premier", session_id: sid, remember: true }, "sk-test");
    t.eq(first.reply, "réponse à premier");
    t.deepEq(localChatLoad(sid), [
      { role: "user", content: "premier" },
      { role: "assistant", content: "réponse à premier" },
    ]);
    const second = await autoaiChat({ message: "deuxième", session_id: sid, remember: true }, "sk-test");
    t.eq(second.reply, "réponse à deuxième");
    const body2 = JSON.parse(mock.calls[1].body);
    const contents = body2.messages.map((m) => m.role + ":" + m.content);
    t.eq(body2.messages[0].role, "system");
    t.includes(contents, "user:premier", "historique local renvoyé");
    t.includes(contents, "assistant:réponse à premier");
    t.eq(localChatLoad(sid).length, 4);
  });

  test("autoaiChat remonte les erreurs HTTP", async (t) => {
    t.mockFetch(() => jsonResponse({ error: { message: "quota dépassé" } }, 429));
    const err = await t.rejects(
      autoaiChat({ message: "salut", history: [{ role: "system", content: "sys" }] }, "sk-test"),
      /quota dépassé/
    );
    t.eq(err.status, 429);
  });

  test("agentTurn envoie le protocole et affiche la réponse", async (t) => {
    try { fs.unlinkSync(path.join(HOME, "sessions.json")); } catch { /* neuf */ }
    const ui = makeUi();
    const mock = t.mockFetch((url, init) => {
      t.eq(url, API + "/chat/completions", "URL AutoAI");
      const body = JSON.parse(init.body);
      t.eq(body.messages[0].role, "system");
      t.includes(body.messages[0].content, "AuraCode (version " + pkg.version + ")");
      t.includes(body.messages[0].content, "créé par VTH Group");
      t.includes(body.messages[0].content, "Contexte PC");
      const last = body.messages[body.messages.length - 1];
      t.eq(last.role, "user");
      t.eq(last.content, "C'est quoi AuraCode ?");
      return jsonResponse({
        choices: [{ message: { content: "AuraCode est un assistant IA en terminal créé par VTH Group." } }],
        usage: { total_tokens: 12 },
      });
    });
    await agentTurn("C'est quoi AuraCode ?", "sk-test", "aura-1.1", "middle", ui);
    t.eq(mock.calls.length, 1);
    t.eq(ui.answers[0], "AuraCode est un assistant IA en terminal créé par VTH Group.");
    t.ok(ui.logs.some((l) => l.startsWith("réfléchi en ")), "temps de réflexion affiché");
    const sid = JSON.parse(fs.readFileSync(path.join(HOME, "sessions.json"), "utf8"))[process.cwd()];
    t.ok(sid, "session locale créée");
    const saved = localChatLoad(sid);
    t.eq(saved[saved.length - 2].content, "C'est quoi AuraCode ?");
    t.eq(saved[saved.length - 1].content, "AuraCode est un assistant IA en terminal créé par VTH Group.");
  });

  test("agentTurn exécute un outil puis répond (confirmation demandée)", async (t) => {
    try { fs.unlinkSync(path.join(HOME, "sessions.json")); } catch { /* neuf */ }
    const file = path.join(t.tmpDir("outil"), "hello.txt");
    const ui = makeUi({ confirm: false });
    let step = 0;
    const mock = t.mockFetch((url, init) => {
      step++;
      const body = JSON.parse(init.body);
      if (step === 1) {
        return jsonResponse({
          choices: [{
            message: {
              content: null,
              tool_calls: [{ type: "function", function: { name: "write_file", arguments: JSON.stringify({ path: file, content: "bonjour" }) } }],
            },
          }],
        });
      }
      const contents = body.messages.map((m) => m.content).join("\n");
      t.includes(contents, "Résultat de write_file :\nAnnulé par l'utilisateur.");
      return jsonResponse({ choices: [{ message: { content: "Je n'ai rien écrit." } }] });
    });
    await agentTurn("Crée le fichier " + file, "sk-test", "aura-1.1", "middle", ui);
    t.eq(mock.calls.length, 2, "deux appels AutoAI");
    t.eq(fs.existsSync(file), false, "pas d'écriture sans confirmation");
    t.eq(ui.tools.length, 1);
    t.eq(ui.tools[0].name, "write_file");
    t.eq(ui.tools[0].ok, true);
    t.includes(ui.tools[0].out, "Annulé par l'utilisateur.");
    t.eq(ui.answers[0], "Je n'ai rien écrit.");
    t.ok(ui.confirms.length >= 1, "confirmation demandée");
  });

  test("agentTurn exécute web_search puis répond", async (t) => {
    try { fs.unlinkSync(path.join(HOME, "sessions.json")); } catch { /* neuf */ }
    const liteHtml = `<tr><td><a rel="nofollow" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fa&amp;rut=1" class='result-link'>AuraCode</a></td></tr><tr><td class='result-snippet'>Assistant en terminal</td></tr>`;
    let step = 0;
    const mock = t.mockFetch((url, init) => {
      if (url.startsWith("https://lite.duckduckgo.com/lite/")) return new Response(liteHtml, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } });
      t.includes(url, "/chat/completions");
      step++;
      const body = JSON.parse(init.body);
      if (step === 1) {
        return jsonResponse({
          choices: [{
            message: {
              content: null,
              tool_calls: [{ type: "function", function: { name: "web_search", arguments: JSON.stringify({ query: "AuraCode" }) } }],
            },
          }],
        });
      }
      const contents = body.messages.map((m) => m.content).join("\n");
      t.includes(contents, "Résultat de web_search :");
      t.includes(contents, "https://example.com/a");
      t.includes(contents, "Assistant en terminal");
      return jsonResponse({ choices: [{ message: { content: "J'ai trouvé la page." } }] });
    });
    const ui = makeUi();
    await agentTurn("Cherche sur internet AuraCode", "sk-test", "aura-1.1", "middle", ui);
    t.eq(step, 2, "deux appels AutoAI");
    t.eq(mock.calls.filter((c) => c.url.includes("lite.duckduckgo.com")).length, 1, "recherche web appelée");
    t.eq(ui.tools.length, 1);
    t.eq(ui.tools[0].name, "web_search");
    t.eq(ui.tools[0].ok, true);
    t.includes(ui.tools[0].out, "https://example.com/a");
    t.eq(ui.answers[0], "J'ai trouvé la page.");
  });

  test("agentTurn permet à Aura de faire git_push puis git_pull", async (t) => {
    try { fs.unlinkSync(path.join(HOME, "sessions.json")); } catch { /* neuf */ }
    const base = t.tmpDir("aigit");
    const remote = path.join(base, "remote.git");
    const work = path.join(base, "work");
    const other = path.join(base, "other");
    const genv = { ...process.env, GIT_TERMINAL_PROMPT: "0" };
    const git = (cwd, args) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: "pipe", env: genv });
    git(base, ["init", "--bare", remote]);
    fs.mkdirSync(work);
    git(work, ["init", "-b", "main"]);
    git(work, ["config", "user.email", "test@example.com"]);
    git(work, ["config", "user.name", "Test"]);
    git(work, ["config", "core.autocrlf", "false"]);
    fs.writeFileSync(path.join(work, "a.txt"), "un\n");
    git(work, ["add", "a.txt"]);
    git(work, ["commit", "-m", "premier"]);
    git(work, ["remote", "add", "origin", remote]);
    const prev = process.cwd();
    try {
      process.chdir(work);
      let step = 0;
      t.mockFetch((url, init) => {
        step++;
        if (step === 1) {
          return jsonResponse({
            choices: [{ message: { content: null, tool_calls: [{ type: "function", function: { name: "git_push", arguments: "{}" } }] } }],
          });
        }
        const contents = JSON.parse(init.body).messages.map((m) => m.content).join("\n");
        t.includes(contents, "Résultat de git_push :\ngit push OK vers origin/main");
        return jsonResponse({ choices: [{ message: { content: "Le code est envoyé sur GitHub." } }] });
      });
      const ui = makeUi({ confirm: true });
      await agentTurn("Push mon code sur GitHub", "sk-test", "aura-1.1", "middle", ui);
      t.eq(ui.answers[0], "Le code est envoyé sur GitHub.");
      t.eq(ui.tools[0].name, "git_push");
      t.eq(git(remote, ["rev-parse", "refs/heads/main"]).trim(), git(work, ["rev-parse", "HEAD"]).trim(), "commit envoyé par Aura");
      git(remote, ["symbolic-ref", "HEAD", "refs/heads/main"]);
      execFileSync("git", ["clone", remote, other], { encoding: "utf8", stdio: "pipe", env: genv });
      git(other, ["config", "user.email", "test@example.com"]);
      git(other, ["config", "user.name", "Test"]);
      git(other, ["config", "core.autocrlf", "false"]);
      fs.writeFileSync(path.join(other, "b.txt"), "deux\n");
      git(other, ["add", "b.txt"]);
      git(other, ["commit", "-m", "deux"]);
      git(other, ["push", "origin", "main"]);
      step = 0;
      t.mockFetch(() => {
        step++;
        if (step === 1) return jsonResponse({ choices: [{ message: { content: "<tool name=\"git_pull\">{}</tool>" } }] });
        return jsonResponse({ choices: [{ message: { content: "Le dépôt est à jour." } }] });
      });
      const ui2 = makeUi({ confirm: true });
      await agentTurn("Récupère les derniers commits", "sk-test", "aura-1.1", "middle", ui2);
      t.eq(ui2.tools[0].name, "git_pull");
      t.eq(fs.readFileSync(path.join(work, "b.txt"), "utf8").replace(/\r\n/g, "\n"), "deux\n", "fichier récupéré par Aura");
      t.eq(ui2.answers[0], "Le dépôt est à jour.");
    } finally { process.chdir(prev); }
  });
});

// =====================================================================
// 3. Mise à jour (checkUpdate / selfUpdate)
// =====================================================================
group("mise à jour (checkUpdate / selfUpdate)", () => {
  const releaseUrl = "https://api.github.com/Grungyyt/auracode/releases/latest";
  const rawUrl = rawBase + "/cli/package.json";

  test("checkUpdate préfère la release GitHub", async (t) => {
    const mock = t.mockFetch((url) => {
      if (url === releaseUrl) return jsonResponse({ tag_name: "v" + nextVersion });
      if (url.startsWith(rawUrl + "?t=")) return jsonResponse({ version: oldVersion });
      return undefined;
    });
    t.eq(await checkUpdate(), nextVersion);
    t.eq(mock.calls.length, 2, "les deux sources sont interrogées");
    const rel = mock.calls.find((c) => c.url === releaseUrl);
    t.eq(rel.headers["Cache-Control"], "no-cache");
    t.includes(rel.headers.Accept, "github");
    const raw = mock.calls.find((c) => c.url.startsWith(rawUrl + "?t="));
    t.match(raw.url, /\?t=\d+$/, "cache-buster sur raw");
    t.eq(raw.headers["Cache-Control"], "no-cache");
  });

  test("checkUpdate ne signale rien si à jour ou en avance", async (t) => {
    t.mockFetch((url) => {
      if (url === releaseUrl) return jsonResponse({ tag_name: "v" + pkg.version });
      if (url.startsWith(rawUrl)) return jsonResponse({ version: pkg.version });
      return undefined;
    });
    t.eq(await checkUpdate(), null);
  });

  test("checkUpdate ignore raw si la release est plus ancienne", async (t) => {
    t.mockFetch((url) => {
      if (url === releaseUrl) return jsonResponse({ tag_name: "v" + oldVersion });
      if (url.startsWith(rawUrl)) return jsonResponse({ version: nextVersion });
      return undefined;
    });
    t.eq(await checkUpdate(), null, "la release fait foi (pas de .exe pour raw)");
  });

  test("checkUpdate bascule sur raw si la release échoue", async (t) => {
    t.mockFetch((url) => {
      if (url === releaseUrl) return jsonResponse({ message: "API error" }, 500);
      if (url.startsWith(rawUrl)) return jsonResponse({ version: nextVersion });
      return undefined;
    });
    t.eq(await checkUpdate(), nextVersion);
  });

  test("checkUpdate retourne undefined si le réseau échoue", async (t) => {
    t.mockFetch(() => { throw new Error("hors ligne"); });
    t.eq(await checkUpdate(), undefined);
  });

  test("checkUpdate ignore les versions invalides", async (t) => {
    t.mockFetch((url) => {
      if (url === releaseUrl) return jsonResponse({ tag_name: "vpas-une-version" });
      if (url.startsWith(rawUrl)) return jsonResponse({ version: "" });
      return undefined;
    });
    t.eq(await checkUpdate(), undefined);
  });

  const securityUrl = rawBase + "/security.json";

  test("mise à jour de sécurité : security.json et plancher bloquent les anciennes versions", async (t) => {
    const policy = { minVersion: "27.2.1.0.4", message: "Faille critique corrigée." };
    const floor = "27.2.1.0.4";
    const reqOld = securityRequirement(policy, "27.2.0.0.4", floor);
    t.eq(reqOld.version, "27.2.1.0.4");
    t.eq(reqOld.message, "Faille critique corrigée.");
    t.eq(securityRequirement(policy, "27.2.1.0.4", floor), null, "même version : pas de blocage");
    t.eq(securityRequirement(policy, "27.3.0.0.1", floor), null, "version plus récente : pas de blocage");
    t.eq(securityRequirement({}, "0.0.0.1", ""), null, "politique sans version ignorée sans plancher");
    t.eq(securityRequirement({ minVersion: "valeur invalide" }, "0.0.0.1", ""), null, "politique invalide ignorée sans plancher");
    t.eq(securityRequirement({ minVersion: "27.2.1.0.4" }, "27.2.0.0.4", floor).message, "Mise à jour de sécurité obligatoire.");
    const floorReq = securityRequirement(null, "27.2.1.0.4");
    t.eq(floorReq.version, SECURITY_FLOOR, "plancher intégré : la version précédente est bloquée sans politique");
    t.eq(securityRequirement({ minVersion: "27.2.1.0.4" }, "27.2.1.0.4").version, SECURITY_FLOOR, "le plancher est plus fort qu'une politique plus basse");
    t.eq(securityRequirement(null, pkg.version), null, "la version publiée satisfait le plancher");
    t.ok(cmpVer(SECURITY_FLOOR, "27.2.1.0.4") > 0, "plancher renforcé après 27.2.1.0.4");
    const file = JSON.parse(fs.readFileSync(path.join(REPO, "security.json"), "utf8"));
    t.ok(cmpVer(pkg.version, String(file.minVersion || "")) >= 0, "version publiée >= version minimale de security.json");
    t.eq(String(file.minVersion || ""), SECURITY_FLOOR, "security.json et SECURITY_FLOOR alignés");
    t.ok(cmpVer(pkg.version, SECURITY_FLOOR) >= 0, "paquet >= plancher intégré");
    t.eq(securityRequirement(file, pkg.version), null, "cette version satisfait security.json");
    t.includes(securityBlockLines(reqOld).join("\n"), "27.2.1.0.4");
    t.includes(securityBlockLines(reqOld).join("\n"), "auracode update");
    t.includes(securityLockMessage(reqOld), "Faille critique corrigée");
    const cacheFile = path.join(HOME, "security-policy.json");
    try { fs.unlinkSync(cacheFile); } catch { /* ignore */ }
    t.mockFetch(() => jsonResponse({ message: "erreur" }, 500));
    t.eq((await checkSecurityUpdate("27.2.1.0.4")).version, SECURITY_FLOOR, "HTTP 500 : le plancher bloque l'ancienne version");
    t.eq(await checkSecurityUpdate(pkg.version), undefined, "HTTP 500 sans cache : version à jour, vérification impossible");
    t.mockFetch(() => { throw new Error("hors ligne"); });
    t.eq((await checkSecurityUpdate("27.2.1.0.4")).version, SECURITY_FLOOR, "hors ligne sans cache : le plancher bloque");
    t.eq(await checkSecurityUpdate(pkg.version), undefined, "hors ligne sans cache : version à jour non bloquée");
    t.mockFetch(() => textResponse("pas du json"));
    t.eq(await checkSecurityUpdate(pkg.version), undefined, "réponse invalide sans cache : vérification impossible");
    const highPolicy = { minVersion: "27.9.0.0.1", message: "Nouvelle faille." };
    const mock = t.mockFetch((url) => {
      if (url.startsWith(securityUrl + "?t=")) return jsonResponse(highPolicy);
      return undefined;
    });
    const blocked = await checkSecurityUpdate(pkg.version);
    t.eq(blocked.version, "27.9.0.0.1", "politique distante plus récente : version bloquée");
    t.eq(blocked.message, "Nouvelle faille.");
    t.ok(mock.calls[0].url.startsWith(securityUrl + "?t="), "cache-buster sur security.json");
    t.eq(mock.calls[0].headers["Cache-Control"], "no-cache");
    const cached = JSON.parse(fs.readFileSync(cacheFile, "utf8"));
    t.eq(cached.minVersion, "27.9.0.0.1", "dernière politique mise en cache");
    t.mockFetch(() => { throw new Error("hors ligne"); });
    const offline = await checkSecurityUpdate(pkg.version);
    t.eq(offline && offline.version, "27.9.0.0.1", "hors ligne : le cache bloque la version publiée");
    const offlineOldHigh = await checkSecurityUpdate("27.2.1.0.4");
    t.eq(offlineOldHigh && offlineOldHigh.version, "27.9.0.0.1", "hors ligne : cache plus récent prioritaire sur le plancher");
    t.eq(offlineOldHigh && offlineOldHigh.message, "Nouvelle faille.");
    t.mockFetch(() => jsonResponse({ message: "erreur" }, 500));
    t.eq((await checkSecurityUpdate(pkg.version)).version, "27.9.0.0.1", "HTTP 500 : le cache continue de bloquer");
    t.eq(securityRequirement(highPolicy, "27.9.0.0.1"), null, "version 27.9.0.0.1 autorisée");
    try { fs.unlinkSync(cacheFile); } catch { /* ignore */ }
  });

  test("Screen.lockForSecurity bloque Aura sauf /update et /exit", async (t) => {
    t.ok(securityCommandAllowed("/update"), "/update autorisé");
    t.ok(securityCommandAllowed(" /exit "), "/exit autorisé");
    t.ok(securityCommandAllowed("/quit"), "/quit autorisé");
    t.ok(!securityCommandAllowed("/help"), "/help bloqué");
    t.ok(!securityCommandAllowed("bonjour"), "message bloqué");
    t.includes(securityBlockedNotice({ version: "27.2.1.0.4" }), "AuraCode 27.2.1.0.4");
    const s = makeScreen(t, { cols: 100, rows: 24 });
    const lines = [];
    s.onLine = (line) => lines.push(line);
    s.queue = ["message en attente"];
    const ctrl = new AbortController();
    s.busy = true;
    s.cancelled = false;
    s.abort = ctrl;
    await t.captureStdout(() => {
      t.eq(s.lockForSecurity({ version: "27.2.1.0.4", message: "Faille critique corrigée." }), true);
    });
    t.eq(s.securityRequired.version, "27.2.1.0.4");
    t.eq(s.queue.length, 0, "file d'attente vidée");
    t.eq(ctrl.signal.aborted, true, "réponse en cours annulée");
    t.eq(s.cancelled, true);
    s.busy = false;
    await t.captureStdout(() => {
      t.eq(s.lockForSecurity({ version: "27.2.1.0.4" }), false, "même version : pas de doublon");
      s.input = "bonjour"; s.cursor = 7; s.submit();
      s.input = "/help"; s.cursor = 5; s.submit();
      s.input = "/bash echo oui"; s.cursor = 14; s.submit();
      s.input = "!"; s.cursor = 1; s.submit();
      s.handleKey("", { name: "f1" });
      s.handleKey("", { name: "f2" });
      s.handleKey("", { name: "f3" });
      s.handleKey("", { name: "p", ctrl: true });
    });
    t.eq(lines.length, 0, "chat et commandes bloqués");
    t.eq(s.modal, null, "aide et palette bloquées");
    t.eq(s.apiPanel, false, "panneau API bloqué");
    t.eq(s.account, false, "panneau compte bloqué");
    t.ok(s.messages.some((m) => m.role === "system" && m.text.includes("sécurité obligatoire")), "message de blocage affiché");
    const out = plain(await t.captureStdout(() => s.render()));
    t.includes(out, "MAJ sécurité 27.2.1.0.4");
    t.includes(out, "Tape /update");
    await t.captureStdout(() => {
      s.input = "/update"; s.cursor = 7; s.submit();
      s.input = "/exit"; s.cursor = 5; s.submit();
    });
    t.deepEq(lines, ["/update", "/exit"], "/update et /exit restent possibles");
    await t.captureStdout(() => {
      t.eq(s.lockForSecurity({ version: "27.2.2.0.4" }), true, "version plus récente : verrou renforcé");
    });
    t.eq(s.securityRequired.version, "27.2.2.0.4");
    t.eq(s.lockForSecurity({ version: "" }), false, "version vide ignorée");
  });

  const fakeInstall = (t) => {
    const dir = t.tmpDir("install");
    const root = path.join(dir, "cli");
    const binDir = path.join(root, "bin");
    fs.mkdirSync(binDir, { recursive: true });
    const bin = path.join(binDir, "auracode.js");
    const oldBundle = "// ancien AuraCode\n";
    fs.writeFileSync(bin, oldBundle);
    fs.writeFileSync(path.join(root, "package.json"), JSON.stringify({ name: "auracode", version: pkg.version }, null, 2));
    const inst = loadApp({ filename: bin });
    return { root, bin, oldBundle, inst };
  };

  test("selfUpdate (script) installe la nouvelle version", async (t) => {
    const f = fakeInstall(t);
    const mock = t.mockFetch((url) => {
      if (url.startsWith(rawUrl + "?t=")) return jsonResponse({ name: "auracode", version: nextVersion });
      if (url.startsWith(rawBase + "/cli/bin/auracode.js?t=")) return textResponse("// AuraCode " + nextVersion + "\n");
      return undefined;
    });
    const stages = [], results = [];
    const out = await f.inst.selfUpdate(true, { onStage: (s) => stages.push(s), onResult: (r) => results.push(r) });
    t.includes(out, "Mise à jour depuis GitHub...");
    t.includes(out, "Mis à jour vers " + nextVersion);
    t.includes(out, "Quitte (Ctrl+C) et relance auracode.");
    t.eq(mock.calls.length, 2);
    t.eq(JSON.parse(fs.readFileSync(path.join(f.root, "package.json"), "utf8")).version, nextVersion);
    t.eq(fs.readFileSync(f.bin, "utf8"), "// AuraCode " + nextVersion + "\n");
    t.includes(stages.join("|"), "Vérification de la version…");
    t.includes(stages.join("|"), "Téléchargement de la version " + nextVersion + "…");
    t.includes(stages.join("|"), "Installation des fichiers…");
    t.includes(stages.join("|"), "Mise à jour terminée");
    t.eq(results.length, 1, "un statut structuré est envoyé");
    t.eq(results[0].status, "updated");
    t.eq(results[0].version, nextVersion);
    t.eq(results[0].deferred, false);
    t.eq(results[0].text, out);
  });

  test("selfUpdate (script, deferRestart) annonce le redémarrage et renvoie updated", async (t) => {
    const f = fakeInstall(t);
    t.mockFetch((url) => {
      if (url.startsWith(rawUrl + "?t=")) return jsonResponse({ version: nextVersion });
      if (url.startsWith(rawBase + "/cli/bin/auracode.js?t=")) return textResponse("// AuraCode " + nextVersion + "\n");
      return undefined;
    });
    const results = [];
    const out = await f.inst.selfUpdate(true, { deferRestart: true, onResult: (r) => results.push(r) });
    t.includes(out, "Mis à jour vers " + nextVersion + ". Redémarrage...");
    t.ok(!out.includes("Quitte (Ctrl+C)"), "pas de consigne manuelle quand /update relance");
    t.eq(results[0].status, "updated");
    t.eq(results[0].deferred, true);
    t.eq(fs.readFileSync(f.bin, "utf8"), "// AuraCode " + nextVersion + "\n");
  });

  test("selfUpdate (script) refuse une version égale ou plus ancienne", async (t) => {
    const f = fakeInstall(t);
    const mock = t.mockFetch((url) => {
      if (url.startsWith(rawUrl + "?t=")) return jsonResponse({ version: pkg.version });
      return undefined;
    });
    const results = [];
    const out = await f.inst.selfUpdate(true, { onResult: (r) => results.push(r) });
    t.includes(out, "Déjà à jour (" + pkg.version + ")");
    t.eq(mock.calls.length, 1, "pas de téléchargement du bundle");
    t.eq(fs.readFileSync(f.bin, "utf8"), f.oldBundle, "binaire inchangé");
    t.eq(results[0].status, "uptodate");
    t.eq(results[0].version, pkg.version);
  });

  test("selfUpdate (script) refuse un bundle invalide", async (t) => {
    const f = fakeInstall(t);
    t.mockFetch((url) => {
      if (url.startsWith(rawUrl + "?t=")) return jsonResponse({ version: nextVersion });
      if (url.startsWith(rawBase + "/cli/bin/auracode.js?t=")) return textResponse("console.log('pas auracode');");
      return undefined;
    });
    const out = await f.inst.selfUpdate(true);
    t.includes(out, "Échec");
    t.includes(out, "Téléchargement invalide.");
    t.eq(fs.readFileSync(f.bin, "utf8"), f.oldBundle, "binaire inchangé");
    t.eq(JSON.parse(fs.readFileSync(path.join(f.root, "package.json"), "utf8")).version, pkg.version, "package.json inchangé");
  });

  test("selfUpdate (script) gère une erreur HTTP", async (t) => {
    const f = fakeInstall(t);
    t.mockFetch((url) => {
      if (url.startsWith(rawUrl + "?t=")) return jsonResponse({ error: "nope" }, 404);
      return undefined;
    });
    const results = [];
    const out = await f.inst.selfUpdate(true, { onResult: (r) => results.push(r) });
    t.includes(out, "Échec : HTTP 404");
    t.eq(fs.readFileSync(f.bin, "utf8"), f.oldBundle);
    t.eq(results[0].status, "error");
    t.includes(results[0].error, "HTTP 404");
  });

  test("updateRelaunchPlan prépare la relance (.exe Windows ou script Node)", (t) => {
    const exe = updateRelaunchPlan({ platform: "win32", execPath: "C:\\AuraCode\\auracode.exe", argv: ["C:\\AuraCode\\auracode.exe", "--effort", "high"] });
    t.eq(exe.kind, "exe");
    t.eq(exe.execPath, "C:\\AuraCode\\auracode.exe");
    t.deepEq(exe.args, ["--effort", "high"], "mêmes arguments pour l'exe");
    const node = updateRelaunchPlan({ platform: "linux", execPath: "/usr/bin/node", argv: ["/usr/bin/node", "/opt/auracode/cli/bin/auracode.js", "--x"] });
    t.eq(node.kind, "node");
    t.eq(node.script, "/opt/auracode/cli/bin/auracode.js");
    t.deepEq(node.args, ["/opt/auracode/cli/bin/auracode.js", "--x"], "script Node + arguments");
    const winNode = updateRelaunchPlan({ platform: "win32", execPath: "C:\\Program Files\\nodejs\\node.exe", argv: ["node.exe", "C:\\npm\\auracode.js", "arg"] });
    t.eq(winNode.kind, "node");
    t.deepEq(winNode.args, ["C:\\npm\\auracode.js", "arg"], "mode npm Windows relancé par Node");
  });

  test("buildExeRelaunchPs : script PowerShell caché, échange .new et relance", (t) => {
    const ps = buildExeRelaunchPs({ exePath: "C:\\Aura Code\\auracode.exe", tmp: "C:\\Aura Code\\auracode.exe.new", pid: 4321 });
    t.includes(ps, "Wait-Process -Id 4321");
    t.includes(ps, "Move-Item -Force $n $p");
    t.includes(ps, "$n='C:\\Aura Code\\auracode.exe.new'");
    t.includes(ps, "Start-Process $p");
    const direct = buildExeRelaunchPs({ exePath: "C:\\Aura\\auracode.exe", pid: 7 });
    t.includes(direct, "Wait-Process -Id 7");
    t.ok(!/Move-Item/.test(direct), "pas d'échange sans fichier .new");
    t.includes(direct, "Start-Process 'C:\\Aura\\auracode.exe'");
    const quoted = buildExeRelaunchPs({ exePath: "C:\\O'Brien\\auracode.exe", tmp: "", pid: 0 });
    t.includes(quoted, "'C:\\O''Brien\\auracode.exe'", "apostrophe PowerShell doublée");
    t.ok(!/Wait-Process/.test(quoted), "pas d'attente sans PID");
  });

  test("updateProgressPct : 0→95 % sur la durée minimale puis 95→100 %", (t) => {
    t.eq(updateProgressPct(0, 3000, null), 0);
    const mid = updateProgressPct(1500, 3000, null);
    t.ok(mid > 0 && mid < 95, "progression intermédiaire");
    t.eq(updateProgressPct(3000, 3000, null), 95, "95 % à la fin de la durée minimale");
    t.eq(updateProgressPct(5000, 3000, null), 95, "plafonne à 95 % si le travail continue");
    t.eq(updateProgressPct(3000, 3000, 3000, 320), 95);
    const fin = updateProgressPct(3160, 3000, 3000, 320);
    t.ok(fin > 95 && fin < 100, "finition progressive");
    t.eq(updateProgressPct(3320, 3000, 3000, 320), 100, "100 % après la finition");
    const slowFin = updateProgressPct(5160, 3000, 5000, 320);
    t.ok(slowFin > 95 && slowFin < 100, "travail long : finition après 95 %");
    t.eq(updateProgressPct(5320, 3000, 5000, 320), 100);
  });

  test("runUpdateAnimation : plusieurs trames, durée minimale, travail long et erreur", async (t) => {
    const screen = { render() { frames.push({ ...(this.updatePanel || {}) }); } };
    const frames = [];
    const res = await runUpdateAnimation(screen, Promise.resolve("ok"), { minMs: 90, finishMs: 20, frameMs: 10, getStage: () => "Test en cours…" });
    t.eq(res.result, "ok");
    t.eq(res.cancelled, false);
    t.ok(res.elapsedMs >= 105, "durée minimale + finition respectées (" + res.elapsedMs + " ms)");
    t.ok(frames.length >= 3, "plusieurs trames d'animation (" + frames.length + ")");
    t.ok(frames.every((f, i) => i === 0 || f.pct >= frames[i - 1].pct), "progression croissante");
    t.ok(frames.some((f) => f.stage === "Test en cours…"), "étape du travail affichée");
    t.ok(frames.some((f) => /Redémarrage/.test(f.stage)), "étape redémarrage affichée");
    t.eq(frames[frames.length - 1].pct, 100, "dernière trame à 100 %");
    const slowFrames = [];
    const screen2 = { render() { slowFrames.push({ ...(this.updatePanel || {}) }); } };
    const slow = new Promise((r) => setTimeout(() => r("lent"), 120));
    const res2 = await runUpdateAnimation(screen2, slow, { minMs: 40, finishMs: 15, frameMs: 10 });
    t.eq(res2.result, "lent");
    t.ok(res2.elapsedMs >= 125, "attend la fin du travail (" + res2.elapsedMs + " ms)");
    t.ok(slowFrames.some((f) => f.pct === 95), "barre plafonnée à 95 % en attendant");
    t.eq(slowFrames[slowFrames.length - 1].pct, 100);
    const errFrames = [];
    const screen3 = { render() { errFrames.push({ ...(this.updatePanel || {}) }); } };
    const res3 = await runUpdateAnimation(screen3, Promise.reject(new Error("boum")), { minMs: 20, finishMs: 10, frameMs: 5 });
    t.ok(res3.error && /boum/.test(res3.error.message), "erreur remontée");
    t.eq(res3.failed, true, "échec signalé");
    t.eq(errFrames[errFrames.length - 1].pct, 95, "pas de 100 % en cas d'échec");
    t.ok(/Échec de la mise à jour/.test(errFrames[errFrames.length - 1].stage), "étape échec affichée");
    t.ok(!errFrames.some((f) => /Redémarrage/.test(f.stage)), "pas d'étape redémarrage sur échec");
    const failFrames = [];
    const screen4 = { render() { failFrames.push({ ...(this.updatePanel || {}) }); } };
    const res4 = await runUpdateAnimation(screen4, Promise.resolve("Échec : HTTP 500"), { minMs: 25, finishMs: 10, frameMs: 5, isFailure: (r) => /^Échec/.test(String(r)) });
    t.eq(res4.failed, true, "échec détecté sur le résultat texte");
    t.ok(res4.elapsedMs >= 25, "durée minimale respectée avant l'échec (" + res4.elapsedMs + " ms)");
    t.ok(failFrames.every((f) => f.pct <= 95), "jamais 100 % sur échec");
    t.ok(!failFrames.some((f) => /Redémarrage/.test(f.stage)), "pas de redémarrage sur échec");
    t.ok(/Échec de la mise à jour/.test(failFrames[failFrames.length - 1].stage));
    const src = readSrc("main.js");
    t.includes(src, "runUpdateAnimation(screen, work, {", "le /update utilise l'animation");
    t.includes(src, "minMs: 3000", "le /update de l'interface impose 3000 ms minimum");
    t.includes(src, "finishMs: 320", "finition de la barre");
    t.includes(src, "isFailure: () => Boolean(resultInfo && resultInfo.status === \"error\")", "statut structuré pour l'échec");
    t.includes(src, "relaunchAuraCode(screen, { exeSwap })", "relance après mise à jour");
  });

  test("renderUpdatePanel tient dans un terminal étroit et bas", (t) => {
    const s = Object.create(Screen.prototype);
    const oldCols = process.stdout.columns, oldRows = process.stdout.rows, oldWrite = process.stdout.write;
    const draw = (w, h, panel) => {
      let out = "";
      try {
        process.stdout.columns = w; process.stdout.rows = h;
        process.stdout.write = (chunk) => { out += String(chunk); return true; };
        s.updatePanel = panel;
        s.renderUpdatePanel();
      } finally {
        process.stdout.columns = oldCols; process.stdout.rows = oldRows; process.stdout.write = oldWrite;
      }
      return out.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "").replace(/\r/g, "");
    };
    const panel = { title: "Mise à jour d'AuraCode", stage: "Téléchargement de la version 27.1.0.0.33…", pct: 42, elapsed: 1200, frame: 3 };
    const plain = draw(24, 10, panel);
    const rows = plain.split("\n");
    for (const line of rows) t.ok(line.length <= 24, "ligne <= 24 colonnes (" + line.length + ") : " + JSON.stringify(line));
    t.ok(rows.length <= 10, "pas plus de 10 lignes (" + rows.length + ") : pas de défilement");
    t.includes(plain, "Mise à jour d'AuraCode");
    t.includes(plain, "42 %");
    t.includes(plain, "…", "étape tronquée avec ellipsis");
    t.includes(plain, "█");
    t.includes(plain, "░");
    const tiny = draw(10, 6, panel);
    const tinyRows = tiny.split("\n");
    for (const line of tinyRows) t.ok(line.length <= 10, "ligne <= 10 colonnes (" + line.length + ") : " + JSON.stringify(line));
    t.ok(tinyRows.length <= 6, "pas plus de 6 lignes (" + tinyRows.length + ")");
    t.includes(tiny, "█");
    t.includes(tiny, "░");
  });
});

group("cowork (chat partagé /cowork)", () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  const makeBroker = () => {
    const subs = new Set();
    const posts = [];
    const enc = new TextEncoder();
    const fetchImpl = async (url, init = {}) => {
      const u = String(url);
      if (u.endsWith("/sse")) {
        const queue = [];
        let waiter = null, closed = false;
        const deliver = (item) => { if (waiter) { const w = waiter; waiter = null; w(item); } else queue.push(item); };
        const sub = {
          push(chunk) { if (!closed) deliver({ value: enc.encode(chunk), done: false }); },
          close() { if (closed) return; closed = true; deliver({ value: undefined, done: true }); },
        };
        const onAbort = () => sub.close();
        if (init.signal) {
          if (init.signal.aborted) sub.close();
          else init.signal.addEventListener("abort", onAbort, { once: true });
        }
        subs.add(sub);
        return {
          ok: true, status: 200,
          body: {
            getReader() {
              return {
                read() {
                  return new Promise((resolve) => {
                    if (queue.length) resolve(queue.shift());
                    else if (closed) resolve({ value: undefined, done: true });
                    else waiter = resolve;
                  });
                },
              };
            },
          },
        };
      }
      if (init.method === "POST") {
        const raw = String(init.body || "");
        posts.push(raw);
        const chunk = "data: " + JSON.stringify({ event: "message", message: raw }) + "\n\n";
        for (const s of [...subs]) s.push(chunk);
        return { ok: true, status: 200 };
      }
      return { ok: false, status: 404 };
    };
    return { fetchImpl, subs, posts };
  };

  test("identifiant Cowork : 15 minutes maximum, lien et expiration", (t) => {
    const now = 1800000000000;
    const id = coworkMakeId(now, COWORK_TTL_MS, Buffer.alloc(16, 5));
    t.eq(id.length, 25);
    t.match(id, /^[0-9a-z]{25}$/, "identifiant URL-safe");
    const parsed = coworkParseId(id, now);
    t.eq(parsed.valid, true);
    t.eq(parsed.expired, false);
    t.eq(parsed.expiresAt, now + 900000, "expire dans 15 minutes");
    t.eq(parsed.remainingMs, 900000);
    t.eq(coworkLink(id), "https://ai.vth-mc.fr/auracode/link?id=" + id);
    t.eq(coworkTopic(id), "auracode-cowork-" + id);
    t.match(coworkHostId(id), /^h[0-9a-z]+$/, "identifiant public de l'hôte");
    t.eq(coworkHostId(id), coworkHostId(id.toUpperCase()), "même hôte quelle que soit la casse");
    t.ok(coworkHostId(id) !== coworkHostId(coworkMakeId(now, COWORK_TTL_MS, Buffer.alloc(16, 6))), "hôte différent par salon");
    const capped = coworkMakeId(now, 3600000, Buffer.alloc(16, 1));
    t.eq(coworkParseId(capped, now).expiresAt, now + COWORK_TTL_MS, "jamais plus de 15 minutes");
    t.eq(coworkParseId(id, now + 900000).expired, true, "expiré à l'échéance");
    t.eq(coworkParseId(id, now + 900001).expired, true);
    t.eq(coworkParseId("abc", now).valid, false);
    t.eq(coworkParseId("000000000" + "a".repeat(16), now).valid, false, "préfixe d'expiration invalide");
    t.eq(coworkFormatLeft(now + 900000, now), "15:00");
    t.eq(coworkFormatLeft(now + 61000, now), "01:01");
    t.eq(coworkFormatLeft(now - 1000, now), "00:00");
    t.eq(coworkRelayBase("https://exemple.test///"), "https://exemple.test");
    t.eq(coworkCleanName("  PC\n 2  "), "PC 2");
    t.eq(coworkCleanText("  salut\u0000  "), "salut");
  });

  test("coworkParseMessage valide, nettoie et rejette les messages", (t) => {
    const now = 1800000000000;
    const exp = now + 60000;
    const chat = coworkParseMessage({ v: 1, kind: "chat", role: "user", from: "p1", name: " PC 2 ", text: " bonjour\u0000 ", ts: 42, exp }, now);
    t.ok(chat, "message chat valide");
    t.eq(chat.kind, "chat");
    t.eq(chat.text, "bonjour");
    t.eq(chat.name, "PC 2");
    t.eq(chat.ts, 42);
    const aura = coworkParseMessage({ v: 1, kind: "chat", role: "assistant", from: "h1", name: "Autre", text: "Réponse", exp }, now);
    t.eq(aura.name, "Aura", "le nom de l'assistant est fixé à Aura");
    t.eq(coworkParseMessage({ v: 1, kind: "chat", role: "user", from: "p1", text: "x", exp: now - 1 }, now), null, "message expiré rejeté");
    t.eq(coworkParseMessage({ v: 2, kind: "chat", role: "user", from: "p1", text: "x", exp }, now), null, "version inconnue");
    t.eq(coworkParseMessage({ v: 1, kind: "chat", role: "bot", from: "p1", text: "x", exp }, now), null, "rôle inconnu");
    t.eq(coworkParseMessage({ v: 1, kind: "chat", role: "user", from: "p1", text: "   ", exp }, now), null, "texte vide");
    t.eq(coworkParseMessage("pas du json", now), null);
    const history = coworkParseMessage({ v: 1, kind: "history", from: "h1", to: "p2", exp, items: [{ role: "assistant", text: "Salut" }, { role: "user", name: "PC 2", text: "Coucou", ts: 3 }] }, now);
    t.eq(history.items.length, 2);
    t.eq(history.items[0].name, "Aura");
    t.eq(history.to, "p2");
    const bye = coworkParseMessage({ v: 1, kind: "bye", from: "h1", name: "Hôte", exp, final: true }, now);
    t.eq(bye.final, true);
    const chunks = coworkHistoryChunks(Array.from({ length: 8 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", name: "PC 2", text: "Message " + i + " " + "x".repeat(120), ts: i + 1 })), 500);
    t.ok(chunks.length > 1, "historique découpé en plusieurs morceaux");
    t.eq(chunks.reduce((n, c) => n + c.length, 0), 8, "tous les messages conservés");
    t.ok(chunks.every((c) => JSON.stringify(c).length <= 500), "chaque morceau reste sous la limite");
    const emojiChunks = coworkHistoryChunks(Array.from({ length: 4 }, (_, i) => ({ role: "user", name: "PC 2", text: "😀".repeat(500) + i, ts: i + 1 })), 1200);
    t.ok(emojiChunks.every((c) => Buffer.byteLength(JSON.stringify(c), "utf8") <= 1200), "découpage en octets UTF-8 pour les emojis");
    t.ok(emojiChunks.length >= 2, "plusieurs morceaux pour de longs messages emoji");
    const bigPayload = { v: 1, kind: "chat", role: "user", from: "p1", name: "PC 2", ts: 1, exp, text: "a\n".repeat(1998) + "a" };
    const fitted = coworkFitChatPayload(bigPayload, 3800);
    t.ok(fitted, "message long ajusté");
    t.ok(Buffer.byteLength(JSON.stringify(fitted), "utf8") <= 3800, "JSON sérialisé sous la limite du relais");
    t.ok(fitted.text.length > 500 && fitted.text.startsWith("a") && fitted.text.endsWith("a"), "texte tronqué proprement");
    t.eq(coworkFitChatPayload({ ...bigPayload, text: "" }, 3800), null, "texte vide refusé");
  });

  test("startCoworkRelay relie deux participants et bloque après expiration", async (t) => {
    const now = Date.now();
    const id = coworkMakeId(now, 900000, Buffer.alloc(16, 7));
    const broker = makeBroker();
    const gotHost = [], gotGuest = [];
    const host = startCoworkRelay({ id, name: "Hôte", selfId: "host1", fetchImpl: broker.fetchImpl, retryMs: 100, onMessage: (m) => gotHost.push(m) });
    const guest = startCoworkRelay({ id, name: "Invité", selfId: "guest1", fetchImpl: broker.fetchImpl, retryMs: 100, onMessage: (m) => gotGuest.push(m) });
    t.ok(!host.error && !guest.error, "connexion au relais");
    await wait(20);
    t.eq(host.status(), "connected");
    t.eq(guest.status(), "connected");
    await guest.send({ kind: "join", name: "Invité" });
    await wait(15);
    t.ok(gotHost.some((m) => m.kind === "join" && m.from === "guest1"), "l'hôte reçoit l'arrivée de l'invité");
    t.ok(!gotGuest.some((m) => m.kind === "join"), "pas d'écho de ses propres messages");
    await host.send({ kind: "chat", role: "assistant", text: "Bonjour depuis Aura", name: "Aura", ts: 123 });
    await wait(15);
    const recv = gotGuest.find((m) => m.kind === "chat" && m.role === "assistant");
    t.ok(recv, "l'invité reçoit la réponse d'Aura");
    t.eq(recv.text, "Bonjour depuis Aura");
    t.eq(recv.name, "Aura");
    t.ok(!gotHost.some((m) => m.kind === "chat"), "l'hôte n'affiche pas son propre message en double");
    await host.send({ kind: "history", to: "guest1", items: [{ role: "user", name: "Hôte", text: "Salut", ts: 1 }] });
    await wait(15);
    t.ok(gotGuest.some((m) => m.kind === "history" && m.to === "guest1" && m.items.length === 1), "historique transmis au nouvel arrivant");
    await guest.send({ kind: "chat", role: "user", text: "a\n".repeat(1998) + "a" });
    await wait(15);
    const lastPost = broker.posts[broker.posts.length - 1] || "";
    t.ok(Buffer.byteLength(lastPost, "utf8") <= 4000, "corps JSON sous la limite ntfy de 4 Ko (" + Buffer.byteLength(lastPost, "utf8") + " octets)");
    const bigRecv = gotHost.filter((m) => m.kind === "chat" && m.role === "user").pop();
    t.ok(bigRecv && bigRecv.text.length > 500, "message long reçu tronqué mais présent");
    host.stop();
    guest.stop();
    await wait(10);
    t.eq(await host.send({ kind: "chat", role: "user", text: "après stop" }), false, "plus d'envoi après arrêt");
    const expiredId = coworkMakeId(now - COWORK_TTL_MS - 1000, COWORK_TTL_MS, Buffer.alloc(16, 2));
    const bad = startCoworkRelay({ id: expiredId, fetchImpl: async () => { throw new Error("ne doit pas être appelé"); } });
    t.includes(bad.error, "expiré");
    t.eq(await bad.send({ kind: "chat", role: "user", text: "x" }), false);
    const shortId = coworkMakeId(Date.now(), 70, Buffer.alloc(16, 3));
    let expired = false;
    const shortBroker = makeBroker();
    const shortRelay = startCoworkRelay({ id: shortId, name: "Test", selfId: "p1", fetchImpl: shortBroker.fetchImpl, retryMs: 40, onExpire: () => { expired = true; } });
    t.ok(!shortRelay.error);
    await wait(130);
    t.ok(expired, "onExpire appelé à l'échéance");
    t.eq(shortRelay.status(), "expired");
    t.eq(await shortRelay.send({ kind: "chat", role: "user", text: "trop tard" }), false, "expiration automatique bloque l'envoi");
  });

  test("buildCoworkTabSpec ouvre un onglet PowerShell avec AuraCode Cowork", (t) => {
    const id = coworkMakeId(Date.now(), 900000, Buffer.alloc(16, 9));
    const exe = buildCoworkTabSpec({ platform: "win32", execPath: "C:\\Program Files\\AuraCode\\auracode.exe", argv: ["C:\\Program Files\\AuraCode\\auracode.exe"], id });
    t.eq(exe.launch.target, "C:\\Program Files\\AuraCode\\auracode.exe");
    t.deepEq(exe.launch.args, ["--cowork", id]);
    t.eq(exe.psCommand, "& 'C:\\Program Files\\AuraCode\\auracode.exe' '--cowork' '" + id + "'");
    t.deepEq(exe.powershellArgs, ["-NoProfile", "-NoExit", "-Command", exe.psCommand]);
    t.eq(exe.wtArgs[0], "-w", "Windows Terminal : nouvel onglet");
    t.ok(exe.wtArgs.includes("new-tab"));
    t.ok(exe.wtArgs.includes("AuraCode Cowork"));
    t.ok(exe.wtArgs.includes("powershell.exe"));
    const node = buildCoworkTabSpec({ platform: "win32", execPath: "C:\\Program Files\\nodejs\\node.exe", argv: ["node.exe", "C:\\Aura Code\\auracode.js"], id });
    t.eq(node.psCommand, "& 'C:\\Program Files\\nodejs\\node.exe' 'C:\\Aura Code\\auracode.js' '--cowork' '" + id + "'");
    const quoted = buildCoworkTabSpec({ platform: "win32", execPath: "C:\\O'Brien\\auracode.exe", argv: ["x"], id });
    t.includes(quoted.psCommand, "C:\\O''Brien\\auracode.exe", "apostrophe PowerShell doublée");
    const linux = buildCoworkTabSpec({ platform: "linux", execPath: "/usr/bin/node", argv: ["/usr/bin/node", "/opt/aura.js"], id });
    t.eq(linux.powershellArgs.length, 0, "pas de commande PowerShell hors Windows");
    const src = readSrc("main.js");
    t.includes(src, "coworkStartHost");
    t.includes(src, "openCoworkTab({ id, cwd: process.cwd() })");
    t.includes(src, "coworkJoin(coworkJoinId");
    t.includes(src, "coworkMakeId(Date.now(), COWORK_TTL_MS)");
    t.includes(src, "--cowork");
    t.includes(src, "msg.from !== hostId", "les clients refusent les faux messages d'Aura");
    t.includes(src, "m.coworkId === c.id", "l'historique partagé exclut la conversation privée antérieure");
    t.includes(readSrc("ui.js"), "\"/cowork\"");
    const page = fs.readFileSync(path.join(REPO, "site/ia-vthgroup/auracode/link/page.tsx"), "utf8");
    t.includes(page, "auracode-cowork-");
    t.includes(page, "EventSource");
    t.includes(page, "Cache\": \"no\"");
    t.includes(page, "15 minutes");
    t.includes(page, "auracode-cowork-host:", "la page vérifie l'identité de l'hôte");
    t.includes(page, "from === hostIdRef.current", "la page refuse les faux messages d'Aura");
    t.includes(page, "const mine = !!m.self", "la page distingue ses messages de ceux de l'hôte");
    t.includes(page, "self: true");
  });
});

// =====================================================================
// 4. Outils locaux et confirmations
// =====================================================================
group("outils locaux et confirmations", () => {
  test("les outils déclarés couvrent les capacités annoncées", (t) => {
    for (const name of ["read_file", "list_dir", "write_file", "exec", "git_pull", "git_push", "search", "open_file", "sysinfo", "web_search", "fetch_url"]) {
      t.ok(TOOLS[name] && typeof TOOLS[name].run === "function" && typeof TOOLS[name].desc === "string", "outil " + name);
    }
    t.includes(SYSTEM, "write_file");
    t.includes(SYSTEM, "sysinfo");
    t.includes(SYSTEM, "open_file");
    t.includes(SYSTEM, "web_search");
    t.includes(SYSTEM, "fetch_url");
    t.includes(SYSTEM, "git_pull");
    t.includes(SYSTEM, "git_push");
    t.includes(SYSTEM, "Accès internet");
    t.includes(AURACODE_ABOUT, "git pull");
    const srcMain = readSrc("main.js");
    t.includes(srcMain, "git_push", "/auto et /permissions connaissent git_push");
    t.includes(srcMain, "git_pull", "/auto et /permissions connaissent git_pull");
  });

  test("write_file demande confirmation et n'écrit rien si refusé", async (t) => {
    const file = path.join(t.tmpDir("wf"), "hello.txt");
    const ui = makeUi({ confirm: false });
    const res = await TOOLS.write_file.run({ path: file, content: "bonjour" }, ui);
    t.eq(res, "Annulé par l'utilisateur.");
    t.eq(fs.existsSync(file), false);
    t.eq(ui.confirms.length, 1);
    t.eq(ui.confirms[0].q, "Écrire ce fichier ?");
  });

  test("write_file écrit après confirmation", async (t) => {
    const file = path.join(t.tmpDir("wf2"), "sous", "hello.txt");
    const ui = makeUi({ confirm: true });
    const res = await TOOLS.write_file.run({ path: file, content: "bonjour" }, ui);
    t.includes(res, "Fichier écrit");
    t.eq(fs.readFileSync(file, "utf8"), "bonjour");
    t.ok(ui.logs.some((l) => l.includes("Nouveau fichier")), "aperçu affiché");
  });

  test("exec demande confirmation et respecte les règles de refus", async (t) => {
    const ui = makeUi({ confirm: false });
    const res = await TOOLS.exec.run({ cmd: "echo bonjour" }, ui);
    t.eq(res, "Annulé par l'utilisateur.");
    t.includes(ui.logs, "$ echo bonjour");
    t.eq(ui.confirms.length, 1);
    const denied = makeUi({ denied: { exec: true } });
    const res2 = await TOOLS.exec.run({ cmd: "echo bonjour" }, denied);
    t.includes(res2, "Refusé par règle auto (exec)");
    t.eq(denied.confirms.length, 0, "pas de confirmation si refus auto");
    const missing = await TOOLS.exec.run({}, makeUi());
    t.includes(missing, "Argument manquant");
  });

  test("git_pull et git_push envoient et récupèrent les commits", async (t) => {
    const base = t.tmpDir("gitops");
    const remote = path.join(base, "remote.git");
    const work = path.join(base, "work");
    const other = path.join(base, "other");
    const genv = { ...process.env, GIT_TERMINAL_PROMPT: "0" };
    const git = (cwd, args) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: "pipe", env: genv });
    git(base, ["init", "--bare", remote]);
    fs.mkdirSync(work);
    git(work, ["init", "-b", "main"]);
    git(work, ["config", "user.email", "test@example.com"]);
    git(work, ["config", "user.name", "Test"]);
    git(work, ["config", "core.autocrlf", "false"]);
    fs.writeFileSync(path.join(work, "a.txt"), "un\n");
    git(work, ["add", "a.txt"]);
    git(work, ["commit", "-m", "premier"]);
    git(work, ["remote", "add", "origin", remote]);
    const prev = process.cwd();
    try {
      process.chdir(work);
      const refused = makeUi({ confirm: false });
      t.eq(await TOOLS.git_push.run({}, refused), "Annulé par l'utilisateur.");
      t.eq(refused.confirms.length, 1, "push demande confirmation");
      t.includes(refused.confirms[0].q, "origin/main");
      const denied = makeUi({ denied: { git_push: true } });
      t.includes(await TOOLS.git_push.run({}, denied), "Refusé par règle auto (git_push)");
      t.eq(denied.confirms.length, 0, "pas de confirmation si refus auto");
      const ui = makeUi({ confirm: true });
      const pushed = await TOOLS.git_push.run({}, ui);
      t.includes(pushed, "git push OK vers origin/main");
      t.eq(ui.confirms.length, 1);
      const head = git(work, ["rev-parse", "HEAD"]).trim();
      t.eq(git(remote, ["rev-parse", "refs/heads/main"]).trim(), head, "le commit est arrivé sur le dépôt distant");
      git(remote, ["symbolic-ref", "HEAD", "refs/heads/main"]);
      execFileSync("git", ["clone", remote, other], { encoding: "utf8", stdio: "pipe", env: genv });
      git(other, ["config", "user.email", "test@example.com"]);
      git(other, ["config", "user.name", "Test"]);
      git(other, ["config", "core.autocrlf", "false"]);
      fs.writeFileSync(path.join(other, "b.txt"), "deux\n");
      git(other, ["add", "b.txt"]);
      git(other, ["commit", "-m", "deux"]);
      git(other, ["push", "origin", "main"]);
      const pullUi = makeUi({ confirm: true });
      const pulled = await TOOLS.git_pull.run({}, pullUi);
      t.includes(pulled, "git pull OK");
      t.eq(pullUi.confirms[0].q, "Récupérer et intégrer les commits distants (git pull) ?");
      t.eq(fs.readFileSync(path.join(work, "b.txt"), "utf8").replace(/\r\n/g, "\n"), "deux\n", "le fichier du dépôt distant est récupéré");
      fs.writeFileSync(path.join(work, "a.txt"), "modifié\n");
      const again = await TOOLS.git_push.run({}, makeUi({ confirm: true }));
      t.includes(again, "git push OK vers origin/main");
      t.includes(again, "Modifications non commitées non envoyées");
      // Deux dépôts distants : la confirmation doit annoncer le vrai suivi (upstream), pas origin.
      const upstream = path.join(base, "upstream.git");
      git(base, ["init", "--bare", upstream]);
      git(work, ["remote", "add", "upstream", upstream]);
      git(work, ["push", "-u", "upstream", "main"]);
      const originBefore = git(remote, ["rev-parse", "refs/heads/main"]).trim();
      fs.writeFileSync(path.join(work, "c.txt"), "trois\n");
      git(work, ["add", "c.txt"]);
      git(work, ["commit", "-m", "trois"]);
      const upUi = makeUi({ confirm: true });
      const upRes = await TOOLS.git_push.run({}, upUi);
      t.includes(upUi.confirms[0].q, "upstream/main", "la confirmation annonce la branche de suivi");
      t.includes(upRes, "git push OK vers upstream/main");
      t.eq(git(upstream, ["rev-parse", "refs/heads/main"]).trim(), git(work, ["rev-parse", "HEAD"]).trim(), "le commit part vers upstream");
      t.eq(git(remote, ["rev-parse", "refs/heads/main"]).trim(), originBefore, "origin ne reçoit pas ce commit");
      // git_pull avec seulement remote : récupère la branche courante même sans suivi.
      git(other, ["checkout", "-b", "solo", "origin/main"]);
      fs.writeFileSync(path.join(other, "e.txt"), "cinq\n");
      git(other, ["add", "e.txt"]);
      git(other, ["commit", "-m", "solo"]);
      git(other, ["push", "origin", "solo"]);
      git(work, ["checkout", "-b", "solo", "origin/main"]);
      const remoteOnly = await TOOLS.git_pull.run({ remote: "origin" }, makeUi({ confirm: true }));
      t.includes(remoteOnly, "git pull OK");
      t.eq(fs.readFileSync(path.join(work, "e.txt"), "utf8").replace(/\r\n/g, "\n"), "cinq\n", "pull avec seulement remote récupère la branche courante");
    } finally { process.chdir(prev); }
  });

  test("git_pull et git_push valident dépôt, arguments et absence de distant", async (t) => {
    const prev = process.cwd();
    const dir = t.tmpDir("gitnone");
    try {
      process.chdir(dir);
      t.includes(await TOOLS.git_pull.run({}, makeUi({ confirm: true })), "Pas un dépôt Git");
      t.includes(await TOOLS.git_push.run({}, makeUi({ confirm: true })), "Pas un dépôt Git");
      const repo = t.tmpDir("gitbad");
      execFileSync("git", ["init", "-b", "main"], { cwd: repo, encoding: "utf8", stdio: "pipe" });
      process.chdir(repo);
      t.includes(await TOOLS.git_push.run({ branch: "--force" }, makeUi({ confirm: true })), "invalide", "option injectée refusée");
      t.includes(await TOOLS.git_push.run({ remote: "origin;rm -rf /" }, makeUi({ confirm: true })), "invalide", "nom de distant invalide");
      t.includes(await TOOLS.git_pull.run({ branch: "../x" }, makeUi({ confirm: true })), "invalide", "branche invalide");
      t.includes(await TOOLS.git_push.run({}, makeUi({ confirm: true })), "Aucun dépôt distant configuré");
      t.includes(await TOOLS.git_pull.run({}, makeUi({ confirm: true })), "Aucun dépôt distant configuré");
      const src = fs.readFileSync(path.join(ROOT, "src", "backend.js"), "utf8");
      t.ok(!/"--force"/.test(src.slice(src.indexOf("git_push:"), src.indexOf("search: {\n    desc"))), "git_push n'utilise jamais --force");
      t.includes(src, "GCM_INTERACTIVE", "pas d'invite bloquante de Git Credential Manager");
      t.includes(src, "BatchMode=yes", "pas d'invite SSH bloquante");
    } finally { process.chdir(prev); }
  });

  test("open_file demande confirmation avant d'ouvrir", async (t) => {
    const file = path.join(t.tmpDir("of"), "doc.txt");
    fs.writeFileSync(file, "x");
    const ui = makeUi({ confirm: false });
    const res = await TOOLS.open_file.run({ path: file }, ui);
    t.eq(res, "Annulé par l'utilisateur.");
    t.eq(ui.confirms.length, 1);
    t.includes(ui.confirms[0].q, "Ouvrir ");
  });

  test("read_file, list_dir, search et sysinfo fonctionnent", async (t) => {
    const dir = t.tmpDir("read");
    const file = path.join(dir, "doc.txt");
    fs.writeFileSync(file, "ligne un\naiguille ici\n");
    t.eq(await TOOLS.read_file.run({ path: file }), "ligne un\naiguille ici\n");
    t.includes(await TOOLS.list_dir.run({ path: dir }), "doc.txt");
    const found = await TOOLS.search.run({ pattern: "aiguille", path: dir });
    t.includes(found, "doc.txt:2:");
    t.includes(await TOOLS.search.run({ pattern: "introuvable-xyz", path: dir }), "Aucun résultat.");
    const info = await TOOLS.sysinfo.run();
    t.includes(info, "OS:");
    t.includes(info, "CPU:");
    t.includes(info, "RAM:");
  });

  test("webNormUrl, webCleanResultUrl et parseurs web", (t) => {
    t.eq(webNormUrl("example.com"), "https://example.com/", "domaine complété en https");
    t.eq(webNormUrl("localhost:3000/x"), "http://localhost:3000/x", "localhost en http");
    t.eq(webNormUrl("file:///etc/passwd"), null, "file:// refusé");
    t.eq(webNormUrl("javascript:alert(1)"), null, "javascript: refusé");
    t.eq(webCleanResultUrl("//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fa%3Fb%3D1&amp;rut=x"), "https://example.com/a?b=1", "lien DuckDuckGo décodé");
    t.eq(webCleanResultUrl("https://www.bing.com/ck/a?!&&p=x&u=a1aHR0cHM6Ly9leGFtcGxlLm9yZy9wYWdl&ntb=1"), "https://example.org/page", "lien Bing décodé");
    const txt = webHtmlToText("<html><head><title>Mon site</title><style>p{color:red}</style></head><body><script>alert(1)</script><p>Bonjour &amp; bienvenue</p><ul><li>Un</li><li>Deux</li></ul></body></html>");
    t.includes(txt, "Bonjour & bienvenue");
    t.includes(txt, "- Un");
    t.ok(!txt.includes("alert") && !txt.includes("color:red"), "script et style retirés");
    const lite = webParseDdgLite(`<tr><td><a href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fa&amp;rut=1" class='result-link'>Titre <b>un</b></a></td></tr><tr><td class='result-snippet'>Extrait &amp; <b>d&eacute;tails</b></td></tr>`, 5);
    t.eq(lite.length, 1);
    t.eq(lite[0].url, "https://example.com/a");
    t.eq(lite[0].title, "Titre un");
    t.eq(lite[0].snippet, "Extrait & détails");
    const lite2 = webParseDdgLite(`<tr><td><a href="https://a.example/1" class='result-link'>Sans extrait</a></td></tr><tr><td><a href="https://b.example/2" class='result-link'>Avec extrait</a></td></tr><tr><td class='result-snippet'>Bon extrait</td></tr>`, 5);
    t.eq(lite2.length, 2);
    t.eq(lite2[1].snippet, "Bon extrait", "extrait associé au bon résultat");
    const bing = webParseBing(`<li class="b_algo"><h2><a href="https://www.bing.com/ck/a?!&&u=a1aHR0cHM6Ly9leGFtcGxlLm9yZy9wYWdl&ntb=1">Exemple</a></h2><p>Un <strong>extrait</strong>.</p></li>`, 5);
    t.eq(bing.length, 1);
    t.eq(bing[0].url, "https://example.org/page");
    t.eq(bing[0].title, "Exemple");
    t.eq(bing[0].snippet, "Un extrait.");
  });

  test("web_search, fetch_url et lecture de pages fonctionnent", async (t) => {
    const html = `<!doctype html><html><head><title>Page test</title><style>p{color:red}</style></head><body><script>alert("x")</script><h1>Bonjour</h1><p>Un &amp; deux &eacute;l&eacute;ments.</p><a href="/suite">Suite</a></body></html>`;
    const mock = t.mockFetch((url) => {
      if (url.startsWith("https://lite.duckduckgo.com/lite/")) return new Response(`<tr><td><a rel="nofollow" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fa&amp;rut=1" class='result-link'>AuraCode <b>un</b></a></td></tr><tr><td class='result-snippet'>Extrait &amp; d&eacute;tails AuraCode</td></tr><tr><td><a href="https://direct.example.org/b" class='result-link'>AuraCode deux</a></td></tr><tr><td class='result-snippet'>Second AuraCode</td></tr>`, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } });
      if (url === "https://example.com/page") return new Response(html, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } });
      if (url === "https://example.com/redir") return new Response(null, { status: 302, headers: { Location: "https://example.com/page" } });
      if (url === "https://example.com/redir-local") return new Response(null, { status: 302, headers: { Location: "http://127.0.0.1:8080/admin" } });
      if (url === "https://example.com/data.json") return new Response('{"ok":true,"n":2}', { status: 200, headers: { "Content-Type": "application/json" } });
      if (url === "https://example.com/img.png") return new Response(new Uint8Array([137, 80, 78, 71]), { status: 200, headers: { "Content-Type": "image/png", "Content-Length": "4" } });
      if (url === "https://example.com/erreur") return new Response("non", { status: 404, statusText: "Not Found", headers: { "Content-Type": "text/plain" } });
      return undefined;
    });
    const sh = await TOOLS.web_search.run({ query: "auracode" });
    t.includes(sh, "Résultats web pour « auracode »");
    t.includes(sh, "1. AuraCode un");
    t.includes(sh, "https://example.com/a");
    t.includes(sh, "Extrait & détails AuraCode");
    t.includes(sh, "https://direct.example.org/b");
    t.includes(await TOOLS.web_search.run({}), "Argument manquant");
    const page = await TOOLS.fetch_url.run({ url: "https://example.com/page" });
    t.includes(page, "Titre : Page test");
    t.includes(page, "Bonjour");
    t.includes(page, "Un & deux éléments.");
    t.ok(!page.includes("alert") && !page.includes("color:red"), "script et style retirés");
    const js = await TOOLS.fetch_url.run({ url: "https://example.com/data.json" });
    t.includes(js, '"ok": true');
    const bin = await TOOLS.fetch_url.run({ url: "https://example.com/img.png" });
    t.includes(bin, "Contenu binaire non affiché");
    t.includes(bin, "image/png");
    t.includes(await TOOLS.fetch_url.run({}), "Argument manquant");
    let bad = null;
    try { await TOOLS.fetch_url.run({ url: "file:///etc/passwd" }); } catch (e) { bad = e; }
    t.ok(bad && /invalide/i.test(bad.message), "file:// refusé");
    let h404 = null;
    try { await TOOLS.fetch_url.run({ url: "https://example.com/erreur" }); } catch (e) { h404 = e; }
    t.ok(h404 && /HTTP 404/.test(h404.message), "erreur HTTP remontée");
    const redir = await TOOLS.fetch_url.run({ url: "https://example.com/redir" });
    t.includes(redir, "Titre : Page test", "redirection suivie");
    let redirLocal = null;
    try { await TOOLS.fetch_url.run({ url: "https://example.com/redir-local" }); } catch (e) { redirLocal = e; }
    t.ok(redirLocal && /local|privé/i.test(redirLocal.message), "redirection vers le réseau local refusée");
    t.ok(mock.calls.every((c) => !c.url.includes("127.0.0.1")), "aucune requête vers 127.0.0.1");
    let local = null;
    try { await TOOLS.fetch_url.run({ url: "http://localhost:3000/admin" }); } catch (e) { local = e; }
    t.ok(local && /local|privé/i.test(local.message), "localhost refusé");
    let priv = null;
    try { await TOOLS.fetch_url.run({ url: "http://192.168.1.1/" }); } catch (e) { priv = e; }
    t.ok(priv && /local|privé/i.test(priv.message), "IP privée refusée");
  });

  test("web_search se rabat sur Bing et gère l'absence de résultat", async (t) => {
    let calls = 0;
    t.mockFetch((url) => {
      calls++;
      if (url.startsWith("https://lite.duckduckgo.com/")) return new Response("<html><body>captcha</body></html>", { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } });
      if (url.startsWith("https://www.bing.com/search")) return new Response(`<li class="b_algo"><h2><a href="https://www.bing.com/ck/a?!&&u=a1aHR0cHM6Ly9leGFtcGxlLm9yZy9wYWdl&ntb=1">Exemple</a></h2><p>Un <strong>extrait</strong>.</p></li>`, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } });
      return undefined;
    });
    const res = await webSearch("exemple");
    t.includes(res, "https://example.org/page");
    t.includes(res, "Exemple");
    t.includes(res, "Un extrait.");
    t.eq(calls, 2, "deux moteurs essayés");
  });

  test("web_search sans résultat", async (t) => {
    t.mockFetch(() => new Response("<html><body>rien</body></html>", { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } }));
    t.includes(await webSearch("introuvable-xyz"), "Aucun résultat web");
  });

  test("web_search signale les blocages anti-bot et les résultats hors sujet", async (t) => {
    t.mockFetch((url) => {
      if (url.startsWith("https://lite.duckduckgo.com/")) return new Response("<html><body>Select all squares containing a duck</body></html>", { status: 202, headers: { "Content-Type": "text/html; charset=utf-8" } });
      if (url.startsWith("https://www.bing.com/search")) return new Response(`<li class="b_algo"><h2><a href="https://fr.wikipedia.org/wiki/Armenie">Arménie</a></h2><p>Présidents d'Arménie.</p></li>`, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } });
      return undefined;
    });
    let err = null;
    try { await webSearch("auracode github Grungyyt"); } catch (e) { err = e; }
    t.ok(err && /Recherche web impossible/.test(err.message), "erreur claire si aucun moteur ne donne de résultat fiable");
    t.ok(err && /anti-bot/.test(err.message) && /non pertinents/.test(err.message), "raisons détaillées");
  });

  test("web_search utilise BRAVE_API_KEY si présent", async (t) => {
    const old = process.env.BRAVE_API_KEY;
    process.env.BRAVE_API_KEY = "brave-test";
    try {
      const mock = t.mockFetch((url, init) => {
        if (url.startsWith("https://api.search.brave.com/res/v1/web/search")) {
          t.eq(init.headers["X-Subscription-Token"], "brave-test");
          t.includes(url, "q=auracode");
          return jsonResponse({ web: { results: [{ title: "AuraCode <b>GitHub</b>", url: "https://github.com/Grungyyt/auracode", description: "Projet <b>AuraCode</b>." }] } });
        }
        return undefined;
      });
      const res = await webSearch("auracode");
      t.includes(res, "AuraCode GitHub");
      t.includes(res, "https://github.com/Grungyyt/auracode");
      t.eq(mock.calls.length, 1, "pas de repli si Brave répond");
    } finally {
      if (old === undefined) delete process.env.BRAVE_API_KEY;
      else process.env.BRAVE_API_KEY = old;
    }
  });
});

// =====================================================================
// 5. Interface terminal (Screen)
// =====================================================================
group("interface terminal (Screen)", () => {
  test("l'écran d'accueil et la barre de statut s'affichent", async (t) => {
    const s = makeScreen(t, { cols: 100, rows: 30 });
    const out = await renderPlain(t, s);
    t.includes(out, "A U R A C O D E");
    t.includes(out, "auracode");
    t.includes(out, "Aura • middle • fr");
    t.includes(out, "Tape ton message");
  });

  test("aucun débordement pour les tailles de terminal courantes", async (t) => {
    const sizes = [[120, 40], [80, 24], [60, 18], [40, 12], [24, 8], [12, 6]];
    for (const [cols, rows] of sizes) {
      const s = makeScreen(t, { cols, rows });
      s.messages.push(
        { role: "user", text: "Bonjour " + "x".repeat(80), time: "10:00" },
        { role: "assistant", text: "```js\n" + "const x = 1;\n".repeat(6) + "```", time: "10:00", meta: { ms: 12, tok: 34 } },
        { role: "tool", name: "read_file", ok: true, ms: 1.2, output: "ligne\n".repeat(10), time: "10:00" },
        { role: "system", text: "Message système assez long pour tenir sur plusieurs lignes dans un petit terminal." }
      );
      s.busy = true; s.thinkSec = 2;
      s.queue = ["un message en attente très long pour vérifier la troncature"];
      s.input = "encours"; s.cursor = s.input.length;
      const out = await t.captureStdout(() => s.render());
      const content = frameLines(out);
      t.eq(content.length, rows, "hauteur " + cols + "x" + rows);
      content.forEach((line, i) => {
        t.ok(line.length <= cols, cols + "x" + rows + " : ligne " + (i + 1) + " trop large (" + line.length + ")");
      });
      t.ok(s.lastViewH >= 1, cols + "x" + rows + " : zone chat vide");
    }
  });

  test("bulles de message : utilisateur à droite, Aura à gauche", async (t) => {
    const s = makeScreen(t, { cols: 80, rows: 30 });
    s.messages.push(
      { role: "user", text: "Bonjour Aura", time: "10:00" },
      { role: "assistant", text: "Bonjour, je suis Aura.", time: "10:01", meta: { ms: 1.5, tok: 42 } }
    );
    const out = await renderPlain(t, s);
    const rows = out.split("\n");
    const userHead = rows.find((l) => l.includes("Toi • 10:00"));
    const auraHead = rows.find((l) => l.includes("Aura • 10:01"));
    t.ok(userHead && auraHead, "en-têtes des bulles");
    t.ok(userHead.search(/\S/) > 20, "bulle utilisateur décalée à droite");
    t.ok(auraHead.indexOf("Aura • 10:01") < 5, "bulle Aura collée à gauche");
    t.includes(out, "Bonjour Aura");
    t.includes(out, "Bonjour, je suis Aura.");
    t.includes(out, "10:01 · 1.5s · ~42 tok");
  });

  test("bloc de code : étiquette alignée et une seule fermeture", async (t) => {
    const s = makeScreen(t, { cols: 70, rows: 30 });
    s.messages.push({ role: "assistant", text: "```js\nconst a = 1;\nconst b = 2;\n```", time: "11:00" });
    const out = await renderPlain(t, s);
    const rows = frameLines(out);
    const labelIdx = rows.findIndex((l) => l.includes("◈ js"));
    t.ok(labelIdx > 0, "étiquette ◈ js présente");
    t.match(rows[labelIdx].trim(), /^│ ◈ js\s+│$/, "étiquette dans le cadre");
    t.match(rows[labelIdx + 1].trim(), /^│ const a = 1;\s+│$/, "code dans le cadre");
    t.match(rows[labelIdx + 3].trim(), /^╰─+╯$/, "fermeture du cadre");
    const headIdx = rows.findIndex((l) => l.includes("Aura • 11:00"));
    const inputIdx = rows.findIndex((l) => l.includes("Écris ton message"));
    const closes = rows.slice(headIdx, inputIdx).filter((l) => /^\s*╰─+╯\s*$/.test(l));
    t.eq(closes.length, 1, "une seule fermeture pour la bulle");
    t.ok(rows.every((l) => l.length <= 70), "largeur respectée");
  });

  test("file d'attente affichée pendant une réponse", async (t) => {
    const s = makeScreen(t, { cols: 100, rows: 32 });
    s.busy = true; s.thinkSec = 3;
    s.queue = ["un", "deux", "trois", "quatre", "cinq"];
    const out = await renderPlain(t, s);
    t.includes(out, "File d'attente (5)");
    t.includes(out, "1. un");
    t.includes(out, "2. deux");
    t.includes(out, "3. trois");
    t.includes(out, "… +2 autres en attente (/queue)");
    t.includes(out, "ajouter à la file");
    t.includes(out, "Réflexion… 3s");
    t.includes(out, "5 en file");
  });

  test("file d'attente compacte sur un terminal bas", async (t) => {
    const s = makeScreen(t, { cols: 80, rows: 8 });
    s.busy = true;
    s.queue = ["un", "deux", "trois", "quatre", "cinq"];
    const out = await renderPlain(t, s);
    t.includes(out, "File d'attente (5)");
    t.includes(out, "1. un");
    t.ok(!out.includes("3. trois"), "les entrées en trop sont masquées");
    t.ok(s.lastViewH >= 1, "le chat garde au moins une ligne");
    const content = frameLines(out);
    t.eq(content.length, 8);
    t.ok(content.every((l) => l.length <= 80));
  });

  test("pendant une réponse, Entrée met le message en file (/queue clear vide tout)", async (t) => {
    const s = makeScreen(t, { cols: 80, rows: 24 });
    const processed = [];
    s.onLine = (line) => processed.push(line);
    s.busy = true;
    await t.captureStdout(() => {
      s.input = "premier"; s.cursor = s.input.length; s.submit();
      s.input = "deuxieme"; s.cursor = s.input.length; s.submit();
    });
    t.deepEq(s.queue, ["premier", "deuxieme"], "messages mis en file");
    t.eq(s.input, "", "saisie vidée");
    t.eq(processed.length, 0, "rien n'est envoyé pendant la réponse");
    s.onBusyCommand = (line) => handleBusyCommand(s, line);
    await t.captureStdout(() => {
      s.input = "/queue clear"; s.cursor = s.input.length; s.submit();
      s.input = "/queue vider"; s.cursor = s.input.length; s.submit();
      s.input = "/queue"; s.cursor = s.input.length; s.submit();
      s.input = "/queue autre"; s.cursor = s.input.length; s.submit();
    });
    t.deepEq(s.queue, ["/queue", "/queue autre"], "/queue clear/vider traité tout de suite, le reste en file");
    t.ok(s.messages.some((m) => m.role === "system" && m.text.includes("File d'attente vidée (2)")), "message de vidage affiché");
    t.ok(s.messages.some((m) => m.role === "system" && m.text.includes("File d'attente déjà vide")), "file déjà vide signalée");
    t.eq(processed.length, 0);
    s.busy = false;
    await t.captureStdout(() => {
      s.input = "salut"; s.cursor = s.input.length; s.submit();
    });
    t.deepEq(processed, ["salut"], "message envoyé quand Aura est libre");
    t.deepEq(s.queue, ["/queue", "/queue autre"], "la file reste intacte");
    let handled = false;
    await t.captureStdout(() => { handled = handleBusyCommand(s, "/QUEUE CLEAR"); });
    t.eq(handled, true, "commande réelle insensible à la casse");
    t.eq(s.queue.length, 0, "file vidée par handleBusyCommand");
  });

  test("molette et PgUp/PgDn remontent le chat sans injecter de texte", async (t) => {
    const s = makeScreen(t, { cols: 90, rows: 22 });
    for (let i = 0; i < 10; i++) {
      s.messages.push({ role: "assistant", text: "Message " + i + "\n" + "ligne de contenu\n".repeat(5), time: "12:00" });
    }
    await t.captureStdout(() => s.render());
    t.ok(s.lastMaxScroll > 10, "contenu assez long pour défiler (" + s.lastMaxScroll + ")");
    t.eq(s.stuck, true, "collé en bas au départ");
    const m0 = s.lastMaxScroll;
    const page = Math.max(3, s.lastViewH - 2);
    await t.captureStdout(() => s.handleKey("", { name: "pageup" }));
    t.eq(s.stuck, false, "défilement actif");
    t.eq(s.scroll, page, "PgUp remonte d'une page");
    t.eq(s.viewTop, m0 - page);
    const anchored = s.viewTop;
    await t.captureStdout(() => s.sys("nouveau message système"));
    t.eq(s.viewTop, anchored, "la vue ne saute pas quand un message arrive");
    t.ok(s.scroll > 0);
    const out = await renderPlain(t, s);
    t.includes(out, "PgDn : bas");
    // Molette SGR : séquence découpée octet par octet comme readline.
    const topBeforeWheel = s.viewTop;
    await t.captureStdout(() => {
      s.handleKey("", { sequence: "\x1b[<" });
      for (const ch of "64;10;5M") s.handleKey(ch, {});
    });
    t.eq(s._mouseBuf, null, "séquence souris consommée");
    t.eq(s.input, "", "la molette n'écrit pas dans la saisie");
    t.eq(s.viewTop, Math.max(0, topBeforeWheel - 3), "molette haut = -3 lignes de vue");
    await t.captureStdout(() => {
      s.handleKey("", { sequence: "\x1b[<" });
      for (const ch of "65;10;5M") s.handleKey(ch, {});
    });
    t.eq(s.viewTop, topBeforeWheel, "molette bas = +3 lignes de vue");
    await t.captureStdout(() => {
      for (let i = 0; i < 400 && !s.stuck; i++) s.handleKey("", { name: "pagedown" });
    });
    t.eq(s.stuck, true, "retour en bas");
    t.eq(s.scroll, 0);
  });

  test("séquence souris incomplète puis texte normal", async (t) => {
    const s = makeScreen(t, { cols: 80, rows: 24 });
    await t.captureStdout(() => {
      s.handleKey("", { sequence: "\x1b[<" });
      t.eq(s._mouseBuf, "");
      s.handleKey("x", {});
    });
    t.eq(s._mouseBuf, null);
    t.eq(s.input, "x", "le texte normal reprend après une séquence cassée");
  });

  test("wrapLines garde les offsets de wrapText", (t) => {
    const samples = [
      ["un deux trois quatre cinq", 8],
      ["a\n\nb", 3],
      ["mot " + "x".repeat(20) + " fin", 10],
      ["  espaces   ici", 6],
      ["ligne\tavec\ttab", 7],
      ["fin ", 4],
      ["abc ", 3],
      ["", 5],
      ["ab cd ef", 3],
    ];
    for (const [text, width] of samples) {
      const lines = wrapLines(text, width);
      t.deepEq(lines.map((l) => l.text), wrapText(text, width), "même découpage : " + JSON.stringify(text));
      const src = text.replace(/\t/g, "    ");
      for (const l of lines) t.eq(src.slice(l.start, l.start + l.text.length), l.text, "offset exact");
    }
  });

  test("findClickTargets : liens et chemins de fichiers existants", (t) => {
    const dir = t.tmpDir("clk");
    const file = path.join(dir, "notes.txt");
    fs.writeFileSync(file, "ok");
    const spacedDir = path.join(dir, "Mon Dossier");
    fs.mkdirSync(spacedDir, { recursive: true });
    const spaced = path.join(spacedDir, "fichier test.txt");
    fs.writeFileSync(spaced, "ok");
    const rel = path.relative(process.cwd(), file);
    const textUrl = "Voir https://example.com/a?b=1&c=2, ou (https://example.com/x_(y)).";
    const tu = findClickTargets(textUrl);
    t.eq(tu.filter((x) => x.kind === "url").length, 2, "deux liens");
    t.eq(tu[0].target, "https://example.com/a?b=1&c=2", "virgule finale retirée");
    t.eq(tu[1].target, "https://example.com/x_(y)", "parenthèses équilibrées gardées, point final retiré");
    t.eq(textUrl.slice(tu[0].start, tu[0].end), tu[0].target);
    const tq = `Ouvre "${spaced}" puis lis ${rel}:12:5.`;
    const tqp = findClickTargets(tq).filter((x) => x.kind === "path");
    t.ok(tqp.some((x) => x.target === spaced), "chemin entre guillemets avec espaces");
    const hitRel = tqp.find((x) => x.target === file);
    t.ok(hitRel, "chemin relatif avec :ligne:colonne");
    t.eq(tq.slice(hitRel.start, hitRel.end), rel, "numéros de ligne exclus du clic");
    const readme = path.join(process.cwd(), "README.md");
    if (fs.existsSync(readme)) t.ok(findClickTargets("Lis README.md ici").some((x) => x.target === readme), "nom de fichier du dossier courant");
    t.eq(findClickTargets("Ouvre /chemin/inexistant/xyz.txt et /skills on web-dev").length, 0, "chemins inexistants et commandes ignorés");
    const tl = findClickTargets("https://example.com/a/b.js");
    t.eq(tl.length, 1, "un lien ne produit pas aussi un chemin");
    t.eq(tl[0].kind, "url");
  });

  test("findClickTargets : liens sans protocole, emphase et parenthèses", (t) => {
    const dir = t.tmpDir("clk2");
    const parenDir = path.join(dir, "Mon Dossier (copie)");
    fs.mkdirSync(parenDir, { recursive: true });
    const parenFile = path.join(parenDir, "a.txt");
    fs.writeFileSync(parenFile, "ok");
    const simple = path.join(dir, "notes.txt");
    fs.writeFileSync(simple, "ok");
    const tw = findClickTargets("Va sur www.example.com et ai.vth-mc.fr/auracode/skills.");
    const urls = tw.filter((x) => x.kind === "url");
    t.eq(urls.length, 2, "deux liens sans protocole");
    t.eq(urls[0].target, "https://www.example.com", "www. complété en https");
    t.eq(urls[1].target, "https://ai.vth-mc.fr/auracode/skills", "domaine et chemin complétés en https");
    t.eq(findClickTargets("Écris à a@example.com, lis Node.js et README.md").filter((x) => x.kind === "url").length, 0, "e-mail et noms de fichiers ne sont pas des liens");
    const tm = findClickTargets("*https://example.com/x* et **https://example.com/y**");
    t.eq(tm.map((x) => x.target).join(" "), "https://example.com/x https://example.com/y", "emphase Markdown retirée des liens");
    const tb = findClickTargets("**" + simple + "**");
    t.eq(tb.length, 1, "chemin en gras détecté");
    t.eq(tb[0].target, simple, "chemin en gras cible le bon fichier");
    t.eq(tb[0].start, 2, "étoiles exclues du clic");
    t.eq(tb[0].end, 2 + simple.length);
    const tp = findClickTargets("Ouvre " + parenFile + " maintenant");
    t.eq(tp.length, 1, "chemin avec espace et parenthèses détecté");
    t.eq(tp[0].target, parenFile, "dossier « (copie) » existant gardé en entier");
    const tpar = "(voir " + simple + ")";
    const hitPar = findClickTargets(tpar).find((x) => x.target === simple);
    t.ok(hitPar, "parenthèse de phrase retirée");
    t.eq(tpar.slice(hitPar.start, hitPar.end), simple, "parenthèse finale hors du clic");
    const fileUrl = (p) => require("url").pathToFileURL(p).href;
    const tf1 = findClickTargets(fileUrl(simple));
    t.eq(tf1.length, 1, "lien file:// d'un fichier existant");
    t.eq(tf1[0] && tf1[0].kind, "path", "lien file:// classé chemin");
    const tf2 = findClickTargets(fileUrl(parenFile));
    t.eq(tf2.length, 1, "lien file:// avec espaces et parenthèses");
    t.eq(tf2[0] && tf2[0].target, parenFile, "cible du lien file://");
    const oldCwd = process.cwd();
    try {
      const work = t.tmpDir("work");
      const innerDir = path.join(work, "src", "mon dossier");
      fs.mkdirSync(innerDir, { recursive: true });
      const inner = path.join(innerDir, "fichier.js");
      fs.writeFileSync(inner, "ok");
      process.chdir(work);
      const tr = findClickTargets("Lis src/mon dossier/fichier.js maintenant");
      t.eq(tr.length, 1, "chemin relatif non quoté avec espace");
      t.eq(tr[0].target, inner, "chemin relatif résolu");
      t.eq(tr[0].end, "Lis ".length + "src/mon dossier/fichier.js".length, "chemin relatif entier cliquable");
    } finally { process.chdir(oldCwd); }
  });

  test("clic sur un lien ou un chemin : ouvre la cible, pas ailleurs", async (t) => {
    const dir = t.tmpDir("clic");
    const spaced = path.join(dir, "Mon Dossier", "fichier test.txt");
    fs.mkdirSync(path.dirname(spaced), { recursive: true });
    fs.writeFileSync(spaced, "ok");
    const s = makeScreen(t, { cols: 110, rows: 34 });
    s.messages = [
      { role: "user", text: "Ouvrir https://example.com/page?x=1&y=2 s'il te plaît", time: "10:00" },
      { role: "assistant", text: "Fichier : `" + spaced + "`\nLien : https://example.com/docs.", time: "10:01" },
    ];
    const opened = [];
    s.openClickTarget = (x) => opened.push(x);
    const out = await t.captureStdout(() => s.render());
    t.ok(out.includes("\x1b[4m"), "les liens et chemins sont soulignés");
    const targets = s._clickTargets || [];
    const urlUser = targets.find((x) => x.kind === "url" && x.target === "https://example.com/page?x=1&y=2");
    t.ok(urlUser, "lien de la bulle utilisateur cliquable");
    const fileT = targets.find((x) => x.kind === "path" && x.target === spaced);
    t.ok(fileT, "chemin avec espaces (même coupé par le retour à la ligne) cliquable");
    const urlDoc = targets.find((x) => x.kind === "url" && x.target === "https://example.com/docs");
    t.ok(urlDoc, "point final du lien retiré");
    const clickAt = (span) => {
      s.handleKey("", { sequence: "\x1b[<" });
      for (const ch of `0;${span.start + 1};${span.line + 2}M`) s.handleKey(ch, {});
    };
    await t.captureStdout(() => clickAt(urlUser));
    t.eq(opened.length, 1, "clic sur le lien utilisateur");
    t.eq(opened[0].target, "https://example.com/page?x=1&y=2");
    opened.length = 0;
    await t.captureStdout(() => clickAt(fileT));
    t.eq(opened.length, 1, "clic sur le chemin");
    t.eq(opened[0].kind, "path");
    t.eq(opened[0].target, spaced);
    opened.length = 0;
    await t.captureStdout(() => {
      s.handleKey("", { sequence: "\x1b[<" });
      for (const ch of `0;1;${fileT.line + 2}M`) s.handleKey(ch, {});
      s.handleKey("", { sequence: "\x1b[<" });
      for (const ch of `0;${fileT.start + 1};${fileT.line + 2}m`) s.handleKey(ch, {});
    });
    t.eq(opened.length, 0, "clic hors cible ou relâchement ignoré");
    await t.captureStdout(() => {
      s.openModal("Test", [{ label: "x", value: "x" }], () => {});
      clickAt(urlUser);
    });
    t.eq(opened.length, 0, "clic ignoré quand une modale est ouverte");
    s.modal = null;
  });

  test("openPath refuse un chemin absent et underlineSpans réapplique le style après reset", async (t) => {
    const missing = path.join(t.tmpDir("nope"), "absent.txt");
    let err = null;
    try { await openPath(missing); } catch (e) { err = e; }
    t.ok(err && /introuvable/i.test(err.message), "chemin absent refusé");
    const styled = underlineSpans("\x1b[32mfoo\x1b[0mbar", [{ start: 0, end: 6 }]);
    t.includes(styled, "\x1b[0m\x1b[4m", "soulignement réappliqué après reset de couleur");
    t.ok(styled.endsWith("\x1b[24m"), "soulignement fermé");
    t.eq(stripAnsi(styled), "foobar", "texte inchangé");
  });

  test("modale : navigation, filtrage et sélection", async (t) => {
    const s = makeScreen(t, { cols: 100, rows: 30 });
    let picked = null;
    const items = Array.from({ length: 30 }, (_, i) => ({ label: "item " + i, value: "v" + i }));
    await t.captureStdout(() => s.openModal("Commandes", items, (v) => { picked = v; }));
    let out = await renderPlain(t, s);
    t.includes(out, "◆ Commandes");
    t.includes(out, "❯ item 0");
    t.includes(out, "1/30");
    await t.captureStdout(() => { for (let i = 0; i < 25; i++) s.handleKey("", { name: "down" }); });
    t.eq(s.modal.sel, 25);
    out = await renderPlain(t, s);
    t.includes(out, "26/30");
    t.includes(out, "❯ item 25");
    t.ok(frameLines(out).every((l) => l.length <= 100), "largeur de la modale");
    await t.captureStdout(() => s.handleKey("", { name: "return" }));
    t.eq(picked, "v25");
    t.eq(s.modal, null, "modale fermée après validation");
    await t.captureStdout(() => s.openModal("Filtre", items, null, true));
    out = await renderPlain(t, s);
    t.includes(out, "1/30", "compteur visible même avec le filtre");
    await t.captureStdout(() => { for (const ch of "29") s.handleKey(ch, {}); });
    t.eq(s.modal.filter, "29");
    t.eq(s.modalItems().length, 1, "filtre sur les libellés");
    t.eq(s.modalItems()[0].value, "v29");
    await t.captureStdout(() => s.handleKey("", { name: "escape" }));
    t.ok(s.modal && s.modal.filter === "", "Échap efface d'abord le filtre");
    await t.captureStdout(() => s.handleKey("", { name: "escape" }));
    t.eq(s.modal, null, "Échap ferme la modale");
    const tiny = makeScreen(t, { cols: 20, rows: 16 });
    await t.captureStdout(() => tiny.openModal("Choix", items, null, true));
    const tinyOut = await renderPlain(t, tiny);
    t.ok(frameLines(tinyOut).every((l) => l.length <= 20), "modale étroite sans débordement");
    t.includes(tinyOut, "1/30", "compteur visible en modale étroite");
    await t.captureStdout(() => tiny.handleKey("", { name: "escape" }));
  });

  test("confirmation : touches o/t/N et largeur respectée", async (t) => {
    const s = makeScreen(t, { cols: 80, rows: 24 });
    let p;
    const out = await t.captureStdout(() => { p = s.confirm("Écrire hello.txt ?", true); });
    const txt = plain(out);
    t.includes(txt, "? Écrire hello.txt ?");
    t.ok(/\bo\b/.test(txt) && /\bt\b/.test(txt) && /\bN\b/.test(txt), "touches o/t/N affichées");
    await t.captureStdout(() => s.handleKey("o", { name: "o" }));
    t.eq(await p, true, "o accepte");
    await t.captureStdout(() => { p = s.confirm("Exécuter ?", true); });
    await t.captureStdout(() => s.handleKey("t", { name: "t" }));
    t.eq(await p, "always", "t accepte toujours");
    await t.captureStdout(() => { p = s.confirm("Ouvrir ?", false); });
    await t.captureStdout(() => s.handleKey("", { name: "escape" }));
    t.eq(await p, false, "Échap refuse");
    const narrow = makeScreen(t, { cols: 14, rows: 12 });
    const outN = await t.captureStdout(() => { narrow.confirm("Écrire un fichier très long ?", true); });
    const rowsN = frameLines(outN);
    t.ok(rowsN.every((l) => l.length <= 14), "confirmation étroite sans débordement");
    await t.captureStdout(() => narrow.resolveConfirm(false));
  });

  test("panneaux : sessions, compte et API", async (t) => {
    const s = makeScreen(t, { cols: 100, rows: 30 });
    s.sidebar = true;
    s.sessionsCache = [
      { session_id: "abcdef1234567890", usage_percent: 40, title: "Plan de test" },
      { session_id: "9876543210abcdef", usage_percent: 0 },
    ];
    let out = await renderPlain(t, s);
    t.includes(out, "Sessions (2)");
    t.includes(out, "1 abcdef12");
    t.includes(out, "Plan de test", "titre de la conversation visible dans le panneau");
    t.includes(out, "2 98765432");
    t.includes(out, "▏");
    s.sidebar = false; s.account = true; s.accountCache = { sessions: 2 }; s.quotaText = "AutoAI";
    out = await renderPlain(t, s);
    t.includes(out, "sans compte VTH");
    t.includes(out, "AutoAI");
    t.includes(out, "F3 fermer");
    s.account = false; s.apiPanel = true;
    out = await renderPlain(t, s);
    t.includes(out, "API Actuelle : AutoAI");
    t.includes(out, "reason : VTH AI est down");
    t.includes(out, "AutoAI est un produit de VTH AI");
    t.includes(out, "F2 fermer");
    const small = makeScreen(t, { cols: 40, rows: 14 });
    small.apiPanel = true;
    const o = await renderPlain(t, small);
    t.ok(frameLines(o).every((l) => l.length <= 40), "panneau API tient en 40 colonnes");
  });

  test("/sessions : la modale change de conversation, filtre et crée une conversation vide", async (t) => {
    {
      const sidA = "conv-pick-a-" + Date.now();
      const sidB = "conv-pick-b-" + Date.now();
      const sessFile = path.join(HOME, "sessions.json");
      const prevSess = fs.existsSync(sessFile) ? fs.readFileSync(sessFile) : null;
      const sidC = "conv-pick-z-" + Date.now();
      const convFile = CONVERSATIONS_FILE;
      const prevConv = fs.existsSync(convFile) ? fs.readFileSync(convFile) : null;
      const cfgFile = CONFIG_FILE;
      const prevCfg = fs.existsSync(cfgFile) ? fs.readFileSync(cfgFile) : null;
      try {
        localConversationSave(sidA, [{ role: "user", text: "question A" }, { role: "assistant", text: "réponse A", full: "réponse A" }], { model: "prumagpt-5.6" });
        localConversationSave(sidB, [{ role: "user", text: "question B" }, { role: "assistant", text: "réponse B", full: "réponse B" }], { model: "prumagpt-5.6" });
        localConversationSave(sidC, [{ role: "user", text: "question C" }, { role: "assistant", text: "réponse C", full: "réponse C" }], { model: "prumagpt-5.6", title: "\x1b[31m" + "a".repeat(24) + "😀 fin\x1b[0m" });
        const s = makeScreen(t, { cols: 100, rows: 30 });
        setSessionId(sidA);
        let persisted = 0;
        s.persist = () => { persisted++; };
        await t.captureStdout(() => s.openSessionsPicker());
        t.ok(s.modal, "modale ouverte");
        t.includes(s.modal.title, "Conversations");
        t.deepEq(s.sessionsCache, [], "la modale ne touche pas au cache du panneau latéral");
        let items = s.modalItems();
        const a = items.find((it) => it.value === sidA);
        const b = items.find((it) => it.value === sidB);
        const c = items.find((it) => it.value === sidC);
        t.ok(a && a.label.startsWith("● "), "conversation active marquée");
        t.ok(b && b.label.includes("question B"), "titre visible dans la liste");
        t.ok(items.findIndex((it) => it.value === sidB) < items.findIndex((it) => it.value === sidA), "la plus récente en premier");
        const loneSurrogate = (v) => /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(^|[^\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(v);
        t.ok(c && !c.label.includes("[31m") && !loneSurrogate(c.label) && c.label.includes("😀"), "titre ANSI et emoji tronqué proprement");
        t.eq(items[items.length - 1].value, "__new", "choix Nouvelle conversation en dernier");
        const out = await renderPlain(t, s);
        t.includes(out, "question B");
        t.includes(out, "taper pour filtrer");
        await t.captureStdout(() => { for (const ch of "zzzz") s.handleKey(ch, {}); });
        t.eq(s.modalItems().length, 0, "filtre sans résultat");
        t.includes(await renderPlain(t, s), "Aucune correspondance");
        await t.captureStdout(() => s.handleKey("", { name: "return" }));
        t.ok(s.modal, "Entrée sur un filtre vide garde la modale ouverte");
        t.eq(getSessionId(), sidA);
        await t.captureStdout(() => s.handleKey("", { name: "escape" }));
        t.ok(s.modal && s.modal.filter === "", "Échap efface d'abord le filtre");
        await t.captureStdout(() => { for (const ch of "question B") s.handleKey(ch, {}); });
        t.eq(s.modalItems().length, 1, "filtre sur le titre");
        t.eq(s.modalItems()[0].value, sidB);
        await t.captureStdout(async () => {
          s.handleKey("", { name: "return" });
          await new Promise((r) => setTimeout(r, 30));
        });
        t.eq(s.modal, null, "modale fermée après Entrée");
        t.eq(persisted, 1, "conversation en cours sauvegardée avant de changer");
        t.eq(getSessionId(), sidB, "session active changée");
        t.eq(s.state.model, "prumagpt-5.6");
        t.eq(loadJson(CONFIG_FILE, {}).model, "prumagpt-5.6", "modèle enregistré dans la config");
        const texts = s.messages.map((m) => m.text || m.full);
        t.includes(texts, "question B");
        t.ok(!texts.includes("question A"), "messages de l'ancienne conversation remplacés");
        t.ok(s.messages.some((m) => m.role === "system" && m.text.includes("Conversation :")), "confirmation affichée");
        const keepCache = [{ session_id: sidA, model: null }, { session_id: sidB, model: "prumagpt-5.6" }];
        s.sessionsCache = keepCache;
        await t.captureStdout(() => s.openSessionsPicker());
        t.deepEq(s.sessionsCache, keepCache, "cache du panneau latéral intact après la modale");
        items = s.modalItems();
        t.ok((items.find((it) => it.value === sidB) || {}).label.startsWith("● "), "nouvelle conversation active marquée");
        s.modal.sel = items.length - 1;
        await t.captureStdout(async () => {
          s.handleKey("", { name: "return" });
          await new Promise((r) => setTimeout(r, 30));
        });
        t.ok(getSessionId() && getSessionId() !== sidB, "nouvelle session créée");
        t.eq(s.messages.filter((m) => m.role !== "system").length, 0, "écran vidé (hors confirmation)");
        t.ok(s.messages.some((m) => m.role === "system" && m.text.includes("Nouvelle conversation")), "confirmation affichée");
        t.eq(s.lastPrompt, null);
        t.ok(persisted >= 2, "conversation B sauvegardée avant /new");
      } finally {
        if (prevSess == null) { try { fs.unlinkSync(sessFile); } catch { /* ignore */ } } else fs.writeFileSync(sessFile, prevSess);
        if (prevConv == null) { try { fs.unlinkSync(convFile); } catch { /* ignore */ } } else fs.writeFileSync(convFile, prevConv);
        if (prevCfg == null) { try { fs.unlinkSync(cfgFile); } catch { /* ignore */ } } else fs.writeFileSync(cfgFile, prevCfg);
      }
    }
  });

  test("saisie : complétion, historique et retour à la ligne", async (t) => {
    const s = makeScreen(t, { cols: 50, rows: 20 });
    await t.captureStdout(() => {
      s.input = "/up"; s.cursor = s.input.length; s.updateCompletion();
    });
    t.ok(s.completion && s.completion.items.some((it) => it.insert === "/update "), "/update proposé");
    await t.captureStdout(() => s.acceptCompletion());
    t.eq(s.input, "/update ", "Tab accepte la complétion");
    await t.captureStdout(() => {
      s.input = "ligne une\nligne deux"; s.cursor = s.input.length; s.updateCompletion();
    });
    const out = await renderPlain(t, s);
    t.includes(out, "ligne une");
    t.includes(out, "ligne deux");
    t.ok(frameLines(out).every((l) => l.length <= 50), "saisie multiligne dans la largeur");
    s.hist = ["un", "deux"]; s.histIdx = -1; s.input = "brouillon";
    await t.captureStdout(() => {
      s.histPrev(); s.histPrev();
      t.eq(s.input, "un");
      s.histNext(); s.histNext();
    });
    t.eq(s.input, "brouillon", "historique : retour au brouillon");
  });

  test("saisie multi-ligne : Ctrl+J, Shift/Ctrl+Entrée, antislash+Entrée et collage gardent les lignes", async (t) => {
    const s = makeScreen(t, { cols: 80, rows: 24 });
    const sent = [];
    s.onLine = (line) => sent.push(line);
    const type = (str) => { for (const ch of str) s.handleKey(ch, { name: ch === " " ? "space" : ch, sequence: ch }); };
    await t.captureStdout(() => {
      type("Ligne 1");
      s.handleKey("\n", { name: "enter", sequence: "\n" }); // Ctrl+J / LF
      type("Ligne 2");
    });
    t.eq(s.input, "Ligne 1\nLigne 2", "Ctrl+J insère une nouvelle ligne");
    t.eq(s.cursor, 15, "curseur sur la deuxième ligne");
    t.eq(sent.length, 0, "aucun envoi pendant la saisie multi-ligne");
    await t.captureStdout(() => s.handleKey("", { name: undefined, sequence: "\x1b[13;2u" }));
    t.eq(s.input, "Ligne 1\nLigne 2\n", "Shift+Entrée (CSI-u) ajoute une ligne");
    await t.captureStdout(() => {
      s.handleKey("", { name: undefined, sequence: "\x1b[27;5;" });
      s.handleKey("1", { name: "1", sequence: "1" });
      s.handleKey("3", { name: "3", sequence: "3" });
      s.handleKey("~", { name: "~", sequence: "~" });
    });
    t.eq(s.input, "Ligne 1\nLigne 2\n\n", "Ctrl+Entrée (modifyOtherKeys découpé) ajoute une ligne");
    await t.captureStdout(() => { type("x\\"); });
    await t.captureStdout(() => s.handleKey("\r", { name: "return", sequence: "\r" }));
    t.eq(s.input, "Ligne 1\nLigne 2\n\nx\n", "antislash + Entrée = ligne suivante");
    t.eq(sent.length, 0, "l'antislash ne déclenche pas l'envoi");
    await t.captureStdout(() => {
      s.handleKey("", { name: "paste-start" });
      type("a");
      s.handleKey("\r", { name: "return", sequence: "\r" });
      s.handleKey("\n", { name: "enter", sequence: "\n" });
      type("b");
      s.handleKey("", { name: "paste-end" });
    });
    t.eq(s.input, "Ligne 1\nLigne 2\n\nx\na\nb", "collage CRLF : un seul saut par ligne");
    t.eq(sent.length, 0, "le collage n'envoie pas le message");
    await t.captureStdout(() => s.handleKey("\r", { name: "return", sequence: "\r" }));
    t.deepEq(sent, ["Ligne 1\nLigne 2\n\nx\na\nb"], "Entrée envoie le message avec toutes ses lignes");
    t.eq(s.input, "", "saisie vidée après envoi");
    const helpOut = plain(await t.captureStdout(() => s.openHelp()));
    t.includes(helpOut, "Nouvelle ligne");
    t.includes(helpOut, "Shift+Entrée");
    t.includes(helpOut, "Antislash final");
    t.includes(helpOut, "/copy");
  });

  test("aide et commandes attendues", async (t) => {
    const s = makeScreen(t, { cols: 90, rows: 26 });
    const out = await t.captureStdout(() => s.openHelp());
    const txt = plain(out);
    t.includes(txt, "Aide — raccourcis");
    t.includes(txt, "file d'attente");
    t.includes(txt, "PgUp PgDn");
    t.includes(txt, "Clic sur un lien");
    t.includes(txt, "cherche sur internet");
    const names = COMMANDS.map((c) => c.name);
    for (const cmd of ["/help", "/new", "/effort", "/queue", "/update", "/copy", "/export", "/theme"]) {
      t.includes(names, cmd, "commande déclarée " + cmd);
    }
    t.eq(new Set(names).size, names.length, "noms de commandes uniques");
    t.ok(COMMANDS.every((c) => typeof c.desc === "string" && c.desc.length > 0), "chaque commande a une description");
  });
});

// =====================================================================
// 5b. Copie (/copy) : réponses entières et lignes conservées
// =====================================================================
group("copie (/copy)", () => {
  test("copyPayload copie la réponse complète, la n-ième ou toute la conversation", (t) => {
    const msgs = [
      { role: "system", text: "Aura • effort high" },
      { role: "user", text: "Première question\nsur deux lignes" },
      { role: "assistant", text: "Réponse partielle", full: "Réponse complète\navec deux lignes" },
      { role: "tool", name: "read_file", output: "ok\nfin" },
      { role: "assistant", text: "Deuxième réponse", full: "Deuxième réponse\nligne 2" },
    ];
    const p1 = copyPayload(msgs, "");
    t.eq(p1.kind, "reply");
    t.eq(p1.text, "Deuxième réponse\nligne 2", "dernière réponse copiée en entier avec ses lignes");
    const p2 = copyPayload(msgs, "2");
    t.eq(p2.text, "Réponse complète\navec deux lignes", "réponse n°2 : texte complet (full), pas le texte partiel");
    t.eq(copyPayload(msgs, "3"), null, "réponse inexistante : rien à copier");
    t.eq(copyPayload([], ""), null);
    t.eq(copyPayload([{ role: "assistant", text: "   ", full: "  " }], "1"), null, "réponse vide ignorée");
    t.eq(fullMessageText({ text: "partiel", full: "complet" }), "complet");
    t.eq(fullMessageText({ text: "simple" }), "simple");
    const pAll = copyPayload(msgs, "all");
    t.eq(pAll.kind, "all");
    t.includes(pAll.text, "Toi : Première question\nsur deux lignes", "message utilisateur avec ses lignes");
    t.includes(pAll.text, "Aura : Réponse complète\navec deux lignes", "réponse complète avec ses lignes");
    t.includes(pAll.text, "sur deux lignes\n\nAura :", "ligne vide entre deux messages");
    t.includes(pAll.text, "⚙ read_file : ok\nfin", "sortie d'outil avec ses lignes");
    t.ok(!pAll.text.includes("Aura • effort high"), "messages système exclus de la copie globale");
    t.eq(copyPayload(msgs, " TOUT ").kind, "all", "alias tout accepté");
    t.eq(copyPayload([{ role: "system", text: "x" }], "all"), null, "aucun message utile : rien");
    t.includes(exportTxt(msgs), "Aura : Réponse complète\navec deux lignes", "exportTxt prend aussi la réponse complète");
    t.includes(COMMANDS.find((c) => c.name === "/copy").desc, "all", "description /copy mise à jour");
  });

  test("clipboardFormat, clipboardPlan et copyToClipboard gardent les sauts de ligne", (t) => {
    const text = "Ligne 1\n\nLigne 2\r\nLigne 3\rFin";
    t.eq(clipboardFormat(text, "linux"), "Ligne 1\n\nLigne 2\nLigne 3\nFin", "Linux : fins de ligne normalisées");
    t.eq(clipboardFormat(text, "darwin"), "Ligne 1\n\nLigne 2\nLigne 3\nFin");
    t.eq(clipboardFormat(text, "win32"), "Ligne 1\r\n\r\nLigne 2\r\nLigne 3\r\nFin", "Windows : CRLF pour garder les sauts de ligne");
    const lin = clipboardPlan("a\nb", "linux");
    t.eq(lin.cmd, "xclip");
    t.deepEq(lin.args, ["-selection", "clipboard"]);
    t.eq(lin.input, "a\nb", "xclip reçoit les nouvelles lignes");
    const mac = clipboardPlan("a\nb", "darwin");
    t.eq(mac.cmd, "pbcopy");
    t.eq(mac.input, "a\nb");
    const win = clipboardPlan("Café\nligne 2", "win32");
    t.eq(win.cmd, "powershell.exe");
    t.ok(win.args.includes("-Command"));
    t.includes(win.args.join(" "), "Set-Clipboard");
    t.eq(win.input, Buffer.from("Café\r\nligne 2", "utf8").toString("base64"), "Windows : texte Unicode en base64 (accents et CRLF gardés)");
    let ran = null;
    const planned = copyToClipboard("Un\nDeux", { platform: "linux", execSync: (cmd, opts) => { ran = { cmd, opts }; return Buffer.from(""); } });
    t.eq(ran.cmd, "xclip");
    t.eq(ran.opts.input, "Un\nDeux", "les sauts de ligne sont transmis à la copie");
    t.eq(planned.cmd, "xclip");
    let winRun = null;
    copyToClipboard("Été\nligne", { platform: "win32", execFileSync: (cmd, args, opts) => { winRun = { cmd, args, opts }; return Buffer.from(""); } });
    t.eq(winRun.cmd, "powershell.exe");
    t.eq(Buffer.from(winRun.opts.input, "base64").toString("utf8"), "Été\r\nligne", "Windows : accents et lignes transmis à PowerShell");
    let fb = null;
    const fallback = copyToClipboard("A\nB", { platform: "win32", execFileSync: () => { throw new Error("powershell absent"); }, execSync: (cmd, opts) => { fb = { cmd, opts }; return Buffer.from(""); } });
    t.eq(fallback.cmd, "clip", "repli sur clip.exe");
    t.eq(fb.cmd, "clip");
    t.eq(fb.opts.input, "A\r\nB", "repli clip : ligne conservée en CRLF");
  });
});

// =====================================================================
// 6. Notifications (fin de tâche, question)
// =====================================================================
group("notifications", () => {
  const capture = (opts = {}) => {
    const writes = [], spawns = [];
    const child = { listeners: [], unrefed: false, on(ev) { child.listeners.push(ev); }, unref() { child.unrefed = true; } };
    const stdout = { write: (s) => { writes.push(String(s)); return true; } };
    const spawn = (cmd, args, options) => {
      spawns.push({ cmd, args, options });
      if (opts.throwSpawn) throw new Error("commande absente");
      return child;
    };
    return { writes, spawns, child, stdout, spawn };
  };

  test("notifClean nettoie, normalise et borne le texte", (t) => {
    t.eq(notifClean("  Bonjour\n\tle   monde  "), "Bonjour le monde");
    t.eq(notifClean("a\x07b\x1b[31mc"), "a b c");
    t.eq(notifClean("a\x1b]0;titre\x07b"), "a b");
    t.ok(!notifClean("a;b\x00c").includes("\x00"));
    t.eq(notifClean("x\u009b31my"), "x 31my", "contrôles C1 nettoyés");
    t.eq(notifClean("x\u009dy"), "x y");
    const long = notifClean("x".repeat(500), 20);
    t.eq(long.length, 20);
    t.ok(long.endsWith("…"));
    t.eq(notifClean(null), "");
  });

  test("replyAsksQuestion et extractQuestion détectent la question hors code", (t) => {
    t.eq(replyAsksQuestion("Veux-tu que je continue ?"), true);
    t.eq(extractQuestion("Veux-tu que je continue ?"), "Veux-tu que je continue ?");
    t.eq(replyAsksQuestion("Terminé.\n\nAs-tu besoin d'autre chose ?"), true);
    t.eq(extractQuestion("Terminé.\n\nAs-tu besoin d'autre chose ?"), "As-tu besoin d'autre chose ?");
    t.eq(replyAsksQuestion('Il demande "Tu viens ?"'), true);
    t.eq(replyAsksQuestion("**Veux-tu que je continue ?**"), true);
    t.eq(extractQuestion("**Veux-tu que je continue ?**"), "Veux-tu que je continue ?");
    t.eq(replyAsksQuestion("Question ? `"), true);
    t.eq(extractQuestion("Question ? `"), "Question ?");
    t.eq(replyAsksQuestion("J'ai fini, tout est prêt."), false);
    t.eq(extractQuestion("J'ai fini, tout est prêt."), "");
    t.eq(replyAsksQuestion("Lien : https://exemple.fr/page?x=1\nFin."), false);
    t.eq(replyAsksQuestion("```js\nconst x = a ? b : c;\n```"), false);
  });

  test("notifTerminalSeq génère cloche, OSC 9 et OSC 777", (t) => {
    const seq = notifTerminalSeq("Aura — Question", "Écrire; ce fichier ?");
    t.includes(seq, "\x07");
    t.includes(seq, "\x1b]9;Aura — Question — Écrire; ce fichier ?\x07");
    t.includes(seq, "\x1b]777;notify;Aura — Question;Écrire, ce fichier ?\x07");
    t.eq((seq.match(/\x07/g) || []).length, 3);
  });

  test("notifCommand choisit la commande selon la plateforme", (t) => {
    const win = notifCommand("win32", "Aura — Question", "Écrire ?");
    t.eq(win.cmd, "powershell.exe");
    t.ok(win.args.includes("-WindowStyle") && win.args.includes("Hidden"));
    const ps = win.args.join(" ");
    t.includes(ps, "ToastNotificationManager");
    t.includes(ps, "$env:AURACODE_NOTIF_TITLE");
    t.includes(ps, "$env:AURACODE_NOTIF_BODY");
    t.eq(win.env.AURACODE_NOTIF_TITLE, "Aura — Question");
    t.eq(win.env.AURACODE_NOTIF_BODY, "Écrire ?");
    const mac = notifCommand("darwin", "Titre", "Corps");
    t.eq(mac.cmd, "osascript");
    t.deepEq(mac.args.slice(-2), ["Titre", "Corps"]);
    t.includes(mac.args, "display notification (item 2 of argv) with title (item 1 of argv)");
    const lin = notifCommand("linux", "Titre", "Corps");
    t.eq(lin.cmd, "notify-send");
    t.deepEq(lin.args, ["-a", "AuraCode", "Titre", "Corps"]);
    t.eq(notifCommand("freebsd", "T", "B"), null);
  });

  test("sendNotification écrit au terminal et lance la commande système", (t) => {
    const c = capture();
    const ok = sendNotification("Aura — Tâche terminée", "C'est fini", { platform: "linux", env: {}, stdout: c.stdout, spawn: c.spawn });
    t.eq(ok, true);
    t.eq(c.writes.length, 1);
    t.includes(c.writes[0], "\x07\x1b]9;");
    t.eq(c.spawns.length, 1);
    t.eq(c.spawns[0].cmd, "notify-send");
    t.deepEq(c.spawns[0].args, ["-a", "AuraCode", "Aura — Tâche terminée", "C'est fini"]);
    t.eq(c.spawns[0].options.detached, true);
    t.eq(c.spawns[0].options.stdio, "ignore");
    t.eq(c.spawns[0].options.windowsHide, true);
    t.includes(c.child.listeners, "error", "erreur de commande absorbée");
    t.eq(c.child.unrefed, true, "processus détaché");
  });

  test("sendNotification win32 passe le texte par l'environnement", (t) => {
    const c = capture();
    sendNotification("Aura — Question", "Écrire ?", { platform: "win32", env: {}, stdout: null, spawn: c.spawn });
    t.eq(c.spawns.length, 1);
    t.eq(c.spawns[0].cmd, "powershell.exe");
    t.eq(c.spawns[0].options.env.AURACODE_NOTIF_TITLE, "Aura — Question");
    t.eq(c.spawns[0].options.env.AURACODE_NOTIF_BODY, "Écrire ?");
    t.eq(c.writes.length, 0, "pas de séquence terminal sans TTY");
  });

  test("sendNotification se coupe avec AURACODE_NO_NOTIF", (t) => {
    const c = capture();
    t.eq(sendNotification("T", "B", { platform: "linux", env: { AURACODE_NO_NOTIF: "1" }, stdout: c.stdout, spawn: c.spawn }), false);
    t.eq(c.writes.length, 0);
    t.eq(c.spawns.length, 0);
    t.eq(sendNotification("T", "B", { platform: "linux", env: { AURACODE_NO_NOTIF: "true" }, stdout: c.stdout, spawn: c.spawn }), false);
    t.eq(sendNotification("T", "B", { platform: "linux", env: { AURACODE_NO_NOTIF: "0" }, stdout: null, spawn: c.spawn }), true);
    t.eq(c.spawns.length, 1);
  });

  test("sendNotification tolère une commande absente ou en échec", (t) => {
    const c = capture();
    t.eq(sendNotification("T", "B", { platform: "linux", env: {}, stdout: null, spawn: c.spawn }), true);
    t.includes(c.child.listeners, "error");
    t.eq(sendNotification("T", "B", { platform: "linux", env: {}, stdout: null, spawn: () => { throw new Error("absent"); } }), true, "ne plante pas si spawn échoue");
    const resilient = sendNotification("T", "B", { platform: "freebsd", env: {}, stdout: { write() { throw new Error("stdout cassé"); } }, spawn: c.spawn });
    t.eq(resilient, true, "ne plante pas si stdout échoue");
  });

  test("notifyTurnEnd choisit tâche terminée ou question", (t) => {
    const calls = [];
    const fakeSpawn = (cmd, args, options) => { calls.push({ cmd, args, env: options.env }); return { on() {}, unref() {} }; };
    const base = { platform: "linux", env: {}, stdout: null, spawn: fakeSpawn };
    notifyTurnEnd("J'ai terminé le fichier.", base);
    t.deepEq(calls[0].args, ["-a", "AuraCode", "Aura — Tâche terminée", "J'ai terminé le fichier."]);
    notifyTurnEnd("Veux-tu que je continue ?", base);
    t.deepEq(calls[1].args, ["-a", "AuraCode", "Aura — Question", "Veux-tu que je continue ?"]);
    const longReply = "Voici le rapport complet.\n" + "Détail. ".repeat(40) + "\n\n**Veux-tu que je continue ?**";
    notifyTurnEnd(longReply, base);
    t.deepEq(calls[2].args, ["-a", "AuraCode", "Aura — Question", "Veux-tu que je continue ?"], "la question réelle est affichée, pas le début tronqué");
    notifyTurnEnd("", base);
    t.deepEq(calls[3].args, ["-a", "AuraCode", "Aura — Tâche terminée", "Aura a terminé sa tâche."]);
    notifyQuestion("Écrire ce fichier ?", base);
    t.deepEq(calls[4].args, ["-a", "AuraCode", "Aura — Question", "Écrire ce fichier ?"]);
    notifyTaskDone("Plan prêt (3 étapes).", base);
    t.deepEq(calls[5].args, ["-a", "AuraCode", "Aura — Tâche terminée", "Plan prêt (3 étapes)."]);
    t.eq(calls.length, 6);
  });

  test("Screen.confirm notifie la question posée", async (t) => {
    const s = makeScreen(t, { cols: 80, rows: 24 });
    const calls = [];
    s.notify = (q) => calls.push(q);
    await t.captureStdout(() => { s.confirm("Écrire ce fichier ?", true); });
    t.deepEq(calls, ["Écrire ce fichier ?"]);
    await t.captureStdout(() => s.handleKey("", { name: "escape" }));
    const s2 = makeScreen(t, { cols: 80, rows: 24 });
    let threw = false;
    s2.notify = () => { threw = true; throw new Error("notif cassée"); };
    await t.captureStdout(() => { s2.confirm("Exécuter ?", false); });
    t.eq(threw, true, "notification appelée");
    t.ok(s2.confirmState, "la confirmation reste ouverte même si la notif échoue");
    await t.captureStdout(() => s2.resolveConfirm(false));
  });
});

// =====================================================================
// 7. Conversations locales (sauvegarde PC et reprise)
// =====================================================================
group("conversations locales", () => {
  const CONV = CONVERSATIONS_FILE;
  const CHAT_FILE = path.join(HOME, "chat-history.json");
  const SESS_FILE = path.join(HOME, "sessions.json");
  const waitUntil = async (cond, ms = 1000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (cond()) return true;
      await new Promise((r) => setTimeout(r, 10));
    }
    return !!cond();
  };
  const preserveAll = async (fn) => {
    const files = [CONV, CHAT_FILE, SESS_FILE];
    const saved = files.map((f) => ({ f, had: fs.existsSync(f), prev: fs.existsSync(f) ? fs.readFileSync(f) : null }));
    try { return await fn(); }
    finally {
      for (const s of saved) {
        try {
          if (s.had) fs.writeFileSync(s.f, s.prev);
          else if (fs.existsSync(s.f)) fs.unlinkSync(s.f);
        } catch { /* ignore */ }
      }
    }
  };
  const preserve = async (fn) => {
    const had = fs.existsSync(CONV);
    const prev = had ? fs.readFileSync(CONV) : null;
    try { return await fn(); }
    finally {
      try {
        if (had) fs.writeFileSync(CONV, prev);
        else if (fs.existsSync(CONV)) fs.unlinkSync(CONV);
      } catch { /* ignore */ }
    }
  };

  test("sauvegarde et recharge une conversation locale", async (t) => {
    await preserve(() => {
      const sid = "conv-test-" + Date.now();
      const msgs = [
        { role: "system", text: "bannière" },
        { role: "user", text: "Comment créer un fichier ?", time: "10:00" },
        { role: "assistant", text: "Voici", full: "Voici comment créer un fichier avec write_file.", time: "10:00", meta: { ms: 1.5, tok: 12 } },
        { role: "tool", name: "write_file", ok: true, ms: 0.2, output: "OK", time: "10:00" },
        { role: "user", text: "   " },
      ];
      t.eq(localConversationSave(sid, msgs, { model: "prumagpt-5.6", cwd: "/tmp/projet" }), true);
      t.ok(fs.existsSync(CONV), "fichier conversations.json créé sur le PC");
      const loaded = localConversationLoad(sid);
      t.eq(loaded.length, 3, "messages système et vides ignorés");
      t.eq(loaded[0].role, "user");
      t.eq(loaded[0].text, "Comment créer un fichier ?");
      t.eq(loaded[0].time, "10:00");
      t.eq(loaded[1].role, "assistant");
      t.eq(loaded[1].text, "Voici comment créer un fichier avec write_file.", "texte complet restauré (pas la frappe partielle)");
      t.eq(loaded[1].full, loaded[1].text);
      t.deepEq(loaded[1].meta, { ms: 1.5, tok: 12 });
      t.eq(loaded[2].role, "tool");
      t.eq(loaded[2].name, "write_file");
      t.eq(loaded[2].ok, true);
      t.eq(loaded[2].output, "OK");
      t.eq(loaded[2].ms, 0.2);
      const all = JSON.parse(fs.readFileSync(CONV, "utf8"));
      t.eq(all[sid].title, "Comment créer un fichier ?", "titre = premier message utilisateur");
      t.eq(all[sid].model, "prumagpt-5.6");
      t.eq(all[sid].cwd, "/tmp/projet");
      t.ok(all[sid].updatedAt > 0);
      t.eq(localConversationSave(sid, [{ role: "user", text: "Suite" }, { role: "assistant", text: "OK", full: "OK" }]), true);
      const all2 = JSON.parse(fs.readFileSync(CONV, "utf8"));
      t.eq(all2[sid].title, "Comment créer un fichier ?", "titre stable après plusieurs échanges");
      t.eq(localConversationLoad(sid).length, 2);
      t.eq(localConversationLoad(sid)[0].text, "Suite");
    });
  });

  test("titre borné, identifiants invalides et fichier absent", async (t) => {
    await preserve(() => {
      if (fs.existsSync(CONV)) fs.unlinkSync(CONV);
      t.deepEq(localConversationLoad("inconnu"), [], "conversation inconnue = vide");
      t.eq(localConversationSave("", [{ role: "user", text: "x" }]), false);
      t.eq(localConversationSave("conv-vide", []), false, "conversation vide : rien à enregistrer");
      const sid = "conv-long-" + Date.now();
      const long = "Mot ".repeat(30).trim();
      localConversationSave(sid, [{ role: "user", text: long }]);
      const e = JSON.parse(fs.readFileSync(CONV, "utf8"))[sid];
      t.ok(e.title.length <= 60, "titre borné à 60 caractères");
      t.ok(e.title.endsWith("…"));
      t.ok(long.startsWith(e.title.slice(0, -1)));
    });
  });

  test("limites : messages, taille et nombre de conversations", async (t) => {
    await preserve(() => {
      const sid = "conv-limites-" + Date.now();
      const msgs = [];
      for (let i = 0; i < 260; i++) msgs.push({ role: i % 2 ? "assistant" : "user", text: "m" + i, full: "m" + i });
      localConversationSave(sid, msgs);
      const loaded = localConversationLoad(sid);
      t.eq(loaded.length, 200, "200 derniers messages maximum");
      t.eq(loaded[loaded.length - 1].text, "m259", "les plus récents sont gardés");
      t.eq(loaded[0].text, "m60");
      const big = "a".repeat(30000);
      localConversationSave(sid, [{ role: "user", text: "gros" }, { role: "assistant", text: big, full: big }]);
      t.eq(localConversationLoad(sid)[1].text.length, 20000, "réponse bornée à 20 000 caractères");
      const all = {};
      for (let i = 0; i < 45; i++) all["bulk-" + i] = { id: "bulk-" + i, title: "t" + i, updatedAt: 1000 + i, messages: [{ role: "user", text: "u" + i }] };
      saveJson(CONV, all);
      localConversationSave(sid, [{ role: "user", text: "récent" }]);
      const kept = JSON.parse(fs.readFileSync(CONV, "utf8"));
      t.ok(Object.keys(kept).length <= 40, "40 conversations maximum");
      t.ok(kept[sid], "la plus récente est conservée");
      t.ok(!kept["bulk-0"], "les plus anciennes sont supprimées");
      t.ok(kept["bulk-44"], "les plus récentes sont conservées");
    });
  });

  test("anciennes conversations reprises et /clear sans retour", async (t) => {
    await preserve(() => {
      const sid = "conv-legacy-" + Date.now();
      localChatSave(sid, [
        { role: "user", content: "Fais un dossier" },
        { role: "assistant", content: "<tool name=\"list_dir\">{}</tool>" },
        { role: "user", content: "Résultat de list_dir :\n..." },
        { role: "assistant", content: "C'est fait <tool name=\"read_file\">{\"path\":\"a\"}</tool>" },
      ]);
      const legacy = localConversationLoad(sid);
      t.eq(legacy.length, 2, "reprise des conversations sans affichage enregistré");
      t.eq(legacy[0].text, "Fais un dossier");
      t.eq(legacy[1].text, "C'est fait", "trace d'outil retirée");
      t.eq(legacy[1].full, "C'est fait");
      localConversationSave(sid, [{ role: "user", text: "Bonjour" }, { role: "assistant", text: "Salut", full: "Salut" }]);
      t.eq(localConversationLoad(sid).length, 2);
      t.eq(localConversationClear(sid), true);
      t.deepEq(localConversationLoad(sid), [], "écran effacé, pas de retour de l'ancien historique IA");
      localConversationSave(sid, []);
      t.deepEq(localConversationLoad(sid), [], "sauvegarde vide ne ressuscite rien");
      const entry = JSON.parse(fs.readFileSync(CONV, "utf8"))[sid];
      t.ok(entry && Array.isArray(entry.messages) && entry.messages.length === 0, "entrée vide conservée");
      t.eq(localConversationLoad("conv-absent").length, 0);
      const fresh = "conv-fraiche-" + Date.now();
      t.eq(localConversationClear(fresh), false, "conversation neuve et vide : aucune entrée fantôme créée");
      t.ok(!Object.prototype.hasOwnProperty.call(JSON.parse(fs.readFileSync(CONV, "utf8")), fresh));
    });
  });

  test("localSessions expose titre, modèle, nombre de messages et l'ordre récent", async (t) => {
    await preserve(() => {
      const sidOld = "conv-order-old-" + Date.now();
      const sidNew = "conv-order-new-" + Date.now();
      const all = {};
      all[sidOld] = { id: sidOld, title: "Ancienne", model: "aura-1.1", updatedAt: 100, cwd: "/x", messages: [{ role: "user", text: "a" }, { role: "assistant", text: "b" }] };
      all[sidNew] = { id: sidNew, title: "Nouvelle", model: "prumagpt-5.6", updatedAt: 200, cwd: "/x", messages: [{ role: "user", text: "a" }, { role: "assistant", text: "b" }, { role: "user", text: "c" }, { role: "assistant", text: "d" }] };
      saveJson(CONV, all);
      const list = localSessions();
      const iOld = list.findIndex((s) => s.session_id === sidOld);
      const iNew = list.findIndex((s) => s.session_id === sidNew);
      t.ok(iOld >= 0 && iNew >= 0, "conversations locales listées");
      t.ok(iNew > iOld, "la conversation la plus récente est en dernier (reprise par défaut)");
      t.eq(list[iNew].title, "Nouvelle");
      t.eq(list[iNew].model, "prumagpt-5.6");
      t.eq(list[iNew].messages_used, 2, "2 échanges");
    });
  });

  test("fichier abîmé, réparation, types invalides et tailles relues", async (t) => {
    await preserve(() => {
      const sid = "conv-corrupt-" + Date.now();
      fs.writeFileSync(CONV, "{ pas du json");
      try { fs.unlinkSync(CONV + ".corrupt"); } catch { /* absent */ }
      t.eq(localConversationLoad(sid).length, 0, "fichier illisible : pas de plantage");
      t.eq(localConversationSave(sid, [{ role: "user", text: "Après corruption" }]), true, "la sauvegarde répare le fichier");
      t.ok(fs.existsSync(CONV + ".corrupt"), "copie du fichier abîmé conservée");
      t.eq(fs.readFileSync(CONV + ".corrupt", "utf8"), "{ pas du json");
      t.eq(JSON.parse(fs.readFileSync(CONV, "utf8"))[sid].title, "Après corruption");
      t.ok(!fs.readdirSync(HOME).some((f) => f.includes(".tmp-")), "aucun fichier temporaire laissé");
      try { fs.unlinkSync(CONV + ".corrupt"); } catch { /* ignore */ }
      const many = [];
      for (let i = 0; i < 5000; i++) many.push({ role: "user", text: "m" + i });
      many.push({ role: "assistant", text: "x".repeat(50000), full: "y".repeat(50000), meta: "pas un objet" });
      many.push({ role: "inconnu", text: "zz" }, null, 42);
      saveJson(CONV, {
        [sid]: { title: 123, model: { x: 1 }, updatedAt: "vite", messages: many },
        "conv-texte": "pas un objet",
      });
      const bounded = localConversationLoad(sid);
      t.eq(bounded.length, 200, "entrées relues bornées à 200");
      t.eq(bounded[bounded.length - 1].role, "assistant");
      t.eq(bounded[bounded.length - 1].text.length, 20000, "texte relu borné");
      t.eq(bounded[bounded.length - 1].meta, null);
      const listed = localSessions().find((s) => s.session_id === sid);
      t.ok(listed, "conversation mal typée listée sans erreur");
      t.eq(listed.title, "conversation", "titre non texte remplacé");
      t.eq(listed.model, null, "modèle non texte ignoré");
      t.eq(typeof listed.messages_used, "number");
      t.eq(localConversationLoad("conv-texte").length, 0, "entrée chaîne ignorée");
    });
  });

  test("changement de conversation : mémoire IA et état lié remis à zéro", async (t) => {
    await preserve(() => {
      const sidOld = "conv-state-old-" + Date.now();
      const sidNew = "conv-state-new-" + Date.now();
      localChatSave(sidNew, [{ role: "user", content: "ancienne mémoire" }]);
      t.ok(localChatLoad(sidNew).length > 0);
      localChatClear(sidNew);
      t.deepEq(localChatLoad(sidNew), [], "mémoire IA effacée avec /clear");
      localConversationSave(sidOld, [{ role: "user", text: "prompt A" }, { role: "assistant", text: "réponse A", full: "réponse A" }]);
      const s = makeScreen(t, { cols: 100, rows: 30 });
      s.lastPrompt = "prompt d'une autre conversation";
      s.plan = { task: "plan A", steps: ["x"], idx: 0 };
      s.cancelled = true;
      const restored = s.loadConversationHistory(sidOld);
      t.eq(restored.length, 2);
      t.eq(s.lastPrompt, "prompt A", "prompt à relancer = dernier message utilisateur de cette conversation");
      t.eq(s.plan, null, "plan de l'ancienne conversation effacé");
      t.eq(s.cancelled, false);
      s.resetConversationView();
      t.eq(s.messages.length, 0);
      t.eq(s.lastPrompt, null, "plus de /retry après /new");
      t.eq(s.plan, null);
      s.lastPrompt = "prompt B";
      s.loadConversationHistory("conv-vide-" + Date.now());
      t.eq(s.lastPrompt, null, "conversation sans message : pas de retry hérité");
      t.eq(s.messages.length, 0);
    });
  });

  test("Screen.switchSession recharge les messages et les mises à jour persistent", async (t) => {
    await preserve(async () => {
      const sidA = "conv-screen-a-" + Date.now();
      const sidB = "conv-screen-b-" + Date.now();
      const sessFile = path.join(HOME, "sessions.json");
      const prevSess = fs.existsSync(sessFile) ? fs.readFileSync(sessFile) : null;
      try {
        localConversationSave(sidA, [{ role: "user", text: "question A" }, { role: "assistant", text: "réponse A", full: "réponse A" }]);
        localConversationSave(sidB, [{ role: "user", text: "question B" }, { role: "assistant", text: "réponse B", full: "réponse B", meta: { ms: 2, tok: 5 } }], { model: "prumagpt-5.6" });
        const s = makeScreen(t, { cols: 100, rows: 30 });
        setSessionId(sidA);
        let persisted = 0;
        s.persist = () => { persisted++; };
        s.sessionsCache = [{ session_id: sidA, model: null }, { session_id: sidB, model: "prumagpt-5.6", title: "B" }];
        await t.captureStdout(() => s.switchSession(1));
        t.eq(getSessionId(), sidB, "session active mise à jour");
        t.eq(s.state.model, "prumagpt-5.6");
        const texts = s.messages.map((m) => m.text || m.full);
        t.includes(texts, "question B");
        t.includes(texts, "réponse B");
        t.ok(!texts.includes("question A"), "les messages de l'ancienne conversation sont remplacés");
        const assistant = s.messages.find((m) => m.role === "assistant");
        t.eq(assistant.full, "réponse B");
        t.deepEq(assistant.meta, { ms: 2, tok: 5 });
        t.ok(s.messages.some((m) => m.role === "system" && m.text.includes("Session :")), "confirmation affichée");
        await t.captureStdout(() => { s.assistant("nouvelle réponse"); });
        t.eq(persisted, 1, "Screen.assistant appelle la sauvegarde");
        await t.captureStdout(() => { if (s.typingMsg) s.typingMsg.text = s.typingMsg.full; s.tool("read_file", true, 0.1, "ok"); });
        t.eq(persisted, 2, "Screen.tool appelle la sauvegarde");
        if (s.typeTimer) { clearInterval(s.typeTimer); s.typeTimer = null; }
      } finally {
        if (prevSess == null) { try { fs.unlinkSync(sessFile); } catch { /* ignore */ } } else fs.writeFileSync(sessFile, prevSess);
      }
    });
  });

  test("/delete : localConversationDelete efface la conversation, la mémoire IA et les liaisons", async (t) => {
    await preserveAll(() => {
      const convA = "del-store-a-" + Date.now();
      const convB = "del-store-b-" + Date.now();
      saveJson(CONV, {});
      saveJson(CHAT_FILE, {});
      saveJson(SESS_FILE, {});
      localConversationSave(convA, [{ role: "user", text: "A garder" }, { role: "assistant", text: "A", full: "A" }]);
      localConversationSave(convB, [{ role: "user", text: "B à supprimer" }, { role: "assistant", text: "B", full: "B" }]);
      localChatSave(convA, [{ role: "user", content: "mémoire A" }]);
      localChatSave(convB, [{ role: "user", content: "mémoire B" }]);
      saveJson(SESS_FILE, { "/dossier/a": convA, "/dossier/b": convB, "/dossier/c": convB });
      t.eq(localConversationDelete(convB), true, "suppression signalée");
      t.deepEq(localConversationLoad(convB), [], "conversation retirée du stockage");
      t.deepEq(localChatLoad(convB), [], "mémoire IA retirée");
      t.ok(!Object.prototype.hasOwnProperty.call(loadJson(CONV, {}), convB), "absente de conversations.json");
      t.ok(!Object.prototype.hasOwnProperty.call(loadJson(CHAT_FILE, {}), convB), "absente de chat-history.json");
      t.deepEq(loadJson(SESS_FILE, {}), { "/dossier/a": convA }, "plus aucun dossier lié à la conversation supprimée");
      t.eq(localConversationLoad(convA).length, 2, "autre conversation intacte");
      t.eq(localChatLoad(convA).length, 1, "mémoire IA de l'autre conversation intacte");
      t.ok(localSessions().some((s) => s.session_id === convA), "A reste listée");
      t.ok(!localSessions().some((s) => s.session_id === convB), "B n'est plus listée");
      t.eq(localConversationDelete(convB), false, "déjà supprimée");
      t.eq(localConversationDelete(""), false, "identifiant vide refusé");
      t.eq(localConversationDelete("conv-inconnue"), false, "conversation inconnue");
      t.eq(localConversationDelete(convA), true, "dernière conversation supprimable");
      t.deepEq(loadJson(SESS_FILE, {}), {}, "liaison restante retirée");
    });
  });

  test("/delete : la modale liste les conversations et supprime après confirmation", async (t) => {
    await preserveAll(async () => {
      const sidA = "del-pick-a-" + Date.now();
      const sidB = "del-pick-b-" + Date.now();
      saveJson(CONV, {});
      saveJson(CHAT_FILE, {});
      saveJson(SESS_FILE, {});
      localConversationSave(sidA, [{ role: "user", text: "question A" }, { role: "assistant", text: "réponse A", full: "réponse A" }]);
      localConversationSave(sidB, [{ role: "user", text: "question B" }, { role: "assistant", text: "réponse B", full: "réponse B" }]);
      setSessionId(sidA);
      t.includes(COMMANDS.map((c) => c.name), "/delete", "commande /delete déclarée");
      const s = makeScreen(t, { cols: 100, rows: 30 });
      let persisted = 0;
      s.persist = () => { persisted++; };
      await t.captureStdout(() => s.openDeletePicker());
      t.ok(s.modal, "modale ouverte");
      t.includes(s.modal.title, "Supprimer");
      let items = s.modalItems();
      t.eq(items.length, 2, "une entrée par conversation, sans « Nouvelle conversation »");
      t.eq(items[0].value, sidB, "la plus récente en premier");
      t.ok(items.find((it) => it.value === sidA).label.startsWith("● "), "conversation active marquée");
      t.ok(!items.some((it) => it.value === "__new"), "pas de choix Nouvelle conversation");
      await t.captureStdout(() => s.handleKey("", { name: "escape" }));
      t.eq(s.modal, null, "Échap ferme la modale");
      t.eq(localConversationLoad(sidB).length, 2, "Échap ne supprime rien");
      await t.captureStdout(() => s.openDeletePicker());
      items = s.modalItems();
      s.modal.sel = items.findIndex((it) => it.value === sidB);
      await t.captureStdout(async () => {
        s.handleKey("", { name: "return" });
        await waitUntil(() => !!s.confirmState);
      });
      t.ok(s.confirmState, "confirmation demandée");
      t.includes(s.confirmState.q, "question B");
      t.eq(s.modal, null, "modale fermée pendant la confirmation");
      await t.captureStdout(async () => {
        s.handleKey("n", { name: "n" });
        await waitUntil(() => !s.confirmState && s.messages.some((m) => m.role === "system" && m.text.includes("annulée")));
      });
      t.eq(s.confirmState, null);
      t.eq(localConversationLoad(sidB).length, 2, "refus : conversation conservée");
      t.ok(s.messages.some((m) => m.role === "system" && m.text.includes("annulée")), "annulation annoncée");
      t.eq(getSessionId(), sidA, "conversation active inchangée");
      await t.captureStdout(() => s.openDeletePicker());
      items = s.modalItems();
      s.modal.sel = items.findIndex((it) => it.value === sidB);
      await t.captureStdout(async () => {
        s.handleKey("", { name: "return" });
        await waitUntil(() => !!s.confirmState);
      });
      t.ok(s.confirmState, "confirmation demandée avant suppression");
      await t.captureStdout(async () => {
        s.handleKey("o", { name: "o" });
        await waitUntil(() => !s.confirmState && localConversationLoad(sidB).length === 0 && s.messages.some((m) => m.role === "system" && m.text.includes("Conversation supprimée")));
      });
      t.eq(s.confirmState, null);
      t.deepEq(localConversationLoad(sidB), [], "conversation B supprimée");
      t.eq(localConversationLoad(sidA).length, 2, "conversation A conservée");
      t.ok(!localSessions().some((x) => x.session_id === sidB), "B retirée de la liste");
      t.ok(localSessions().some((x) => x.session_id === sidA), "A reste listée");
      t.eq(getSessionId(), sidA, "on reste sur la conversation active");
      t.eq(persisted, 0, "supprimer une autre conversation ne réécrit pas la conversation active");
      t.ok(s.messages.some((m) => m.role === "system" && m.text.includes("Conversation supprimée")), "confirmation affichée");
    });
  });

  test("/delete : numéro, préfixe, ambiguïté et suppression de la conversation affichée", async (t) => {
    await preserveAll(async () => {
      const stamp = Date.now();
      const sidOld = "del-num-old-" + stamp;
      const sidCur = "del-num-cur-" + stamp;
      const sidSame1 = "delsame-aa-" + stamp;
      const sidSame2 = "delsame-bb-" + stamp;
      saveJson(CHAT_FILE, {});
      saveJson(SESS_FILE, {});
      saveJson(CONV, {
        [sidOld]: { id: sidOld, title: "Ancienne", model: null, updatedAt: 100, cwd: "/x", messages: [{ role: "user", text: "old" }] },
        [sidSame1]: { id: sidSame1, title: "Même 1", model: null, updatedAt: 200, cwd: "/x", messages: [{ role: "user", text: "s1" }] },
        [sidSame2]: { id: sidSame2, title: "Même 2", model: null, updatedAt: 300, cwd: "/x", messages: [{ role: "user", text: "s2" }] },
        [sidCur]: { id: sidCur, title: "Courante", model: null, updatedAt: 400, cwd: "/x", messages: [{ role: "user", text: "cur" }, { role: "assistant", text: "ok", full: "ok" }] },
      });
      setSessionId(sidCur);
      const s = makeScreen(t, { cols: 100, rows: 30 });
      await t.captureStdout(() => s.handleDeleteCommand("99"));
      t.ok(s.messages.some((m) => m.role === "system" && m.text.includes("Numéro hors plage")), "numéro hors plage refusé");
      await t.captureStdout(() => s.handleDeleteCommand("inconnu-xyz"));
      t.ok(s.messages.some((m) => m.role === "system" && m.text.includes("introuvable")), "identifiant inconnu refusé");
      await t.captureStdout(() => s.handleDeleteCommand("delsame"));
      t.ok(s.messages.some((m) => m.role === "system" && m.text.includes("Préfixe ambigu")), "préfixe ambigu refusé");
      t.eq(localConversationLoad(sidSame1).length, 1, "préfixe ambigu : rien supprimé");
      t.eq(s.confirmState, null, "aucune confirmation pour un préfixe ambigu");
      await t.captureStdout(async () => {
        s.handleDeleteCommand("delsame-aa");
        await waitUntil(() => !!s.confirmState);
      });
      t.ok(s.confirmState, "confirmation demandée pour un préfixe unique");
      t.includes(s.confirmState.q, "Même 1");
      await t.captureStdout(async () => {
        s.handleKey("o", { name: "o" });
        await waitUntil(() => !s.confirmState && localConversationLoad(sidSame1).length === 0 && s.messages.some((m) => m.role === "system" && m.text.includes("Conversation supprimée")));
      });
      t.deepEq(localConversationLoad(sidSame1), [], "conversation ciblée par préfixe supprimée");
      t.eq(localConversationLoad(sidSame2).length, 1, "conversation proche conservée");
      t.eq(getSessionId(), sidCur, "conversation affichée inchangée");
      await t.captureStdout(async () => {
        s.handleDeleteCommand("1");
        await waitUntil(() => !!s.confirmState);
      });
      t.ok(s.confirmState, "confirmation demandée avant de supprimer la conversation affichée");
      t.includes(s.confirmState.q, "Courante");
      await t.captureStdout(async () => {
        s.handleKey("o", { name: "o" });
        await waitUntil(() => !s.confirmState && getSessionId() !== sidCur && s.messages.some((m) => m.role === "system" && m.text.includes("Nouvelle conversation")));
      });
      const after = getSessionId();
      t.ok(after && after !== sidCur, "nouvelle conversation ouverte après suppression de l'active");
      t.deepEq(localConversationLoad(sidCur), [], "ancienne conversation supprimée");
      t.ok(!localSessions().some((x) => x.session_id === sidCur), "ancienne conversation absente de la liste");
      t.ok(localSessions().some((x) => x.session_id === after), "nouvelle conversation active listée");
      t.eq(s.messages.filter((m) => m.role !== "system").length, 0, "écran vidé");
      t.ok(s.messages.some((m) => m.role === "system" && m.text.includes("Nouvelle conversation")), "nouvelle session annoncée");
      t.eq(s.lastPrompt, null, "pas de /retry hérité");
      t.eq(s.confirmState, null);
    });
  });
});

// =====================================================================
// 7b. Plugins (/skills)
// =====================================================================
group("plugins (/skills)", () => {
  const cfgFile = path.join(HOME, "config.json");
  const keepCfg = () => (fs.existsSync(cfgFile) ? fs.readFileSync(cfgFile, "utf8") : null);
  const restoreCfg = (saved) => {
    try {
      if (saved == null) fs.unlinkSync(cfgFile);
      else fs.writeFileSync(cfgFile, saved);
    } catch { /* ignore */ }
  };

  test("cleanSkillId et skillsCatalogParse valident le catalogue", (t) => {
    t.eq(cleanSkillId("Web-Dev"), "web-dev");
    t.eq(cleanSkillId("../evil"), "", "pas de traversée de dossier");
    t.eq(cleanSkillId("a b"), "", "pas d'espace");
    t.eq(cleanSkillId(""), "");
    const cat = skillsCatalogParse(JSON.stringify({
      plugins: [
        { id: "web-dev", name: "Développeur web", desc: "Sites", category: "Code", icon: "🌐", author: "VTH Group", version: 1.2, file: "web-dev.md" },
        { id: "bad id", name: "x", file: "bad.md" },
        { id: "evil", url: "javascript:alert(1)" },
        { id: "web-dev", name: "doublon", file: "dup.md" },
        { name: "Sans Id", file: "sans-id.md" },
      ],
    }), "https://ai.vth-mc.fr/auracode/skills/catalog.json");
    t.eq(cat.length, 2, "2 entrées valides ; doublon et liens dangereux ignorés");
    t.eq(cat[0].id, "web-dev");
    t.eq(cat[0].url, "https://ai.vth-mc.fr/auracode/skills/web-dev.md", "fichier résolu par rapport au catalogue");
    t.eq(cat[0].version, "1.2");
    t.eq(cat[0].icon, "🌐");
    t.eq(cat[1].id, "sans-id", "identifiant déduit du fichier");
    t.eq(skillsCatalogParse("pas du json", "https://x/").length, 0);
    t.eq(skillsCatalogParse({ plugins: "nope" }, "https://x/").length, 0);
    t.eq(skillsCatalogParse({ plugins: [{ id: "ok", file: "ftp://x/ok.md" }] }, "https://x/").length, 0, "protocole refusé");
  });

  test("skillParse lit l'en-tête YAML des SKILL.md et le catalogue accepte un lien externe", (t) => {
    const s = skillParse('---\nname: ui-ux-pro-max\ndescription: "Design UI/UX pour le web"\n---\n\n# UI/UX Pro Max - Design Intelligence\n\nCorps.');
    t.eq(s.name, "UI/UX Pro Max - Design Intelligence");
    t.eq(s.desc, "Design UI/UX pour le web");
    const s2 = skillParse("---\nname: 'mon-skill'\ndescription: 'Description simple'\n---\nCorps sans titre");
    t.eq(s2.name, "mon-skill", "nom YAML sans titre Markdown");
    t.eq(s2.desc, "Description simple", "description YAML sans guillemets");
    t.eq(skillParse("# Court\n> " + "x".repeat(250)).desc.length, 200, "description bornée à 200 caractères");
    const raw = "https://raw.githubusercontent.com/nextlevelbuilder/ui-ux-pro-max-skill/refs/heads/main/.claude/skills/ui-ux-pro-max/SKILL.md";
    const cat = skillsCatalogParse({ plugins: [{ id: "ui-ux-pro-max", name: "UI/UX Pro Max", url: raw }] }, "https://ai.vth-mc.fr/auracode/skills/catalog.json");
    t.eq(cat.length, 1, "lien HTTPS externe accepté");
    t.eq(cat[0].url, raw, "URL externe conservée telle quelle");
  });

  test("skillsCatalogFetch lit le site puis se rabat sur GitHub", async (t) => {
    const catalog = { plugins: [{ id: "web-dev", name: "Développeur web", file: "web-dev.md" }] };
    const mock = t.mockFetch((url) => {
      if (url.startsWith(SKILLS_SITE + "/catalog.json")) return jsonResponse(catalog);
      return new Response("non", { status: 404 });
    });
    const res = await skillsCatalogFetch();
    t.eq(res.source, SKILLS_SITE + "/catalog.json", "le site est la source principale");
    t.eq(res.plugins.length, 1);
    t.eq(res.plugins[0].url, SKILLS_SITE + "/web-dev.md");
    t.ok(mock.calls.some((c) => c.url.startsWith(SKILLS_SITE + "/catalog.json")), "site appelé");
    mock.restore();
    t.mockFetch((url) => {
      if (url.startsWith(SKILLS_SITE + "/catalog.json")) return new Response("non", { status: 404 });
      if (url.startsWith(SKILLS_CATALOG_FALLBACK)) return jsonResponse(catalog);
      return new Response("non", { status: 404 });
    });
    const res2 = await skillsCatalogFetch();
    t.eq(res2.source, SKILLS_CATALOG_FALLBACK, "repli GitHub si le site répond 404");
    t.includes(res2.plugins[0].url, "raw.githubusercontent.com/Grungyyt/auracode/main/site/ia-vthgroup/public/auracode/skills/web-dev.md");
    t.mockFetch(() => new Response("non", { status: 404 }));
    await t.rejects(skillsCatalogFetch(), /HTTP 404/, "erreur claire si tout échoue");
  });

  test("skillWrite, activation, recherche et suppression", (t) => {
    const dir = t.tmpDir("plugins");
    const saved = keepCfg();
    try {
      skillsSetActive([]);
      const s = skillWrite("web-dev", "# Développeur web\n> Crée des sites\nCorps.", dir);
      t.eq(s.id, "web-dev");
      t.eq(s.name, "Développeur web");
      t.eq(s.desc, "Crée des sites");
      t.includes(fs.readFileSync(path.join(dir, "web-dev.md"), "utf8"), "Corps.");
      t.throws(() => skillWrite("../evil", "x", dir), /invalide/, "identifiant refusé");
      t.throws(() => skillWrite("vide", "   ", dir), /vide/);
      t.throws(() => skillWrite("html", "<!DOCTYPE html><html></html>", dir), /page web/, "page HTML refusée");
      t.throws(() => skillWrite("html2", "<!-- x -->\n<!DOCTYPE html><html></html>", dir), /page web/, "page HTML précédée d'un commentaire refusée");
      t.throws(() => skillWrite("gros", "x".repeat(60001), dir), /trop gros/);
      skillWrite("web-seo", "# SEO\n> Référencement\nCorps.", dir);
      t.eq(listSkills(dir).length, 2);
      t.eq(skillsFind("Développeur web", dir).id, "web-dev", "par nom");
      t.eq(skillsFind("web-d", dir).id, "web-dev", "par début unique");
      t.eq(skillsFind("web", dir), null, "préfixe ambigu");
      skillsSetActive(["web-dev", "web-dev", "absent", "../x"]);
      t.deepEq(skillsActiveIds(), ["web-dev", "absent"], "doublons et ids invalides retirés");
      t.eq(skillsEnabled(dir).length, 1, "seuls les installés comptent");
      t.ok(skillRemove("web-dev", dir), "fichier supprimé");
      t.eq(listSkills(dir).length, 1);
      t.deepEq(skillsActiveIds(), ["absent"], "retiré des actifs");
    } finally { restoreCfg(saved); }
  });

  test("activeSkillsPrompt injecte les plugins actifs, borné", (t) => {
    const dir = t.tmpDir("prompt");
    const saved = keepCfg();
    try {
      skillsSetActive([]);
      t.eq(activeSkillsPrompt(dir), "", "aucun plugin actif : rien injecté");
      skillWrite("alpha", "# Alpha\n> Premier\n" + "A".repeat(5000), dir);
      skillsSetActive(["alpha", "absent"]);
      const p = activeSkillsPrompt(dir);
      t.includes(p, "[Plugin AuraCode actif (alpha) — Alpha :");
      t.ok(p.length <= 24000, "borne totale de 24000 caractères");
      t.includes(p, "A".repeat(4800), "corps du plugin présent en entier (5000 caractères)");
      t.ok(!p.includes("scripts/ et references/"), "pas de note scripts/references sans mention");
      skillWrite("beta", "# Beta\n> Script\nLance scripts/search.py puis lis references/a.md", dir);
      skillsSetActive(["beta"]);
      const pb = activeSkillsPrompt(dir);
      t.includes(pb, "scripts/ et references/ ne sont pas installés", "note pour les fichiers compagnons absents");
      skillWrite("grand", "# Grand\n> Gros\n" + "B".repeat(25000), dir);
      skillsSetActive(["grand"]);
      const pg = activeSkillsPrompt(dir);
      t.ok(pg.length <= 24100, "corps très long borné");
      t.includes(pg, "B".repeat(19000), "grand plugin utile jusqu'à 20000 caractères");
      t.ok(!pg.includes("B".repeat(21000)), "corps tronqué à 20000 caractères");
      saveJson(cfgFile, { skill: "alpha" });
      t.deepEq(skillsActiveIds(), ["alpha"], "ancien champ skill repris");
      skillsSetActive(["alpha"]);
      const c = loadJson(cfgFile, {});
      t.eq(c.skill, undefined, "ancien champ migré");
      t.deepEq(c.skills, ["alpha"]);
    } finally { restoreCfg(saved); }
  });

  test("skillsInstall télécharge depuis le catalogue ou un lien .md", async (t) => {
    const dir = t.tmpDir("install");
    const saved = keepCfg();
    try {
      skillsSetActive([]);
      const md = "# Git et GitHub\n> Gère les versions\nMéthode git.";
      const mock = t.mockFetch((url) => {
        if (url.startsWith(SKILLS_SITE + "/catalog.json")) return jsonResponse({ plugins: [
          { id: "git-master", name: "Git et GitHub", desc: "Git", file: "git-master.md" },
          { id: "doc-writer", name: "Rédacteur de documentation", file: "doc-writer.md" },
        ] });
        if (url.startsWith(SKILLS_SITE + "/git-master.md")) return textResponse(md);
        if (url.startsWith(SKILLS_SITE + "/doc-writer.md")) return textResponse("# Rédacteur de documentation\n> Docs\nContenu.");
        if (url === "https://ai.vth-mc.fr/auracode/skills/custom.md") return textResponse("# Custom\n> Lien direct\nContenu.");
        if (url === "https://example.com/page.md") return textResponse("<!DOCTYPE html><html></html>");
        return new Response("non", { status: 404 });
      });
      const r = await skillsInstall("git-master", { dir });
      t.eq(r.id, "git-master");
      t.eq(r.name, "Git et GitHub");
      t.deepEq(skillsActiveIds(), ["git-master"], "installé puis activé");
      t.eq(fs.existsSync(path.join(dir, "git-master.md")), true);
      const r2 = await skillsInstall("https://ai.vth-mc.fr/auracode/skills/custom.md", { dir, activate: false });
      t.eq(r2.id, "custom", "id déduit du lien");
      t.eq(fs.existsSync(path.join(dir, "custom.md")), true);
      t.deepEq(skillsActiveIds(), ["git-master"], "activate:false n'active pas");
      const r3 = await skillsInstall("Rédacteur de documentation", { dir, activate: false });
      t.eq(r3.id, "doc-writer", "installation par nom avec espaces");
      await t.rejects(skillsInstall("absent", { dir }), /introuvable/i, "id inconnu");
      await t.rejects(skillsInstall("https://ai.vth-mc.fr/", { dir }), /invalide/i, "lien sans nom de fichier");
      await t.rejects(skillsInstall("https://example.com/page.md", { dir }), /page web/i, "page HTML refusée");
      t.ok(mock.calls.some((c) => c.url === "https://example.com/page.md"), "téléchargement tenté");
      await t.rejects(skillsInstall("https://example.com/plugin.html", { dir }), /\.md/i, "lien hors .md refusé");
    } finally { restoreCfg(saved); }
  });

  test("skillsInstall accepte un lien externe SKILL.md et déduit l'id de l'en-tête", async (t) => {
    const dir = t.tmpDir("install-ext");
    const saved = keepCfg();
    const raw = "https://raw.githubusercontent.com/nextlevelbuilder/ui-ux-pro-max-skill/refs/heads/main/.claude/skills/ui-ux-pro-max/SKILL.md";
    try {
      skillsSetActive([]);
      const mock = t.mockFetch((url) => {
        if (url === raw) return textResponse('---\nname: ui-ux-pro-max\ndescription: "Design UI/UX"\n---\n# UI/UX Pro Max - Design Intelligence\nCorps.');
        return new Response("non", { status: 404 });
      });
      const r = await skillsInstall(raw, { dir });
      t.eq(r.id, "ui-ux-pro-max", "id depuis le nom YAML quand le fichier s'appelle SKILL.md");
      t.eq(r.name, "UI/UX Pro Max - Design Intelligence");
      t.includes(r.desc, "Design UI/UX");
      t.eq(fs.existsSync(path.join(dir, "ui-ux-pro-max.md")), true);
      t.deepEq(skillsActiveIds(), ["ui-ux-pro-max"], "lien installé puis activé");
      t.ok(mock.calls.some((c) => c.url === raw), "lien externe téléchargé");
    } finally { restoreCfg(saved); }
  });

  test("skillsImportFile importe un fichier .md local (MON PLUGIN.md ou SKILL.md)", async (t) => {
    const dir = t.tmpDir("import");
    const dir2 = t.tmpDir("import2");
    const src = t.tmpDir("md-src");
    const saved = keepCfg();
    try {
      skillsSetActive([]);
      const f1 = path.join(src, "Mon Super Plugin.md");
      fs.writeFileSync(f1, "# Mon Super Plugin\n> Fait des choses\nCorps local.");
      const r = skillsImportFile(f1, { dir });
      t.eq(r.id, "mon-super-plugin", "id depuis le nom du fichier (accents/espaces acceptés)");
      t.eq(r.name, "Mon Super Plugin");
      t.eq(r.desc, "Fait des choses");
      t.eq(r.replaced, false, "nouveau plugin : pas remplacé");
      t.deepEq(skillsActiveIds(), ["mon-super-plugin"], "importé puis activé");
      t.includes(fs.readFileSync(r.file, "utf8"), "Corps local.");
      const rAgain = skillsImportFile(f1, { dir, activate: false });
      t.eq(rAgain.replaced, true, "plugin existant signalé comme remplacé");
      const f2 = path.join(src, "SKILL.md");
      fs.writeFileSync(f2, '---\nname: ui-ux-pro-max\ndescription: "Design UI/UX"\n---\n# UI/UX Pro Max\nCorps.');
      const r2 = skillsImportFile(f2, { dir, activate: false });
      t.eq(r2.id, "ui-ux-pro-max", "SKILL.md générique : id depuis l'en-tête YAML");
      t.eq(listSkills(dir).length, 2);
      const r3 = await skillsInstall(f1, { dir: dir2, activate: false });
      t.eq(r3.id, "mon-super-plugin", "/skills install accepte aussi un chemin local .md");
      t.eq(fs.existsSync(path.join(dir2, "mon-super-plugin.md")), true);
      t.throws(() => skillsImportFile(path.join(src, "absent.md"), { dir }), /introuvable/i, "fichier absent");
      const txt = path.join(src, "notes.txt");
      fs.writeFileSync(txt, "# Non\nCorps");
      t.throws(() => skillsImportFile(txt, { dir }), /\.md/i, "extension non .md refusée");
      const html = path.join(src, "page.md");
      fs.writeFileSync(html, "<!DOCTYPE html><html></html>");
      t.throws(() => skillsImportFile(html, { dir }), /page web/i, "page HTML refusée");
      const big = path.join(src, "big.md");
      fs.writeFileSync(big, "x".repeat(60001));
      t.throws(() => skillsImportFile(big, { dir }), /trop gros/i, "fichier trop gros refusé");
      t.throws(() => skillsImportFile("", { dir }), /manquant/i, "chemin vide refusé");
    } finally { restoreCfg(saved); }
  });

  test("agentTurn envoie les plugins actifs à AutoAI", async (t) => {
    const saved = keepCfg();
    try {
      skillsSetActive([]);
      try { fs.unlinkSync(path.join(HOME, "sessions.json")); } catch { /* neuf */ }
      skillWrite("zz-test", "# Plugin Test\n> Test\nMARQUEUR-PLUGIN-123");
      skillsSetActive(["zz-test"]);
      const ui = makeUi();
      let seen = "";
      t.mockFetch((url, init) => {
        const body = JSON.parse(init.body);
        seen = body.messages[0].content;
        return jsonResponse({ choices: [{ message: { content: "OK" } }], usage: { total_tokens: 3 } });
      });
      await agentTurn("test plugin", "sk-test", "aura-1.1", "middle", ui);
      t.includes(seen, "[Plugin AuraCode actif (zz-test) — Plugin Test :");
      t.includes(seen, "MARQUEUR-PLUGIN-123", "consignes du plugin dans le prompt");
      t.includes(seen, "/skills", "Aura connaît /skills");
    } finally {
      skillRemove("zz-test");
      restoreCfg(saved);
    }
  });

  test("compatibilité : ancien plugin avec majuscules/espaces reste actif", (t) => {
    const dir = t.tmpDir("legacy");
    const saved = keepCfg();
    try {
      fs.writeFileSync(path.join(dir, "Mon Skill.md"), "# Mon Skill\n> Ancien plugin\nCONSIGNE-ANCIENNE");
      saveJson(cfgFile, { skill: "Mon Skill" });
      t.deepEq(skillsActiveIds(), ["Mon Skill"], "ancien nom conservé");
      t.eq(skillsEnabled(dir).length, 1, "retrouvé sans tenir compte de la casse");
      t.includes(activeSkillsPrompt(dir), "CONSIGNE-ANCIENNE", "injecté dans le prompt");
      t.ok(skillsIsActive("mon skill"), "skillsIsActive sans casse");
      skillsActivate("autre-plugin", true);
      t.deepEq(skillsActiveIds(), ["Mon Skill", "autre-plugin"], "l'ancien reste actif");
      skillsActivate("MON SKILL", false);
      t.deepEq(skillsActiveIds(), ["autre-plugin"], "désactivation sans casse");
      t.ok(skillRemove("MON SKILL", dir), "retrait sans casse");
      t.eq(fs.existsSync(path.join(dir, "Mon Skill.md")), false);
      fs.writeFileSync(path.join(dir, "MonSkill.md"), "# MonSkill\n> x\nCONSIGNE-MAJ");
      saveJson(cfgFile, { skill: "MonSkill" });
      t.includes(activeSkillsPrompt(dir), "CONSIGNE-MAJ", "majuscules sans espace aussi");
    } finally { restoreCfg(saved); }
  });

  test("skillsDownload refuse HTTP hors local et les fichiers trop gros", async (t) => {
    await t.rejects(skillsDownload("http://example.com/p.md"), /refusé/i, "HTTP non local refusé");
    await t.rejects(skillsDownload("ftp://example.com/p.md"), /refusé/i, "FTP refusé");
    t.mockFetch((url) => {
      if (url === "https://example.com/big.md") return new Response("petit", { status: 200, headers: { "Content-Length": "999999" } });
      if (url === "https://example.com/ok.md") return textResponse("bonjour");
      if (url === "http://127.0.0.1:9/ok.md") return textResponse("local");
      return new Response("non", { status: 404 });
    });
    await t.rejects(skillsDownload("https://example.com/big.md", 10), /trop gros/i, "Content-Length vérifié avant lecture");
    t.eq(await skillsDownload("https://example.com/ok.md", 100), "bonjour");
    t.eq(await skillsDownload("http://127.0.0.1:9/ok.md", 100), "local", "HTTP local toléré");
  });

  test("le catalogue du site et ses fichiers .md sont cohérents", (t) => {
    const dir = path.join(REPO, "site", "ia-vthgroup", "public", "auracode", "skills");
    const cat = JSON.parse(fs.readFileSync(path.join(dir, "catalog.json"), "utf8"));
    t.ok(Array.isArray(cat.plugins) && cat.plugins.length >= 11, "au moins 11 plugins");
    const local = cat.plugins.filter((p) => !p.url);
    const ids = new Set();
    for (const p of cat.plugins) {
      t.eq(cleanSkillId(p.id), p.id, "id valide : " + p.id);
      t.ok(!ids.has(p.id), "id unique : " + p.id);
      ids.add(p.id);
      if (p.url) {
        t.match(p.url, /^https:\/\//, "URL HTTPS externe : " + p.id);
        t.eq(p.file, undefined, "pas de fichier local pour : " + p.id);
        continue;
      }
      t.eq(p.file, p.id + ".md", "fichier = id.md : " + p.id);
      const txt = fs.readFileSync(path.join(dir, p.file), "utf8");
      const s = skillParse(txt);
      t.eq(s.name, p.name, "titre du .md = nom du catalogue : " + p.id);
      t.ok(s.desc.length > 0, "description dans le .md : " + p.id);
      t.ok(txt.length <= 2000, "plugin " + p.id + " tient dans le prompt (<= 2000)");
    }
    const files = fs.readdirSync(dir).filter((f) => f.endsWith(".md"));
    t.eq(files.length, local.length, "aucun .md orphelin");
    const parsed = skillsCatalogParse(cat, "https://ai.vth-mc.fr/auracode/skills/catalog.json");
    t.eq(parsed.length, cat.plugins.length, "catalogue réel accepté par le backend");
    t.eq(parsed[0].url, "https://ai.vth-mc.fr/auracode/skills/" + parsed[0].id + ".md");
    const ux = parsed.find((p) => p.id === "ui-ux-pro-max");
    t.ok(ux, "UI/UX Pro Max dans le catalogue");
    t.eq(ux.url, "https://raw.githubusercontent.com/nextlevelbuilder/ui-ux-pro-max-skill/refs/heads/main/.claude/skills/ui-ux-pro-max/SKILL.md", "UI/UX Pro Max garde son lien GitHub");
    const page = fs.readFileSync(path.join(REPO, "site", "ia-vthgroup", "auracode", "skills", "page.tsx"), "utf8");
    t.includes(page, "/auracode/skills/catalog.json", "page : catalogue local");
    t.includes(page, "/skills install", "page : commande d'installation");
    t.includes(page, "/skills import", "page : import de fichier .md");
  });

  test("parseSkillArgs et handleSkillsCommand (list, on, off, remove, panneau, install)", async (t) => {
    const saved = keepCfg();
    const skillsDir = path.join(HOME, "skills");
    const created = [];
    try {
      t.deepEq(parseSkillArgs('install "Rédacteur de documentation" alpha'), ["install", "Rédacteur de documentation", "alpha"]);
      t.deepEq(parseSkillArgs("import /tmp/Mon\\ Plugin.md"), ["import", "/tmp/Mon Plugin.md"], "espace échappé par un antislash");
      t.deepEq(parseSkillArgs("import /tmp/Mon Plugin.md"), ["import", "/tmp/Mon", "Plugin.md"], "chemin non échappé découpé");
      t.deepEq(parseSkillArgs("import C:\\Users\\moi\\mon-plugin.md"), ["import", "C:\\Users\\moi\\mon-plugin.md"], "antislashs Windows conservés");
      t.deepEq(parseSkillArgs("import /tmp/O'Connor.md"), ["import", "/tmp/O'Connor.md"], "apostrophe dans un chemin");
      skillsSetActive([]);
      fs.mkdirSync(skillsDir, { recursive: true });
      const logs = [];
      let modal = null;
      const screen = {
        busy: false,
        sys(text) { logs.push(String(text)); },
        render() {},
        openModal(title, items, cb) { modal = { title, items, cb }; },
      };
      const mk = (id, name, desc) => { const s = skillWrite(id, "# " + name + "\n> " + desc + "\nCorps.", skillsDir); created.push(s.file); return s; };
      mk("alpha", "Plugin Alpha", "Premier");
      mk("beta", "Plugin Bêta", "Second");
      await handleSkillsCommand(screen, "list");
      t.ok(logs.some((l) => l.includes("○ alpha — Plugin Alpha")), "liste : inactif");
      logs.length = 0;
      await handleSkillsCommand(screen, "on alpha");
      t.ok(skillsIsActive("alpha"), "/skills on active");
      t.ok(logs.some((l) => l.includes("Plugin activé : alpha")), "message d'activation");
      await handleSkillsCommand(screen, "off");
      t.deepEq(skillsActiveIds(), [], "off sans argument coupe tout");
      await handleSkillsCommand(screen, "on alpha beta");
      t.deepEq(skillsActiveIds(), ["alpha", "beta"], "plusieurs plugins actifs");
      await handleSkillsCommand(screen, "");
      t.ok(modal && modal.title.startsWith("Plugins"), "panneau ouvert");
      t.ok(modal.items.some((it) => it.value === "toggle:alpha" && it.label.startsWith("●")), "alpha marqué actif");
      t.ok(modal.items.some((it) => it.value === "__catalog"), "entrée catalogue");
      t.ok(modal.items.some((it) => it.value === "__own"), "entrée mon plugin .md");
      t.ok(modal.items.some((it) => it.value === "__site"), "entrée site");
      await modal.cb("toggle:alpha");
      t.ok(!skillsIsActive("alpha"), "panneau : alpha désactivé");
      t.ok(modal && modal.items.some((it) => it.value === "toggle:alpha" && it.label.startsWith("○")), "panneau rouvert avec alpha inactif");
      await modal.cb("toggle:beta");
      t.ok(!skillsIsActive("beta"), "panneau : beta désactivé");
      await modal.cb("__own");
      t.ok(modal && modal.title.includes("Mon plugin"), "menu mon plugin ouvert");
      t.ok(modal.items.some((it) => it.value === "own:file") && modal.items.some((it) => it.value === "own:link"), "choix fichier ou lien .md");
      logs.length = 0;
      await modal.cb("own:file");
      t.ok(logs.some((l) => l.includes("fichier .md")), "aide import de fichier");
      logs.length = 0;
      await modal.cb("own:link");
      t.ok(logs.some((l) => l.toLowerCase().includes("lien") && l.includes(".md")), "aide lien .md");
      logs.length = 0;
      await handleSkillsCommand(screen, "remove alpha");
      t.ok(logs.some((l) => l.includes("Plugin supprimé : alpha")), "message de suppression");
      t.eq(fs.existsSync(path.join(skillsDir, "alpha.md")), false, "fichier supprimé");
      t.mockFetch((url) => {
        if (url.startsWith(SKILLS_SITE + "/catalog.json")) return jsonResponse({ plugins: [{ id: "espace", name: "Plugin Espace", file: "espace.md" }] });
        if (url.startsWith(SKILLS_SITE + "/espace.md")) return textResponse("# Plugin Espace\n> Installé par nom\nCorps.");
        return new Response("non", { status: 404 });
      });
      logs.length = 0;
      await handleSkillsCommand(screen, 'install "Plugin Espace"');
      t.ok(skillsIsActive("espace"), "installé par nom entre guillemets");
      t.ok(logs.some((l) => l.includes("Plugin installé et activé : espace")), "message d'installation");
      const espace = path.join(skillsDir, "espace.md");
      t.eq(fs.existsSync(espace), true, "fichier installé");
      created.push(espace);
      logs.length = 0;
      await handleSkillsCommand(screen, "remove absent-espace");
      t.ok(logs.some((l) => l.includes("Plugin non installé : absent-espace")), "retrait inconnu signalé");
      const localMd = path.join(HOME, "mon-plugin.md");
      fs.writeFileSync(localMd, "# Mon Plugin\n> Local\nContenu local.");
      logs.length = 0;
      await handleSkillsCommand(screen, 'import "' + localMd + '"');
      t.ok(skillsIsActive("mon-plugin"), "/skills import installe et active un fichier .md local");
      t.ok(logs.some((l) => l.includes("Plugin installé et activé : mon-plugin")), "message d'import local");
      const imported = path.join(skillsDir, "mon-plugin.md");
      t.eq(fs.existsSync(imported), true, "fichier local copié dans les plugins");
      created.push(imported);
      logs.length = 0;
      await handleSkillsCommand(screen, 'import "' + localMd + '"');
      t.ok(logs.some((l) => l.includes("Plugin remplacé et activé : mon-plugin")), "réimport du même fichier : remplacement signalé");
      try { fs.unlinkSync(localMd); } catch { /* ignore */ }
      const spacedMd = path.join(HOME, "Mon Plugin Espace.md");
      fs.writeFileSync(spacedMd, "# Mon Plugin Espace\n> Avec espaces\nCorps.");
      logs.length = 0;
      await handleSkillsCommand(screen, "import " + spacedMd);
      t.ok(skillsIsActive("mon-plugin-espace"), "chemin non échappé avec espaces importé");
      const spacedDest = path.join(skillsDir, "mon-plugin-espace.md");
      t.eq(fs.existsSync(spacedDest), true, "fichier avec espaces copié");
      created.push(spacedDest);
      try { fs.unlinkSync(spacedMd); } catch { /* ignore */ }
      logs.length = 0;
      await handleSkillsCommand(screen, "import");
      t.ok(logs.some((l) => l.includes("Usage : /skills import")), "import sans chemin : usage");
      logs.length = 0;
      await handleSkillsCommand(screen, "create");
      t.ok(modal && modal.title.includes("Mon plugin"), "/skills create ouvre le menu fichier/lien");
    } finally {
      for (const f of created) { try { fs.unlinkSync(f); } catch { /* ignore */ } }
      restoreCfg(saved);
    }
  });

  test("la commande /skills est déclarée avec ses sous-commandes", (t) => {
    const c = COMMANDS.find((x) => x.name === "/skills");
    t.ok(c, "/skills existe");
    t.deepEq(c.values, ["list", "install", "import", "create", "on", "off", "remove", "catalog", "web"]);
    const legacy = COMMANDS.find((x) => x.name === "/skill");
    t.ok(legacy, "ancien /skill conservé");
    t.includes(AURACODE_ABOUT, "https://ai.vth-mc.fr/auracode/skills", "Aura connaît le catalogue");
  });
});

// =====================================================================
// 8. Version, bundle et CI
// =====================================================================
group("version, bundle et CI", () => {
  test("la version de package.json est valide et injectée dans les prompts", (t) => {
    t.match(pkg.version, /^\d+(\.\d+)+$/, "version numérique pointée");
    t.eq(PKG.version, pkg.version, "PKG.version = package.json");
    t.includes(autoaiSystemPrompt("français"), "AuraCode (version " + pkg.version + ")");
    t.includes(SYSTEM, "AuraCode (version " + pkg.version + ")");
  });

  test("les User-Agent utilisent la version courante", (t) => {
    const src = readSrc("shared.js");
    t.notMatch(src, /AuraCode\/1\.4/, "plus de version figée");
    t.eq((src.match(/AuraCode\/\$\{PKG\.version\}/g) || []).length, 3, "3 User-Agent dynamiques");
  });

  test("le bundle est identique à la sortie de scripts/bundle.js", (t) => {
    const { build } = require(path.join(REPO, "scripts", "bundle.js"));
    const expected = build();
    // Normalise un éventuel checkout Windows en CRLF avant de comparer au bundle canonique (LF).
    const bundle = fs.readFileSync(path.join(ROOT, "bin", "auracode.js"), "utf8").replace(/\r\n/g, "\n");
    t.eq(bundle.length, expected.length, "taille identique à scripts/bundle.js");
    if (bundle !== expected) {
      let i = 0;
      while (i < bundle.length && bundle[i] === expected[i]) i++;
      t.fail("bundle désynchronisé avec les sources (relance `node scripts/bundle.js`) — premier écart à l'octet " + i);
    }
    t.ok(bundle === expected, "bundle à jour avec les sources");
    t.includes(bundle, `const PKG = { version: "${pkg.version}" };`, "version du bundle");
    t.includes(bundle, `version: "${pkg.version}"`, "format attendu par build-exe.js");
  });

  test("le binaire répond à --version et --help", (t) => {
    const bin = path.join(ROOT, "bin", "auracode.js");
    const env = { ...process.env, HOME: FAKE_HOME, USERPROFILE: FAKE_HOME };
    const version = execFileSync(process.execPath, [bin, "--version"], { encoding: "utf8", env }).trim();
    t.match(version, new RegExp("^" + escapeRe(pkg.version) + " \\(build [0-9a-f]{8}\\)$"), "--version");
    const help = execFileSync(process.execPath, [bin, "--help"], { encoding: "utf8", env });
    t.includes(help, "AuraCode v" + pkg.version);
    t.includes(help, "AutoAI");
    t.includes(help, "produit de VTH AI");
    t.includes(help, AUTOAI_PRODUCT);
    t.includes(help, AUTOAI_VENDOR);
  });

  test("les workflows CI lancent le harnais", (t) => {
    const release = fs.readFileSync(path.join(REPO, ".github", "workflows", "release-exe.yml"), "utf8");
    t.includes(release, "node cli/test-aura.js", "release-exe.yml lance les tests");
    t.ok(release.indexOf("node cli/test-aura.js") < release.indexOf("node scripts/build-exe.js"), "tests avant le build");
    const publish = fs.readFileSync(path.join(REPO, ".github", "workflows", "publish.yml"), "utf8");
    t.includes(publish, "node test-aura.js", "publish.yml lance les tests");
  });
});

// ---------- Lancement ----------
harness.run().catch((e) => {
  console.error("Erreur du harnais :", e);
  process.exitCode = 1;
});
