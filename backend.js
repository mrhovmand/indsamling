/* Indsamling – lager og forbindelse
 *
 * To udgaver bag samme funktioner (B.*):
 *   1. Supabase: bruges når config.js har url + key. Flere kan lægge op, administrator ser alt.
 *   2. Prøve:    uden config.js gemmes alt kun i browseren på denne enhed. God til at se og prøve appen.
 *
 * Der ligger ingen hemmelige nøgler her. config.js må kun indeholde projektets URL og den
 * offentlige nøgle (publishable / anon). Adgangskoder og projektkoder skrives i appen.
 */
"use strict";
const CFG = window.INDSAMLING_CONFIG || {};
const DEMO = !(CFG.url && CFG.key);
const BUCKET = "indsamling";
const MAX_FIL = 50 * 1024 * 1024;

const nytId = () => (crypto.randomUUID ? crypto.randomUUID()
  : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) => (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16)));
const lsGet = (k, def) => { try { const v = localStorage.getItem(k); return v == null ? def : JSON.parse(v); } catch { return def; } };
const lsSet = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch { /* privat browsing */ } };

/* ---------- Lokal database (IndexedDB), med nødløsning i hukommelsen ---------- */
const STORES = ["kv", "koe", "demofiler"];
let _db = null, _mem = null;
function idb() {
  if (_db) return _db;
  _db = new Promise((res) => {
    const fald = () => { _mem = Object.fromEntries(STORES.map((s) => [s, new Map()])); res(null); };
    try {
      const rq = indexedDB.open("indsamling", 1);
      rq.onupgradeneeded = () => { const d = rq.result; for (const s of STORES) if (!d.objectStoreNames.contains(s)) d.createObjectStore(s); };
      rq.onsuccess = () => res(rq.result);
      rq.onerror = rq.onblocked = fald;
    } catch { fald(); }
  });
  return _db;
}
async function dbOp(store, mode, fn, memFn) {
  const d = await idb();
  if (!d) return memFn(_mem[store]);
  return new Promise((res, rej) => {
    const t = d.transaction(store, mode); const r = fn(t.objectStore(store));
    t.oncomplete = () => res(r ? r.result : undefined); t.onerror = t.onabort = () => rej(t.error || new Error("Lokal database fejlede"));
  });
}
const dbGet = (s, k) => dbOp(s, "readonly", (o) => o.get(k), (m) => m.get(k));
const dbPut = (s, k, v) => dbOp(s, "readwrite", (o) => o.put(v, k), (m) => { m.set(k, v); });
const dbDel = (s, k) => dbOp(s, "readwrite", (o) => o.delete(k), (m) => { m.delete(k); });
const dbAll = (s) => dbOp(s, "readonly", (o) => o.getAll(), (m) => [...m.values()]);
const kvGet = async (k, def) => { const v = await dbGet("kv", k); return v === undefined ? def : v; };
const kvSet = (k, v) => dbPut("kv", k, v);

/* ---------- Supabase: login og kald ---------- */
let SES = lsGet("ind_ses", null); // { access_token, refresh_token, expires_at, admin }
const gemSes = () => lsSet("ind_ses", SES);
class NetFejl extends Error { }
async function hentNet(url, opts) {
  try { return await fetch(url, opts); } catch { throw new NetFejl("Ingen forbindelse"); }
}
async function authKald(path, body) {
  const r = await hentNet(CFG.url + "/auth/v1/" + path, { method: "POST", headers: { apikey: CFG.key, "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(j.error_description || j.msg || j.message || `Fejl ${r.status}`); e.status = r.status; e.kode = j.error_code || j.code; throw e; }
  return { access_token: j.access_token, refresh_token: j.refresh_token, expires_at: j.expires_at || Math.floor(Date.now() / 1000) + (j.expires_in || 3600) };
}
async function sikrToken() {
  if (!SES) throw new Error("Ikke logget ind");
  if (SES.expires_at - 60 > Date.now() / 1000) return;
  try { const n = await authKald("token?grant_type=refresh_token", { refresh_token: SES.refresh_token }); SES = { ...n, admin: SES.admin }; gemSes(); }
  catch (e) { if (e.status === 400 || e.status === 401) { SES = null; gemSes(); throw new Error("Ingen adgang"); } throw e; }
}
async function api(path, opts = {}, igen = true) {
  await sikrToken();
  const r = await hentNet(CFG.url + path, { ...opts, headers: { apikey: CFG.key, Authorization: "Bearer " + SES.access_token, ...(opts.headers || {}) } });
  if (r.status === 401 && igen) { SES.expires_at = 0; return api(path, opts, false); }
  if (!r.ok) {
    const t = await r.text().catch(() => ""); let m = t.slice(0, 160);
    try { const j = JSON.parse(t); m = j.message || j.error || m; } catch { /* ikke json */ }
    const e = new Error(m || `Server ${r.status}`); e.status = r.status; throw e;
  }
  return r;
}
async function rpc(fn, args) {
  const r = await api("/rest/v1/rpc/" + fn, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(args || {}) });
  const t = await r.text(); return t ? JSON.parse(t) : null;
}
const stiUrl = (sti) => sti.split("/").map(encodeURIComponent).join("/");

/* ---------- Prøve-udgave: alt i browseren ---------- */
const demoHent = () => kvGet("demo", { projekter: {} });
const demoGem = (d) => kvSet("demo", d);
const demoToken = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");

/* ---------- Fælles funktioner ---------- */
const B = {
  demo: DEMO,
  erAdmin: () => (DEMO ? !!lsGet("ind_demo_admin", false) : !!(SES && SES.admin)),
  mine: () => lsGet("ind_mine", []),
  husk(p) { const m = B.mine().filter((x) => x.id !== p.id); m.unshift({ id: p.id, navn: p.navn, token: p.token || "" }); lsSet("ind_mine", m); },
  glem(id) { lsSet("ind_mine", B.mine().filter((x) => x.id !== id)); },

  async adminLogin(email, kode) {
    if (DEMO) { lsSet("ind_demo_admin", true); return; }
    const s = await authKald("token?grant_type=password", { email, password: kode });
    SES = { ...s, admin: false }; gemSes();
    const ok = await rpc("ind_er_admin");
    if (!ok) { SES = null; gemSes(); throw new Error("Den bruger er ikke administrator."); }
    SES.admin = true; gemSes(); lsSet("ind_mine", []);
  },
  async adminLogud() {
    if (DEMO) { lsSet("ind_demo_admin", null); return; }
    SES = null; gemSes();
  },
  async adminListe() {
    if (DEMO) {
      const d = await demoHent(); const filer = await dbAll("demofiler");
      return Object.values(d.projekter).sort((a, b) => (a.oprettet < b.oprettet ? 1 : -1)).map((p) => {
        const antal = {}; for (const f of filer) if (f.projekt_id === p.id) antal[f.kategori] = (antal[f.kategori] || 0) + 1;
        return { id: p.id, navn: p.navn, token: p.token, info: p.info, oprettet: p.oprettet, kategorier: p.kategorier, antal, medlemmer: p.medlemmer || [] };
      });
    }
    return rpc("ind_admin_liste");
  },
  async opretProjekt(navn, kode) {
    if (DEMO) {
      if (!navn.trim()) throw new Error("Navn mangler"); if (kode.length < 4) throw new Error("Koden skal være mindst 4 tegn");
      const d = await demoHent(); const p = { id: nytId(), navn: navn.trim(), token: demoToken(), kode, info: {}, kategorier: {}, medlemmer: [], oprettet: new Date().toISOString() };
      d.projekter[p.id] = p; await demoGem(d); return { id: p.id, navn: p.navn, token: p.token };
    }
    return rpc("ind_opret_projekt", { p_navn: navn, p_kode: kode });
  },
  async skiftKode(id, kode) {
    if (DEMO) { if (kode.length < 4) throw new Error("Koden skal være mindst 4 tegn"); const d = await demoHent(); d.projekter[id].kode = kode; await demoGem(d); B.glem(id); return; }
    await rpc("ind_skift_kode", { p_id: id, p_kode: kode });
  },
  async sletProjekt(id) {
    if (DEMO) {
      for (const f of await dbAll("demofiler")) if (f.projekt_id === id) await dbDel("demofiler", f.id);
      const d = await demoHent(); delete d.projekter[id]; await demoGem(d); B.glem(id); return;
    }
    const p = await rpc("ind_hent", { p_id: id });
    const stier = p.filer.map((f) => f.sti);
    for (let i = 0; i < stier.length; i += 100) {
      await api(`/storage/v1/object/${BUCKET}`, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prefixes: stier.slice(i, i + 100) }) });
    }
    await rpc("ind_slet_projekt", { p_id: id });
  },

  /** Åbn et projekt med link + kode. Svar: { ok, id, navn } eller { ok:false, fejl } */
  async tilslut(token, kode, navn) {
    if (DEMO) {
      const d = await demoHent(); const p = Object.values(d.projekter).find((x) => x.token === token);
      if (!p || p.kode !== kode) return { ok: false, fejl: "forkert" };
      if (navn && !(p.medlemmer || []).includes(navn)) { p.medlemmer = [...(p.medlemmer || []), navn]; await demoGem(d); }
      lsSet("ind_demo_navn", navn || "");
      return { ok: true, id: p.id, navn: p.navn };
    }
    if (!SES) {
      try { SES = { ...(await authKald("signup", { data: {}, gotrue_meta_security: {} })), admin: false }; gemSes(); }
      catch (e) { if (e instanceof NetFejl) throw e; throw new Error("Kunne ikke oprette forbindelse til projektet (" + e.message + ")"); }
    }
    return rpc("ind_tilslut", { p_token: token, p_kode: kode, p_navn: navn });
  },
  /** Administrator: find projektet bag et link uden kode */
  async findVedToken(token) {
    const l = await B.adminListe(); return l.find((p) => p.token === token) || null;
  },

  async hent(id) {
    if (DEMO) {
      const d = await demoHent(); const p = d.projekter[id]; if (!p) throw new Error("Ingen adgang");
      const filer = (await dbAll("demofiler")).filter((f) => f.projekt_id === id).sort((a, b) => (a.oprettet < b.oprettet ? -1 : 1)).map(({ blob, ...r }) => r);
      return { id: p.id, navn: p.navn, info: p.info || {}, kategorier: p.kategorier || {}, filer };
    }
    return rpc("ind_hent", { p_id: id });
  },
  async gemInfo(id, info) {
    if (DEMO) { const d = await demoHent(); d.projekter[id].info = info; await demoGem(d); return; }
    await rpc("ind_gem_info", { p_id: id, p_info: info });
  },
  async gemKategori(id, kat, note, findesIkke) {
    if (DEMO) { const d = await demoHent(); d.projekter[id].kategorier[kat] = { note, findes_ikke: findesIkke }; await demoGem(d); return; }
    await rpc("ind_gem_kategori", { p_id: id, p_kategori: kat, p_note: note, p_findes_ikke: findesIkke });
  },
  /** fil: { id, projekt_id, kategori, navn, type, stoerrelse, sti, oprettet } */
  async tilfoejFil(fil, blob) {
    if (DEMO) {
      await dbPut("demofiler", fil.id, { ...fil, blob, uploadet_af: B.erAdmin() ? "Administrator" : lsGet("ind_demo_navn", "") });
      return;
    }
    try {
      await api(`/storage/v1/object/${BUCKET}/${stiUrl(fil.sti)}`, { method: "POST", headers: { "Content-Type": fil.type || "application/octet-stream" }, body: blob });
    } catch (e) {
      // Findes filen allerede, blev den sendt i et tidligere forsøg – så mangler kun registreringen
      if (!(e.status === 409 || e.status === 400 && /exist|duplicate/i.test(e.message))) throw e;
    }
    await rpc("ind_tilfoej_fil", { p_fil: fil.id, p_projekt: fil.projekt_id, p_kategori: fil.kategori, p_navn: fil.navn, p_sti: fil.sti, p_stoerrelse: fil.stoerrelse, p_type: fil.type || "" });
  },
  async sletFil(fil) {
    if (DEMO) { await dbDel("demofiler", fil.id); return; }
    await api(`/storage/v1/object/${BUCKET}/${stiUrl(fil.sti)}`, { method: "DELETE" }).catch((e) => { if (e instanceof NetFejl) throw e; });
    await rpc("ind_slet_fil", { p_fil: fil.id });
  },
  async filBlob(fil) {
    if (DEMO) { const f = await dbGet("demofiler", fil.id); if (!f) throw new Error("Filen findes ikke"); return f.blob; }
    const r = await api(`/storage/v1/object/authenticated/${BUCKET}/${stiUrl(fil.sti)}`);
    return r.blob();
  },
};
