// ============================================================================
//  Worker « tavernes » — fait tourner sur Cloudflare (Workers + D1) des applis écrites pour Google Apps Script.
//
//  • Une seule base D1 pour toute la famille ; chaque appli y a ses propres tables, préfixées par son nom :
//      <appli>_lignes   toutes les lignes de ses onglets (une ligne = un tableau JSON de cellules)
//      <appli>_props    ses propriétés de script (PropertiesService)
//      <appli>_cache    son cache (CacheService : sessions, essais de connexion…)
//  • Chaque appli a son adresse : https://<worker>/<appli>   (POST { fn, args } comme google.script.run)
//  • Une seule tâche planifiée (lundi matin) lance les déclencheurs hebdomadaires de chaque appli.
//
//  Le code des applis (APPLIS, ajouté par outils/construire-api.mjs) est inchangé : il reçoit ici des
//  imitations de SpreadsheetApp, PropertiesService, CacheService, LockService, Utilities, ScriptApp…
//  qui travaillent en mémoire. Les données sont lues en début de requête et les changements écrits
//  en une seule fois à la fin (une transaction D1), ligne par ligne : deux personnes qui enregistrent
//  en même temps n'écrasent pas le travail l'une de l'autre.
// ============================================================================
import { createHash, randomUUID } from 'node:crypto';

const FUSEAU = 'Europe/Paris';
const ENTETES = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' };
const nomTable = (appli, quoi) => '"' + appli + '_' + quoi + '"';

// ---------- cellules : les dates gardent leur type (comme dans un tableur) ----------
const versJson = v => (v instanceof Date ? { $d: v.getTime() } : v === undefined ? '' : v);
const depuisJson = v => (v && typeof v === 'object' && '$d' in v ? new Date(v.$d) : v);

// ---------- dates ----------
const FORMATS = {};   // un Intl.DateTimeFormat par fuseau (en créer un à chaque date coûte cher)
function morceaux(d, tz) {
  const z = tz || FUSEAU;
  const f = FORMATS[z] || (FORMATS[z] = new Intl.DateTimeFormat('fr-FR', { timeZone: z, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }));
  const p = {};
  f.formatToParts(d).forEach(x => { p[x.type] = x.value; });
  return p;
}
function formatDate(d, tz, f) {
  const p = morceaux(d, tz);
  const v = { yyyy: p.year, yy: p.year.slice(2), MM: p.month, dd: p.day, HH: p.hour, mm: p.minute, ss: p.second };
  return String(f).replace(/'([^']*)'|yyyy|yy|MM|dd|HH|mm|ss/g, (m, lit) => (lit !== undefined ? lit : v[m]));
}
/** « 2026-12-05T10:00:00 » lu comme une heure du fuseau `tz`. */
function heureLocale(txt, tz) {
  const m = String(txt).match(/^(\d{4})-(\d\d)-(\d\d)(?:[T ](\d\d):(\d\d)(?::(\d\d))?)?/);
  if (!m) return new Date(NaN);
  const utc = Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
  const p = morceaux(new Date(utc), tz);
  const vu = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return new Date(utc - (vu - utc));
}

// ---------- imitation d'un classeur, en mémoire ----------
function classeurMemoire(etat) {
  const feuille = nom => {
    const L = () => etat.feuilles[nom];
    const derniere = () => { const t = L(); let n = t.length; while (n > 0 && t[n - 1].v.every(x => x === '' || x == null)) n--; return n; };
    const ligne = i => { const t = L(); while (t.length <= i) t.push({ rid: 0, v: [], modif: true }); return t[i]; };
    const f = {
      getName: () => nom,
      setName(n) { etat.feuilles[n] = L(); delete etat.feuilles[nom]; L().forEach(l => { l.modif = true; }); etat.renommees.push([nom, n]); nom = n; return f; },
      getLastRow: derniere,
      getLastColumn: () => Math.max(0, ...L().map(l => l.v.length)),
      getMaxRows: () => Math.max(1000, L().length),
      getMaxColumns: () => 26,
      setFrozenRows: () => f, setColumnWidth: () => f, autoResizeColumns: () => f, hideSheet: () => f,
      deleteRow(i) { const [l] = L().splice(i - 1, 1); if (l && l.rid) etat.supprimees.push(l.rid); },
      deleteRows(i, n) { L().splice(i - 1, n).forEach(l => { if (l.rid) etat.supprimees.push(l.rid); }); },
      appendRow(r) { const l = ligne(derniere()); l.v = r.map(versJson); l.modif = true; return f; },
      getDataRange() { return f.getRange(1, 1, Math.max(1, derniere()), Math.max(1, f.getLastColumn())); },
      clear() { L().forEach(l => { l.v = []; l.modif = true; }); return f; },
      getRange(r, c, nr = 1, nc = 1) {
        if (typeof r === 'string') { const F = { setNumberFormat: () => F, setFontWeight: () => F, setBackground: () => F, setFontColor: () => F }; return F; }
        const P = {
          setNumberFormat: () => P, setNumberFormats: () => P, setFontWeight: () => P, setBackground: () => P, setFontColor: () => P, setHorizontalAlignment: () => P, setWrap: () => P,
          getRow: () => r, getColumn: () => c, getNumRows: () => nr, getNumColumns: () => nc,
          clearContent() { for (let i = 0; i < nr; i++) { const l = L()[r - 1 + i]; if (!l) continue; for (let j = 0; j < nc; j++) l.v[c - 1 + j] = ''; l.modif = true; } return P; },
          getValue() { const l = L()[r - 1]; const v = l ? l.v[c - 1] : ''; return v == null ? '' : depuisJson(v); },
          setValue(v) { const l = ligne(r - 1); l.v[c - 1] = versJson(v); l.modif = true; return P; },
          getValues() { const o = []; for (let i = 0; i < nr; i++) { const l = L()[r - 1 + i], x = []; for (let j = 0; j < nc; j++) { const v = l ? l.v[c - 1 + j] : ''; x.push(v == null ? '' : depuisJson(v)); } o.push(x); } return o; },
          getDisplayValues() { return P.getValues().map(l => l.map(String)); },
          setValues(vs) { vs.forEach((x, i) => { const l = ligne(r - 1 + i); x.forEach((v, j) => { l.v[c - 1 + j] = versJson(v); }); l.modif = true; }); return P; }
        };
        return P;
      }
    };
    return f;
  };
  const C = {
    getId: () => 'd1', getUrl: () => '', getName: () => 'Base D1',
    getSheetByName: n => (etat.feuilles[n] ? feuille(n) : null),
    getSheets: () => Object.keys(etat.feuilles).map(feuille),
    insertSheet(n) { if (!etat.feuilles[n]) etat.feuilles[n] = []; return feuille(n); },
    deleteSheet(f) { const n = f.getName(); (etat.feuilles[n] || []).forEach(l => { if (l.rid) etat.supprimees.push(l.rid); }); delete etat.feuilles[n]; }
  };
  return C;
}

// ---------- services Google imités, pour une appli et une requête ----------
function services(appli, etat) {
  const classeur = classeurMemoire(etat);
  const P = etat.props, cache = etat.cache;
  const props = {
    getProperty: k => (k in P ? P[k] : null),
    setProperty(k, v) { P[k] = String(v); etat.propsModif[k] = true; return props; },
    setProperties(o) { Object.keys(o).forEach(k => props.setProperty(k, o[k])); return props; },
    deleteProperty(k) { delete P[k]; etat.propsModif[k] = true; return props; },
    getProperties: () => Object.assign({}, P), getKeys: () => Object.keys(P)
  };
  const maintenant = () => Date.now();
  const cacheSvc = {
    get: k => { const e = cache[k]; return e && e.fin > maintenant() ? e.v : null; },
    put(k, v, s = 600) {
      const duree = Math.min(21600, s) * 1000, e = cache[k];
      // même valeur encore valable plus de la moitié de la durée (ex. session prolongée à chaque action) : inutile de réécrire
      if (e && e.v === String(v) && e.fin - maintenant() > duree / 2) return;
      cache[k] = { v: String(v), fin: maintenant() + duree }; etat.cacheModif[k] = true;
    },
    remove(k) { delete cache[k]; etat.cacheModif[k] = true; },
    getAll: ks => { const o = {}; ks.forEach(k => { const v = cacheSvc.get(k); if (v != null) o[k] = v; }); return o; },
    putAll(o, s) { Object.keys(o).forEach(k => cacheSvc.put(k, o[k], s)); }
  };
  // déclencheurs : la liste est gardée dans une propriété ; la tâche du lundi les lance
  const lireDecl = () => { try { return JSON.parse(P.__DECLENCHEURS__ || '[]'); } catch (e) { return []; } };
  const ecrireDecl = l => props.setProperty('__DECLENCHEURS__', JSON.stringify(l));
  const declencheur = d => ({ getHandlerFunction: () => d.fn, getUniqueId: () => d.id, _d: d });
  const octets = o => (Array.isArray(o) ? Uint8Array.from(o.map(b => b & 255)) : new TextEncoder().encode(String(o)));
  const b64 = u8 => { let s = ''; u8.forEach(b => { s += String.fromCharCode(b); }); return btoa(s); };
  return {
    SpreadsheetApp: { openById: () => classeur, getActiveSpreadsheet: () => classeur, create: () => classeur, flush() {} },
    PropertiesService: { getScriptProperties: () => props, getDocumentProperties: () => props },
    CacheService: { getScriptCache: () => cacheSvc, getDocumentCache: () => cacheSvc },
    LockService: { getScriptLock: () => ({ waitLock() {}, tryLock: () => true, releaseLock() {}, hasLock: () => true }), getDocumentLock: () => ({ waitLock() {}, tryLock: () => true, releaseLock() {} }) },
    Session: { getScriptTimeZone: () => FUSEAU, getActiveUser: () => ({ getEmail: () => '' }) },
    Logger: { log: (...a) => console.log('[' + appli + ']', ...a) },
    Utilities: {
      getUuid: () => randomUUID(),
      sleep() {},
      formatDate,
      parseDate: (txt, tz) => heureLocale(txt, tz),
      DigestAlgorithm: { SHA_256: 'sha256', SHA_1: 'sha1', MD5: 'md5' }, Charset: { UTF_8: 'utf8' },
      computeDigest: (algo, txt) => [...createHash(algo).update(octets(txt)).digest()].map(b => (b > 127 ? b - 256 : b)),
      base64Encode: o => b64(octets(o)),
      base64EncodeWebSafe: o => b64(octets(o)).replace(/\+/g, '-').replace(/\//g, '_'),
      newBlob() { throw new Error('Fonction indisponible sur ce serveur (génération de fichier côté Google).'); }
    },
    ScriptApp: {
      WeekDay: { MONDAY: 'MONDAY', TUESDAY: 'TUESDAY', WEDNESDAY: 'WEDNESDAY', THURSDAY: 'THURSDAY', FRIDAY: 'FRIDAY', SATURDAY: 'SATURDAY', SUNDAY: 'SUNDAY' },
      getProjectTriggers: () => lireDecl().map(declencheur),
      deleteTrigger(t) { ecrireDecl(lireDecl().filter(d => d.id !== t.getUniqueId())); },
      newTrigger(fn) {
        const d = { id: randomUUID().slice(0, 8), fn, heure: 5 };
        const T = { timeBased: () => T, onWeekDay: () => T, everyWeeks: () => T, inTimezone: () => T, atHour(h) { d.heure = h; return T; }, nearMinute: () => T, create() { ecrireDecl(lireDecl().concat([d])); return declencheur(d); } };
        return T;
      }
    },
    ContentService: { MimeType: { JSON: 'json', TEXT: 'text' }, createTextOutput: t => ({ texte: t, setMimeType() { return this; }, getContent() { return this.texte; } }) },
    HtmlService: { XFrameOptionsMode: {}, createHtmlOutput: h => ({ getContent: () => h, setTitle() { return this; } }) },
    MailApp: { sendEmail() {} }, UrlFetchApp: { fetch() { throw new Error('Appels externes indisponibles.'); } }
  };
}

// ---------- base D1 ----------
const SCHEMA_SQL = appli => [
  'CREATE TABLE IF NOT EXISTS ' + nomTable(appli, 'lignes') + ' (rid INTEGER PRIMARY KEY, feuille TEXT NOT NULL, pos REAL NOT NULL, v TEXT NOT NULL)',
  'CREATE INDEX IF NOT EXISTS "' + appli + '_lignes_ordre" ON ' + nomTable(appli, 'lignes') + ' (feuille, pos, rid)',
  'CREATE TABLE IF NOT EXISTS ' + nomTable(appli, 'props') + ' (k TEXT PRIMARY KEY, v TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS ' + nomTable(appli, 'cache') + ' (k TEXT PRIMARY KEY, v TEXT NOT NULL, fin INTEGER NOT NULL)'
];
const PRETES = {};   // tables déjà créées (par instance du Worker)
async function preparer(db, appli) {
  if (PRETES[appli]) return;
  await db.batch(SCHEMA_SQL(appli).map(s => db.prepare(s)));
  PRETES[appli] = true;
}
async function charger(db, appli) {
  await preparer(db, appli);
  const [l, p, c] = await db.batch([
    db.prepare('SELECT rid, feuille, pos, v FROM ' + nomTable(appli, 'lignes') + ' ORDER BY feuille, pos, rid'),
    db.prepare('SELECT k, v FROM ' + nomTable(appli, 'props')),
    db.prepare('SELECT k, v, fin FROM ' + nomTable(appli, 'cache') + ' WHERE fin > ?').bind(Date.now())
  ]);
  const etat = { feuilles: {}, maxPos: {}, props: {}, cache: {}, supprimees: [], renommees: [], propsModif: {}, cacheModif: {} };
  (l.results || []).forEach(r => {
    (etat.feuilles[r.feuille] = etat.feuilles[r.feuille] || []).push({ rid: r.rid, pos: r.pos, v: JSON.parse(r.v), orig: r.v, nom: r.feuille, modif: false });
    etat.maxPos[r.feuille] = Math.max(etat.maxPos[r.feuille] || 0, r.pos);
  });
  (p.results || []).forEach(r => { etat.props[r.k] = r.v; });
  (c.results || []).forEach(r => { etat.cache[r.k] = { v: r.v, fin: r.fin }; });
  return etat;
}
/** Écrit tous les changements en une transaction (quelques requêtes seulement, quel que soit leur nombre). */
async function enregistrer(db, appli, etat) {
  const T = nomTable(appli, 'lignes'), maj = [], ajouts = [], suppr = etat.supprimees.slice();
  const vide = v => v.every(x => x === '' || x == null);
  Object.keys(etat.feuilles).forEach(nom => {
    let pos = etat.maxPos[nom] || 0;
    etat.feuilles[nom].forEach(l => {
      if (!l.modif) return;
      if (l.rid) {
        if (vide(l.v)) { suppr.push(l.rid); return; }
        const v = JSON.stringify(l.v);
        if (v !== l.orig || nom !== l.nom) maj.push({ r: l.rid, f: nom, v });   // ligne réécrite à l'identique : rien à envoyer
      }
      else if (!vide(l.v)) ajouts.push({ f: nom, p: ++pos, v: JSON.stringify(l.v) });
    });
  });
  const ops = [];
  const parPaquets = (liste, n, fn) => { for (let i = 0; i < liste.length; i += n) ops.push(fn(liste.slice(i, i + n))); };
  parPaquets(maj, 500, x => db.prepare('UPDATE ' + T + ' SET v = json_extract(j.value, \'$.v\'), feuille = json_extract(j.value, \'$.f\') FROM json_each(?) AS j WHERE ' + T + '.rid = json_extract(j.value, \'$.r\')').bind(JSON.stringify(x)));
  parPaquets(suppr, 500, x => db.prepare('DELETE FROM ' + T + ' WHERE rid IN (SELECT value FROM json_each(?))').bind(JSON.stringify(x)));
  parPaquets(ajouts, 500, x => db.prepare('INSERT INTO ' + T + ' (feuille, pos, v) SELECT json_extract(value, \'$.f\'), json_extract(value, \'$.p\'), json_extract(value, \'$.v\') FROM json_each(?)').bind(JSON.stringify(x)));
  const props = Object.keys(etat.propsModif);
  if (props.length) {
    const garder = props.filter(k => k in etat.props).map(k => ({ k, v: etat.props[k] })), oter = props.filter(k => !(k in etat.props));
    if (garder.length) ops.push(db.prepare('INSERT OR REPLACE INTO ' + nomTable(appli, 'props') + ' (k, v) SELECT json_extract(value, \'$.k\'), json_extract(value, \'$.v\') FROM json_each(?)').bind(JSON.stringify(garder)));
    if (oter.length) ops.push(db.prepare('DELETE FROM ' + nomTable(appli, 'props') + ' WHERE k IN (SELECT value FROM json_each(?))').bind(JSON.stringify(oter)));
  }
  const cles = Object.keys(etat.cacheModif);
  if (cles.length) {
    const garder = cles.filter(k => etat.cache[k]).map(k => ({ k, v: etat.cache[k].v, fin: etat.cache[k].fin })), oter = cles.filter(k => !etat.cache[k]);
    if (garder.length) ops.push(db.prepare('INSERT OR REPLACE INTO ' + nomTable(appli, 'cache') + ' (k, v, fin) SELECT json_extract(value, \'$.k\'), json_extract(value, \'$.v\'), json_extract(value, \'$.fin\') FROM json_each(?)').bind(JSON.stringify(garder)));
    if (oter.length) ops.push(db.prepare('DELETE FROM ' + nomTable(appli, 'cache') + ' WHERE k IN (SELECT value FROM json_each(?))').bind(JSON.stringify(oter)));
  }
  if (Math.random() < 0.05) ops.push(db.prepare('DELETE FROM ' + nomTable(appli, 'cache') + ' WHERE fin < ?').bind(Date.now()));   // ménage
  if (ops.length) await db.batch(ops);
}

// ---------- exécution ----------
async function executer(env, appli, travail) {
  const fabrique = APPLIS[appli];
  if (!fabrique) throw new Error('Appli inconnue : ' + appli);
  const t0 = Date.now();
  const etat = await charger(env.DB, appli);
  const t1 = Date.now();
  const code = fabrique(services(appli, etat));
  const resultat = travail(code);
  const t2 = Date.now();
  await enregistrer(env.DB, appli, etat);
  MESURE = 'lecture;dur=' + (t1 - t0) + ', calcul;dur=' + (t2 - t1) + ', ecriture;dur=' + (Date.now() - t2);
  return resultat;
}
let MESURE = '';
const json = (o, statut) => new Response(JSON.stringify(o), { status: statut || 200, headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, ENTETES) });

export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return new Response(null, { headers: ENTETES });
    const appli = new URL(req.url).pathname.split('/').filter(Boolean)[0] || '';
    if (!appli) return json({ ok: true, data: 'Serveur des tavernes — applis : ' + Object.keys(APPLIS).join(', ') });
    if (!APPLIS[appli]) return json({ ok: false, erreur: 'Appli inconnue : ' + appli }, 404);
    try {
      if (req.method === 'GET') return json(JSON.parse((await executer(env, appli, c => c.doGet({ parameter: {} }))).texte));
      const corps = await req.text();
      const sortie = await executer(env, appli, c => c.doPost({ postData: { contents: corps, type: 'application/json' }, parameter: {} }));
      return new Response(sortie.texte, { headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Server-Timing': MESURE }, ENTETES) });
    } catch (e) {
      return json({ ok: false, erreur: String(e && e.message || e) });
    }
  },
  /** Lundi matin : chaque appli lance ses déclencheurs hebdomadaires actifs, dans l'ordre de leur heure. */
  async scheduled(evenement, env) {
    for (const appli of Object.keys(APPLIS)) {
      try {
        await executer(env, appli, code => {
          let decl = []; try { decl = JSON.parse(code.__props().__DECLENCHEURS__ || '[]'); } catch (e) { decl = []; }
          decl.sort((a, b) => a.heure - b.heure).forEach(d => {
            const fn = code.__fonctions[d.fn];
            if (typeof fn !== 'function') return console.log('[' + appli + '] déclencheur inconnu : ' + d.fn);
            try { fn(); } catch (e) { console.log('[' + appli + '] ' + d.fn + ' : ' + (e && e.message || e)); }
          });
        });
      } catch (e) { console.log('[' + appli + '] tâche du lundi : ' + (e && e.message || e)); }
    }
  }
};
