// cli/src/main.js — commandes CLI, runTUI, boucle principale.
// Bundlé : symboles partagés fournis par shared/backend/ui (même portée finale).

async function runTUI(state, updateAvailable, opts = {}) {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    console.log("Terminal interactif requis pour le mode plein écran.");
    process.exit(1);
  }
  const screen = new Screen(state, updateAvailable);
  const coworkJoinId = opts && opts.coworkJoinId ? String(opts.coworkJoinId) : "";
  const ephemeralClient = Boolean(coworkJoinId);
  // Sauvegarde locale des conversations : reprise après fermeture de l'application.
  const saveConversation = () => {
    if (ephemeralClient) return;
    try {
      const sid = getSessionId();
      if (sid) localConversationSave(sid, screen.messages, { model: state.model, cwd: process.cwd() });
    } catch { /* ignore */ }
  };
  screen.persist = ephemeralClient ? null : saveConversation;
  let restoredCount = 0;
  try {
    const sid0 = getSessionId();
    if (sid0 && !ephemeralClient) restoredCount = screen.loadConversationHistory(sid0).length;
  } catch { /* ignore */ }
  if (!ephemeralClient) discordConnect();
  const saveRules = () => {
    try {
      const cfg = loadJson(CONFIG_FILE, {});
      const r = {};
      for (const t of Object.keys(screen.permits || {})) if (screen.permits[t]) r[t] = "allow";
      for (const t of Object.keys(screen.denied || {})) if (screen.denied[t]) r[t] = "deny";
      cfg.permits = r;
      saveJson(CONFIG_FILE, cfg);
    } catch { /* ignore */ }
  };
  try {
    const sv = loadJson(CONFIG_FILE, {});
    const r = (sv && typeof sv.permits === "object" && sv.permits) || {};
    screen.permits = screen.permits || {};
    screen.denied = screen.denied || {};
    for (const t of Object.keys(r)) {
      if (r[t] === "deny") screen.denied[t] = true;
      else if (r[t] === "allow") screen.permits[t] = true;
    }
  } catch { /* ignore */ }
  screen.onQuickSwitch = () => screen.onLine("/conv");
  screen.saveRules = saveRules;

  // ---------- Cowork : chat partagé (hôte = ce PC, clients = autre onglet / autre PC / lien web) ----------
  let cowork = null;
  const coworkPending = [];
  let coworkProcessing = false;
  const cwKey = (role, name, ts, text) => `${role}|${name || ""}|${ts || 0}|${String(text || "").slice(0, 100)}`;
  const cwMarkSeen = (c) => { if (c && !c.seenKeys) c.seenKeys = new Set(); return c ? c.seenKeys : new Set(); };
  const cwExtractId = (s) => {
    const str = String(s || "").trim();
    const lm = /[?&]id=([a-zA-Z0-9]+)/.exec(str);
    if (lm) return lm[1];
    const parts = str.split(/\s+/).filter(Boolean);
    return parts.length ? parts[parts.length - 1] : "";
  };
  const cwHistoryItems = () => {
    const c = cowork;
    const hostName = (c && c.name) || "Hôte";
    return screen.messages
      .filter((m) => c && m.coworkId === c.id && (m.role === "user" || m.role === "assistant") && String(m.text || m.full || "").trim())
      .slice(-40)
      .map((m) => ({
        role: m.role,
        text: String(m.full || m.text || ""),
        name: m.role === "assistant" ? "Aura" : (m.author || hostName),
        ts: Number(m.ts) || 0,
      }));
  };
  const cwSendChat = (role, text, name, ts) => {
    const c = cowork;
    if (!c || !c.relay || screen.securityRequired) return Promise.resolve(false);
    const clean = coworkCleanText(text, 2000);
    if (!clean) return Promise.resolve(false);
    return c.relay.send({
      kind: "chat", role, text: clean,
      name: role === "assistant" ? "Aura" : coworkCleanName(name || c.name),
      ts: Number(ts) || Date.now(),
    }).catch(() => false);
  };
  const cwSendHistory = async (to) => {
    const c = cowork;
    if (!c || c.role !== "host" || !c.relay || screen.securityRequired) return;
    const chunks = coworkHistoryChunks(cwHistoryItems());
    for (const items of chunks) {
      if (!cowork || cowork !== c) break;
      await c.relay.send({ kind: "history", to, items }).catch(() => false);
    }
  };
  const cwAppendRemote = (m) => {
    if (screen.securityRequired) return;
    const c = cowork;
    if (m.role === "assistant") {
      screen.messages.push({ role: "assistant", text: m.text, full: m.text, time: timeStr(), ts: m.ts || Date.now(), remote: true });
    } else {
      const msg = { role: "user", text: m.text, author: m.name || "Invité", remote: true, time: timeStr(), ts: Number(m.ts) || Date.now() };
      screen.messages.push(msg);
      if (c) cwMarkSeen(c).add(cwKey("user", msg.author, msg.ts, msg.text));
    }
    if (screen.messages.length > 300) screen.messages.splice(0, screen.messages.length - 300);
    saveConversation();
    screen.render();
  };
  const cwShowHistory = (items) => {
    const c = cowork;
    if (!c || screen.securityRequired) return;
    const seen = cwMarkSeen(c);
    let added = false;
    for (const it of Array.isArray(items) ? items : []) {
      const key = cwKey(it.role, it.name, it.ts, it.text);
      if (seen.has(key)) continue;
      seen.add(key);
      if (it.role === "assistant") screen.messages.push({ role: "assistant", text: it.text, full: it.text, time: timeStr(), ts: it.ts || 0, remote: true });
      else screen.messages.push({ role: "user", text: it.text, author: it.name || "Invité", remote: true, time: timeStr(), ts: it.ts || 0 });
      added = true;
    }
    if (screen.messages.length > 300) screen.messages.splice(0, screen.messages.length - 300);
    if (added) { saveConversation(); screen.render(); }
  };
  const cwEnd = (text) => {
    const c = cowork;
    cowork = null;
    coworkPending.length = 0;
    if (c && c.relay) { try { c.relay.stop(); } catch { /* ignore */ } }
    if (text) { screen.sys(text); screen.render(); }
  };
  const coworkStop = async (notify) => {
    const c = cowork;
    if (!c) return;
    cowork = null;
    coworkPending.length = 0;
    if (notify && c.relay) {
      try { await Promise.race([c.relay.send({ kind: "bye", name: c.name, final: c.role === "host" }), sleep(500)]); } catch { /* ignore */ }
    }
    if (c.relay) { try { c.relay.stop(); } catch { /* ignore */ } }
  };
  // Bloque Aura à chaud : ferme Cowork, verrouille l'écran et affiche la raison.
  const lockSecurity = (info) => {
    if (!info || !screen.lockForSecurity(info)) return;
    if (cowork) { try { coworkStop(true); } catch { /* ignore */ } }
    securityBlockLines(info).forEach((l) => screen.sys(l));
  };

  // Tour de conversation avec Aura, réutilisé par le chat local et par Cowork (hôte).
  const runAgentTurn = async ({ text: send, display, fromCowork = false, pushUser = true }) => {
    if (screen.securityRequired) {
      screen.sys(securityBlockedNotice(screen.securityRequired));
      screen.render();
      return;
    }
    const host = cowork && cowork.role === "host" ? cowork : null;
    if (!fromCowork && pushUser) {
      const ts = Date.now();
      const userMsg = { role: "user", text: display, time: timeStr(), ts };
      if (host) { userMsg.author = host.name; userMsg.coworkId = host.id; }
      screen.messages.push(userMsg);
      if (screen.messages.length > 300) screen.messages.splice(0, screen.messages.length - 300);
      saveConversation();
      if (host) cwSendChat("user", display, host.name, ts);
    }
    screen.lastPrompt = send;
    screen.busy = true;
    screen.cancelled = false;
    screen.abort = new AbortController();
    screen.render();
    let lastReply = "";
    const ui = {
      sys: (t, dim) => screen.sys(t),
      assistant: (t) => {
        lastReply = String(t || "");
        const ts = Date.now();
        screen.assistant(t);
        for (let i = screen.messages.length - 1; i >= 0; i--) {
          if (screen.messages[i].role === "assistant") {
            screen.messages[i].ts = ts;
            screen.messages[i].name = "Aura";
            if (cowork && cowork.role === "host") screen.messages[i].coworkId = cowork.id;
            break;
          }
        }
        if (cowork && cowork.role === "host") cwSendChat("assistant", lastReply, "Aura", ts);
      },
      thinking: (s) => screen.thinking(s),
      confirm: (q, always) => screen.confirm(q, always),
      permitted: (n) => !!(screen.permits || {})[n],
      denied: screen.denied || {},
      permit: (n) => { screen.permits = screen.permits || {}; screen.permits[n] = true; try { screen.saveRules && screen.saveRules(); } catch { /* ignore */ } },
      tool: (name, ok, ms, output) => screen.tool(name, ok, ms, output),
      cancelled: () => screen.cancelled,
      signal: screen.abort.signal,
    };
    const t0 = Date.now();
    let turnOk = true;
    try {
      await agentTurn(send, state.key, state.model, state.effort, ui, state.lang || "fr");
    } catch (e) {
      turnOk = false;
      if (e && e.name === "AbortError") screen.sys("Interrompu (Échap).");
      else {
        const d = e.data || {};
        screen.sys(d.quota_exceeded ? (d.error || "Quota épuisé.") : `Erreur (${e.status || "?"}) : ${e.message}`);
      }
    }
    const ms = (Date.now() - t0) / 1000;
    for (let i = screen.messages.length - 1; i >= 0; i--) {
      const m = screen.messages[i];
      if (m.role === "assistant" && !m.meta) { m.meta = { ms, tok: Math.max(1, Math.round((m.full || m.text || "").length / 4)) }; break; }
      if (m.role === "user") break;
    }
    saveConversation();
    screen.busy = false;
    screen.abort = null;
    if (!screen.securityRequired) await screen.refreshQuota();
    screen.render();
    if (turnOk && !screen.cancelled && lastReply.trim() && !fromCowork) notifyTurnEnd(lastReply);
  };

  // File des messages distants côté hôte : Aura répond une fois l'hôte libre.
  const cwPump = async () => {
    if (coworkProcessing) return;
    const c = cowork;
    if (!c || c.role !== "host" || !c.relay) return;
    if (screen.securityRequired) return;
    if (screen.busy || screen.modal || screen.confirmState || screen.stopped) return;
    if (Date.now() >= c.expiresAt) { coworkPending.length = 0; return; }
    coworkProcessing = true;
    try {
      while (coworkPending.length && cowork === c && c.role === "host" && !screen.busy && !screen.modal && !screen.confirmState && !screen.stopped && !screen.securityRequired && Date.now() < c.expiresAt) {
        const item = coworkPending.shift();
        const ts = Number(item.ts) || Date.now();
        const msg = { role: "user", text: item.text, author: item.name || "Invité", remote: true, time: timeStr(), ts, coworkId: c.id };
        screen.messages.push(msg);
        if (screen.messages.length > 300) screen.messages.splice(0, screen.messages.length - 300);
        cwMarkSeen(c).add(cwKey("user", msg.author, msg.ts, msg.text));
        saveConversation();
        screen.render();
        await runAgentTurn({ text: `[Cowork — ${msg.author}] ${item.text}`, display: item.text, fromCowork: true });
      }
    } finally { coworkProcessing = false; }
    try { if (typeof screen.pumpQueue === "function") screen.pumpQueue(); } catch { /* ignore */ }
  };

  const coworkJoin = (rawId, joinOpts = {}) => {
    const id = cwExtractId(rawId);
    const parsed = coworkParseId(id);
    if (!parsed.valid) { screen.sys("Lien Cowork invalide."); screen.render(); return false; }
    if (parsed.expired) { screen.sys("Ce lien Cowork a expiré (15 minutes maximum). Demande un nouveau lien avec /cowork."); screen.render(); return false; }
    if (cowork) { try { cowork.relay.stop(); } catch { /* ignore */ } cowork = null; coworkPending.length = 0; }
    const name = coworkCleanName(joinOpts.name || "Invité");
    const hostId = coworkHostId(parsed.id);
    let relay = null;
    relay = startCoworkRelay({
      id: parsed.id, name,
      selfId: joinOpts.selfId,
      relayBase: joinOpts.relayBase,
      onStatus: (s) => {
        if (!cowork || cowork.relay !== relay) return;
        if (s === "connected") relay.send({ kind: "join", name }).catch(() => false);
      },
      onExpire: () => {
        if (!cowork || cowork.relay !== relay) return;
        cwEnd("Cowork expiré (15 minutes max). Le chat redevient local.");
      },
      onMessage: (msg) => {
        if (!cowork || cowork.relay !== relay) return;
        if (msg.kind === "chat") {
          const role = msg.role === "assistant" ? "assistant" : "user";
          if (role === "assistant" && msg.from !== hostId) return;
          const nm = role === "assistant" ? "Aura" : msg.name;
          const key = cwKey(role, nm, msg.ts, msg.text);
          if (cwMarkSeen(cowork).has(key)) return;
          cwMarkSeen(cowork).add(key);
          cwAppendRemote({ role, name: nm, text: msg.text, ts: msg.ts });
        } else if (msg.kind === "history" && msg.from === hostId && msg.to === relay.selfId) {
          cwShowHistory(msg.items);
        } else if (msg.kind === "bye" && msg.final && msg.from === hostId) {
          cwEnd("Cowork terminé par l'hôte.");
        }
      },
    });
    if (relay.error) { screen.sys("Cowork impossible : " + relay.error); screen.render(); return false; }
    cowork = { role: "client", id: parsed.id, expiresAt: parsed.expiresAt, link: coworkLink(parsed.id), relay, name, selfId: relay.selfId, seenKeys: new Set() };
    screen.sys("Cowork rejoint (" + name + ") — " + coworkFormatLeft(parsed.expiresAt) + " restantes. Écris tes messages ici : Aura répond depuis le PC hôte.");
    screen.render();
    return true;
  };

  const coworkStartHost = () => {
    if (cowork) { try { cowork.relay.stop(); } catch { /* ignore */ } cowork = null; coworkPending.length = 0; }
    const id = coworkMakeId(Date.now(), COWORK_TTL_MS);
    const parsed = coworkParseId(id);
    const name = "Hôte";
    const hostId = coworkHostId(id);
    let relay = null;
    relay = startCoworkRelay({
      id, name, selfId: hostId,
      onMessage: (msg) => {
        if (!cowork || cowork.relay !== relay) return;
        if (msg.kind === "join") cwSendHistory(msg.from);
        else if (msg.kind === "chat" && msg.role === "user" && !screen.securityRequired) {
          const key = cwKey("user", msg.name, msg.ts, msg.text);
          if (cwMarkSeen(cowork).has(key)) return;
          cwMarkSeen(cowork).add(key);
          coworkPending.push({ name: msg.name, text: msg.text, ts: msg.ts });
          cwPump();
        } else if (msg.kind === "bye" && msg.name) {
          screen.sys(`${msg.name} a quitté le Cowork.`);
        }
      },
      onExpire: () => {
        if (!cowork || cowork.relay !== relay) return;
        cwEnd("Cowork expiré (15 minutes max). Le chat redevient local.");
      },
    });
    if (relay.error) { screen.sys("Cowork impossible : " + relay.error); screen.render(); return; }
    cowork = { role: "host", id, expiresAt: parsed.expiresAt, link: coworkLink(id), relay, name, selfId: relay.selfId, seenKeys: new Set() };
    const tab = openCoworkTab({ id, cwd: process.cwd() });
    screen.sys("Cowork actif — lien valable 15 min max : " + cowork.link);
    screen.sys("Expire dans " + coworkFormatLeft(parsed.expiresAt) + " (fermeture automatique). Partage le lien à l'autre PC ou tape /cowork join " + id + ".");
    if (tab && tab.opened) screen.sys("Nouvel onglet PowerShell ouvert avec AuraCode Cowork (" + (tab.via === "wt" ? "Windows Terminal" : "PowerShell") + ").");
    else screen.sys("Onglet PowerShell : " + ((tab && tab.reason) || "indisponible") + ". Sur l'autre PC : /cowork join " + id);
    screen.render();
  };

  const handleCoworkCommand = async (arg) => {
    const text = String(arg || "").trim();
    const parts = text.split(/\s+/).filter(Boolean);
    const sub = (parts[0] || "").toLowerCase();
    if (!sub || ["new", "start", "open", "ouvrir"].includes(sub)) {
      if (cowork && cowork.role === "client") { screen.sys("Tu es déjà dans un Cowork comme invité. /cowork stop pour quitter."); return; }
      if (cowork && cowork.role === "host") {
        screen.sys("Cowork déjà actif : " + cowork.link + " (" + coworkFormatLeft(cowork.expiresAt) + "). /cowork stop pour l'arrêter.");
        screen.render();
        return;
      }
      coworkStartHost();
      return;
    }
    if (["stop", "leave", "quit", "quitter", "fermer", "close"].includes(sub)) {
      if (!cowork) { screen.sys("Aucun Cowork actif."); return; }
      const wasHost = cowork.role === "host";
      await coworkStop(true);
      screen.sys(wasHost ? "Cowork arrêté. Les invités sont prévenus." : "Cowork quitté.");
      screen.render();
      return;
    }
    if (["status", "statut", "info"].includes(sub)) {
      if (!cowork) { screen.sys("Aucun Cowork actif. /cowork crée un lien valable 15 minutes maximum."); return; }
      screen.sys(`Cowork ${cowork.role === "host" ? "hôte" : "invité"} • lien : ${cowork.link} • expire dans ${coworkFormatLeft(cowork.expiresAt)}` + (cowork.role === "host" ? ` • ${coworkPending.length} message(s) en attente` : ""));
      return;
    }
    if (["join", "rejoindre"].includes(sub)) {
      const rest = text.replace(/^\S+\s*/, "").trim();
      if (!rest) { screen.sys("Usage : /cowork join <id ou lien>"); return; }
      coworkJoin(rest, { name: "Invité" });
      return;
    }
    if (coworkParseId(cwExtractId(text)).valid) { coworkJoin(text, { name: "Invité" }); return; }
    screen.sys("Usage : /cowork [stop | join <id|lien> | status]");
  };

  // Commandes traitées tout de suite même quand Aura travaille (le reste va dans la file).
  screen.onBusyCommand = (line) => handleBusyCommand(screen, line);

  screen.onLine = async (line) => {
    if (screen.pendingWrite && line !== "/end") {
      screen.pendingWrite.lines.push(line);
      screen.render();
      return;
    }
    let skipPush = false;
    if (line.startsWith("/")) {
      const [cmd, ...rest] = line.slice(1).split(" ");
      const arg = rest.join(" ").trim();
      const EFFORTS = ["low", "middle", "high", "xhigh"];
      const LANGS = ["fr", "en"];
      const saveCfg = () => {
        try {
          const c = loadJson(CONFIG_FILE, {});
          c.model = state.model; c.effort = state.effort;
          c.lang = state.lang; c.theme = state.theme;
          saveJson(CONFIG_FILE, c);
        } catch { /* ignore */ }
      };
      const pickModal = (title, options, current, apply) => {
        screen.openModal(title, options.map((o) => ({ label: o + (o === current ? "  ● actuel" : ""), value: o })), (v) => {
          if (!v) { screen.render(); return; }
          apply(v);
        });
      };
      if (cmd === "cowork") { await handleCoworkCommand(arg); return; }
      if (cowork && cowork.role === "client" && !["exit", "quit", "q", "help", "clear", "queue"].includes(cmd)) {
        screen.sys("Mode Cowork (invité) : écris directement ton message, ou /cowork stop pour quitter.");
        screen.render();
        return;
      }
      switch (cmd) {
        case "exit": case "quit": case "q": await coworkStop(true); discordClear(); screen.quit(); return;
        case "help":
          screen.sys("Commandes :");
          COMMANDS.forEach((c) => screen.sys(`  ${c.name} — ${c.desc}`));
          return;
        case "clear":
          if (!ephemeralClient) {
            localConversationClear(getSessionId());
            localChatClear(getSessionId());
          }
          screen.resetConversationView();
          screen.render();
          return;
        case "queue": {
          const ql = screen.queue || [];
          if (!arg) {
            if (!ql.length) { screen.sys("File d'attente vide. Tape un message pendant qu'Aura travaille pour l'ajouter."); return; }
            screen.sys(`File d'attente (${ql.length}) :`);
            ql.forEach((m, i) => screen.sys(`  ${i + 1}. ${String(m).replace(/\s+/g, " ").slice(0, 200)}`));
            screen.sys("Pour la vider : /queue clear");
            return;
          }
          if (/^(clear|vider|vide|reset)$/i.test(arg)) {
            const n = ql.length;
            screen.queue = [];
            screen.sys(n ? `File d'attente vidée (${n}).` : "File d'attente déjà vide.");
            screen.render();
            return;
          }
          screen.sys("Usage : /queue [clear]");
          return;
        }
        case "delete":
          await screen.handleDeleteCommand(arg);
          return;
        case "new":
          try {
            const id = await newSession(state.key, state.model);
            screen.resetConversationView();
            screen.sys("Nouvelle conversation : " + id);
            await screen.refreshQuota();
            screen.render();
          } catch (e) { screen.sys("Erreur : " + e.message); }
          return;
        case "model": case "models": case "compare":
          screen.sys(`${AURA_NAME} est propulsée par ${AUTOAI_PRODUCT} (produit de ${AUTOAI_VENDOR}) — rien à régler.`);
          return;
        case "effort":
          if (!arg) {
            pickModal("Effort", EFFORTS, state.effort, (v) => {
              state.effort = v; saveCfg();
              discordPresence(AURA_NAME, v);
              screen.sys("Effort : " + v);
              screen.render();
            });
            return;
          }
          if (!EFFORTS.includes(arg)) { screen.sys("Effort inconnu. Valides : " + EFFORTS.join(", ")); return; }
          state.effort = arg; saveCfg();
          discordPresence(AURA_NAME, arg);
          screen.sys("Effort : " + arg);
          screen.render();
          return;
        case "quota": {
          const sid = getSessionId();
          if (!sid) { screen.sys("Aucune conversation active."); return; }
          try {
            const q = await api("/api/quota/" + sid, null, state.key, "GET");
            if (q && q.unlimited) { screen.sys(`Quota illimité — ${AUTOAI_PRODUCT} (produit de ${AUTOAI_VENDOR})`); return; }
            screen.sys(`Tokens ${q.tokens_remaining}/${q.token_limit}` + (q.locked ? ` — verrouillé ~${q.retry_after_min} min` : ""));
          } catch (e) { screen.sys("Erreur : " + e.message); }
          return;
        }
        case "image": {
          if (!arg) { screen.sys("Usage : /image <description>"); return; }
          let sid = getSessionId();
          screen.busy = true;
          try {
            if (!sid) sid = await newSession(state.key, state.model);
            screen.sys("Génération de l'image...");
            const d = await api("/api/image", { prompt: arg, session_id: sid }, state.key);
            screen.assistant(`![image](${d.image_url})`);
            await screen.refreshQuota();
            notifyTaskDone("Image générée : " + arg);
          } catch (e) { screen.sys("Erreur : " + e.message); }
          screen.busy = false;
          screen.render();
          return;
        }
        case "image13": {
          if (!arg) { screen.sys("Usage : /image13 <description>"); return; }
          screen.sys("Aura 1.3 Image n'est plus disponible sur le serveur. Utilise /image à la place.");
          screen.render();
          return;
        }
        case "copy": {
          const payload = copyPayload(screen.messages, arg);
          if (!payload) { screen.sys("Rien à copier."); return; }
          try {
            copyToClipboard(payload.text);
            screen.sys(payload.kind === "all" ? "Conversation copiée (texte entier)." : "Réponse copiée.");
          } catch (e) { screen.sys("Copie impossible : " + e.message); }
          return;
        }
        case "export": {
          const parts = (arg || "").split(/\s+/).filter(Boolean);
          let fmt = "md";
          if (parts.length && ["md", "html", "txt"].includes(parts[0].toLowerCase())) fmt = parts.shift().toLowerCase();
          const fname = parts.join(" ") || `aura-export.${fmt}`;
          const body = fmt === "html" ? exportHtml(screen.messages) : fmt === "txt" ? exportTxt(screen.messages) : "# Conversation AuraCode\n\n" + screen.messages.map((m) =>
            m.role === "user" ? `**Toi :** ${m.text}` : m.role === "assistant" ? `**Aura :** ${m.text}` : m.role === "tool" ? `⚙ ${m.name} : ${(m.output || "").slice(0, 500)}` : `_${m.text}_`
          ).join("\n\n");
          try {
            const fp = path.resolve(process.cwd(), fname);
            fs.writeFileSync(fp, body);
            screen.sys("Exporté : " + fp);
          } catch (e) { screen.sys("Erreur : " + e.message); }
          return;
        }
        case "theme": {
          const names = Object.keys(THEMES);
          if (arg === "surprise") {
            const pool = names.filter((n) => n !== (state.theme || "pastel"));
            const pick = pool[Math.floor(Math.random() * pool.length)];
            Object.assign(P, THEMES[pick]);
            state.theme = pick;
            saveCfg();
            screen.sys("Thème surprise : " + pick);
            screen.render();
            return;
          }
          if (!arg) {
            pickModal("Thème", names, state.theme || "pastel", (v) => {
              Object.assign(P, THEMES[v]);
              state.theme = v;
              saveCfg();
              screen.sys("Thème : " + v);
              screen.render();
            });
            return;
          }
          if (!THEMES[arg]) { screen.sys("Thème inconnu. Dispos : " + names.join(", ")); return; }
          Object.assign(P, THEMES[arg]);
          state.theme = arg;
          saveCfg();
          screen.sys("Thème : " + arg);
          screen.render();
          return;
        }
        case "lang": {
          if (!arg) {
            pickModal("Langue", LANGS, state.lang || "fr", (v) => {
              state.lang = v; saveCfg();
              screen.sys("Langue : " + v);
              screen.render();
            });
            return;
          }
          if (!LANGS.includes(arg)) { screen.sys("Langue inconnue. Valides : fr, en"); return; }
          state.lang = arg; saveCfg();
          screen.sys("Langue : " + arg);
          screen.render();
          return;
        }
        case "sessions": {
          const mode = String(arg || "").toLowerCase();
          if (mode === "panel" || mode === "panneau") { await screen.toggleSidebar(); return; }
          await screen.openSessionsPicker();
          return;
        }
        case "account": {
          await screen.toggleAccount();
          return;
        }
        case "retry": {
          if (!screen.lastPrompt) { screen.sys("Rien à relancer."); return; }
          for (let i = screen.messages.length - 1; i >= 0; i--) {
            if (screen.messages[i].role === "assistant") { screen.messages.splice(i, 1); break; }
          }
          saveConversation();
          line = screen.lastPrompt;
          skipPush = true;
          break;
        }
        case "compact": {
          const parts = String(arg || "").split(/\s+/).filter(Boolean);
          const resume = parts.includes("resume");
          const nn = parseInt(parts.find((p) => /^\d+$/.test(p)) || "", 10);
          const n = Math.max(2, Math.min(100, nn || 20));
          if (screen.messages.length <= n) { screen.sys("Rien à compacter."); return; }
          if (resume) {
            const dropped = screen.messages.splice(0, screen.messages.length - n);
            let sid = getSessionId();
            screen.busy = true; screen.render();
            try {
              if (!sid) sid = await newSession(state.key, state.model);
              const d = await api("/api/chat", {
                message: "Résume cette conversation en 8 lignes max (faits + décisions, style télégraphique). Réponds QUE le résumé :",
                session_id: sid, model: AUTOAI_DEFAULT_MODEL, effort: "low",
                history: dropped.slice(-12).map((m) => ({ role: m.role === "assistant" ? "assistant" : "user", content: String(m.text || m.output || "").slice(0, 600) })),
              }, state.key);
              screen.messages.unshift({ role: "system", text: "📌 Mémoire : " + String(d.reply || "").trim().slice(0, 1200) });
              screen.sys(`Compacté + résumé (${dropped.length} blocs → mémoire).`);
              notifyTaskDone("Conversation compactée.");
            } catch (e) {
              screen.sys("Résumé impossible (" + e.message + "), compactage simple.");
            }
            screen.busy = false;
            await screen.refreshQuota();
            screen.render();
            saveConversation();
            return;
          }
          screen.messages.splice(0, screen.messages.length - n);
          screen.sys(`Historique compacté : ${n} derniers blocs.`);
          screen.render();
          saveConversation();
          return;
        }
        case "stats": {
          const users = screen.messages.filter((m) => m.role === "user").length;
          const bots = screen.messages.filter((m) => m.role === "assistant").length;
          const tools = screen.messages.filter((m) => m.role === "tool").length;
          screen.sys(`Session ${(getSessionId() || "—").slice(0, 8)} • ${screen.messages.length} blocs (${users} toi / ${bots} Aura / ${tools} outils)`);
          screen.sys(`${AURA_NAME} • ${state.effort} • ${state.lang || "fr"} • ${screen.quotaText || "quota ?"}`);
          return;
        }
        case "doctor": {
          screen.busy = true; screen.render();
          const ok = await autoaiHealth(8000);
          screen.sys(ok ? `API ${API} (${AUTOAI_PRODUCT}, produit de ${AUTOAI_VENDOR}) : OK` : `API ${API} (${AUTOAI_PRODUCT}) : injoignable`);
          screen.sys("Clé : " + (state.key ? "présente" : "absente"));
          screen.sys(`Node ${process.version} • ${process.platform} • ${process.cwd()}`);
          screen.sys(`Build : ${buildId()} (vérifie quel code tourne vraiment)`);
          try {
            const probe = path.join(process.cwd(), ".aura-write-test");
            fs.writeFileSync(probe, "ok");
            fs.unlinkSync(probe);
            screen.sys("Disque : écriture OK ici");
          } catch (e) { screen.sys("Disque : écriture IMPOSSIBLE (" + e.message + ")"); }
          screen.busy = false; screen.render();
          return;
        }
        case "bash": {
          if (!arg) { screen.sys("Usage : /bash <commande>"); return; }
          if ((screen.denied || {}).exec) { screen.sys("Refusé par règle auto (exec). /auto exec ask pour réactiver."); return; }
          screen.sys("$ " + arg);
          if (!(await screen.confirm("Exécuter ?"))) { screen.sys("Annulé."); return; }
          const t0 = Date.now();
          const res = await shellOut(arg);
          screen.tool("bash", true, (Date.now() - t0) / 1000, "$ " + arg + "\n" + res);
          return;
        }
        case "read": {
          if (!arg) { screen.sys("Usage : /read <chemin>"); return; }
          try {
            const abs = inside(arg);
            const content = fs.readFileSync(abs, "utf8").slice(0, 6000);
            screen.tool("read " + arg, true, null, content);
          } catch (e) { screen.tool("read " + arg, false, null, e.message); }
          return;
        }
        case "ls": {
          try {
            const dir = inside(arg || ".");
            const entries = fs.readdirSync(dir, { withFileTypes: true });
            screen.tool("ls " + (arg || "."), true, null, entries.map((e) => (e.isDirectory() ? e.name + "/" : e.name)).join("\n") || "(vide)");
          } catch (e) { screen.tool("ls", false, null, e.message); }
          return;
        }
        case "write": {
          if (!arg) { screen.sys("Usage : /write <chemin>  (puis ton texte, /end pour sauver)"); return; }
          try { inside(arg); } catch (e) { screen.sys("Refusé : " + e.message); return; }
          screen.pendingWrite = { path: arg, lines: [] };
          screen.sys(`Écriture de ${arg} — envoie le contenu (même multiligne), termine par /end.`);
          screen.render();
          return;
        }
        case "end": {
          const pw = screen.pendingWrite;
          if (!pw) { screen.sys("Rien en cours d'écriture."); return; }
          screen.pendingWrite = null;
          const content = pw.lines.join("\n");
          const abs = path.resolve(process.cwd(), pw.path);
          try {
            inside(pw.path);
            let existed = false, prev = "";
            try { prev = fs.readFileSync(abs, "utf8"); existed = true; } catch { /* nouveau */ }
            snapshotFile(abs, getSessionId());
            fs.mkdirSync(path.dirname(abs), { recursive: true });
            fs.writeFileSync(abs, content);
            screen.undoStack.push({ path: pw.path, existed, content: prev });
            if (screen.undoStack.length > 10) screen.undoStack.shift();
            screen.tool("write " + pw.path, true, null, (existed ? paintDiff(diffLines(prev, content)).split("\n").slice(0, 10).join("\n") + "\n" : "") + `${content.length} caractères écrits (/undo pour annuler)`);
          } catch (e) { screen.tool("write " + pw.path, false, null, e.message); }
          return;
        }
        case "run": {
          const blk = findCodeBlock(screen);
          if (!blk) { screen.sys("Aucun bloc de code à exécuter."); return; }
          screen.sys(`Bloc ${blk.lang || "?"} détecté (${blk.code.length} caractères).`);
          if ((screen.denied || {}).exec) { screen.sys("Refusé par règle auto (exec). /auto exec ask pour réactiver."); return; }
          if (!(await screen.confirm("Exécuter ?"))) { screen.sys("Annulé."); return; }
          const runners = {
            js: ["node", ".js"], javascript: ["node", ".js"],
            py: ["python", ".py"], python: ["python", ".py"],
            ps1: ["powershell", ".ps1"], powershell: ["powershell", ".ps1"],
            sh: ["bash", ".sh"], bash: ["bash", ".sh"],
          };
          const r = runners[blk.lang];
          if (!r) { screen.sys("Langage non exécutable ici — utilise /bash pour forcer."); return; }
          const tmp = path.join(os.tmpdir(), `aura-run-${Date.now()}${r[1]}`);
          try {
            fs.writeFileSync(tmp, blk.code);
            const t0 = Date.now();
            const res = await shellOut(`${r[0]} "${tmp}"`);
            screen.tool("run " + blk.lang, true, (Date.now() - t0) / 1000, res);
          } catch (e) { screen.tool("run", false, null, e.message); }
          finally { try { fs.unlinkSync(tmp); } catch { /* ignore */ } }
          return;
        }
        case "undo": {
          const u = screen.undoStack.pop();
          if (!u) { screen.sys("Rien à annuler."); return; }
          try {
            if (!u.existed) fs.unlinkSync(path.resolve(process.cwd(), u.path));
            else fs.writeFileSync(path.resolve(process.cwd(), u.path), u.content);
            screen.sys("Annulé : " + u.path);
          } catch (e) { screen.sys("Undo impossible : " + e.message); }
          screen.render();
          return;
        }
        case "search": {
          if (!arg) { screen.sys("Usage : /search <motif> [dossier]"); return; }
          const [pattern, dir] = arg.split(/\s+/);
          try {
            const t0 = Date.now();
            const res = await TOOLS.search.run({ pattern, path: dir || "." });
            screen.tool("search", true, (Date.now() - t0) / 1000, res);
          } catch (e) { screen.tool("search", false, null, e.message); }
          return;
        }
        case "open": {
          if (!arg) { screen.sys("Usage : /open <chemin>"); return; }
          try {
            const res = await TOOLS.open_file.run({ path: arg }, {
              confirm: (q, always) => screen.confirm(q, always),
      permitted: (n) => !!(screen.permits || {})[n],
      denied: screen.denied || {},
      permit: (n) => { screen.permits = screen.permits || {}; screen.permits[n] = true; try { screen.saveRules && screen.saveRules(); } catch { /* ignore */ } },
              sys: (t) => screen.sys(t),
            });
            screen.sys(res);
          } catch (e) { screen.sys("Erreur : " + e.message); }
          return;
        }
        case "sysinfo": {
          try {
            const res = await TOOLS.sysinfo.run({});
            screen.tool("sysinfo", true, null, res);
          } catch (e) { screen.tool("sysinfo", false, null, e.message); }
          return;
        }
        case "uninstall": {
          const info = detectInstall();
          const plan = uninstallPlan(info);
          screen.sys("Désinstallation (" + info.kind + (info.dir ? " : " + info.dir : "") + ").");
          plan.removePaths.forEach((p) => screen.sys("  Supprimé : " + p));
          if (!(await screen.confirm("Désinstaller AuraCode ?"))) { screen.sys("Annulé."); return; }
          const wipe = await screen.confirm("Supprimer aussi ~/.auracode (réglages, historique) ?");
          if (info.kind === "npm") {
            screen.busy = true; screen.sys("npm rm -g auracode ..."); screen.render();
            const nr = npmRmGlobal();
            screen.sys(nr.msg);
            screen.busy = false; screen.render();
          }
          if (process.platform !== "win32") {
            for (const p of plan.removePaths) { try { fs.rmSync(p, { recursive: true, force: true }); screen.sys("OK : " + p); } catch (e) { screen.sys("ECHEC : " + p); } }
            screen.sys("(pense à retirer les dossiers AuraCode de ton PATH shell)");
            if (wipe) { try { fs.rmSync(HOME, { recursive: true, force: true }); screen.sys("Données supprimées."); } catch (e) { screen.sys("Données : " + e.message); } }
            screen.sys("Désinstallé. Quitte et vérifie dans un nouveau terminal.");
            screen.render();
            return;
          }
          const logFile = path.join(os.tmpdir(), "auracode-uninstall-" + process.pid + ".log");
          const ps1 = buildUninstallerPs({ pid: process.pid, removePaths: plan.removePaths, rmdirParents: plan.rmdirParents, pathStrip: plan.pathStrip, wipeData: wipe, homeDir: HOME, logFile });
          const file = path.join(os.tmpdir(), "auracode-uninstall-" + process.pid + ".ps1");
          fs.writeFileSync(file, ps1);
          const { spawn } = require("child_process");
          spawn("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", file], { detached: true, stdio: "ignore" }).unref();
          screen.sys("Désinstallé. Fermeture... (log : " + logFile + ")");
          screen.render();
          setTimeout(() => { screen.quit(); setTimeout(() => process.exit(0), 400); }, 600);
          return;
        }
        case "update": {
          // Barre de progression animée (au moins 3 s), mise à jour puis relance automatique.
          let stage = "Recherche de mise à jour…";
          let exeSwap = null;
          let resultInfo = null;
          const work = Promise.resolve().then(() => selfUpdate(true, {
            deferRestart: true,
            onStage: (s) => { if (s) stage = String(s); },
            onExeReady: (info) => { exeSwap = info; },
            onResult: (r) => { resultInfo = r; },
          })).catch((e) => {
            const msg = e && e.message ? e.message : String(e);
            resultInfo = { status: "error", error: msg, text: "Échec : " + msg };
            return resultInfo.text;
          });
          const anim = await runUpdateAnimation(screen, work, {
            minMs: 3000, finishMs: 320,
            getStage: () => stage,
            isFailure: () => Boolean(resultInfo && resultInfo.status === "error"),
            errorStage: "Échec de la mise à jour…",
          });
          if (anim.cancelled || screen.stopped) { screen.updatePanel = null; return; }
          screen.updatePanel = null;
          screen.busy = false;
          if (anim.error && !resultInfo) {
            const msg = anim.error.message || String(anim.error);
            resultInfo = { status: "error", error: msg, text: "Échec : " + msg };
          }
          const lines = String(anim.result || "").split("\n").map((l) => l.trim()).filter(Boolean);
          if (!lines.length) lines.push("Vérification impossible (réseau ?). Réessaie /update.");
          const info = resultInfo || { status: "error" };
          if (info.status === "updated" || (info.status === "uptodate" && !screen.securityRequired)) {
            screen.updateAvailable = null;
            if (info.status === "updated") {
              try { notifyTaskDone("Mis à jour vers " + (info.version || "la dernière version") + "."); } catch { /* ignore */ }
            }
            const relaunched = relaunchAuraCode(screen, { exeSwap });
            if (relaunched && relaunched.error) {
              screen.busy = false;
              screen.sys("Relance impossible : " + relaunched.error + " Relance AuraCode à la main.");
              screen.render();
            }
            return;
          }
          lines.forEach((l) => screen.sys(l));
          if (screen.securityRequired) screen.sys(securityLockMessage(screen.securityRequired));
          screen.render();
          return;
        }
        case "calc": {
          if (!arg) { screen.sys("Usage : /calc <expression>  (ex : /calc (2+3)*4, sqrt(16))"); return; }
          try {
            const v = calcExpr(arg);
            screen.tool("calc", true, null, `${arg} = ${Math.round(v * 1e6) / 1e6}`);
          } catch (e) { screen.tool("calc", false, null, e.message); }
          return;
        }
        case "meteo": {
          const city = arg || "Paris";
          screen.busy = true; screen.render();
          try {
            const ctrl = new AbortController();
            const t = setTimeout(() => ctrl.abort(), 10000);
            const r = await fetch(`https://wttr.in/${encodeURIComponent(city)}?format=3&lang=fr`, { signal: ctrl.signal, headers: { "User-Agent": "auracode" } });
            clearTimeout(t);
            const txt = (await r.text()).trim();
            if (!r.ok || !txt) throw new Error("météo indisponible");
            screen.tool("météo " + city, true, null, txt);
          } catch (e) { screen.tool("météo", false, null, e.message); }
          screen.busy = false; screen.render();
          return;
        }
        case "trad": {
          const parts = arg.split(/\s+/).filter(Boolean);
          if (parts.length < 3) { screen.sys("Usage : /trad <src> <dst> <texte>  (ex : /trad fr en bonjour)"); return; }
          const src = parts[0], dst = parts[1], text = parts.slice(2).join(" ");
          screen.busy = true; screen.render();
          try {
            const ctrl = new AbortController();
            const t = setTimeout(() => ctrl.abort(), 10000);
            const r = await fetch(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=${encodeURIComponent(src)}|${encodeURIComponent(dst)}`, { signal: ctrl.signal, headers: { "User-Agent": "auracode" } });
            clearTimeout(t);
            const j = await r.json().catch(() => ({}));
            const out = (j.responseData && j.responseData.translatedText) || "";
            if (!r.ok || !out) throw new Error((j.responseStatus && String(j.responseStatus)) || "traduction impossible");
            screen.tool(`trad ${src}→${dst}`, true, null, out);
          } catch (e) { screen.tool("trad", false, null, e.message); }
          screen.busy = false; screen.render();
          return;
        }
        case "timer": {
          if (!arg) { screen.sys("Usage : /timer <durée> [label]  (ex : /timer 25m repos)"); return; }
          const [d, ...rest] = arg.split(/\s+/);
          try {
            startTimer(screen, parseDur(d), rest.join(" ") || "minuteur");
            screen.sys("Minuteur lancé.");
          } catch (e) { screen.sys("Erreur : " + e.message); }
          return;
        }
        case "stoptimer": stopTimer(screen); return;
        case "note": {
          if (!arg) { screen.sys("Usage : /note <texte>"); return; }
          const arr = loadList(NOTES_FILE);
          arr.push({ t: Date.now(), text: arg });
          saveList(NOTES_FILE, arr);
          screen.sys(`Noté (#${arr.length}).`);
          return;
        }
        case "notes": {
          const arr = loadList(NOTES_FILE);
          if (!arr.length) { screen.sys("Aucune note. /note <texte> pour ajouter."); return; }
          const rows = [`🗒 Notes (${arr.length})`, ...arr.slice(-10).map((n, i) => `  ${i + 1}. ${String(n.text).slice(0, 60)}`)];
          screen.tool("notes", true, null, rows.join("\n"));
          return;
        }
        case "unnote": {
          const n = parseInt(arg, 10);
          const arr = loadList(NOTES_FILE);
          if (!n || n < 1 || n > arr.length) { screen.sys("Usage : /unnote <numéro> (voir /notes)"); return; }
          const gone = arr.splice(n - 1, 1)[0];
          saveList(NOTES_FILE, arr);
          screen.sys("Supprimé : " + String(gone.text).slice(0, 80));
          return;
        }
        case "todo": {
          if (!arg) { screen.sys("Usage : /todo <texte>"); return; }
          const arr = loadList(TODOS_FILE);
          arr.push({ t: Date.now(), text: arg, done: false });
          saveList(TODOS_FILE, arr);
          screen.sys(`À faire (#${arr.length}).`);
          return;
        }
        case "todos": {
          const arr = loadList(TODOS_FILE);
          if (!arr.length) { screen.sys("Rien à faire. /todo <texte> pour ajouter."); return; }
          const rows = [`☑ Todos (${arr.filter((x) => x.done).length}/${arr.length})`];
          arr.slice(-10).forEach((x, i) => rows.push(`  ${x.done ? "☑" : "☐"} ${i + 1}. ${String(x.text).slice(0, 55)}`));
          screen.tool("todos", true, null, rows.join("\n"));
          return;
        }
        case "todook": {
          const n = parseInt(arg, 10);
          const arr = loadList(TODOS_FILE);
          if (!n || n < 1 || n > arr.length) { screen.sys("Usage : /todook <numéro>"); return; }
          arr[n - 1].done = true;
          saveList(TODOS_FILE, arr);
          screen.sys("Fait ✓ (#" + n + ").");
          return;
        }
        case "tododel": {
          const n = parseInt(arg, 10);
          const arr = loadList(TODOS_FILE);
          if (!n || n < 1 || n > arr.length) { screen.sys("Usage : /tododel <numéro>"); return; }
          const gone = arr.splice(n - 1, 1)[0];
          saveList(TODOS_FILE, arr);
          screen.sys("Supprimé : " + String(gone.text).slice(0, 80));
          return;
        }
        case "ping": {
          try {
            const t0 = Date.now();
            const st = await fetch(AUTOAI_ORIGIN + "/health").then((r) => r.status).catch(() => 0);
            screen.sys(`AutoAI : HTTP ${st} en ${Date.now() - t0} ms`);
          } catch (e) { screen.sys("Ping impossible : " + e.message); }
          return;
        }
        case "top": {
          const n = Math.max(1, Math.min(20, parseInt(arg, 10) || 10));
          const files = topFiles(process.cwd(), n);
          screen.tool("top", true, null, files.map((f) => `${fmtSize(f.size)}  ${f.name}`).join("\n") || "(vide)");
          return;
        }
        case "find": {
          if (!arg) { screen.sys("Usage : /find <mot>"); return; }
          const hits = findMatches(screen.messages, arg);
          if (!hits.length) { screen.sys(`Aucun résultat pour « ${arg} ».`); return; }
          screen.sys(`${hits.length} résultat(s) :`);
          hits.slice(-10).forEach((h) => screen.sys(`  #${h.i} [${h.role}] …${h.snippet}…`));
          return;
        }
        case "whoami": {
          try {
            const me = await api("/api/me", null, state.key, "GET");
            screen.sys(`Mode local (sans compte VTH) • utilisateur : ${whoami()} • ${me.sessions || 0} conv locale(s) • fournisseur ${me.provider || AUTOAI_PRODUCT}`);
          } catch (e) { screen.sys("Erreur : " + e.message); }
          return;
        }
        case "banner": {
          screen.messages.push({ role: "art", text: ART_LINES.join("\n"), time: timeStr() });
          if (screen.messages.length > 300) screen.messages.splice(0, screen.messages.length - 300);
          screen.sys(`v${PKG.version} — Aura by VTH Group`);
          screen.render();
          return;
        }
        case "de": {
          const f = Math.max(2, parseInt(arg, 10) || 6);
          screen.sys(`🎲 ${1 + Math.floor(Math.random() * f)} (d${f})`);
          return;
        }
        case "piece": {
          screen.sys(`🪙 ${Math.random() < 0.5 ? "Pile" : "Face"}`);
          return;
        }
        case "head":
        case "tail": {
          const parts = arg.split(/\s+/).filter(Boolean);
          let n = 20, p = "";
          if (parts.length && /^\d+$/.test(parts[0])) { n = Math.max(1, Math.min(200, parseInt(parts[0], 10))); p = parts.slice(1).join(" "); }
          else p = arg;
          if (!p) { screen.sys(`Usage : /${cmd} [n] <fichier>`); return; }
          try {
            const lines = fs.readFileSync(inside(p), "utf8").split("\n");
            const sel = cmd === "head" ? lines.slice(0, n) : lines.slice(-n);
            screen.tool(`${cmd} ${p}`, true, null, sel.join("\n").slice(0, 4000));
          } catch (e) { screen.tool(cmd, false, null, e.message); }
          return;
        }
        case "wc": {
          if (!arg) { screen.sys("Usage : /wc <fichier>"); return; }
          try {
            const c = fs.readFileSync(inside(arg), "utf8");
            const words = (c.match(/\S+/g) || []).length;
            screen.sys(`${arg} : ${c ? c.split("\n").length : 0} lignes • ${words} mots • ${c.length} caractères`);
          } catch (e) { screen.sys("Erreur : " + e.message); }
          return;
        }
        case "diff": {
          const parts = arg.split(/\s+/).filter(Boolean);
          if (parts.length < 2) { screen.sys("Usage : /diff <fichier1> <fichier2>"); return; }
          try {
            const a = fs.readFileSync(inside(parts[0]), "utf8");
            const b = fs.readFileSync(inside(parts.slice(1).join(" ")), "utf8");
            screen.tool("diff", true, null, paintDiff(diffLines(a, b)));
          } catch (e) { screen.tool("diff", false, null, e.message); }
          return;
        }
        case "env": {
          const rows = Object.keys(process.env).sort()
            .filter((k) => !/^(PATH|Path)$/.test(k)).slice(0, 60)
            .map((k) => /KEY|TOKEN|SECRET|PASS|PWD|AUTH/i.test(k) ? `${k}=***` : `${k}=${String(process.env[k]).slice(0, 80)}`);
          screen.tool("env", true, null, rows.join("\n"));
          return;
        }
        case "disk": {
          const u = diskUsage(process.cwd());
          screen.sys(`Dossier : ${fmtSize(u.bytes)} • ${u.files} fichiers${u.capped ? " (plafonné)" : ""}`);
          return;
        }
        case "count": {
          const rows = countLoc(process.cwd());
          if (!rows.length) { screen.sys("Aucun code détecté."); return; }
          screen.tool("loc", true, null, rows.map(([ext, s]) => `${ext} — ${s.files} fichiers, ${s.lines} lignes`).join("\n"));
          return;
        }
        case "tree": {
          const depth = Math.max(1, Math.min(6, parseInt(arg, 10) || 3));
          screen.tool("tree", true, null, treeStr(process.cwd(), depth) || "(vide)");
          return;
        }
        case "recent": {
          const n = Math.max(1, Math.min(20, parseInt(arg, 10) || 10));
          const all = [];
          const walk = (d, depth) => {
            if (depth > 4 || all.length > 500) return;
            let entries = [];
            try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
            for (const e of entries) {
              if (e.name === "node_modules" || e.name === ".git") continue;
              const full = path.join(d, e.name);
              try {
                const st = fs.statSync(full);
                if (st.isDirectory()) walk(full, depth + 1);
                else if (st.isFile()) all.push({ p: path.relative(process.cwd(), full), m: st.mtimeMs });
              } catch { /* ignore */ }
            }
          };
          walk(process.cwd(), 0);
          all.sort((a, b) => b.m - a.m);
          screen.tool("recent", true, null, all.slice(0, n).map((f) => `${new Date(f.m).toLocaleString("fr-FR")}  ${f.p}`).join("\n") || "(vide)");
          return;
        }
        case "zip": {
          const parts = arg.split(/\s+/).filter(Boolean);
          if (!parts.length) { screen.sys("Usage : /zip <dossier|fichier> [archive.zip]"); return; }
          const src = inside(parts[0]);
          const dest = parts[1] ? path.resolve(process.cwd(), parts[1]) : src + ".zip";
          screen.busy = true; screen.render();
          try {
            if (process.platform === "win32") execSync(`powershell -NoProfile -Command "Compress-Archive -Path '${src.replace(/'/g, "''")}' -DestinationPath '${dest.replace(/'/g, "''")}' -Force"`, { timeout: 60000 });
            else execSync(`zip -qr "${dest.replace(/"/g, '\\"')}" "${src.replace(/"/g, '\\"')}"`, { timeout: 60000 });
            screen.sys("Archivé : " + dest);
          } catch (e) { screen.sys("Erreur : " + e.message); }
          screen.busy = false; screen.render();
          return;
        }
        case "unzip": {
          const parts = arg.split(/\s+/).filter(Boolean);
          if (!parts.length) { screen.sys("Usage : /unzip <archive> [dossier]"); return; }
          const src = inside(parts[0]);
          const dest = parts[1] ? path.resolve(process.cwd(), parts[1]) : process.cwd();
          try {
            if (process.platform === "win32") execSync(`powershell -NoProfile -Command "Expand-Archive -Path '${src.replace(/'/g, "''")}' -DestinationPath '${dest.replace(/'/g, "''")}' -Force"`, { timeout: 60000 });
            else execSync(`unzip -oq "${src.replace(/"/g, '\\"')}" -d "${dest.replace(/"/g, '\\"')}"`, { timeout: 60000 });
            screen.sys("Extrait vers : " + dest);
          } catch (e) { screen.sys("Erreur : " + e.message); }
          return;
        }
        case "serve": {
          if (screen.serve) { screen.sys(`Déjà en ligne : http://127.0.0.1:${screen.servePort}/ (/unserve)`); return; }
          const parts = arg.split(/\s+/).filter(Boolean);
          const port = Math.max(1024, Math.min(9999, parseInt(parts[0], 10) || 8080));
          const root = parts[1] ? inside(parts[1]) : process.cwd();
          const http = require("http");
          const srv = http.createServer((req, res) => {
            try {
              const urlPath = decodeURIComponent((req.url || "/").split("?")[0]);
              const fp = path.resolve(root, "." + urlPath);
              if (!fp.startsWith(root)) { res.writeHead(403); res.end("?"); return; }
              const st = fs.statSync(fp);
              if (st.isDirectory()) {
                const items = fs.readdirSync(fp).map((e) => `<li><a href="${path.posix.join(urlPath, e)}">${escapeHtml(e)}</a></li>`).join("");
                res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
                res.end(`<ul>${items}</ul>`);
                return;
              }
              res.writeHead(200, { "Content-Type": MIME[path.extname(fp).toLowerCase()] || "application/octet-stream" });
              fs.createReadStream(fp).pipe(res);
            } catch { try { res.writeHead(404); res.end("?"); } catch { /* ignore */ } }
          });
          srv.listen(port, "127.0.0.1", () => {
            screen.serve = srv; screen.servePort = port;
            screen.sys(`Servi : http://127.0.0.1:${port}/ ← ${root} (/unserve pour couper)`);
            screen.render();
          });
          srv.on("error", (e) => screen.sys("Serveur impossible : " + e.message));
          return;
        }
        case "unserve": {
          if (!screen.serve) { screen.sys("Aucun serveur."); return; }
          try { screen.serve.close(); } catch { /* ignore */ }
          screen.serve = null;
          screen.sys("Serveur coupé.");
          screen.render();
          return;
        }
        case "explain": {
          let code = "", label = "";
          if (arg) {
            try { code = fs.readFileSync(inside(arg), "utf8").slice(0, 6000); label = arg; }
            catch (e) { screen.sys("Lecture impossible : " + e.message); return; }
          } else {
            const blk = findCodeBlock(screen);
            if (!blk) { screen.sys("Usage : /explain <fichier> (ou après un bloc de code)"); return; }
            code = blk.code; label = "dernier bloc " + (blk.lang || "");
          }
          screen.busy = true; screen.render();
          try {
            screen.sys("Explication de " + label + "...");
            await askModel(screen, state, `Explique ce code simplement, partie par partie (rôle, points clés, pièges) :\n\`\`\`\n${code.slice(0, 5000)}\n\`\`\``, state.model);
          } catch (e) { screen.sys("Erreur : " + e.message); }
          screen.busy = false; screen.render();
          return;
        }
        case "test": {
          let cmd = "";
          if (fs.existsSync("package.json")) cmd = "npm test";
          else if (fs.existsSync("pytest.ini") || fs.existsSync("tests") || fs.existsSync("requirements.txt")) cmd = "python -m pytest -q";
          else if (fs.existsSync("Cargo.toml")) cmd = "cargo test";
          else if (fs.existsSync("go.mod")) cmd = "go test ./...";
          if (!cmd) { screen.sys("Aucun runner détecté (npm/pytest/cargo/go)."); return; }
          screen.sys("$ " + cmd);
          if (!(await screen.confirm("Exécuter les tests ?"))) { screen.sys("Annulé."); return; }
          const t0 = Date.now();
          const res = await shellOut(cmd, 120000);
          screen.tool("test", true, (Date.now() - t0) / 1000, res);
          notifyTaskDone("Tests terminés : " + cmd);
          return;
        }
        case "git": {
          try {
            const br = gitBranch() || "?";
            const st = execSync("git status --short", { cwd: process.cwd(), timeout: 5000 }).toString().slice(0, 2000);
            screen.tool("git " + br, true, null, st.trim() || "(propre)");
          } catch (e) { screen.tool("git", false, null, "pas un dépôt git ?"); }
          return;
        }
        case "commit": {
          let diff = "";
          try { diff = execSync("git diff --cached", { cwd: process.cwd(), timeout: 5000, maxBuffer: 1024 * 200 }).toString().slice(0, 4000); } catch { /* ignore */ }
          if (!diff.trim()) {
            try { diff = execSync("git diff", { cwd: process.cwd(), timeout: 5000, maxBuffer: 1024 * 200 }).toString().slice(0, 4000); } catch { /* ignore */ }
          }
          if (!diff.trim()) { screen.sys("Rien à commiter."); return; }
          screen.busy = true; screen.render();
          try {
            await askModel(screen, state, "Propose UN message de commit conventionnel en français (<72 caractères) pour ce diff. Réponds QUE le message, sans guillemets :\n```\n" + diff + "\n```", state.model);
          } catch (e) { screen.sys("Erreur : " + e.message); }
          screen.busy = false; screen.render();
          return;
        }
        case "history": {
          if (!screen.hist.length) { screen.sys("Historique vide."); return; }
          const from = Math.max(0, screen.hist.length - 15);
          screen.hist.slice(from).forEach((h, i) => screen.sys(`  ${from + i + 1}. ${String(h).slice(0, 70)}`));
          return;
        }
        case "share": {
          screen.busy = true; screen.render();
          try {
            const ctrl = new AbortController();
            const t = setTimeout(() => ctrl.abort(), 15000);
            const r = await fetch("https://paste.rs", { method: "POST", signal: ctrl.signal, headers: { "Content-Type": "text/markdown", "User-Agent": "auracode" }, body: exportTxt(screen.messages).slice(0, 100000) });
            clearTimeout(t);
            const url = (await r.text()).trim();
            if (!r.ok || !url.startsWith("http")) throw new Error("partage impossible");
            screen.sys("Partagé : " + url);
          } catch (e) { screen.sys("Erreur : " + e.message); }
          screen.busy = false; screen.render();
          return;
        }
        case "uptime": {
          const s = Math.floor(process.uptime());
          const hh = String(Math.floor(s / 3600)).padStart(2, "0");
          const mm = String(Math.floor((s % 3600) / 60)).padStart(2, "0");
          const ss = String(s % 60).padStart(2, "0");
          screen.sys(`v${PKG.version} (build ${buildId()}) • Node ${process.version} • session ${hh}:${mm}:${ss} • ${screen.messages.length} blocs`);
          return;
        }
        case "prompt": {
          screen.sys("Protocole envoyé à " + AURA_NAME + " :");
          SYSTEM.split("\n").forEach((l) => screen.sys(l.trim() ? l : " "));
          return;
        }
        case "fix": {
          screen.sys("Diagnostic + réparation...");
          if (!state.key) { screen.sys("• pas de clé AutoAI : définis AUTOAI_API_KEY puis relance auracode."); }
          else {
            try {
              if (!getSessionId()) { await newSession(state.key, state.model); screen.sys("• session créée ✓"); }
              else screen.sys("• session OK");
            } catch (e) { screen.sys("• session : " + e.message); }
          }
          try {
            const v = await checkUpdate();
            if (v) { screen.updateAvailable = v; screen.sys(`• mise à jour dispo : ${v} (/update)`); }
            else screen.sys("• à jour ✓");
          } catch { /* ignore */ }
          screen.render();
          return;
        }
        case "date": {
          const d = new Date();
          screen.sys(d.toLocaleString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" }) + `  •  ${d.getTime()}`);
          return;
        }
        case "uuid": {
          screen.sys(crypto.randomUUID());
          return;
        }
        case "pass": {
          const n = Math.max(8, Math.min(64, parseInt(arg, 10) || 20));
          const s = crypto.randomBytes(48).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "").slice(0, n);
          screen.sys(`Mot de passe (${n}) : ${s}`);
          return;
        }
        case "encode":
        case "decode": {
          const parts = arg.split(/\s+/).filter(Boolean);
          const how = (parts[0] || "").toLowerCase();
          const text = parts.slice(1).join(" ");
          if (!["b64", "base64", "url", "hex"].includes(how) || !text) { screen.sys("Usage : /encode <b64|url|hex> <texte>  (idem /decode)"); return; }
          try {
            let out;
            const isEnc = cmd === "encode";
            if (how.startsWith("b")) out = isEnc ? Buffer.from(text, "utf8").toString("base64") : Buffer.from(text, "base64").toString("utf8");
            else if (how === "url") out = isEnc ? encodeURIComponent(text) : decodeURIComponent(text);
            else out = isEnc ? Buffer.from(text, "utf8").toString("hex") : Buffer.from(text, "hex").toString("utf8");
            screen.tool(cmd, true, null, out);
          } catch (e) { screen.tool(cmd, false, null, "Conversion impossible."); }
          return;
        }
        case "json": {
          if (!arg) { screen.sys("Usage : /json <texte json>"); return; }
          try { screen.tool("json", true, null, JSON.stringify(JSON.parse(arg), null, 2).slice(0, 3000)); }
          catch (e) { screen.tool("json", false, null, "JSON invalide."); }
          return;
        }
        case "upper": {
          if (!arg) { screen.sys("Usage : /upper <texte>"); return; }
          screen.sys(arg.toUpperCase());
          return;
        }
        case "lower": {
          if (!arg) { screen.sys("Usage : /lower <texte>"); return; }
          screen.sys(arg.toLowerCase());
          return;
        }
        case "len": {
          if (!arg) { screen.sys("Usage : /len <texte>"); return; }
          const words = (arg.match(/\S+/g) || []).length;
          screen.sys(`${arg.length} caractères • ${words} mots`);
          return;
        }
        case "slug": {
          if (!arg) { screen.sys("Usage : /slug <texte>"); return; }
          screen.sys(slugify(arg));
          return;
        }
        case "sort": {
          if (!arg) { screen.sys("Usage : /sort <a,b,c>"); return; }
          screen.sys(arg.split(",").map((x) => x.trim()).filter(Boolean).sort((a, b) => a.localeCompare(b, "fr")).join(", "));
          return;
        }
        case "shuffle": {
          if (!arg) { screen.sys("Usage : /shuffle <a,b,c>"); return; }
          const a = arg.split(",").map((x) => x.trim()).filter(Boolean);
          for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; }
          screen.sys(a.join(", "));
          return;
        }
        case "cal": {
          const now = new Date();
          screen.tool("calendrier", true, null, calMonth(now.getFullYear(), now.getMonth() + 1));
          return;
        }
        case "chrono": {
          const sub = (arg || "").toLowerCase();
          const fmtEl = (ms) => { const s = Math.floor(ms / 1000); return `${String(Math.floor(s / 3600)).padStart(2, "0")}:${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`; };
          if (sub === "stop") {
            if (!screen.chronoT) { screen.sys("Aucun chrono."); return; }
            screen.sys("Chrono : " + fmtEl(Date.now() - screen.chronoT));
            screen.chronoT = null;
            return;
          }
          if (!screen.chronoT) { screen.chronoT = Date.now(); screen.sys("Chrono lancé (/chrono = temps, /chrono stop = fin)."); return; }
          screen.sys("Chrono : " + fmtEl(Date.now() - screen.chronoT));
          return;
        }
        case "table": {
          if (!arg) { screen.sys("Usage : /table <a,b;c,d>"); return; }
          try { screen.tool("table", true, null, mdTable(arg)); }
          catch (e) { screen.tool("table", false, null, e.message); }
          return;
        }
        case "tva": {
          const parts = arg.split(/\s+/).filter(Boolean);
          const prix = parseFloat((parts[0] || "").replace(",", "."));
          const taux = parseFloat((parts[1] || "20").replace(",", ".")) || 20;
          if (!(prix > 0)) { screen.sys("Usage : /tva <prix HT> [taux=20]"); return; }
          const tva = prix * taux / 100;
          screen.sys(`${prix} € HT + ${taux}% = ${(prix + tva).toFixed(2)} € TTC (TVA ${tva.toFixed(2)} €)`);
          return;
        }
        case "8ball": {
          const reps = ["Oui, certainement.", "C'est certain.", "Sans aucun doute.", "Très probable.", "Oui.", "Signes favorables.", "Mieux vaut ne pas te le dire maintenant.", "Redemande plus tard.", "N'y compte pas.", "Non.", "Très douteux.", "Fonce !", "Réfléchis encore.", "Absolument pas.", "Les étoiles disent oui.", "Probablement.", "Ça sent bon.", "Évite.", "Gros oui.", "Non, et c'est non."];
          screen.sys(`🎱 ${reps[Math.floor(Math.random() * reps.length)]}`);
          return;
        }
        case "lorem": {
          const n = Math.max(1, Math.min(200, parseInt(arg, 10) || 30));
          const base = "lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua enim ad minim veniam quis".split(" ");
          const out = [];
          for (let i = 0; i < n; i++) out.push(base[i % base.length]);
          screen.sys(out.join(" ") + ".");
          return;
        }
        case "rainbow": {
          if (!arg) { screen.sys("Usage : /rainbow <texte>"); return; }
          const cols = [P.pink, P.peach, P.butter, P.mint, P.aqua, P.sky, P.lavender, P.lilac, P.coral, P.lemon];
          let s = "";
          [...arg.slice(0, 200)].forEach((ch, i) => { s += cols[i % cols.length] + ch; });
          screen.tool("rainbow", true, null, s + P.reset);
          return;
        }
        case "cowsay": {
          screen.tool("vache", true, null, cowSay(arg || "meuh"));
          return;
        }
        case "bg": {
          if (!arg) { screen.sys("Usage : /bg <commande>"); return; }
          const id = (screen.jobSeq = (screen.jobSeq || 0) + 1);
          const file = path.join(os.tmpdir(), `aura-job-${process.pid}-${id}.log`);
          try { fs.writeFileSync(file, `$ ${arg}\n[démarré]\n`); } catch { /* ignore */ }
          const proc = exec(arg, { cwd: process.cwd(), timeout: 30 * 60000, maxBuffer: 1024 * 1024 }, (err) => {
            try { fs.appendFileSync(file, `\n[terminé code=${err ? err.code || 1 : 0}]\n`); } catch { /* ignore */ }
            try { screen.render(); } catch { /* ignore */ }
          });
          if (proc && proc.unref) proc.unref();
          screen.jobs = screen.jobs || [];
          screen.jobs.push({ id, cmd: arg, file, start: Date.now(), proc });
          if (screen.jobs.length > 10) screen.jobs.shift();
          screen.sys(`Tâche #${id} lancée en fond (/jobs, /fg ${id}).`);
          return;
        }
        case "jobs": {
          const list = screen.jobs || [];
          if (!list.length) { screen.sys("Aucune tâche. /bg <commande> pour lancer."); return; }
          list.forEach((j) => {
            const done = !j.proc || j.proc.exitCode !== null;
            const el = Math.round((Date.now() - j.start) / 1000);
            screen.sys(`  #${j.id} ${done ? `fini (${j.proc ? j.proc.exitCode : "?"})` : `en cours ${el}s`} — ${j.cmd}`);
          });
          return;
        }
        case "fg": {
          const id = parseInt(arg, 10);
          const j = (screen.jobs || []).find((x) => x.id === id);
          if (!j) { screen.sys("Usage : /fg <id> (voir /jobs)"); return; }
          try {
            const out = fs.readFileSync(j.file, "utf8").slice(-3000);
            screen.tool("job #" + id, true, null, out);
          } catch (e) { screen.tool("job", false, null, e.message); }
          return;
        }
        case "plan": {
          if (!arg) { screen.sys("Usage : /plan <tâche>"); return; }
          screen.busy = true; screen.render();
          try {
            let sid = getSessionId();
            if (!sid) sid = await newSession(state.key, state.model);
            const d = await api("/api/chat", {
              message: `Propose un plan numéroté (max 6 étapes, chacune faisable avec : lire/écrire/exécuter/chercher des fichiers) pour : ${arg}. Réponds UNIQUEMENT avec les étapes numérotées, une par ligne.`,
              session_id: sid, model: state.model, effort: "low",
            }, state.key);
            const steps = String(d.reply || "").split("\n").map((l) => l.replace(/^\s*\d+[.)]\s*/, "").trim()).filter((l) => l.length > 3).slice(0, 6);
            if (!steps.length) throw new Error("plan vide");
            screen.plan = { task: arg, steps, idx: 0 };
            screen.sys(`Plan (${steps.length} étapes) — /go une par une, /goall tout :`);
            steps.forEach((s, i) => screen.sys(`  ${i + 1}. ${s}`));
            await screen.refreshQuota();
            notifyTaskDone(`Plan prêt (${steps.length} étapes) : ${arg}`);
          } catch (e) { screen.sys("Erreur : " + e.message); }
          screen.busy = false; screen.render();
          return;
        }
        case "go":
        case "goall": {
          const p = screen.plan;
          if (!p || p.idx >= p.steps.length) { screen.sys("Pas de plan en cours (/plan <tâche>)."); return; }
          const all = cmd === "goall";
          do {
            const step = p.steps[p.idx++];
            screen.sys(`▶ Étape ${p.idx}/${p.steps.length} : ${step}`);
            await screen.onLine(step);
            if (screen.cancelled) { screen.sys("Plan interrompu."); break; }
          } while (all && p.idx < p.steps.length);
          if (p.idx >= p.steps.length) { screen.sys("Plan terminé ✓"); screen.plan = null; }
          return;
        }
        case "macro": {
          const parts = arg.split(/\s+/).filter(Boolean);
          const sub = (parts[0] || "list").toLowerCase();
          const arr = loadList(MACROS_FILE);
          if (sub === "add") {
            const name = parts[1] || "";
            const text = parts.slice(2).join(" ");
            if (!/^[a-z0-9_-]{1,20}$/i.test(name) || !text) { screen.sys("Usage : /macro add <nom> <texte>"); return; }
            const i = arr.findIndex((x) => x.name === name);
            if (i >= 0) arr[i].text = text; else arr.push({ name, text });
            saveList(MACROS_FILE, arr);
            screen.sys(`Macro !${name} ${i >= 0 ? "mise à jour" : "créée"}.`);
            return;
          }
          if (sub === "del") {
            const name = parts[1] || "";
            const n0 = arr.length;
            saveList(MACROS_FILE, arr.filter((x) => x.name !== name));
            screen.sys(n0 === arr.length ? "Introuvable." : "Supprimée.");
            return;
          }
          if (!arr.length) { screen.sys("Aucune macro. /macro add <nom> <texte> puis tape !<nom>"); return; }
          screen.sys("Macros (tape !nom) :");
          arr.forEach((x) => screen.sys(`  !${x.name} → ${String(x.text).slice(0, 60)}`));
          return;
        }
        case "mkdir": {
          if (!arg) { screen.sys("Usage : /mkdir <chemin>"); return; }
          try {
            const abs = inside(arg);
            fs.mkdirSync(abs, { recursive: true });
            screen.tool("mkdir " + arg, true, null, "Dossier OK : " + abs);
          } catch (e) { screen.tool("mkdir", false, null, e.message); }
          return;
        }
        case "touch": {
          if (!arg) { screen.sys("Usage : /touch <chemin>"); return; }
          try {
            const abs = inside(arg);
            if (fs.existsSync(abs)) {
              const now = new Date();
              fs.utimesSync(abs, now, now);
              screen.tool("touch " + arg, true, null, "Existe déjà (dates mises à jour).");
            } else {
              snapshotFile(abs, getSessionId());
              fs.mkdirSync(path.dirname(abs), { recursive: true });
              fs.writeFileSync(abs, "");
              screen.tool("touch " + arg, true, null, "Fichier créé (vide).");
            }
          } catch (e) { screen.tool("touch", false, null, e.message); }
          return;
        }
        case "resume": {
          let list = [];
          try {
            const d = await api("/api/sessions", null, state.key, "GET");
            list = d.sessions || [];
          } catch (e) { screen.sys("Erreur : " + e.message); return; }
          if (!list.length) { screen.sys("Aucune conversation. /new pour commencer."); return; }
          const n = parseInt(arg, 10);
          const pick = Number.isFinite(n) && n >= 1 ? n : 1;
          const s = list[list.length - pick];
          if (!s) { screen.sys(`Numéro hors plage (1 = dernière, max ${list.length}).`); return; }
          try {
            const { found, restored } = screen.applySession(s.session_id, list);
            await screen.refreshQuota();
            screen.sys(`Reprise : ${String(s.session_id).slice(0, 8)}${found && found.title ? " • " + String(found.title).slice(0, 40) : ""}${restored.length ? ` (${restored.length} messages)` : ""}`);
            screen.render();
          } catch (e) { screen.sys("Erreur : " + e.message); }
          return;
        }
        case "rewind": {
          const all = backupList();
          if (!all.length) { screen.sys("Aucun checkpoint. Les écritures futures seront sauvegardées avant modification."); return; }
          if (!arg || arg === "liste" || arg === "list") {
            screen.sys("Checkpoints (plus récent d'abord) : /rewind <n>");
            all.slice(0, 10).forEach((b) => screen.sys(`  ${b.n}. ${b.rel} — ${new Date(b.time).toLocaleString()}${b.existed ? "" : " (nouveau)"}`));
            return;
          }
          const n = parseInt(arg, 10);
          const b = all.find((x) => x.n === n);
          if (!b) { screen.sys("Numéro invalide. /rewind liste"); return; }
          try {
            if (b.existed) fs.writeFileSync(b.file, b.content ?? "");
            else { try { fs.unlinkSync(b.file); } catch { /* déjà absent */ } }
            screen.tool("rewind", true, null, `${b.rel} restauré (${b.existed ? "contenu précédent" : "fichier supprimé, il était nouveau"}).`);
          } catch (e) { screen.tool("rewind", false, null, e.message); }
          return;
        }
        case "init": {
          const fp = path.join(process.cwd(), "AURA.md");
          if (fs.existsSync(fp)) { screen.sys("AURA.md existe déjà — édite-le directement."); return; }
          const tpl = `# ${path.basename(process.cwd())}\n\n> Mémoire projet lue à chaque réponse. Décris ici : but du projet, commandes utiles, conventions.\n\n## Contexte\n- ...\n\n## Commandes\n- ...\n\n## Conventions\n- ...\n`;
          try {
            snapshotFile(fp, getSessionId());
            fs.writeFileSync(fp, tpl);
            screen.tool("init", true, null, "AURA.md créé — complète-le, il sera relu à chaque réponse.");
          } catch (e) { screen.tool("init", false, null, e.message); }
          return;
        }
        case "cost": {
          const tok = sessionSpend(screen.messages || []);
          const q = screen.quotaText ? ` · ${screen.quotaText}` : "";
          screen.sys(`Coût session : ~${tok} tok estimés (${AURA_NAME}, effort ${state.effort})${q}`);
          return;
        }
        case "skill": {
          const all = listSkills();
          if (!arg) {
            if (!all.length) { screen.sys(`Aucun plugin. Installe-en avec /skills ou sur ${SKILLS_SITE}.`); return; }
            const ids = skillsActiveIds();
            screen.sys("Plugins :");
            all.forEach((s) => screen.sys(`  ${ids.includes(s.id) ? "●" : "○"} ${s.id} — ${s.name}${s.desc ? " : " + s.desc.slice(0, 60) : ""}`));
            return;
          }
          if (String(arg).toLowerCase() === "off") {
            try { skillsSetActive([]); } catch { /* ignore */ }
            screen.sys("Compétence désactivée.");
            return;
          }
          const hit = skillsFind(arg);
          if (!hit) { screen.sys(`Introuvable : ${arg} (/skills pour la liste)`); return; }
          try { skillsSetActive([hit.id]); } catch { /* ignore */ }
          screen.sys(`Compétence active : ${hit.id} — ${hit.name} (injectée à chaque réponse, /skill off pour couper)`);
          return;
        }
        case "skills": {
          await handleSkillsCommand(screen, arg);
          return;
        }
        case "auto": case "allow": case "deny": {
          const VALID = ["write_file", "exec", "open_file", "git_pull", "git_push"];
          let tool = arg, mode = cmd === "allow" ? "allow" : cmd === "deny" ? "deny" : "";
          if (cmd === "auto") {
            const parts = String(arg).split(/\s+/).filter(Boolean);
            tool = parts[0] || ""; mode = (parts[1] || "").toLowerCase();
            if (!tool || !["allow", "deny", "ask"].includes(mode)) { screen.sys("Usage : /auto <outil> <allow|deny|ask>  (outils : write_file, exec, open_file, git_pull, git_push)"); return; }
          }
          if (!VALID.includes(tool)) { screen.sys("Outil inconnu. Valides : " + VALID.join(", ") + " (/bash et /run suivent exec)"); return; }
          screen.permits = screen.permits || {}; screen.denied = screen.denied || {};
          if (mode === "allow") { screen.permits[tool] = true; delete screen.denied[tool]; }
          else if (mode === "deny") { screen.denied[tool] = true; delete screen.permits[tool]; }
          else { delete screen.permits[tool]; delete screen.denied[tool]; }
          try { screen.saveRules && screen.saveRules(); } catch { /* ignore */ }
          screen.sys(`${tool} → ${mode === "allow" ? "toujours autorisé" : mode === "deny" ? "toujours refusé" : "demande à chaque fois"} (persisté).`);
          return;
        }
        case "permissions": {
          const rows = ["write_file", "exec", "open_file", "git_pull", "git_push"].map((t) =>
            `  ${t} : ${(screen.denied || {})[t] ? "toujours refusé" : (screen.permits || {})[t] ? "toujours autorisé" : "demande à chaque fois"}`);
          screen.sys("Règles auto (persistées) :\n" + rows.join("\n") + "\n(/bash et /run suivent exec)");
          return;
        }
        case "admin-stats": {
          screen.busy = true; screen.render();
          try {
            const d = await api("/api/admin/stats", null, state.key, "GET");
            screen.sys(formatAdminStats(d.global || d));
          } catch (e) {
            if (e && e.status === 403) screen.sys("⛔ Indisponible : AuraCode avec AutoAI n'utilise pas de compte VTH.");
            else screen.sys("Erreur : " + ((e && e.message) || e));
          }
          screen.busy = false; screen.render();
          return;
        }
        case "admin-sandbox": {
          screen.sys("⛔ Sandbox admin indisponible : AuraCode avec AutoAI n'utilise pas de compte VTH.");
          return;
        }
        case "reach": {
          const st = discordStatus();
          screen.sys("Discord RPC : " + (st.connected ? "connecté au pipe " + st.pipe : "déconnecté"));
          screen.sys("Discord RPC : " + (st.ready ? "READY (présence active)" : "pas de READY (Discord fermé ou appli invalide)"));
          screen.sys("Application ID : " + st.clientId);
          screen.sys(`Présence Discord : ${AURA_NAME} • effort ${state.effort}`);
          screen.render();
          return;
        }
        case "ping": {
          if (!arg) { screen.sys("Usage : /ping <url>"); return; }
          screen.busy = true; screen.render();
          try {
            const r = await pingUrl(arg.startsWith("http") ? arg : "https://" + arg);
            screen.sys((r.ok ? "✓ " : "✗ ") + arg + " — " + (r.ms ? r.ms + " ms" : "timeout") + (r.status ? " (HTTP " + r.status + ")" : "") + (r.error ? " — " + r.error : ""));
          } catch (e) { screen.sys("Erreur : " + e.message); }
          screen.busy = false; screen.render();
          return;
        }
        case "dns": {
          if (!arg) { screen.sys("Usage : /dns <domaine>"); return; }
          try {
            const r = await resolveDns(arg);
            screen.sys(arg + " → " + r.address + " (" + r.family + ")");
          } catch (e) { screen.sys("Erreur DNS : " + e.message); }
          return;
        }
        case "hash": {
          const parts = String(arg).split(/\s+/).filter(Boolean);
          const algo = (parts[0] || "sha256").toLowerCase();
          const text = parts.slice(1).join(" ");
          if (!text) { screen.sys("Usage : /hash <sha256|sha1|md5> <texte>"); return; }
          if (!["sha256","sha1","md5"].includes(algo)) { screen.sys("Algos : sha256, sha1, md5"); return; }
          screen.sys(algo.toUpperCase() + "(" + text + ") = " + hashStr(algo, text));
          return;
        }
        case "passgen": {
          const len = parseInt(arg, 10) || 16;
          screen.sys(randPass(len));
          return;
        }
        case "qr": {
          if (!arg) { screen.sys("Usage : /qr <texte>"); return; }
          screen.sys("QR : " + qrUrl(arg));
          return;
        }
        case "bmi": {
          const parts = String(arg).split(/\s+/).filter(Boolean).map(Number);
          if (parts.length < 2) { screen.sys("Usage : /bmi <poids kg> <taille cm>"); return; }
          const r = calcBmi(parts[0], parts[1]);
          screen.sys("IMC : " + r.bmi + " — " + r.label);
          return;
        }
        case "age": {
          if (!arg) { screen.sys("Usage : /age <YYYY-MM-DD>"); return; }
          screen.sys("Âge : " + calcAge(arg) + " ans");
          return;
        }
        case "geo": {
          if (!arg) { screen.sys("Usage : /geo <ip>"); return; }
          try {
            const r = await httpGet("https://ipapi.co/" + arg + "/json/");
            screen.sys(arg + " — " + (r.body ? (JSON.parse(r.body).country_name || "inconnu") + " / " + (JSON.parse(r.body).city || "inconnu") : "erreur"));
          } catch (e) { screen.sys("Erreur : " + e.message); }
          return;
        }
        case "short": {
          if (!arg) { screen.sys("Usage : /short <url>"); return; }
          try {
            const r = await httpGet("https://tinyurl.com/api-create.php?url=" + encodeURIComponent(arg));
            screen.sys(r.body || "Erreur");
          } catch (e) { screen.sys("Erreur : " + e.message); }
          return;
        }
        case "headers": {
          if (!arg) { screen.sys("Usage : /headers <url>"); return; }
          try {
            const r = await httpGet(arg.startsWith("http") ? arg : "https://" + arg);
            const h = r.headers || {};
            screen.sys("Status : " + r.status);
            for (const k of ["content-type","server","x-powered-by","cache-date","location"]) {
              if (h[k]) screen.sys("  " + k + " : " + h[k]);
            }
          } catch (e) { screen.sys("Erreur : " + e.message); }
          return;
        }
        case "meta": {
          if (!arg) { screen.sys("Usage : /meta <url>"); return; }
          try {
            const r = await httpGet(arg.startsWith("http") ? arg : "https://" + arg);
            const body = r.body || "";
            const m = body.match(/<meta[^>]+>/gi) || [];
            m.forEach((x) => screen.sys(x.slice(0, 120)));
          } catch (e) { screen.sys("Erreur : " + e.message); }
          return;
        }
        case "status": {
          if (!arg) { screen.sys("Usage : /status <url>"); return; }
          try {
            const r = await httpGet(arg.startsWith("http") ? arg : "https://" + arg);
            screen.sys(arg + " → HTTP " + r.status);
          } catch (e) { screen.sys("Erreur : " + e.message); }
          return;
        }
        case "extract": {
          if (!arg) { screen.sys("Usage : /extract <url>"); return; }
          try {
            const r = await httpGet(arg.startsWith("http") ? arg : "https://" + arg);
            const links = (r.body || "").match(/<a[^>]+href=["']([^"']+)["']/gi) || [];
            links.slice(0, 15).forEach((l) => {
              const m = l.match(/href=["']([^"']+)["']/);
              if (m) screen.sys(m[1]);
            });
            if (!links.length) screen.sys("Aucun lien trouvé.");
          } catch (e) { screen.sys("Erreur : " + e.message); }
          return;
        }
        case "b64enc": {
          if (!arg) { screen.sys("Usage : /b64enc <texte>"); return; }
          screen.sys(b64enc(arg));
          return;
        }
        case "b64dec": {
          if (!arg) { screen.sys("Usage : /b64dec <base64>"); return; }
          try { screen.sys(b64dec(arg)); } catch { screen.sys("Base64 invalide."); }
          return;
        }
        case "rot13": {
          if (!arg) { screen.sys("Usage : /rot13 <texte>"); return; }
          screen.sys(rot13(arg));
          return;
        }
        case "ascii": {
          if (!arg) { screen.sys("Usage : /ascii <texte>"); return; }
          screen.sys(asciiFiglet(arg));
          return;
        }
        case "emoji": {
          screen.sys(randomEmoji());
          return;
        }
        case "fortune": {
          screen.sys(randomFortune());
          return;
        }
        case "fortune": {
          screen.sys(randomFortune());
          return;
        }
        case "banner": {
          if (!arg) { screen.sys("Usage : /banner <texte>"); return; }
          screen.sys(bannerFiglet(arg));
          return;
        }
        case "figlet": {
          if (!arg) { screen.sys("Usage : /figlet <texte>"); return; }
          screen.sys(asciiFiglet(arg));
          return;
        }
        case "cowsay": {
          if (!arg) { screen.sys("Usage : /cowsay <texte>"); return; }
          const w = Math.max(arg.length + 2, 10);
          const top = " " + "_".repeat(w) + "\n";
          const mid = " < " + padRight(arg, w - 2) + " >\n";
          const bot = " " + "-".repeat(w) + "\n";
          const cow = "        \\   ^__^\n         \\  (oo)\\_______\n            (__)\\       )\\/\\\\\n                ||----w |\n                ||     ||";
          screen.sys(top + mid + bot + cow);
          return;
        }
        case "box": {
          if (!arg) { screen.sys("Usage : /box <texte>"); return; }
          screen.sys(boxText(arg.split("\n")));
          return;
        }
        case "tableau": {
          if (!arg) { screen.sys("Usage : /tableau <a,b;c,d>"); return; }
          const rows = arg.split(";").map((r) => r.split(","));
          const w = Math.max(...rows.map((r) => Math.max(...r.map((c) => vlen(c)))));
          const sep = "+" + rows[0].map(() => "-".repeat(w + 2)).join("+") + "+";
          let out = sep + "\n";
          rows.forEach((r) => {
            out += "| " + r.map((c) => padRight(c, w)).join(" | ") + " |\n" + sep + "\n";
          });
          screen.sys(out);
          return;
        }
        case "progress": {
          const pct = parseInt(arg, 10) || 0;
          const w = 20;
          const filled = Math.round((pct / 100) * w);
          const bar = "#".repeat(filled) + "-".repeat(w - filled);
          screen.sys("[" + bar + "] " + pct + "%");
          return;
        }
        case "calendar": {
          const parts = String(arg).split(/\s+/).filter(Boolean);
          const now = new Date();
          const y = parts[0] ? parseInt(parts[0], 10) : now.getFullYear();
          const m = parts[1] ? parseInt(parts[1], 10) : now.getMonth() + 1;
          screen.sys(calendar(y, m));
          return;
        }
        case "clock": {
          screen.sys(clockAscii());
          return;
        }
        case "ruler": {
          screen.sys(ruler(parseInt(arg, 10) || 40));
          return;
        }
        case "frame": {
          if (!arg) { screen.sys("Usage : /frame <texte>"); return; }
          screen.sys(frameText(arg));
          return;
        }
        case "center": {
          if (!arg) { screen.sys("Usage : /center <texte>"); return; }
          screen.sys(padCenter(arg, 40));
          return;
        }
        case "justify": {
          if (!arg) { screen.sys("Usage : /justify <texte>"); return; }
          screen.sys(arg.split(" ").join("   "));
          return;
        }
        case "wrap": {
          const parts = String(arg).split(/\s+/).filter(Boolean);
          const w = parseInt(parts.pop(), 10) || 40;
          const text = parts.join(" ");
          let line = "", out = "";
          for (const word of text.split(" ")) {
            if ((line + word).length > w) { out += line + "\n"; line = word; }
            else line += (line ? " " : "") + word;
          }
          out += line;
          screen.sys(out);
          return;
        }
        case "repeat": {
          const parts = String(arg).split(/\s+/).filter(Boolean);
          const n = parseInt(parts.pop(), 10) || 1;
          const text = parts.join(" ");
          screen.sys(text.repeat(n));
          return;
        }
        case "mirror": {
          if (!arg) { screen.sys("Usage : /mirror <texte>"); return; }
          screen.sys(mirror(arg));
          return;
        }
        case "flip": {
          if (!arg) { screen.sys("Usage : /flip <texte>"); return; }
          screen.sys(flip(arg));
          return;
        }
        case "strikethrough": {
          if (!arg) { screen.sys("Usage : /strikethrough <texte>"); return; }
          screen.sys(strikethrough(arg));
          return;
        }
        case "underline": {
          if (!arg) { screen.sys("Usage : /underline <texte>"); return; }
          screen.sys(underline(arg));
          return;
        }
        case "boxed": {
          if (!arg) { screen.sys("Usage : /boxed <texte>"); return; }
          screen.sys(frameText(arg, "═"));
          return;
        }
        case "sep": {
          const ch = arg || "─";
          screen.sys(ch.repeat(40));
          return;
        }
        case "whois": {
          if (!arg) { screen.sys("Usage : /whois <domaine>"); return; }
          screen.busy = true; screen.render();
          try { screen.sys(await whoisLookup(arg)); } catch (e) { screen.sys("Erreur : " + e.message); }
          screen.busy = false; screen.render();
          return;
        }
        case "dnslookup": {
          const parts = String(arg).split(/\s+/).filter(Boolean);
          if (!parts[0]) { screen.sys("Usage : /dnslookup <domaine> [type]"); return; }
          screen.sys(parts[0] + " → " + dnsLookup(parts[0], parts[1] || "A"));
          return;
        }
        case "ssl": {
          if (!arg) { screen.sys("Usage : /ssl <domaine>"); return; }
          screen.busy = true; screen.render();
          try { screen.sys(await sslInfo(arg)); } catch (e) { screen.sys("Erreur : " + e.message); }
          screen.busy = false; screen.render();
          return;
        }
        case "ping-multi": {
          if (!arg) { screen.sys("Usage : /ping-multi <url>"); return; }
          screen.busy = true; screen.render();
          try { screen.sys(await pingMulti(arg.startsWith("http") ? arg : "https://" + arg)); } catch (e) { screen.sys("Erreur : " + e.message); }
          screen.busy = false; screen.render();
          return;
        }
        case "extract-emails": {
          if (!arg) { screen.sys("Usage : /extract-emails <url>"); return; }
          screen.busy = true; screen.render();
          try { screen.sys(await extractEmails(arg.startsWith("http") ? arg : "https://" + arg)); } catch (e) { screen.sys("Erreur : " + e.message); }
          screen.busy = false; screen.render();
          return;
        }
        case "extract-links": {
          if (!arg) { screen.sys("Usage : /extract-links <url>"); return; }
          screen.busy = true; screen.render();
          try { screen.sys(await extractLinksWeb(arg.startsWith("http") ? arg : "https://" + arg)); } catch (e) { screen.sys("Erreur : " + e.message); }
          screen.busy = false; screen.render();
          return;
        }
        case "extract-images": {
          if (!arg) { screen.sys("Usage : /extract-images <url>"); return; }
          screen.busy = true; screen.render();
          try { screen.sys(await extractImages(arg.startsWith("http") ? arg : "https://" + arg)); } catch (e) { screen.sys("Erreur : " + e.message); }
          screen.busy = false; screen.render();
          return;
        }
        case "download-info": {
          if (!arg) { screen.sys("Usage : /download-info <url>"); return; }
          screen.busy = true; screen.render();
          try { screen.sys(await downloadInfo(arg.startsWith("http") ? arg : "https://" + arg)); } catch (e) { screen.sys("Erreur : " + e.message); }
          screen.busy = false; screen.render();
          return;
        }
        case "favicon": {
          if (!arg) { screen.sys("Usage : /favicon <domaine>"); return; }
          screen.sys(faviconUrl(arg));
          return;
        }
        case "robots": {
          if (!arg) { screen.sys("Usage : /robots <domaine>"); return; }
          screen.busy = true; screen.render();
          try { screen.sys(await robotsTxt(arg)); } catch (e) { screen.sys("Erreur : " + e.message); }
          screen.busy = false; screen.render();
          return;
        }
        case "sitemap": {
          if (!arg) { screen.sys("Usage : /sitemap <domaine>"); return; }
          screen.busy = true; screen.render();
          try { screen.sys(await sitemapXml(arg)); } catch (e) { screen.sys("Erreur : " + e.message); }
          screen.busy = false; screen.render();
          return;
        }
        case "wp-detect": {
          if (!arg) { screen.sys("Usage : /wp-detect <url>"); return; }
          screen.busy = true; screen.render();
          try { screen.sys(await wpDetect(arg.startsWith("http") ? arg : "https://" + arg)); } catch (e) { screen.sys("Erreur : " + e.message); }
          screen.busy = false; screen.render();
          return;
        }
        case "tech-detect": {
          if (!arg) { screen.sys("Usage : /tech-detect <url>"); return; }
          screen.busy = true; screen.render();
          try { screen.sys(await techDetect(arg.startsWith("http") ? arg : "https://" + arg)); } catch (e) { screen.sys("Erreur : " + e.message); }
          screen.busy = false; screen.render();
          return;
        }
        case "url-encode": {
          if (!arg) { screen.sys("Usage : /url-encode <texte>"); return; }
          screen.sys(urlEncode(arg));
          return;
        }
        case "url-decode": {
          if (!arg) { screen.sys("Usage : /url-decode <texte>"); return; }
          screen.sys(urlDecode(arg));
          return;
        }
        case "html-encode": {
          if (!arg) { screen.sys("Usage : /html-encode <texte>"); return; }
          screen.sys(htmlEncode(arg));
          return;
        }
        case "html-decode": {
          if (!arg) { screen.sys("Usage : /html-decode <texte>"); return; }
          screen.sys(htmlDecode(arg));
          return;
        }
        case "jwt-decode": {
          if (!arg) { screen.sys("Usage : /jwt-decode <token>"); return; }
          screen.sys(jwtDecode(arg));
          return;
        }
        case "csv-to-json": {
          if (!arg) { screen.sys("Usage : /csv-to-json <texte CSV>"); return; }
          screen.sys(csvToJson(arg));
          return;
        }
        case "dice": {
          if (!arg) { screen.sys("Usage : /dice <faces>"); return; }
          screen.sys("Dé : " + diceRoll(parseInt(arg, 10) || 6));
          return;
        }
        case "coin": {
          screen.sys(coinFlip());
          return;
        }
        case "rand": {
          const parts = String(arg).split(/\s+/).filter(Boolean).map(Number);
          if (parts.length < 2) { screen.sys("Usage : /rand <min> <max>"); return; }
          screen.sys(randRange(parts[0], parts[1]));
          return;
        }
        case "flip-coin": {
          screen.sys(coinFlip());
          return;
        }
        case "dice-roll": {
          screen.sys("Dé : " + diceRoll(6));
          return;
        }
        case "lorem": {
          const n = parseInt(arg, 10) || 5;
          screen.sys(lorem(n));
          return;
        }
        case "password": {
          const len = parseInt(arg, 10) || 16;
          screen.sys(passwordGen(len));
          return;
        }
        case "color": {
          screen.sys(randomColor());
          return;
        }
        case "color-hex": {
          screen.sys(colorName(randomColor()) + " " + randomColor());
          return;
        }
        case "weather": {
          screen.sys("Météo : données non disponibles (clé API requise)");
          return;
        }
        case "currency": {
          const parts = String(arg).split(/\s+/).filter(Boolean);
          if (parts.length < 3) { screen.sys("Usage : /currency <montant> <de> <à>"); return; }
          screen.sys(convertCurrency(parts[0], parts[1], parts[2]));
          return;
        }
        case "conversion": {
          const parts = String(arg).split(/\s+/).filter(Boolean);
          if (parts.length < 3) { screen.sys("Usage : /conversion <de> <à> <montant>"); return; }
          screen.sys(convertCurrency(parts[2], parts[0], parts[1]));
          return;
        }
        case "tip": {
          const parts = String(arg).split(/\s+/).filter(Boolean);
          if (parts.length < 2) { screen.sys("Usage : /tip <montant> <pourcentage>"); return; }
          screen.sys(tipCalc(parts[0], parts[1]));
          return;
        }
        case "tax": {
          const parts = String(arg).split(/\s+/).filter(Boolean);
          if (parts.length < 2) { screen.sys("Usage : /tax <montant> <taux>"); return; }
          screen.sys(taxCalc(parts[0], parts[1]));
          return;
        }
        case "discount": {
          const parts = String(arg).split(/\s+/).filter(Boolean);
          if (parts.length < 2) { screen.sys("Usage : /discount <prix> <réduction>"); return; }
          screen.sys(discountCalc(parts[0], parts[1]));
          return;
        }
        case "loan": {
          const parts = String(arg).split(/\s+/).filter(Boolean);
          if (parts.length < 3) { screen.sys("Usage : /loan <montant> <taux> <mois>"); return; }
          screen.sys(loanCalc(parts[0], parts[1], parts[2]));
          return;
        }
        case "disk": {
          const d = diskUsage(process.cwd());
          screen.sys("Disque : " + Math.round(d.used / 1024 / 1024 / 1024 * 10) / 10 + " Go / " + Math.round(d.total / 1024 / 1024 / 1024 * 10) / 10 + " Go (" + d.pct + "% utilisé)");
          return;
        }
        case "cpu": {
          screen.sys(cpuInfo());
          return;
        }
        case "mem": case "ram": {
          const m = memInfo();
          screen.sys("RAM : " + Math.round(m.used / 1024 / 1024) + " Mo / " + Math.round(m.total / 1024 / 1024) + " Mo (" + m.pct + "% utilisé)");
          return;
        }
        case "uptime": {
          screen.sys("Démarré il y a : " + sysUptimeBoot());
          return;
        }
        case "env": {
          if (!arg) { screen.sys(envAll()); return; }
          screen.sys(arg + " = " + envVar(arg));
          return;
        }
        case "whoami": {
          screen.sys(whoami());
          return;
        }
        case "hostname": {
          screen.sys(hostname());
          return;
        }
        case "ip": {
          screen.sys(localIp());
          return;
        }
        case "pubip": {
          screen.busy = true; screen.render();
          try { screen.sys("IP publique : " + await publicIp()); } catch (e) { screen.sys("Erreur : " + e.message); }
          screen.busy = false; screen.render();
          return;
        }
        case "netstat": {
          screen.sys(netIfaces());
          return;
        }
        case "ps": {
          screen.busy = true; screen.render();
          try { screen.sys(await psList()); } catch (e) { screen.sys("Erreur : " + e.message); }
          screen.busy = false; screen.render();
          return;
        }
        case "kill": {
          if (!arg) { screen.sys("Usage : /kill <pid>"); return; }
          screen.busy = true; screen.render();
          try { screen.sys(await killPid(arg)); } catch (e) { screen.sys("Erreur : " + e.message); }
          screen.busy = false; screen.render();
          return;
        }
        case "which": {
          if (!arg) { screen.sys("Usage : /which <commande>"); return; }
          screen.sys(await whichCmd(arg));
          return;
        }
        case "path": {
          screen.sys(process.env.PATH || "");
          return;
        }
        case "hex": {
          if (!arg) { screen.sys("Usage : /hex <fichier>"); return; }
          screen.sys(hexDump(arg));
          return;
        }
        case "lines": {
          if (!arg) { screen.sys("Usage : /lines <fichier>"); return; }
          screen.sys(countLines(arg));
          return;
        }
        case "words": {
          if (!arg) { screen.sys("Usage : /words <fichier>"); return; }
          screen.sys(countWords(arg));
          return;
        }
        case "grep": {
          const parts = String(arg).split(/\s+/).filter(Boolean);
          if (parts.length < 2) { screen.sys("Usage : /grep <motif> <fichier>"); return; }
          screen.sys(grepFile(parts[0], parts.slice(1).join(" ")));
          return;
        }
        case "arch": {
          screen.sys(sysArch());
          return;
        }
        case "conv": {
          await screen.openSessionsPicker();
          return;
        }
        case "review": {
          let code = "", label = "";
          if (arg) {
            try { code = fs.readFileSync(inside(arg), "utf8").slice(0, 6000); label = arg; }
            catch (e) { screen.sys("Lecture impossible : " + e.message); return; }
          } else {
            const blk = findCodeBlock(screen);
            if (!blk) { screen.sys("Usage : /review <fichier> (ou après un bloc de code)"); return; }
            code = blk.code; label = "dernier bloc " + (blk.lang || "");
          }
          screen.busy = true; screen.render();
          try {
            screen.sys("Relecture de " + label + "...");
            await askModel(screen, state, `Relis ce code (bugs, sécurité, perf). Donne une note /10 puis max 5 remarques concrètes :\n\`\`\`\n${code.slice(0, 5000)}\n\`\`\``, state.model);
          } catch (e) { screen.sys("Erreur : " + e.message); }
          screen.busy = false; screen.render();
          return;
        }
        case "persona": {
          const cfg = loadJson(CONFIG_FILE, {});
          if (!arg) {
            screen.sys(cfg.persona ? "Persona : " + cfg.persona : "Pas de persona. /persona <texte> pour en définir une, /persona off pour effacer.");
            return;
          }
          if (arg.toLowerCase() === "off") { delete cfg.persona; saveJson(CONFIG_FILE, cfg); screen.sys("Persona effacée."); return; }
          cfg.persona = arg.slice(0, 2000); saveJson(CONFIG_FILE, cfg);
          screen.sys("Persona enregistrée (appliquée à chaque demande).");
          return;
        }
        case "feux-artifice-test":
        case "feux-artice-test": {
          let admin = false;
          try {
            const me = await api("/api/me", null, state.key, "GET");
            admin = !!(me && me.is_admin);
          } catch (e) { screen.sys("Vérification impossible : " + e.message); return; }
          if (!admin) { screen.sys("Indisponible : AuraCode avec AutoAI n'utilise pas de compte admin VTH."); return; }
          screen.sys("🎆 Test admin — Échap pour passer.");
          await runFireworks(screen, 8, "🎆 Test Aura 1.3 🎆");
          screen.render();
          return;
        }
        case "temp-convert": {
          const parts = String(arg).split(/\s+/).filter(Boolean);
          if (parts.length < 3) { screen.sys("Usage : /temp-convert <valeur> <de> <à> (C, F, K)"); return; }
          screen.sys(tempConvert(parts[0], parts[1], parts[2]));
          return;
        }
        case "length-convert": {
          const parts = String(arg).split(/\s+/).filter(Boolean);
          if (parts.length < 3) { screen.sys("Usage : /length-convert <valeur> <de> <à> (m, km, mi, ft, cm, mm)"); return; }
          screen.sys(lengthConvert(parts[0], parts[1], parts[2]));
          return;
        }
        case "weight-convert": {
          const parts = String(arg).split(/\s+/).filter(Boolean);
          if (parts.length < 3) { screen.sys("Usage : /weight-convert <valeur> <de> <à> (kg, g, lb, oz)"); return; }
          screen.sys(weightConvert(parts[0], parts[1], parts[2]));
          return;
        }
        case "volume-convert": {
          const parts = String(arg).split(/\s+/).filter(Boolean);
          if (parts.length < 3) { screen.sys("Usage : /volume-convert <valeur> <de> <à> (L, ml, gal, qt, pt)"); return; }
          screen.sys(volumeConvert(parts[0], parts[1], parts[2]));
          return;
        }
        case "speed-convert": {
          const parts = String(arg).split(/\s+/).filter(Boolean);
          if (parts.length < 3) { screen.sys("Usage : /speed-convert <valeur> <de> <à> (km/h, m/s, mph, knot)"); return; }
          screen.sys(speedConvert(parts[0], parts[1], parts[2]));
          return;
        }
        case "energy-convert": {
          const parts = String(arg).split(/\s+/).filter(Boolean);
          if (parts.length < 3) { screen.sys("Usage : /energy-convert <valeur> <de> <à> (J, kJ, cal, kcal)"); return; }
          screen.sys(energyConvert(parts[0], parts[1], parts[2]));
          return;
        }
        case "pressure-convert": {
          const parts = String(arg).split(/\s+/).filter(Boolean);
          if (parts.length < 3) { screen.sys("Usage : /pressure-convert <valeur> <de> <à> (Pa, bar, psi, atm)"); return; }
          screen.sys(pressureConvert(parts[0], parts[1], parts[2]));
          return;
        }
        case "angle-convert": {
          const parts = String(arg).split(/\s+/).filter(Boolean);
          if (parts.length < 3) { screen.sys("Usage : /angle-convert <valeur> <de> <à> (deg, rad)"); return; }
          screen.sys(angleConvert(parts[0], parts[1], parts[2]));
          return;
        }
        case "data-convert": {
          const parts = String(arg).split(/\s+/).filter(Boolean);
          if (parts.length < 3) { screen.sys("Usage : /data-convert <valeur> <de> <à> (B, KB, MB, GB, TB)"); return; }
          screen.sys(dataConvert(parts[0], parts[1], parts[2]));
          return;
        }
        case "base-convert": {
          const parts = String(arg).split(/\s+/).filter(Boolean);
          if (parts.length < 3) { screen.sys("Usage : /base-convert <nombre> <de> <à> (dec, bin, oct, hex)"); return; }
          screen.sys(baseConvert(parts[0], parts[1], parts[2]));
          return;
        }
        case "uuid-gen": {
          screen.sys(uuidGen());
          return;
        }
        case "json-format": {
          if (!arg) { screen.sys("Usage : /json-format <texte JSON>"); return; }
          screen.sys(jsonFormat(arg));
          return;
        }
        case "json-minify": {
          if (!arg) { screen.sys("Usage : /json-minify <texte JSON>"); return; }
          screen.sys(jsonMinify(arg));
          return;
        }
        case "json-validate": {
          if (!arg) { screen.sys("Usage : /json-validate <texte JSON>"); return; }
          screen.sys(jsonValidate(arg));
          return;
        }
        case "xml-to-json": {
          if (!arg) { screen.sys("Usage : /xml-to-json <texte XML>"); return; }
          screen.sys(xmlToJson(arg));
          return;
        }
        case "html-strip": {
          if (!arg) { screen.sys("Usage : /html-strip <texte HTML>"); return; }
          screen.sys(htmlStrip(arg));
          return;
        }
        case "text-stats": {
          if (!arg) { screen.sys("Usage : /text-stats <texte>"); return; }
          screen.sys(textStats(arg));
          return;
        }
        case "palindrome": {
          if (!arg) { screen.sys("Usage : /palindrome <texte>"); return; }
          screen.sys(isPalindrome(arg));
          return;
        }
        case "anagram": {
          const parts = String(arg).split(/\s+/).filter(Boolean);
          if (parts.length < 2) { screen.sys("Usage : /anagram <mot1> <mot2>"); return; }
          screen.sys(isAnagram(parts[0], parts.slice(1).join(" ")));
          return;
        }
        case "palette": {
          screen.sys(paletteGen().join("  "));
          return;
        }
        case "default":
          return;
      }
    }
    const { display, send } = expandMentions(line);
    if (cowork && cowork.role === "client") {
      const ts = Date.now();
      const msg = { role: "user", text: display, time: timeStr(), ts };
      screen.messages.push(msg);
      if (screen.messages.length > 300) screen.messages.splice(0, screen.messages.length - 300);
      cwMarkSeen(cowork).add(cwKey("user", cowork.name, ts, send));
      saveConversation();
      screen.render();
      cwSendChat("user", send, cowork.name, ts);
      return;
    }
    await runAgentTurn({ text: send, display, pushUser: !skipPush });
  };

  // File d'attente : envoie les messages saisis pendant qu'Aura travaille, dans l'ordre.
  let pumping = false;
  let pumpTimer = null;
  const pumpQueue = async () => {
    if (pumping) return;
    pumping = true;
    try {
      while (screen.queue.length && !screen.busy && !screen.modal && !screen.confirmState && !screen.stopped && !screen.securityRequired) {
        const next = screen.queue.shift();
        screen.render();
        await screen.onLine(next);
      }
    } finally { pumping = false; }
  };
  screen.pumpQueue = pumpQueue;
  // Tout retour de onLine (chat, commande slash, erreur, abandon) relance le pompage.
  const handleLine = screen.onLine;
  screen.onLine = async (line) => {
    if (screen.securityRequired && !securityCommandAllowed(line)) {
      screen.sys(securityBlockedNotice(screen.securityRequired));
      screen.render();
      return;
    }
    try {
      await handleLine(line);
    } catch (e) {
      screen.busy = false;
      screen.sys("Erreur : " + (e && e.message ? e.message : e));
    } finally {
      if (!pumping && screen.queue.length && !screen.busy && !screen.modal && !screen.confirmState && !screen.stopped && !screen.securityRequired) {
        if (pumpTimer) clearTimeout(pumpTimer);
        pumpTimer = setTimeout(() => { pumpTimer = null; pumpQueue(); }, 0);
      }
    }
  };

  screen.start();
  // Re-vérification auto toutes les 30 min pendant la session.
  const updTimer = setInterval(async () => {
    try {
      const v = await checkUpdate();
      if (v && !screen.updateAvailable) { screen.updateAvailable = v; screen.render(); }
    } catch { /* silencieux */ }
  }, 30 * 60 * 1000);
  if (updTimer.unref) updTimer.unref();
  // Contrôle de sécurité toutes les 30 s : bloque Aura dès qu'une mise à jour obligatoire sort.
  const secTimer = setInterval(async () => {
    try {
      const sec = await checkSecurityUpdate();
      if (sec) lockSecurity(sec);
    } catch { /* silencieux */ }
  }, 30 * 1000);
  if (secTimer.unref) secTimer.unref();
  const cwPumpTimer = setInterval(() => { if (cowork && cowork.role === "host" && coworkPending.length) cwPump(); }, 250);
  if (cwPumpTimer.unref) cwPumpTimer.unref();
  screen.sys(`${AURA_NAME} • effort ${state.effort} • dossier ${process.cwd()}`);
  if (restoredCount) screen.sys(`Conversation locale reprise (${restoredCount} messages) — /new pour recommencer.`);
  screen.sys("Tape / pour voir les commandes. Les réponses s'affichent ici en direct.");
  screen.busy = true;
  await screen.refreshQuota();
  screen.busy = false;
  screen.render();
  pumpQueue();
  if (coworkJoinId) coworkJoin(coworkJoinId, { name: (opts && opts.coworkJoinName) || "PC 2" });
  await screen.loop();
  clearInterval(updTimer);
  clearInterval(secTimer);
  clearInterval(cwPumpTimer);
  await coworkStop(false);
}

// Bloque Aura quand une mise à jour de sécurité est obligatoire.
// En terminal interactif, tente l'installation automatique ; sinon indique quoi faire.
async function enforceSecurityUpdate(info) {
  const lines = securityBlockLines(info);
  lines.forEach((l) => console.log(l));
  if (process.stdout.isTTY && process.stdin.isTTY) {
    console.log("\nInstallation automatique de la mise à jour de sécurité...");
    let result = null;
    try {
      await selfUpdate(false, { onResult: (r) => { result = r; } });
    } catch (e) {
      console.log("Échec : " + (e && e.message ? e.message : e));
    }
    if (result && result.status === "updated") return true;
    console.log("");
    lines.forEach((l) => console.log(l));
  }
  process.exitCode = 1;
  return false;
}

// Authentification : AutoAI (produit de VTH AI) via sa clé de service intégrée.
// Aucun OAuth VTH : VTH AI est down, l'ancien échange /api/auth/* est supprimé.
async function main() {
  let args = process.argv.slice(2);
  // Mode Cowork invité : --cowork <id> (ou --cowork=<id>) lancé dans le nouvel onglet.
  let coworkJoinId = "";
  const rawArgs = args;
  args = [];
  for (let i = 0; i < rawArgs.length; i++) {
    const a = rawArgs[i];
    if (a === "--cowork") {
      if (rawArgs[i + 1] && !rawArgs[i + 1].startsWith("-")) { coworkJoinId = rawArgs[++i]; continue; }
    }
    const mc = /^--cowork=(.+)$/.exec(a);
    if (mc) { coworkJoinId = mc[1]; continue; }
    args.push(a);
  }
  if (args.includes("--version") || args.includes("-v")) { console.log(`${PKG.version} (build ${buildId()})`); return; }
  if (args.includes("--help") || args.includes("-h")) {
    console.log(`AuraCode v${PKG.version} — propulsé par ${AUTOAI_PRODUCT} (produit de ${AUTOAI_VENDOR})\n\nUsage:\n  auracode              Démarre l'assistant (intro + chat)\n  auracode setup          Écran d'installation pastel (effort)\n  auracode login          Vérifie AutoAI (sans connexion VTH)\n  auracode logout         Indique comment changer de clé AutoAI\n  auracode new            Nouvelle conversation\n  auracode update         Met à jour le .exe (Windows)\n  auracode uninstall      Désinstalle (confirmation, données effacées)\n  auracode --cowork <id>  Rejoint un Cowork (lien valable 15 min max)\n  auracode --effort X     Effort (low, middle, high, xhigh)\n  auracode "question"       Réponse unique sans ouvrir l'interface\n  auracode -p "question" [--output-format=json]  Réponse directe scriptable (pipe/CI)\n  Plein écran : F2 = API actuelle • /new /delete /effort /lang /sessions /conv /resume /retry /bash /read /run /write /mkdir /touch /init /rewind /cost /skills /cowork /auto /permissions /reach /doctor /stats /quota /image /copy /export /theme /update /queue /clear /help (/tape /help pour tout voir, !cmd = shell direct, Ctrl+O = switch conv)\n`);
    return;
  }
  if (coworkJoinId) {
    const ci = coworkParseId(coworkJoinId);
    if (!ci.valid) { console.log("Lien Cowork invalide."); process.exitCode = 1; return; }
    if (ci.expired) { console.log("Ce lien Cowork a expiré (15 minutes maximum). Demande un nouveau lien /cowork."); process.exitCode = 1; return; }
  }
  // Mise à jour de sécurité : update et uninstall restent toujours accessibles.
  const bypassSecurity = args[0] === "update" || args[0] === "uninstall";
  const securityP = bypassSecurity ? Promise.resolve(null) : checkSecurityUpdate();
  const requireSecurity = async () => {
    const sec = await securityP;
    if (!sec) return true;
    await enforceSecurityUpdate(sec);
    return false;
  };
  purgeStoredSecrets();
  let model = AUTOAI_DEFAULT_MODEL, effort = "high", lang = "fr";
  try {
    const saved = loadJson(CONFIG_FILE, {});
    if (typeof saved.model === "string" && saved.model.trim()) model = autoaiModel(saved.model);
    if (saved.effort) effort = saved.effort;
    if (saved.lang) lang = saved.lang;
  } catch { /* config absente, défauts */ }
  const mi = args.indexOf("--model");
  if (mi >= 0 && args[mi + 1]) model = autoaiModel(args[mi + 1]);
  const ei = args.indexOf("--effort");
  if (ei >= 0 && args[ei + 1]) effort = args[ei + 1];
  let printMode = false, outFormat = "text";
  args = args.filter((a) => {
    if (a === "-p" || a === "--print") { printMode = true; return false; }
    const m = /^--output-format=(.+)$/.exec(a);
    if (m) { outFormat = m[1] === "json" ? "json" : "text"; return false; }
    return true;
  });

  if (args[0] === "login") {
    if (!(await requireSecurity())) return;
    console.log(`${AUTOAI_PRODUCT} (produit de ${AUTOAI_VENDOR}) : ${API}`);
    const envKey = String(process.env.AUTOAI_API_KEY || "").trim();
    console.log("Clé : " + (envKey ? "AUTOAI_API_KEY (environnement)" : "clé de service intégrée"));
    let ok = false;
    try { ok = await runHealthSequence(); } catch { ok = false; }
    if (ok) console.log("AutoAI OK — aucune connexion à VTH nécessaire.");
    else console.log("Clé refusée ou AutoAI injoignable : vérifie AUTOAI_API_KEY et ta connexion, puis relance auracode login.");
    return;
  }
  if (args[0] === "logout") {
    if (!(await requireSecurity())) return;
    console.log(`${AUTOAI_PRODUCT} utilise une clé de service intégrée : aucune session à déconnecter.`);
    console.log("Pour changer de clé : définis AUTOAI_API_KEY dans ton environnement puis relance auracode.");
    return;
  }
  if (args[0] === "uninstall") {
    await cmdUninstall();
    return;
  }
  if (args[0] === "setup") {
    if (!(await requireSecurity())) return;
    await cmdSetup();
    return;
  }
  if (args[0] === "new") {
    if (!(await requireSecurity())) return;
    const key = getKey();
    if (!key) { console.log("Clé AutoAI absente. Définis AUTOAI_API_KEY puis relance."); return; }
    const id = await newSession(key, model);
    console.log("Nouvelle conversation : " + id);
    return;
  }
  if (args[0] === "update") {
    await selfUpdate();
    return;
  }
  const first = args[0];
  if (first && !["login", "logout", "new", "setup", "update"].includes(first) && !first.startsWith("-")) {
    // Mode one-shot : auracode "ma question" → réponse directe, sans interface.
    if (!(await requireSecurity())) return;
    const q = args.join(" ");
    let key = getKey();
    if (!key) { console.log("Clé AutoAI absente. Définis AUTOAI_API_KEY puis relance."); return; }
    let sid = getSessionId();
    try {
      if (!sid) sid = await newSession(key, model);
      const priorDisplay = localConversationLoad(sid);
      const d = await api("/api/chat", { message: q, session_id: sid, model, effort, remember: true }, key);
      const tc = Array.isArray(d.tool_calls) && d.tool_calls.length ? d.tool_calls[0] : null;
      const answer = (d.reply || "").trim() || (tc ? `Action demandée : ${tc.name}. Lance auracode en plein écran pour l'exécuter.` : "(réponse vide d'AutoAI — réessaie)");
      try {
        localConversationSave(sid, priorDisplay.concat([
          { role: "user", text: q, time: timeStr() },
          { role: "assistant", text: answer, full: answer, time: timeStr() },
        ]), { model, cwd: process.cwd() });
      } catch { /* ignore */ }
      if (printMode && outFormat === "json") console.log(JSON.stringify({ effort, session_id: sid, answer }));
      else console.log("\n" + answer + "\n");
    } catch (e) {
      const er = e.data || {};
      console.log(er.quota_exceeded ? (er.error || "Quota épuisé.") : "Erreur (" + (e.status || "?") + ") : " + e.message);
    }
    return;
  }

  let updateAvailable = null;
  if (coworkJoinId && !(await requireSecurity())) return;
  if (!coworkJoinId) {
    const sp = await splash(securityP);
    updateAvailable = sp.latest;
    if (sp.security) { await enforceSecurityUpdate(sp.security); return; }
    const party = newYear2027Party() && process.stdout.isTTY
      ? { msg: "🎆 Bonne année 2027 ! (touche pour passer)", title: NEW_YEAR_2027_TITLE }
      : aura13Party() ? { msg: "🎆 Aura 1.3 est sortie ! Célébration... (touche pour passer)", title: "🎆 Aura 1.3 est là ! 🎆" } : null;
    if (party) {
      console.log(party.msg);
      await runFireworks(null, 7, party.title);
    }
  }
  let key = getKey();
  if (!key) {
    console.log("Clé AutoAI absente. Définis AUTOAI_API_KEY puis relance.");
    return;
  }
  // Diagnostic AutoAI au lancement (sauté pour l'onglet Cowork, qui doit s'ouvrir vite).
  if (!coworkJoinId) { try { await runHealthSequence(); } catch { /* silencieux */ } }
  try {
    if (!coworkJoinId && !getSessionId()) {
      // Reprend la dernière conversation locale enregistrée au lieu d'en créer
      // une neuve à chaque dossier (historique stocké dans ~/.auracode).
      let synced = false;
      try {
        const d = await api("/api/sessions", null, key, "GET");
        const list = d.sessions || [];
        if (list.length) {
          const s = list[list.length - 1];
          setSessionId(s.session_id);
          if (s.model) model = autoaiModel(s.model);
          synced = true;
        }
      } catch { /* ignore */ }
      if (!synced) await newSession(key, model);
    }
  } catch (e) {
    console.log("Erreur API (" + (e.status || "?") + ") : " + e.message);
    return;
  }
  // ---------- Mode plein écran ----------
  const state = { key, model, effort, lang, theme: "pastel" };
  try {
    const savedTheme = loadJson(CONFIG_FILE, {}).theme;
    if (savedTheme && THEMES[savedTheme]) {
      Object.assign(P, THEMES[savedTheme]);
      state.theme = savedTheme;
    }
  } catch { /* défaut pastel */ }
  await runTUI(state, updateAvailable, { coworkJoinId, coworkJoinName: "PC 2" });
  return;

}

main().catch((e) => { console.error("Erreur fatale :", e.message); process.exit(1); });
