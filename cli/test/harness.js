// cli/test/harness.js — mini-harnais de tests AuraCode (zéro dépendance, Node 18+).
// Groupes, tests sync/async, assertions, délai max, nettoyage automatique,
// mocks réseau/stdout/terminal et filtrage en ligne de commande.
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const nodeAssert = require("assert");
const { inspect } = require("util");

const useColor = !!(process.stdout.isTTY && !process.env.NO_COLOR);
const paint = (code, s) => (useColor ? `\x1b[${code}m${s}\x1b[0m` : s);
const C = {
  green: (s) => paint("32", s),
  red: (s) => paint("31", s),
  dim: (s) => paint("2", s),
  bold: (s) => paint("1", s),
  cyan: (s) => paint("36", s),
};

class AssertionError extends Error {
  constructor(message) {
    super(message);
    this.name = "AssertionError";
  }
}

// Affiche le début ET la fin des longues valeurs : la partie fautive est souvent à la fin.
const show = (v) => {
  const s = typeof v === "string"
    ? JSON.stringify(v)
    : inspect(v, { depth: 3, breakLength: 90, maxArrayLength: 20, maxStringLength: 300 });
  if (s.length <= 900) return s;
  return s.slice(0, 450) + " …(" + (s.length - 900) + " caractères)… " + s.slice(-450);
};

// Réponses prêtes à l'emploi pour t.mockFetch.
const jsonResponse = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });
const textResponse = (text, status = 200) =>
  new Response(String(text), { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });

function createHarness(options = {}) {
  const opts = { filter: "", bail: false, verbose: false, list: false, timeout: 15000, ...options };
  const rootGroup = { name: "", tests: [] };
  const groups = [rootGroup];
  let active = rootGroup;

  const group = (name, define) => {
    const g = { name: String(name), tests: [] };
    groups.push(g);
    const prev = active;
    active = g;
    try { define(); } finally { active = prev; }
  };
  const test = (name, fn) => { active.tests.push({ name: String(name), fn }); };

  const fullName = (g, name) => (g.name ? g.name + " › " + name : name);
  const selected = (name) => !opts.filter || name.toLowerCase().includes(opts.filter.toLowerCase());

  // Contexte passé à chaque test : assertions + helpers avec nettoyage auto.
  const makeContext = (tmpRoot, cleanups) => {
    const checks = { n: 0 };
    return {
      checks,
      fail(msg) { throw new AssertionError(msg || "échec"); },
      ok(cond, msg) {
        checks.n++;
        if (!cond) throw new AssertionError((msg || "condition fausse") + "\n  valeur : " + show(cond));
      },
      eq(actual, expected, msg) {
        checks.n++;
        if (!Object.is(actual, expected)) {
          throw new AssertionError((msg || "valeurs différentes") + "\n  attendu : " + show(expected) + "\n  obtenu  : " + show(actual));
        }
      },
      deepEq(actual, expected, msg) {
        checks.n++;
        try { nodeAssert.deepStrictEqual(actual, expected); }
        catch {
          throw new AssertionError((msg || "objets différents") + "\n  attendu : " + show(expected) + "\n  obtenu  : " + show(actual));
        }
      },
      includes(hay, needle, msg) {
        checks.n++;
        const has = typeof hay === "string" ? hay.includes(needle) : Array.isArray(hay) && hay.includes(needle);
        if (!has) throw new AssertionError((msg || "élément absent") + "\n  cherché : " + show(needle) + "\n  dans    : " + show(hay));
      },
      match(str, re, msg) {
        checks.n++;
        if (!re.test(String(str))) {
          throw new AssertionError((msg || "motif absent") + "\n  motif  : " + String(re) + "\n  texte  : " + show(str));
        }
      },
      notMatch(str, re, msg) {
        checks.n++;
        if (re.test(String(str))) {
          throw new AssertionError((msg || "motif présent") + "\n  motif : " + String(re) + "\n  texte : " + show(str));
        }
      },
      throws(fn, expected, msg) {
        checks.n++;
        try { fn(); }
        catch (e) {
          if (expected instanceof RegExp && !expected.test(String((e && e.message) || e))) {
            throw new AssertionError((msg || "mauvaise erreur") + "\n  attendu : " + String(expected) + "\n  obtenu  : " + show(String((e && e.message) || e)));
          }
          return e;
        }
        throw new AssertionError((msg || "exception attendue") + "\n  aucune exception levée");
      },
      async rejects(promise, expected, msg) {
        checks.n++;
        try { await promise; }
        catch (e) {
          if (expected instanceof RegExp && !expected.test(String((e && e.message) || e))) {
            throw new AssertionError((msg || "mauvaise erreur") + "\n  attendu : " + String(expected) + "\n  obtenu  : " + show(String((e && e.message) || e)));
          }
          return e;
        }
        throw new AssertionError((msg || "rejet attendu") + "\n  promesse résolue");
      },
      tmpDir(prefix = "t") {
        return fs.mkdtempSync(path.join(tmpRoot, String(prefix || "t").replace(/[^\w.-]+/g, "-") + "-"));
      },
      mockFetch(handler) {
        const original = global.fetch;
        const calls = [];
        const mock = async (input, init = {}) => {
          const url = typeof input === "string" ? input : (input && input.url) || String(input);
          calls.push({ url, method: (init && init.method) || "GET", headers: (init && init.headers) || {}, body: init && init.body, init });
          if (typeof handler !== "function") throw new Error("Requête réseau inattendue : " + url);
          const res = await handler(url, init, calls);
          if (res === undefined) throw new Error("Requête réseau inattendue : " + url);
          return res;
        };
        mock.calls = calls;
        mock.restore = () => { if (global.fetch === mock) global.fetch = original; };
        global.fetch = mock;
        cleanups.push(mock.restore);
        return mock;
      },
      async captureStdout(fn) {
        const orig = process.stdout.write;
        let out = "";
        process.stdout.write = function (chunk, enc, cb) {
          out += typeof chunk === "string" ? chunk : Buffer.from(chunk).toString(typeof enc === "string" ? enc : "utf8");
          if (typeof enc === "function") enc();
          else if (typeof cb === "function") cb();
          return true;
        };
        try { await fn(); }
        finally { process.stdout.write = orig; }
        return out;
      },
      terminal(cols, rows) {
        const saved = {};
        for (const k of ["columns", "rows"]) {
          saved[k] = Object.getOwnPropertyDescriptor(process.stdout, k);
          const value = k === "columns" ? cols : rows;
          try { Object.defineProperty(process.stdout, k, { value, configurable: true, enumerable: true, writable: true }); }
          catch { try { process.stdout[k] = value; } catch { /* ignore */ } }
        }
        cleanups.push(() => {
          for (const k of ["columns", "rows"]) {
            try { if (saved[k]) Object.defineProperty(process.stdout, k, saved[k]); else delete process.stdout[k]; } catch { /* ignore */ }
          }
        });
      },
    };
  };

  async function run() {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "auracode-tests-"));
    const state = { pass: 0, fail: 0, skip: 0, checks: 0, failures: [], ms: 0 };
    const all = [];
    for (const g of groups) for (const tc of g.tests) all.push({ g, tc, name: fullName(g, tc.name) });
    const plan = all.filter((x) => selected(x.name));

    if (opts.list) {
      plan.forEach((x) => console.log(x.name));
      fs.rmSync(tmpRoot, { recursive: true, force: true });
      return state;
    }
    console.log(C.bold("AuraCode · harnais de tests") + C.dim(opts.filter ? `  (filtre : ${opts.filter})` : ""));
    const started = Date.now();
    let executed = 0;
    let stop = false;
    for (const g of groups) {
      if (stop) break;
      const groupPlan = plan.filter((x) => x.g === g);
      if (g.name && !groupPlan.length && opts.filter) continue;
      if (g.name) console.log("\n" + C.cyan("▸ " + g.name));
      for (const { g: host, tc } of groupPlan) {
        const label = fullName(host, tc.name);
        const t0 = Date.now();
        const cleanups = [];
        const ctx = makeContext(tmpRoot, cleanups);
        let error = null;
        let timer = null;
        try {
          const work = Promise.resolve().then(() => tc.fn(ctx));
          const guard = new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error("délai dépassé (" + opts.timeout + " ms)")), opts.timeout);
            if (timer.unref) timer.unref();
          });
          await Promise.race([work, guard]);
        } catch (e) { error = e; }
        finally { if (timer) clearTimeout(timer); }
        for (const cleanup of cleanups.reverse()) {
          try { await cleanup(); } catch { /* le nettoyage ne masque jamais le résultat */ }
        }
        executed++;
        state.checks += ctx.checks.n;
        const ms = Date.now() - t0;
        if (error) {
          state.fail++;
          state.failures.push({ name: label, error });
          console.log("  " + C.red("✗ " + tc.name) + C.dim(" (" + ms + " ms)"));
          String((error && error.message) || error).split("\n").forEach((l) => console.log("      " + C.red(l)));
          if (opts.verbose && error && error.stack) console.log(C.dim(error.stack.split("\n").slice(1, 5).join("\n")));
          if (opts.bail) { stop = true; break; }
        } else {
          state.pass++;
          console.log("  " + C.green("✓ " + tc.name) + C.dim(" (" + ms + " ms)"));
        }
      }
    }
    state.skip = all.length - executed;
    state.ms = Date.now() - started;
    fs.rmSync(tmpRoot, { recursive: true, force: true });
    const parts = [state.pass + " test(s) réussi(s)", state.fail + " échec(s)"];
    if (state.skip) parts.push(state.skip + " ignoré(s)");
    parts.push(state.checks + " vérification(s)", state.ms + " ms");
    console.log("\n" + (state.fail ? C.red(parts.join(", ")) : C.green(parts.join(", "))));
    if (state.fail) {
      console.log(C.red("Tests en échec :"));
      state.failures.forEach((f) => console.log("  - " + f.name));
    }
    process.exitCode = state.fail ? 1 : 0;
    return state;
  }

  return { group, test, run, opts };
}

module.exports = { createHarness, jsonResponse, textResponse, AssertionError };
