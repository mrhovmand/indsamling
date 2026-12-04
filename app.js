/* Indsamling – samler tegninger og oplysninger til en ny byggeplads-app
 *
 * Skærme: start → (administrator: projektliste → projekt) eller (link + kode → projekt → kategori)
 * Alt, man lægger op, gemmes først lokalt i en kø og sendes, når der er dækning.
 */
"use strict";
const APP_VERSION = "0.1.2";
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const erArtifact = () => !!(window.claude && typeof window.claude.use === "function");
const stoerrelse = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1).replace(".", ",") + " MB" : Math.max(1, Math.round(n / 1024)) + " kB");
const linkTil = (token) => location.href.split("#")[0] + "#p=" + token;

/* ---------- Tilstand ---------- */
let VIEW = { name: "start" };
const STACK = [];
let P = null;          // det åbne projekt: { id, navn, info, kategorier, filer }
let KOE = [];          // filer, der venter på at blive sendt (alle projekter)
let ADMIN_LISTE = [];
let SYNC = { busy: false, fejl: null };

function go(v, erstat) { gemTekst(); if (!erstat) STACK.push(VIEW); VIEW = v; render(); window.scrollTo(0, 0); }
function tilbage() { gemTekst(); VIEW = STACK.pop() || { name: "start" }; render(); }
function hjem() { gemTekst(); STACK.length = 0; VIEW = { name: B.erAdmin() ? "admin" : "start" }; render(); }

/* ---------- Små hjælpere: toast og dialog ---------- */
let toastT;
function toast(t, ms = 2600) { const e = $("#toast"); e.textContent = t; e.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => (e.hidden = true), ms); }
function dialog({ text, input, knapper }) {
  return new Promise((res) => {
    $("#dText").textContent = text;
    const inp = $("#dInput"); inp.hidden = !input; inp.value = ""; if (input) inp.placeholder = input;
    const b = $("#dBtns"); b.innerHTML = "";
    for (const k of knapper) {
      const el = document.createElement("button"); el.className = "btn " + (k.cls || ""); el.textContent = k.navn;
      el.onclick = () => { $("#dialog").hidden = true; res(k.v === "input" ? inp.value : k.v); };
      b.appendChild(el);
    }
    $("#dialog").hidden = false; if (input) setTimeout(() => inp.focus(), 50);
  });
}
const bekraeft = (text, ja) => dialog({ text, knapper: [{ navn: ja, v: true, cls: "primary" }, { navn: "Fortryd", v: false }] });

/* ---------- Status pr. kategori ---------- */
function filerI(katId) {
  const server = (P.filer || []).filter((f) => f.kategori === katId);
  const ids = new Set(server.map((f) => f.id));
  const venter = KOE.filter((f) => f.projekt_id === P.id && f.kategori === katId && !ids.has(f.id)).map((f) => ({ ...f, venter: true }));
  return [...server, ...venter];
}
function katStatus(kat, proj, antal) {
  // proj: { info, kategorier }, antal: antal filer i kategorien
  const k = (proj.kategorier || {})[kat.id] || {};
  const harTekst = !!(k.note || "").trim() || (kat.felter || []).some((f) => ((proj.info || {})[f.id] || "").trim());
  if (antal > 0) return { klar: true, tekst: antal === 1 ? "1 fil" : antal + " filer", cls: "b-ok" };
  if (kat.tekst && harTekst) return { klar: true, tekst: "Udfyldt", cls: "b-ok" };
  if (k.findes_ikke) return { klar: true, tekst: "Findes ikke", cls: "b-info" };
  if (harTekst) return { klar: false, tekst: "Kun note", cls: "b-prop" };
  return { klar: false, tekst: kat.valgfri ? "Valgfri" : "Mangler", cls: kat.valgfri ? "b-info" : "b-prop" };
}
function fremdrift(proj, antalFn) {
  const kraev = KATEGORIER.filter((k) => !k.valgfri);
  const klar = kraev.filter((k) => katStatus(k, proj, antalFn(k.id)).klar).length;
  return { klar, ialt: kraev.length };
}
const bjaelke = (f) => `<div class="bar"><div style="width:${Math.round((100 * f.klar) / f.ialt)}%"></div></div>
  <div class="barText"><b>${f.klar} af ${f.ialt}</b> kategorier er klar${f.klar === f.ialt ? " ✓" : ""}</div>`;

/* ---------- Render ---------- */
function render() {
  const v = VIEW, m = $("#main");
  const rod = v.name === "start" || (v.name === "admin" && B.erAdmin());
  $("#btnBack").hidden = rod; $("#btnHome").hidden = rod;
  let titel = "Indsamling", under = "";
  if (v.name === "start") m.innerHTML = vStart();
  else if (v.name === "login") { titel = "Administrator"; m.innerHTML = vLogin(); }
  else if (v.name === "admin") { titel = "Projekter"; under = "Administrator"; m.innerHTML = vAdmin(); }
  else if (v.name === "ny") { titel = "Nyt projekt"; m.innerHTML = vNy(); }
  else if (v.name === "adminProjekt") { const p = ADMIN_LISTE.find((x) => x.id === v.id); titel = p ? p.navn : "Projekt"; under = "Administrator"; m.innerHTML = p ? vAdminProjekt(p) : `<div class="card">Projektet findes ikke længere.</div>`; }
  else if (v.name === "kode") { titel = "Åbn projekt"; m.innerHTML = vKode(v); }
  else if (v.name === "projekt") { titel = P.navn; under = "Indsamling"; m.innerHTML = vProjekt(); }
  else if (v.name === "kategori") { const k = KAT[v.kat]; titel = k.navn; under = P.navn; m.innerHTML = vKategori(k); }
  $("#title").textContent = titel; $("#subtitle").textContent = under;
  opdaterSync();
}
const proeveBanner = () => (B.demo ? `<div class="status"><b>Prøve-udgave.</b> Alt, du lægger ind her, gemmes kun på denne enhed. Deling mellem telefoner kommer, når databasen er sat op.</div>` : "");

function vStart() {
  const mine = B.mine();
  return `${proeveBanner()}
  <div class="card"><b>Her samler vi alt det, der skal bruges til en ny byggeplads-app:</b> tegninger, lister og oplysninger om pladsen. Hver slags materiale har sin egen knap.</div>
  ${mine.length ? `<h2>Dine projekter</h2><div class="list">${mine.map((p) => `<button class="row" data-a="aabnMit" data-id="${esc(p.id)}"><div class="main"><div class="name">${esc(p.navn)}</div></div><span class="chev">›</span></button>`).join("")}</div>`
    : `<div class="status">Har du fået et link? Så åbn det – det fører dig direkte til dit projekt.</div>`}
  <h2>For den, der styrer indsamlingen</h2>
  <button class="btn" data-a="tilAdmin">Administrator</button>
  <p class="muted small center">Version ${APP_VERSION}</p>`;
}
function vLogin() {
  return `<div class="card">Log ind med den bruger, du selv har oprettet i Supabase. Adgangskoden sendes kun til Supabase.</div>
  <form data-form="login">
    <label class="lbl" for="lMail">E-mail</label><input id="lMail" type="email" autocomplete="username" autocapitalize="off" required>
    <label class="lbl" for="lKode">Adgangskode</label><input id="lKode" type="password" autocomplete="current-password" required>
    <div class="btnrow"><button class="btn primary" type="submit">Log ind</button></div>
  </form>`;
}
function vAdmin() {
  return `${proeveBanner()}
  <button class="btn primary" data-a="nyt">＋ Opret nyt projekt</button>
  <h2>Projekter</h2>
  ${ADMIN_LISTE.length ? `<div class="list">${ADMIN_LISTE.map((p) => {
    const f = fremdrift(p, (k) => p.antal[k] || 0); const n = Object.values(p.antal).reduce((s, x) => s + x, 0);
    return `<button class="row" data-a="adminProjekt" data-id="${esc(p.id)}"><div class="main"><div class="name">${esc(p.navn)}</div>
      <div class="sub">${f.klar} af ${f.ialt} klar · ${n} ${n === 1 ? "fil" : "filer"}</div><div class="bar mini"><div style="width:${Math.round((100 * f.klar) / f.ialt)}%"></div></div></div><span class="chev">›</span></button>`;
  }).join("")}</div>` : `<div class="status">Der er ingen projekter endnu. Tryk på knappen ovenfor for at oprette det første.</div>`}
  <div class="btnrow" style="margin-top:28px"><button class="btn small" data-a="opdaterAdmin">Opdater</button><button class="btn small" data-a="logud">Log ud</button></div>`;
}
function vNy() {
  return `<form data-form="ny">
    <label class="lbl" for="nNavn">Pladsens navn</label><input id="nNavn" type="text" placeholder="fx Havnevej etape 1" required maxlength="80">
    <label class="lbl" for="nKode">Kode til projektet</label><input id="nKode" type="text" autocapitalize="off" autocomplete="off" spellcheck="false" required minlength="4" maxlength="60">
    <p class="muted small">Mindst 4 tegn. Du vælger den selv og giver den til den, der skal lægge filer op – ved siden af linket, fx i en sms.</p>
    <div class="btnrow"><button class="btn primary" type="submit">Opret projekt</button></div>
  </form>`;
}
function vAdminProjekt(p) {
  const f = fremdrift(p, (k) => p.antal[k] || 0); const n = Object.values(p.antal).reduce((s, x) => s + x, 0);
  return `<div class="card">${bjaelke(f)}<div class="muted small">${n} ${n === 1 ? "fil" : "filer"} i alt${p.medlemmer.length ? " · Åbnet af: " + esc(p.medlemmer.join(", ")) : ""}</div></div>
  <h2>Link til den, der skal lægge op</h2>
  <div class="card"><input type="text" id="linkFelt" readonly value="${esc(linkTil(p.token))}">
    <div class="btnrow"><button class="btn small" data-a="kopier">Kopiér link</button>${navigator.share && !erArtifact() ? `<button class="btn small" data-a="del">Del</button>` : ""}</div>
    <div class="muted small">Linket åbner kun dette ene projekt. Koden giver du selv ved siden af.${B.demo ? " I prøve-udgaven virker linket kun på denne enhed." : ""}</div></div>
  <div class="list">
    <button class="btn primary" data-a="aabnSomAdmin" data-id="${esc(p.id)}">Åbn indsamlingen</button>
    <button class="btn yellow" data-a="pakke" data-id="${esc(p.id)}">Hent pakke (zip)</button>
    ${B.demo ? `<button class="btn" data-a="proevSomBidrag" data-token="${esc(p.token)}">Prøv det, modtageren ser</button>` : ""}
    <button class="btn" data-a="skiftKode" data-id="${esc(p.id)}">Skift kode</button>
    <button class="btn" data-a="sletProjekt" data-id="${esc(p.id)}">Slet projekt</button>
  </div>
  <div id="pakkeStatus"></div>`;
}
function vKode(v) {
  return `<div class="card">${v.besked ? `<b>${esc(v.besked)}</b><br>` : ""}Skriv den kode, du har fået sammen med linket.</div>
  <form data-form="kode">
    <label class="lbl" for="kKode">Kode</label><input id="kKode" type="text" autocapitalize="off" autocomplete="off" spellcheck="false" required>
    <label class="lbl" for="kNavn">Dit navn</label><input id="kNavn" type="text" autocomplete="name" required maxlength="80" value="${esc(lsGet("ind_navn", ""))}">
    <div class="btnrow"><button class="btn primary" type="submit">Åbn</button></div>
  </form>`;
}
function vProjekt() {
  const f = fremdrift(P, (k) => filerI(k).length);
  const raekke = (k) => {
    const s = katStatus(k, P, filerI(k.id).length);
    return `<button class="row${s.klar ? " klar" : ""}" data-a="kategori" data-kat="${k.id}"><span class="nr">${k.vigtig ? "★" : ""}</span><div class="main"><div class="name">${esc(k.navn)}</div></div><span class="badge ${s.cls}">${s.klar && s.cls === "b-ok" ? "✓ " : ""}${s.tekst}</span><span class="chev">›</span></button>`;
  };
  return `<div class="card">${bjaelke(f)}<div class="muted small">Start med dem, der har en stjerne ★. Findes noget ikke, markerer du det inde i kategorien – så ved vi, at det ikke mangler.</div></div>
  ${GRUPPER.map((g) => {
    const ks = KATEGORIER.filter((k) => k.gruppe === g.id); if (!ks.length) return "";
    const kraev = ks.filter((k) => !k.valgfri), klar = kraev.filter((k) => katStatus(k, P, filerI(k.id).length).klar).length;
    return `<h2 class="gruppe"><span>${esc(g.navn)}</span>${kraev.length ? `<span class="gtal${klar === kraev.length ? " ok" : ""}">${klar} af ${kraev.length}</span>` : ""}</h2><div class="list">${ks.map(raekke).join("")}</div>`;
  }).join("")}
  <div id="syncInfo"></div>`;
}
function vKategori(k) {
  const st = P.kategorier[k.id] || {};
  return `<div class="card">${esc(k.hjaelp)}</div>
  ${(k.felter || []).map((f) => `<label class="lbl" for="f_${f.id}">${esc(f.navn)}</label>${f.lang
    ? `<textarea id="f_${f.id}" data-felt="${f.id}" placeholder="${esc(f.eks || "")}">${esc(P.info[f.id] || "")}</textarea>`
    : `<input type="text" id="f_${f.id}" data-felt="${f.id}" placeholder="${esc(f.eks || "")}" value="${esc(P.info[f.id] || "")}">`}`).join("")}
  <h2>Filer</h2>
  <div class="btnrow">
    <label class="btn primary">＋ Billede<input type="file" accept="image/*" multiple data-upload="billede" hidden></label>
    <label class="btn primary">＋ Fil<input type="file" accept=".pdf,.xlsx,.xls,.csv,.docx,.doc,.dwg,.dxf,.txt,.zip,application/pdf" multiple data-upload="fil" hidden></label>
  </div>
  <div id="filListe">${filListe(k.id)}</div>
  <label class="lbl" for="note">Note</label>
  <textarea id="note" data-note placeholder="Skriv, hvis der er noget, vi skal vide">${esc(st.note || "")}</textarea>
  <button class="check${st.findes_ikke ? " on" : ""}" data-a="findesIkke" style="margin-top:14px"><span class="box">${st.findes_ikke ? "✓" : ""}</span><span>Findes ikke / ikke relevant</span></button>
  <div id="gemt" class="muted small center" style="min-height:24px;margin-top:8px"></div>`;
}
function filListe(katId) {
  const l = filerI(katId);
  if (!l.length) return `<div class="status">Ingen filer endnu.</div>`;
  return `<div class="list">${l.map((f) => `<div class="fil"><button class="filnavn" data-a="visFil" data-id="${esc(f.id)}"><span class="ikon">${(f.type || "").startsWith("image/") ? "🖼" : "📄"}</span><span class="main"><span class="name">${esc(f.navn)}</span>
    <span class="sub">${stoerrelse(f.stoerrelse)}${f.venter ? " · venter på at blive sendt" : ""}${f.uploadet_af ? " · " + esc(f.uploadet_af) : ""}</span></span></button>
    <button class="slet" data-a="sletFil" data-id="${esc(f.id)}" aria-label="Slet ${esc(f.navn)}">Slet</button></div>`).join("")}</div>`;
}

/* ---------- Åbn projekt, cache og kø ---------- */
function anvendVentende(p, ops) {
  for (const o of ops) if (o.pid === p.id) { if (o.t === "info") p.info = o.info; else if (o.t === "kat") p.kategorier[o.kat] = { note: o.note, findes_ikke: o.findes_ikke }; }
  return p;
}
async function hentProjekt(id) {
  const ops = await kvGet("ventende", []);
  try {
    const p = anvendVentende(await B.hent(id), ops);
    await kvSet("cache:" + id, p); return p;
  } catch (e) {
    if (e instanceof NetFejl) { const c = await kvGet("cache:" + id, null); if (c) { toast("Ingen dækning – viser det, der er gemt på telefonen"); return anvendVentende(c, ops); } }
    throw e;
  }
}
async function aabnProjekt(id, erstat) {
  P = await hentProjekt(id);
  go({ name: "projekt", id }, erstat);
  pump();
}
async function aabnToken(token) {
  STACK.length = 0; VIEW = { name: B.erAdmin() ? "admin" : "start" };
  try {
    if (B.erAdmin()) {
      const p = await B.findVedToken(token);
      if (p) return await aabnProjekt(p.id);
      toast("Linket passer ikke til et projekt"); return hjem();
    }
    const m = B.mine().find((x) => x.token === token);
    if (m) {
      try { return await aabnProjekt(m.id); }
      catch (e) { if (e instanceof NetFejl) throw e; B.glem(m.id); return go({ name: "kode", token, besked: "Koden er blevet skiftet." }); }
    }
    go({ name: "kode", token });
  } catch (e) { toast(e.message); render(); }
}
// Lås: læs-ret-skriv på listen over ventende ændringer sker én ad gangen
let laasKaede = Promise.resolve();
function laast(fn) { const r = laasKaede.then(fn); laasKaede = r.catch(() => {}); return r; }
const sammeOp = (a, b) => a.pid === b.pid && a.t === b.t && a.kat === b.kat;
async function ventOp(op) {
  await laast(async () => { const ops = (await kvGet("ventende", [])).filter((o) => !sammeOp(o, op)); ops.push(op); await kvSet("ventende", ops); });
  if (P) await kvSet("cache:" + P.id, P);
  pumpSnart();
}
let pumpT;
function pumpSnart(ms = 900) { clearTimeout(pumpT); pumpT = setTimeout(pump, ms); }
async function pump() {
  if (SYNC.busy) { SYNC.igen = true; return; }
  SYNC.busy = true; opdaterSync();
  try {
    // 1. Tekst og markeringer
    let ops = await kvGet("ventende", []);
    while (ops.length) {
      const o = ops[0];
      if (o.t === "info") await B.gemInfo(o.pid, o.info); else await B.gemKategori(o.pid, o.kat, o.note, o.findes_ikke);
      // Fjern kun den udgave, der blev sendt (en nyere kan være kommet til imens)
      ops = await laast(async () => { const n = (await kvGet("ventende", [])).filter((x) => !(sammeOp(x, o) && x.ts === o.ts)); await kvSet("ventende", n); return n; });
    }
    // 2. Filer
    for (const f of [...KOE]) {
      const blob = f.blob; const { blob: _b, ...meta } = f;
      await B.tilfoejFil(meta, blob);
      await dbDel("koe", f.id); KOE = KOE.filter((x) => x.id !== f.id);
      if (P && P.id === f.projekt_id && !P.filer.some((x) => x.id === f.id)) { P.filer.push({ ...meta, uploadet_af: "" }); await kvSet("cache:" + P.id, P); }
      opdaterFiler(); opdaterSync();
    }
    SYNC.fejl = null;
    const g = $("#gemt"); if (g) g.textContent = "Gemt ✓";
  } catch (e) {
    SYNC.fejl = e instanceof NetFejl ? "Venter på dækning" : e.message;
    if (!(e instanceof NetFejl)) toast("Kunne ikke gemme: " + e.message, 5000);
  }
  SYNC.busy = false; opdaterSync();
  if (SYNC.igen) { SYNC.igen = false; pump(); }
}
function opdaterFiler() { const el = $("#filListe"); if (el && VIEW.name === "kategori") el.innerHTML = filListe(VIEW.kat); }
function opdaterSync() {
  const n = KOE.length, el = $("#sync");
  el.textContent = SYNC.busy && n ? `↑ ${n}` : n ? `⏳ ${n}` : "";
  el.hidden = !n;
  const info = $("#syncInfo");
  if (info) info.innerHTML = n ? `<div class="status">${n} ${n === 1 ? "fil" : "filer"} venter på at blive sendt.${SYNC.fejl ? " " + esc(SYNC.fejl) + "." : ""} De ligger sikkert på telefonen imens.</div>` : "";
}

/* ---------- Upload ---------- */
async function komprimer(file) {
  // Kun fotos gøres mindre. PDF'er og tegninger røres aldrig.
  if (!/^image\/(jpeg|png|heic|heif|webp)$/i.test(file.type) || file.size < 700 * 1024) return file;
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
    const max = 2600, s = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas"); c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height); bmp.close && bmp.close();
    const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.85));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" });
  } catch { return file; }
}
async function laegOp(input) {
  const filer = [...input.files]; const billede = input.dataset.upload === "billede"; input.value = "";
  if (!filer.length) return;
  const katId = VIEW.kat; let afvist = 0;
  for (let f of filer) {
    if (billede) f = await komprimer(f);
    if (f.size > MAX_FIL) { afvist++; continue; }
    if (!f.size) continue;
    const id = nytId(); const ext = ((f.name.match(/\.([A-Za-z0-9]{1,8})$/) || [])[1] || "bin").toLowerCase();
    const post = { id, projekt_id: P.id, kategori: katId, navn: f.name || "fil." + ext, type: f.type || "", stoerrelse: f.size, sti: `${P.id}/${id}.${ext}`, oprettet: new Date().toISOString(), blob: f };
    await dbPut("koe", id, post); KOE.push(post);
  }
  if (afvist) toast(`${afvist} ${afvist === 1 ? "fil er" : "filer er"} over 50 MB og kan ikke lægges op`, 5000);
  opdaterFiler(); opdaterSync(); pump();
}

/* ---------- Vis og slet fil ---------- */
let visUrl = null;
async function visFil(id) {
  const f = filerI(VIEW.kat).find((x) => x.id === id); if (!f) return;
  try {
    const blob = f.venter ? f.blob : await B.filBlob(f);
    if (visUrl) URL.revokeObjectURL(visUrl);
    visUrl = URL.createObjectURL(f.type && blob.type !== f.type ? new Blob([blob], { type: f.type }) : blob);
    $("#vtitle").textContent = f.navn;
    const erBillede = (f.type || "").startsWith("image/");
    $("#pvImg").hidden = !erBillede; $("#pvAndet").hidden = erBillede;
    if (erBillede) $("#pvImg").src = visUrl; else { $("#pvLink").href = visUrl; $("#pvInfo").textContent = `${f.navn} · ${stoerrelse(f.stoerrelse)}`; }
    $("#viser").hidden = false;
  } catch (e) { toast(e instanceof NetFejl ? "Ingen dækning – filen kan ikke hentes lige nu" : e.message); }
}
async function sletFil(id) {
  const f = filerI(VIEW.kat).find((x) => x.id === id); if (!f) return;
  if (!(await bekraeft(`Slet "${f.navn}"?`, "Slet filen"))) return;
  try {
    if (f.venter) { await dbDel("koe", id); KOE = KOE.filter((x) => x.id !== id); }
    else { await B.sletFil(f); P.filer = P.filer.filter((x) => x.id !== id); await kvSet("cache:" + P.id, P); }
    opdaterFiler(); opdaterSync();
  } catch (e) { toast(e instanceof NetFejl ? "Ingen dækning – prøv igen senere" : e.message); }
}

/* ---------- Pakke (zip) ---------- */
const filnavnSikkert = (s) => String(s).replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").replace(/^\.+/, "_").slice(0, 120) || "fil";
async function hentPakke(id) {
  const st = $("#pakkeStatus"); const vis = (t) => { if (st) st.innerHTML = `<div class="status"><span class="spinner"></span> ${esc(t)}</div>`; };
  try {
    vis("Henter oversigten …");
    const p = await B.hent(id);
    const brugt = new Set(), poster = [], manifestKat = [];
    for (const k of KATEGORIER) {
      const filer = p.filer.filter((f) => f.kategori === k.id), ud = [];
      for (const f of filer) {
        vis(`Henter fil ${poster.length + 1} af ${p.filer.length} …`);
        let navn = filnavnSikkert(f.navn), n = 1; const m = navn.match(/^(.*?)(\.[^.]*)?$/);
        while (brugt.has((k.id + "/" + navn).toLowerCase())) navn = `${m[1]}_${++n}${m[2] || ""}`;
        brugt.add((k.id + "/" + navn).toLowerCase());
        poster.push({ name: `${k.id}/${navn}`, blob: await B.filBlob(f) });
        ud.push({ fil: `${k.id}/${navn}`, oprindeligt_navn: f.navn, stoerrelse: f.stoerrelse, type: f.type, uploadet_af: f.uploadet_af || "", oprettet: f.oprettet });
      }
      const s = p.kategorier[k.id] || {};
      manifestKat.push({ id: k.id, navn: k.navn, status: katStatus(k, p, filer.length).tekst, findes_ikke: !!s.findes_ikke, note: s.note || "", filer: ud });
    }
    const manifest = { app: "Indsamling", version: APP_VERSION, eksporteret: new Date().toISOString(), projekt: { id: p.id, navn: p.navn },
      projektinfo: Object.fromEntries(KAT["01_projektinfo"].felter.map((f) => [f.id, { felt: f.navn, vaerdi: p.info[f.id] || "" }])), kategorier: manifestKat };
    const laes = [`Indsamling til byggeplads-app: ${p.navn}`, `Eksporteret ${new Date().toLocaleString("da-DK")}`, "",
      "Pakken er lavet i indsamlings-appen og er grundlaget for at bygge en byggeplads-app",
      "i stil med Stejlepladsen etape 2-appen.", "",
      "Indhold:", "  manifest.json   projektinfo, noter og filliste (læs den først)", "  NN_kategori/    en mappe pr. kategori med de filer, der er lagt op", "",
      "Status pr. kategori:", ...manifestKat.map((k) => `  ${k.id.padEnd(24)} ${k.status}${k.note ? "  – note: " + k.note.replace(/\s+/g, " ").slice(0, 200) : ""}`), ""].join("\r\n");
    poster.unshift({ name: "manifest.json", blob: new Blob([JSON.stringify(manifest, null, 2)], { type: "application/json" }) },
      { name: "LÆS_MIG.txt", blob: new Blob(["﻿" + laes], { type: "text/plain" }) });
    vis("Samler pakken …");
    const zip = await lavZip(poster);
    const slug = p.navn.toLowerCase().replace(/æ/g, "ae").replace(/ø/g, "oe").replace(/å/g, "aa").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "projekt";
    const navn = `indsamling_${slug}_${new Date().toISOString().slice(0, 10)}.zip`;
    await gemFil(zip, navn);
    if (st) st.innerHTML = `<div class="status">Pakken er klar: <b>${esc(navn)}</b> (${stoerrelse(zip.size)}, ${p.filer.length} ${p.filer.length === 1 ? "fil" : "filer"}). Upload den til Claude, når byggeplads-appen skal laves.</div>`;
  } catch (e) {
    if (st) st.innerHTML = `<div class="status">Pakken kunne ikke laves: ${esc(e && e.message ? e.message : "afbrudt")}</div>`;
  }
}
async function gemFil(blob, navn) {
  if (erArtifact()) {
    const d = await window.claude.use("downloads");
    if (!d) throw new Error("Der kan ikke gemmes filer i denne visning");
    try { await d.save({ filename: navn, data: blob }); } catch (e) { throw new Error(e && e.code === "declined" ? "du valgte ikke at gemme den" : (e && e.message) || "kunne ikke gemmes"); }
    return;
  }
  const fil = new File([blob], navn, { type: "application/zip" });
  if (navigator.maxTouchPoints > 1 && navigator.canShare && navigator.canShare({ files: [fil] })) {
    try { await navigator.share({ files: [fil], title: navn }); return; } catch (e) { if (e && e.name === "AbortError") throw new Error("du lukkede delingen"); }
  }
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = navn; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

/* ---------- Handlinger ---------- */
async function hentAdminListe() { ADMIN_LISTE = await B.adminListe(); }
const HANDLING = {
  async tilAdmin() { if (B.demo) await B.adminLogin(); if (B.erAdmin()) { await hentAdminListe(); go({ name: "admin" }); } else go({ name: "login" }); },
  async logud() { await B.adminLogud(); ADMIN_LISTE = []; STACK.length = 0; VIEW = { name: "start" }; render(); },
  async opdaterAdmin() { await hentAdminListe(); render(); toast("Opdateret"); },
  nyt() { go({ name: "ny" }); },
  async adminProjekt(el) { go({ name: "adminProjekt", id: el.dataset.id }); },
  async aabnSomAdmin(el) { await aabnProjekt(el.dataset.id); },
  proevSomBidrag(el) { go({ name: "kode", token: el.dataset.token, proeve: true }); },
  async aabnMit(el) {
    const m = B.mine().find((x) => x.id === el.dataset.id);
    try { await aabnProjekt(m.id); } catch (e) { if (e instanceof NetFejl) return toast("Ingen dækning"); B.glem(m.id); if (m.token) go({ name: "kode", token: m.token, besked: "Koden er blevet skiftet." }); else { toast("Åbn linket igen"); render(); } }
  },
  kategori(el) { go({ name: "kategori", kat: el.dataset.kat }); },
  async kopier() {
    const f = $("#linkFelt");
    try { await navigator.clipboard.writeText(f.value); toast("Linket er kopieret"); } catch { f.focus(); f.select(); toast("Markér linket og kopiér det"); }
  },
  async del() { try { await navigator.share({ title: "Indsamling", url: $("#linkFelt").value }); } catch { /* lukket */ } },
  async pakke(el) { await hentPakke(el.dataset.id); },
  async skiftKode(el) {
    const k = await dialog({ text: "Ny kode til projektet (mindst 4 tegn).\nAlle, der har åbnet projektet, skal skrive den nye kode.", input: "Ny kode", knapper: [{ navn: "Gem ny kode", v: "input", cls: "primary" }, { navn: "Fortryd", v: null }] });
    if (k == null) return; if (k.length < 4) return toast("Koden skal være mindst 4 tegn");
    await B.skiftKode(el.dataset.id, k); toast("Koden er skiftet");
  },
  async sletProjekt(el) {
    const p = ADMIN_LISTE.find((x) => x.id === el.dataset.id);
    if (!(await bekraeft(`Slet "${p.navn}" og alle filer i det?\nDet kan ikke fortrydes.`, "Slet projektet"))) return;
    await B.sletProjekt(p.id); await hentAdminListe(); STACK.length = 0; VIEW = { name: "admin" }; render(); toast("Projektet er slettet");
  },
  async findesIkke() {
    const k = VIEW.kat, s = P.kategorier[k] || { note: "", findes_ikke: false };
    P.kategorier[k] = { note: $("#note").value, findes_ikke: !s.findes_ikke };
    const b = document.querySelector('[data-a="findesIkke"]'); b.classList.toggle("on", P.kategorier[k].findes_ikke); b.querySelector(".box").textContent = P.kategorier[k].findes_ikke ? "✓" : "";
    await ventOp({ t: "kat", pid: P.id, kat: k, note: P.kategorier[k].note, findes_ikke: P.kategorier[k].findes_ikke, ts: Date.now() });
  },
  async visFil(el) { await visFil(el.dataset.id); },
  async sletFil(el) { await sletFil(el.dataset.id); },
};
const FORM = {
  async login() {
    await B.adminLogin($("#lMail").value.trim(), $("#lKode").value);
    await hentAdminListe(); STACK.length = 0; VIEW = { name: "admin" }; render();
  },
  async ny() {
    const p = await B.opretProjekt($("#nNavn").value, $("#nKode").value);
    await hentAdminListe(); go({ name: "adminProjekt", id: p.id }, true); toast("Projektet er oprettet");
  },
  async kode() {
    const navn = $("#kNavn").value.trim(); lsSet("ind_navn", navn);
    const r = await B.tilslut(VIEW.token, $("#kKode").value, navn);
    if (!r || !r.ok) return toast(r && r.fejl === "spaerret" ? "For mange forkerte forsøg. Prøv igen om et kvarter." : "Koden passer ikke til linket.", 4000);
    B.husk({ id: r.id, navn: r.navn, token: VIEW.token });
    const proeve = VIEW.proeve; if (!proeve) STACK.length = 0;
    await aabnProjekt(r.id, true);
  },
};

/* Tekst gemmes af sig selv lidt efter, man holder op med at skrive – og altid når man forlader skærmen */
let skrivT; const SKRIV = new Map();
function tekstAendret(el) {
  const g = $("#gemt"); if (g) g.textContent = "Gemmer …";
  SKRIV.set(el.dataset.felt ? "felt:" + el.dataset.felt : "note:" + VIEW.kat, { el, felt: el.dataset.felt, kat: VIEW.kat, pid: P.id });
  clearTimeout(skrivT); skrivT = setTimeout(gemTekst, 700);
}
function gemTekst() {
  clearTimeout(skrivT);
  const jobs = [...SKRIV.values()]; SKRIV.clear();
  for (const j of jobs) {
    if (!P || P.id !== j.pid) continue;
    if (j.felt) { P.info = { ...P.info, [j.felt]: j.el.value }; ventOp({ t: "info", pid: P.id, info: P.info, ts: Date.now() }); }
    else { const s = P.kategorier[j.kat] || {}; P.kategorier[j.kat] = { note: j.el.value, findes_ikke: !!s.findes_ikke }; ventOp({ t: "kat", pid: P.id, kat: j.kat, note: j.el.value, findes_ikke: !!s.findes_ikke, ts: Date.now() }); }
  }
}

/* ---------- Start ---------- */
function tokenFraHash() { const m = location.hash.match(/[#&]p=([A-Za-z0-9]{8,64})/); return m ? m[1] : null; }
async function initSW() {
  if (!("serviceWorker" in navigator) || erArtifact() || !/^https:|^http:\/\/localhost/.test(location.href)) return;
  let genindlaes = false, bedt = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => { if (!bedt || genindlaes) return; genindlaes = true; location.reload(); });
  try {
    const reg = await navigator.serviceWorker.register("sw.js", { updateViaCache: "none" });
    const visOpdatering = (w) => { $("#updateBar").hidden = false; $("#btnUpdate").onclick = () => { bedt = true; $("#btnUpdate").textContent = "Opdaterer …"; w.postMessage("skipWaiting"); }; };
    if (reg.waiting && navigator.serviceWorker.controller) visOpdatering(reg.waiting);
    reg.addEventListener("updatefound", () => { const w = reg.installing; w && w.addEventListener("statechange", () => { if (w.state === "installed" && navigator.serviceWorker.controller) visOpdatering(w); }); });
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") reg.update().catch(() => {}); });
  } catch (e) { console.warn("Service worker fejlede", e); }
}
(async function start() {
  const koer = async (fn) => { try { await fn(); } catch (e) { toast(e instanceof NetFejl ? "Ingen dækning – prøv igen" : (e && e.message) || "Noget gik galt", 4500); } };
  $("#main").addEventListener("click", (ev) => {
    const el = ev.target.closest("[data-a]"); if (!el || !HANDLING[el.dataset.a]) return;
    ev.preventDefault(); koer(() => HANDLING[el.dataset.a](el));
  });
  $("#main").addEventListener("submit", (ev) => {
    ev.preventDefault(); const f = ev.target.dataset.form; if (!FORM[f]) return;
    const knap = ev.target.querySelector("[type=submit]"); if (knap.disabled) return; knap.disabled = true;
    koer(() => FORM[f]()).finally(() => { knap.disabled = false; });
  });
  $("#main").addEventListener("change", (ev) => { if (ev.target.dataset.upload) koer(() => laegOp(ev.target)); });
  $("#main").addEventListener("input", (ev) => { if (ev.target.dataset.felt || ev.target.hasAttribute("data-note")) tekstAendret(ev.target); });
  $("#btnBack").onclick = tilbage; $("#btnHome").onclick = hjem;
  $("#pvLuk").onclick = () => { $("#viser").hidden = true; $("#pvImg").removeAttribute("src"); };
  window.addEventListener("online", pump);
  setInterval(() => { if (KOE.length || SYNC.fejl) pump(); }, 60000);
  window.addEventListener("hashchange", () => { const t = tokenFraHash(); if (t) aabnToken(t); });

  try { KOE = await dbAll("koe"); } catch { KOE = []; }
  render();
  const t = tokenFraHash();
  if (t) await aabnToken(t);
  else if (B.erAdmin()) await koer(async () => { await hentAdminListe(); VIEW = { name: "admin" }; render(); });
  if (KOE.length) pump();
  initSW();
})();
