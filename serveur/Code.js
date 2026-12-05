/**
 * PALAIS DES GOURMANDISES — Registre de la confiserie
 * Application Apps Script (web app) + base Google Sheets.
 *
 * Installation : exécuter une fois la fonction setup() (menu ▶ Exécuter),
 * puis Déployer > Nouveau déploiement > Application Web.
 *
 * Comptes : chaque compagnon se connecte avec son nom et son mot de passe (0000 par défaut).
 * La colonne « Mot de passe » de l'onglet Employes ne contient que des empreintes chiffrées (h$…) :
 * on peut y taper un nouveau code en clair, il sera chiffré à la prochaine connexion.
 * Rôles : « Gestionnaire » (tout), « Intendant » (crée et gère les comptes des employés),
 * les autres (Employé, Apprenti, Coursier…) déclarent, consultent, gèrent recettes, contrats et missives.
 */

const APP_NAME = 'Palais des gourmandises';

const SCHEMA = {
  Articles: [['id','ID'],['nom','Nom'],['type','Type'],['categorie','Catégorie'],['actif','Actif'],
    ['prixVente','Prix de vente'],['prixAchat',"Prix d'achat unitaire"],['stockInitial','Stock initial'],
    ['seuil',"Seuil d'alerte"],['notes','Notes']],
  Recettes: [['produitId','Produit (ID)'],['ingredientId','Ingrédient (ID)'],['qte','Quantité par unité']],
  Employes: [['id','ID'],['nom','Nom'],['actif','Actif'],['role','Rôle'],['notes','Notes'],['mdp','Mot de passe'],['salaire','Salaire hebdo'],['prime','Prime (%)']],
  Operations: [['id','ID'],['date','Date'],['employeId','Employé (ID)'],['articleId','Article (ID)'],
    ['action','Action'],['qte','Quantité'],['prixCatalogue','Prix catalogue'],['prixApplique','Prix appliqué'],
    ['montant','Montant'],['contratId','Contrat (ID)'],['client','Client / fournisseur'],['paiement','Paiement'],['notes','Notes']],
  Depenses: [['id','ID'],['date','Date'],['employeId','Déclaré par (ID)'],['categorie','Catégorie'],
    ['montant','Montant'],['beneficiaire','Bénéficiaire'],['paiement','Paiement'],['notes','Notes']],
  Contrats: [['id','ID'],['date','Date'],['client','Client'],['articleId','Article (ID)'],['qteCommandee','Quantité commandée'],
    ['prixUnitaire','Prix unitaire'],['statut','Statut'],['echeance','Échéance'],['notes','Notes']],
  Missives: [['id','ID'],['date','Date'],['expediteur','Expéditeur'],['destinataire','Destinataire'],['message','Message'],
    ['notePar','Noté par'],['statut','Statut'],['dateTraitement','Date de traitement'],['notes','Notes']],
  Bilans: [['id','ID'],['debut','Début'],['fin','Fin'],['ventes','Ventes'],['achats','Rachats'],['depenses','Dépenses'],
    ['resultat','Résultat'],['fabrique','Unités fabriquées'],['meilleureVente','Meilleure vente'],
    ['commentaire','Commentaire'],['genereLe','Généré le']],
  Paliers: [['produitId','Produit (ID)'],['qteMin','À partir de (quantité)'],['prixUnitaire','Prix unitaire']],
  Menus: [['id','ID'],['nom','Nom'],['plats','Plats (JSON)'],['prix','Prix du menu'],['actif','Actif'],['notes','Notes']]
};
const PREFIX = { Operations:'OP', Depenses:'DP', Contrats:'CT', Missives:'MS', Bilans:'BL', Employes:'E', Menus:'MN' };
const DATE_KEYS = { date:1, debut:1, fin:1, echeance:1, genereLe:1 };

/* ───────────────────────── Web app ───────────────────────── */

/*
 * Le site est hébergé sur GitHub Pages (dossier docs/) ; il appelle ce serveur par doPost.
 * Seules ces fonctions peuvent être appelées depuis le site : setup, les versements automatiques
 * et les autres fonctions de maintenance ne se lancent que depuis l'éditeur ou les déclencheurs.
 */
function fonctionsPubliques_() {
  return { connexion: connexion, deconnexion: deconnexion, listeComptes: listeComptes, api: api };
}
function doPost(e) {
  let reponse;
  try {
    const q = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const fn = fonctionsPubliques_()[q.fn];
    if (!fn) throw new Error('Fonction inconnue : ' + q.fn);
    reponse = { ok: true, data: fn.apply(null, Array.isArray(q.args) ? q.args : []) };
  } catch (err) {
    reponse = { ok: false, erreur: String(err && err.message || err) };
  }
  return ContentService.createTextOutput(JSON.stringify(reponse)).setMimeType(ContentService.MimeType.JSON);
}
function doGet() {
  return ContentService.createTextOutput(JSON.stringify({ ok: true, data: APP_NAME + ' — serveur en ligne' })).setMimeType(ContentService.MimeType.JSON);
}

/* ───────────────────────── Installation ───────────────────────── */

function setup() {
  const props = PropertiesService.getScriptProperties();
  const existing = props.getProperty('DB_ID');
  if (existing) {
    try {
      const url = SpreadsheetApp.openById(existing).getUrl();
      Logger.log('Base déjà installée : ' + url);
      return url;
    } catch (e) { /* base supprimée : on recrée */ }
  }
  const ss = SpreadsheetApp.create(APP_NAME + ' — Base');
  Object.keys(SCHEMA).forEach(function (name, i) {
    const sh = i === 0 ? ss.getSheets()[0].setName(name) : ss.insertSheet(name);
    const cols = SCHEMA[name];
    sh.getRange(1, 1, 1, cols.length).setValues([cols.map(function (c) { return c[1]; })])
      .setFontWeight('bold').setBackground('#3b2a1a').setFontColor('#f3e6c8');
    sh.setFrozenRows(1);
  });
  props.setProperty('DB_ID', ss.getId());

  const seedMap = { Articles:'articles', Recettes:'recettes', Employes:'employes', Operations:'operations',
    Depenses:'depenses', Contrats:'contrats', Missives:'missives' };
  Object.keys(seedMap).forEach(function (name) { appendRows_(ss, name, SEED[seedMap[name]] || []); });
  ensureComptes_(ss);

  // Bilans d'origine : on recalcule les chiffres à partir des opérations importées
  const t = readAll_(ss);
  const bilans = (SEED.bilans || []).map(function (b) {
    return Object.assign({}, b, bilanFigures_(t, b.debut, b.fin), { genereLe: isoNow_() });
  });
  appendRows_(ss, 'Bilans', bilans);

  Logger.log('Base créée : ' + ss.getUrl());
  return ss.getUrl();
}

/* ───────────────────────── Accès aux données ───────────────────────── */

let DB_ = null;   // le classeur n'est ouvert qu'une fois par appel
function db_() {
  if (DB_) return DB_;
  const id = PropertiesService.getScriptProperties().getProperty('DB_ID');
  if (!id) throw new Error("La base n'est pas installée : exécute la fonction setup() une fois depuis l'éditeur.");
  DB_ = SpreadsheetApp.openById(id);
  return DB_;
}

function tz_() { return Session.getScriptTimeZone() || 'Europe/Paris'; }
function isoNow_() { return Utilities.formatDate(new Date(), tz_(), "yyyy-MM-dd'T'HH:mm:ss"); }

function toCell_(key, v) {
  if (DATE_KEYS[key] && typeof v === 'string' && /^\d{4}-\d\d-\d\d/.test(v)) {
    const s = v.length === 10 ? v + 'T00:00:00' : v.slice(0, 19);
    return Utilities.parseDate(s, tz_(), "yyyy-MM-dd'T'HH:mm:ss");
  }
  return v === undefined || v === null ? '' : v;
}

function fromCell_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, tz_(), "yyyy-MM-dd'T'HH:mm:ss");
  return v;
}

function appendRows_(ss, name, objs) {
  if (!objs.length) return;
  const cols = SCHEMA[name];
  const sh = ss.getSheetByName(name);
  const rows = objs.map(function (o) { return cols.map(function (c) { return toCell_(c[0], o[c[0]]); }); });
  sh.getRange(sh.getLastRow() + 1, 1, rows.length, cols.length).setValues(rows);
}

function readTable_(ss, name) {
  const cols = SCHEMA[name];
  const sh = ss.getSheetByName(name);
  if (!sh) return [];
  const n = sh.getLastRow() - 1;
  if (n < 1) return [];
  return sh.getRange(2, 1, n, cols.length).getValues()
    .filter(function (r) { return r.some(function (x) { return x !== ''; }); })
    .map(function (r) {
      const o = {};
      cols.forEach(function (c, i) { o[c[0]] = fromCell_(r[i]); });
      return o;
    });
}

function readAll_(ss) {
  const t = {};
  Object.keys(SCHEMA).forEach(function (name) { t[name] = readTable_(ss, name); });
  return t;
}

function findRow_(ss, name, id) {
  const sh = ss.getSheetByName(name);
  const n = sh.getLastRow() - 1;
  if (n < 1) return -1;
  const ids = sh.getRange(2, 1, n, 1).getValues();
  for (let i = 0; i < ids.length; i++) if (String(ids[i][0]) === String(id)) return i + 2;
  return -1;
}

function upsert_(ss, name, obj) {
  const cols = SCHEMA[name];
  const row = cols.map(function (c) { return toCell_(c[0], obj[c[0]]); });
  const r = findRow_(ss, name, obj.id);
  const sh = ss.getSheetByName(name);
  if (r > 0) sh.getRange(r, 1, 1, cols.length).setValues([row]);
  else sh.getRange(sh.getLastRow() + 1, 1, 1, cols.length).setValues([row]);
}

function nextId_(rows, prefix, width) {
  let max = 0;
  rows.forEach(function (r) {
    const m = String(r.id).match(/(\d+)$/);
    if (m && String(r.id).indexOf(prefix) === 0) max = Math.max(max, Number(m[1]));
  });
  return prefix + String(max + 1).padStart(width || 4, '0');
}

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { return fn(); } finally { lock.releaseLock(); }
}

function num_(v) { const n = Number(String(v).replace(',', '.')); return isFinite(n) ? n : 0; }

/* ───────────────────────── Comptes & sessions ───────────────────────── */

const MDP_DEFAUT = '0000';
const SESSION_S = 6 * 60 * 60;   // 6 heures, prolongées à chaque action
let MOI_ = null;                  // compte connecté pendant l'appel en cours

const API_ = {
  getState: getState_, addOperations: addOperations_, deleteRecord: deleteRecord_, saveArticle: saveArticle_,
  saveRecette: saveRecette_, saveEmploye: saveEmploye_, addDepense: addDepense_, saveContrat: saveContrat_,
  addMissive: addMissive_, setMissiveStatut: setMissiveStatut_, genererBilan: genererBilan_, setBilanAuto: setBilanAuto_,
  creerCompte: creerCompte_, changerMdp: changerMdp_, savePrix: savePrix_, supprimerArticle: supprimerArticle_, supprimerRecette: supprimerRecette_,
  nouvelleRecette: nouvelleRecette_, cartePdf: cartePdf_, saveMenu: saveMenu_, supprimerMenu: supprimerMenu_,
  verserSalaires: function (lundi) { return verserSalaires_(lundi, false); }, setSalairesAuto: setSalairesAuto_,
  setLoyerTaxe: setLoyerTaxe_, preleverCharges: function (lundi) { return preleverCharges_(lundi, false); }, setChargesAuto: setChargesAuto_
};

function norm_(s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase(); }
/** Gestionnaire : « Gestionnaire », ou « Directeur / Directrice » (même pouvoir). */
function estGestion_(role) { return /gestion|directeur|directrice/i.test(String(role || '')); }
function estIntendant_(role) { return /intendan/i.test(String(role || '')); }
/** Rôle « encadrant » : gestionnaire ou intendant. */
function estCadre_(role) { return estGestion_(role) || estIntendant_(role); }
function exigerGestion_(quoi) { if (!MOI_ || !MOI_.gestion) throw new Error('Seul un gestionnaire peut ' + quoi + '.'); }

/* Mots de passe : empreinte « h$sel$hash » (SHA-256 répété) ; un ancien code en clair est accepté puis chiffré. */
function hacherMdp_(mdp) {
  const sel = Utilities.getUuid().slice(0, 8);
  let h = sel + '|' + mdp;
  for (let i = 0; i < 50; i++) h = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, h, Utilities.Charset.UTF_8));
  return 'h$' + sel + '$' + h;
}
function verifierMdp_(stocke, mdp) {
  stocke = String(stocke || '');
  if (stocke.indexOf('h$') !== 0) return stocke !== '' && stocke === String(mdp);
  const p = stocke.split('$');
  let h = p[1] + '|' + String(mdp);
  for (let i = 0; i < 50; i++) h = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, h, Utilities.Charset.UTF_8));
  return h === p.slice(2).join('$');
}

/** Ajoute la colonne « Mot de passe » (en texte clair, au format texte) et met 0000 aux comptes qui n'en ont pas. */
function ensureComptes_(ss) {
  const sh = ss.getSheetByName('Employes');
  const cles = SCHEMA.Employes.map(function (c) { return c[0]; });
  const col = cles.indexOf('mdp') + 1;
  const colS = cles.indexOf('salaire') + 1;
  const n = Math.max(sh.getLastRow() - 1, 0);
  sh.getRange(1, col, Math.max(sh.getMaxRows(), 2), 1).setNumberFormat('@');
  if (sh.getRange(1, col).getValue() !== 'Mot de passe') {
    sh.getRange(1, col).setValue('Mot de passe').setFontWeight('bold').setBackground('#3b2a1a').setFontColor('#f3e6c8');
  }
  if (sh.getRange(1, colS).getValue() !== 'Salaire hebdo') {
    sh.getRange(1, colS).setValue('Salaire hebdo').setFontWeight('bold').setBackground('#3b2a1a').setFontColor('#f3e6c8');
  }
  const colP = cles.indexOf('prime') + 1;
  if (sh.getRange(1, colP).getValue() !== 'Prime (%)') {
    sh.getRange(1, colP).setValue('Prime (%)').setFontWeight('bold').setBackground('#3b2a1a').setFontColor('#f3e6c8');
  }
  if (!n) return;
  const r = sh.getRange(2, col, n, 1);
  const v = r.getValues();
  let modif = false;
  v.forEach(function (x) {
    const s = String(x[0]).trim();
    if (s.indexOf('h$') === 0) return;
    x[0] = hacherMdp_(s === '' ? MDP_DEFAUT : s); modif = true;   // code en clair ou vide : on le chiffre
  });
  if (modif) r.setValues(v);
}

/** Connexion : renvoie un jeton de session. */
function connexion(nom, mdp) {
  const ss = db_();
  ensureComptes_(ss);
  const cache = CacheService.getScriptCache(), cleEssais = 'essais_' + norm_(nom);
  const essais = Number(cache.get(cleEssais) || 0);
  if (essais >= 5) throw new Error('Trop de tentatives : réessaie dans 10 minutes.');
  const e = readTable_(ss, 'Employes').filter(function (x) { return norm_(x.nom) === norm_(nom); })[0];
  if (!e || e.actif !== 'Oui' || !verifierMdp_(e.mdp, mdp)) {
    cache.put(cleEssais, String(essais + 1), 600);
    Utilities.sleep(800);
    throw new Error('Nom ou mot de passe incorrect.');
  }
  cache.remove(cleEssais);
  const jeton = Utilities.getUuid();
  CacheService.getScriptCache().put('S_' + jeton, e.id, SESSION_S);
  return { jeton: jeton, nom: e.nom };
}

function deconnexion(jeton) {
  if (jeton) CacheService.getScriptCache().remove('S_' + jeton);
  return true;
}

/** Noms des comptes actifs, pour le menu déroulant de l'écran de connexion (aucune autre donnée). */
function listeComptes() {
  return readTable_(db_(), 'Employes')
    .filter(function (e) { return e.actif === 'Oui' && String(e.nom).trim(); })
    .map(function (e) { return String(e.nom); });
}

function session_(jeton) {
  if (!jeton) throw new Error('SESSION');
  const cache = CacheService.getScriptCache();
  const id = cache.get('S_' + jeton);
  if (!id) throw new Error('SESSION');
  const e = readTable_(db_(), 'Employes').filter(function (x) { return x.id === id; })[0];
  if (!e || e.actif !== 'Oui') { cache.remove('S_' + jeton); throw new Error('SESSION'); }
  cache.put('S_' + jeton, id, SESSION_S);
  return { id: e.id, nom: e.nom, role: e.role, gestion: estGestion_(e.role), intendant: estIntendant_(e.role) };
}

/** Point d'entrée unique de l'interface : vérifie la session puis lance l'action demandée. */
/** Crée les onglets ajoutés depuis l'installation (ex. Paliers) dans une base existante. */
function ensureFeuilles_(ss) {
  const props = PropertiesService.getScriptProperties();
  const cle = Object.keys(SCHEMA).join(',');
  if (props.getProperty('SCHEMA_OK') === cle) return;
  Object.keys(SCHEMA).forEach(function (name) {
    if (ss.getSheetByName(name)) return;
    const sh = ss.insertSheet(name);
    const cols = SCHEMA[name];
    sh.getRange(1, 1, 1, cols.length).setValues([cols.map(function (c) { return c[1]; })])
      .setFontWeight('bold').setBackground('#3b2a1a').setFontColor('#f3e6c8');
    sh.setFrozenRows(1);
  });
  props.setProperty('SCHEMA_OK', cle);
}

function api(jeton, action, args) {
  ensureFeuilles_(db_());
  purgerHistorique_();
  MOI_ = session_(jeton);
  const fn = API_[action];
  if (!fn) throw new Error('Action inconnue : ' + action);
  return fn.apply(null, args || []);
}

function creerCompte_(c) {
  return withLock_(function () {
    const ss = db_();
    ensureComptes_(ss);
    const t = readAll_(ss);
    const nom = String(c.nom || '').trim();
    if (!nom) throw new Error('Indique le nom du compagnon.');
    if (t.Employes.some(function (x) { return norm_(x.nom) === norm_(nom); })) throw new Error('Ce nom est déjà pris.');
    if (!estCadre_(MOI_.role)) throw new Error('Seuls le gestionnaire et l\'intendant peuvent créer des comptes.');
    const role = String(c.role || 'Employé').trim() || 'Employé';
    if (estCadre_(role) && !estGestion_(MOI_.role)) throw new Error('Seul un gestionnaire peut créer un compte gestionnaire ou intendant.');
    const mdp = String(c.mdp || MDP_DEFAUT);
    if (mdp.length < 4) throw new Error('Le mot de passe doit faire au moins 4 caractères.');
    const salaire = num_(c.salaire);
    if (salaire < 0) throw new Error('Salaire invalide.');
    if (salaire && !estGestion_(MOI_.role)) throw new Error('Seul un gestionnaire peut fixer un salaire.');
    const prime = num_(c.prime);
    if (prime < 0 || prime > 100) throw new Error('La prime doit être un pourcentage entre 0 et 100.');
    if (prime && !estGestion_(MOI_.role)) throw new Error('Seul un gestionnaire peut fixer une prime.');
    upsert_(ss, 'Employes', { id: nextId_(t.Employes, 'E', 2), nom: nom, actif: 'Oui', role: role, notes: c.notes || '', mdp: hacherMdp_(mdp), salaire: salaire, prime: prime });
    return getState_();
  });
}

/** Le compte connecté peut-il gérer ce compte ? Gestionnaire : tous ; intendant : les comptes qui ne sont ni gestionnaire ni intendant. */
function peutGerer_(e) {
  if (MOI_.gestion) return true;
  return MOI_.intendant && !estCadre_(e.role);
}
/** Change le mot de passe : le sien (avec l'ancien), ou celui d'un autre si on peut gérer ce compte. */
function changerMdp_(cibleId, ancien, nouveau) {
  return withLock_(function () {
    const ss = db_();
    ensureComptes_(ss);
    const id = cibleId || MOI_.id;
    const e = readTable_(ss, 'Employes').filter(function (x) { return x.id === id; })[0];
    if (!e) throw new Error('Compte introuvable.');
    if (id === MOI_.id) {
      if (!verifierMdp_(e.mdp, ancien)) throw new Error('Ancien mot de passe incorrect.');
    } else if (!peutGerer_(e)) {
      throw new Error('Tu ne peux pas changer le mot de passe de ce compte.');
    }
    nouveau = String(nouveau || '');
    if (nouveau.length < 4) throw new Error('Le mot de passe doit faire au moins 4 caractères.');
    e.mdp = hacherMdp_(nouveau);
    CacheService.getScriptCache().remove('essais_' + norm_(e.nom));
    upsert_(ss, 'Employes', e);
    return getState_();
  });
}

/* ───────────────────────── Calculs ───────────────────────── */

function compute_(t) {
  const art = {}, rec = {};
  t.Articles.forEach(function (a) {
    art[a.id] = { id: a.id, stock: num_(a.stockInitial), fabrique: 0, achete: 0, vendu: 0, consomme: 0, ajuste: 0, ca: 0 };
  });
  t.Recettes.forEach(function (r) { (rec[r.produitId] = rec[r.produitId] || []).push(r); });

  const emp = {};
  t.Employes.forEach(function (e) { emp[e.id] = { ventes: 0, achats: 0, fabrique: 0, depenses: 0, nbOps: 0 }; });
  const fin = { ventes: 0, achats: 0, depenses: 0, depensesAttente: 0, impayes: 0 };
  const semaines = {};
  const contratLivre = {};

  t.Operations.forEach(function (o) {
    const a = art[o.articleId]; if (!a) return;
    const q = num_(o.qte), m = num_(o.montant);
    const e = emp[o.employeId]; if (e) e.nbOps++;
    const wk = weekKey_(o.date);
    semaines[wk] = semaines[wk] || { ventes: 0, sorties: 0 };
    if (o.action === 'Vente') {
      a.stock -= q; a.vendu += q; a.ca += m; fin.ventes += m; semaines[wk].ventes += m;
      if (e) e.ventes += m;
      if (o.paiement && o.paiement !== 'Payé') fin.impayes += m;
      if (o.contratId) contratLivre[o.contratId] = (contratLivre[o.contratId] || 0) + q;
    } else if (o.action === 'Rachat') {
      a.stock += q; a.achete += q; fin.achats += m; semaines[wk].sorties += m;
      if (e) e.achats += m;
    } else if (o.action === 'Fabrication') {
      a.stock += q; a.fabrique += q; if (e) e.fabrique += q;
      (rec[o.articleId] || []).forEach(function (r) {
        const ing = art[r.ingredientId]; if (!ing) return;
        const c = q * num_(r.qte); ing.stock -= c; ing.consomme += c;
      });
    } else if (o.action === 'Ajustement') {
      a.stock += q; a.ajuste += q;
    }
  });

  fin.salaires = 0;
  t.Depenses.forEach(function (d) {
    const m = num_(d.montant);
    fin.depenses += m;
    if (d.categorie === 'Salaire') fin.salaires += m;
    if (d.categorie === 'Salaire' && d.paiement && d.paiement !== 'Payé') fin.salairesAttente = (fin.salairesAttente || 0) + m;
    if (d.paiement && d.paiement !== 'Payé') fin.depensesAttente += m;
    const e = emp[d.employeId]; if (e) e.depenses += m;
    const wk = weekKey_(d.date);
    semaines[wk] = semaines[wk] || { ventes: 0, sorties: 0 };
    semaines[wk].sorties += m;
  });
  fin.resultat = fin.ventes - fin.achats - fin.depenses;
  fin.autresDepenses = fin.depenses - fin.salaires;
  fin.masseSalariale = t.Employes.reduce(function (s, e) { return s + (e.actif === 'Oui' ? num_(e.salaire) : 0); }, 0);

  const byId = {}; t.Articles.forEach(function (a) { byId[a.id] = a; });
  let alertes = 0, valeurProduits = 0, valeurIngredients = 0;
  const articles = t.Articles.map(function (a) {
    const s = art[a.id];
    const lignes = rec[a.id] || [];
    const coutRecette = lignes.length
      ? lignes.reduce(function (acc, r) { return acc + num_(r.qte) * num_((byId[r.ingredientId] || {}).prixAchat); }, 0)
      : 0;
    // Un prix d'achat saisi (> 0) prime sur le coût calculé d'après la recette.
    const cout = num_(a.prixAchat) > 0 ? num_(a.prixAchat) : coutRecette;
    let faisable = null;
    if (lignes.length) {
      faisable = Infinity;
      lignes.forEach(function (r) {
        const ing = art[r.ingredientId];
        faisable = Math.min(faisable, ing && num_(r.qte) > 0 ? Math.max(0, Math.floor(ing.stock / num_(r.qte))) : 0);
      });
    }
    const seuil = num_(a.seuil);
    let statut = 'OK';
    if (s.stock < 0) statut = 'Négatif';
    else if (s.stock <= seuil) statut = a.type === 'Produit' && lignes.length ? 'À produire' : 'À racheter';
    const jamaisUtilise = !s.achete && !s.consomme && !s.fabrique && !s.vendu && !s.ajuste && !num_(a.stockInitial);
    if (statut !== 'OK' && jamaisUtilise) statut = 'Non suivi';
    if (a.actif === 'Oui' && statut !== 'OK' && statut !== 'Non suivi') alertes++;
    const valeur = a.type === 'Produit' ? Math.max(0, s.stock) * num_(a.prixVente) : Math.max(0, s.stock) * num_(a.prixAchat);
    if (a.type === 'Produit') valeurProduits += valeur; else valeurIngredients += valeur;
    return Object.assign({}, s, {
      cout: round2_(cout), coutRecette: round2_(coutRecette), marge: round2_(num_(a.prixVente) - cout),
      faisable: faisable, statut: statut, valeur: round2_(valeur)
    });
  });

  const contrats = t.Contrats.map(function (c) {
    const livre = contratLivre[c.id] || 0;
    return { id: c.id, livre: livre, reste: Math.max(0, num_(c.qteCommandee) - livre),
      total: round2_(num_(c.qteCommandee) * num_(c.prixUnitaire)) };
  });

  const weeks = Object.keys(semaines).sort().slice(-10).map(function (k) {
    return { semaine: k, ventes: round2_(semaines[k].ventes), sorties: round2_(semaines[k].sorties) };
  });

  return {
    articles: articles, employes: emp, finances: roundAll_(fin), semaines: weeks, contrats: contrats,
    alertes: alertes, valeurProduits: round2_(valeurProduits), valeurIngredients: round2_(valeurIngredients),
    missivesNonLues: t.Missives.filter(function (m) { return m.statut === 'Nouveau'; }).length,
    paie: { cette: etatPaie_(t, lundi_(0)), derniere: etatPaie_(t, lundi_(-1)) },
    charges: { cette: etatCharges_(t, lundi_(0)), derniere: etatCharges_(t, lundi_(-1)) }
  };
}

/* ───────────────────────── Salaires hebdomadaires ───────────────────────── */

/** Lundi (AAAA-MM-JJ) de la semaine en cours (decalage 0) ou d'une semaine précédente (-1, -2…). */
function lundi_(decalage) {
  const d = new Date(Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd') + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() - (d.getUTCDay() + 6) % 7 + 7 * (decalage || 0));
  return d.toISOString().slice(0, 10);
}
function cleSalaire_(lundi) { return 'Salaire hebdo · semaine du ' + lundi.slice(8, 10) + '/' + lundi.slice(5, 7) + '/' + lundi.slice(0, 4); }

/** Pour une semaine : qui a déjà été payé (par nom de bénéficiaire). */
function etatPaie_(t, lundi) {
  const S = semaineCompta_(t, lundi);
  return { lundi: lundi, verses: S.basesVersees, primesVersees: S.primesVersees, primes: S.primes, net: S.net, taxe: S.taxePrelevee || S.taxeDue };
}
function clePrime_(lundi) { return 'Prime hebdo · semaine du ' + lundi.slice(8, 10) + '/' + lundi.slice(5, 7) + '/' + lundi.slice(0, 4); }

/**
 * Comptes d'une semaine (du lundi au dimanche), dans l'ordre :
 * ventes − rachats − autres dépenses − salaires de base − loyer = bénéfice avant taxe ;
 * taxe (% de ce bénéfice s'il est positif) ; bénéfice net = avant taxe − taxe ;
 * prime de chaque compagnon = son % du bénéfice net (s'il est positif).
 * Ce qui n'est pas encore versé ou prélevé est compté à sa valeur prévue.
 */
function semaineCompta_(t, lundi) {
  const R = reglages_();
  const cs = cleSalaire_(lundi), cp = clePrime_(lundi), cl = cleCharge_('Loyer', lundi), ct = cleCharge_('Taxe', lundi);
  let ventes = 0, achats = 0, autres = 0, loyer = 0, taxe = 0;
  const basesV = {}, primesV = {};
  t.Depenses.forEach(function (d) {
    const m = num_(d.montant);
    if (d.notes === cs) { basesV[d.beneficiaire] = (basesV[d.beneficiaire] || 0) + m; return; }
    if (d.notes === cp) { primesV[d.beneficiaire] = (primesV[d.beneficiaire] || 0) + m; return; }
    if (d.notes === cl) { loyer += m; return; }
    if (d.notes === ct) { taxe += m; return; }
    if (weekKey_(d.date) === lundi) autres += m;
  });
  t.Operations.forEach(function (o) {
    if (weekKey_(o.date) !== lundi) return;
    if (o.action === 'Vente') ventes += num_(o.montant);
    if (o.action === 'Rachat') achats += num_(o.montant);
  });
  const actifs = t.Employes.filter(function (e) { return e.actif === 'Oui'; });
  const attendu = {};
  actifs.forEach(function (e) { if (num_(e.salaire) > 0) attendu[e.nom] = num_(e.salaire); });
  let bases = 0;
  Object.keys(Object.assign({}, attendu, basesV)).forEach(function (n) { bases += Math.max(attendu[n] || 0, basesV[n] || 0); });
  const avantTaxe = round2_(ventes - achats - autres - bases - (loyer || R.loyer));
  const taxeDue = round2_(Math.max(0, avantTaxe) * R.taxe / 100);
  const net = round2_(avantTaxe - (taxe || taxeDue));
  const primes = {};
  actifs.forEach(function (e) { const p = num_(e.prime); if (p > 0) primes[e.nom] = round2_(Math.max(0, net) * p / 100); });
  return { lundi: lundi, ventes: round2_(ventes), achats: round2_(achats), autres: round2_(autres), bases: round2_(bases),
    loyerPreleve: round2_(loyer), loyerPrevu: R.loyer, taxePrelevee: round2_(taxe), taxeDue: taxeDue, tauxTaxe: R.taxe,
    benefice: avantTaxe, net: net, basesVersees: basesV, primes: primes, primesVersees: primesV };
}

/** Pour chaque bilan : taxe déjà prélevée et taxe restant à payer sur les semaines qu'il couvre. */
function taxesBilans_(t) {
  const out = {};
  t.Bilans.forEach(function (b) {
    let l = weekKey_(b.debut);
    const fin = weekKey_(b.fin);
    let due = 0, prelevee = 0, n = 0;
    while (l <= fin && n < 60) {
      const S = semaineCompta_(t, l);
      prelevee += S.taxePrelevee; if (!S.taxePrelevee) due += S.taxeDue; n++;
      const d = new Date(l + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + 7); l = d.toISOString().slice(0, 10);
    }
    out[b.id] = { due: round2_(due), prelevee: round2_(prelevee), semaines: n, taux: reglages_().taxe };
  });
  return out;
}

/** Verse le salaire de la semaine (une dépense « Salaire » par compagnon actif), sans doublon. */
function verserSalaires_(lundi, auto) {
  return withLock_(function () {
    if (!auto && (!MOI_ || !estGestion_(MOI_.role))) throw new Error('Seul un gestionnaire peut verser les salaires.');
    if (!/^\d{4}-\d\d-\d\d$/.test(String(lundi))) throw new Error('Semaine invalide.');
    const ss = db_();
    ensureComptes_(ss);
    const t = readAll_(ss);
    const deja = etatPaie_(t, lundi).verses;
    const dimanche = new Date(lundi + 'T12:00:00Z'); dimanche.setUTCDate(dimanche.getUTCDate() + 6);
    const finSemaine = dimanche.toISOString().slice(0, 10) + 'T20:00:00';
    const maintenant = isoNow_();
    const date = maintenant < finSemaine ? maintenant : finSemaine;
    let id = nextId_(t.Depenses, 'DP');
    const nouvelles = [], ignores = [];
    t.Employes.forEach(function (e) {
      const s = num_(e.salaire);
      if (e.actif !== 'Oui' || !(s > 0)) return;
      if (deja[e.nom]) { ignores.push(e.nom); return; }
      nouvelles.push({ id: id, date: date, employeId: MOI_ ? MOI_.id : '', categorie: 'Salaire', montant: s, beneficiaire: e.nom, paiement: 'Payé', notes: cleSalaire_(lundi) });
      id = nextId_([{ id: id }], 'DP');
    });
    // Primes : % du bénéfice net de la semaine (calculé avec les salaires de base, le loyer et la taxe)
    const S = semaineCompta_(t, lundi);
    t.Employes.forEach(function (e) {
      const p = S.primes[e.nom];
      if (e.actif !== 'Oui' || !(p > 0) || S.primesVersees[e.nom]) return;
      nouvelles.push({ id: id, date: date, employeId: MOI_ ? MOI_.id : '', categorie: 'Salaire', montant: p, beneficiaire: e.nom, paiement: 'Payé', notes: clePrime_(lundi) });
      id = nextId_([{ id: id }], 'DP');
    });
    appendRows_(ss, 'Depenses', nouvelles);
    return { verses: nouvelles.map(function (d) { return d.beneficiaire + (d.notes === clePrime_(lundi) ? ' prime' : '') + ' (' + d.montant + ')'; }), ignores: ignores, total: nouvelles.reduce(function (s, d) { return s + d.montant; }, 0), state: MOI_ ? getState_() : null };
  });
}

/** Déclencheur du lundi matin : verse les salaires de la semaine qui vient de s'achever. */
function salairesHebdoAuto() {
  MOI_ = null;
  verserSalaires_(lundi_(-1), true);
}

function setSalairesAuto_(actif) {
  if (!estGestion_(MOI_.role)) throw new Error('Seul un gestionnaire peut programmer les salaires.');
  ScriptApp.getProjectTriggers().forEach(function (tr) { if (tr.getHandlerFunction() === 'salairesHebdoAuto') ScriptApp.deleteTrigger(tr); });
  if (actif) ScriptApp.newTrigger('salairesHebdoAuto').timeBased().onWeekDay(ScriptApp.WeekDay.MONDAY).atHour(5).create();
  return getState_();
}

/* ───────────────────────── Loyer et taxe hebdomadaires ───────────────────────── */

/** Loyer (septimes / semaine) et taxe (% du bénéfice de la semaine), réglés par le gestionnaire. */
function reglages_() {
  const p = PropertiesService.getScriptProperties();
  return { loyer: num_(p.getProperty('LOYER_HEBDO')), taxe: num_(p.getProperty('TAXE_PCT')) };
}
function setLoyerTaxe_(r) {
  if (!estGestion_(MOI_.role)) throw new Error('Seul un gestionnaire peut régler le loyer et la taxe.');
  const loyer = Number(String(r.loyer).replace(',', '.')), taxe = Number(String(r.taxe).replace(',', '.'));
  if (String(r.loyer).trim() === '' || !isFinite(loyer) || loyer < 0) throw new Error('Loyer invalide.');
  if (String(r.taxe).trim() === '' || !isFinite(taxe) || taxe < 0 || taxe > 100) throw new Error('La taxe doit être un pourcentage entre 0 et 100.');
  PropertiesService.getScriptProperties().setProperties({ LOYER_HEBDO: String(round2_(loyer)), TAXE_PCT: String(round2_(taxe)) });
  return getState_();
}
function cleCharge_(type, lundi) { return type + ' hebdo · semaine du ' + lundi.slice(8, 10) + '/' + lundi.slice(5, 7) + '/' + lundi.slice(0, 4); }

/** Pour une semaine : loyer et taxe déjà prélevés, bénéfice de la semaine (hors taxe) et taxe due. */
function etatCharges_(t, lundi) { return semaineCompta_(t, lundi); }

/**
 * Prélève le loyer puis la taxe d'une semaine (une dépense « Loyer » et une « Taxe »), sans doublon.
 * La taxe porte sur le bénéfice de la semaine : ventes − rachats − dépenses (salaires et loyer compris), s'il est positif.
 */
function preleverCharges_(lundi, auto) {
  return withLock_(function () {
    if (!auto && (!MOI_ || !estGestion_(MOI_.role))) throw new Error('Seul un gestionnaire peut prélever le loyer et la taxe.');
    if (!/^\d{4}-\d\d-\d\d$/.test(String(lundi))) throw new Error('Semaine invalide.');
    const ss = db_();
    const t = readAll_(ss);
    const R = reglages_(), E = etatCharges_(t, lundi);
    const dimanche = new Date(lundi + 'T12:00:00Z'); dimanche.setUTCDate(dimanche.getUTCDate() + 6);
    const finSemaine = dimanche.toISOString().slice(0, 10) + 'T20:00:00';
    const maintenant = isoNow_();
    const date = maintenant < finSemaine ? maintenant : finSemaine;
    let id = nextId_(t.Depenses, 'DP');
    const nouvelles = [];
    const ajoute = function (cat, montant) {
      nouvelles.push({ id: id, date: date, employeId: MOI_ ? MOI_.id : '', categorie: cat, montant: round2_(montant), beneficiaire: cat === 'Loyer' ? 'Propriétaire' : 'Jarl', paiement: 'Payé', notes: cleCharge_(cat, lundi) });
      id = nextId_([{ id: id }], 'DP');
    };
    if (R.loyer > 0 && !E.loyerPreleve) ajoute('Loyer', R.loyer);
    if (R.taxe > 0 && !E.taxePrelevee && E.taxeDue > 0) ajoute('Taxe', E.taxeDue);
    appendRows_(ss, 'Depenses', nouvelles);
    return { preleves: nouvelles.map(function (d) { return d.categorie + ' (' + d.montant + ')'; }), state: MOI_ ? getState_() : null };
  });
}

/** Déclencheur du lundi matin : salaires (si le versement auto est activé), puis loyer et taxe de la semaine écoulée. */
function chargesHebdoAuto() {
  MOI_ = null;
  const lundi = lundi_(-1);
  if (hasTrigger_('salairesHebdoAuto')) verserSalaires_(lundi, true);
  preleverCharges_(lundi, true);
}
function setChargesAuto_(actif) {
  if (!estGestion_(MOI_.role)) throw new Error('Seul un gestionnaire peut programmer le loyer et la taxe.');
  ScriptApp.getProjectTriggers().forEach(function (tr) { if (tr.getHandlerFunction() === 'chargesHebdoAuto') ScriptApp.deleteTrigger(tr); });
  if (actif) ScriptApp.newTrigger('chargesHebdoAuto').timeBased().onWeekDay(ScriptApp.WeekDay.MONDAY).atHour(5).create();
  return getState_();
}

function weekKey_(iso) {
  // Lundi de la semaine (AAAA-MM-JJ)
  const d = new Date(String(iso).slice(0, 10) + 'T12:00:00Z');
  if (isNaN(d)) return '0000-00-00';
  const day = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - day);
  return d.toISOString().slice(0, 10);
}

function round2_(n) { return Math.round(n * 100) / 100; }

/** Paliers regroupés par produit, triés par quantité croissante. */
function paliersParProduit_(t) {
  const m = {};
  (t.Paliers || []).forEach(function (p) {
    if (!p.produitId || !(num_(p.qteMin) > 0)) return;
    (m[p.produitId] = m[p.produitId] || []).push({ qteMin: num_(p.qteMin), prix: num_(p.prixUnitaire) });
  });
  Object.keys(m).forEach(function (k) { m[k].sort(function (a, b) { return a.qteMin - b.qteMin; }); });
  return m;
}

/** Prix unitaire applicable pour une quantité : le palier le plus haut atteint, sinon le prix de base. */
function prixSelonQte_(paliers, base, q) {
  let prix = num_(base);
  (paliers || []).forEach(function (p) { if (q >= p.qteMin) prix = p.prix; });
  return prix;
}
function roundAll_(o) { const r = {}; Object.keys(o).forEach(function (k) { r[k] = round2_(o[k]); }); return r; }

function bilanFigures_(t, debut, fin) {
  const d0 = String(debut).slice(0, 10), d1 = String(fin).slice(0, 10);
  const inRange = function (x) { const d = String(x.date).slice(0, 10); return d >= d0 && d <= d1; };
  let ventes = 0, achats = 0, depenses = 0, fabrique = 0;
  const parArticle = {};
  t.Operations.filter(inRange).forEach(function (o) {
    const m = num_(o.montant), q = num_(o.qte);
    if (o.action === 'Vente') { ventes += m; parArticle[o.articleId] = (parArticle[o.articleId] || 0) + m; }
    if (o.action === 'Rachat') achats += m;
    if (o.action === 'Fabrication') fabrique += q;
  });
  let taxePrelevee = 0;
  t.Depenses.filter(inRange).forEach(function (d) {
    depenses += num_(d.montant);
    if (d.categorie === 'Taxe' || /^Taxe hebdo/.test(String(d.notes))) taxePrelevee += num_(d.montant);
  });
  // Taxe de la période : % du bénéfice (ventes − rachats − dépenses hors taxe) s'il est positif
  const taux = reglages_().taxe;
  const baseTaxe = round2_(ventes - achats - (depenses - taxePrelevee));
  const taxe = round2_(Math.max(0, baseTaxe) * taux / 100);
  let top = '', topV = 0;
  Object.keys(parArticle).forEach(function (k) { if (parArticle[k] > topV) { topV = parArticle[k]; top = k; } });
  const a = t.Articles.filter(function (x) { return x.id === top; })[0];
  return {
    ventes: round2_(ventes), achats: round2_(achats), depenses: round2_(depenses),
    resultat: round2_(ventes - achats - depenses), fabrique: fabrique,
    meilleureVente: a ? a.nom + ' (' + round2_(topV) + ')' : '',
    taxe: { taux: taux, base: baseTaxe, montant: taxe, prelevee: round2_(taxePrelevee), due: round2_(Math.max(0, taxe - taxePrelevee)) }
  };
}

/* ───────────────────────── API appelée par l'interface ───────────────────────── */

function getState_() {
  const ss = db_();
  const t = readAll_(ss);
  return {
    articles: t.Articles, recettes: t.Recettes, operations: t.Operations, paliers: t.Paliers || [],
    menus: (t.Menus || []).map(function (m) { let pl = []; try { pl = JSON.parse(m.plats || '[]'); } catch (e) { pl = []; } return { id: m.id, nom: m.nom, plats: pl, prix: num_(m.prix), actif: m.actif || 'Oui', notes: m.notes || '' }; }),
    employes: t.Employes.map(function (e) { return { id: e.id, nom: e.nom, actif: e.actif, role: e.role, notes: e.notes, salaire: num_(e.salaire), prime: num_(e.prime) }; }),
    moi: MOI_,
    depenses: t.Depenses, contrats: t.Contrats, missives: t.Missives,
    // Bilans recalculés à chaque chargement : toujours à jour avec le registre et les dépenses
    bilans: t.Bilans.map(function (b) { return Object.assign({}, b, bilanFigures_(t, b.debut, b.fin)); }),
    calc: compute_(t), dbUrl: MOI_ && MOI_.gestion ? ss.getUrl() : '', bilanAuto: hasTrigger_('bilanHebdoAuto'), salairesAuto: hasTrigger_('salairesHebdoAuto'),
    reglages: reglages_(), chargesAuto: hasTrigger_('chargesHebdoAuto')
  };
}

/**
 * Enregistre un « bon » de plusieurs lignes.
 * Si le stock est insuffisant et que forcer=false, rien n'est écrit et la liste des manques est renvoyée.
 */
function addOperations_(lignes, forcer) {
  return withLock_(function () {
    const ss = db_();
    const t = readAll_(ss);
    const calc = compute_(t);
    const stock = {}; calc.articles.forEach(function (a) { stock[a.id] = a.stock; });
    const byId = {}; t.Articles.forEach(function (a) { byId[a.id] = a; });
    const emps = {}; t.Employes.forEach(function (e) { emps[e.id] = e; });
    const ctr = {}; t.Contrats.forEach(function (c) { ctr[c.id] = c; });
    const rec = {}; t.Recettes.forEach(function (r) { (rec[r.produitId] = rec[r.produitId] || []).push(r); });
    const paliers = paliersParProduit_(t);

    if (!lignes || !lignes.length) throw new Error('Le bon est vide.');
    const manques = [];
    const ops = [];
    let id = nextId_(t.Operations, 'OP');
    // Le prix dégressif s'applique à la quantité totale d'un article vendu au prix catalogue dans le bon
    const qteBon = {};
    lignes.forEach(function (l) {
      const libre = l.prixApplique === '' || l.prixApplique === undefined || l.prixApplique === null;
      if (l.action === 'Vente' && libre && !l.contratId) qteBon[l.articleId] = (qteBon[l.articleId] || 0) + num_(l.qte);
    });
    lignes.forEach(function (l) {
      const a = byId[l.articleId];
      if (!a) throw new Error('Article inconnu.');
      l.employeId = MOI_.id;
      const q = num_(l.qte);
      if (l.action !== 'Ajustement' && !(q > 0)) throw new Error('Quantité invalide pour ' + a.nom + '.');
      if (l.action === 'Ajustement' && q === 0) throw new Error("L'ajustement doit être différent de 0.");
      if ((l.action === 'Vente' || l.action === 'Fabrication') && a.type !== 'Produit')
        throw new Error(a.nom + " est un ingrédient : on ne peut que le racheter ou l'ajuster.");
      if (l.action === 'Fabrication' && !(rec[a.id] || []).length)
        throw new Error(a.nom + " n'a pas de recette : renseigne-la dans l'Atelier.");

      if (l.action === 'Vente') {
        if (stock[a.id] < q) manques.push({ nom: a.nom, requis: q, dispo: stock[a.id] });
        stock[a.id] -= q;
      } else if (l.action === 'Fabrication') {
        rec[a.id].forEach(function (r) {
          const need = q * num_(r.qte);
          const ing = byId[r.ingredientId];
          if (stock[r.ingredientId] < need) manques.push({ nom: ing ? ing.nom : r.ingredientId, requis: need, dispo: stock[r.ingredientId], pour: a.nom });
          stock[r.ingredientId] -= need;
        });
        stock[a.id] += q;
      } else {
        stock[a.id] += q;
      }

      const c = l.contratId ? ctr[l.contratId] : null;
      const prixCat = l.action === 'Vente' ? prixSelonQte_(paliers[a.id], a.prixVente, l.contratId ? q : Math.max(q, qteBon[a.id] || 0)) : l.action === 'Rachat' ? num_(a.prixAchat) : 0;
      let prix = l.prixApplique !== '' && l.prixApplique !== undefined && l.prixApplique !== null ? num_(l.prixApplique)
        : (c ? num_(c.prixUnitaire) : prixCat);
      if (l.action === 'Fabrication' || l.action === 'Ajustement') prix = 0;
      ops.push({
        id: id, date: l.date || isoNow_(), employeId: l.employeId, articleId: a.id, action: l.action, qte: q,
        prixCatalogue: prixCat, prixApplique: prix, montant: round2_(q * prix) || 0, contratId: l.contratId || '',
        client: l.client || (c ? c.client : ''), paiement: (l.action === 'Vente' || l.action === 'Rachat') ? (l.paiement || 'Payé') : '',
        notes: l.notes || ''
      });
      id = nextId_([{ id: id }], 'OP');
    });

    if (manques.length && !forcer) return { ok: false, manques: manques };
    appendRows_(ss, 'Operations', ops);
    return { ok: true, state: getState_() };
  });
}

function deleteRecord_(table, id) {
  if (['Operations', 'Depenses', 'Contrats', 'Missives', 'Bilans'].indexOf(table) < 0) throw new Error('Table non autorisée.');
  if (['Operations', 'Depenses', 'Bilans'].indexOf(table) >= 0) exigerGestion_('effacer une ligne du registre, une dépense ou un bilan');
  return withLock_(function () {
    const ss = db_();
    const r = findRow_(ss, table, id);
    if (r > 0) ss.getSheetByName(table).deleteRow(r);
    return getState_();
  });
}

function saveArticle_(a) {
  exigerGestion_('modifier le catalogue');
  return withLock_(function () {
    const ss = db_();
    const t = readAll_(ss);
    if (!a.nom || !String(a.nom).trim()) throw new Error("L'article doit avoir un nom.");
    const dup = t.Articles.filter(function (x) { return x.id !== a.id && String(x.nom).toLowerCase() === String(a.nom).trim().toLowerCase(); });
    if (dup.length) throw new Error('Un article porte déjà ce nom.');
    if (!a.id) a.id = nextId_(t.Articles, a.type === 'Produit' ? 'P' : 'I', 2);
    upsert_(ss, 'Articles', {
      id: a.id, nom: String(a.nom).trim(), type: a.type, categorie: a.categorie || '', actif: a.actif || 'Oui',
      prixVente: num_(a.prixVente), prixAchat: num_(a.prixAchat), stockInitial: num_(a.stockInitial),
      seuil: num_(a.seuil), notes: a.notes || ''
    });
    if (Array.isArray(a.paliers)) ecrirePaliers_(ss, a.id, a.paliers);
    return getState_();
  });
}

/** Met à jour d'un coup les prix de plusieurs articles : [{ id, champ: 'prixVente' | 'prixAchat', prix }]. */
function savePrix_(liste) {
  exigerGestion_('changer les prix');
  return withLock_(function () {
    const ss = db_();
    const sh = ss.getSheetByName('Articles');
    const cols = SCHEMA.Articles.map(function (c) { return c[0]; });
    const n = sh.getLastRow() - 1;
    if (n < 1 || !liste || !liste.length) return getState_();
    const plage = sh.getRange(2, 1, n, cols.length);
    const vals = plage.getValues();
    const iId = cols.indexOf('id');
    const ligne = {}; vals.forEach(function (r, i) { ligne[String(r[iId])] = i; });
    liste.forEach(function (c) {
      if (c.champ !== 'prixVente' && c.champ !== 'prixAchat') throw new Error('Champ de prix inconnu.');
      const i = ligne[String(c.id)];
      if (i === undefined) throw new Error('Article introuvable : ' + c.id);
      const v = Number(String(c.prix).replace(',', '.'));
      if (String(c.prix).trim() === '' || !isFinite(v) || v < 0) throw new Error('Prix invalide pour ' + vals[i][cols.indexOf('nom')] + '.');
      vals[i][cols.indexOf(c.champ)] = Math.round(v * 100) / 100;
    });
    plage.setValues(vals);
    return getState_();
  });
}

/**
 * Supprime un article. S'il apparaît déjà dans le registre, une recette ou un contrat,
 * on ne l'efface pas (l'historique en dépend) : on propose de le désactiver.
 * mode = 'desactiver' pour le masquer des réserves sans rien perdre.
 */
function supprimerArticle_(id, mode) {
  exigerGestion_('retirer un article');
  return withLock_(function () {
    const ss = db_();
    const t = readAll_(ss);
    const a = t.Articles.filter(function (x) { return x.id === id; })[0];
    if (!a) throw new Error('Article introuvable.');
    if (mode === 'desactiver') {
      a.actif = 'Non';
      upsert_(ss, 'Articles', a);
      return { ok: true, desactive: true, state: getState_() };
    }
    const liens = {
      operations: t.Operations.filter(function (o) { return o.articleId === id; }).length,
      recettes: t.Recettes.filter(function (r) { return r.produitId === id || r.ingredientId === id; }).length,
      contrats: t.Contrats.filter(function (c) { return c.articleId === id; }).length
    };
    if (liens.operations || liens.recettes || liens.contrats) return { ok: false, nom: a.nom, liens: liens };
    const r = findRow_(ss, 'Articles', id);
    if (r > 0) ss.getSheetByName('Articles').deleteRow(r);
    if ((t.Paliers || []).some(function (p) { return p.produitId === id; })) ecrirePaliers_(ss, id, []);
    return { ok: true, state: getState_() };
  });
}

/** Remplace les paliers de prix d'un produit. */
function ecrirePaliers_(ss, produitId, liste) {
  const propres = [];
  const vus = {};
  liste.forEach(function (p) {
    if (String(p.qteMin).trim() === '' && String(p.prix).trim() === '') return;
    const q = Math.round(num_(p.qteMin)), prix = num_(p.prix);
    if (!(q >= 2)) throw new Error('Un palier doit commencer à 2 unités ou plus.');
    if (String(p.prix).trim() === '' || prix < 0) throw new Error('Prix invalide pour le palier dès ' + q + '.');
    if (vus[q]) throw new Error('Deux paliers commencent à ' + q + ' unités.');
    vus[q] = 1;
    propres.push({ produitId: produitId, qteMin: q, prixUnitaire: round2_(prix) });
  });
  const sh = ss.getSheetByName('Paliers');
  const garde = readTable_(ss, 'Paliers').filter(function (p) { return p.produitId !== produitId; });
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, SCHEMA.Paliers.length).clearContent();
  appendRows_(ss, 'Paliers', garde.concat(propres.sort(function (a, b) { return a.qteMin - b.qteMin; })));
}

/* ───────────────────────── Historique : 4 semaines au maximum ───────────────────────── */

const SEMAINES_HISTORIQUE = 4;
/** Remplace le contenu d'un onglet (hors en-tête) par ces lignes. */
function reecrire_(ss, name, rows) {
  const sh = ss.getSheetByName(name);
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, SCHEMA[name].length).clearContent();
  appendRows_(ss, name, rows);
}
/**
 * Une fois par semaine : efface ce qui date d'avant les 4 dernières semaines (semaine en cours comprise) —
 * registre, dépenses, bilans, missives traitées, contrats terminés ou refusés, onglets « Sauvegarde ».
 * Les réserves ne bougent pas : l'effet des lignes effacées sur le stock est reporté dans le « stock initial » des articles.
 * Les lignes du registre liées à un contrat encore en cours sont gardées (pour ne pas fausser les quantités livrées).
 */
function purgerHistorique_() {
  const debut = lundi_(-(SEMAINES_HISTORIQUE - 1));
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty('PURGE_HISTORIQUE') === debut) return;
  withLock_(function () {
    const ss = db_();
    const t = readAll_(ss);
    const vieux = function (d) { const j = String(d || '').slice(0, 10); return /^\d{4}-\d\d-\d\d$/.test(j) && j < debut; };
    const fini = function (c) { return c.statut === 'Terminé' || c.statut === 'Refusé'; };
    const contrats = t.Contrats.filter(function (c) { return !(fini(c) && vieux(c.date)); });
    const enCours = {}; contrats.forEach(function (c) { if (!fini(c)) enCours[c.id] = true; });
    const ops = t.Operations.filter(function (o) { return !vieux(o.date) || (o.contratId && enCours[o.contratId]); });
    const deps = t.Depenses.filter(function (d) { return !vieux(d.date); });
    const bilans = t.Bilans.filter(function (b) { return !vieux(b.fin); });
    const missives = t.Missives.filter(function (m) { return !(vieux(m.date) && m.statut === 'Traité'); });
    let n = 0;
    if (ops.length < t.Operations.length) {
      // report des stocks : stock calculé avec tout le registre − stock calculé avec ce qui reste
      const avant = {}, apres = {};
      compute_(t).articles.forEach(function (a) { avant[a.id] = a.stock; });
      compute_(Object.assign({}, t, { Operations: ops })).articles.forEach(function (a) { apres[a.id] = a.stock; });
      t.Articles.forEach(function (a) {
        const d = round2_((avant[a.id] || 0) - (apres[a.id] || 0));
        if (d) { a.stockInitial = round2_(num_(a.stockInitial) + d); upsert_(ss, 'Articles', a); }
      });
      reecrire_(ss, 'Operations', ops); n += t.Operations.length - ops.length;
    }
    if (deps.length < t.Depenses.length) { reecrire_(ss, 'Depenses', deps); n += t.Depenses.length - deps.length; }
    if (bilans.length < t.Bilans.length) { reecrire_(ss, 'Bilans', bilans); n += t.Bilans.length - bilans.length; }
    if (missives.length < t.Missives.length) { reecrire_(ss, 'Missives', missives); n += t.Missives.length - missives.length; }
    if (contrats.length < t.Contrats.length) { reecrire_(ss, 'Contrats', contrats); n += t.Contrats.length - contrats.length; }
    ss.getSheets().forEach(function (sh) { if (/^Sauvegarde/i.test(sh.getName())) { ss.deleteSheet(sh); n++; } });
    props.setProperty('PURGE_HISTORIQUE', debut);
    if (n) Logger.log('Historique : ' + n + ' élément(s) d\'avant le ' + debut + ' effacé(s).');
  });
}

/* ───────────────────────── Menus (plusieurs confiseries vendues ensemble, à un prix choisi) ───────────────────────── */

/** m = { id, nom, plats: [{ articleId, qte }], prix, actif, notes } — réservé au gestionnaire, comme le catalogue. */
function saveMenu_(m) {
  exigerGestion_('modifier les menus');
  return withLock_(function () {
    const ss = db_();
    ensureFeuilles_(ss);
    const t = readAll_(ss);
    const nom = String(m.nom || '').trim();
    if (!nom) throw new Error('Donne un nom au menu.');
    if ((t.Menus || []).some(function (x) { return x.id !== m.id && norm_(x.nom) === norm_(nom); })) throw new Error('Un menu porte déjà ce nom.');
    const arts = {}; t.Articles.forEach(function (a) { arts[a.id] = a; });
    const vus = {};
    const plats = (Array.isArray(m.plats) ? m.plats : []).filter(function (p) { return p && p.articleId; }).map(function (p) {
      const a = arts[p.articleId];
      if (!a || a.type !== 'Produit') throw new Error('Choisis des confiseries du catalogue pour chaque plat.');
      if (vus[a.id]) throw new Error(a.nom + ' est présent deux fois : augmente plutôt sa quantité.');
      vus[a.id] = true;
      const q = Math.round(num_(p.qte));
      if (!(q > 0)) throw new Error('Quantité invalide pour ' + a.nom + '.');
      return { articleId: a.id, qte: q };
    });
    if (!plats.length) throw new Error('Ajoute au moins un plat au menu.');
    const prix = Number(String(m.prix).replace(',', '.'));
    if (String(m.prix).trim() === '' || !isFinite(prix) || prix < 0) throw new Error('Prix du menu invalide.');
    upsert_(ss, 'Menus', { id: m.id || nextId_(t.Menus || [], 'MN', 2), nom: nom, plats: JSON.stringify(plats), prix: round2_(prix), actif: m.actif === 'Non' ? 'Non' : 'Oui', notes: String(m.notes || '').slice(0, 300) });
    return getState_();
  });
}
function supprimerMenu_(id) {
  exigerGestion_('supprimer un menu');
  return withLock_(function () {
    const ss = db_();
    const r = findRow_(ss, 'Menus', id);
    if (r > 0) ss.getSheetByName('Menus').deleteRow(r);
    return getState_();
  });
}

/** Atelier : crée une confiserie (si besoin) et sa recette en une fois. */
function nouvelleRecette_(p) {
  return withLock_(function () {
    const ss = db_();
    const t = readAll_(ss);
    const lignes = (p.lignes || []).filter(function (l) { return l.ingredientId && num_(l.qte) > 0; });
    if (!lignes.length) throw new Error('Ajoute au moins un ingrédient à la recette.');
    let id = p.produitId;
    if (id) {
      const prod = t.Articles.filter(function (a) { return a.id === id; })[0];
      if (!prod || prod.type !== 'Produit') throw new Error('Confiserie introuvable.');
    } else {
      const nom = String(p.nom || '').trim();
      if (!nom) throw new Error('Donne un nom à la nouvelle confiserie.');
      if (t.Articles.some(function (a) { return norm_(a.nom) === norm_(nom); })) throw new Error('Un article porte déjà ce nom.');
      if (!(num_(p.prixVente) >= 0) || String(p.prixVente).trim() === '') throw new Error('Indique le prix de vente.');
      id = nextId_(t.Articles, 'P', 2);
      upsert_(ss, 'Articles', { id: id, nom: nom, type: 'Produit', categorie: p.categorie || '', actif: 'Oui',
        prixVente: num_(p.prixVente), prixAchat: 0, stockInitial: 0, seuil: num_(p.seuil) || 20, notes: '' });
    }
    const sh = ss.getSheetByName('Recettes');
    const garde = readTable_(ss, 'Recettes').filter(function (r) { return r.produitId !== id; });
    if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, SCHEMA.Recettes.length).clearContent();
    appendRows_(ss, 'Recettes', garde.concat(lignes.map(function (l) { return { produitId: id, ingredientId: l.ingredientId, qte: num_(l.qte) }; })));
    return getState_();
  });
}

/** Carte des prix pour la clientèle (HTML mis en page, converti en PDF). */
function carteHtml_(t) {
  const e = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  const f = function (n) { return String(round2_(num_(n))).replace('.', ','); };
  const paliers = paliersParProduit_(t);
  const prods = t.Articles.filter(function (a) { return a.type === 'Produit' && a.actif === 'Oui' && num_(a.prixVente) > 0; });
  const cats = {};
  prods.forEach(function (a) { (cats[a.categorie || 'Autres délices'] = cats[a.categorie || 'Autres délices'] || []).push(a); });
  let corps = '';
  Object.keys(cats).sort().forEach(function (c) {
    corps += '<h2 style="font-family:Georgia,serif;color:#f0568f;font-size:20px;margin:22px 0 6px;border-bottom:2px dashed #ffb3cd;padding-bottom:4px">' + e(c) + '</h2>' +
      '<table style="width:100%;border-collapse:collapse;font-family:Georgia,serif;font-size:14px">';
    cats[c].sort(function (a, b) { return String(a.nom).localeCompare(String(b.nom)); }).forEach(function (a) {
      const pl = paliers[a.id] || [];
      corps += '<tr><td style="padding:7px 0;color:#4a2c22;font-size:15px">' + e(a.nom) +
        (pl.length ? '<div style="color:#a88576;font-size:12px;font-style:italic">' + pl.map(function (p) { return 'dès ' + p.qteMin + ' : ' + f(p.prix) + ' l\'unité'; }).join(' · ') + '</div>' : '') +
        '</td><td style="padding:7px 0;text-align:right;color:#5a3426;font-size:15px;font-weight:bold;white-space:nowrap;vertical-align:top">' + f(a.prixVente) + ' septimes</td></tr>';
    });
    corps += '</table>';
  });
  const jour = Utilities.formatDate(new Date(), tz_(), 'dd/MM/yyyy');
  return '<html><head><meta charset="utf-8"></head><body style="margin:0;padding:34px 46px;background:#fffaf3;color:#4a2c22">' +
    '<div style="height:14px;background-color:#ffb3cd;background-image:repeating-linear-gradient(90deg,#ff7aa8 0 18px,#ffffff 18px 36px);border-radius:7px;margin-bottom:22px"></div>' +
    '<div style="text-align:center;font-family:Georgia,serif">' +
    '<div style="font-size:34px;color:#f0568f;font-style:italic;font-weight:bold">Palais des gourmandises</div>' +
    '<div style="font-size:14px;color:#a88576;margin-top:4px;letter-spacing:2px">CONFISERIE · CARTE DES DOUCEURS</div></div>' +
    corps +
    '<div style="margin-top:30px;text-align:center;font-family:Georgia,serif;font-size:12px;color:#a88576">Prix à l\'unité en septimes · Tarifs dégressifs selon la quantité commandée · Carte du ' + jour + '</div>' +
    '<div style="height:14px;background-color:#a5ead5;background-image:repeating-linear-gradient(90deg,#6fd3b5 0 18px,#ffffff 18px 36px);border-radius:7px;margin-top:18px"></div>' +
    '</body></html>';
}

function cartePdf_() {
  const t = readAll_(db_());
  const html = carteHtml_(t);
  const pdf = Utilities.newBlob(html, 'text/html', 'carte.html').getAs('application/pdf');
  return { nom: 'Carte-Palais-des-gourmandises.pdf', base64: Utilities.base64Encode(pdf.getBytes()), html: html };
}

function saveRecette_(produitId, lignes) {
  return withLock_(function () {
    const ss = db_();
    const sh = ss.getSheetByName('Recettes');
    const keep = readTable_(ss, 'Recettes').filter(function (r) { return r.produitId !== produitId; });
    const fresh = (lignes || []).filter(function (l) { return l.ingredientId && num_(l.qte) > 0; })
      .map(function (l) { return { produitId: produitId, ingredientId: l.ingredientId, qte: num_(l.qte) }; });
    const all = keep.concat(fresh);
    if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, SCHEMA.Recettes.length).clearContent();
    appendRows_(ss, 'Recettes', all);
    return getState_();
  });
}

/**
 * Supprime la recette d'une confiserie. Les stocks sont recalculés à partir des recettes :
 * pour que les fabrications passées gardent leur consommation d'ingrédients, on inscrit
 * au registre un ajustement par ingrédient (les réserves ne bougent donc pas).
 */
function supprimerRecette_(produitId) {
  return withLock_(function () {
    const ss = db_();
    const t = readAll_(ss);
    const p = t.Articles.filter(function (a) { return a.id === produitId; })[0];
    if (!p) throw new Error('Confiserie introuvable.');
    const lignes = t.Recettes.filter(function (r) { return r.produitId === produitId; });
    if (!lignes.length) throw new Error(p.nom + " n'a pas de recette.");
    const fabrique = t.Operations.filter(function (o) { return o.action === 'Fabrication' && o.articleId === produitId; })
      .reduce(function (s, o) { return s + num_(o.qte); }, 0);
    const ops = [];
    if (fabrique > 0) {
      let id = nextId_(t.Operations, 'OP');
      lignes.forEach(function (r) {
        const c = round2_(fabrique * num_(r.qte));
        if (!c) return;
        ops.push({ id: id, date: isoNow_(), employeId: MOI_.id, articleId: r.ingredientId, action: 'Ajustement', qte: -c,
          prixCatalogue: 0, prixApplique: 0, montant: 0, contratId: '', client: '', paiement: '',
          notes: 'Recette de ' + p.nom + ' supprimée : consommation des ' + fabrique + ' fabrications passées conservée' });
        id = nextId_([{ id: id }], 'OP');
      });
    }
    const sh = ss.getSheetByName('Recettes');
    const keep = t.Recettes.filter(function (r) { return r.produitId !== produitId; });
    if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, SCHEMA.Recettes.length).clearContent();
    appendRows_(ss, 'Recettes', keep);
    if (ops.length) appendRows_(ss, 'Operations', ops);
    return getState_();
  });
}

function saveEmploye_(e) {
  return withLock_(function () {
    const ss = db_();
    const t = readAll_(ss);
    const avant = t.Employes.filter(function (x) { return x.id === e.id; })[0];
    if (!avant) throw new Error('Compagnon introuvable.');
    const nom = String(e.nom || '').trim();
    if (!nom) throw new Error('Le compagnon doit avoir un nom.');
    if (t.Employes.some(function (x) { return x.id !== e.id && norm_(x.nom) === norm_(nom); })) throw new Error('Ce nom est déjà pris.');
    const moiMeme = e.id === MOI_.id;
    if (!moiMeme && !peutGerer_(avant)) throw new Error('Tu ne peux pas modifier ce compte.');
    const role = String(e.role || 'Employé').trim() || 'Employé';
    if (role !== avant.role && moiMeme && !MOI_.gestion) throw new Error('Tu ne peux pas changer ton propre rôle.');
    if (role !== avant.role && (estCadre_(role) || estCadre_(avant.role)) && !MOI_.gestion)
      throw new Error('Seul un gestionnaire peut donner ou retirer le rôle de gestionnaire ou d\'intendant.');
    if (moiMeme && e.actif === 'Non') throw new Error('Tu ne peux pas désactiver ton propre compte.');
    let salaire = num_(avant.salaire);
    if (e.salaire !== undefined && e.salaire !== null && String(e.salaire).trim() !== '' && num_(e.salaire) !== salaire) {
      if (!estGestion_(MOI_.role)) throw new Error('Seul un gestionnaire peut modifier les salaires.');
      if (num_(e.salaire) < 0) throw new Error('Salaire invalide.');
      salaire = num_(e.salaire);
    }
    let prime = num_(avant.prime);
    if (e.prime !== undefined && e.prime !== null && String(e.prime).trim() !== '' && num_(e.prime) !== prime) {
      if (!estGestion_(MOI_.role)) throw new Error('Seul un gestionnaire peut modifier les primes.');
      if (num_(e.prime) < 0 || num_(e.prime) > 100) throw new Error('La prime doit être un pourcentage entre 0 et 100.');
      prime = num_(e.prime);
    }
    upsert_(ss, 'Employes', { id: e.id, nom: nom, actif: e.actif || 'Oui', role: role, notes: e.notes || '', mdp: String(avant.mdp), salaire: salaire, prime: prime });
    return getState_();
  });
}

function addDepense_(d) {
  return withLock_(function () {
    const ss = db_();
    const t = readAll_(ss);
    if (!(num_(d.montant) > 0)) throw new Error('Montant invalide.');
    if (d.id) exigerGestion_('modifier une dépense déjà enregistrée');
    if (!d.id) d.employeId = MOI_.id;
    upsert_(ss, 'Depenses', {
      id: d.id || nextId_(t.Depenses, 'DP'), date: d.date || isoNow_(), employeId: d.employeId || MOI_.id, categorie: d.categorie || 'Autre',
      montant: num_(d.montant), beneficiaire: d.beneficiaire || '', paiement: d.paiement || 'Payé', notes: d.notes || ''
    });
    return getState_();
  });
}

function saveContrat_(c) {
  return withLock_(function () {
    const ss = db_();
    const t = readAll_(ss);
    if (!c.client || !c.articleId) throw new Error('Client et article obligatoires.');
    upsert_(ss, 'Contrats', {
      id: c.id || nextId_(t.Contrats, 'CT'), date: c.date || isoNow_(), client: c.client, articleId: c.articleId,
      qteCommandee: num_(c.qteCommandee), prixUnitaire: num_(c.prixUnitaire), statut: c.statut || 'Proposé',
      echeance: c.echeance || '', notes: c.notes || ''
    });
    return getState_();
  });
}

function addMissive_(m) {
  return withLock_(function () {
    const ss = db_();
    const t = readAll_(ss);
    if (!m.message || !String(m.message).trim()) throw new Error('La missive est vide.');
    upsert_(ss, 'Missives', {
      id: nextId_(t.Missives, 'MS'), date: isoNow_(), expediteur: m.expediteur || MOI_.nom, destinataire: m.destinataire || '',
      message: String(m.message).trim(), notePar: MOI_.nom, statut: 'Nouveau', dateTraitement: '', notes: m.notes || ''
    });
    return getState_();
  });
}

function setMissiveStatut_(id, statut) {
  return withLock_(function () {
    const ss = db_();
    const m = readTable_(ss, 'Missives').filter(function (x) { return x.id === id; })[0];
    if (!m) throw new Error('Missive introuvable.');
    m.statut = statut;
    if (statut === 'Traité') m.dateTraitement = Utilities.formatDate(new Date(), tz_(), 'dd/MM');
    upsert_(ss, 'Missives', m);
    return getState_();
  });
}

function genererBilan_(debut, fin, commentaire) {
  return withLock_(function () {
    const ss = db_();
    const t = readAll_(ss);
    if (!debut || !fin || debut > fin) throw new Error('Période invalide.');
    upsert_(ss, 'Bilans', Object.assign({ id: nextId_(t.Bilans, 'BL'), debut: debut, fin: fin, commentaire: commentaire || '', genereLe: isoNow_() },
      bilanFigures_(t, debut, fin)));
    return getState_();
  });
}

/* ───────────────────────── Bilan hebdomadaire automatique ───────────────────────── */

function bilanHebdoAuto() {
  const now = new Date();
  const day = (now.getDay() + 6) % 7;            // 0 = lundi
  const lundi = new Date(now); lundi.setDate(now.getDate() - day - 7);
  const dimanche = new Date(lundi); dimanche.setDate(lundi.getDate() + 6);
  const f = function (d) { return Utilities.formatDate(d, tz_(), 'yyyy-MM-dd'); };
  const ss = db_();
  const exists = readTable_(ss, 'Bilans').some(function (b) { return String(b.debut).slice(0, 10) === f(lundi); });
  if (!exists) genererBilan_(f(lundi), f(dimanche), 'Bilan généré automatiquement.');
}

function hasTrigger_(fn) {
  return ScriptApp.getProjectTriggers().some(function (tr) { return tr.getHandlerFunction() === fn; });
}

function setBilanAuto_(actif) {
  if (!estGestion_(MOI_.role)) throw new Error('Seul un gestionnaire peut programmer le bilan automatique.');
  ScriptApp.getProjectTriggers().forEach(function (tr) {
    if (tr.getHandlerFunction() === 'bilanHebdoAuto') ScriptApp.deleteTrigger(tr);
  });
  if (actif) ScriptApp.newTrigger('bilanHebdoAuto').timeBased().onWeekDay(ScriptApp.WeekDay.MONDAY).atHour(6).create();
  return getState_();
}

/* ───────────────────────── Données d'origine (import du tableur) ───────────────────────── */

const SEED = {
  articles: [
    {"id": "P01", "nom": "Pomme d'amour", "type": "Produit", "categorie": "Sucré", "actif": "Oui", "prixVente": 15, "prixAchat": 0, "stockInitial": 0, "seuil": 100, "notes": ""},
    {"id": "P02", "nom": "Bonbon", "type": "Produit", "categorie": "Sucré", "actif": "Oui", "prixVente": 15, "prixAchat": 0, "stockInitial": 0, "seuil": 100, "notes": ""},
    {"id": "P03", "nom": "Gâteau à la carotte", "type": "Produit", "categorie": "Salé", "actif": "Oui", "prixVente": 13, "prixAchat": 0, "stockInitial": 0, "seuil": 30, "notes": ""},
    {"id": "P04", "nom": "Café", "type": "Produit", "categorie": "Boisson", "actif": "Oui", "prixVente": 9, "prixAchat": 0, "stockInitial": 0, "seuil": 50, "notes": ""},
    {"id": "P05", "nom": "Maïs grillé", "type": "Produit", "categorie": "Salé", "actif": "Oui", "prixVente": 9, "prixAchat": 0, "stockInitial": 0, "seuil": 50, "notes": ""},
    {"id": "P06", "nom": "Carotte à l'ail", "type": "Produit", "categorie": "Salé", "actif": "Oui", "prixVente": 9, "prixAchat": 0, "stockInitial": 0, "seuil": 30, "notes": ""},
    {"id": "P07", "nom": "Madeleine", "type": "Produit", "categorie": "Sucré", "actif": "Oui", "prixVente": 15, "prixAchat": 5, "stockInitial": 0, "seuil": 20, "notes": ""},
    {"id": "I01", "nom": "Pomme", "type": "Ingrédient", "categorie": "Fruit", "actif": "Oui", "prixVente": 0, "prixAchat": 0.1, "stockInitial": 0, "seuil": 100, "notes": ""},
    {"id": "I02", "nom": "Ail", "type": "Ingrédient", "categorie": "Légume", "actif": "Oui", "prixVente": 0, "prixAchat": 0.03, "stockInitial": 0, "seuil": 100, "notes": ""},
    {"id": "I03", "nom": "Miel", "type": "Ingrédient", "categorie": "Épicerie", "actif": "Oui", "prixVente": 0, "prixAchat": 0.5, "stockInitial": 0, "seuil": 100, "notes": ""},
    {"id": "I04", "nom": "Beurre", "type": "Ingrédient", "categorie": "Crèmerie", "actif": "Oui", "prixVente": 0, "prixAchat": 0.33, "stockInitial": 0, "seuil": 100, "notes": ""},
    {"id": "I05", "nom": "Poire", "type": "Ingrédient", "categorie": "Fruit", "actif": "Oui", "prixVente": 0, "prixAchat": 2, "stockInitial": 0, "seuil": 100, "notes": ""},
    {"id": "I06", "nom": "Sac de farine", "type": "Ingrédient", "categorie": "Épicerie", "actif": "Oui", "prixVente": 0, "prixAchat": 1, "stockInitial": 0, "seuil": 50, "notes": ""},
    {"id": "I07", "nom": "Verre de crème", "type": "Ingrédient", "categorie": "Crèmerie", "actif": "Oui", "prixVente": 0, "prixAchat": 1, "stockInitial": 0, "seuil": 50, "notes": ""},
    {"id": "I08", "nom": "Jambon", "type": "Ingrédient", "categorie": "Viande", "actif": "Oui", "prixVente": 0, "prixAchat": 1, "stockInitial": 0, "seuil": 50, "notes": ""},
    {"id": "I09", "nom": "Carotte", "type": "Ingrédient", "categorie": "Légume", "actif": "Oui", "prixVente": 0, "prixAchat": 0.1, "stockInitial": 0, "seuil": 100, "notes": ""},
    {"id": "I10", "nom": "Chou", "type": "Ingrédient", "categorie": "Légume", "actif": "Oui", "prixVente": 0, "prixAchat": 0.1, "stockInitial": 0, "seuil": 50, "notes": ""},
    {"id": "I11", "nom": "Bœuf", "type": "Ingrédient", "categorie": "Viande", "actif": "Oui", "prixVente": 0, "prixAchat": 0.33, "stockInitial": 0, "seuil": 50, "notes": ""},
    {"id": "I12", "nom": "Riz", "type": "Ingrédient", "categorie": "Épicerie", "actif": "Oui", "prixVente": 0, "prixAchat": 2, "stockInitial": 0, "seuil": 50, "notes": ""},
    {"id": "I13", "nom": "Grain de café", "type": "Ingrédient", "categorie": "Épicerie", "actif": "Oui", "prixVente": 0, "prixAchat": 3, "stockInitial": 0, "seuil": 100, "notes": ""},
    {"id": "I14", "nom": "Sel", "type": "Ingrédient", "categorie": "Épicerie", "actif": "Oui", "prixVente": 0, "prixAchat": 0.2, "stockInitial": 0, "seuil": 100, "notes": ""},
    {"id": "I15", "nom": "Maïs", "type": "Ingrédient", "categorie": "Légume", "actif": "Oui", "prixVente": 0, "prixAchat": 1, "stockInitial": 0, "seuil": 100, "notes": ""},
    {"id": "I16", "nom": "Pastèque", "type": "Ingrédient", "categorie": "Fruit", "actif": "Oui", "prixVente": 0, "prixAchat": 2, "stockInitial": 0, "seuil": 20, "notes": ""},
    {"id": "I17", "nom": "Rayon de miel", "type": "Ingrédient", "categorie": "Épicerie", "actif": "Oui", "prixVente": 0, "prixAchat": 5, "stockInitial": 0, "seuil": 20, "notes": ""},
    {"id": "I18", "nom": "Fraise", "type": "Ingrédient", "categorie": "Fruit", "actif": "Oui", "prixVente": 0, "prixAchat": 2, "stockInitial": 0, "seuil": 20, "notes": ""},
    {"id": "I19", "nom": "Pêche", "type": "Ingrédient", "categorie": "Fruit", "actif": "Oui", "prixVente": 0, "prixAchat": 2, "stockInitial": 0, "seuil": 20, "notes": ""},
    {"id": "I20", "nom": "Piment en poudre", "type": "Ingrédient", "categorie": "Épicerie", "actif": "Oui", "prixVente": 0, "prixAchat": 1, "stockInitial": 0, "seuil": 20, "notes": ""},
    {"id": "I21", "nom": "Canne à sucre", "type": "Ingrédient", "categorie": "Épicerie", "actif": "Oui", "prixVente": 0, "prixAchat": 1, "stockInitial": 0, "seuil": 20, "notes": ""},
    {"id": "I22", "nom": "Igname des cendres", "type": "Ingrédient", "categorie": "Légume", "actif": "Oui", "prixVente": 0, "prixAchat": 10, "stockInitial": 0, "seuil": 5, "notes": ""},
    {"id": "I23", "nom": "Farine", "type": "Ingrédient", "categorie": "Épicerie", "actif": "Oui", "prixVente": 0, "prixAchat": 3, "stockInitial": 0, "seuil": 50, "notes": ""},
    {"id": "I24", "nom": "Lait", "type": "Ingrédient", "categorie": "Crèmerie", "actif": "Oui", "prixVente": 0, "prixAchat": 3, "stockInitial": 0, "seuil": 50, "notes": ""}
  ],
  recettes: [
    {"produitId": "P01", "ingredientId": "I01", "qte": 1},
    {"produitId": "P01", "ingredientId": "I03", "qte": 1},
    {"produitId": "P01", "ingredientId": "I04", "qte": 1},
    {"produitId": "P02", "ingredientId": "I05", "qte": 1},
    {"produitId": "P02", "ingredientId": "I03", "qte": 1},
    {"produitId": "P03", "ingredientId": "I09", "qte": 2},
    {"produitId": "P03", "ingredientId": "I04", "qte": 1},
    {"produitId": "P03", "ingredientId": "I06", "qte": 1},
    {"produitId": "P04", "ingredientId": "I13", "qte": 1},
    {"produitId": "P05", "ingredientId": "I15", "qte": 1},
    {"produitId": "P05", "ingredientId": "I14", "qte": 1},
    {"produitId": "P06", "ingredientId": "I09", "qte": 1},
    {"produitId": "P06", "ingredientId": "I02", "qte": 1}
  ],
  employes: [
    {"id": "E01", "nom": "An-shei", "actif": "Oui", "role": "Employé", "notes": ""},
    {"id": "E02", "nom": "Faelix", "actif": "Oui", "role": "Employé", "notes": ""},
    {"id": "E03", "nom": "Méréva", "actif": "Oui", "role": "Gestionnaire", "notes": ""}
  ],
  operations: [
    {"date": "2026-10-05T01:00:00", "employeId": "E03", "articleId": "I21", "action": "Rachat", "qte": 50.0, "prixCatalogue": 1.0, "prixApplique": 1.0, "montant": 50.0, "contratId": "", "client": "", "paiement": "Payé", "notes": "", "id": "OP0001"},
    {"date": "2026-10-05T01:00:00", "employeId": "E03", "articleId": "I18", "action": "Rachat", "qte": 20.0, "prixCatalogue": 2.0, "prixApplique": 2.0, "montant": 40.0, "contratId": "", "client": "", "paiement": "Payé", "notes": "STP tu gére  des bibis", "id": "OP0002"},
    {"date": "2026-10-05T01:00:00", "employeId": "E03", "articleId": "I22", "action": "Rachat", "qte": 5.0, "prixCatalogue": 10.0, "prixApplique": 10.0, "montant": 50.0, "contratId": "", "client": "", "paiement": "Payé", "notes": "", "id": "OP0003"},
    {"date": "2026-10-05T01:00:00", "employeId": "E03", "articleId": "I15", "action": "Rachat", "qte": 50.0, "prixCatalogue": 1.0, "prixApplique": 1.0, "montant": 50.0, "contratId": "", "client": "", "paiement": "Payé", "notes": "Rajoute le miel et les autres chose que je vois combien j'ai investie en tout", "id": "OP0004"},
    {"date": "2026-10-05T01:00:00", "employeId": "E03", "articleId": "I19", "action": "Rachat", "qte": 40.0, "prixCatalogue": 2.0, "prixApplique": 2.0, "montant": 80.0, "contratId": "", "client": "", "paiement": "Payé", "notes": "", "id": "OP0005"},
    {"date": "2026-10-05T01:00:00", "employeId": "E03", "articleId": "I20", "action": "Rachat", "qte": 20.0, "prixCatalogue": 1.0, "prixApplique": 1.0, "montant": 20.0, "contratId": "", "client": "", "paiement": "Payé", "notes": "", "id": "OP0006"},
    {"date": "2026-10-05T01:00:00", "employeId": "E03", "articleId": "I05", "action": "Rachat", "qte": 100.0, "prixCatalogue": 2.0, "prixApplique": 2.0, "montant": 200.0, "contratId": "", "client": "", "paiement": "Payé", "notes": "C'est comme ca que tu dois metre tes achats d'ingrédiant FAELIX", "id": "OP0007"},
    {"date": "2026-10-06T12:00:00", "employeId": "E03", "articleId": "P02", "action": "Vente", "qte": 1.0, "prixCatalogue": 15.0, "prixApplique": 15.0, "montant": 15.0, "contratId": "", "client": "", "paiement": "Payé", "notes": "", "id": "OP0008"},
    {"date": "2026-10-09T20:35:00", "employeId": "E01", "articleId": "P02", "action": "Fabrication", "qte": 10.0, "prixCatalogue": 0, "prixApplique": 0, "montant": 0, "contratId": "", "client": "", "paiement": "", "notes": "", "id": "OP0009"},
    {"date": "2026-10-09T20:35:00", "employeId": "E01", "articleId": "P06", "action": "Fabrication", "qte": 5.0, "prixCatalogue": 0, "prixApplique": 0, "montant": 0, "contratId": "", "client": "", "paiement": "", "notes": "", "id": "OP0010"},
    {"date": "2026-10-09T20:35:00", "employeId": "E01", "articleId": "P03", "action": "Fabrication", "qte": 20.0, "prixCatalogue": 0, "prixApplique": 0, "montant": 0, "contratId": "", "client": "", "paiement": "", "notes": "", "id": "OP0011"},
    {"date": "2026-10-09T20:35:00", "employeId": "E01", "articleId": "P05", "action": "Fabrication", "qte": 50.0, "prixCatalogue": 0, "prixApplique": 0, "montant": 0, "contratId": "", "client": "", "paiement": "", "notes": "", "id": "OP0012"},
    {"date": "2026-10-10T01:00:00", "employeId": "E02", "articleId": "P02", "action": "Vente", "qte": 10.0, "prixCatalogue": 15.0, "prixApplique": 15.0, "montant": 150.0, "contratId": "", "client": "", "paiement": "Payé", "notes": "", "id": "OP0013"},
    {"date": "2026-10-10T19:40:00", "employeId": "E01", "articleId": "P06", "action": "Fabrication", "qte": 10.0, "prixCatalogue": 0, "prixApplique": 0, "montant": 0, "contratId": "", "client": "", "paiement": "", "notes": "", "id": "OP0014"},
    {"date": "2026-10-10T19:40:00", "employeId": "E01", "articleId": "P01", "action": "Fabrication", "qte": 25.0, "prixCatalogue": 0, "prixApplique": 0, "montant": 0, "contratId": "", "client": "", "paiement": "", "notes": "", "id": "OP0015"},
    {"date": "2026-10-10T20:35:00", "employeId": "E01", "articleId": "P02", "action": "Fabrication", "qte": 30.0, "prixCatalogue": 0, "prixApplique": 0, "montant": 0, "contratId": "", "client": "", "paiement": "", "notes": "", "id": "OP0016"},
    {"date": "2026-10-11T00:00:00", "employeId": "E01", "articleId": "P02", "action": "Fabrication", "qte": 20.0, "prixCatalogue": 0, "prixApplique": 0, "montant": 0, "contratId": "", "client": "", "paiement": "", "notes": "", "id": "OP0017"},
    {"date": "2026-10-11T00:00:00", "employeId": "E01", "articleId": "P01", "action": "Fabrication", "qte": 10.0, "prixCatalogue": 0, "prixApplique": 0, "montant": 0, "contratId": "", "client": "", "paiement": "", "notes": "", "id": "OP0018"},
    {"date": "2026-10-11T00:00:00", "employeId": "E02", "articleId": "P02", "action": "Vente", "qte": 3.0, "prixCatalogue": 15.0, "prixApplique": 15.0, "montant": 45.0, "contratId": "", "client": "", "paiement": "Payé", "notes": "", "id": "OP0019"},
    {"date": "2026-10-11T00:00:00", "employeId": "E02", "articleId": "P01", "action": "Vente", "qte": 1.0, "prixCatalogue": 15.0, "prixApplique": 15.0, "montant": 15.0, "contratId": "", "client": "", "paiement": "Payé", "notes": "", "id": "OP0020"},
    {"date": "2026-10-11T17:41:00", "employeId": "E01", "articleId": "P01", "action": "Fabrication", "qte": 10.0, "prixCatalogue": 0, "prixApplique": 0, "montant": 0, "contratId": "", "client": "", "paiement": "", "notes": "", "id": "OP0021"},
    {"date": "2026-10-13T04:00:00", "employeId": "E03", "articleId": "P02", "action": "Vente", "qte": 5.0, "prixCatalogue": 15.0, "prixApplique": 15.0, "montant": 75.0, "contratId": "", "client": "", "paiement": "Payé", "notes": "", "id": "OP0022"},
    {"date": "2026-10-13T04:00:00", "employeId": "E03", "articleId": "P02", "action": "Vente", "qte": 2.0, "prixCatalogue": 15.0, "prixApplique": 15.0, "montant": 30.0, "contratId": "", "client": "", "paiement": "Payé", "notes": "", "id": "OP0023"},
    {"date": "2026-10-13T04:00:00", "employeId": "E03", "articleId": "P05", "action": "Vente", "qte": 2.0, "prixCatalogue": 11.0, "prixApplique": 11.0, "montant": 22.0, "contratId": "", "client": "", "paiement": "Payé", "notes": "", "id": "OP0024"},
    {"date": "2026-10-13T04:00:00", "employeId": "E03", "articleId": "P01", "action": "Vente", "qte": 2.0, "prixCatalogue": 15.0, "prixApplique": 15.0, "montant": 30.0, "contratId": "", "client": "", "paiement": "Payé", "notes": "", "id": "OP0025"},
    {"date": "2026-10-13T20:40:00", "employeId": "E01", "articleId": "P02", "action": "Fabrication", "qte": 9.0, "prixCatalogue": 0, "prixApplique": 0, "montant": 0, "contratId": "", "client": "", "paiement": "", "notes": "", "id": "OP0026"},
    {"date": "2026-10-13T20:40:00", "employeId": "E01", "articleId": "P01", "action": "Fabrication", "qte": 10.0, "prixCatalogue": 0, "prixApplique": 0, "montant": 0, "contratId": "", "client": "", "paiement": "", "notes": "", "id": "OP0027"},
    {"date": "2026-10-14T04:39:00", "employeId": "E03", "articleId": "P02", "action": "Vente", "qte": 20.0, "prixCatalogue": 12.0, "prixApplique": 12.0, "montant": 240.0, "contratId": "", "client": "", "paiement": "Payé", "notes": "", "id": "OP0028"},
    {"date": "2026-10-14T08:39:00", "employeId": "E03", "articleId": "P02", "action": "Vente", "qte": 1.0, "prixCatalogue": 15.0, "prixApplique": 15.0, "montant": 15.0, "contratId": "", "client": "", "paiement": "Payé", "notes": "", "id": "OP0029"},
    {"date": "2026-10-14T08:39:00", "employeId": "E03", "articleId": "P06", "action": "Vente", "qte": 1.0, "prixCatalogue": 11.0, "prixApplique": 11.0, "montant": 11.0, "contratId": "", "client": "", "paiement": "Payé", "notes": "", "id": "OP0030"},
    {"date": "2026-10-14T08:39:00", "employeId": "E03", "articleId": "P03", "action": "Vente", "qte": 1.0, "prixCatalogue": 13.0, "prixApplique": 13.0, "montant": 13.0, "contratId": "", "client": "", "paiement": "Payé", "notes": "", "id": "OP0031"},
    {"date": "2026-10-14T08:39:00", "employeId": "E03", "articleId": "P05", "action": "Vente", "qte": 1.0, "prixCatalogue": 11.0, "prixApplique": 11.0, "montant": 11.0, "contratId": "", "client": "", "paiement": "Payé", "notes": "", "id": "OP0032"},
    {"date": "2026-10-14T08:39:00", "employeId": "E03", "articleId": "P01", "action": "Vente", "qte": 1.0, "prixCatalogue": 15.0, "prixApplique": 15.0, "montant": 15.0, "contratId": "", "client": "", "paiement": "Payé", "notes": "", "id": "OP0033"},
    {"date": "2026-10-15T01:11:00", "employeId": "E03", "articleId": "P02", "action": "Vente", "qte": 15.0, "prixCatalogue": 15.0, "prixApplique": 15.0, "montant": 225.0, "contratId": "", "client": "", "paiement": "Payé", "notes": "", "id": "OP0034"},
    {"date": "2026-10-15T16:10:00", "employeId": "E01", "articleId": "P01", "action": "Fabrication", "qte": 20.0, "prixCatalogue": 0, "prixApplique": 0, "montant": 0, "contratId": "", "client": "", "paiement": "", "notes": "", "id": "OP0035"},
    {"date": "2026-10-15T19:33:00", "employeId": "E03", "articleId": "P02", "action": "Vente", "qte": 10.0, "prixCatalogue": 15.0, "prixApplique": 15.0, "montant": 150.0, "contratId": "", "client": "", "paiement": "Payé", "notes": "", "id": "OP0036"},
    {"date": "2026-10-15T19:33:00", "employeId": "E03", "articleId": "P03", "action": "Vente", "qte": 10.0, "prixCatalogue": 13.0, "prixApplique": 13.0, "montant": 130.0, "contratId": "", "client": "", "paiement": "Payé", "notes": "", "id": "OP0037"},
    {"date": "2026-10-15T19:33:00", "employeId": "E03", "articleId": "P01", "action": "Vente", "qte": 5.0, "prixCatalogue": 15.0, "prixApplique": 15.0, "montant": 75.0, "contratId": "", "client": "", "paiement": "Payé", "notes": "", "id": "OP0038"},
    {"date": "2026-10-15T19:33:00", "employeId": "E03", "articleId": "P01", "action": "Vente", "qte": 8.0, "prixCatalogue": 15.0, "prixApplique": 15.0, "montant": 120.0, "contratId": "", "client": "", "paiement": "Payé", "notes": "", "id": "OP0039"},
    {"date": "2026-10-16T17:11:00", "employeId": "E02", "articleId": "P06", "action": "Vente", "qte": 1.0, "prixCatalogue": 11.0, "prixApplique": 11.0, "montant": 11.0, "contratId": "", "client": "", "paiement": "Payé", "notes": "", "id": "OP0040"},
    {"date": "2026-10-16T17:11:00", "employeId": "E02", "articleId": "P07", "action": "Vente", "qte": 1.0, "prixCatalogue": 15.0, "prixApplique": 15.0, "montant": 15.0, "contratId": "", "client": "", "paiement": "Payé", "notes": "", "id": "OP0041"},
    {"date": "2026-10-18T00:40:00", "employeId": "E02", "articleId": "P02", "action": "Vente", "qte": 2.0, "prixCatalogue": 15.0, "prixApplique": 15.0, "montant": 30.0, "contratId": "", "client": "", "paiement": "Payé", "notes": "", "id": "OP0042"},
    {"date": "2026-10-18T00:40:00", "employeId": "E02", "articleId": "I01", "action": "Rachat", "qte": 51.0, "prixCatalogue": 0.1, "prixApplique": 0.45, "montant": 22.95, "contratId": "", "client": "", "paiement": "Payé", "notes": "", "id": "OP0043"},
    {"date": "2026-10-18T00:40:00", "employeId": "E02", "articleId": "P01", "action": "Vente", "qte": 2.0, "prixCatalogue": 15.0, "prixApplique": 15.0, "montant": 30.0, "contratId": "", "client": "", "paiement": "Payé", "notes": "", "id": "OP0044"},
    {"date": "2026-10-18T00:40:00", "employeId": "E02", "articleId": "I17", "action": "Rachat", "qte": 65.0, "prixCatalogue": 5.0, "prixApplique": 3.0, "montant": 195.0, "contratId": "", "client": "", "paiement": "Payé", "notes": "", "id": "OP0045"},
    {"date": "2026-10-18T00:40:00", "employeId": "E02", "articleId": "I23", "action": "Rachat", "qte": 50.0, "prixCatalogue": 3.0, "prixApplique": 3.0, "montant": 150.0, "contratId": "", "client": "", "paiement": "Payé", "notes": "", "id": "OP0046"},
    {"date": "2026-10-18T00:40:00", "employeId": "E02", "articleId": "I24", "action": "Rachat", "qte": 50.0, "prixCatalogue": 3.0, "prixApplique": 3.0, "montant": 150.0, "contratId": "", "client": "", "paiement": "Payé", "notes": "", "id": "OP0047"},
    {"date": "2026-10-18T00:40:00", "employeId": "E02", "articleId": "I03", "action": "Rachat", "qte": 150.0, "prixCatalogue": 0.5, "prixApplique": 3.0, "montant": 450.0, "contratId": "", "client": "", "paiement": "Payé", "notes": "", "id": "OP0048"},
    {"date": "2026-10-18T00:40:00", "employeId": "E02", "articleId": "I01", "action": "Rachat", "qte": 100.0, "prixCatalogue": 0.1, "prixApplique": 0.45, "montant": 45.0, "contratId": "", "client": "", "paiement": "Payé", "notes": "", "id": "OP0049"},
    {"date": "2026-10-18T22:00:00", "employeId": "E03", "articleId": "I13", "action": "Rachat", "qte": 100.0, "prixCatalogue": 3.0, "prixApplique": 3.0, "montant": 300.0, "contratId": "", "client": "", "paiement": "", "notes": "", "id": "OP0050"},
    {"date": "2026-10-18T22:00:00", "employeId": "E03", "articleId": "P07", "action": "Rachat", "qte": 100.0, "prixCatalogue": 5.0, "prixApplique": 5.0, "montant": 500.0, "contratId": "", "client": "", "paiement": "", "notes": "", "id": "OP0051"},
    {"date": "2026-10-18T22:00:00", "employeId": "E03", "articleId": "I15", "action": "Rachat", "qte": 100.0, "prixCatalogue": 1.0, "prixApplique": 1.0, "montant": 100.0, "contratId": "", "client": "", "paiement": "", "notes": "", "id": "OP0052"},
    {"date": "2026-10-18T22:00:00", "employeId": "E03", "articleId": "I05", "action": "Rachat", "qte": 200.0, "prixCatalogue": 2.0, "prixApplique": 2.0, "montant": 400.0, "contratId": "", "client": "", "paiement": "", "notes": "", "id": "OP0053"},
    {"date": "2026-10-19T19:40:00", "employeId": "E01", "articleId": "P04", "action": "Fabrication", "qte": 50.0, "prixCatalogue": 0, "prixApplique": 0, "montant": 0, "contratId": "", "client": "", "paiement": "", "notes": "", "id": "OP0054"},
    {"date": "2026-10-19T19:40:00", "employeId": "E01", "articleId": "P05", "action": "Fabrication", "qte": 30.0, "prixCatalogue": 0, "prixApplique": 0, "montant": 0, "contratId": "", "client": "", "paiement": "", "notes": "", "id": "OP0055"},
    {"date": "2026-10-19T19:45:00", "employeId": "E01", "articleId": "P01", "action": "Vente", "qte": 23.0, "prixCatalogue": 0, "prixApplique": 12.0, "montant": 276.0, "contratId": "", "client": "", "paiement": "Payé", "notes": "", "id": "OP0056"},
    {"date": "2026-10-19T21:00:00", "employeId": "E01", "articleId": "P01", "action": "Fabrication", "qte": 21.0, "prixCatalogue": 0, "prixApplique": 0, "montant": 0, "contratId": "", "client": "", "paiement": "", "notes": "", "id": "OP0057"},
    {"date": "2026-10-19T22:05:00", "employeId": "E01", "articleId": "P02", "action": "Fabrication", "qte": 60.0, "prixCatalogue": 0, "prixApplique": 0, "montant": 0, "contratId": "", "client": "", "paiement": "", "notes": "", "id": "OP0058"},
    {"date": "2026-10-19T23:15:00", "employeId": "E01", "articleId": "P01", "action": "Fabrication", "qte": 30.0, "prixCatalogue": 0, "prixApplique": 0, "montant": 0, "contratId": "", "client": "", "paiement": "", "notes": "", "id": "OP0059"},
    {"date": "2026-10-19T23:45:00", "employeId": "E01", "articleId": "P05", "action": "Fabrication", "qte": 65.0, "prixCatalogue": 0, "prixApplique": 0, "montant": 0, "contratId": "", "client": "", "paiement": "", "notes": "", "id": "OP0060"},
    {"date": "2026-10-20T00:20:00", "employeId": "E01", "articleId": "P01", "action": "Vente", "qte": 1.0, "prixCatalogue": 15.0, "prixApplique": 15.0, "montant": 15.0, "contratId": "", "client": "", "paiement": "Payé", "notes": "", "id": "OP0061"},
    {"date": "2026-10-20T23:45:00", "employeId": "E01", "articleId": "P01", "action": "Vente", "qte": 10.0, "prixCatalogue": 15.0, "prixApplique": 15.0, "montant": 150.0, "contratId": "", "client": "", "paiement": "Payé", "notes": "", "id": "OP0062"},
    {"date": "2026-10-20T23:45:00", "employeId": "E01", "articleId": "P05", "action": "Vente", "qte": 10.0, "prixCatalogue": 9.0, "prixApplique": 9.0, "montant": 90.0, "contratId": "", "client": "", "paiement": "Payé", "notes": "Totale=330 Séptimes", "id": "OP0063"},
    {"date": "2026-10-20T23:45:00", "employeId": "E01", "articleId": "P06", "action": "Vente", "qte": 10.0, "prixCatalogue": 9.0, "prixApplique": 9.0, "montant": 90.0, "contratId": "", "client": "", "paiement": "Payé", "notes": "", "id": "OP0064"},
    {"date": "2026-10-21T03:10:00", "employeId": "E01", "articleId": "P02", "action": "Fabrication", "qte": 120.0, "prixCatalogue": 0, "prixApplique": 0, "montant": 0, "contratId": "", "client": "", "paiement": "", "notes": "", "id": "OP0065"},
    {"date": "2026-10-21T03:20:00", "employeId": "E03", "articleId": "P02", "action": "Vente", "qte": 50.0, "prixCatalogue": 10.0, "prixApplique": 10.0, "montant": 500.0, "contratId": "", "client": "", "paiement": "Payé", "notes": "", "id": "OP0066"},
    {"date": "2026-10-21T03:41:00", "employeId": "E01", "articleId": "P02", "action": "Vente", "qte": 4.0, "prixCatalogue": 15.0, "prixApplique": 15.0, "montant": 60.0, "contratId": "", "client": "", "paiement": "Payé", "notes": "", "id": "OP0067"},
    {"date": "2026-10-21T12:00:00", "employeId": "E01", "articleId": "P04", "action": "Fabrication", "qte": 20.0, "prixCatalogue": 0, "prixApplique": 0, "montant": 0, "contratId": "", "client": "", "paiement": "", "notes": "", "id": "OP0068"},
    {"date": "2026-10-21T12:00:00", "employeId": "E03", "articleId": "P04", "action": "Vente", "qte": 10.0, "prixCatalogue": 9.0, "prixApplique": 9.0, "montant": 90.0, "contratId": "", "client": "", "paiement": "Payé", "notes": "", "id": "OP0069"},
    {"date": "2026-10-21T12:00:00", "employeId": "E03", "articleId": "P07", "action": "Vente", "qte": 15.0, "prixCatalogue": 15.0, "prixApplique": 15.0, "montant": 225.0, "contratId": "", "client": "", "paiement": "Payé", "notes": "", "id": "OP0070"},
    {"date": "2026-10-22T12:00:00", "employeId": "E01", "articleId": "P04", "action": "Fabrication", "qte": 49.0, "prixCatalogue": 0, "prixApplique": 0, "montant": 0, "contratId": "", "client": "", "paiement": "", "notes": "", "id": "OP0071"},
    {"date": "2026-10-23T12:00:00", "employeId": "E03", "articleId": "P04", "action": "Vente", "qte": 3.0, "prixCatalogue": 9.0, "prixApplique": 9.0, "montant": 27.0, "contratId": "", "client": "", "paiement": "Payé", "notes": "", "id": "OP0072"},
    {"date": "2026-10-23T12:00:00", "employeId": "E03", "articleId": "P07", "action": "Vente", "qte": 2.0, "prixCatalogue": 15.0, "prixApplique": 15.0, "montant": 30.0, "contratId": "", "client": "", "paiement": "Payé", "notes": "", "id": "OP0073"},
    {"date": "2026-10-23T12:00:00", "employeId": "E03", "articleId": "P04", "action": "Vente", "qte": 3.0, "prixCatalogue": 9.0, "prixApplique": 9.0, "montant": 27.0, "contratId": "", "client": "", "paiement": "Payé", "notes": "", "id": "OP0074"},
    {"date": "2026-10-23T12:00:00", "employeId": "E01", "articleId": "P05", "action": "Fabrication", "qte": 5.0, "prixCatalogue": 0, "prixApplique": 0, "montant": 0, "contratId": "", "client": "", "paiement": "", "notes": "", "id": "OP0075"},
    {"date": "2026-10-24T12:00:00", "employeId": "E01", "articleId": "P01", "action": "Vente", "qte": 2.0, "prixCatalogue": 15.0, "prixApplique": 15.0, "montant": 30.0, "contratId": "", "client": "", "paiement": "Payé", "notes": "", "id": "OP0076"},
    {"date": "2026-10-24T12:00:00", "employeId": "E01", "articleId": "P02", "action": "Vente", "qte": 5.0, "prixCatalogue": 15.0, "prixApplique": 15.0, "montant": 75.0, "contratId": "", "client": "", "paiement": "Payé", "notes": "", "id": "OP0077"},
    {"date": "2026-10-24T12:00:00", "employeId": "E01", "articleId": "P07", "action": "Vente", "qte": 5.0, "prixCatalogue": 15.0, "prixApplique": 15.0, "montant": 75.0, "contratId": "", "client": "", "paiement": "Payé", "notes": "", "id": "OP0078"},
    {"date": "2026-10-24T12:00:00", "employeId": "E01", "articleId": "P02", "action": "Vente", "qte": 1.0, "prixCatalogue": 15.0, "prixApplique": 15.0, "montant": 15.0, "contratId": "", "client": "", "paiement": "Payé", "notes": "", "id": "OP0079"},
    {"date": "2026-10-24T12:00:00", "employeId": "E01", "articleId": "P04", "action": "Vente", "qte": 2.0, "prixCatalogue": 0, "prixApplique": 9.0, "montant": 18.0, "contratId": "", "client": "", "paiement": "Payé", "notes": "", "id": "OP0080"},
    {"date": "2026-10-24T12:00:00", "employeId": "E01", "articleId": "P07", "action": "Vente", "qte": 1.0, "prixCatalogue": 15.0, "prixApplique": 15.0, "montant": 15.0, "contratId": "", "client": "", "paiement": "Payé", "notes": "", "id": "OP0081"},
    {"date": "2026-10-24T12:00:00", "employeId": "E01", "articleId": "P04", "action": "Vente", "qte": 1.0, "prixCatalogue": 0, "prixApplique": 9.0, "montant": 9.0, "contratId": "", "client": "", "paiement": "Payé", "notes": "", "id": "OP0082"},
    {"date": "2026-10-24T12:00:00", "employeId": "E01", "articleId": "P07", "action": "Vente", "qte": 1.0, "prixCatalogue": 15.0, "prixApplique": 15.0, "montant": 15.0, "contratId": "", "client": "", "paiement": "Payé", "notes": "", "id": "OP0083"},
    {"date": "2026-10-24T12:00:00", "employeId": "E03", "articleId": "P04", "action": "Vente", "qte": 2.0, "prixCatalogue": 9.0, "prixApplique": 9.0, "montant": 18.0, "contratId": "", "client": "", "paiement": "Payé", "notes": "", "id": "OP0084"},
    {"date": "2026-10-24T12:00:00", "employeId": "E01", "articleId": "P07", "action": "Vente", "qte": 1.0, "prixCatalogue": 15.0, "prixApplique": 15.0, "montant": 15.0, "contratId": "", "client": "", "paiement": "Payé", "notes": "", "id": "OP0085"},
    {"date": "2026-10-24T12:00:00", "employeId": "E01", "articleId": "P01", "action": "Vente", "qte": 3.0, "prixCatalogue": 15.0, "prixApplique": 15.0, "montant": 45.0, "contratId": "", "client": "", "paiement": "Payé", "notes": "", "id": "OP0086"},
    {"date": "2026-10-24T12:00:00", "employeId": "E01", "articleId": "P01", "action": "Vente", "qte": 1.0, "prixCatalogue": 15.0, "prixApplique": 15.0, "montant": 15.0, "contratId": "", "client": "", "paiement": "Payé", "notes": "", "id": "OP0087"},
    {"date": "2026-10-24T12:00:00", "employeId": "E01", "articleId": "P02", "action": "Vente", "qte": 20.0, "prixCatalogue": 0, "prixApplique": 12.0, "montant": 240.0, "contratId": "", "client": "", "paiement": "Payé", "notes": "", "id": "OP0088"},
    {"date": "2026-10-24T12:00:00", "employeId": "E01", "articleId": "P01", "action": "Vente", "qte": 20.0, "prixCatalogue": 0, "prixApplique": 12.0, "montant": 240.0, "contratId": "", "client": "", "paiement": "Payé", "notes": "", "id": "OP0089"},
    {"date": "2026-10-24T12:00:00", "employeId": "E01", "articleId": "P04", "action": "Vente", "qte": 20.0, "prixCatalogue": 0, "prixApplique": 7.0, "montant": 140.0, "contratId": "", "client": "", "paiement": "Payé", "notes": "", "id": "OP0090"},
    {"date": "2026-10-24T12:00:00", "employeId": "E01", "articleId": "P04", "action": "Vente", "qte": 2.0, "prixCatalogue": 0, "prixApplique": 9.0, "montant": 18.0, "contratId": "", "client": "", "paiement": "Payé", "notes": "", "id": "OP0091"},
    {"date": "2026-10-24T12:00:00", "employeId": "E01", "articleId": "P04", "action": "Vente", "qte": 50.0, "prixCatalogue": 0, "prixApplique": 5.0, "montant": 250.0, "contratId": "", "client": "", "paiement": "Payé", "notes": "", "id": "OP0092"}
  ],
  depenses: [
    {"date": "2026-10-11T16:21:00", "employeId": "E03", "categorie": "Salaire", "montant": 300.0, "beneficiaire": "Faelix, An-shei", "paiement": "Payé", "notes": "Salaire Faelix + An-shei", "id": "DP0001"},
    {"date": "2026-10-18T12:00:00", "employeId": "E03", "categorie": "Salaire", "montant": 300.0, "beneficiaire": "Faelix, An-shei", "paiement": "En attente", "notes": "Salaire Faelix + An-shei", "id": "DP0002"}
  ],
  contrats: [],
  missives: [
    {"id": "MS0001", "date": "2026-10-17T12:00:00", "expediteur": "An-shei", "destinataire": "Faelix & Méréva", "message": "Salutation, j'aurais besoin de 400 carottes + 200 miel + 200 ail + 100 farine + 100 lait. Bien à vous.", "notePar": "An-shei", "statut": "Lu", "dateTraitement": "", "notes": "En attente"},
    {"id": "MS0002", "date": "2026-10-19T12:00:00", "expediteur": "Faelix", "destinataire": "Dana", "message": "Bonne nouvelle !! Contrat conclu avec le comptoir de Bruma qui nous achète 150 bonbons pour 8 l'unité, 150 pommes au miel pour 7,50 l'unité, et s'ils achètent 150 carottes ou maïs c'est à 5 l'unité. Achat en gros et redistribué dans tout Bruma !! Les affaires commencent !", "notePar": "Faelix", "statut": "Lu", "dateTraitement": "20/12", "notes": ""},
    {"id": "MS0003", "date": "2026-10-19T12:00:00", "expediteur": "Faelix", "destinataire": "Dana", "message": "Je me suis permis de payer la publicité dans le journal, 350 septimes, et de faire le croquis en un temps record !", "notePar": "Faelix", "statut": "Lu", "dateTraitement": "20/10", "notes": ""},
    {"id": "MS0004", "date": "2026-10-20T12:00:00", "expediteur": "Méréva D. Valdravius", "destinataire": "Faelix", "message": "C'EST HORS DE QUESTION, LE PRIX C'EST 10 SEPTIMES NON NÉGOCIABLE, JE VAIS TOUT CASSER, JE REFUSE CETTE COMMANDE.", "notePar": "Dana", "statut": "Lu", "dateTraitement": "21/10", "notes": ""},
    {"id": "MS0005", "date": "2026-10-20T12:00:00", "expediteur": "Méréva D. Valdravius", "destinataire": "Faelix", "message": "Pour le journal c'est top, et on rediscute des parts de l'entreprise bientôt. J'ai un Khajiit à te présenter, il veut travailler pour moi.", "notePar": "Dana", "statut": "Lu", "dateTraitement": "21/10", "notes": ""}
  ],
  bilans: [
    {"id": "BL0001", "debut": "2026-10-05", "fin": "2026-10-11", "commentaire": "Semaine du 05/10 : comme vous pouvez le voir, nous n'avons pas fait de bénéfice cette semaine. J'ai beaucoup investi pour le départ et ce n'est pas fini : il y a 2100 septimes de commande en attente à la Compagnie orientale."}
  ]
};
