"use client";

import { useEffect, useMemo, useState } from "react";

type Plugin = {
  id: string;
  name: string;
  desc?: string;
  category?: string;
  icon?: string;
  author?: string;
  version?: string;
  url?: string;
};

const CATALOG_URL = "/auracode/skills/catalog.json";
const CATALOG_FALLBACK =
  "https://raw.githubusercontent.com/Grungyyt/auracode/main/site/ia-vthgroup/public/auracode/skills/catalog.json";

function cleanId(value: unknown): string {
  const s = String(value ?? "").trim().toLowerCase();
  return /^[a-z0-9][a-z0-9_-]{0,39}$/.test(s) ? s : "";
}

function parseCatalog(data: unknown, base: string): Plugin[] {
  const raw: unknown[] = Array.isArray(data)
    ? data
    : data && typeof data === "object" && Array.isArray((data as { plugins?: unknown }).plugins)
      ? ((data as { plugins: unknown[] }).plugins)
      : [];
  const out: Plugin[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const e = item as Record<string, unknown>;
    let id = cleanId(e.id);
    if (!id) {
      const file = String(e.file || "").split(/[\\/]/).pop() || "";
      id = cleanId(file.replace(/\.(md|markdown)$/i, ""));
    }
    if (!id || seen.has(id)) continue;
    let url = "";
    try {
      const u = new URL(String(e.url || e.file || `${id}.md`), base);
      if (u.protocol !== "https:" && u.protocol !== "http:") continue;
      url = u.toString();
    } catch {
      continue;
    }
    seen.add(id);
    out.push({
      id,
      name: String(e.name || id).trim().slice(0, 60) || id,
      desc: String(e.desc || "").trim().slice(0, 200),
      category: String(e.category || "").trim().slice(0, 24),
      icon: String(e.icon || "🧩").trim().slice(0, 8),
      author: String(e.author || "VTH Group").trim().slice(0, 40),
      version: String(e.version ?? "").trim().slice(0, 16),
      url,
    });
  }
  return out;
}

export default function SkillsPage() {
  const [plugins, setPlugins] = useState<Plugin[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("Tous");
  const [copied, setCopied] = useState("");

  useEffect(() => {
    document.title = "Plugins AuraCode — VTH AI";
    let alive = true;
    const load = async () => {
      for (const src of [CATALOG_URL, CATALOG_FALLBACK]) {
        try {
          const res = await fetch(src, { cache: "no-store" });
          if (!res.ok) continue;
          const data: unknown = await res.json();
          const absolute = new URL(src, window.location.origin).toString();
          const list = parseCatalog(data, absolute);
          if (list.length) {
            if (alive) {
              setPlugins(list);
              setStatus("ready");
            }
            return;
          }
        } catch {
          /* essaie la source suivante */
        }
      }
      if (alive) setStatus("error");
    };
    void load();
    return () => {
      alive = false;
    };
  }, []);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const p of plugins) if (p.category) set.add(p.category);
    return ["Tous", ...Array.from(set)];
  }, [plugins]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return plugins.filter((p) => {
      if (category !== "Tous" && p.category !== category) return false;
      if (!q) return true;
      return `${p.id} ${p.name} ${p.desc || ""} ${p.category || ""}`.toLowerCase().includes(q);
    });
  }, [plugins, query, category]);

  const copy = async (id: string) => {
    const cmd = `/skills install ${id}`;
    try {
      await navigator.clipboard.writeText(cmd);
      setCopied(id);
      window.setTimeout(() => setCopied((c) => (c === id ? "" : c)), 2200);
    } catch {
      setCopied("");
    }
  };

  return (
    <div className="min-h-screen bg-[#f5f2eb] text-[#1f1e1d]">
      <header className="sticky top-0 z-50 border-b border-[#1f1e1d]/10 bg-[#f5f2eb]/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <a href="/" className="font-serif text-xl font-semibold tracking-tight">
            VTH AI
          </a>
          <nav className="hidden items-center gap-8 text-[13px] font-medium text-[#5f5752] md:flex">
            <a href="/#modeles" className="transition hover:text-[#1f1e1d]">
              Produits
            </a>
            <a href="/auracode" className="transition hover:text-[#1f1e1d]">
              AuraCode
            </a>
            <a href="/auracode/skills" className="text-[#1f1e1d]">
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

      <main>
        <section className="relative mx-auto max-w-6xl overflow-hidden px-6 pb-12 pt-20 text-center sm:pt-24">
          <p className="inline-flex items-center gap-2 font-mono text-xs font-medium uppercase tracking-[0.25em] text-[#8a7f78]">
            <span className="inline-block h-2 w-2 rounded-full bg-[#4a7c59]" />
            AuraCode — Plugins
          </p>
          <h1 className="mx-auto mt-6 max-w-4xl font-serif text-5xl font-normal leading-[1.1] tracking-tight sm:text-7xl">
            Des plugins pour{" "}
            <span
              className="font-semibold"
              style={{
                backgroundImage: "linear-gradient(100deg, #c15f3c 20%, #e09a3c 50%, #4a7c59 80%)",
                WebkitBackgroundClip: "text",
                backgroundClip: "text",
                color: "transparent",
              }}
            >
              ton Aura
            </span>
            .
          </h1>
          <p className="mx-auto mt-6 max-w-2xl text-base leading-relaxed text-[#5f5752] sm:text-lg">
            Chaque plugin donne à Aura une méthode de travail pour un domaine. Installe-les et active-les en une commande
            dans AuraCode.
          </p>

          <div className="mx-auto mt-10 grid max-w-4xl gap-5 rounded-3xl border border-[#1f1e1d]/10 bg-[#fbf9f4] p-6 text-left sm:grid-cols-3 sm:p-8">
            <div>
              <span className="font-mono text-xs font-medium tracking-[0.2em] text-[#c15f3c]">01</span>
              <p className="mt-2 font-medium">Ouvre AuraCode</p>
              <p className="mt-1 text-sm leading-relaxed text-[#5f5752]">
                Dans ton terminal, lance <code className="rounded bg-[#1f1e1d]/5 px-1.5 py-0.5 font-mono text-[11px]">auracode</code>.
              </p>
            </div>
            <div>
              <span className="font-mono text-xs font-medium tracking-[0.2em] text-[#c15f3c]">02</span>
              <p className="mt-2 font-medium">Tape /skills</p>
              <p className="mt-1 text-sm leading-relaxed text-[#5f5752]">
                Choisis « Installer un plugin », ou colle la commande d’un plugin ci-dessous.
              </p>
            </div>
            <div>
              <span className="font-mono text-xs font-medium tracking-[0.2em] text-[#c15f3c]">03</span>
              <p className="mt-2 font-medium">Active ou coupe</p>
              <p className="mt-1 text-sm leading-relaxed text-[#5f5752]">
                Dans <code className="rounded bg-[#1f1e1d]/5 px-1.5 py-0.5 font-mono text-[11px]">/skills</code>, sélectionne un
                plugin pour l’activer ou le désactiver à tout moment.
              </p>
            </div>
          </div>

          <div className="mx-auto mt-6 max-w-4xl rounded-3xl border border-[#1f1e1d]/10 bg-[#fbf9f4] p-6 text-left sm:p-8">
            <p className="font-serif text-xl font-semibold tracking-tight">Créer ton propre plugin</p>
            <p className="mt-2 text-sm leading-relaxed text-[#5f5752]">
              Un simple fichier <code className="rounded bg-[#1f1e1d]/5 px-1.5 py-0.5 font-mono text-[11px]">.md</code> suffit :
              un titre <code className="rounded bg-[#1f1e1d]/5 px-1.5 py-0.5 font-mono text-[11px]"># Nom</code>, une ligne{" "}
              <code className="rounded bg-[#1f1e1d]/5 px-1.5 py-0.5 font-mono text-[11px]">&gt; Description</code>, puis tes
              consignes. Dans AuraCode :
            </p>
            <ul className="mt-4 space-y-2 text-sm leading-relaxed text-[#5f5752]">
              <li>
                <code className="rounded bg-[#1f1e1d] px-2 py-1 font-mono text-[11px] text-[#f5f2eb]">/skills import mon-plugin.md</code>{" "}
                pour un fichier de ton PC (ou glisse le fichier dans le terminal).
              </li>
              <li>
                <code className="rounded bg-[#1f1e1d] px-2 py-1 font-mono text-[11px] text-[#f5f2eb]">/skills install https://exemple.com/mon-plugin.md</code>{" "}
                pour un lien direct.
              </li>
            </ul>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-6 pb-24">
          <div className="flex flex-col gap-4 border-b border-[#1f1e1d]/10 pb-6 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 className="font-serif text-2xl font-semibold tracking-tight sm:text-3xl">Catalogue</h2>
              <p className="mt-1 text-sm text-[#5f5752]">
                {status === "ready"
                  ? `${plugins.length} plugin${plugins.length > 1 ? "s" : ""} disponible${plugins.length > 1 ? "s" : ""}`
                  : status === "loading"
                    ? "Chargement du catalogue…"
                    : "Catalogue indisponible"}
              </p>
            </div>
            <label className="block w-full sm:w-72">
              <span className="sr-only">Chercher un plugin</span>
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Chercher un plugin…"
                className="w-full rounded-full border border-[#1f1e1d]/15 bg-[#fbf9f4] px-5 py-2.5 text-sm text-[#1f1e1d] outline-none transition placeholder:text-[#8a7f78] focus:border-[#c15f3c]"
              />
            </label>
          </div>

          {status === "ready" && categories.length > 1 && (
            <div className="mt-5 flex flex-wrap gap-2">
              {categories.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCategory(c)}
                  aria-pressed={category === c}
                  className={
                    category === c
                      ? "rounded-full bg-[#1f1e1d] px-4 py-1.5 text-xs font-medium text-[#f5f2eb]"
                      : "rounded-full border border-[#1f1e1d]/15 px-4 py-1.5 text-xs font-medium text-[#5f5752] transition hover:border-[#c15f3c]/50 hover:text-[#1f1e1d]"
                  }
                >
                  {c}
                </button>
              ))}
            </div>
          )}

          {status === "loading" && (
            <p className="mt-10 text-sm text-[#8a7f78]">Chargement des plugins…</p>
          )}

          {status === "error" && (
            <div className="mt-10 rounded-3xl border border-[#1f1e1d]/10 bg-[#fbf9f4] p-6 text-sm leading-relaxed text-[#5f5752]">
              Le catalogue ne répond pas pour l’instant. Réessaie dans quelques secondes, ou installe un plugin directement
              dans AuraCode avec <code className="rounded bg-[#1f1e1d]/5 px-1.5 py-0.5 font-mono text-xs">/skills</code>.
            </div>
          )}

          {status === "ready" && shown.length === 0 && (
            <p className="mt-10 text-sm text-[#8a7f78]">Aucun plugin ne correspond à ta recherche.</p>
          )}

          <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {shown.map((p) => (
              <article
                key={p.id}
                className="flex flex-col rounded-3xl border border-[#1f1e1d]/10 bg-[#fbf9f4] p-6 transition hover:-translate-y-0.5 hover:border-[#c15f3c]/40 hover:shadow-[0_18px_40px_-24px_rgba(31,30,29,0.35)]"
              >
                <div className="flex items-start justify-between gap-3">
                  <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#f5f2eb] text-2xl" aria-hidden="true">
                    {p.icon || "🧩"}
                  </span>
                  <span className="rounded-full border border-[#1f1e1d]/10 px-3 py-1 font-mono text-[10px] uppercase tracking-[0.18em] text-[#8a7f78]">
                    {p.category || "Plugin"}
                  </span>
                </div>
                <h3 className="mt-5 font-serif text-2xl font-semibold tracking-tight">{p.name}</h3>
                <p className="mt-2 flex-1 text-sm leading-relaxed text-[#5f5752]">{p.desc}</p>
                <code className="mt-5 block truncate rounded-xl bg-[#1f1e1d] px-4 py-3 font-mono text-xs text-[#f5f2eb]">
                  {`/skills install ${p.id}`}
                </code>
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => copy(p.id)}
                    className="rounded-full bg-[#c15f3c] px-4 py-2 text-xs font-medium text-white transition hover:bg-[#a94e2f]"
                    aria-label={`Copier la commande pour ${p.name}`}
                  >
                    {copied === p.id ? "Commande copiée ✓" : "Copier la commande"}
                  </button>
                  {p.url && (
                    <a
                      href={p.url}
                      target="_blank"
                      rel="noreferrer"
                      className="rounded-full border border-[#1f1e1d]/15 px-4 py-2 text-xs font-medium text-[#5f5752] transition hover:border-[#1f1e1d]/30 hover:text-[#1f1e1d]"
                    >
                      Fichier .md
                    </a>
                  )}
                </div>
                <p className="mt-4 text-[11px] text-[#8a7f78]">
                  {p.author || "VTH Group"}
                  {p.version ? ` · v${p.version}` : ""}
                </p>
              </article>
            ))}
          </div>

          <p className="mt-10 text-center text-xs leading-relaxed text-[#8a7f78]">
            Un plugin est un simple fichier texte (Markdown) enregistré dans <code>~/.auracode/skills</code>. Aucune
            exécution de code : Aura lit ses consignes à chaque réponse. Retire un plugin avec{" "}
            <code>/skills remove &lt;id&gt;</code>.
          </p>
        </section>
      </main>

      <footer className="border-t border-[#1f1e1d]/10 py-12">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-6 px-6 sm:flex-row">
          <p className="text-xs text-[#8a7f78]">© 2026 VTH Group. Tous droits réservés.</p>
          <div className="flex items-center gap-6 text-xs text-[#8a7f78]">
            <a href="/auracode" className="transition hover:text-[#1f1e1d]">
              AuraCode
            </a>
            <a href="/store" className="transition hover:text-[#1f1e1d]">
              Tarifs
            </a>
            <a href="mailto:contact@vth-mc.fr" className="transition hover:text-[#1f1e1d]">
              contact@vth-mc.fr
            </a>
            <a href="https://www.vth-mc.fr/no-ope?web=ia&noope" className="transition hover:text-[#1f1e1d]">
              Statut des services
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
