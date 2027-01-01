// cli/src/shared.js — constantes, helpers purs et petits moteurs (aucune dépendance métier).
// Bundlé dans cli/bin/auracode.js via `node scripts/bundle.js`.
const fs = require("fs");
const os = require("os");
const path = require("path");
const readline = require("readline");
const crypto = require("crypto");
const net = require("net");
const { exec, execFile, execFileSync, execSync, spawn } = require("child_process");
const https = require("https");
const http = require("http");

const HOME = path.join(os.homedir(), ".auracode");
const CONFIG_FILE = path.join(HOME, "config.json");
const SESSIONS_FILE = path.join(HOME, "sessions.json");
const HIST_FILE = path.join(HOME, "history.json");

const PKG = { version: "1.4.0.0.20" };
const DISCORD_CLIENT_ID = "1560995251307552848";
let discordSock = null;
let discordReady = false;
let discordPending = [];
const DISCORD_START = Date.now();
let pipeIdx = 0;

function discordFrame(obj) {
  const str = JSON.stringify(obj);
  const len = Buffer.byteLength(str);
  const buf = Buffer.alloc(4 + len);
  buf.writeUInt32LE(len, 0);
  buf.write(str, 4);
  return buf;
}

function discordSendRaw(obj) {
  if (!discordSock || discordSock.destroyed) {
    discordPending.push(obj);
    return;
  }
  try { discordSock.write(discordFrame(obj)); } catch { /* ignore */ }
}

function discordTryPipe(i) {
  try {
    const s = net.createConnection(`\\\\.\\pipe\\discord-ipc-${i}`);
    let buf = Buffer.alloc(0);
    s.on("connect", () => {
      discordSock = s;
      pipeIdx = i;
      discordSendRaw({ v: 1, client_id: DISCORD_CLIENT_ID });
    });
    s.on("data", (chunk) => {
      try {
        buf = Buffer.concat([buf, chunk]);
        while (buf.length >= 4) {
          const len = buf.readUInt32LE(0);
          if (len <= 0 || len > 10485760) { buf = Buffer.alloc(0); break; }
          if (buf.length < 4 + len) break;
          let payload = null;
          try { payload = JSON.parse(buf.slice(4, 4 + len).toString("utf8")); } catch { buf = buf.slice(4 + len); continue; }
          buf = buf.slice(4 + len);
          if (payload && payload.evt === "READY") {
            discordReady = true;
            while (discordPending.length) discordSendRaw(discordPending.shift());
          }
        }
      } catch { /* ignore parse errors */ }
    });
    s.on("error", () => { try { s.destroy(); } catch { /* ignore */ } });
    s.on("close", () => {
      if (discordSock === s) { discordSock = null; discordReady = false; setTimeout(discordReconnect, 15000); }
    });
    return true;
  } catch { return false; }
}

function discordConnect() {
  if (discordSock) return;
  for (let i = 0; i < 10; i++) {
    if (discordTryPipe(i)) return;
  }
  setTimeout(discordConnect, 15000);
}

function discordReconnect() { discordConnect(); }

function discordPresence(state, details) {
  discordSendRaw({
    cmd: "SET_ACTIVITY",
    args: {
      pid: process.pid,
      activity: {
        name: "AuraCode",
        state: String(state || "").slice(0, 128),
        details: String(details || "").slice(0, 128),
        timestamps: { start: DISCORD_START },
        assets: { large_text: "AuraCode by VTH Group" },
        instance: false
      },
      nonce: String(Date.now())
    }
  });
}

function discordClear() {
  discordSendRaw({
    cmd: "SET_ACTIVITY",
    args: { pid: process.pid, activity: null, nonce: String(Date.now()) }
  });
}

function discordStatus() {
  return {
    connected: !!discordSock && !discordSock.destroyed,
    ready: discordReady,
    pipe: discordSock ? `discord-ipc-${pipeIdx}` : null,
    clientId: DISCORD_CLIENT_ID
  };
}

// ---------- Helpers HTTP / réseau ----------
const httpGet = (url, timeout = 10000) =>
  new Promise((resolve, reject) => {
    const u = new URL(url);
    const lib = u.protocol === "https:" ? https : http;
    const req = lib.get(
      u,
      { timeout, headers: { "User-Agent": `AuraCode/${PKG.version}` } },
      (res) => {
        let data = "";
        res.on("data", (c) => (data += c));
        res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: data }));
      }
    );
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", reject);
  });

const httpPost = (url, body, timeout = 10000) =>
  new Promise((resolve, reject) => {
    const u = new URL(url);
    const lib = u.protocol === "https:" ? https : http;
    const payload = typeof body === "string" ? body : JSON.stringify(body);
    const req = lib.request(
      u,
      {
        method: "POST",
        timeout,
        headers: {
          "User-Agent": `AuraCode/${PKG.version}`,
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(payload)
        }
      },
      (res) => {
        let data = "";
        res.on("data", (c) => (data += c));
        res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: data }));
      }
    );
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", reject);
    req.write(payload);
    req.end();
  });

const resolveDns = (host) =>
  new Promise((resolve, reject) => {
    dns.lookup(host, (err, address, family) =>
      err ? reject(err) : resolve({ address, family: family === 4 ? "IPv4" : "IPv6" })
    );
  });

const dns = require("dns");

const hashStr = (algo, text) => crypto.createHash(algo).update(text).digest("hex");

const randPass = (len = 16) => {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*";
  let out = "";
  for (let i = 0; i < len; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
};

const b64enc = (t) => Buffer.from(t).toString("base64");
const b64dec = (t) => Buffer.from(t, "base64").toString("utf8");

const rot13 = (t) => t.replace(/[a-zA-Z]/g, (c) =>
  String.fromCharCode(((c <= "Z" ? 65 : 97) + ((c.toUpperCase().charCodeAt(0) - (c <= "Z" ? 65 : 97) + 13) % 26)))
);

const qrUrl = (text) => `https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=${encodeURIComponent(text)}`;

const pingUrl = async (url) => {
  const t0 = Date.now();
  try {
    const r = await httpGet(url, 5000);
    return { ok: true, ms: Date.now() - t0, status: r.status };
  } catch (e) { return { ok: false, ms: Date.now() - t0, error: e.message }; }
};

const calcBmi = (weightKg, heightCm) => {
  const h = heightKg ? heightKg / 100 : heightKg / 100;
  const bmi = weightKg / (h * h);
  return { bmi: Math.round(bmi * 10) / 10, label: bmi < 18.5 ? "maigreur" : bmi < 25 ? "normal" : bmi < 30 ? "surpoids" : "obésité" };
};

const calcAge = (dateStr) => {
  const d = new Date(dateStr);
  const now = new Date();
  let age = now.getFullYear() - d.getFullYear();
  const m = now.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < d.getDate())) age--;
  return age;
};

const emojiList = ["😀","😃","😄","😁","😆","😅","😂","🤣","😊","😇","🙂","🙃","😉","😌","😍","🥰","😘","😗","😙","😚","😋","😛","😝","😜","🤪","🤨","🧐","🤓","😎","🥸","🤩","🥳","😏","😒","😞","😔","😟","😕","🙁","😮","😯","😲","😳","😦","😧","😨","😰","😥","😢","😭","😱","😖","😣","😩","😫","😤","😠","😡","🤬","😈","👿","💀","💩","🤡","👹","👺","🤢","🤮","🤧","😷","🤒","🤕","🤑","🤠","😺","😸","😹","😻","😼","😽","🙀","😿","😾"];
const randomEmoji = () => emojiList[Math.floor(Math.random() * emojiList.length)];

const fortunes = [
  "La chance sourit aux audacieux.",
  "Une surprise agréable vous attend cette semaine.",
  "Ne craignez pas le changement, embrassez-le.",
  "Votre travail acharné portera bientôt ses fruits.",
  "L'amitié véritable est un trésor inestimable.",
  "Une opportunité inattendue se présente à vous.",
  "La patience est la clé du succès.",
  "Vous allez découvrir quelque chose d'extraordinaire.",
  "Écoutez votre intuition, elle ne vous trompe pas.",
  "Une rencontre marquante approche."
];
const randomFortune = () => fortunes[Math.floor(Math.random() * fortunes.length)];
// ---------- Système ----------
const cpuInfo = () => {
  try {
    const cpus = os.cpus();
    const model = cpus[0] ? cpus[0].model : "inconnu";
    const speed = cpus[0] ? cpus[0].speed : 0;
    return model + " ×" + cpus.length + " (" + speed + " MHz)";
  } catch { return "inconnu"; }
};
const memInfo = () => {
  const total = os.totalmem();
  const free = os.freemem();
  const used = total - free;
  return { total, free, used, pct: total ? Math.round((used / total) * 100) : 0 };
};
const sysUptime = () => {
  const s = Math.floor(process.uptime());
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return padLeft(h, 2) + ":" + padLeft(m, 2) + ":" + padLeft(sec, 2);
};
const sysUptimeBoot = () => {
  try {
    const up = os.uptime();
    const h = Math.floor(up / 3600);
    const m = Math.floor((up % 3600) / 60);
    const sec = Math.floor(up % 60);
    return padLeft(h, 2) + ":" + padLeft(m, 2) + ":" + padLeft(sec, 2);
  } catch { return "inconnu"; }
};
const envVar = (name) => process.env[name] || "(non définie)";
const envAll = () => {
  const keys = Object.keys(process.env).sort();
  return keys.map((k) => k + "=" + process.env[k]).join("\n");
};
const whoami = () => {
  try { return os.userInfo().username || require("os").userInfo().username; } catch { return "inconnu"; }
};
const hostname = () => os.hostname();
const localIp = () => {
  try {
    const nets = os.networkInterfaces();
    for (const name of Object.keys(nets)) {
      for (const net of nets[name]) {
        if (net.family === "IPv4" && !net.internal) return net.address;
      }
    }
  } catch { /* ignore */ }
  return "inconnu";
};
const publicIp = async () => {
  try {
    const r = await httpGet("https://api.ipify.org?format=json", 5000);
    return JSON.parse(r.body || "{}").ip || "inconnu";
  } catch { return "inconnu"; }
};
const netIfaces = () => {
  try {
    const nets = os.networkInterfaces();
    const out = [];
    for (const name of Object.keys(nets)) {
      for (const net of nets[name]) {
        out.push(name + " : " + net.family + " " + net.address + (net.internal ? " (loopback)" : ""));
      }
    }
    return out.join("\n") || "aucune interface";
  } catch { return "inconnu"; }
};
const psList = async () => {
  try {
    const cmd = process.platform === "win32" ? "tasklist" : "ps -eo pid,comm,%cpu,%mem";
    const r = await execPromise(cmd);
    return (r.stdout || "").slice(0, 8000) || "(vide)";
  } catch (e) { return e.message; }
};
const killPid = async (pid) => {
  try {
    const cmd = process.platform === "win32" ? "taskkill /PID " + pid + " /F" : "kill " + pid;
    const r = await execPromise(cmd);
    return (r.stdout || r.stderr || "terminé").slice(0, 1000);
  } catch (e) { return e.message; }
};
const whichCmd = async (cmd) => {
  try {
    const c = process.platform === "win32" ? "where " + cmd : "which " + cmd;
    const r = await execPromise(c);
    return (r.stdout || "introuvable").slice(0, 2000);
  } catch { return "introuvable"; }
};
const hexDump = (file) => {
  try {
    const data = fs.readFileSync(file);
    let out = "";
    for (let i = 0; i < Math.min(data.length, 256); i += 16) {
      const hex = data.slice(i, i + 16).map((b) => padLeft(b.toString(16), 2)).join(" ");
      const asc = data.slice(i, i + 16).map((b) => (b >= 32 && b < 127 ? String.fromCharCode(b) : ".")).join("");
      out += padLeft(i.toString(16), 4) + "  " + padRight(hex, 47) + "  " + asc + "\n";
    }
    return out || "(vide)";
  } catch (e) { return e.message; }
};
const countLines = (file) => {
  try { return fs.readFileSync(file, "utf8").split("\n").length + " lignes"; } catch (e) { return e.message; }
};
const countWords = (file) => {
  try { return fs.readFileSync(file, "utf8").split(/\s+/).filter(Boolean).length + " mots"; } catch (e) { return e.message; }
};
const grepFile = (pattern, file) => {
  try {
    const lines = fs.readFileSync(file, "utf8").split("\n");
    const re = new RegExp(pattern);
    const hits = lines.filter((l) => re.test(l));
    return hits.length ? hits.slice(0, 30).join("\n") : "aucune correspondance";
  } catch (e) { return e.message; }
};
const sysArch = () => os.arch() + " " + os.platform() + " " + os.release();
const execPromise = (cmd) =>
  new Promise((resolve, reject) => {
    exec(cmd, { timeout: 15000, maxBuffer: 1024 * 1000 }, (err, stdout, stderr) => {
      if (err) reject(err || new Error(stderr || "erreur inconnue"));
      else resolve({ stdout, stderr });
    });
  });

// ---------- Mise en avant / présentation ----------
const boxChars = { tl: "┌", tr: "┐", bl: "└", br: "┘", h: "─", v: "│" };
const padRight = (s, len) => s + " ".repeat(Math.max(0, len - s.length));
const padLeft = (s, len) => " ".repeat(Math.max(0, len - s.length)) + s;
const padCenter = (s, len) => {
  const p = Math.max(0, len - s.length);
  return " ".repeat(Math.floor(p / 2)) + s + " ".repeat(Math.ceil(p / 2));
};
const boxText = (lines) => {
  const w = Math.max(...lines.map((l) => l.length));
  const top = boxChars.tl + boxChars.h.repeat(w + 2) + boxChars.tr;
  const bot = boxChars.bl + boxChars.h.repeat(w + 2) + boxChars.br;
  const rows = lines.map((l) => boxChars.v + " " + padRight(l, w) + " " + boxChars.v);
  return [top, ...rows, bot].join("\n");
};
const frameText = (text, ch = "─") => {
  const w = Math.max(...text.split("\n").map((l) => l.length), 10);
  const top = ch.repeat(w + 2);
  const mid = text.split("\n").map((l) => ch + " " + padRight(l, w) + " " + ch).join("\n");
  return [top, mid, top].join("\n");
};
const vlen = (s) => stripAnsi(s).length;
const bannerFiglet = (text) => {
  const map = {
    "A":" ██╗   ██╗ ██████╗ ██████╗ \n ██║   ██║██╔═══██╗██╔══██╗\n  ██║ ██╔╝██║   ██║██████╔╝\n   █████╔╝██║   ██║██╔═══╝ \n    ██╔═╝ ██║   ██║██║     \n   ██║   ╚██████╔╝██████╗ \n   ╚═╝    ╚═════╝ ╚═════╝ ",
    "B":" ██████╗ ██████╗ \n ██╔══██╗██╔══██╗\n ██████╔╝██████╔╝\n ██╔══██╗██╔═══╝ \n ██║  ██║██████╔╝\n ╚═╝   ╚═╝╚═════╝ ",
    "C":"  ██████╗\n ██╔════╝\n ██║     \n ██║     \n ╚██████╗\n  ╚═════╝ ",
    "D":" ██████╗ \n ██╔══██╗\n ██████╔╝\n ██╔══██╗\n ██████╔╝\n ╚═════╝ ",
    "E":" ██████╗\n ██╔══██╗\n ██████╔╝\n ██╔═══╝ \n ██╔══██╗\n ██████╔╝",
    "F":" ██████╗\n ██╔══██╗\n ██████╔╝\n ██╔═══╝ \n ██║     \n ██║     ",
    "G":"  ██████╗\n ██╔═══██╗\n ██║     \n ██║   ██╗\n ╚██████╔╝\n  ╚═════╝ ",
    "H":" ██╗   ██╗\n ██║   ██║\n ███████║\n ██╔══██║\n ██║  ██║\n ╚═╝   ╚═╝",
    "I":"  ██████╗\n      ██║\n     ██║\n    ██║\n ██████╔╝\n ╚══════╝ ",
    "J":"        ██║\n        ██║\n ██╗   ██║\n ██║   ██║\n ╚██████╔╝\n  ╚═════╝ ",
    "K":" ██╗   ██╗\n ██║   ██║\n ███████║\n ██╔═██╗ \n ██║  ██╗\n ██║   ██╗",
    "L":" ██╗    \n ██║    \n ██║    \n ██║    \n ███████╗\n ╚══════╝",
    "M":" ██╗   ██╗ ██╗   ██╗\n ████████║ ████████║\n ██╔════██║ ██╔════██║\n ██║     ██║ ██║     ██║\n ██║     ██║ ███████║\n ╚═╝     ╚═╝ ╚══════╝",
    "N":" ██╗   ██╗\n ████ ██║\n ██ ████║\n ██╗ ██║\n ██║  ██║\n ╚═╝   ╚═╝",
    "O":"  ██████╗\n ██╔══██╗\n ███████║\n ██╔══██║\n ██████╔╝\n ╚═════╝ ",
    "P":" ██████╗ \n ██╔══██╗\n ██████╔╝\n ██╔═══╝ \n ██║     \n ██║     ",
    "Q":"  ██████╗\n ██╔══██╗\n ███████║\n ██╔══██║\n ██████╔╝\n ╚══════╝ ",
    "R":" ██████╗ \n ██╔══██╗\n ██████╔╝\n ██╔═██╗ \n ██║  ██╗\n ██║   ██╗",
    "S":" ███████╗\n ██╔════╝\n  ██████╗\n ╚════██║\n ███████║\n ╚══════╝",
    "T":" ████████╗\n     ██╔╝\n    ██╔╝\n   ██╔╝\n   ██║\n   ╚═╝",
    "U":" ██╗   ██╗\n ██║   ██║\n ██║   ██║\n ██║   ██║\n ╚██████╔╝\n  ╚═════╝ ",
    "V":" ██╗   ██╗\n ██║   ██║\n ██║   ██║\n ╚██╗ ██╔╝\n  ╚████╔╝\n   ╚══╝ ",
    "W":" ██╗   ██╗ ██╗   ██╗\n ██║   ██║ ██║   ██║\n ██║   ██║ ██║   ██║\n ██║   ██║ ██║   ██║\n ╚██████╔╝╚██████╔╝\n  ╚═════╝ ╚═════╝ ",
    "X":" ██╗ ██╗\n  ████╔╝\n   ██╔╝\n   ██╔╝\n  ████╗\n ██╗ ██╗",
    "Y":" ██╗   ██╗\n  █████╔╝\n   ████╔╝\n   ██╔╝\n   ██║\n   ██║",
    "Z":" ██████╗\n     ╚██╔╝\n    ██╔╝\n   ██╔╝\n  ██████╗"
  };
  return text.toUpperCase().split("").map((c) => map[c] || " ? ").join("   ");
};
const calendar = (year, month) => {
  const d = new Date(year, month - 1, 1);
  const days = new Date(year, month, 0).getDate();
  const start = d.getDay();
  const rows = ["Lu Ma Me Je Ve Sa Di"];
  let line = "   ".repeat(start);
  for (let i = 1; i <= days; i++) {
    line += (i < 10 ? " " : "") + i + " ";
    if ((start + i) % 7 === 0 || i === days) { rows.push(line); line = ""; }
  }
  return rows.join("\n");
};
const clockAscii = () => {
  const now = new Date();
  const h = now.getHours(), m = now.getMinutes();
  return ["┌─────────┐","│ " + padLeft(h,2) + ":" + padLeft(m,2) + " │","└─────────┘","  " + now.toLocaleTimeString()].join("\n");
};
const ruler = (len = 40) => "1234567890" + " ".repeat(len - 10) + "\n" + "----------|" + "-".repeat(len - 10);
const strikethrough = (t) => t.split("").map((c) => c + "\u0336").join("");
const underline = (t) => t.split("").map((c) => c + "\u0332").join("");
const mirror = (t) => t.split("").reverse().join("");
const flip = (t) => t.split("\n").map((l) => l.split("").reverse().join("")).join("\n");


const asciiFiglet = (text) => {
  const map = {
    "A":"  /\\  \n /__\\\n|    |",
    "B":"|--|\n|__|",
    "C":" ___\n|   \n|__ ",
    "D":"|--\n|__",
    "E":"|---\n|   \n|---",
    "F":"|---\n|   \n|  ",
    "G":" ___\n|   \n|__ ",
    "H":"| | \n|-- \n| | ",
    "I":"---\n | \n---",
    "J":"   |\n   |\n__| ",
    "K":"| |\n|--\n| | ",
    "L":"|  \n|  \n|__",
    "M":"| | | | \n| | | | \n| |_| |",
    "N":"|  |\n|   |\n|    |",
    "O":" ___\n/   \\\n\\___/",
    "P":"|--\n|--\n|  ",
    "Q":" ___\n/   \\\n\\__/ ",
    "R":"|--\n|--\n| \\ ",
    "S":" ___\n   \n ___",
    "T":"---\n | \n | ",
    "U":"| |\n| |\n|_| ",
    "V":"| |\n| | \n \\| ",
    "W":"| | |\n| | | \n|_|_|",
    "X":"| | \n| | \n \\| ",
    "Y":"| |\n| | \n |  ",
    "Z":"----\n   |\n----"
  };
  return text.toUpperCase().split("").map((c) => map[c] || c).join("\n");
};

const ART_LINES = [
  " █████╗ ██╗   ██╗██████╗  █████╗  ██████╗ ██████╗ ██████╗ ███████╗",
  "██╔══██╗██║   ██║██╔══██╗██╔══██╗██╔════╝██╔═══██╗██╔══██╗██╔════╝",
  "███████║██║   ██║██████╔╝███████║██║     ██║   ██║██║  ██║█████╗",
  "██╔══██║██║   ██║██╔══██╗██╔══██║██║     ██║   ██║██║  ██║██╔══╝",
  "██║  ██║╚██████╔╝██║  ██║██║  ██║╚██████╗╚██████╔╝██████╔╝███████╗",
  "╚═╝  ╚═╝ ╚═════╝ ╚═╝  ╚═╝╚═╝  ╚═╝ ╚═════╝ ╚═════╝╚═════╝ ╚══════╝",
];
const ART_COLORS = ["pink", "peach", "butter", "mint", "aqua", "sky", "lavender", "lilac", "coral", "pink"];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- Palette pastel ----------
const P = {
  reset: "\x1b[0m",
  pink: "\x1b[38;2;255;179;199m",
  mint: "\x1b[38;2;150;230;190m",
  lavender: "\x1b[38;2;190;190;235m",
  peach: "\x1b[38;2;255;200;150m",
  sky: "\x1b[38;2;160;210;250m",
  lemon: "\x1b[38;2;255;240;170m",
  dim: "\x1b[38;2;170;170;180m",
  lilac: "\x1b[38;2;216;180;254m",
  aqua: "\x1b[38;2;165;243;252m",
  butter: "\x1b[38;2;253;230;138m",
  coral: "\x1b[38;2;253;164;175m",
  bold: "\x1b[1m",
};
const pastel = (color, s) => P[color] + s + P.reset;

// ---------- Health check AutoAI (produit de VTH AI) au lancement ----------
async function runHealthSequence(sys) {
  const say = sys || ((t) => console.log(t));
  say(pastel("dim", `◆ Vérification d'${AUTOAI_PRODUCT} (produit de ${AUTOAI_VENDOR})…`));
  await sleep(250);
  const ok = await autoaiHealth(8000);
  if (ok) {
    say(pastel("mint", `  ✓ ${AUTOAI_PRODUCT} opérationnel — produit de ${AUTOAI_VENDOR}`));
    return true;
  }
  say(pastel("coral", `  ✗ ${AUTOAI_PRODUCT} injoignable ou clé refusée — vérifie ta connexion / AUTOAI_API_KEY.`));
  return false;
}

function pastelBox(title, lines) {
  const width = 58;
  const bar = P.lavender + "─".repeat(width) + P.reset;
  console.log(bar);
  console.log(P.bold + P.pink + "  " + title + P.reset);
  console.log(bar);
  (lines || []).forEach((l) => console.log("  " + l));
  console.log(bar);
}

// Thèmes de couleur (pastel par défaut, modifiables avec /theme).
const THEMES = {
  pastel: { pink: "\x1b[38;2;255;179;199m", mint: "\x1b[38;2;150;230;190m", lavender: "\x1b[38;2;190;190;235m", peach: "\x1b[38;2;255;200;150m", sky: "\x1b[38;2;160;210;250m", lemon: "\x1b[38;2;255;240;170m", dim: "\x1b[38;2;170;170;180m", lilac: "\x1b[38;2;216;180;254m", aqua: "\x1b[38;2;165;243;252m", butter: "\x1b[38;2;253;230;138m", coral: "\x1b[38;2;253;164;175m" },
  sunset: { pink: "\x1b[38;2;255;107;107m", mint: "\x1b[38;2;255;209;102m", lavender: "\x1b[38;2;244;162;97m", peach: "\x1b[38;2;231;111;81m", sky: "\x1b[38;2;233;196;106m", lemon: "\x1b[38;2;244;162;97m", dim: "\x1b[38;2;150;150;150m", lilac: "\x1b[38;2;255;158;181m", aqua: "\x1b[38;2;255;200;130m", butter: "\x1b[38;2;255;220;130m", coral: "\x1b[38;2;255;120;110m" },
  ocean: { pink: "\x1b[38;2;72;202;228m", mint: "\x1b[38;2;144;224;239m", lavender: "\x1b[38;2;119;141;169m", peach: "\x1b[38;2;100;223;223m", sky: "\x1b[38;2;0;187;249m", lemon: "\x1b[38;2;128;255;219m", dim: "\x1b[38;2;140;140;140m", lilac: "\x1b[38;2;180;160;255m", aqua: "\x1b[38;2;120;240;255m", butter: "\x1b[38;2;190;255;220m", coral: "\x1b[38;2;120;220;230m" },
  mono: { pink: "\x1b[37m", mint: "\x1b[37m", lavender: "\x1b[37m", peach: "\x1b[37m", sky: "\x1b[37m", lemon: "\x1b[37m", dim: "\x1b[90m", lilac: "\x1b[37m", aqua: "\x1b[37m", butter: "\x1b[37m", coral: "\x1b[37m" },
  opencode: { pink: "\x1b[38;2;255;95;86m", mint: "\x1b[38;2;80;200;120m", lavender: "\x1b[38;2;150;160;180m", peach: "\x1b[38;2;255;150;100m", sky: "\x1b[38;2;120;170;220m", lemon: "\x1b[38;2;230;220;170m", dim: "\x1b[38;2;130;135;145m", lilac: "\x1b[38;2;180;150;220m", aqua: "\x1b[38;2;100;200;210m", butter: "\x1b[38;2;220;200;130m", coral: "\x1b[38;2;255;110;100m" },
};

function loadJson(p, fallback) {
  try { return JSON.parse(fs.readFileSync(p, "utf8")); }
  catch { return fallback; }
}
function saveJson(p, obj) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const data = JSON.stringify(obj, null, 2);
  // Écriture atomique : fichier temporaire puis renommage (évite un JSON coupé en deux).
  const tmp = p + ".tmp-" + process.pid + "-" + Math.random().toString(36).slice(2, 8);
  try {
    fs.writeFileSync(tmp, data);
    fs.renameSync(tmp, p);
  } catch (e) {
    try { fs.unlinkSync(tmp); } catch { /* ignore */ }
    fs.writeFileSync(p, data);
  }
}
function getInstallDir() {
  if (process.platform === "win32") {
    const base = process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
    return path.join(base, "AuraCode");
  }
  return path.join(os.homedir(), ".auracode-cli");
}

function uninstallCmds(dir, wipeData) {
  const cmds = [];
  cmds.push(`if (Test-Path '${dir}') { Remove-Item -Recurse -Force '${dir}' }`);
  cmds.push(`$p=[Environment]::GetEnvironmentVariable('Path','User'); $n=($p -split ';' | Where-Object { $_ -and $_.TrimEnd('\\') -ne '${dir}'.TrimEnd('\\') }) -join ';'; [Environment]::SetEnvironmentVariable('Path',$n,'User')`);
  if (wipeData) cmds.push(`if (Test-Path '${HOME}') { Remove-Item -Recurse -Force '${HOME}' }`);
  return cmds.join("; ");
}

// --- Désinstallation réelle : détection du mode + plan + script ---
// classifyInstall(o) est pur et testable : o = { execPath, filename, localData }.
// kind: 'exe' (binaire SEA) | 'npm' (npm -g) | 'script' (install.ps1) | 'repo' (sources dev).
function classifyInstall(o) {
  o = o || {};
  const f = String(o.filename || "");
  const e = String(o.execPath || "");
  if (/auracode\.exe$/i.test(e)) return { kind: "exe", dir: path.dirname(e) };
  const m = /node_modules[\\/]auracode([\\/]|$)/i.exec(f);
  if (m) {
    let dir = f.slice(0, m.index + m[0].length);
    dir = dir.replace(/[\\/]+$/, "");
    return { kind: "npm", dir };
  }
  const local = o.localData ? path.join(o.localData, "AuraCode") : "";
  if (local) {
    const fl = f.toLowerCase();
    const ll = local.toLowerCase();
    if (fl === ll || fl.startsWith(ll + path.sep)) return { kind: "script", dir: local };
  }
  return { kind: "repo", dir: "" };
}

function detectInstall() {
  const info = classifyInstall({
    execPath: process.execPath,
    filename: __filename,
    localData: process.platform === "win32" ? (process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local")) : "",
  });
  let exists = false;
  try { exists = !!info.dir && fs.existsSync(info.dir); } catch { exists = false; }
  info.exists = exists;
  return info;
}

// Script PowerShell caché unique : attend la fin du processus AuraCode, échange l'exe si fourni, puis relance.
function buildExeRelaunchPs(o) {
  o = o || {};
  const q = (s) => "'" + String(s == null ? "" : s).replace(/'/g, "''") + "'";
  const pid = Math.max(0, Math.floor(Number(o.pid) || 0));
  const exe = q(o.exePath || "");
  const tmp = o.tmp ? String(o.tmp) : "";
  const parts = [];
  if (pid > 0) parts.push(`Wait-Process -Id ${pid} -ErrorAction SilentlyContinue;`);
  if (tmp) {
    parts.push(`$p=${exe}; $n=${q(tmp)}; $i=0; while ((Test-Path $p) -and ($i -lt 120)) { try { Move-Item -Force $n $p; break } catch { Start-Sleep -Milliseconds 500 }; $i++ };`);
  }
  parts.push(`Start-Process ${tmp ? "$p" : exe}`);
  return parts.join(" ");
}

// Plan de relance après /update : exe Windows, ou script Node avec les mêmes arguments.
function updateRelaunchPlan(o) {
  o = o || {};
  const platform = o.platform || process.platform;
  const execPath = String(o.execPath || process.execPath || "");
  const argv = Array.isArray(o.argv) ? o.argv : process.argv;
  if (platform === "win32" && /auracode\.exe$/i.test(execPath)) {
    return { kind: "exe", execPath, args: argv.slice(1), script: "" };
  }
  const script = argv[1] || "";
  return { kind: "node", execPath, script, args: script ? [script, ...argv.slice(2)] : argv.slice(1) };
}

// Relance AuraCode après /update : échange l'exe Windows (si fourni) ou relance le script Node, puis quitte l'ancien processus.
function relaunchAuraCode(screen, o) {
  o = o || {};
  const plan = updateRelaunchPlan(o.plan || {});
  const { spawn } = require("child_process");
  let child = null;
  if (plan.kind === "exe") {
    const ps = buildExeRelaunchPs({
      exePath: plan.execPath,
      tmp: o.exeSwap && o.exeSwap.tmp ? o.exeSwap.tmp : "",
      pid: Number(o.pid) || process.pid,
    });
    try {
      child = spawn("powershell", ["-NoProfile", "-WindowStyle", "Hidden", "-Command", ps], { detached: true, stdio: "ignore", windowsHide: true });
    } catch (e) {
      return { plan, error: "PowerShell indisponible : " + (e && e.message ? e.message : e) };
    }
    if (child && typeof child.unref === "function") child.unref();
  } else {
    try {
      child = spawn(plan.execPath, plan.args, { cwd: o.cwd || process.cwd(), env: o.env || process.env, stdio: "inherit" });
    } catch (e) {
      return { plan, error: "Lancement impossible : " + (e && e.message ? e.message : e) };
    }
    if (!child || !child.pid) return { plan, error: "Lancement impossible." };
    if (typeof child.on === "function") child.on("error", () => {});
    if (typeof child.unref === "function") child.unref();
  }
  try { if (screen && typeof screen.quit === "function") screen.quit(); } catch { /* ignore */ }
  const ms = plan.kind === "exe" ? 300 : 250;
  setTimeout(() => process.exit(0), ms);
  return { plan, pid: child && child.pid };
}

// ---------- Cowork : chat partagé entre deux PC via relais, lien valable 15 minutes max ----------
const COWORK_TTL_MS = 15 * 60 * 1000;
const COWORK_LINK_BASE = "https://ai.vth-mc.fr/auracode/link";
const COWORK_RELAY_DEFAULT = "https://ntfy.sh";

function coworkRelayBase(override) {
  return String(override || process.env.AURACODE_COWORK_RELAY || COWORK_RELAY_DEFAULT).replace(/\/+$/, "");
}

// L'identifiant contient l'heure d'expiration (9 caractères base36) + 16 caractères aléatoires.
// Il sert de secret : impossible de deviner le salon, et le lien expire sans serveur central.
function coworkMakeId(nowMs = Date.now(), ttlMs = COWORK_TTL_MS, randBytes = null) {
  const now = Number(nowMs) || Date.now();
  const ttl = Math.max(1, Math.min(COWORK_TTL_MS, Number(ttlMs) || COWORK_TTL_MS));
  const exp = Math.floor(now + ttl);
  const prefix = Math.floor(exp).toString(36).padStart(9, "0").slice(-9);
  const bytes = randBytes || crypto.randomBytes(16);
  const alphabet = "0123456789abcdefghijklmnopqrstuvwxyz";
  let rand = "";
  for (let i = 0; i < 16; i++) rand += alphabet[bytes[i % bytes.length] % 36];
  return prefix + rand;
}

function coworkParseId(id, nowMs = Date.now()) {
  const s = String(id || "").trim().toLowerCase();
  const m = /^([0-9a-z]{9})([0-9a-z]{16})$/.exec(s);
  if (!m) return { valid: false, expired: true, id: s, expiresAt: 0, remainingMs: 0 };
  const expiresAt = parseInt(m[1], 36);
  if (!Number.isFinite(expiresAt) || expiresAt <= 0) return { valid: false, expired: true, id: s, expiresAt: 0, remainingMs: 0 };
  const now = Number(nowMs) || Date.now();
  return { valid: true, id: s, expiresAt, expired: expiresAt <= now, remainingMs: Math.max(0, expiresAt - now) };
}

function coworkLink(id) {
  return COWORK_LINK_BASE + "?id=" + encodeURIComponent(String(id || ""));
}

function coworkTopic(id) {
  return "auracode-cowork-" + String(id || "").trim().toLowerCase();
}

// Identifiant public déterministe de l'hôte : seuls ses messages « assistant », « history » et « bye final » sont acceptés.
function coworkHostId(id) {
  const s = "auracode-cowork-host:" + String(id || "").trim().toLowerCase();
  let h = 2166136261 >>> 0;
  for (const ch of s) {
    h ^= ch.codePointAt(0) || 0;
    h = Math.imul(h, 16777619) >>> 0;
  }
  return "h" + h.toString(36).padStart(7, "0");
}

// Ajuste un message chat pour que son JSON sérialisé tienne sous la limite du relais (4 Ko).
function coworkFitChatPayload(payload, maxBytes = 3800) {
  if (!payload || typeof payload !== "object") return null;
  const max = Math.max(200, Number(maxBytes) || 3800);
  const o = Object.assign({}, payload);
  if (!o.text) return null;
  const size = (text) => Buffer.byteLength(JSON.stringify(Object.assign({}, o, { text })), "utf8");
  if (size(o.text) <= max) return o;
  const chars = Array.from(String(o.text));
  let lo = 0, hi = chars.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    const t = chars.slice(0, mid).join("");
    if (t && size(t) <= max) lo = mid; else hi = mid - 1;
  }
  const trimmed = chars.slice(0, lo).join("").trimEnd();
  if (!trimmed || size(trimmed) > max) return null;
  o.text = trimmed;
  return o;
}

const coworkCleanName = (v) => String(v == null ? "" : v).replace(/[\x00-\x1f\x7f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 24) || "Invité";
const coworkCleanText = (v, max = 2000) => String(v == null ? "" : v).replace(/\r\n?/g, "\n").replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, "").trim().slice(0, Math.max(1, Number(max) || 2000));
// Coupe un texte sans dépasser un nombre d'octets UTF-8 (limite du relais : ~4 Ko par message).
function coworkClipBytes(v, maxBytes) {
  const s = String(v == null ? "" : v);
  const max = Math.max(1, Number(maxBytes) || 2400);
  if (Buffer.byteLength(s, "utf8") <= max) return s;
  let out = "", bytes = 0;
  for (const ch of s) {
    const b = Buffer.byteLength(ch, "utf8");
    if (bytes + b > max) break;
    out += ch; bytes += b;
  }
  return out.trimEnd();
}
const coworkCleanFrom = (v) => String(v == null ? "" : v).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40);

function coworkFormatLeft(expiresAt, nowMs = Date.now()) {
  const left = Math.max(0, Math.floor((Number(expiresAt) - (Number(nowMs) || Date.now())) / 1000));
  const mm = String(Math.floor(left / 60)).padStart(2, "0");
  const ss = String(left % 60).padStart(2, "0");
  return mm + ":" + ss;
}

// Valide et nettoie un message Cowork (reçu du relais ou avant envoi).
function coworkParseMessage(raw, nowMs = Date.now()) {
  let o = raw;
  if (typeof raw === "string") { try { o = JSON.parse(raw); } catch { return null; } }
  if (!o || typeof o !== "object" || Array.isArray(o) || o.v !== 1) return null;
  const kind = ["chat", "join", "history", "bye"].includes(o.kind) ? o.kind : "";
  if (!kind) return null;
  const exp = Number(o.exp);
  const now = Number(nowMs) || Date.now();
  if (!Number.isFinite(exp) || exp <= now) return null;
  const from = coworkCleanFrom(o.from);
  if (!from) return null;
  const out = {
    v: 1, kind,
    id: String(o.id || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40),
    from, name: coworkCleanName(o.name), ts: Number(o.ts) || 0, exp,
  };
  if (kind === "chat") {
    const role = o.role === "assistant" ? "assistant" : o.role === "user" ? "user" : "";
    if (!role) return null;
    const text = coworkCleanText(o.text, 2000);
    if (!text) return null;
    out.role = role; out.text = text;
    out.name = role === "assistant" ? "Aura" : coworkCleanName(o.name);
  } else if (kind === "history") {
    const to = coworkCleanFrom(o.to);
    if (!to) return null;
    out.to = to;
    out.items = (Array.isArray(o.items) ? o.items : []).slice(0, 60).map((it) => {
      const role = it && it.role === "assistant" ? "assistant" : "user";
      return { role, text: coworkCleanText(it && it.text, 1200), name: role === "assistant" ? "Aura" : coworkCleanName(it && it.name), ts: Number(it && it.ts) || 0 };
    }).filter((it) => it.text);
    if (!out.items.length) return null;
  } else if (kind === "bye") {
    out.final = !!o.final;
  }
  return out;
}

// Découpe l'historique en messages assez petits pour le relais (limite ~4 Ko par message).
function coworkHistoryChunks(items, maxBytes = 2400) {
  const clean = (Array.isArray(items) ? items : []).slice(-40).map((it) => {
    const role = it && it.role === "assistant" ? "assistant" : "user";
    return { role, text: coworkClipBytes(coworkCleanText(it && it.text, 1000), 900), name: role === "assistant" ? "Aura" : coworkCleanName(it && it.name), ts: Number(it && it.ts) || 0 };
  }).filter((it) => it.text);
  const limit = Math.max(200, Number(maxBytes) || 2400);
  const chunks = [];
  let cur = [];
  for (const it of clean) {
    const next = cur.concat([it]);
    if (cur.length && Buffer.byteLength(JSON.stringify(next), "utf8") > limit) { chunks.push(cur); cur = [it]; }
    else cur = next;
  }
  if (cur.length) chunks.push(cur);
  return chunks;
}

// Client relais Cowork (SSE + POST, sans dépendance). Le relais par défaut est ntfy.sh ;
// AURACODE_COWORK_RELAY permet d'en utiliser un autre (ou un serveur local pour les tests).
function startCoworkRelay(o = {}) {
  const parsed = coworkParseId(o.id, o.nowMs);
  if (!parsed.valid) return { error: "Lien Cowork invalide.", id: "", expiresAt: 0, selfId: "", send: () => Promise.resolve(false), stop() {} };
  if (parsed.expired) return { error: "Ce lien Cowork a expiré (15 minutes maximum).", id: parsed.id, expiresAt: parsed.expiresAt, selfId: "", send: () => Promise.resolve(false), stop() {} };
  const id = parsed.id;
  const expiresAt = parsed.expiresAt;
  const selfId = coworkCleanFrom(o.selfId) || ("p" + crypto.randomBytes(6).toString("hex"));
  const name = coworkCleanName(o.name);
  const fetchFn = o.fetchImpl || fetch;
  const topicUrl = coworkRelayBase(o.relayBase) + "/" + coworkTopic(id);
  const abort = new AbortController();
  const seen = new Set();
  let stopped = false, status = "connecting", reconnectTimer = null, wakeReconnect = null, expireTimer = null;
  const setStatus = (s) => {
    if (status === s) return;
    status = s;
    try { if (typeof o.onStatus === "function") o.onStatus(s); } catch { /* ignore */ }
  };
  const stop = (reason = "stopped") => {
    if (stopped) { if (reason !== "stopped") setStatus(reason); return; }
    stopped = true;
    try { abort.abort(); } catch { /* ignore */ }
    if (expireTimer) { clearTimeout(expireTimer); expireTimer = null; }
    if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
    if (wakeReconnect) { const r = wakeReconnect; wakeReconnect = null; try { r(); } catch { /* ignore */ } }
    setStatus(reason);
  };
  const msLeft = Math.max(0, expiresAt - Date.now());
  expireTimer = setTimeout(() => {
    if (stopped) return;
    stop("expired");
    try { if (typeof o.onExpire === "function") o.onExpire(); } catch { /* ignore */ }
  }, Math.min(msLeft, 2147483647));
  if (expireTimer.unref) expireTimer.unref();

  const send = async (obj) => {
    if (stopped || Date.now() >= expiresAt) return false;
    let payload = Object.assign({ v: 1, id: "m" + crypto.randomBytes(5).toString("hex"), from: selfId, name, ts: Date.now(), exp: expiresAt }, obj || {});
    if (payload.kind === "chat") {
      payload.text = coworkCleanText(payload.text, 2000);
      if (!payload.text) return false;
      payload.name = coworkCleanName(payload.name || name);
      payload = coworkFitChatPayload(payload, 3800);
      if (!payload) return false;
    } else if (Buffer.byteLength(JSON.stringify(payload), "utf8") > 3900) {
      return false;
    }
    let res;
    try {
      res = await fetchFn(topicUrl, {
        method: "POST",
        headers: { "Content-Type": "text/plain; charset=utf-8", "Cache": "no", "User-Agent": "auracode-cowork" },
        body: JSON.stringify(payload),
        signal: abort.signal,
      });
    } catch { return false; }
    return !!(res && res.ok);
  };

  const handleEnvelope = (env) => {
    if (!env || env.event !== "message" || typeof env.message !== "string") return;
    const msg = coworkParseMessage(env.message, Date.now());
    if (!msg || msg.exp !== expiresAt) return;
    if (msg.kind !== "history" && msg.from === selfId) return;
    if (msg.id) { if (seen.has(msg.id)) return; seen.add(msg.id); }
    try { if (typeof o.onMessage === "function") o.onMessage(msg); } catch { /* ignore */ }
  };

  const readLoop = async () => {
    while (!stopped && Date.now() < expiresAt) {
      try {
        const res = await fetchFn(topicUrl + "/sse", {
          headers: { "Accept": "text/event-stream", "Cache-Control": "no-cache", "User-Agent": "auracode-cowork" },
          signal: abort.signal,
        });
        if (!res || !res.ok || !res.body) throw new Error("HTTP " + ((res && res.status) || "?"));
        setStatus("connected");
        const body = res.body;
        let buf = "";
        const feed = (chunk) => {
          buf += String(chunk).replace(/\r\n/g, "\n");
          let sep;
          while ((sep = buf.indexOf("\n\n")) >= 0) {
            const block = buf.slice(0, sep);
            buf = buf.slice(sep + 2);
            const dataLines = block.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trimStart());
            if (!dataLines.length) continue;
            let env;
            try { env = JSON.parse(dataLines.join("\n")); } catch { continue; }
            handleEnvelope(env);
          }
        };
        if (typeof body.getReader === "function") {
          const reader = body.getReader();
          const dec = new TextDecoder();
          for (;;) {
            const r = await reader.read();
            if (r.done || stopped) break;
            feed(dec.decode(r.value, { stream: true }));
          }
        } else if (typeof body[Symbol.asyncIterator] === "function") {
          const dec = new TextDecoder();
          for await (const chunk of body) {
            if (stopped) break;
            feed(typeof chunk === "string" ? chunk : dec.decode(chunk, { stream: true }));
          }
        } else if (typeof body === "string") {
          feed(body);
        } else throw new Error("Flux SSE indisponible");
      } catch { /* reconnexion */ }
      if (stopped || Date.now() >= expiresAt) break;
      setStatus("reconnecting");
      const retryMs = Math.max(100, Number(o.retryMs) || 2000);
      await new Promise((resolve) => {
        wakeReconnect = resolve;
        reconnectTimer = setTimeout(() => { reconnectTimer = null; wakeReconnect = null; resolve(); }, retryMs);
      });
    }
    if (stopped && status !== "stopped" && status !== "expired") setStatus("stopped");
  };
  readLoop().catch(() => {});
  return { id, expiresAt, selfId, name, topicUrl, send, stop, status: () => status, parse: parsed };
}

// Ouvre un nouvel onglet PowerShell (Windows Terminal si présent) avec AuraCode en mode Cowork.
function buildCoworkTabSpec(o) {
  o = o || {};
  const platform = o.platform || process.platform;
  const id = String(o.id || "").trim();
  const execPath = String(o.execPath || process.execPath || "");
  const argv = Array.isArray(o.argv) ? o.argv : process.argv;
  let args;
  if (platform === "win32" && /auracode\.exe$/i.test(execPath)) args = ["--cowork", id];
  else {
    const script = String(o.script || argv[1] || "");
    args = script ? [script, "--cowork", id] : ["--cowork", id];
  }
  const launch = { target: execPath, args };
  if (platform !== "win32") return { platform, launch, psCommand: "", powershellArgs: [], wtArgs: [] };
  const q = (s) => "'" + String(s).replace(/'/g, "''") + "'";
  const psCommand = "& " + q(launch.target) + args.map((a) => " " + q(a)).join("");
  const powershellArgs = ["-NoProfile", "-NoExit", "-Command", psCommand];
  const wtArgs = ["-w", "0", "new-tab", "--title", "AuraCode Cowork", "powershell.exe", ...powershellArgs];
  return { platform, launch, psCommand, powershellArgs, wtArgs };
}

function openCoworkTab(o) {
  o = o || {};
  const spec = buildCoworkTabSpec(o);
  if (spec.platform !== "win32") return { opened: false, reason: "onglet PowerShell disponible sur Windows uniquement", spec };
  const { spawn, spawnSync } = require("child_process");
  let hasWt = false;
  try { hasWt = spawnSync("where", ["wt.exe"], { stdio: "ignore", timeout: 1500 }).status === 0; } catch { hasWt = false; }
  try {
    const child = hasWt
      ? spawn("wt.exe", spec.wtArgs, { detached: true, stdio: "ignore", cwd: o.cwd || process.cwd() })
      : spawn("powershell.exe", spec.powershellArgs, { detached: true, stdio: "ignore", windowsHide: false, cwd: o.cwd || process.cwd() });
    if (child && typeof child.on === "function") child.on("error", () => {});
    if (child && typeof child.unref === "function") child.unref();
    return { opened: true, via: hasWt ? "wt" : "powershell", spec };
  } catch (e) {
    return { opened: false, reason: e && e.message ? e.message : String(e), spec };
  }
}

// Plan de suppression. removePaths = fichiers/dossiers à supprimer (avec réessais),
// rmdirParents = dossiers à supprimer seulement si vides, pathStrip = retirés du PATH.
// En mode repo, on ne touche JAMAIS au code (removePaths vide).
function uninstallPlan(info) {
  const strip = [];
  try { const d = getInstallDir(); if (d) strip.push(d); } catch { /* ignore */ }
  const uniq = (a) => [...new Set(a.filter(Boolean))];
  if (info.kind === "exe") {
    const exe = process.execPath;
    return { removePaths: [exe], rmdirParents: [path.dirname(exe)], pathStrip: uniq(strip.concat([path.dirname(exe)])) };
  }
  if (info.kind === "npm" || info.kind === "script") {
    const dirs = info.dir ? [info.dir] : [];
    return { removePaths: dirs, rmdirParents: [], pathStrip: uniq(strip.concat(dirs)) };
  }
  return { removePaths: [], rmdirParents: [], pathStrip: strip };
}

// Génère le script .ps1 de désinstallation (pur, testable).
// Le script attend la fin du processus parent (pid, timeout 60s), supprime les
// cibles avec réessais (12 x 500ms, fichiers verrouillés), vide les dossiers
// parents seulement s'ils sont vides, nettoie le PATH utilisateur (match exact,
// insensible à la casse), efface les données si demandé, journalise dans logFile,
// puis s'auto-supprime.
function buildUninstallerPs(o) {
  o = o || {};
  const pid = parseInt(o.pid, 10) || 0;
  const q = (s) => "'" + String(s).replace(/'/g, "''") + "'";
  const arr = (a) => "@(" + (a || []).filter(Boolean).map((x) => q(x)).join(", ") + ")";
  const L = [];
  L.push("$ErrorActionPreference = 'SilentlyContinue'");
  L.push(`$log = ${q(o.logFile || "")}`);
  L.push("function L($m) { if ($log) { Add-Content -LiteralPath $log -Value ('[' + (Get-Date -Format o) + '] ' + $m) } }");
  L.push(`L ${q("--- debut desinstallation (pid parent: " + pid + ") ---")}`);
  L.push("$n = 0");
  L.push(`while ($n -lt 120) { $p = Get-Process -Id ${pid} -ErrorAction SilentlyContinue; if (-not $p -or $p.HasExited) { break }; Start-Sleep -Milliseconds 500; $n++ }`);
  L.push("L 'parent termine (ou timeout 60s), suppression...'");
  L.push(`$i = 0`);
  L.push(`foreach ($t in ${arr(o.removePaths)}) {`);
  L.push(`  $ok = $false; $tr = 0`);
  L.push(`  while (-not $ok -and $tr -lt 24) {`);
  L.push(`    try { if (Test-Path -LiteralPath $t) { Remove-Item -LiteralPath $t -Recurse -Force -ErrorAction Stop }; $ok = $true }`);
  L.push(`    catch { $tr++; Start-Sleep -Milliseconds 500 }`);
  L.push(`  }`);
  L.push(`  $i++; if ($ok) { L ('OK [' + $i + ']: ' + $t) } else { L ('ECHEC [' + $i + ']: ' + $t) }`);
  L.push(`}`);
  L.push(`foreach ($d in ${arr(o.rmdirParents)}) {`);
  L.push(`  try { if ((Get-ChildItem -LiteralPath $d -Force | Measure-Object).Count -eq 0) { Remove-Item -LiteralPath $d -Force; L ('dossier vide supprime: ' + $d) } else { L ('dossier conserve (non vide): ' + $d) } } catch { L ('dossier ECHEC: ' + $d) }`);
  L.push(`}`);
  L.push(`$tl = ${arr(o.pathStrip)}`);
  L.push(`$tlNorm = @($tl | ForEach-Object { $_.TrimEnd('\\', '/').ToLower() })`);
  L.push(`$path = [Environment]::GetEnvironmentVariable('Path', 'User')`);
  L.push(`$parts = @($path -split ';' | Where-Object { $_ -and $_.Trim() -ne '' })`);
  L.push(`$keep = @($parts | Where-Object { $tlNorm -notcontains $_.Trim().TrimEnd('\\', '/').ToLower() })`);
  L.push(`[Environment]::SetEnvironmentVariable('Path', ($keep -join ';'), 'User')`);
  L.push(`L 'PATH nettoye'`);
  if (o.wipeData && o.homeDir) {
    L.push(`$hd = ${q(o.homeDir)}`);
    L.push(`$okd = $false; $trd = 0`);
    L.push(`while (-not $okd -and $trd -lt 24) { try { if (Test-Path -LiteralPath $hd) { Remove-Item -LiteralPath $hd -Recurse -Force -ErrorAction Stop }; $okd = $true } catch { $trd++; Start-Sleep -Milliseconds 500 } }`);
    L.push(`if ($okd) { L 'donnees OK' } else { L 'donnees ECHEC' }`);
  } else {
    L.push(`L 'donnees conservees'`);
  }
  L.push(`L '--- fin ---'`);
  L.push(`Remove-Item -LiteralPath $MyInvocation.MyCommand.Path -Force`);
  return L.join("\r\n");
}

const AURA13_LAUNCH_ISO = "2026-10-18T15:00:00+00:00"; // 17h Paris (été, UTC+2)
const AURA13_LAUNCH_LABEL = "dimanche 18 octobre à 17h";
// Fenêtre de fête : 3 h après la sortie (splash + feux automatiques).
const aura13Party = () => {
  try {
    const t = Date.parse(AURA13_LAUNCH_ISO);
    if (!Number.isFinite(t)) return false;
    const now = Date.now();
    return now >= t && now < t + 3 * 3600 * 1000;
  } catch { return false; }
};
const aura13Locked = () => {
  try {
    const t = Date.parse(AURA13_LAUNCH_ISO);
    return Number.isFinite(t) && Date.now() < t;
  } catch { return false; }
};
const aura13Countdown = () => {
  const ms = Math.max(0, Date.parse(AURA13_LAUNCH_ISO) - Date.now());
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400);
  const hh = String(Math.floor((s % 86400) / 3600)).padStart(2, "0");
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return `${d}j ${hh}:${mm}:${ss}`;
};
// Feux d'artifice du Nouvel An 2027 : du 31 décembre 2026 au 7 janvier 2027 (heure locale).
const NEW_YEAR_2027_TITLE = "🎆 Bonne année 2027 ! 🎆";
const newYear2027Party = (now = Date.now()) => {
  try {
    const t = now instanceof Date ? now.getTime() : Number(now);
    if (!Number.isFinite(t)) return false;
    const start = new Date(2026, 11, 31, 0, 0, 0, 0).getTime();
    const end = new Date(2027, 0, 8, 0, 0, 0, 0).getTime();
    return t >= start && t < end;
  } catch { return false; }
};
// ID unique de build : hash court du fichier exécuté (marche en mode script comme .exe,
// sans maintenance manuelle). Chaque mise à jour a donc son identifiant vérifiable.
let BUILD_ID = null;
const buildId = () => {
  if (BUILD_ID) return BUILD_ID;
  try {
    BUILD_ID = crypto.createHash("sha256").update(fs.readFileSync(__filename)).digest("hex").slice(0, 8);
  } catch { BUILD_ID = "dev"; }
  return BUILD_ID;
};

// 🎆 Feux d'artifice latéraux : fusées + explosion + retombées. Touche = passer.
// Comparaison semver : >0 si a plus récent, <0 si plus vieux, 0 si égaux.
// (Évite les faux "update dispo" quand le code local est en avance sur main.)
const cmpVer = (a, b) => {
  const norm = (v) => String(v || "").trim().replace(/^v/i, "").split(".").map((x) => parseInt(x, 10) || 0);
  const pa = norm(a), pb = norm(b);
  for (let i = 0; i < Math.max(pa.length, pb.length, 3); i++) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  }
  return 0;
};

// ---------- Helpers d'affichage (style opencode) ----------
const stripAnsi = (s) => String(s || "").replace(/\x1b\[[0-9;]*m/g, "");
// Pastille clavier façon site : [ Tab ] sur fond beige, texte sombre.
const kbd = (s) => `\x1b[48;2;222;216;198m\x1b[38;2;38;36;34m ${s} ${P.reset}`;
// Barre de progression ASCII en dégradé (menthe -> citron -> corail).
const vbar = (pct, w = 10) => {
  const f = Math.max(0, Math.min(w, Math.round((Number(pct) || 0) / 100 * w)));
  let s = "";
  for (let i = 0; i < f; i++) {
    const c = (i / w) * 100;
    s += (c < 50 ? P.mint : c < 80 ? P.lemon : P.coral) + "█";
  }
  return s + P.reset + "░".repeat(w - f);
};
// Texte en dégradé pastel : chaque caractère prend la couleur suivante.
const gradText = (s, cols) => {
  const C = (cols && cols.length ? cols : [P.pink, P.peach, P.butter, P.mint, P.aqua, P.sky, P.lavender, P.lilac]);
  const chars = [...String(s || "")];
  if (!chars.length) return "";
  return chars.map((ch, i) => C[i % C.length] + ch).join("") + P.reset;
};
const truncVis = (s, w) => {
  let vis = 0, i = 0, out = "";
  const src = String(s || "");
  while (i < src.length && vis < w) {
    const m = /^\x1b\[[0-9;]*m/.exec(src.slice(i));
    if (m) { out += m[0]; i += m[0].length; }
    else { out += src[i]; i++; vis++; }
  }
  return out + P.reset;
};
// ---------- Liens et chemins cliquables ----------
const clickPathCache = new Map();
const clickPathExists = (p) => {
  const now = Date.now();
  const hit = clickPathCache.get(p);
  if (hit && now - hit.t < 4000) return hit.v;
  let v = false;
  try { v = !!p && fs.existsSync(p); } catch { v = false; }
  if (clickPathCache.size > 600) clickPathCache.clear();
  clickPathCache.set(p, { t: now, v });
  return v;
};
// Retourne le chemin absolu d'un fichier/dossier existant, ou null.
const resolveClickPath = (raw) => {
  let s = String(raw == null ? "" : raw).trim();
  if (s.startsWith("@")) s = s.slice(1);
  if (!s) return null;
  if (/^file:\/\//i.test(s)) {
    try {
      const u = new URL(s);
      let p = decodeURIComponent(u.pathname || "");
      if (u.hostname && process.platform === "win32") p = "\\\\" + u.hostname + p.replace(/\//g, "\\");
      s = p;
      if (process.platform === "win32" && /^\/[A-Za-z]:/.test(s)) s = s.slice(1);
    } catch { return null; }
  }
  if (s === "~") s = os.homedir();
  else if (/^~[\\/]/.test(s)) s = path.join(os.homedir(), s.slice(1));
  if (process.platform === "win32" && /^\/[A-Za-z]:[\\/]/.test(s)) s = s.slice(1);
  let abs;
  try { abs = path.isAbsolute(s) ? path.normalize(s) : path.resolve(process.cwd(), s); } catch { return null; }
  return clickPathExists(abs) ? abs : null;
};
const looksLikePath = (raw) => {
  const s = String(raw || "");
  if (!s || s.length > 300 || /^[\\/]+$/.test(s)) return false;
  if (/[\\/]/.test(s)) return true;
  if (/^~/.test(s)) return true;
  if (/^[A-Za-z]:/.test(s)) return true;
  if (/^\.[A-Za-z0-9_]/.test(s)) return true;
  return /^[A-Za-z0-9_@-][\w.@+-]*\.[A-Za-z0-9]{1,10}$/.test(s);
};
// TLD courants acceptés pour les liens sans http(s):// (ex. www.exemple.fr, ia.vth-mc.fr/page).
const CLICK_URL_TLDS = new Set("com org net fr io dev app ai gg tv me info co uk de be ch ca es it nl eu xyz site online cloud fun group tech pro link ly to sh mc shop store blog page website space live world today life vip gov edu us au br jp ru pl pt se no re pm yt gl mobi biz name fandom".split(" "));
// Enlève la ponctuation finale et les fermetures non équilibrées d'un lien.
const trimUrlTarget = (raw) => {
  let s = String(raw || "");
  let cut = true;
  while (cut && s) {
    cut = false;
    const last = s[s.length - 1];
    if (".,;:!?*_~".includes(last)) { s = s.slice(0, -1); cut = true; }
    else if (last === ")" && s.split("(").length < s.split(")").length) { s = s.slice(0, -1); cut = true; }
    else if (last === "]" && s.split("[").length < s.split("]").length) { s = s.slice(0, -1); cut = true; }
    else if (last === "}" && s.split("{").length < s.split("}").length) { s = s.slice(0, -1); cut = true; }
  }
  return s;
};
// Essaie un chemin en retirant d'abord les marques de citation/emphase, puis la ponctuation
// et les fermetures une par une : un dossier « (copie) » existant garde sa parenthèse.
const resolvePathCandidate = (raw) => {
  const src = String(raw || "");
  let len = src.length;
  const stripEmphasis = () => { while (len > 0 && /["'`*]/.test(src[len - 1])) len--; };
  stripEmphasis();
  for (let tries = 0; tries < 8 && len > 1; tries++) {
    const cand = src.slice(0, len);
    if (looksLikePath(cand)) {
      const lm = /^(.+?):(\d+)(?::\d+)?$/.exec(cand);
      const probe = lm ? lm[1] : cand;
      const abs = resolveClickPath(probe);
      if (abs) return { text: probe, target: abs };
    }
    if (!/[.,;:!?)\]}*_~]/.test(src[len - 1])) break;
    len--;
    stripEmphasis();
  }
  return null;
};
// Détecte les liens http(s)/file, les domaines sans http(s):// et les chemins existants
// dans une ligne de texte visible. Renvoie [{ start, end, kind: "url"|"path", target }].
function findClickTargets(text) {
  const s = String(text || "");
  const spans = [];
  if (!s) return spans;
  const overlap = (a, b) => spans.some((x) => !(b <= x.start || a >= x.end));
  const add = (start, end, kind, target) => {
    if (end <= start || start < 0 || end > s.length || overlap(start, end)) return;
    spans.push({ start, end, kind, target });
  };
  // 1) Liens explicites http(s):// ou file:// ; la ponctuation finale est retirée.
  const urlRe = /(?:https?:\/\/|file:\/\/)[^\s<>"'`]+/gi;
  let m;
  while ((m = urlRe.exec(s))) {
    const raw = trimUrlTarget(m[0]);
    if (raw.length <= 8) continue;
    if (/^file:\/\//i.test(raw)) {
      const abs = resolveClickPath(raw);
      if (abs) add(m.index, m.index + raw.length, "path", abs);
    } else {
      add(m.index, m.index + raw.length, "url", raw);
    }
  }
  // 1b) Liens sans http(s):// (www.exemple.fr, ia.vth-mc.fr/page).
  const bareRe = /(?<![\w@/.-])(?:www\.)?[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)*\.[A-Za-z]{2,12}(?::\d+)?(?:\/[^\s<>"'`]*)?/g;
  while ((m = bareRe.exec(s))) {
    const raw = trimUrlTarget(m[0]);
    if (raw.length < 4 || overlap(m.index, m.index + raw.length)) continue;
    const host = raw.replace(/^[a-z]+:\/\//i, "").split("/")[0].replace(/:\d+$/, "");
    const tld = host.slice(host.lastIndexOf(".") + 1).toLowerCase();
    if (!CLICK_URL_TLDS.has(tld)) continue;
    add(m.index, m.index + raw.length, "url", "https://" + raw);
  }
  // 2) Chemins entre guillemets, apostrophes ou accents graves (espaces permis).
  const quotedRe = /"([^"\n]{1,300})"|'([^'\n]{1,300})'|`([^`\n]{1,300})`/g;
  while ((m = quotedRe.exec(s))) {
    const inner = m[1] || m[2] || m[3] || "";
    const lead = inner.length - inner.replace(/^@/, "").length;
    const cand = inner.slice(lead);
    if (!looksLikePath(cand)) continue;
    const hit = resolvePathCandidate(cand);
    if (hit) add(m.index + 1 + lead, m.index + 1 + lead + hit.text.length, "path", hit.target);
  }
  // 3) Chemins « forts » (absolu, ~, lecteur Windows, UNC, relatif avec /) pouvant contenir des espaces.
  const strongRe = /(^|[\s(\[{"'`@*_])((?:[A-Za-z]:[\\/]|\\\\[^\\\s]+\\|~[\\/]|\.{1,2}[\\/]|\/(?![\s\/])|[\w.-]+[\\/]))/g;
  while ((m = strongRe.exec(s))) {
    const start = m.index + m[1].length;
    if (overlap(start, start + 1)) continue;
    const maxEnd = Math.min(s.length, start + 300);
    let best = null;
    let end = start;
    for (let words = 0; words < 12 && end < maxEnd; words++) {
      let next = end;
      while (next < maxEnd && !/\s/.test(s[next])) next++;
      const rawCand = s.slice(start, next);
      const hit = resolvePathCandidate(rawCand);
      if (hit) best = { start, end: start + hit.text.length, target: hit.target };
      if (next >= maxEnd) break;
      if (best && /[.!?]$/.test(rawCand)) break;
      end = next;
      while (end < maxEnd && /\s/.test(s[end])) end++;
    }
    if (best) add(best.start, best.end, "path", best.target);
  }
  // 4) Jetons simples : chemins relatifs, noms de fichiers avec extension, chemin:ligne.
  const tokRe = /\S+/g;
  while ((m = tokRe.exec(s))) {
    let tok = m[0], start = m.index;
    while (/^[(\[{<"'`@*]/.test(tok)) { tok = tok.slice(1); start++; }
    if (!tok || overlap(start, start + tok.length)) continue;
    const hit = resolvePathCandidate(tok);
    if (hit) add(start, start + hit.text.length, "path", hit.target);
  }
  return spans.sort((a, b) => a.start - b.start);
}
// Markdown inline minimal : gras, code, titres, citations.
const mdInline = (s) => String(s || "")
  .replace(/`([^`\n]+)`/g, (_, c) => P.lemon + c + P.reset)
  .replace(/\*\*([^*]+)\*\*/g, (_, b) => P.bold + b + P.reset)
  .replace(/^### (.*)$/, (_, h) => P.bold + P.pink + h + P.reset)
  .replace(/^## (.*)$/, (_, h) => P.bold + P.lavender + h + P.reset)
  .replace(/^# (.*)$/, (_, h) => P.bold + P.lemon + h + P.reset)
  .replace(/^> (.*)$/, (_, q) => P.dim + "▏ " + q + P.reset);
// Découpe exacte (offsets conservés) pour le curseur multiligne.
const wrapRows = (text, width) => {
  const w = Math.max(1, width);
  if (!text) return [{ text: "", start: 0 }];
  const rows = [];
  let i = 0;
  while (i < text.length) {
    let cut = Math.min(i + w, text.length);
    if (cut < text.length) {
      const sp = text.lastIndexOf(" ", cut);
      if (sp > i) cut = sp;
    }
    rows.push({ text: text.slice(i, cut), start: i });
    i = cut;
    if (i < text.length && text[i] === " ") i++;
  }
  return rows.length ? rows : [{ text: "", start: 0 }];
};
// Scan des fichiers du projet (pour @mentions), cache 10 s.
let fileCache = { t: 0, list: [] };
const scanFiles = () => {
  const now = Date.now();
  if (now - fileCache.t < 10000 && fileCache.list.length) return fileCache.list;
  const out = [];
  const walk = (dir, rel) => {
    if (out.length >= 60) return;
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); }
    catch { return; }
    for (const e of entries) {
      if (out.length >= 60) break;
      if (e.name === "node_modules" || e.name === ".git" || e.name === "dist" || e.name.startsWith(".")) continue;
      const r = rel ? rel + "/" + e.name : e.name;
      if (e.isDirectory()) walk(path.join(dir, e.name), r);
      else if (e.isFile() && r.length < 80) out.push(r);
    }
  };
  try { walk(process.cwd(), ""); } catch { /* ignore */ }
  fileCache = { t: now, list: out };
  return out;
};
// Branche git du dossier (cache 5 s).
let branchCache = { t: 0, v: "" };
const gitBranch = () => {
  const now = Date.now();
  if (now - branchCache.t < 5000) return branchCache.v;
  branchCache.t = now;
  try {
    branchCache.v = execSync("git rev-parse --abbrev-ref HEAD", { cwd: process.cwd(), timeout: 1500, stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  } catch { branchCache.v = ""; }
  return branchCache.v;
};
// Remplace @chemin par le contenu du fichier (max 8 Ko, 3 fichiers).
const expandMentions = (line) => {
  let n = 0;
  const send = String(line).replace(/(^|[\s(])@([\w.\-/:\\]+)/g, (m, pre, p) => {
    if (n >= 3) return m;
    try {
      const abs = inside(p);
      const st = fs.statSync(abs);
      if (!st.isFile() || st.size > 20000) return m;
      n++;
      return `${pre}[fichier ${p}]\n${fs.readFileSync(abs, "utf8").slice(0, 8000)}`;
    } catch { return m; }
  });
  return { display: line, send };
};
// Shell local (timeout 30 s, sortie tronquée).
const shellOut = (cmd, timeout = 30000) => new Promise((resolve) => {
  exec(cmd, { cwd: process.cwd(), timeout, maxBuffer: 1024 * 500 }, (err, stdout, stderr) => {
    let out = (stdout || "") + (stderr ? "\n[stderr]\n" + stderr : "");
    if (err && !out) out = "Erreur: " + err.message;
    resolve(out.slice(0, 6000) || "(pas de sortie)");
  });
});

// ---------- Petits moteurs (zéro dépendance) ----------
// Calculatrice sûre (pas d'eval) : + - * / % ^, (), sqrt/abs/sin/cos/log..., pi/e.
const calcExpr = (src) => {
  const FUNCS = { sqrt: Math.sqrt, abs: Math.abs, sin: Math.sin, cos: Math.cos, tan: Math.tan, log: (x) => Math.log10(x), ln: Math.log, exp: Math.exp, floor: Math.floor, ceil: Math.ceil, round: Math.round };
  const CONSTS = { pi: Math.PI, e: Math.E };
  let i = 0;
  const s = String(src || "");
  const skip = () => { while (/\s/.test(s[i])) i++; };
  const parseNum = () => { skip(); const m = /^(\d+(?:\.\d+)?)/.exec(s.slice(i)); if (!m) throw new Error(`nombre attendu (pos ${i})`); i += m[1].length; return parseFloat(m[1]); };
  const parsePrimary = () => {
    skip();
    if (s[i] === "(") { i++; const v = parseAdd(); skip(); if (s[i] !== ")") throw new Error(") manquante"); i++; return v; }
    if (s[i] === "-") { i++; return -parsePrimary(); }
    if (s[i] === "+") { i++; return parsePrimary(); }
    const id = /^([a-z]+)/.exec(s.slice(i));
    if (id) {
      const name = id[1];
      if (CONSTS[name] !== undefined && s[i + name.length] !== "(") { i += name.length; return CONSTS[name]; }
      if (FUNCS[name]) { i += name.length; skip(); if (s[i] !== "(") throw new Error("( attendue après " + name); i++; const v = parseAdd(); skip(); if (s[i] !== ")") throw new Error(") manquante"); i++; return FUNCS[name](v); }
      throw new Error("inconnu : " + name);
    }
    return parseNum();
  };
  const parsePow = () => { const v = parsePrimary(); skip(); if (s[i] === "^") { i++; return Math.pow(v, parsePow()); } return v; };
  const parseMul = () => { let v = parsePow(); for (;;) { skip(); const op = s[i]; if (op === "*" || op === "/" || op === "%") { i++; const r = parsePow(); v = op === "*" ? v * r : op === "/" ? v / r : v % r; } else return v; } };
  const parseAdd = () => { let v = parseMul(); for (;;) { skip(); const op = s[i]; if (op === "+" || op === "-") { i++; const r = parseMul(); v = op === "+" ? v + r : v - r; } else return v; } };
  const v = parseAdd();
  skip();
  if (i < s.length) throw new Error("inattendu : " + s.slice(i));
  if (!isFinite(v)) throw new Error("résultat infini");
  return v;
};
// Durées : "25m", "1h30m", "45s", "90" (=90 min). Retourne des ms.
const parseDur = (s) => {
  const t = String(s || "").trim().toLowerCase();
  if (/^\d+$/.test(t)) return parseInt(t, 10) * 60000;
  const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(t);
  if (!m || (!m[1] && !m[2] && !m[3])) throw new Error("durée ? (ex : 25m, 1h30m, 45s)");
  const ms = (parseInt(m[1] || "0", 10) * 3600 + parseInt(m[2] || "0", 10) * 60 + parseInt(m[3] || "0", 10)) * 1000;
  if (ms <= 0 || ms > 12 * 3600 * 1000) throw new Error("durée entre 1s et 12h");
  return ms;
};
// Listes persistées (notes, todos) : [{t, text, done?}].
const NOTES_FILE = path.join(HOME, "notes.json");
const TODOS_FILE = path.join(HOME, "todos.json");
const loadList = (p) => { try { const a = JSON.parse(fs.readFileSync(p, "utf8")); return Array.isArray(a) ? a : []; } catch { return []; } };
const saveList = (p, a) => { try { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, JSON.stringify(a, null, 2)); return true; } catch { return false; } };
// Texte complet d'un message : m.full contient la réponse finie même pendant l'écriture.
const fullMessageText = (m) => String((m && (m.full != null ? m.full : m.text)) || "");
// Export.
const escapeHtml = (s) => String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const exportTxt = (messages) => messages.map((m) => m.role === "user" ? `Toi : ${m.text}` : m.role === "assistant" ? `Aura : ${fullMessageText(m)}` : m.role === "tool" ? `⚙ ${m.name} : ${m.output || ""}` : `${m.text}`).join("\n\n");
// Contenu prêt à copier (/copy) : n-ième dernière réponse, ou toute la conversation.
const copyPayload = (messages, arg) => {
  const list = Array.isArray(messages) ? messages : [];
  const a = String(arg == null ? "" : arg).trim().toLowerCase();
  if (["all", "tout", "conv", "conversation"].includes(a)) {
    const text = exportTxt(list.filter((m) => m && (m.role === "user" || m.role === "assistant" || m.role === "tool")));
    return text.trim() ? { kind: "all", text } : null;
  }
  const n = Math.max(1, parseInt(a, 10) || 1);
  const lasts = list.filter((m) => m && m.role === "assistant" && fullMessageText(m).trim());
  const msg = lasts[lasts.length - n];
  return msg ? { kind: "reply", text: fullMessageText(msg) } : null;
};
// Texte du presse-papiers : fins de ligne normalisées, CRLF sous Windows pour garder les sauts de ligne.
const clipboardFormat = (text, platform) => {
  const s = String(text == null ? "" : text).replace(/\r\n?/g, "\n");
  return (platform || process.platform) === "win32" ? s.replace(/\n/g, "\r\n") : s;
};
// Commande de copie système. Sous Windows, PowerShell reçoit le texte en base64 (Unicode fiable).
const clipboardPlan = (text, platform) => {
  const plat = platform || process.platform;
  if (plat === "win32") {
    const b64 = Buffer.from(clipboardFormat(text, plat), "utf8").toString("base64");
    return {
      cmd: "powershell.exe",
      args: ["-NoProfile", "-NonInteractive", "-STA", "-Command", "$ErrorActionPreference='Stop'; $b=[Console]::In.ReadToEnd(); if (-not $b) { exit 2 }; Set-Clipboard -Value ([System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String($b)))"],
      input: b64,
    };
  }
  const input = clipboardFormat(text, plat);
  if (plat === "darwin") return { cmd: "pbcopy", args: [], input };
  return { cmd: "xclip", args: ["-selection", "clipboard"], input };
};
function copyToClipboard(text, opts = {}) {
  const plat = opts.platform || process.platform;
  const plan = clipboardPlan(text, plat);
  if (plat === "win32") {
    try {
      const run = opts.execFileSync || execFileSync;
      run(plan.cmd, plan.args, { input: plan.input, windowsHide: true, timeout: 10000 });
      return plan;
    } catch {
      // Repli : clip.exe, avec des fins de ligne CRLF.
      const fb = { cmd: "clip", args: [], input: clipboardFormat(text, plat) };
      const runClip = opts.execSync || execSync;
      runClip(fb.cmd, { input: fb.input, windowsHide: true });
      return fb;
    }
  }
  const run = opts.execSync || execSync;
  run(plan.cmd, { input: plan.input });
  return plan;
}
const exportHtml = (messages) => {
  const rows = messages.map((m) => {
    const cls = m.role === "user" ? "user" : m.role === "assistant" ? "aura" : "sys";
    const head = m.role === "user" ? "Toi" : m.role === "assistant" ? "Aura" : (m.name || "info");
    const body = m.role === "tool" ? (m.output || "") : (m.text || "");
    return `<div class="msg ${cls}"><div class="head">${escapeHtml(head)} <span>${escapeHtml(m.time || "")}</span></div><pre>${escapeHtml(body)}</pre></div>`;
  }).join("\n");
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Conversation AuraCode</title><style>body{font-family:system-ui;background:#f5f2eb;color:#262624;max-width:760px;margin:0 auto;padding:24px}.msg{border-radius:12px;padding:12px 16px;margin:12px 0}.user{background:#D97757;color:#fff;margin-left:20%}.aura{background:#FAF9F5;border:1px solid #DED8C6}.sys{color:#6F6E69;font-size:13px;text-align:center}.head{font-weight:700;font-size:12px;margin-bottom:6px}.head span{font-weight:400;opacity:.7}pre{white-space:pre-wrap;margin:0;font-size:13px}</style></head><body><h1>Conversation AuraCode</h1>${rows}</body></html>`;
};
// Recherche dans l'historique : [{i, role, snippet}].
const findMatches = (messages, q) => {
  const needle = String(q || "").toLowerCase();
  if (!needle) return [];
  const out = [];
  messages.forEach((m, i) => {
    const t = String(m.text || m.output || "");
    const idx = t.toLowerCase().indexOf(needle);
    if (idx >= 0) out.push({ i, role: m.role, snippet: t.slice(Math.max(0, idx - 30), idx + 60).replace(/\n/g, " ") });
  });
  return out;
};
// Top fichiers du dossier : [{name, size}].
const topFiles = (dir, n = 10) => {
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return []; }
  const files = [];
  for (const e of entries) {
    if (e.name === "node_modules" || e.name === ".git") continue;
    const full = path.join(dir, e.name);
    try {
      const st = fs.statSync(full);
      if (st.isFile()) files.push({ name: e.name, size: st.size });
    } catch { /* ignore */ }
  }
  return files.sort((a, b) => b.size - a.size).slice(0, n);
};
const fmtSize = (b) => b > 1048576 ? (b / 1048576).toFixed(1) + " Mo" : b > 1024 ? (b / 1024).toFixed(1) + " Ko" : b + " o";
// Minuteur avec compte à rebours dans la barre de statut + cloche à la fin.
function startTimer(screen, ms, label) {
  stopTimer(screen, true);
  screen.timer = { until: Date.now() + ms, label: label || "minuteur" };
  screen.timer.iv = setInterval(() => {
    if (!screen.timer) return;
    if (screen.timer.until - Date.now() <= 0) {
      const l = screen.timer.label;
      stopTimer(screen, true);
      screen.sys(`⏱ Temps écoulé : ${l}`);
      try { process.stdout.write("\x07\x07\x07"); } catch { /* ignore */ }
      screen.render();
      return;
    }
    screen.render();
  }, 1000);
  if (screen.timer.iv.unref) screen.timer.iv.unref();
  screen.render();
}
function stopTimer(screen, silent) {
  if (screen.timer) {
    try { clearInterval(screen.timer.iv); } catch { /* ignore */ }
    screen.timer = null;
    if (!silent) screen.sys("Minuteur arrêté.");
    screen.render();
  }
}

// ---------- Notifications système (fin de tâche, question) ----------
const NOTIF_TITLE_MAX = 80;
const NOTIF_BODY_MAX = 160;
// Texte nettoyé : sans séquences de contrôle (C0, C1, DEL), espaces normalisés, borné avec « … ».
function notifClean(text, max = NOTIF_BODY_MAX) {
  const s = String(text == null ? "" : text)
    .replace(/\x1b\[[0-9;?]*[A-Za-z]/g, " ")
    .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, " ")
    .replace(/[\x00-\x1f\x7f-\x9f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const n = Math.max(1, max | 0 || NOTIF_BODY_MAX);
  return s.length > n ? s.slice(0, Math.max(0, n - 1)).trimEnd() + "…" : s;
}
// Dernière ligne interrogative d'un texte (hors blocs de code et code inline), nettoyée ; "" sinon.
function extractQuestion(text) {
  const s = String(text || "").replace(/```[\s\S]*?```/g, "").replace(/`[^`\n]*`/g, "");
  const lines = s.split("\n").map((l) => l.trim()).filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i--) {
    if (/\?[ \t"'»)\]*_~`]*$/.test(lines[i])) {
      const plain = lines[i].replace(/^[\s>#-]+/, "").replace(/[*_~`]+/g, "").trim();
      return notifClean(plain, NOTIF_BODY_MAX);
    }
  }
  return "";
}
// La réponse d'Aura pose-t-elle une question ?
function replyAsksQuestion(text) {
  return extractQuestion(text) !== "";
}
// Séquences terminal : cloche + OSC 9 (iTerm2, etc.) + OSC 777 (kitty, foot, etc.).
function notifTerminalSeq(title, body) {
  const t = notifClean(title, NOTIF_TITLE_MAX) || "AuraCode";
  const b = notifClean(body, NOTIF_BODY_MAX);
  const plain = notifClean(t + (b ? " — " + b : ""), NOTIF_TITLE_MAX + NOTIF_BODY_MAX + 3);
  return "\x07" + `\x1b]9;${plain}\x07` + `\x1b]777;notify;${t.replace(/;/g, ",")};${b.replace(/;/g, ",")}\x07`;
}
// Commande système (pure) : toast Windows, osascript macOS, notify-send Linux.
function notifCommand(platform, title, body) {
  const t = notifClean(title, NOTIF_TITLE_MAX) || "AuraCode";
  const b = notifClean(body, NOTIF_BODY_MAX);
  if (platform === "win32") {
    const ps = [
      "$ErrorActionPreference='SilentlyContinue';",
      "[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] > $null;",
      "[Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime] > $null;",
      "$t=[Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02);",
      "$n=$t.GetElementsByTagName('text');",
      "$n.Item(0).AppendChild($t.CreateTextNode($env:AURACODE_NOTIF_TITLE)) > $null;",
      "$n.Item(1).AppendChild($t.CreateTextNode($env:AURACODE_NOTIF_BODY)) > $null;",
      "$toast=[Windows.UI.Notifications.ToastNotification]::new($t);",
      "[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe').Show($toast);",
    ].join(" ");
    return { cmd: "powershell.exe", args: ["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", ps], env: { AURACODE_NOTIF_TITLE: t, AURACODE_NOTIF_BODY: b } };
  }
  if (platform === "darwin") {
    return {
      cmd: "osascript",
      args: ["-e", "on run argv", "-e", "display notification (item 2 of argv) with title (item 1 of argv)", "-e", "end run", t, b],
      env: {},
    };
  }
  if (platform === "linux") return { cmd: "notify-send", args: ["-a", "AuraCode", t, b], env: {} };
  return null;
}
// Envoie une notification : toujours via le terminal si TTY, + notification système si possible.
// AURACODE_NO_NOTIF=1 coupe tout. Ne bloque jamais et n'échoue jamais.
function sendNotification(title, body, opts = {}) {
  const env = opts.env || process.env;
  if (env && /^(1|true|yes|on)$/i.test(String(env.AURACODE_NO_NOTIF || "").trim())) return false;
  const t = notifClean(title, NOTIF_TITLE_MAX) || "AuraCode";
  const b = notifClean(body, NOTIF_BODY_MAX);
  const stdout = opts.stdout !== undefined ? opts.stdout : (process.stdout && process.stdout.isTTY ? process.stdout : null);
  if (stdout && typeof stdout.write === "function") {
    try { stdout.write(notifTerminalSeq(t, b)); } catch { /* ignore */ }
  }
  const plan = notifCommand(opts.platform || process.platform, t, b);
  if (plan) {
    try {
      const spawnFn = opts.spawn || spawn;
      const child = spawnFn(plan.cmd, plan.args, {
        env: { ...process.env, ...(plan.env || {}) },
        detached: true,
        stdio: "ignore",
        windowsHide: true,
      });
      if (child && typeof child.on === "function") child.on("error", () => { /* commande absente : silencieux */ });
      if (child && typeof child.unref === "function") child.unref();
    } catch { /* ignore */ }
  }
  return true;
}
// Tâche terminée (réponse sans question, commande longue : plan, image, tests, mise à jour...).
function notifyTaskDone(detail, opts = {}) {
  return sendNotification("Aura — Tâche terminée", notifClean(detail, NOTIF_BODY_MAX) || "Aura a terminé sa tâche.", opts);
}
// Fin de tour : « Question » (dernière question de la réponse) ou « Tâche terminée ».
function notifyTurnEnd(reply, opts = {}) {
  const q = extractQuestion(reply);
  if (q) return sendNotification("Aura — Question", q, opts);
  return notifyTaskDone(reply, opts);
}
// Question posée à l'utilisateur (confirmation avant écriture/exécution/ouverture, etc.).
function notifyQuestion(question, opts = {}) {
  return sendNotification("Aura — Question", notifClean(question, NOTIF_BODY_MAX) || "Aura attend ta réponse.", opts);
}

// ---------- Moteurs V1 ----------
// Diff unifié simplifié (borné) : ["- vieux", "+ neuf", "  ctx", "…"].
const diffLines = (a, b, ctx = 3, max = 60) => {
  const A = String(a || "").split("\n"), B = String(b || "").split("\n");
  const n = Math.min(A.length, 200), m = Math.min(B.length, 200);
  const aa = A.slice(0, n), bb = B.slice(0, m);
  const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = aa[i] === bb[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const ops = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (aa[i] === bb[j]) { ops.push([" ", aa[i]]); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) { ops.push(["-", aa[i]]); i++; }
    else { ops.push(["+", bb[j]]); j++; }
  }
  while (i < n) ops.push(["-", aa[i++]]);
  while (j < m) ops.push(["+", bb[j++]]);
  if (A.length > 200 || B.length > 200) ops.push(["…", "(tronqué à 200 lignes)"]);
  const keep = new Set();
  ops.forEach((o, k) => { if (o[0] !== " ") for (let d = -ctx; d <= ctx; d++) keep.add(k + d); });
  const out = [];
  let skipped = false;
  ops.forEach((o, k) => {
    if (!keep.has(k)) { if (!skipped) { out.push("…"); skipped = true; } return; }
    skipped = false;
    out.push(`${o[0]} ${o[1]}`);
  });
  const lines = out.slice(0, max);
  if (out.length > max) lines.push(`… +${out.length - max} lignes`);
  return lines.join("\n");
};
const paintDiff = (t) => String(t || "").split("\n").map((l) =>
  l.startsWith("+") ? P.mint + l + P.reset : l.startsWith("-") ? P.coral + l + P.reset : l.startsWith("…") ? P.dim + l + P.reset : l
).join("\n");
// Dernier bloc de code d'une conversation : {lang, code} | null.
const findCodeBlock = (screen) => {
  for (let i = screen.messages.length - 1; i >= 0; i--) {
    const m = screen.messages[i];
    if (m.role !== "assistant") continue;
    const mm = /```(\w*)\n([\s\S]*?)```/.exec(m.text || "");
    if (mm) return { lang: (mm[1] || "").toLowerCase(), code: mm[2] };
  }
  return null;
};
// Appel modèle simple (sans outils) : bulle + méta + quota.
async function askModel(screen, state, text, model, effort = "middle") {
  let sid = getSessionId();
  if (!sid) sid = await newSession(state.key, model);
  const t0 = Date.now();
  const d = await api("/api/chat", { message: text, session_id: sid, model, effort }, state.key);
  const reply = String(d.reply || "").trim() || "(vide)";
  screen.assistant(reply, { ms: (Date.now() - t0) / 1000, tok: Math.max(1, Math.round(reply.length / 4)) });
  await screen.refreshQuota();
  notifyTurnEnd(reply);
}
const MACROS_FILE = path.join(HOME, "macros.json");
// Usage disque borné : {bytes, files, capped}.
const diskUsage = (dir, maxFiles = 3000, maxDepth = 6) => {
  let bytes = 0, files = 0, stop = false;
  const walk = (d, depth) => {
    if (stop || depth > maxDepth) return;
    let entries = [];
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (stop) return;
      if (e.name === "node_modules" || e.name === ".git") continue;
      const full = path.join(d, e.name);
      try {
        if (e.isDirectory()) walk(full, depth + 1);
        else { const st = fs.statSync(full); if (st.isFile()) { bytes += st.size; if (++files >= maxFiles) stop = true; } }
      } catch { /* ignore */ }
    }
  };
  walk(dir, 0);
  return { bytes, files, capped: stop };
};
// Lignes de code par extension : [[ext, {files, lines}]].
const countLoc = (dir) => {
  const exts = {};
  let files = 0;
  const walk = (d, depth) => {
    if (depth > 5 || files > 2000) return;
    let entries = [];
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (e.name === "node_modules" || e.name === ".git" || e.name.startsWith(".")) continue;
      const full = path.join(d, e.name);
      try {
        if (e.isDirectory()) walk(full, depth + 1);
        else if (e.isFile() && /\.(js|ts|tsx|jsx|py|json|md|html|css|txt|yml|yaml|toml|rs|go|java|c|cpp|h|php|rb)$/i.test(e.name)) {
          const c = fs.readFileSync(full, "utf8");
          const ext = (e.name.split(".").pop() || "?").toLowerCase();
          exts[ext] = exts[ext] || { files: 0, lines: 0 };
          exts[ext].files++; exts[ext].lines += c.split("\n").length; files++;
        }
      } catch { /* ignore */ }
    }
  };
  walk(dir, 0);
  return Object.entries(exts).sort((a, b) => b[1].lines - a[1].lines).slice(0, 10);
};
// Arbre de dossiers ASCII.
const treeStr = (dir, maxDepth = 3) => {
  const out = [];
  const walk = (d, depth, prefix) => {
    if (depth > maxDepth || out.length > 120) return;
    let entries = [];
    try { entries = fs.readdirSync(d, { withFileTypes: true }).filter((e) => e.name !== "node_modules" && e.name !== ".git"); } catch { return; }
    entries.forEach((e, i) => {
      const last = i === entries.length - 1;
      out.push(`${prefix}${last ? "└── " : "├── "}${e.name}${e.isDirectory() ? "/" : ""}`);
      if (e.isDirectory()) walk(path.join(d, e.name), depth + 1, prefix + (last ? "    " : "│   "));
    });
  };
  walk(dir, 0, "");
  return out.join("\n");
};
// Calendrier ASCII du mois.
const calMonth = (year, month) => {
  const first = (new Date(year, month - 1, 1).getDay() + 6) % 7;
  const days = new Date(year, month, 0).getDate();
  const rows = [];
  let week = new Array(first).fill("  ");
  for (let d = 1; d <= days; d++) {
    week.push(String(d).padStart(2, " "));
    if (week.length === 7) { rows.push(week.join(" ")); week = []; }
  }
  if (week.length) rows.push(week.join(" "));
  const name = new Date(year, month - 1, 1).toLocaleString("fr-FR", { month: "long", year: "numeric" });
  return `${name}\nLu Ma Me Je Ve Sa Di\n${rows.join("\n")}`;
};
// Tableau markdown depuis "a,b;c,d".
const mdTable = (text) => {
  const rows = String(text || "").split(";").map((r) => r.split(",").map((c) => c.trim()));
  if (!rows.length || !rows[0].length || !rows[0][0]) throw new Error("Usage : /table <a,b;c,d>");
  const cols = Math.max(...rows.map((r) => r.length));
  const norm = rows.map((r) => { const a = r.slice(); while (a.length < cols) a.push(""); return a; });
  const widths = [];
  for (let c = 0; c < cols; c++) widths.push(Math.max(...norm.map((r) => r[c].length)));
  const fmt = (r) => "| " + r.map((v, i) => v.padEnd(widths[i])).join(" | ") + " |";
  return [fmt(norm[0]), "|" + widths.map((w) => "-".repeat(w + 2)).join("|") + "|", ...norm.slice(1).map(fmt)].join("\n");
};
// Vache qui parle.
const cowSay = (text) => {
  const msg = String(text || "meuh").slice(0, 200);
  return [" " + "_".repeat(msg.length + 2), `< ${msg} >`, " " + "-".repeat(msg.length + 2),
    "        \\   ^__^", "         \\  (oo)\\_______", "            (__)\\       )\\/\\",
    "                ||----w |", "                ||     ||"].join("\n");
};
const slugify = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

const timeStr = () => {
  try { return new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }); }
  catch { return ""; }
};

function wrapText(text, width) {
  const out = [];
  for (const para of String(text).replace(/\t/g, "    ").split("\n")) {
    if (para === "") { out.push(""); continue; }
    let line = para;
    while (line.length > width) {
      let cut = line.lastIndexOf(" ", width);
      if (cut <= 0) cut = width;
      out.push(line.slice(0, cut));
      line = line.slice(cut).replace(/^ +/, "");
    }
    out.push(line);
  }
  return out;
}
// Comme wrapText, mais garde l'offset de départ de chaque ligne dans le texte (tabulations -> 4 espaces).
function wrapLines(text, width) {
  const src = String(text == null ? "" : text).replace(/\t/g, "    ");
  const w = Math.max(1, width);
  const out = [];
  let pos = 0;
  for (;;) {
    const nl = src.indexOf("\n", pos);
    const end = nl < 0 ? src.length : nl;
    let start = pos;
    if (start === end) out.push({ text: "", start });
    while (end - start > w) {
      const rel = src.slice(start, end).lastIndexOf(" ", w);
      const cut = rel > 0 ? rel : w;
      out.push({ text: src.slice(start, start + cut), start });
      start += cut;
      while (start < end && src[start] === " ") start++;
      if (start === end) out.push({ text: "", start });
    }
    if (start < end) out.push({ text: src.slice(start, end), start });
    if (nl < 0) break;
    pos = nl + 1;
  }
  return out;
}

// ---------- Web / Réseau (lot 4/5) ----------
const httpGetJson = async (url, timeout = 10000) => {
  const r = await httpGet(url, timeout);
  try { return JSON.parse(r.body || "{}"); } catch { return r.body || ""; }
};
const whoisLookup = async (domain) => {
  try {
    const r = await httpGetJson("https://rdap.org/domain/" + domain, 10000);
    return (r && r.handle ? r.handle : "") + " | " + (r && r.status ? r.status.join(", ") : "") + " | " + (r && r.events ? r.events.map((e) => e.eventDate + " " + (e.action || "")).join(" | ") : "");
  } catch (e) { return "Erreur whois : " + e.message; }
};
const dnsLookup = (domain, type = "A") => {
  try {
    const r = dns.resolve(domain, type);
    return r ? (Array.isArray(r) ? r.join(", ") : String(r)) : "";
  } catch (e) { return "Erreur DNS : " + e.message; }
};
const sslInfo = async (domain) => {
  try {
    const r = await httpGet("https://api.codetabs.com/v1/proxy?https://" + domain, 10000);
    return r.status === 200 ? "SSL OK (HTTPS accessible)" : "SSL HTTP " + r.status;
  } catch (e) { return "SSL indisponible : " + e.message; }
};
const pingMulti = async (url) => {
  const results = [];
  for (let i = 0; i < 3; i++) {
    const r = await pingUrl(url.startsWith("http") ? url : "https://" + url, 5000);
    results.push(r.ok ? r.ms + " ms" : "timeout");
  }
  return results.join(" / ");
};
const extractEmails = async (url) => {
  try {
    const r = await httpGet(url.startsWith("http") ? url : "https://" + url, 10000);
    const emails = (r.body || "").match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || [];
    return emails.length ? emails.slice(0, 20).join(", ") : "aucun email";
  } catch (e) { return "Erreur : " + e.message; }
};
const extractLinksWeb = async (url) => {
  try {
    const r = await httpGet(url.startsWith("http") ? url : "https://" + url, 10000);
    const links = (r.body || "").match(/<a[^>]+href=["']([^"']+)["']/gi) || [];
    const hrefs = links.map((l) => { const m = l.match(/href=["']([^"']+)["']/); return m ? m[1] : ""; }).filter(Boolean);
    return hrefs.length ? hrefs.slice(0, 20).join("\n") : "aucun lien";
  } catch (e) { return "Erreur : " + e.message; }
};
const extractImages = async (url) => {
  try {
    const r = await httpGet(url.startsWith("http") ? url : "https://" + url, 10000);
    const imgs = (r.body || "").match(/<img[^>]+src=["']([^"']+)["']/gi) || [];
    const srcs = imgs.map((l) => { const m = l.match(/src=["']([^"']+)["']/); return m ? m[1] : ""; }).filter(Boolean);
    return srcs.length ? srcs.slice(0, 20).join("\n") : "aucune image";
  } catch (e) { return "Erreur : " + e.message; }
};
const downloadInfo = async (url) => {
  try {
    const u = new URL(url.startsWith("http") ? url : "https://" + url);
    const lib = u.protocol === "https:" ? https : http;
    const res = await new Promise((res, rej) => {
      const req = lib.get(u, { timeout: 10000, headers: { "User-Agent": `AuraCode/${PKG.version}` } }, (r) => {
        let data = "";
        r.on("data", (c) => (data += c));
        r.on("end", () => res({ status: r.statusCode, headers: r.headers, body: data }));
      });
      req.on("timeout", () => req.destroy(new Error("timeout")));
      req.on("error", rej);
    });
    const len = res.headers["content-length"];
    return res.status + " | " + res.headers["content-type"] + " | " + (len ? (Math.round(parseInt(len) / 1024)) + " Ko" : "taille inconnue");
  } catch (e) { return "Erreur : " + e.message; }
};
const faviconUrl = (domain) => "https://" + domain + "/favicon.ico";
const robotsTxt = async (domain) => {
  try {
    const r = await httpGet("https://" + domain + "/robots.txt", 10000);
    return r.status === 200 ? (r.body || "").slice(0, 2000) : "robots.txt HTTP " + r.status;
  } catch (e) { return "Erreur : " + e.message; }
};
const sitemapXml = async (domain) => {
  try {
    const r = await httpGet("https://" + domain + "/sitemap.xml", 10000);
    return r.status === 200 ? (r.body || "").slice(0, 2000) : "sitemap.xml HTTP " + r.status;
  } catch (e) { return "Erreur : " + e.message; }
};
const wpDetect = async (url) => {
  try {
    const r = await httpGet(url.startsWith("http") ? url : "https://" + url, 10000);
    const body = r.body || "";
    if (body.includes("wp-content") || body.includes("wordpress")) return "WordPress détecté";
    return "WordPress non détecté";
  } catch (e) { return "Erreur : " + e.message; }
};
const techDetect = async (url) => {
  try {
    const r = await httpGet(url.startsWith("http") ? url : "https://" + url, 10000);
    const body = (r.body || "").toLowerCase();
    const headers = JSON.stringify(r.headers || {}).toLowerCase();
    const techs = [];
    if (body.includes("wp-content")) techs.push("WordPress");
    if (body.includes("bootstrap")) techs.push("Bootstrap");
    if (body.includes("jquery")) techs.push("jQuery");
    if (body.includes("react")) techs.push("React");
    if (headers.includes("x-powered-by: php")) techs.push("PHP");
    if (headers.includes("x-powered-by: express")) techs.push("Express");
    return techs.length ? techs.join(", ") : "aucune tech détectée";
  } catch (e) { return "Erreur : " + e.message; }
};
// ---------- Accès internet : recherche web et lecture de pages ----------
const WEB_TEXT_MAX = 8000;
const WEB_SEARCH_MAX = 8;
const WEB_RAW_MAX = 1500000;
const webDecodeEntities = (t) => {
  const named = {
    amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ",
    rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", laquo: "«", raquo: "»",
    hellip: "…", mdash: "—", ndash: "–", copy: "©", reg: "®", trade: "™", deg: "°", euro: "€",
    eacute: "é", egrave: "è", agrave: "à", ccedil: "ç", ecirc: "ê", ocirc: "ô", icirc: "î", ucirc: "û", ugrave: "ù", oelig: "œ",
  };
  return String(t || "").replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]+);/gi, (all, code) => {
    if (code[0] === "#") {
      const n = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      try { return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : all; }
      catch { return all; }
    }
    const v = named[code.toLowerCase()];
    return v === undefined ? all : v;
  });
};
// Texte court sur une ligne (titres, extraits de résultats).
const webStrip = (html) => webDecodeEntities(String(html || "").replace(/<br\s*\/?>/gi, " ").replace(/<[^>]*>/g, "")).replace(/\s+/g, " ").replace(/ +([.,;:!?])/g, "$1").trim();
// Convertit une page HTML en texte lisible : scripts, styles et balises retirés.
const webHtmlToText = (html) => {
  let s = String(html || "");
  s = s.replace(/<!--[\s\S]*?-->/g, " ");
  s = s.replace(/<(script|style|noscript|svg|template|iframe|canvas|object)\b[\s\S]*?<\/\1>/gi, " ");
  s = s.replace(/<(?:br|hr)\s*\/?>/gi, "\n");
  s = s.replace(/<li\b[^>]*>/gi, "\n- ");
  s = s.replace(/<\/(?:p|div|li|h[1-6]|tr|section|article|header|footer|blockquote|pre|table|ul|ol|main|nav|aside|figure|figcaption|title)>/gi, "\n");
  s = s.replace(/<(?:p|div|h[1-6]|tr|section|article|blockquote|pre|table|ul|ol|main|nav|aside|figure|figcaption|title)\b[^>]*>/gi, "\n");
  s = s.replace(/<[^>]*>/g, " ");
  s = webDecodeEntities(s);
  s = s.replace(/\r/g, "").replace(/[ \t\f\v\u00a0]+/g, " ").replace(/ *\n */g, "\n").replace(/\n{3,}/g, "\n\n").replace(/ +([.,;:!?])/g, "$1").trim();
  return s;
};
// Normalise un lien utilisateur : http/https seulement (https par défaut, http pour localhost).
const webNormUrl = (raw) => {
  let s = String(raw || "").trim();
  if (s.startsWith("<") && s.endsWith(">")) s = s.slice(1, -1).trim();
  if (!s) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) {
    if (/^[a-z][a-z0-9+.-]*:/i.test(s) && !/^[^/\s:]+:\d+(?:[/?#]|$)/.test(s)) return null;
    const local = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:[/?#]|$)/i.test(s);
    s = (local ? "http://" : "https://") + s;
  }
  let u;
  try { u = new URL(s); } catch { return null; }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  if (!u.hostname) return null;
  return u.href;
};
// Retrouve la vraie adresse derrière les liens de redirection DuckDuckGo et Bing.
const webCleanResultUrl = (href) => {
  let u = String(href || "").trim();
  if (!u) return "";
  u = webDecodeEntities(u);
  if (u.startsWith("//")) u = "https:" + u;
  try {
    const parsed = new URL(u, "https://duckduckgo.com");
    const host = parsed.hostname.toLowerCase();
    if ((host === "duckduckgo.com" || host.endsWith(".duckduckgo.com")) && parsed.pathname.startsWith("/l/")) {
      const target = parsed.searchParams.get("uddg");
      if (target) return target;
    }
    if ((host === "bing.com" || host.endsWith(".bing.com")) && parsed.pathname.startsWith("/ck/")) {
      const enc = parsed.searchParams.get("u") || "";
      if (enc.startsWith("a1")) {
        const b64 = enc.slice(2).replace(/-/g, "+").replace(/_/g, "/");
        const out = Buffer.from(b64, "base64").toString("utf8");
        if (/^https?:\/\//i.test(out)) return out;
      }
    }
    return parsed.href;
  } catch { return /^https?:\/\//i.test(u) ? u : ""; }
};
const webParseDdgLite = (html, limit = WEB_SEARCH_MAX) => {
  const src = String(html || "");
  const out = [];
  const seen = new Set();
  const rows = src.match(/<tr\b[\s\S]*?<\/tr>/gi) || [];
  for (const row of rows) {
    if (out.length >= limit) break;
    const am = /<a\b([^>]*)>([\s\S]*?)<\/a>/i.exec(row);
    if (am && /class=['"][^'"]*result-link[^'"]*['"]/i.test(am[1])) {
      const hm = /href="([^"]+)"/i.exec(am[1]) || /href='([^']+)'/i.exec(am[1]);
      const url = hm ? webCleanResultUrl(hm[1]) : "";
      const title = webStrip(am[2]);
      if (url && title && !seen.has(url)) {
        seen.add(url);
        out.push({ title: title.slice(0, 160), url, snippet: "" });
      }
      continue;
    }
    const sm = /<td\b[^>]*class=['"][^'"]*result-snippet[^'"]*['"][^>]*>([\s\S]*?)<\/td>/i.exec(row);
    if (sm && out.length && !out[out.length - 1].snippet) out[out.length - 1].snippet = webStrip(sm[1]).slice(0, 300);
  }
  return out.slice(0, limit);
};
const webParseBing = (html, limit = WEB_SEARCH_MAX) => {
  const src = String(html || "");
  const starts = [];
  const reStart = /<li\b[^>]*class=['"][^'"]*\bb_algo\b[^'"]*['"][^>]*>/gi;
  let m;
  while ((m = reStart.exec(src))) starts.push(m.index);
  const out = [];
  const seen = new Set();
  for (let i = 0; i < starts.length && out.length < limit; i++) {
    const bl = src.slice(starts[i], i + 1 < starts.length ? starts[i + 1] : src.length);
    const am = /<h2\b[^>]*>[\s\S]*?<a\b([^>]*)>([\s\S]*?)<\/a>/i.exec(bl);
    if (!am) continue;
    const hm = /href="([^"]+)"/i.exec(am[1]) || /href='([^']+)'/i.exec(am[1]);
    if (!hm) continue;
    const url = webCleanResultUrl(hm[1]);
    const title = webStrip(am[2]);
    if (!url || !title || seen.has(url)) continue;
    seen.add(url);
    const pm = /<p\b[^>]*>([\s\S]*?)<\/p>/i.exec(bl);
    out.push({ title: title.slice(0, 160), url, snippet: pm ? webStrip(pm[1]).slice(0, 300) : "" });
  }
  return out;
};
// Adresse locale ou privée : interdite pour éviter de sonder le réseau local depuis une page.
const webLocalHost = (hostname) => {
  const h = String(hostname || "").toLowerCase().replace(/^\[|\]$/g, "");
  if (!h) return true;
  if (h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local")) return true;
  if (h.includes(":")) {
    if (h === "::" || h === "::1" || h.startsWith("::ffff:")) return true;
    return /^(?:fe8|fe9|fea|feb|fc|fd|ff)/.test(h);
  }
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (!v4) return false;
  const n = v4.slice(1).map(Number);
  if (n.some((x) => x > 255)) return false;
  const [a, b] = n;
  return a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168);
};
const webFold = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
// Un résultat doit citer au moins un mot utile de la recherche (évite les pages hors sujet).
const webRelevant = (r, query) => {
  const q = webFold(query)
    .replace(/\b(?:site|inurl|filetype|intitle|related):\S+/g, " ")
    .replace(/\b(?:les|des|une|pour|avec|dans|sur|est|qui|que|quoi|comment|the|and|for|with|from|this|that)\b/g, " ");
  const words = q.match(/[a-z0-9]{3,}/g) || [];
  if (!words.length) return true;
  const hay = webFold([r.title, r.url, r.snippet].join(" "));
  return words.some((w) => hay.includes(w));
};
// Page de défi anti-bot (DuckDuckGo 202, captcha, vérification navigateur).
const webBlockedPage = (page, html) => {
  if (page && page.status === 202) return true;
  return /anomaly-modal|select all squares|are you a robot|unusual traffic|verifying your browser|challenge-form|g-recaptcha|cf-chl/i.test(String(html || ""));
};
// Télécharge une URL (http/https), suit les redirections, plafonne la taille et décode le texte.
const webFetchPage = async (rawUrl, opts = {}) => {
  const url = webNormUrl(rawUrl);
  if (!url) throw new Error("Lien invalide (http ou https attendu).");
  const timeout = opts.timeout || 15000;
  const maxBytes = opts.maxBytes || WEB_RAW_MAX;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  let res = null;
  let finalUrl = url;
  try {
    const headers = {
      "User-Agent": "AuraCode/" + PKG.version,
      "Accept": "text/html,application/xhtml+xml,application/json,text/plain;q=0.9,*/*;q=0.5",
      "Accept-Language": "fr-FR,fr;q=0.9,en;q=0.8",
      ...(opts.headers || {}),
    };
    let current = url;
    for (let hop = 0; hop <= 5 && !res; hop++) {
      if (webLocalHost(new URL(current).hostname)) throw new Error("Lien local ou privé refusé (réseau local interdit).");
      let r;
      try {
        r = await fetch(current, { redirect: "manual", signal: ctrl.signal, headers });
      } catch (e) {
        if (e && e.name === "AbortError") throw new Error("Délai dépassé (" + Math.round(timeout / 1000) + "s).");
        throw new Error("Connexion impossible : " + (e && e.message ? e.message : "erreur réseau"));
      }
      if ([301, 302, 303, 307, 308].includes(r.status)) {
        const loc = r.headers.get("location");
        try { if (r.body) await r.body.cancel(); } catch { /* ignore */ }
        if (!loc) throw new Error("HTTP " + r.status);
        const next = webNormUrl(new URL(loc, current).href);
        if (!next) throw new Error("Lien de redirection invalide.");
        current = next;
        continue;
      }
      res = r;
      finalUrl = r.url || current;
    }
    if (!res) throw new Error("Trop de redirections.");
    if (!res.ok && res.status >= 400) throw new Error("HTTP " + res.status + (res.statusText ? " " + res.statusText : ""));
    const ct = String(res.headers.get("content-type") || "").toLowerCase();
    if (/^(image|audio|video|font)\//.test(ct) || /^application\/(pdf|zip|octet-stream|msword|vnd\.|x-msdownload|x-tar|gzip)/.test(ct)) {
      try { if (res.body) await res.body.cancel(); } catch { /* ignore */ }
      return { url: finalUrl, status: res.status, contentType: ct, binary: true, bytes: Number(res.headers.get("content-length")) || 0, truncated: false, text: "" };
    }
    const chunks = [];
    let total = 0, truncated = false;
    if (res.body && typeof res.body.getReader === "function") {
      const reader = res.body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const buf = Buffer.from(value);
        if (total + buf.length > maxBytes) {
          chunks.push(buf.subarray(0, maxBytes - total));
          total = maxBytes;
          truncated = true;
          try { await reader.cancel(); } catch { /* ignore */ }
          break;
        }
        chunks.push(buf);
        total += buf.length;
      }
    } else {
      const ab = Buffer.from(await res.arrayBuffer());
      if (ab.length > maxBytes) { chunks.push(ab.subarray(0, maxBytes)); total = maxBytes; truncated = true; }
      else { chunks.push(ab); total = ab.length; }
    }
    const buf = Buffer.concat(chunks);
    let charset = "";
    const cm = /charset=["']?([\w-]+)/i.exec(ct);
    if (cm) charset = cm[1];
    if (!charset && /html/i.test(ct)) {
      const head = buf.subarray(0, 4096).toString("latin1");
      const mm = /<meta[^>]+charset=["']?([\w-]+)/i.exec(head);
      if (mm) charset = mm[1];
    }
    let text;
    try { text = new TextDecoder(charset || "utf-8").decode(buf); }
    catch { text = buf.toString("utf8"); }
    return { url: finalUrl, status: res.status, contentType: ct, binary: false, bytes: total, truncated, text };
  } catch (e) {
    if (e && e.name === "AbortError") throw new Error("Délai dépassé (" + Math.round(timeout / 1000) + "s).");
    throw e;
  } finally {
    clearTimeout(timer);
  }
};
// Lit une page web et renvoie un texte propre pour Aura (titre, URL, contenu tronqué).
const webReadUrl = async (rawUrl, opts = {}) => {
  const maxChars = opts.maxChars || WEB_TEXT_MAX;
  const page = await webFetchPage(rawUrl, opts);
  if (page.binary) {
    const ko = page.bytes ? ` (${page.bytes} octets)` : "";
    return `Lien : ${page.url}\nType : ${page.contentType || "binaire"}${ko}\nContenu binaire non affiché.`;
  }
  const text = String(page.text || "");
  const ct = page.contentType || "";
  const isHtml = /html|xml/i.test(ct) && !/json/i.test(ct) || /^\s*(?:<!doctype\s+html|<html\b)/i.test(text);
  let title = "";
  let bodyText;
  if (/json/i.test(ct)) {
    try { bodyText = JSON.stringify(JSON.parse(text), null, 2); } catch { bodyText = text; }
  } else if (isHtml) {
    const tm = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(text);
    if (tm) title = webStrip(tm[1]).slice(0, 200);
    bodyText = webHtmlToText(text);
  } else {
    bodyText = text.trim();
  }
  let out = "";
  if (title) out += `Titre : ${title}\n`;
  out += `URL : ${page.url}\n`;
  if (ct) out += `Type : ${ct}\n`;
  out += "---\n";
  const trimmed = bodyText.trim() || "(page vide)";
  out += trimmed.slice(0, maxChars);
  if (trimmed.length > maxChars) out += "\n[... contenu tronqué]";
  if (page.truncated) out += "\n[... réponse trop grosse, fin ignorée]";
  return out;
};
// Cherche sur internet : Brave API si BRAVE_API_KEY est défini, sinon DuckDuckGo Lite puis Bing.
const webSearch = async (query, opts = {}) => {
  const q = String(query || "").replace(/\s+/g, " ").trim().slice(0, 300);
  if (!q) throw new Error("Recherche vide.");
  const limit = Math.max(1, Math.min(10, Number(opts.limit) || WEB_SEARCH_MAX));
  const errors = [];
  let cleanEmpty = false;
  const format = (results) => {
    const lines = [`Résultats web pour « ${q} » :`];
    results.slice(0, limit).forEach((r, i) => {
      lines.push(`${i + 1}. ${r.title}`);
      lines.push(`   ${r.url}`);
      if (r.snippet) lines.push(`   ${r.snippet}`);
    });
    return lines.join("\n");
  };
  const braveKey = String(process.env.BRAVE_API_KEY || process.env.BRAVE_SEARCH_API_KEY || "").trim();
  if (braveKey) {
    try {
      const page = await webFetchPage("https://api.search.brave.com/res/v1/web/search?q=" + encodeURIComponent(q) + "&count=" + limit, {
        maxBytes: 1200000,
        headers: { "Accept": "application/json", "X-Subscription-Token": braveKey },
      });
      const data = JSON.parse(page.text || "{}");
      const results = ((data.web && data.web.results) || []).map((x) => ({
        title: webStrip(x.title || "").slice(0, 160),
        url: String(x.url || ""),
        snippet: webStrip(x.description || "").slice(0, 300),
      })).filter((x) => x.title && /^https?:\/\//i.test(x.url));
      if (results.length) return format(results);
      cleanEmpty = true;
    } catch (e) { errors.push("Brave : " + e.message); }
  }
  const tryEngine = async (name, url, parser) => {
    try {
      const page = await webFetchPage(url, { maxBytes: 1200000 });
      const html = page && !page.binary ? String(page.text || "") : "";
      const parsed = html ? parser(html, limit) : [];
      const results = parsed.filter((r) => webRelevant(r, q));
      if (results.length) return results;
      if (webBlockedPage(page, html)) { errors.push(name + " : bloqué (anti-bot)"); return []; }
      if (parsed.length) { errors.push(name + " : résultats non pertinents"); return []; }
      cleanEmpty = true;
    } catch (e) { errors.push(name + " : " + e.message); }
    return [];
  };
  let results = await tryEngine("DuckDuckGo", "https://lite.duckduckgo.com/lite/?q=" + encodeURIComponent(q) + "&kl=fr-fr", webParseDdgLite);
  if (!results.length) results = await tryEngine("Bing", "https://www.bing.com/search?q=" + encodeURIComponent(q) + "&setlang=fr&count=10", webParseBing);
  if (results.length) return format(results);
  if (errors.length && !cleanEmpty) throw new Error("Recherche web impossible : " + errors.join(" ; "));
  return `Aucun résultat web trouvé pour « ${q} ».`;
};
const urlEncode = (t) => encodeURIComponent(t);
const urlDecode = (t) => {
  try { return decodeURIComponent(t); } catch { return "URL invalide"; }
};
const htmlEncode = (t) => String(t || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#039;");
const htmlDecode = (t) => String(t || "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#039;/g, "'");
const jwtDecode = (token) => {
  try {
    const parts = token.split(".");
    if (parts.length < 2) return "JWT invalide";
    const b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const json = Buffer.from(b64, "base64").toString("utf8");
    return JSON.stringify(JSON.parse(json), null, 2);
  } catch { return "JWT invalide"; }
};
const csvToJson = (csv) => {
  try {
    const lines = String(csv).split("\n").filter((l) => l.trim());
    if (!lines.length) return "CSV vide";
    const headers = lines[0].split(",").map((h) => h.trim());
    const out = lines.slice(1).map((l) => {
      const vals = l.split(",").map((v) => v.trim());
      const obj = {};
      headers.forEach((h, i) => obj[h] = vals[i] || "");
      return obj;
    });
    return JSON.stringify(out, null, 2);
  } catch { return "CSV invalide"; }
};

// ---------- Utilitaires finaux (lot 6/5) ----------
const tempConvert = (value, from, to) => {
  const v = parseFloat(value);
  let c;
  if (from === "C") c = v;
  else if (from === "F") c = (v - 32) * 5 / 9;
  else if (from === "K") c = v - 273.15;
  else return "Unité invalide";
  let r;
  if (to === "C") r = c;
  else if (to === "F") r = c * 9 / 5 + 32;
  else if (to === "K") r = c + 273.15;
  else return "Unité invalide";
  return v + " " + from + " = " + r.toFixed(2) + " " + to;
};
const lengthConvert = (value, from, to) => {
  const v = parseFloat(value);
  const m = { m: 1, km: 1000, mi: 1609.34, ft: 0.3048, cm: 0.01, mm: 0.001 }[from] || 1;
  const t = { m: 1, km: 1000, mi: 1609.34, ft: 0.3048, cm: 0.01, mm: 0.001 }[to] || 1;
  return v + " " + from + " = " + ((v * m) / t).toFixed(4) + " " + to;
};
const weightConvert = (value, from, to) => {
  const v = parseFloat(value);
  const m = { kg: 1, g: 0.001, lb: 0.453592, oz: 0.0283495 }[from] || 1;
  const t = { kg: 1, g: 0.001, lb: 0.453592, oz: 0.0283495 }[to] || 1;
  return v + " " + from + " = " + ((v * m) / t).toFixed(4) + " " + to;
};
const volumeConvert = (value, from, to) => {
  const v = parseFloat(value);
  const m = { L: 1, ml: 0.001, gal: 3.78541, qt: 0.946353, pt: 0.473176 }[from] || 1;
  const t = { L: 1, ml: 0.001, gal: 3.78541, qt: 0.946353, pt: 0.473176 }[to] || 1;
  return v + " " + from + " = " + ((v * m) / t).toFixed(4) + " " + to;
};
const speedConvert = (value, from, to) => {
  const v = parseFloat(value);
  const m = { "km/h": 1, "m/s": 3.6, mph: 1.60934, knot: 1.852 }[from] || 1;
  const t = { "km/h": 1, "m/s": 3.6, mph: 1.60934, knot: 1.852 }[to] || 1;
  return v + " " + from + " = " + ((v * m) / t).toFixed(4) + " " + to;
};
const energyConvert = (value, from, to) => {
  const v = parseFloat(value);
  const m = { J: 1, kJ: 1000, cal: 4.184, kcal: 4184 }[from] || 1;
  const t = { J: 1, kJ: 1000, cal: 4.184, kcal: 4184 }[to] || 1;
  return v + " " + from + " = " + ((v * m) / t).toFixed(4) + " " + to;
};
const pressureConvert = (value, from, to) => {
  const v = parseFloat(value);
  const m = { Pa: 1, bar: 100000, psi: 6894.76, atm: 101325 }[from] || 1;
  const t = { Pa: 1, bar: 100000, psi: 6894.76, atm: 101325 }[to] || 1;
  return v + " " + from + " = " + ((v * m) / t).toFixed(4) + " " + to;
};
const angleConvert = (value, from, to) => {
  const v = parseFloat(value);
  const r = from === "rad" ? v : v * Math.PI / 180;
  const out = to === "rad" ? r : r * 180 / Math.PI;
  return v + " " + from + " = " + out.toFixed(4) + " " + to;
};
const dataConvert = (value, from, to) => {
  const v = parseFloat(value);
  const m = { B: 1, KB: 1024, MB: 1048576, GB: 1073741824, TB: 1099511627776 }[from] || 1;
  const t = { B: 1, KB: 1024, MB: 1048576, GB: 1073741824, TB: 1099511627776 }[to] || 1;
  return v + " " + from + " = " + ((v * m) / t).toFixed(4) + " " + to;
};
const baseConvert = (num, from, to) => {
  const f = { dec: 10, bin: 2, oct: 8, hex: 16 }[from] || 10;
  const t = { dec: 10, bin: 2, oct: 8, hex: 16 }[to] || 10;
  const n = parseInt(num, f);
  if (isNaN(n)) return "Nombre invalide";
  return n.toString(t).toUpperCase();
};
const uuidGen = () => "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
  const r = Math.random() * 16;
  const v = c === "x" ? r : (r & 0x3 | 0x8);
  return v.toString(16);
});
const jsonFormat = (t) => {
  try { return JSON.stringify(JSON.parse(t), null, 2); } catch { return "JSON invalide"; }
};
const jsonMinify = (t) => {
  try { return JSON.stringify(JSON.parse(t)); } catch { return "JSON invalide"; }
};
const jsonValidate = (t) => {
  try { JSON.parse(t); return "JSON valide"; } catch { return "JSON invalide"; }
};
const xmlToJson = (xml) => {
  try {
    const tags = xml.match(/<([a-z]+)[^>]*>([^<]*)<\/\1>/gi) || [];
    const out = {};
    tags.forEach((tag) => {
      const m = tag.match(/<([a-z]+)[^>]*>([^<]*)<\/\1>/);
      if (m) out[m[1]] = m[2];
    });
    return JSON.stringify(out, null, 2) || "Aucune balise trouvée";
  } catch { return "XML invalide"; }
};
const htmlStrip = (t) => String(t || "").replace(/<[^>]*>/g, "").trim();
const textStats = (t) => {
  const s = String(t || "");
  const words = s.trim() ? s.trim().split(/\s+/).length : 0;
  const lines = s.split("\n").length;
  const chars = s.length;
  const charsNoSpace = s.replace(/\s/g, "").length;
  return "Caractères : " + chars + " (sans espaces : " + charsNoSpace + ") | Mots : " + words + " | Lignes : " + lines;
};
const isPalindrome = (t) => {
  const clean = String(t || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  return clean === clean.split("").reverse().join("") ? "Palindrome : OUI" : "Palindrome : NON";
};
const isAnagram = (a, b) => {
  const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z]/g, "").split("").sort().join("");
  return norm(a) === norm(b) ? "Anagramme : OUI" : "Anagramme : NON";
};
const paletteGen = () => {
  const h = Math.floor(Math.random() * 360);
  return ["#" + Math.floor(Math.random()*16777215).toString(16).padStart(6,"0"), "#" + Math.floor(Math.random()*16777215).toString(16).padStart(6,"0"), "#" + Math.floor(Math.random()*16777215).toString(16).padStart(6,"0")];
};


// ---------- Fun / Utilitaires (lot 5/5) ----------
const diceRoll = (sides = 6) => Math.floor(Math.random() * Math.max(2, sides)) + 1;
const coinFlip = () => Math.random() < 0.5 ? "Pile" : "Face";
const randRange = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;
const lorem = (n = 5) => {
  const words = ["lorem","ipsum","dolor","sit","amet","consectetur","adipiscing","elit","sed","do","eiusmod","tempor","incididunt","ut","labore","et","dolore","magna","aliqua"];
  const out = [];
  for (let i = 0; i < n; i++) out.push(words[Math.floor(Math.random() * words.length)]);
  return out.join(" ").charAt(0).toUpperCase() + out.join("").slice(1) + ".";
};
const randomColor = () => "#" + Math.floor(Math.random()*16777215).toString(16).padStart(6, "0");
const convertCurrency = (amount, from, to) => {
  const rates = { USD: 1, EUR: 0.92, GBP: 0.79, JPY: 149.5, CHF: 0.88, CAD: 1.36, AUD: 1.50 };
  const f = rates[from.toUpperCase()] || 1;
  const t = rates[to.toUpperCase()] || 1;
  return ((parseFloat(amount) / f) * t).toFixed(2);
};
const tipCalc = (amount, pct) => {
  const a = parseFloat(amount);
  const p = parseFloat(pct);
  const tip = (a * p / 100).toFixed(2);
  const total = (a + parseFloat(tip)).toFixed(2);
  return "Pourboire : " + tip + " | Total : " + total;
};
const taxCalc = (amount, rate) => {
  const a = parseFloat(amount);
  const r = parseFloat(rate);
  const tax = (a * r / 100).toFixed(2);
  const total = (a + parseFloat(tax)).toFixed(2);
  return "Taxe : " + tax + " | Total : " + total;
};
const discountCalc = (price, discount) => {
  const p = parseFloat(price);
  const d = parseFloat(discount);
  const disc = (p * d / 100).toFixed(2);
  const final = (p - parseFloat(disc)).toFixed(2);
  return "Réduction : " + disc + " | Prix final : " + final;
};
const loanCalc = (amount, rate, months) => {
  const p = parseFloat(amount);
  const r = parseFloat(rate) / 100 / 12;
  const n = parseInt(months, 10);
  if (r === 0) return "Mensualité : " + (p / n).toFixed(2);
  const m = (p * r) / (1 - Math.pow(1 + r, -n));
  return "Mensualité : " + m.toFixed(2) + " | Total : " + (m * n).toFixed(2);
};
const passwordGen = (len = 16) => {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*";
  let out = "";
  for (let i = 0; i < len; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
};
const colorName = (hex) => {
  const names = { "#FF0000":"rouge","#00FF00":"vert","#0000FF":"bleu","#FFFF00":"jaune","#FF00FF":"magenta","#00FFFF":"cyan","#FFFFFF":"blanc","#000000":"noir" };
  return names[hex.toUpperCase()] || hex;
};



// ---------- Écran plein terminal ----------
