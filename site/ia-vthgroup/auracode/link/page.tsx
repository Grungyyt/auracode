"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";

type ChatItem = {
  role: "user" | "assistant";
  text: string;
  name: string;
  ts: number;
  self?: boolean;
};

type Wire = {
  v?: number;
  kind?: string;
  id?: string;
  from?: string;
  to?: string;
  name?: string;
  role?: string;
  text?: string;
  ts?: number;
  exp?: number;
  final?: boolean;
  items?: unknown[];
};

const RELAY = "https://ntfy.sh";

function parseId(raw: string): { id: string; expiresAt: number } | null {
  const s = String(raw || "").trim().toLowerCase();
  const m = /^([0-9a-z]{9})([0-9a-z]{16})$/.exec(s);
  if (!m) return null;
  const expiresAt = parseInt(m[1], 36);
  if (!Number.isFinite(expiresAt) || expiresAt <= 0) return null;
  return { id: s, expiresAt };
}

function cleanText(value: unknown, max = 2000): string {
  return String(value ?? "")
    .replace(/\r\n?/g, "\n")
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, "")
    .trim()
    .slice(0, max);
}

function clipUtf8(value: string, maxBytes: number): string {
  const s = String(value ?? "");
  try {
    const enc = new TextEncoder();
    if (enc.encode(s).length <= maxBytes) return s;
    let out = "",
      bytes = 0;
    for (const ch of s) {
      const b = enc.encode(ch).length;
      if (bytes + b > maxBytes) break;
      out += ch;
      bytes += b;
    }
    return out.trimEnd();
  } catch {
    return s.slice(0, maxBytes);
  }
}

function hostIdFor(id: string): string {
  const s = `auracode-cowork-host:${String(id || "").trim().toLowerCase()}`;
  let h = 2166136261 >>> 0;
  for (const ch of s) {
    h ^= ch.codePointAt(0) || 0;
    h = Math.imul(h, 16777619) >>> 0;
  }
  return "h" + h.toString(36).padStart(7, "0");
}

function cleanName(value: unknown): string {
  const s = String(value ?? "")
    .replace(/[\x00-\x1f\x7f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 24);
  return s || "Invité";
}

function randomId(len: number): string {
  const alphabet = "0123456789abcdefghijklmnopqrstuvwxyz";
  let out = "";
  try {
    const bytes = new Uint8Array(len);
    window.crypto.getRandomValues(bytes);
    for (let i = 0; i < len; i++) out += alphabet[bytes[i] % 36];
  } catch {
    for (let i = 0; i < len; i++) out += alphabet[Math.floor(Math.random() * 36)];
  }
  return out;
}

function clock(ts: number): string {
  try {
    return new Date(ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  } catch {
    return "";
  }
}

function formatLeft(ms: number): string {
  const left = Math.max(0, Math.floor(ms / 1000));
  const mm = String(Math.floor(left / 60)).padStart(2, "0");
  const ss = String(left % 60).padStart(2, "0");
  return `${mm}:${ss}`;
}

export default function CoworkLinkPage() {
  const [status, setStatus] = useState<"loading" | "ready" | "expired" | "invalid" | "ended">("loading");
  const [conn, setConn] = useState<"connecting" | "online" | "offline">("connecting");
  const [messages, setMessages] = useState<ChatItem[]>([]);
  const [input, setInput] = useState("");
  const [expiresAt, setExpiresAt] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [sending, setSending] = useState(false);
  const selfIdRef = useRef("");
  const hostIdRef = useRef("");
  const idRef = useRef("");
  const expRef = useRef(0);
  const seenRef = useRef<Set<string>>(new Set());
  const esRef = useRef<EventSource | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  const itemKey = (it: ChatItem) => `${it.role}|${it.name}|${it.ts}|${it.text.slice(0, 100)}`;

  const appendItem = (it: ChatItem) => {
    if (!it.text) return;
    const key = itemKey(it);
    if (seenRef.current.has(key)) return;
    seenRef.current.add(key);
    setMessages((prev) => [...prev.slice(-199), it]);
  };

  const publish = async (obj: Record<string, unknown>): Promise<boolean> => {
    const roomId = idRef.current;
    const exp = expRef.current;
    if (!roomId || !exp || Date.now() >= exp) return false;
    const payload = {
      v: 1,
      id: "m" + randomId(10),
      from: selfIdRef.current || "web",
      name: "Invité web",
      ts: Date.now(),
      exp,
      ...obj,
    };
    try {
      if (new TextEncoder().encode(JSON.stringify(payload)).length > 3900) return false;
      const res = await fetch(`${RELAY}/auracode-cowork-${roomId}`, {
        method: "POST",
        headers: { "Content-Type": "text/plain; charset=utf-8", "Cache": "no" },
        body: JSON.stringify(payload),
      });
      return res.ok;
    } catch {
      return false;
    }
  };

  useEffect(() => {
    document.title = "Cowork AuraCode — VTH AI";
    const params = new URLSearchParams(window.location.search);
    const parsed = parseId(params.get("id") || "");
    selfIdRef.current = "w" + randomId(12);
    if (!parsed) {
      setStatus("invalid");
      return;
    }
    idRef.current = parsed.id;
    hostIdRef.current = hostIdFor(parsed.id);
    expRef.current = parsed.expiresAt;
    setExpiresAt(parsed.expiresAt);
    if (parsed.expiresAt <= Date.now()) {
      setStatus("expired");
      return;
    }
    setStatus("ready");
    const topicUrl = `${RELAY}/auracode-cowork-${parsed.id}`;
    const es = new EventSource(`${topicUrl}/sse`);
    esRef.current = es;
    const sendJoin = () => {
      void publish({ kind: "join", name: "Invité web" });
    };
    es.onopen = () => {
      setConn("online");
      sendJoin();
    };
    es.onerror = () => {
      if (Date.now() < expRef.current) setConn("offline");
    };
    es.onmessage = (ev) => {
      let env: { event?: string; message?: string };
      try {
        env = JSON.parse(String(ev.data || ""));
      } catch {
        return;
      }
      if (!env || env.event !== "message" || typeof env.message !== "string") return;
      let msg: Wire;
      try {
        msg = JSON.parse(env.message) as Wire;
      } catch {
        return;
      }
      if (!msg || msg.v !== 1 || typeof msg.exp !== "number" || msg.exp !== expRef.current) return;
      if (msg.exp <= Date.now()) return;
      const from = String(msg.from || "").replace(/[^a-zA-Z0-9_-]/g, "");
      if (!from) return;
      const kind = String(msg.kind || "");
      if (kind === "chat") {
        if (from === selfIdRef.current) return;
        const role = msg.role === "assistant" ? "assistant" : msg.role === "user" ? "user" : "";
        if (role === "assistant" && from !== hostIdRef.current) return;
        const text = cleanText(msg.text);
        if (!role || !text) return;
        appendItem({
          role,
          text,
          name: role === "assistant" ? "Aura" : cleanName(msg.name),
          ts: Number(msg.ts) || Date.now(),
          self: false,
        });
      } else if (kind === "history" && from === hostIdRef.current && msg.to === selfIdRef.current) {
        const items = Array.isArray(msg.items) ? msg.items : [];
        for (const raw of items) {
          if (!raw || typeof raw !== "object") continue;
          const it = raw as Wire;
          const role = it.role === "assistant" ? "assistant" : "user";
          const text = cleanText(it.text);
          if (!text) continue;
          appendItem({
            role,
            text,
            name: role === "assistant" ? "Aura" : cleanName(it.name),
            ts: Number(it.ts) || Date.now(),
            self: false,
          });
        }
      } else if (kind === "bye" && msg.final && from === hostIdRef.current) {
        setStatus("ended");
        setConn("offline");
        es.close();
      }
    };
    return () => {
      es.close();
      esRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!expiresAt) return;
    const tick = () => {
      const n = Date.now();
      setNow(n);
      if (n >= expiresAt) {
        setStatus((s) => (s === "ready" ? "expired" : s));
        setConn("offline");
        if (esRef.current) {
          esRef.current.close();
          esRef.current = null;
        }
      }
    };
    tick();
    const iv = window.setInterval(tick, 1000);
    return () => window.clearInterval(iv);
  }, [expiresAt]);

  useEffect(() => {
    try {
      endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    } catch {
      /* ignore */
    }
  }, [messages]);

  const left = useMemo(() => formatLeft(expiresAt - now), [expiresAt, now]);
  const active = status === "ready" && now < expiresAt;

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const text = clipUtf8(cleanText(input, 800), 2400);
    if (!text || !active || sending) return;
    const ts = Date.now();
    setSending(true);
    setInput("");
    appendItem({ role: "user", text, name: "Invité web", ts, self: true });
    const ok = await publish({ kind: "chat", role: "user", text, ts, name: "Invité web" });
    if (!ok) setConn("offline");
    setSending(false);
    if (ok) setConn("online");
  };

  const dotClass =
    conn === "online" ? "bg-[#4a7c59]" : conn === "connecting" ? "bg-[#e09a3c]" : "bg-[#b56a55]";
  const connLabel = !active
    ? status === "expired"
      ? "Lien expiré"
      : status === "ended"
        ? "Session terminée"
        : "Inactif"
    : conn === "online"
      ? "Connecté"
      : conn === "connecting"
        ? "Connexion…"
        : "Reconnexion…";

  return (
    <div className="min-h-screen bg-[#f5f2eb] text-[#1f1e1d]">
      <header className="sticky top-0 z-50 border-b border-[#1f1e1d]/10 bg-[#f5f2eb]/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <a href="/" className="font-serif text-xl font-semibold tracking-tight">
            VTH AI
          </a>
          <nav className="hidden items-center gap-8 text-[13px] font-medium text-[#5f5752] md:flex">
            <a href="/auracode" className="transition hover:text-[#1f1e1d]">
              AuraCode
            </a>
            <a href="/auracode/skills" className="transition hover:text-[#1f1e1d]">
              Plugins
            </a>
            <a href="/store" className="transition hover:text-[#1f1e1d]">
              Tarifs
            </a>
          </nav>
          <div className="flex items-center gap-3">
            <a
              href="/login"
              className="rounded-full bg-[#c15f3c] px-4 py-2 text-xs font-medium text-white transition hover:bg-[#a94e2f]"
            >
              Se connecter
            </a>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-6 py-12 sm:py-16">
        <p className="inline-flex items-center gap-2 font-mono text-xs font-medium uppercase tracking-[0.25em] text-[#8a7f78]">
          <span className={`inline-block h-2 w-2 rounded-full ${dotClass}`} />
          AuraCode — Cowork
        </p>
        <h1 className="mt-4 font-serif text-4xl font-normal leading-[1.1] tracking-tight sm:text-5xl">
          Chat partagé{" "}
          <span
            className="font-semibold"
            style={{
              backgroundImage: "linear-gradient(100deg, #c15f3c 20%, #e09a3c 50%, #4a7c59 80%)",
              WebkitBackgroundClip: "text",
              backgroundClip: "text",
              color: "transparent",
            }}
          >
            Cowork
          </span>
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-[#5f5752] sm:text-base">
          Ce lien relie ton navigateur au PC qui héberge la session AuraCode. Les messages sont partagés avec l&apos;autre
          PC et Aura répond depuis le PC hôte. Le lien expire après 15 minutes maximum.
        </p>

        <div className="mt-8 flex flex-col gap-3 rounded-3xl border border-[#1f1e1d]/10 bg-[#fbf9f4] p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
          <div className="flex items-center gap-3">
            <span className={`inline-block h-2.5 w-2.5 rounded-full ${dotClass}`} aria-hidden="true" />
            <div>
              <p className="text-sm font-medium">{connLabel}</p>
              <p className="font-mono text-[11px] text-[#8a7f78]">
                {idRef.current ? `Salon ${idRef.current.slice(0, 8)}…` : "Lien Cowork"}
              </p>
            </div>
          </div>
          {status === "ready" && (
            <div className="flex items-center gap-3 text-sm">
              <span className="text-[#5f5752]">Expire dans</span>
              <span className="rounded-full bg-[#1f1e1d] px-4 py-1.5 font-mono text-xs text-[#f5f2eb]">{left}</span>
            </div>
          )}
        </div>

        {!active && (
          <div className="mt-6 rounded-3xl border border-[#1f1e1d]/10 bg-[#fbf9f4] p-6 text-sm leading-relaxed text-[#5f5752]">
            {status === "loading" && "Chargement du lien Cowork…"}
            {status === "invalid" && (
              <>
                Ce lien Cowork est invalide. Demande un nouveau lien dans AuraCode avec{" "}
                <code className="rounded bg-[#1f1e1d]/5 px-1.5 py-0.5 font-mono text-[11px]">/cowork</code>.
              </>
            )}
            {status === "expired" && (
              <>Ce lien Cowork a expiré (15 minutes maximum). Demande un nouveau lien dans AuraCode avec /cowork.</>
            )}
            {status === "ended" && <>L&apos;hôte a terminé la session Cowork. Tu peux fermer cette page.</>}
          </div>
        )}

        {status === "ready" && (
          <>
            <section className="mt-6 flex h-[52vh] min-h-[320px] flex-col overflow-hidden rounded-3xl border border-[#1f1e1d]/10 bg-[#fbf9f4]">
              <div className="flex-1 space-y-4 overflow-y-auto p-5 sm:p-6">
                {messages.length === 0 && (
                  <div className="flex h-full min-h-[220px] flex-col items-center justify-center text-center text-sm text-[#8a7f78]">
                    <p className="font-serif text-xl text-[#5f5752]">Aucun message pour l&apos;instant</p>
                    <p className="mt-2">Écris un message : il apparaîtra sur l&apos;autre PC et Aura répondra ici.</p>
                  </div>
                )}
                {messages.map((m, i) => {
                  const mine = !!m.self;
                  return (
                    <div key={`${m.ts}-${i}`} className={`flex flex-col ${mine ? "items-end" : "items-start"}`}>
                      <p className="mb-1 px-1 font-mono text-[10px] uppercase tracking-[0.14em] text-[#8a7f78]">
                        {m.name} · {clock(m.ts)}
                      </p>
                      <div
                        className={
                          mine
                            ? "max-w-[88%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-[#c15f3c] px-4 py-3 text-sm leading-relaxed text-white"
                            : "max-w-[88%] whitespace-pre-wrap break-words rounded-2xl rounded-bl-md border border-[#1f1e1d]/10 bg-[#f5f2eb] px-4 py-3 text-sm leading-relaxed text-[#1f1e1d]"
                        }
                      >
                        {m.text}
                      </div>
                    </div>
                  );
                })}
                <div ref={endRef} />
              </div>
              <form onSubmit={submit} className="border-t border-[#1f1e1d]/10 bg-[#fbf9f4] p-4 sm:p-5">
                <div className="flex items-center gap-3">
                  <label className="block flex-1">
                    <span className="sr-only">Ton message Cowork</span>
                    <input
                      value={input}
                      onChange={(e) => setInput(e.target.value.slice(0, 800))}
                      placeholder={active ? "Écris ton message…" : "Lien expiré"}
                      disabled={!active || sending}
                      maxLength={800}
                      className="w-full rounded-full border border-[#1f1e1d]/15 bg-[#f5f2eb] px-5 py-3 text-sm text-[#1f1e1d] outline-none transition placeholder:text-[#8a7f78] focus:border-[#c15f3c] disabled:opacity-60"
                    />
                  </label>
                  <button
                    type="submit"
                    disabled={!active || sending || !input.trim()}
                    className="rounded-full bg-[#c15f3c] px-5 py-3 text-xs font-medium text-white transition hover:bg-[#a94e2f] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {sending ? "Envoi…" : "Envoyer"}
                  </button>
                </div>
                <p className="mt-2 text-[11px] leading-relaxed text-[#8a7f78]">
                  Lien privé à ne partager qu&apos;avec l&apos;autre participant. Aucun message n&apos;est conservé après
                  l&apos;expiration.
                </p>
              </form>
            </section>
          </>
        )}
      </main>

      <footer className="border-t border-[#1f1e1d]/10 py-12">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-6 px-6 sm:flex-row">
          <p className="text-xs text-[#8a7f78]">© 2026 VTH Group. Tous droits réservés.</p>
          <div className="flex items-center gap-6 text-xs text-[#8a7f78]">
            <a href="/auracode" className="transition hover:text-[#1f1e1d]">
              AuraCode
            </a>
            <a href="/auracode/skills" className="transition hover:text-[#1f1e1d]">
              Plugins
            </a>
            <a href="mailto:contact@vth-mc.fr" className="transition hover:text-[#1f1e1d]">
              contact@vth-mc.fr
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
