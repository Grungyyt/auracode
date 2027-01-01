// cli/src/backend.js — API, agent, outils, auth, sessions, update.
// Bundlé : symboles partagés fournis par shared.js (même portée finale).

// ---------- AutoAI — produit de VTH AI ----------
// VTH AI est down : AuraCode utilise AutoAI, l'API IA de VTH AI (compatible OpenAI).
const AUTOAI_PRODUCT = "AutoAI";
const AUTOAI_VENDOR = "VTH AI";
const AUTOAI_REASON = "VTH AI est down";
const AUTOAI_BASE = (process.env.AUTOAI_API_URL || process.env.AURA_API || "https://autoai.vth-game.fun/v1").replace(/\/+$/, "");
const AUTOAI_ORIGIN = AUTOAI_BASE.replace(/\/v1$/, "");
const AUTOAI_DEFAULT_MODEL = "prumagpt-5.6";
const AUTOAI_MODELS = [
  { id: "prumagpt-5.6", label: "PrumaGPT 5.6 (PrumaGPT)" },
  { id: "poolside]laguna-xs-2.1", label: "Laguna XS 2.1 (Nvidia)" },
];
const AUTOAI_ALIASES = {
  "aura-1.1": "prumagpt-5.6",
  "aura-1.1-code": "prumagpt-5.6",
  "aura-1.3": "prumagpt-5.6",
  "aura-2": "prumagpt-5.6",
};
const AUTOAI_SERVICE_KEY = String(process.env.AUTOAI_API_KEY || "").trim() || "autoai-svc-95679e0db00a9fb45e4d6934ac9be6fd9223299c4ce6737b";
const API = AUTOAI_BASE;
// Identité commune à tous les modèles : l'IA s'appelle Aura.
const AURA_NAME = "Aura";
const AURA_IDENTITY = `Ton nom est ${AURA_NAME} (l'IA d'AuraCode). Si on te demande qui tu es ou comment tu t'appelles, réponds ${AURA_NAME}.`;
// Ce que l'IA doit savoir d'AuraCode (présentation, créateur, moteur, capacités).
const AURACODE_ABOUT = `AuraCode (version ${PKG.version}) est un assistant IA en terminal créé par VTH Group, qui pilote le PC de l'utilisateur. ${AURA_NAME} est l'IA d'AuraCode ; présente-toi toujours comme ${AURA_NAME}, sans nom de modèle technique. AuraCode est propulsé par ${AUTOAI_PRODUCT}, un produit de ${AUTOAI_VENDOR} (aucun compte VTH requis). Il fonctionne sur Windows (.exe) ou avec npm, avec une interface plein écran dans le terminal. Il sait lire, écrire, lister et chercher des fichiers, exécuter des commandes shell, ouvrir des fichiers et donner les infos du PC ; par défaut, écrire, exécuter ou ouvrir demande confirmation (sauf règle /auto). Commandes utiles : /help, /new, /effort, /queue, /update ; en réponse directe : auracode "question". Si on te demande ce qu'est AuraCode, qui l'a créé ou ce qu'il sait faire, réponds avec ces informations sans inventer.`;
const autoaiSystemPrompt = (lang) => `${AURA_IDENTITY} ${AURACODE_ABOUT} Tu es un assistant utile et concis. Réponds en ${lang}.`;
const autoaiModel = (m) => AUTOAI_ALIASES[m] || String(m || "").trim() || AUTOAI_DEFAULT_MODEL;
const autoaiInfoLines = () => [
  `API Actuelle : ${AUTOAI_PRODUCT}`,
  `reason : ${AUTOAI_REASON}`,
  `${AUTOAI_PRODUCT} est un produit de ${AUTOAI_VENDOR}`,
];
// Vérifie qu'AutoAI répond ET que la clé est acceptée (GET /models avec Bearer).
const autoaiHealth = async (timeout = 6000) => {
  try {
    const r = await fetch(API + "/models", {
      signal: AbortSignal.timeout(timeout),
      headers: { "User-Agent": "AuraCode", Authorization: "Bearer " + getKey() },
    });
    const d = await r.json().catch(() => ({}));
    return r.ok && Array.isArray(d.data);
  } catch { return false; }
};
// Garde le modèle recommandé (défaut) en premier, quel que soit l'ordre du serveur.
const orderAutoaiModels = (list) => {
  const pref = AUTOAI_MODELS.map((m) => m.id);
  return (list || []).slice().sort((a, b) => {
    const ia = pref.indexOf(a.id), ib = pref.indexOf(b.id);
    return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib);
  });
};
async function autoaiModels(key) {
  try {
    const r = await fetch(API + "/models", {
      headers: { "User-Agent": "AuraCode", Authorization: "Bearer " + String(key || getKey()).trim() },
      signal: AbortSignal.timeout(8000),
    });
    const d = await r.json().catch(() => ({}));
    if (r.ok && Array.isArray(d.data)) return orderAutoaiModels(d.data.map((m) => ({ id: m.id, name: m.label || m.id })));
  } catch { /* liste locale de secours */ }
  return AUTOAI_MODELS.map((m) => ({ id: m.id, name: m.label }));
}
// ---------- Authentification AutoAI (produit de VTH AI) ----------
// AutoAI utilise une clé de service (intégrée par défaut, surchargeable via AUTOAI_API_KEY).
// Plus aucun OAuth VTH : VTH AI est down et l'ancien échange /api/auth/* ne répond plus.
// IMPORTANT : garder synchronisé avec cli/package.json (vérifié par scripts/build-exe.js)
const getKey = () => (AUTOAI_SERVICE_KEY || "").trim();

// Nettoyage des anciens tokens VTH (versions précédentes) au démarrage.
function purgeStoredSecrets() {
  let wiped = false;
  try {
    const cfg = loadJson(CONFIG_FILE, {});
    if (cfg.apiKey) { delete cfg.apiKey; saveJson(CONFIG_FILE, cfg); wiped = true; }
  } catch { /* ignore */ }
  try {
    const legacy = path.join(HOME, "vth.json");
    if (fs.existsSync(legacy)) { fs.unlinkSync(legacy); wiped = true; }
  } catch { /* ignore */ }
  if (wiped) console.log("Anciens tokens locaux supprimés (AutoAI utilise sa clé de service).");
}

// Dossier d'installation à désinstaller (jamais le dossier projet courant).
async function checkUpdate() {
  // Retourne la version distante SEULEMENT si strictement plus récente (semver),
  // null si à jour ou en avance (dev), undefined si vérification impossible.
  // Deux sources en parallèle : la release GitHub (pas de cache CDN) et le
  // package.json de main (cache 5 min → cache-buster + Cache-Control: no-cache).
  const valid = (v) => typeof v === "string" && /^\d+(\.\d+)+$/.test(v.trim());
  const get = async (url, headers) => {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 4000);
    try { return await fetch(url, { signal: ctrl.signal, headers }); }
    finally { clearTimeout(t); }
  };
  const parse = async (p, pick) => { try { return pick(await p); } catch { return ""; } };
  try {
    const fromRelease = parse(get("https://api.github.com/Grungyyt/auracode/releases/latest", {
      "User-Agent": "auracode", "Accept": "application/vnd.github+json", "Cache-Control": "no-cache",
    }), async (r) => (r.ok ? String((await r.json()).tag_name || "").replace(/^v/i, "").trim() : ""));
    const fromRaw = parse(get("https://raw.githubusercontent.com/Grungyyt/auracode/main/cli/package.json?t=" + Date.now(), {
      "User-Agent": "auracode", "Cache-Control": "no-cache",
    }), async (r) => (r.ok ? String((await r.json()).version || "").trim() : ""));
    const [a, b] = await Promise.all([fromRelease, fromRaw]);
    // La release GitHub fait foi (pas de cache CDN) ; raw ne sert que de secours
    // (API GitHub en échec) pour ne pas annoncer une version sans .exe disponible.
    const latest = valid(a) ? a : (valid(b) ? b : "");
    if (!latest) return undefined;
    if (cmpVer(latest, PKG.version) > 0) return latest;
    return null;
  } catch { return undefined; }
}

// Mise à jour : mode .exe via releases GitHub, mode script via fichiers du repo.
async function selfUpdate(quiet = false) {
  const lines = [];
  const say = (t) => { lines.push(t); if (!quiet) console.log(t); };
  const done = () => lines.join("\n");
  const isExe = process.platform === "win32" && /auracode\.exe$/i.test(process.execPath);
  if (isExe) {
    say("Recherche de mise à jour...");
    let rel;
    try {
      const r = await fetch("https://api.github.com/Grungyyt/auracode/releases/latest", {
        headers: { "User-Agent": "auracode", "Cache-Control": "no-cache" },
      });
      if (!r.ok) throw new Error("HTTP " + r.status);
      rel = await r.json();
    } catch (e) {
      say("Impossible de contacter GitHub (" + e.message + ").");
      return done();
    }
    const latest = (rel.tag_name || "").replace(/^v/, "");
    if (!latest) {
      say("Aucune release GitHub pour l'instant : réinstalle avec install.ps1 (mode script, toujours à jour).");
      return done();
    }
    if (cmpVer(latest, PKG.version) <= 0) {
      say("Déjà à jour (" + PKG.version + ").");
      return done();
    }
    const asset = (rel.assets || []).find((a) => /auracode.*\.exe$/i.test(a.name));
    if (!asset) { say("Aucun .exe dans la release " + rel.tag_name); return done(); }
    const exePath = process.execPath;
    const tmp = exePath + ".new";
    say("Téléchargement " + latest + "...");
    const dl = await fetch(asset.browser_download_url, { headers: { "User-Agent": "auracode" } });
    fs.writeFileSync(tmp, Buffer.from(await dl.arrayBuffer()));
    const ps = [
      "$p='" + exePath + "'; $n='" + tmp + "'; $i=0;",
      "while ((Test-Path $p) -and ($i -lt 120)) { try { Move-Item -Force $n $p; break } catch { Start-Sleep -Milliseconds 500 }; $i++ }",
      "Start-Process $p;",
    ].join(" ");
    const { spawn } = require("child_process");
    spawn("powershell", ["-NoProfile", "-WindowStyle", "Hidden", "-Command", ps], {
      detached: true, stdio: "ignore",
    }).unref();
    say("Mise à jour installée, redémarrage...");
    setTimeout(() => process.exit(0), 600);
    return done();
  }
  // Mode script (install.ps1 / npm link) : re-télécharge les fichiers du repo.
  // Garde anti-downgrade : ne JAMAIS écraser par une version égale ou plus ancienne
  // (protège le dossier de dev si update est lancé depuis le repo).
  say("Mise à jour depuis GitHub...");
  try {
    const base = "https://raw.githubusercontent.com/Grungyyt/auracode/main";
    const head = { "User-Agent": "auracode", "Cache-Control": "no-cache" };
    const sep = (u) => u + (u.includes("?") ? "&" : "?") + "t=" + Date.now();
    const rpRes = await fetch(sep(base + "/cli/package.json"), { headers: head });
    if (!rpRes.ok) throw new Error("HTTP " + rpRes.status);
    const rp = await rpRes.json();
    if (!rp.version || cmpVer(rp.version, PKG.version) <= 0) {
      say("Déjà à jour (" + PKG.version + ").");
      return done();
    }
    const jsRes = await fetch(sep(base + "/cli/bin/auracode.js"), { headers: head });
    if (!jsRes.ok) throw new Error("HTTP " + jsRes.status);
    const js = await jsRes.text();
    if (!js.includes("AuraCode")) throw new Error("Téléchargement invalide.");
    const dir = path.dirname(__filename);
    const rootDir = path.join(dir, "..");
    fs.writeFileSync(path.join(rootDir, "package.json"), JSON.stringify(rp, null, 2));
    fs.writeFileSync(__filename, js);
    say("Mis à jour vers " + rp.version + ". Quitte (Ctrl+C) et relance auracode.");
  } catch (e) {
    say("Échec : " + e.message);
  }
  return done();
}

// Historique local des conversations (AutoAI est sans état : la mémoire vit ici).
const CHAT_HISTORY_FILE = path.join(HOME, "chat-history.json");
// Conversations affichées dans l'interface : sauvegardées sur le PC pour être reprises après fermeture.
const CONVERSATIONS_FILE = path.join(HOME, "conversations.json");
const CONV_MAX = 40;
const CONV_MAX_MSGS = 200;
const CONV_MAX_CHARS = 240000;
const localChatLoad = (sid) => {
  try {
    const all = loadJson(CHAT_HISTORY_FILE, {});
    const arr = all[String(sid || "local")];
    return Array.isArray(arr)
      ? arr.slice(-24).map((m) => ({ role: m.role === "assistant" ? "assistant" : "user", content: String(m.content || "").slice(0, 4000) })).filter((m) => m.content)
      : [];
  } catch { return []; }
};
const localChatSave = (sid, msgs) => {
  try {
    const all = loadJson(CHAT_HISTORY_FILE, {});
    all[String(sid || "local")] = (msgs || []).slice(-24).map((m) => ({ role: m.role === "assistant" ? "assistant" : "user", content: String(m.content || "").slice(0, 4000) }));
    const keys = Object.keys(all);
    for (const k of keys.slice(0, Math.max(0, keys.length - 40))) delete all[k];
    saveJson(CHAT_HISTORY_FILE, all);
  } catch { /* ignore */ }
};
const localChatClear = (sid) => {
  try {
    const all = loadJson(CHAT_HISTORY_FILE, {});
    const key = String(sid || "local");
    if (all && Object.prototype.hasOwnProperty.call(all, key)) { delete all[key]; saveJson(CHAT_HISTORY_FILE, all); }
  } catch { /* ignore */ }
};
// Lecture tolérante du fichier des conversations : sauvegarde le fichier abîmé avant réparation.
function conversationStore() {
  let raw = "";
  try { raw = fs.readFileSync(CONVERSATIONS_FILE, "utf8"); } catch { return {}; }
  try {
    const obj = JSON.parse(raw);
    if (obj && typeof obj === "object" && !Array.isArray(obj)) return obj;
  } catch { /* JSON invalide */ }
  if (raw.trim()) {
    try {
      const bak = CONVERSATIONS_FILE + ".corrupt";
      if (!fs.existsSync(bak)) fs.writeFileSync(bak, raw);
    } catch { /* ignore */ }
  }
  return {};
}
// Instantané sérialisable des messages affichés (texte complet, rôles utiles, limites de taille).
function conversationSnapshot(messages) {
  const arr = Array.isArray(messages) ? messages : [];
  const out = [];
  let total = 0;
  for (let i = arr.length - 1; i >= 0 && out.length < CONV_MAX_MSGS; i--) {
    const m = arr[i];
    if (!m || typeof m !== "object") continue;
    let item = null;
    if (m.role === "user") {
      const text = String(m.text || "").slice(0, 8000);
      if (text.trim()) item = { role: "user", text, time: String(m.time || "") };
    } else if (m.role === "assistant") {
      const text = String(m.full != null ? m.full : (m.text || "")).slice(0, 20000);
      if (text.trim()) {
        const meta = m.meta && typeof m.meta === "object" ? { ms: Number(m.meta.ms) || 0, tok: Number(m.meta.tok) || 0 } : null;
        item = { role: "assistant", text, time: String(m.time || ""), meta };
      }
    } else if (m.role === "tool") {
      const ms = m.ms == null || m.ms === "" ? null : Number(m.ms);
      item = {
        role: "tool", name: String(m.name || "").slice(0, 80), ok: !!m.ok,
        ms: Number.isFinite(ms) ? ms : null,
        output: String(m.output || "").slice(0, 2000), time: String(m.time || ""),
      };
    }
    if (!item) continue;
    const size = (item.text || item.output || "").length + (item.name || "").length + 64;
    if (out.length && total + size > CONV_MAX_CHARS) break;
    out.push(item);
    total += size;
  }
  return out.reverse();
}
// Anciennes conversations (chat-history.json sans affichage) : reconstruit un historique lisible.
function conversationFromChatHistory(msgs) {
  const out = [];
  for (const m of Array.isArray(msgs) ? msgs : []) {
    if (!m || typeof m !== "object") continue;
    const role = m.role === "assistant" ? "assistant" : "user";
    let text = String(m.content || "").trim();
    if (!text) continue;
    if (role === "user" && /^(Résultat de |NON\. Tu as accès|Ta réponse précédente était vide)/.test(text)) continue;
    text = text.replace(/<tool\s+name="[^"]+">[\s\S]*?<\/tool>/g, "").trim();
    if (!text) continue;
    if (text.length > 8000) text = text.slice(0, 8000);
    out.push(role === "assistant" ? { role: "assistant", text, full: text, time: "", meta: null } : { role: "user", text, time: "" });
  }
  return out.slice(-24);
}
function normalizeConversationMessages(list) {
  const out = [];
  for (const m of Array.isArray(list) ? list : []) {
    if (!m || typeof m !== "object") continue;
    if (m.role === "user") {
      const text = String(m.text || "").slice(0, 8000);
      if (text.trim()) out.push({ role: "user", text, time: String(m.time || "") });
    } else if (m.role === "assistant") {
      const text = String(m.text || "").slice(0, 20000);
      if (!text.trim()) continue;
      const meta = m.meta && typeof m.meta === "object" ? { ms: Number(m.meta.ms) || 0, tok: Number(m.meta.tok) || 0 } : null;
      out.push({ role: "assistant", text, full: text, time: String(m.time || ""), meta });
    } else if (m.role === "tool") {
      const ms = m.ms == null ? null : Number(m.ms);
      out.push({ role: "tool", name: String(m.name || "").slice(0, 80), ok: !!m.ok, ms: Number.isFinite(ms) ? ms : null, output: String(m.output || "").slice(0, 2000), time: String(m.time || "") });
    }
  }
  return out.slice(-CONV_MAX_MSGS);
}
function localConversationLoad(sid) {
  const id = String(sid || "").trim();
  if (!id) return [];
  const all = conversationStore();
  const entry = all[id] && typeof all[id] === "object" ? all[id] : null;
  if (entry) return normalizeConversationMessages(entry.messages);
  try { return conversationFromChatHistory(localChatLoad(id)); } catch { return []; }
}
function localConversationSave(sid, messages, meta = {}) {
  const id = String(sid || "").trim();
  if (!id) return false;
  const clean = conversationSnapshot(messages);
  try {
    const all = conversationStore();
    const prev = all[id] && typeof all[id] === "object" ? all[id] : null;
    if (!clean.length && !prev) return false;
    const firstUser = clean.find((m) => m.role === "user");
    const rawTitle = String(meta.title || (prev && typeof prev.title === "string" && prev.title) || (firstUser && firstUser.text) || "Conversation").replace(/\s+/g, " ").trim();
    const title = rawTitle.length > 60 ? rawTitle.slice(0, 59).trimEnd() + "…" : (rawTitle || "Conversation");
    const prevModel = prev && typeof prev.model === "string" ? prev.model : null;
    all[id] = {
      id, title, updatedAt: Date.now(),
      cwd: String(meta.cwd || (prev && prev.cwd) || process.cwd()),
      model: typeof meta.model === "string" ? meta.model : prevModel,
      messages: clean,
    };
    const keys = Object.keys(all).sort((a, b) => (Number(all[a] && all[a].updatedAt) || 0) - (Number(all[b] && all[b].updatedAt) || 0));
    while (keys.length > CONV_MAX) delete all[keys.shift()];
    saveJson(CONVERSATIONS_FILE, all);
    return true;
  } catch { return false; }
}
function localConversationClear(sid) {
  const id = String(sid || "").trim();
  if (!id) return false;
  const all = conversationStore();
  const prev = all[id] && typeof all[id] === "object" ? all[id] : null;
  // Conversation neuve et vide : rien à enregistrer (ne pas créer d'entrée fantôme dans /conv).
  let hadHistory = false;
  try { hadHistory = localChatLoad(id).length > 0; } catch { /* ignore */ }
  if (!prev && !hadHistory) return false;
  try {
    all[id] = {
      id, title: prev && typeof prev.title === "string" && prev.title ? prev.title : "Conversation", updatedAt: Date.now(),
      cwd: String((prev && prev.cwd) || process.cwd()), model: prev && typeof prev.model === "string" ? prev.model : null, messages: [],
    };
    saveJson(CONVERSATIONS_FILE, all);
    return true;
  } catch { return false; }
}
function localSessions() {
  const map = sessionFile();
  const chatsRaw = loadJson(CHAT_HISTORY_FILE, {});
  const chats = chatsRaw && typeof chatsRaw === "object" && !Array.isArray(chatsRaw) ? chatsRaw : {};
  const convs = conversationStore();
  const seen = new Map();
  const add = (id, info) => {
    if (!id) return;
    const cur = seen.get(id);
    if (!cur) { seen.set(id, { session_id: String(id), model: null, usage_percent: 0, messages_used: 0, title: "conversation", updatedAt: 0, ...info }); return; }
    Object.assign(cur, info);
  };
  for (const cwd of Object.keys(map)) add(map[cwd], { title: path.basename(cwd) || cwd, updatedAt: 0 });
  for (const id of Object.keys(chats)) add(id, { title: "conversation", updatedAt: 0, messages_used: Math.ceil(localChatLoad(id).length / 2) });
  for (const id of Object.keys(convs)) {
    const c = convs[id] && typeof convs[id] === "object" ? convs[id] : {};
    const msgs = Array.isArray(c.messages) ? c.messages : [];
    const turns = msgs.filter((m) => m && (m.role === "user" || m.role === "assistant")).length;
    add(id, {
      title: typeof c.title === "string" && c.title.trim() ? c.title.trim() : "conversation",
      model: typeof c.model === "string" ? c.model : null,
      updatedAt: Number(c.updatedAt) || 0,
      messages_used: Math.ceil(turns / 2),
    });
  }
  return [...seen.values()]
    .sort((a, b) => (a.updatedAt - b.updatedAt) || String(a.session_id).localeCompare(String(b.session_id)))
    .map((s) => ({ session_id: s.session_id, model: s.model || null, usage_percent: 0, messages_used: s.messages_used || 0, title: s.title || "conversation" }));
}
// Tronque sans casser le prompt système (premier message).
function trimChatMessages(msgs, maxMsgs = 26, maxChars = 14000) {
  if (!Array.isArray(msgs) || msgs.length <= 1) return msgs || [];
  const sys = msgs[0] && msgs[0].role === "system" ? [msgs[0]] : [];
  const rest = (sys.length ? msgs.slice(1) : msgs.slice()).slice(-maxMsgs);
  while (rest.length > 1 && JSON.stringify(sys.concat(rest)).length > maxChars) rest.shift();
  return sys.concat(rest);
}
// Appel AutoAI (compatible OpenAI) : /chat/completions.
// Trace texte d'un appel d'outil (historique local + écho dans la conversation).
const serializeTool = (name, args) => `<tool name="${name}">${JSON.stringify(args || {})}</tool>`;
async function autoaiChat(body, key, signal) {
  const b = body || {};
  const sid = b.session_id || getSessionId() || "local";
  let model = autoaiModel(b.model);
  const hasHistory = Array.isArray(b.history) && b.history.length > 0;
  const remember = !!b.remember;
  const prior = remember && !hasHistory ? localChatLoad(sid) : [];
  let messages = hasHistory
    ? b.history
      .map((h) => ({ role: h && (h.role === "system" || h.role === "assistant") ? h.role : "user", content: String((h && (h.content ?? h.text)) || "") }))
      .filter((m) => m.content)
    : prior.slice();
  const lang = b.lang === "en" ? "English" : "français";
  if (!messages.some((m) => m.role === "system")) {
    messages.unshift({ role: "system", content: autoaiSystemPrompt(lang) });
  }
  if (b.message) messages.push({ role: "user", content: String(b.message) });
  messages = trimChatMessages(messages);
  const send = async (m) => {
    const r = await fetch(API + "/chat/completions", {
      method: "POST",
      headers: { "User-Agent": "AuraCode", "Content-Type": "application/json", Authorization: "Bearer " + String(key || getKey()).trim() },
      body: JSON.stringify({ model: m, messages }),
      ...(signal ? { signal } : {}),
    });
    const d = await r.json().catch(() => ({}));
    return { r, d };
  };
  let attempt = await send(model);
  let usedModel = model;
  // Si le modèle demandé n'est plus autorisé (pool AutoAI qui change), on bascule sur un modèle dispo.
  if (!attempt.r.ok && (attempt.r.status === 403 || attempt.r.status === 404)) {
    const m0 = String((attempt.d && attempt.d.error && attempt.d.error.message) || "");
    if (/mod[eè]le|model/i.test(m0)) {
      const alt = (await autoaiModels(key)).map((x) => x.id).find((id) => id && id !== model);
      if (alt) { model = alt; usedModel = alt; attempt = await send(model); }
    }
  }
  const res = attempt.r;
  const data = attempt.d || {};
  if (!res.ok) {
    const e = data && data.error && typeof data.error === "object" ? data.error : {};
    const err = new Error(e.message || (typeof data.error === "string" ? data.error : "HTTP " + res.status));
    err.status = res.status;
    err.data = e;
    throw err;
  }
  const choice = (Array.isArray(data.choices) && data.choices[0]) || {};
  const msg = choice.message || {};
  const reply = String(msg.content || "").trim();
  // AutoAI peut répondre avec un bloc texte <tool name="...">...</tool> OU avec le
  // format OpenAI `tool_calls` (content null) : on normalise les deux.
  const rawCalls = Array.isArray(msg.tool_calls) ? msg.tool_calls : (msg.function_call ? [{ function: msg.function_call }] : []);
  const toolCalls = rawCalls.map((tc) => {
    const fn = (tc && tc.function) || {};
    const name = String(fn.name || "").trim();
    let args = fn.arguments;
    if (typeof args === "string") { try { args = JSON.parse(args); } catch { args = {}; } }
    if (!args || typeof args !== "object" || Array.isArray(args)) args = {};
    return name ? { name, args } : null;
  }).filter(Boolean);
  // Sans texte final, on garde une trace lisible de l'appel pour l'historique local.
  const storedReply = reply || toolCalls.map((t) => serializeTool(t.name, t.args)).join("\n");
  const u = data.usage || {};
  if (remember) localChatSave(sid, prior.concat([{ role: "user", content: String(b.message || "") }, { role: "assistant", content: storedReply }]));
  return {
    reply,
    tool_calls: toolCalls,
    session_id: sid,
    model: data.model || usedModel,
    usage: { prompt_tokens: u.prompt_tokens || 0, completion_tokens: u.completion_tokens || 0, total_tokens: u.total_tokens || 0 },
  };
}
// Routeur unique : garde les appels /api/* du CLI et les traduit pour AutoAI.
async function api(pathname, body, key, method = "POST", signal = undefined) {
  const k = String(key || getKey() || "").trim();
  if (pathname === "/api/chat") return autoaiChat(body, k, signal);
  if (pathname === "/api/sessions") {
    if (method === "GET") return { sessions: localSessions() };
    const id = crypto.randomBytes(8).toString("hex");
    setSessionId(id);
    return { session_id: id };
  }
  if (pathname === "/api/me") {
    return { user_id: "local", sessions: localSessions().length, messages_used: 0, is_admin: false, mode: "local", provider: AUTOAI_PRODUCT };
  }
  if (String(pathname).startsWith("/api/quota/")) {
    return { tokens_remaining: 0, token_limit: 0, usage_percent: 0, unlimited: true, provider: AUTOAI_PRODUCT };
  }
  if (pathname === "/api/models") {
    return { models: await autoaiModels(k) };
  }
  if (pathname === "/api/image") {
    const err = new Error("La génération d'images n'est pas disponible avec AutoAI.");
    err.status = 501;
    throw err;
  }
  if (pathname === "/api/admin/stats") {
    const err = new Error("Indisponible avec AutoAI : aucun compte admin VTH.");
    err.status = 403;
    throw err;
  }
  const err = new Error("Route inconnue : " + pathname);
  err.status = 404;
  throw err;
}

function sessionFile() { return loadJson(SESSIONS_FILE, {}); }
function getSessionId() { return sessionFile()[process.cwd()] || null; }
function setSessionId(id) {
  const m = sessionFile(); m[process.cwd()] = id; saveJson(SESSIONS_FILE, m);
}
async function newSession(key, model) {
  const s = await api("/api/sessions", { model }, key);
  setSessionId(s.session_id);
  return s.session_id;
}

// ---------- Outils locaux (le PC) ----------
// Accès complet au PC : résout le chemin (relatif au projet ou absolu).
// Les écritures / exécutions demandent toujours confirmation (ui.confirm).
function inside(p) {
  return path.resolve(process.cwd(), p);
}
// ---------- Checkpoints : sauvegardes locales avant chaque écriture (/rewind) ----------
const BACKUP_ROOT = path.join(HOME, "backups");
const SKILLS_DIR = path.join(HOME, "skills");
function backupList(root) {
  // [{n, file, rel, path, time, session, existed, content}] du plus récent au plus ancien.
  const out = [];
  try {
    const base = root || BACKUP_ROOT;
    if (!fs.existsSync(base)) return out;
    const walk = (dir) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, e.name);
        if (e.isDirectory()) walk(full);
        else if (e.name.endsWith(".bak.json")) {
          try {
            const meta = JSON.parse(fs.readFileSync(full, "utf8"));
            out.push({ path: full, file: meta.file, rel: meta.rel || meta.file, time: meta.time || 0, session: meta.session || "", existed: !!meta.existed, content: meta.content ?? null });
          } catch { /* backup corrompu : ignoré */ }
        }
      }
    };
    walk(base);
  } catch { /* ignore */ }
  out.sort((a, b) => b.time - a.time);
  out.forEach((b, i) => { b.n = i + 1; });
  return out;
}
function snapshotFile(abs, sessionId, root) {
  // Sauvegarde le contenu actuel avant écriture (ou marque "nouveau"). Retourne le chemin du backup ou null.
  try {
    let prev = null, existed = false;
    try { prev = fs.readFileSync(abs, "utf8"); existed = true; } catch { prev = null; }
    if (prev && prev.length > 500000) return null; // trop gros : pas de snapshot
    const rel = path.relative(process.cwd(), abs).replace(/\\/g, "/");
    const safe = rel.replace(/[^a-zA-Z0-9.\-_]/g, "_").slice(-80) || "fichier";
    const base = root || BACKUP_ROOT;
    const dir = path.join(base, String(sessionId || "local").slice(0, 12));
    fs.mkdirSync(dir, { recursive: true });
    const fp = path.join(dir, Date.now() + "-" + safe + ".bak.json");
    fs.writeFileSync(fp, JSON.stringify({ file: abs, rel, time: Date.now(), session: sessionId || "", existed, content: prev }));
    const all = backupList(root);
    for (const b of all.slice(50)) { try { fs.unlinkSync(b.path); } catch { /* ignore */ } }
    return fp;
  } catch { return null; }
}
// ---------- Mémoire projet (AURA.md) + skills + coûts ----------
function auraFile() {
  try {
    const p = path.join(process.cwd(), "AURA.md");
    if (!fs.existsSync(p)) return "";
    return fs.readFileSync(p, "utf8").slice(0, 1500);
  } catch { return ""; }
}
function skillParse(text) {
  const lines = String(text || "").split("\n");
  let name = "", desc = "";
  for (const l of lines) {
    const t = l.trim();
    if (!name && /^#{1,3}\s+/.test(t)) name = t.replace(/^#{1,3}\s+/, "").trim();
    else if (!desc && /^>\s?/.test(t)) desc = t.replace(/^>\s?/, "").trim();
    if (name && desc) break;
  }
  if (!name && lines.length) name = lines[0].trim().replace(/^#*\s*/, "").slice(0, 40);
  return { name: name || "sans-nom", desc: desc || "" };
}
function listSkills(dir) {
  const out = [];
  try {
    const base = dir || SKILLS_DIR;
    if (!fs.existsSync(base)) return out;
    for (const e of fs.readdirSync(base)) {
      if (!e.endsWith(".md")) continue;
      try {
        const t = fs.readFileSync(path.join(base, e), "utf8");
        const s = skillParse(t);
        out.push({ id: e.replace(/\.md$/, ""), name: s.name, desc: s.desc, file: path.join(base, e), text: t });
      } catch { /* ignore */ }
    }
  } catch { /* ignore */ }
  out.sort((a, b) => a.id.localeCompare(b.id));
  return out;
}
function sessionSpend(messages) {
  // Même calcul que la barre de statut (ui.js) : total tokens estimés de la conversation.
  let t = 0;
  try {
    for (const m of messages || []) {
      if (m && m.meta && m.meta.tok) t += m.meta.tok;
      else if (m && (m.role === "user" || m.role === "assistant")) t += Math.round(String(m.text || "").length / 4);
    }
  } catch { /* ignore */ }
  return t;
}
function formatAdminStats(g) {
  // Met en forme le global de /api/admin/stats (pur, testé).
  try {
    const t = (g && g.totals) || {};
    const n = (x) => typeof x === "number" ? x.toLocaleString("fr-FR") : "—";
    const L = [];
    L.push(`📊 Stats globales (${(g && g.days) || "?"} jours) :`);
    L.push(`  Requêtes : ${n(t.requests)} · Tokens : ${n(t.tokens)} · Erreurs : ${n(t.errors)}`);
    L.push(`  Comptes actifs : ${n(t.users_active)} / ${n(t.users_total)} · Verrouillés : ${n(t.locked_now)} · Latence moy. : ${n(t.avg_latency_ms)} ms`);
    const pm = (g && g.per_model) || [];
    if (pm.length) {
      L.push("  Par modèle :");
      pm.slice(0, 8).forEach((m) => L.push(`    ${m.model} : ${n(m.requests)} req · ${n(m.tokens)} tok · ${n(m.errors)} err`));
    }
    const pd = (g && g.per_day) || [];
    if (pd.length) {
      L.push("  Derniers jours :");
      pd.slice(0, 7).forEach((d) => L.push(`    ${d.day} : ${n(d.requests)} req · ${n(d.tokens)} tok · ${n(d.users)} comptes`));
    }
    const tu = (g && g.top_users) || [];
    if (tu.length) {
      L.push("  Top comptes :");
      tu.slice(0, 10).forEach((u, i) => L.push(`    ${i + 1}. ${u.user_id} : ${n(u.requests)} req · ${n(u.tokens)} tok · ${n(u.images)} img`));
    }
    return L.join("\n");
  } catch { return "Stats illisibles."; }
}
function sandboxSpawnArgs() {
  // Commande "nouveau terminal Windows" pour la sandbox admin (pur, testé).
  // Titre ASCII (cmd.exe) + /k (fenêtre conservée pour voir les erreurs).
  const exe = process.execPath || "";
  const isExe = /auracode(\.exe)?$/i.test(exe);
  const script = (!isExe && process.argv[1]) || "";
  const inner = (isExe || !script) ? [(isExe ? exe : "auracode"), "--sandbox"]
    : [exe, script, "--sandbox"];
  return {
    launcher: "cmd.exe",
    args: ["/c", "start", "AuraCode Sandbox BETA - Aura 1.3", "/d",
      process.cwd(), "cmd", "/k", ...inner],
  };
}
function unavailableText(model) {
  // Lignes de l'écran "indisponible" (pur, testé).
  if (model === "aura-2") return ["🔒 AURA 2 — Indisponible pour le moment.", "Nous préparons Aura 2. Reste à l'affût !"];
  return ["🔒 AURA 1.3 — Indisponible pour le moment.", `Nous préparons Aura 1.3. Sortie : ${AURA13_LAUNCH_LABEL} (dans ${aura13Countdown()}).`];
}
function showUnavailable(screen, model) {
  // Écran "indisponible" : panneau encadré dans le chat.
  const lines = unavailableText(model);
  const w = Math.max(...lines.map((l) => l.length));
  const bar = "═".repeat(w + 4);
  screen.sys("╔" + bar + "╗");
  lines.forEach((l) => screen.sys("║  " + l + " ".repeat(Math.max(0, w - l.length)) + "  ║"));
  screen.sys("╚" + bar + "╝");
  screen.render();
}
function ask(rl, q) {
  return new Promise((res) => rl.question(q + " [o/N] ", (a) => res(/^o(ui)?$/i.test(a.trim()))));
}
const denyHit = (ui, n) => !!(ui && ui.denied && ui.denied[n]);
const DENY_MSG = (t) => `Refusé par règle auto (${t}). /permissions pour voir, /auto ${t} ask pour réactiver.`;
const TOOLS = {
  read_file: {
    desc: "Lit un fichier texte (max 20 Ko). Args: {path}",
    run: async ({ path: p }) => fs.readFileSync(inside(p), "utf8").slice(0, 20000),
  },
  list_dir: {
    desc: "Liste un dossier. Args: {path?} (défaut .)",
    run: async ({ path: p = "." }) => fs.readdirSync(inside(p)).join("\n"),
  },
    write_file: {
      desc: "Écris un fichier (demande confirmation). Args: {path, content}",
      run: async ({ path: p, content }, ui) => {
        const abs = inside(p);
        let old = "";
        try { old = fs.readFileSync(abs, "utf8"); } catch { /* nouveau fichier */ }
        ui.sys(`--- ${old ? "Diff" : "Nouveau fichier"} ${p} (${(content || "").length} caractères) ---`);
        (old ? diffLines(old, content || "").split("\n").slice(0, 25) : String(content || "").split("\n").slice(0, 25)).forEach((l) => ui.sys(l || " "));
        ui.sys("--- fin aperçu ---");
      if (denyHit(ui, "write_file")) return DENY_MSG("write_file");
      let okW = ui.permitted && ui.permitted("write_file") ? true : await ui.confirm("Écrire ce fichier ?", !!(ui && ui.permit));
      if (okW === "always" && ui.permit) { ui.permit("write_file"); okW = true; }
      if (!okW) return "Annulé par l'utilisateur.";
      snapshotFile(abs, getSessionId());
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, content || "");
      return "Fichier écrit : " + p;
    },
  },
  exec: {
    desc: "Exécute une commande shell (demande confirmation). Args: {cmd}",
    run: async (args = {}, ui) => {
      const cmd = [args.cmd, args.command, args.script].find((v) => typeof v === "string" && v.trim());
      if (!cmd) return "Argument manquant : cmd (chaîne non vide).";
      ui.sys("$ " + cmd);
      if (denyHit(ui, "exec")) return DENY_MSG("exec");
      let okE = ui.permitted && ui.permitted("exec") ? true : await ui.confirm("Exécuter ?", !!(ui && ui.permit));
      if (okE === "always" && ui.permit) { ui.permit("exec"); okE = true; }
      if (!okE) return "Annulé par l'utilisateur.";
      return new Promise((resolve) => {
        exec(cmd, { cwd: process.cwd(), timeout: 60000, maxBuffer: 1024 * 500 }, (err, stdout, stderr) => {
          let out = (stdout || "") + (stderr ? "\n[stderr]\n" + stderr : "");
          if (err && !out) out = "Erreur: " + err.message;
          resolve(out.slice(0, 8000) || "(pas de sortie)");
        });
      });
    },
  },
  search: {
    desc: "Cherche un texte dans les fichiers. Args: {pattern, path?}",
    run: async ({ pattern, path: p = "." }) => {
      const out = [];
      const walk = (dir) => {
        for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
          if (e.name === "node_modules" || e.name === ".git") continue;
          const full = path.join(dir, e.name);
          if (e.isDirectory()) { if (out.join("\n").length < 6000) walk(full); }
          else {
            try {
              const c = fs.readFileSync(full, "utf8");
              c.split("\n").forEach((l, i) => {
                if (l.includes(pattern) && out.length < 60) out.push(`${full}:${i + 1}: ${l.trim().slice(0, 160)}`);
              });
            } catch { /* binaire, ignoré */ }
          }
        }
      };
      walk(inside(p));
      return out.join("\n") || "Aucun résultat.";
    },
  },
  open_file: {
    desc: "Ouvre un fichier/dossier avec le programme par défaut (demande confirmation). Args: {path}",
    run: async ({ path: p }, ui) => {
      const abs = inside(p);
      const plat = process.platform;
      const cmd = plat === "win32" ? `start "" "${abs}"` : plat === "darwin" ? `open "${abs}"` : `xdg-open "${abs}"`;
      if (denyHit(ui, "open_file")) return DENY_MSG("open_file");
      let okO = ui.permitted && ui.permitted("open_file") ? true : await ui.confirm(`Ouvrir ${p} ?`, !!(ui && ui.permit));
      if (okO === "always" && ui.permit) { ui.permit("open_file"); okO = true; }
      if (!okO) return "Annulé par l'utilisateur.";
      await new Promise((resolve, reject) =>
        exec(cmd, { timeout: 15000 }, (e) => (e ? reject(e) : resolve(null))));
      return "Ouvert : " + p;
    },
  },
  sysinfo: {
    desc: "Infos système (OS, CPU, RAM). Args: {}",
    run: async () => {
      const o = require("os");
      const total = Math.round(o.totalmem() / 1073741824) + " Go";
      const free = Math.round(o.freemem() / 1073741824) + " Go";
      return `OS: ${o.platform()} ${o.release()} (${o.arch()})\nCPU: ${o.cpus()[0].model} x${o.cpus().length}\nRAM: ${free} libres / ${total}\nDossier: ${process.cwd()}`;
    },
  },
};

const SYSTEM = `Tu es ${AURA_NAME}, l'agent IA d'AuraCode qui pilote DIRECTEMENT le PC de l'utilisateur via des outils. Ton nom est ${AURA_NAME} : si on te demande qui tu es ou comment tu t'appelles, réponds ${AURA_NAME}. ${AURACODE_ABOUT} Ce n'est pas une simulation : quand tu émets un bloc outil, le programme l'exécute vraiment sur le PC puis te renvoie le résultat. Réponds en français, concis.
Pour agir, réponds UNIQUEMENT avec un bloc outil (une action à la fois) :
<tool name="NOM">{"arg": "valeur"}</tool>
Exemple : <tool name="write_file">{"path": "C:/Users/test.txt", "content": "coucou"}</tool>
Outils disponibles :
- read_file {"path"} : lire un fichier
- list_dir {"path"?} : lister un dossier
- write_file {"path", "content"} : écrire un fichier
- exec {"cmd"} : commande shell
- search {"pattern", "path"?} : chercher du texte
- open_file {"path"} : ouvrir un fichier/dossier avec le programme par défaut
- sysinfo {} : infos du PC (OS, CPU, RAM)
- Accès COMPLET au PC : tous les disques et dossiers, chemins relatifs OU absolus (ex C:/Docs/fichier.txt, D:/projet).
- Le dossier actuel et l'OS sont rappelés dans chaque demande ([Contexte PC]) : utilise-les pour construire tes chemins.
Règles : une seule action par réponse. Quand tu as fini, réponds normalement SANS bloc outil. Quand l'utilisateur demande une action sur son PC (créer/lire/modifier un fichier ou dossier, exécuter une commande), tu DOIS émettre un bloc outil : ne dis JAMAIS que tu ne peux pas créer de fichiers, que tu es un chatbot web ou que l'utilisateur doit le faire lui-même.`;

function extractTool(text) {
  const m = /<tool\s+name="([^"]+)">([\s\S]*?)<\/tool>/.exec(text || "");
  if (!m) return null;
  try { return { name: m[1], args: JSON.parse(m[2]) }; }
  catch { return { name: m[1], args: {}, _raw: m[2] }; }
}

// La demande ressemble-t-elle à une action sur le PC ? (pas une question ni une explication)
const wantsAction = (t) => {
  const s = String(t || "").trim();
  if (!s) return false;
  if (/\?\s*$/.test(s)) return false;
  if (/^(comment|pourquoi|quel|quelle|qu'|est-ce|combien|où|qui|explique|dis[- ]moi|raconte|r[eé]sume|traduis|d[eé]cris)/i.test(s)) return false;
  if (/^code\b/i.test(s)) return true;
  return /(^|[^a-zA-Z0-9\u00C0-\u017F])(coder|programmer|cr[eé]|cr[eé]e|cr[eé]er|ecris|[eé]cris|[eé]crire|ecrire|lis|lire|lisez|ouvre|ouvrir|ouvrez|ex[eé]cute|ex[eé]cuter|lance|lancer|cherche|chercher|trouve|trouver|modifie|modifier|supprime|supprimer|renomme|d[eé]place|copie|copier|installe|t[eé]l[eé]charge|g[eé]n[eè]re|g[eé]n[eé]rer|construis|construire|d[eé]veloppe|d[eé]velopper|ajoute|ajouter|corrige|corriger)([^a-zA-Z0-9\u00C0-\u017F]|$)/i.test(s);
};

// Chronomètre de réflexion (onTick reçoit les secondes, ou null à la fin).
async function timedCall(fn, onTick) {
  const start = Date.now();
  const timer = setInterval(() => {
    if (onTick) onTick((Date.now() - start) / 1000);
  }, 150);
  try {
    const data = await fn();
    return { data, elapsed: (Date.now() - start) / 1000 };
  } finally {
    clearInterval(timer);
    if (onTick) onTick(null);
  }
}

async function agentTurn(prompt, key, model, effort, ui, lang = "fr") {
  let sessionId = getSessionId();
  // Protocole d'outils + contexte PC dans l'historique d'appel (JAMAIS dans le message :
  // le message est stocké tel quel et réaffiché sur le web, sans le protocole).
  const userAsk = prompt;
  const home = os.homedir();
  const preamble = SYSTEM + (() => { try { const pz = String(loadJson(CONFIG_FILE, {}).persona || "").trim().slice(0, 2000); return pz ? `\n\n[Persona utilisateur : ${pz}]` : ""; } catch { return ""; } })() + (() => { try { const a = auraFile().trim(); return a ? `\n\n[Mémoire projet (AURA.md) :\n${a}]` : ""; } catch { return ""; } })() + (() => { try { const sk = loadJson(CONFIG_FILE, {}).skill; if (!sk) return ""; const hit = listSkills().find((s) => s.id === sk); return hit ? `\n\n[Compétence active (${hit.id}) :\n${String(hit.text).slice(0, 2000)}]` : ""; } catch { return ""; } })() + `\n\n[Contexte PC : OS ${process.platform}, dossier actuel ${process.cwd()}, dossier perso ${home}, Bureau ${path.join(home, "Desktop")}. Accès COMPLET aux fichiers, chemins relatifs et absolus.]`;
  const callChat = async (sid, hist) =>
    api("/api/chat", { message: prompt, session_id: sid, model: autoaiModel(model), effort, lang, history: [{ role: "system", content: preamble }, ...hist] }, key, "POST", ui.signal);

  if (!sessionId) sessionId = await newSession(key, model);
  // Mémoire locale (AutoAI est sans état) : on renvoie les derniers échanges visibles.
  const prior = localChatLoad(sessionId);
  const history = prior.slice();
  let totalTime = 0, forced = 0, toolsRun = 0, emptyReply = 0;
  let queued = []; // autres tool_calls d'une même réponse AutoAI, exécutés à la suite
  for (let step = 0; step < 12; step++) {
    let data = null;
    if (!queued.length) {
      const runOnce = async (sid) => {
        const r = await timedCall(
          () => callChat(sid, history),
          (sec) => ui.thinking(sec)
        );
        totalTime += r.elapsed;
        return r.data;
      };
      try {
        data = await runOnce(sessionId);
      } catch (e) {
        if ((e && e.name === "AbortError") || (ui.cancelled && ui.cancelled())) { ui.sys("Interrompu (Échap)."); return; }
        if (e.status === 404 && /session/i.test(e.message)) {
          sessionId = await newSession(key, model);
          data = await runOnce(sessionId);
        } else throw e;
      } finally {
        ui.thinking(null);
      }
    }
    const reply = data ? (data.reply || "") : "";
    // AutoAI renvoie parfois l'outil au format OpenAI (data.tool_calls), parfois en bloc texte.
    const nativeCalls = data && Array.isArray(data.tool_calls) ? data.tool_calls : [];
    let call = null;
    if (queued.length) call = queued.shift();
    else if (nativeCalls.length) {
      call = nativeCalls[0];
      if (nativeCalls.length > 1) queued = nativeCalls.slice(1);
    }
    const tool = call || extractTool(reply);
    const echo = call ? `${reply ? reply + "\n" : ""}${serializeTool(call.name, call.args)}` : reply;
    if (!tool) {
      const finalReply = reply.trim();
      if (!finalReply) {
        if (emptyReply < 1) {
          emptyReply++;
          history.push({ role: "user", content: prompt });
          prompt = "Ta réponse précédente était vide. Réponds maintenant à la demande de l'utilisateur.";
          continue;
        }
        ui.sys("Aura n'a renvoyé aucune réponse. Réessaie ta demande.", true);
        return;
      }
      // Le modèle répond sans agir alors qu'on lui demande une action :
      // on le recadre (max 2 fois) au lieu d'afficher son refus.
      if (wantsAction(userAsk) && forced < 2 && toolsRun === 0) {
        forced++;
        history.push({ role: "user", content: prompt }, { role: "assistant", content: reply });
        prompt = `NON. Tu as accès au PC via tes outils et tu DOIS agir maintenant. Réponds UNIQUEMENT par UN bloc outil utilisant le chemin demandé par l'utilisateur, exemple : <tool name="write_file">{"path": "CHEMIN", "content": "CONTENU"}</tool>. Pas d'excuses, pas de tutoriel Notepad, pas de lien image, juste le bloc outil.`;
        ui.sys("Aura hésite, je la recadre...", true);
        continue;
      }
      ui.assistant(finalReply);
      ui.sys(`réfléchi en ${totalTime.toFixed(1)}s`, true);
      // On garde le déroulé complet (blocs outils + résultats) pour que le modèle sache ce qui a été fait.
      localChatSave(sessionId, history.concat([{ role: "user", content: prompt }, { role: "assistant", content: finalReply }]));
      return;
    }
    if (!TOOLS[tool.name]) {
      history.push({ role: "user", content: prompt }, { role: "assistant", content: echo });
      prompt = `Outil inconnu "${tool.name}". Outils valides : ${Object.keys(TOOLS).join(", ")}. Continue.`;
      ui.sys(`outil inconnu : ${tool.name}, je demande autre chose...`, true);
      continue;
    }
    const t0 = Date.now();
    let result, ok = true;
    try { result = await TOOLS[tool.name].run(tool.args || {}, ui); }
    catch (e) { result = "Erreur outil : " + e.message; ok = false; }
    if (ui.tool) ui.tool(tool.name, ok, (Date.now() - t0) / 1000, result || "");
    else { ui.sys(`AuraCode exécute : ${tool.name}`, true); ui.sys((result || "").slice(0, 400)); }
    toolsRun++;
    history.push({ role: "user", content: prompt }, { role: "assistant", content: echo });
    prompt = `Résultat de ${tool.name} :\n${result}\nContinue ta tâche (une action à la fois, ou réponds sans bloc outil si terminé).`;
  }
  ui.sys(`réfléchi en ${totalTime.toFixed(1)}s — limite de 12 étapes atteinte.`, true);
}

// Désinstallation propre : programme + entrée PATH, puis (option) données locales.
// Exécutée dans un processus détaché car le script en cours ne peut pas toujours
// s'auto-supprimer sous Windows. Ne touche JAMAIS au dossier projet courant.
// npm rm -g : retourne { ok, msg } (l'appelant affiche, compatible CLI + TUI).
function npmRmGlobal() {
  try {
    const { spawnSync } = require("child_process");
    const r = spawnSync(process.platform === "win32" ? "npm.cmd" : "npm", ["rm", "-g", "auracode"], { stdio: "pipe", encoding: "utf8" });
    if (r.status === 0) return { ok: true, msg: "npm : paquet supprimé." };
    const detail = String((r.stderr || "") + (r.stdout || "")).trim().slice(0, 300);
    return { ok: false, msg: "npm : échec (code " + r.status + ")" + (detail ? " : " + detail : "") + ", suppression manuelle du dossier prévue." };
  } catch (e) { return { ok: false, msg: "npm : impossible (" + e.message + "), suppression manuelle du dossier prévue." }; }
}

async function cmdUninstall() {
  const info = detectInstall();
  const plan = uninstallPlan(info);
  console.log(P.bold + P.pink + "Désinstaller AuraCode ?" + P.reset);
  if (info.kind === "npm") {
    console.log("  Mode détecté : npm global (" + (info.dir || "?") + (info.exists ? "" : ", dossier absent") + ")");
    console.log("  Supprimé via : npm rm -g auracode (+ nettoyage manuel en secours)");
  } else if (info.kind === "exe") {
    console.log("  Mode détecté : exécutable : " + process.execPath);
    console.log("  Supprimé : le fichier .exe (après fermeture, avec réessais) + dossier vide si vide");
  } else if (info.kind === "script") {
    console.log("  Mode détecté : script install.ps1 (" + (info.dir || "?") + (info.exists ? "" : ", dossier absent") + ")");
  } else {
    console.log("  Mode détecté : sources de développement — le code ne sera PAS supprimé.");
    console.log("  Seront nettoyés : entrées PATH AuraCode + (option) données locales.");
  }
  plan.removePaths.forEach((p) => console.log("  Supprimé : " + p));
  plan.rmdirParents.forEach((p) => console.log("  Dossier vidé si vide : " + p));
  console.log("  Retiré du PATH utilisateur (si présent).");
  console.log("  Données locales (~/.auracode : réglages, historique, sessions) : conservées sauf si tu choisis de les supprimer.");
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const askYN = (q) => new Promise((res) => rl.question(q + " [o/N] ", (a) => res(/^o(ui)?$/i.test(a.trim()))));
  if (!(await askYN("Désinstaller le programme ?"))) { console.log("Annulé."); rl.close(); return; }
  const wipeData = await askYN("Supprimer aussi les données locales (~/.auracode : réglages, historique, sessions) ?");
  rl.close();
  if (info.kind === "npm") {
    const nr = npmRmGlobal();
    console.log("  " + nr.msg);
  }
  if (process.platform !== "win32") {
    // Pas de verrou d'exécutable hors Windows : suppression directe.
    for (const p of plan.removePaths) { try { fs.rmSync(p, { recursive: true, force: true }); console.log("  OK : " + p); } catch (e) { console.log("  ECHEC : " + p + " (" + e.message + ")"); } }
    console.log("(pense à retirer les dossiers AuraCode de ton PATH shell : ~/.bashrc, ~/.zshrc...)");
    if (wipeData) {
      try { fs.rmSync(HOME, { recursive: true, force: true }); console.log("  Données supprimées."); } catch (e) { console.log("  Données : " + e.message); }
    }
    console.log("Désinstallé. Au revoir !");
    setTimeout(() => process.exit(0), 800);
    return;
  }
  const logFile = path.join(os.tmpdir(), "auracode-uninstall-" + process.pid + ".log");
  const ps1 = buildUninstallerPs({ pid: process.pid, removePaths: plan.removePaths, rmdirParents: plan.rmdirParents, pathStrip: plan.pathStrip, wipeData, homeDir: HOME, logFile });
  const file = path.join(os.tmpdir(), "auracode-uninstall-" + process.pid + ".ps1");
  fs.writeFileSync(file, ps1);
  console.log("Suppression en cours (détail : " + logFile + ")...");
  const { spawn } = require("child_process");
  spawn("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", file], { detached: true, stdio: "ignore" }).unref();
  console.log("Désinstallé (vérifie dans un NOUVEAU terminal : where auracode doit échouer). Au revoir !");
  setTimeout(() => process.exit(0), 800);
}

