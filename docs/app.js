/* ═════════════ État & utilitaires ═════════════ */
var S = null;            // état renvoyé par le serveur
var VIEW = 'accueil';
var BON = [];            // lignes du bon en cours
var DECL = { action: 'Vente' };
var FILT = { emp: '', action: '', art: '', q: '', du: '', au: '' };
var JETON = '';

var NAV = [
  ['accueil', '⌂', 'Accueil'], ['declarer', '✎', 'Déclarer'], ['registre', '☰', 'Registre'],
  ['reserves', '⚖', 'Réserves'], ['atelier', '⚗', 'Atelier'], ['catalogue', '❦', 'Catalogue'],
  ['depenses', '⚔', 'Dépenses'], ['contrats', '✠', 'Contrats'], ['missives', '✉', 'Missives'],
  ['bilans', '❧', 'Bilans'], ['compagnons', '☗', 'Compagnons']
];

function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function num(v) { var n = Number(String(v).replace(',', '.')); return isFinite(n) ? n : 0; }
function fmt(n, d) { return num(n).toLocaleString('fr-FR', { maximumFractionDigits: d == null ? 2 : d }); }
function sept(n) { return '<span style="white-space:nowrap">' + fmt(n) + '<span class="coin" title="septimes"></span></span>'; }
function $(id) { return document.getElementById(id); }
function byId(list, id) { for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i]; return null; }
function art(id) { return byId(S.articles, id) || { nom: '?', type: '' }; }
function calcArt(id) { return byId(S.calc.articles, id) || { stock: 0 }; }
function emp(id) { return byId(S.employes, id) || { nom: '—' }; }
function paliersDe(id) { return (S.paliers || []).filter(function (p) { return p.produitId === id && num(p.qteMin) > 0; }).sort(function (a, b) { return num(a.qteMin) - num(b.qteMin); }); }
function prixVenteQ(a, q) { var p = num(a.prixVente); paliersDe(a.id).forEach(function (x) { if (q >= num(x.qteMin)) p = num(x.prixUnitaire); }); return p; }
function seuilPalier(a, q) { var s = 0; paliersDe(a.id).forEach(function (x) { if (q >= num(x.qteMin)) s = num(x.qteMin); }); return s; }
function textePaliers(id) { var pl = paliersDe(id); return pl.length ? '<div class="paliers">' + pl.map(function (x) { return 'dès ' + fmt(x.qteMin) + ' : ' + fmt(x.prixUnitaire); }).join(' · ') + '</div>' : ''; }
function me() { return S && S.moi ? S.moi.id : ''; }
function pad(n) { return (n < 10 ? '0' : '') + n; }
function nowLocal() { var d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes()); }
function dfr(iso, withTime) {
  if (!iso) return '';
  var s = String(iso); var d = s.slice(8, 10) + '/' + s.slice(5, 7) + '/' + s.slice(0, 4);
  if (withTime && s.length > 15 && s.slice(11, 16) !== '12:00' && s.slice(11, 16) !== '00:00') d += ' ' + s.slice(11, 16);
  return d;
}
function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
function lsDel(k) { try { localStorage.removeItem(k); } catch (e) {} }
JETON = lsGet('palais.jeton') || '';

/* Calendrier de Tamriel (pour l'ambiance) */
function tamriel(d) {
  var jours = ['Sundas', 'Morndas', 'Tirdas', 'Middas', 'Turdas', 'Fredas', 'Loredas'];
  var mois = ['Primétoile', 'Clairciel', 'Semailles', 'Ondepluie', 'Plantaisons', "Mi-l'An", 'Hautzénith', 'Vifazur', 'Âtrefeu', 'Soufflegivre', 'Sombreciel', 'Soirétoile'];
  return jours[d.getDay()] + ' ' + d.getDate() + ' ' + mois[d.getMonth()] + ', 4E 201';
}

function call(fn) {
  var args = Array.prototype.slice.call(arguments, 1);
  $('loading').classList.add('on');
  return new Promise(function (res, rej) {
    google.script.run.withSuccessHandler(function (x) { $('loading').classList.remove('on'); res(x); })
      .withFailureHandler(function (e) {
        $('loading').classList.remove('on');
        var msg = e && e.message ? e.message : String(e);
        if (/SESSION/.test(msg)) { afficherConnexion('Ta session a expiré, reconnecte-toi.'); rej(e); return; }
        toast(msg, true); rej(e);
      })
      .api(JETON, fn, args);
  });
}
function setState(st) { S = st; renderChrome(); render(); }
var tt;
function toast(msg, err) { var t = $('toast'); t.textContent = msg; t.className = 'toast on' + (err ? ' err' : ''); clearTimeout(tt); tt = setTimeout(function () { t.className = 'toast'; }, 3200); }

function openModal(html) { $('modal').innerHTML = html; $('veil').classList.add('on'); }
function closeModal() { $('veil').classList.remove('on'); }
$('veil').addEventListener('click', function (e) { if (e.target === $('veil')) closeModal(); });
function confirmBox(title, text, okLabel, onOk) {
  openModal('<h3>' + esc(title) + '</h3><p>' + text + '</p><div class="actions"><button class="btn ghost" onclick="closeModal()">Annuler</button><button class="btn red" id="okb">' + esc(okLabel) + '</button></div>');
  $('okb').onclick = function () { closeModal(); onOk(); };
}

/* ═════════════ Cadre : navigation, plume ═════════════ */
function renderChrome() {
  $('tdate').textContent = tamriel(new Date());
  $('nav').innerHTML = NAV.map(function (n) {
    var pill = '';
    if (n[0] === 'missives' && S.calc.missivesNonLues) pill = '<span class="pill">' + S.calc.missivesNonLues + '</span>';
    if (n[0] === 'reserves' && S.calc.alertes) pill = '<span class="pill">' + S.calc.alertes + '</span>';
    if (n[0] === 'declarer' && BON.length) pill = '<span class="pill">' + BON.length + '</span>';
    return '<button class="' + (VIEW === n[0] ? 'on' : '') + '" onclick="go(\'' + n[0] + '\')"><span class="ico">' + n[1] + '</span>' + n[2] + pill + '</button>';
  }).join('');
  $('moi').innerHTML = esc(S.moi.nom) + '<small>' + esc(S.moi.role) + '</small>';
  document.body.classList.toggle('pas-gestion', !S.moi.gestion);
  $('dblink').href = S.dbUrl || '#'; $('dblink').style.display = S.dbUrl ? '' : 'none';
}
function go(v) { VIEW = v; renderChrome(); render(); window.scrollTo(0, 0); }

function header(title, sub, right) {
  return '<div class="page-h"><div><h2>' + title + '</h2>' + (sub ? '<div class="sub">' + sub + '</div>' : '') + '</div>' + (right || '') + '</div><div class="rule"></div>';
}
function render() {
  var f = { accueil: vAccueil, declarer: vDeclarer, registre: vRegistre, reserves: vReserves, atelier: vAtelier, catalogue: vCatalogue,
    depenses: vDepenses, contrats: vContrats, missives: vMissives, bilans: vBilans, compagnons: vCompagnons }[VIEW];
  $('view').innerHTML = f();
  if (VIEW === 'declarer') declUpdate();
}
function statutBadge(s) {
  var c = { 'OK': 'b-ok', 'À produire': 'b-warn', 'À racheter': 'b-warn', 'Négatif': 'b-bad', 'Non suivi': 'b-mute' }[s] || 'b-mute';
  return '<span class="badge ' + c + '">' + esc(s) + '</span>';
}
function actifs(type) { return S.articles.filter(function (a) { return a.actif === 'Oui' && (!type || a.type === type); }); }
function optsArticles(list, sel) { return list.map(function (a) { return '<option value="' + a.id + '"' + (a.id === sel ? ' selected' : '') + '>' + esc(a.nom) + '</option>'; }).join(''); }
function optsEmp(sel, all) { return S.employes.filter(function (e) { return all || e.actif === 'Oui'; }).map(function (e) { return '<option value="' + e.id + '"' + (e.id === sel ? ' selected' : '') + '>' + esc(e.nom) + '</option>'; }).join(''); }

/* ═════════════ Accueil ═════════════ */
function vAccueil() {
  var F = S.calc.finances, C = S.calc;
  var h = header('Le comptoir', 'Tout ce qui se trame derrière les étals');

  // Chiffres clés : une rangée compacte
  h += '<div class="kpis">' +
    kpiMini('Chiffre d\'affaires', sept(F.ventes), F.impayes ? fmt(F.impayes) + ' impayés' : 'Tout est encaissé') +
    kpiMini('Rachats', sept(F.achats), 'Ingrédients & marchandises') +
    kpiMini('Salaires', sept(F.salaires), fmt(F.masseSalariale) + ' / semaine' + (F.salairesAttente ? ' · ' + fmt(F.salairesAttente) + ' en attente' : '')) +
    kpiMini('Autres frais', sept(F.autresDepenses), F.depensesAttente - (F.salairesAttente || 0) > 0 ? fmt(F.depensesAttente - (F.salairesAttente || 0)) + ' en attente' : 'Loyer, taxe, réclames…') +
    '<div class="card kpi mini benef"><div class="lbl">Bénéfice</div><div class="val"><span class="' + (F.resultat >= 0 ? 'pos' : 'neg') + '">' + sept(F.resultat) + '</span></div><div class="hint">CA − rachats − salaires − frais</div></div>' +
    '</div>';

  // À surveiller (gauche) + graphique et repères (droite)
  var al = S.articles.filter(function (a) { var s = calcArt(a.id).statut; return a.actif === 'Oui' && s !== 'OK' && s !== 'Non suivi'; })
    .sort(function (a, b) { var r = { 'Négatif': 0, 'À racheter': 1, 'À produire': 1 }; return (r[calcArt(a.id).statut] || 2) - (r[calcArt(b.id).statut] || 2) || a.nom.localeCompare(b.nom); });
  h += '<div class="accueil-mid">';
  h += '<div class="card surv"><div class="card-h"><h3>À surveiller</h3><a href="#" class="small" onclick="go(\'reserves\');return false">' + al.length + ' alerte' + (al.length > 1 ? 's' : '') + ' →</a></div>' +
    (al.length ? '<div class="surv-liste"><table><tr><th>Article</th><th class="n">Stock</th><th class="n">Seuil</th><th>Statut</th></tr>' +
      al.map(function (a) { var c = calcArt(a.id); return '<tr><td>' + esc(a.nom) + '</td><td class="n ' + (c.stock < 0 ? 'neg' : '') + '">' + fmt(c.stock) + '</td><td class="n">' + fmt(a.seuil) + '</td><td>' + statutBadge(c.statut) + '</td></tr>'; }).join('') +
      '</table></div>' : '<div class="empty">Les réserves sont pleines.</div>') + '</div>';

  h += '<div class="droite"><div class="card"><div class="card-h"><h3>Les 3 dernières semaines</h3><div class="legend"><span><i style="background:var(--pink)"></i>Ventes</span><span><i style="background:var(--choco)"></i>Rachats + dépenses</span></div></div>' +
    graphiqueSemaines(C.semaines.slice(-3)) + '</div>' +
    '<div class="reperes">' +
    kpiMini('Alertes stock', '<span class="' + (C.alertes ? 'neg' : 'pos') + '">' + C.alertes + '</span>', '<a href="#" onclick="go(\'reserves\');return false">Voir les réserves</a>') +
    kpiMini('Missives', C.missivesNonLues, C.missivesNonLues ? 'non lues' : 'Aucune en attente') +
    kpiMini('Valeur du stock', sept(C.valeurProduits + C.valeurIngredients), 'Confiseries ' + fmt(C.valeurProduits)) +
    '</div></div></div>';

  // Par compagnon / par confiserie
  h += '<div class="grid g2" style="margin-top:14px"><div class="card"><h3>Par compagnon</h3><div class="tbl-wrap"><table><tr><th>Nom</th><th class="n">Ventes</th><th class="n">Rachats</th><th class="n">Fabriqué</th><th class="n">Dépenses</th></tr>' +
    S.employes.map(function (e) { var x = S.calc.employes[e.id] || {}; return '<tr><td>' + esc(e.nom) + '</td><td class="n">' + sept(x.ventes) + '</td><td class="n">' + sept(x.achats) + '</td><td class="n">' + fmt(x.fabrique) + '</td><td class="n">' + sept(x.depenses) + '</td></tr>'; }).join('') +
    '</table></div></div>';
  h += '<div class="card"><h3>Par confiserie</h3><div class="tbl-wrap"><table><tr><th>Confiserie</th><th class="n">Stock</th><th class="n">Vendus</th><th class="n">Chiffre</th></tr>' +
    actifs('Produit').map(function (a) { var c = calcArt(a.id); return '<tr><td>' + esc(a.nom) + '</td><td class="n">' + fmt(c.stock) + '</td><td class="n">' + fmt(c.vendu) + '</td><td class="n">' + sept(c.ca) + '</td></tr>'; }).join('') +
    '</table></div></div></div>';
  return h;
}
function kpiMini(l, v, hint) { return '<div class="card kpi mini"><div class="lbl">' + l + '</div><div class="val">' + v + '</div><div class="hint">' + (hint || '') + '</div></div>'; }

/* Graphique en barres : valeurs au-dessus des barres + échelle graduée */
function pasRond(max) {
  var brut = max / 4, p = Math.pow(10, Math.floor(Math.log(brut) / Math.LN10)), n = brut / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
}
function graphiqueSemaines(w) {
  if (!w.length) return '<div class="empty">Pas encore de mouvements.</div>';
  var mx = 0; w.forEach(function (x) { mx = Math.max(mx, x.ventes, x.sorties); });
  var pas = mx > 0 ? pasRond(mx) : 100, haut = Math.max(pas, Math.ceil(mx / pas) * pas); if (mx / haut > .88) haut += pas;
  var grad = ''; for (var v = 0; v <= haut + 1e-9; v += pas) grad += '<div class="gr" style="bottom:' + (v / haut * 100) + '%"><span>' + fmt(v, 0) + '</span></div>';
  var barre = function (val, cls, titre) {
    return '<div class="b ' + cls + '" style="height:' + (val / haut * 100) + '%" title="' + titre + ' : ' + fmt(val) + ' septimes"><em>' + fmt(val, 0) + '</em></div>';
  };
  return '<div class="chart2"><div class="grille">' + grad + '</div><div class="cols">' + w.map(function (x) {
    var solde = x.ventes - x.sorties;
    return '<div class="col"><div class="bars">' + barre(x.ventes, 'v', 'Ventes') + barre(x.sorties, 's', 'Rachats + dépenses') + '</div>' +
      '<div class="lb">Sem. du ' + x.semaine.slice(8, 10) + '/' + x.semaine.slice(5, 7) + '<b class="' + (solde >= 0 ? 'pos' : 'neg') + '">' + (solde >= 0 ? '+' : '') + fmt(solde, 0) + '</b></div></div>';
  }).join('') + '</div></div>';
}
function kpi(l, v, hint) { return '<div class="card kpi"><div class="lbl">' + l + '</div><div class="val">' + v + '</div><div class="hint">' + (hint || '') + '</div></div>'; }

/* ═════════════ Déclarer (bon multi-lignes) ═════════════ */
function vDeclarer() {
  var a = DECL.action;
  var h = header('Déclarer', 'Rédige un bon : ajoute une ou plusieurs lignes, puis scelle-le.');
  h += '<div class="split"><div class="card">';
  h += '<div class="seg" style="margin-bottom:16px">' + ['Vente', 'Rachat', 'Fabrication', 'Ajustement'].map(function (x) {
    return '<button class="' + (a === x ? 'on' : '') + '" onclick="DECL.action=\'' + x + '\';DECL.art=\'\';render()">' + { Vente: '🪙 ', Rachat: '⚖ ', Fabrication: '⚗ ', Ajustement: '✎ ' }[x] + x + '</button>';
  }).join('') + '</div>';
  var list = a === 'Vente' ? actifs('Produit') : a === 'Fabrication' ? actifs('Produit').filter(function (p) { return S.recettes.some(function (r) { return r.produitId === p.id; }); }) : actifs();
  if (!DECL.art || !list.some(function (x) { return x.id === DECL.art; })) DECL.art = list.length ? list[0].id : '';
  h += '<div class="row"><div class="field" style="flex:2 1 220px"><label>Article</label><select id="d-art" onchange="DECL.art=this.value;declUpdate()">' +
    (a === 'Rachat' || a === 'Ajustement'
      ? '<optgroup label="Confiseries">' + optsArticles(list.filter(function (x) { return x.type === 'Produit'; }), DECL.art) + '</optgroup><optgroup label="Ingrédients">' + optsArticles(list.filter(function (x) { return x.type !== 'Produit'; }), DECL.art) + '</optgroup>'
      : optsArticles(list, DECL.art)) + '</select></div>' +
    '<div class="field"><label>' + (a === 'Ajustement' ? 'Correction (+ / −)' : 'Quantité') + '</label><input id="d-qte" type="number" step="1" value="1" oninput="declUpdate()"></div></div>';
  if (a === 'Vente' || a === 'Rachat') {
    h += '<div class="row" style="margin-top:10px"><div class="field"><label>Prix unitaire</label><input id="d-prix" type="number" step="0.01" placeholder="catalogue" oninput="declUpdate()"></div>' +
      '<div class="field"><label>Paiement</label><select id="d-pay"><option>Payé</option><option>En attente</option></select></div></div>';
    h += '<div class="row" style="margin-top:10px">' + (a === 'Vente' ? '<div class="field"><label>Contrat</label><select id="d-ctr" onchange="declUpdate()"><option value="">— Vente au comptoir —</option></select></div>' : '') +
      '<div class="field"><label>' + (a === 'Vente' ? 'Client' : 'Fournisseur') + '</label><input id="d-cli" placeholder="facultatif"></div></div>';
  }
  h += '<div class="row" style="margin-top:10px"><div class="field"><label>Date</label><input id="d-date" type="datetime-local" value="' + nowLocal() + '"></div>' +
    '<div class="field" style="flex:2 1 220px"><label>Notes</label><input id="d-notes" placeholder="facultatif"></div></div>';
  h += '<div id="d-info" style="margin-top:14px"></div>';
  h += '<div style="margin-top:14px;display:flex;gap:10px;flex-wrap:wrap"><button class="btn" onclick="addLigne()">+ Ajouter au bon</button></div></div>';

  // Bon
  h += '<div class="ticket"><h3 class="cinzel"><span>Bon en cours</span><span class="muted small">' + esc(emp(me()).nom) + '</span></h3>';
  if (!BON.length) h += '<div class="empty">Aucune ligne pour l\'instant.</div>';
  else {
    var tot = 0;
    h += '<div class="tbl-wrap"><table><tr><th>Action</th><th>Article</th><th class="n">Qté</th><th class="n">P.U.</th><th class="n">Montant</th><th></th></tr>' + BON.map(function (l, i) {
      var pu = prixLigne(l), p = pu * l.qte; if (l.action === 'Vente') tot += p; if (l.action === 'Rachat') tot -= p;
      var base = l.action === 'Vente' ? num(art(l.articleId).prixVente) : 0;
      return '<tr><td class="act-' + l.action + '">' + l.action + '</td><td>' + esc(art(l.articleId).nom) + '</td><td class="n">' + fmt(l.qte) + '</td><td class="n">' + (pu ? (base && pu < base ? '<s class="muted small">' + fmt(base) + '</s> ' : '') + fmt(pu) : '—') + '</td><td class="n">' + (p ? sept(p) : '—') + '</td><td><button class="icon-btn" onclick="BON.splice(' + i + ',1);render();renderChrome()">✕</button></td></tr>';
    }).join('') + '</table></div><p style="text-align:right;margin:10px 0 0">Solde du bon : <b>' + sept(tot) + '</b></p>';
    var aVente = BON.some(function (l) { return l.action === 'Vente'; });
    h += '<div style="display:flex;justify-content:space-between;margin-top:12px;gap:8px;flex-wrap:wrap"><button class="btn ghost" onclick="BON=[];render();renderChrome()">Vider</button>' +
      (aVente ? '<button class="btn" onclick="devisModal()" title="Devis ou facture en PDF pour le client, sans sceller le bon">📜 Devis / Facture</button>' : '') +
      '<button class="btn gold" onclick="sceller(false)">Sceller le bon</button></div>';
  }
  h += '</div></div>';
  return h;
}

function declUpdate() {
  var a = DECL.action, el = $('d-info'); if (!el) return;
  var ar = art(DECL.art), q = num(($('d-qte') || {}).value), c = calcArt(DECL.art);
  if (a === 'Vente' && $('d-ctr')) {
    var cur = $('d-ctr').value;
    var cs = S.contrats.filter(function (x) { return x.articleId === DECL.art && (x.statut === 'Accepté' || x.statut === 'En cours'); });
    $('d-ctr').innerHTML = '<option value="">— Vente au comptoir —</option>' + cs.map(function (x) {
      var k = byId(S.calc.contrats, x.id) || {}; return '<option value="' + x.id + '"' + (x.id === cur ? ' selected' : '') + '>' + esc(x.client) + ' — reste ' + fmt(k.reste) + ' à ' + fmt(x.prixUnitaire) + '</option>';
    }).join('');
  }
  var ctr = $('d-ctr') && $('d-ctr').value ? byId(S.contrats, $('d-ctr').value) : null;
  var dejaBon = a === 'Vente' && !ctr && ($('d-prix') || {}).value === '' ? qteGroupe(DECL.art) : 0;
  var prixCat = a === 'Vente' ? prixVenteQ(ar, q + dejaBon) : a === 'Rachat' ? num(ar.prixAchat) : 0;
  if ($('d-prix')) $('d-prix').placeholder = 'catalogue : ' + fmt(ctr ? ctr.prixUnitaire : prixCat);
  var prix = $('d-prix') && $('d-prix').value !== '' ? num($('d-prix').value) : (ctr ? num(ctr.prixUnitaire) : prixCat);
  var used = enCours(DECL.art);
  var h = '';
  if (a === 'Vente') {
    var dispo = c.stock - used;
    h = '<div class="' + (q > dispo ? 'warn-box' : 'note-box') + '">En réserve : <b>' + fmt(dispo) + '</b> ' + esc(ar.nom) + (used ? ' (après le bon)' : '') + ' · Montant : <b>' + sept(q * prix) + '</b>' + (prix < num(ar.prixVente) ? ' · <i>' + (!ctr && ($('d-prix') || {}).value === '' && prix === prixVenteQ(ar, q + dejaBon) ? 'prix dégressif (dès ' + fmt(seuilPalier(ar, q + dejaBon)) + (dejaBon ? ', avec les ' + fmt(dejaBon) + ' déjà dans le bon' : '') + ') : ' + fmt(prix) + ' / u.' : 'remise de ' + fmt(num(ar.prixVente) - prix) + ' / u.') + '</i>' : '') + '</div>' + textePaliers(ar.id);
  } else if (a === 'Rachat') {
    h = '<div class="note-box">Coût : <b>' + sept(q * prix) + '</b> · Stock après : ' + fmt(c.stock + used + q) + '</div>';
  } else if (a === 'Fabrication') {
    var lignes = S.recettes.filter(function (r) { return r.produitId === DECL.art; });
    var ok = true;
    h = '<div class="tbl-wrap"><table><tr><th>Ingrédient</th><th class="n">Requis</th><th class="n">En réserve</th><th></th></tr>' + lignes.map(function (r) {
      var need = q * num(r.qte), st = calcArt(r.ingredientId).stock - enCours(r.ingredientId); if (st < need) ok = false;
      return '<tr><td>' + esc(art(r.ingredientId).nom) + '</td><td class="n">' + fmt(need) + '</td><td class="n">' + fmt(st) + '</td><td>' + (st >= need ? '<span class="badge b-ok">OK</span>' : '<span class="badge b-bad">Manque ' + fmt(need - st) + '</span>') + '</td></tr>';
    }).join('') + '</table></div>';
    var f = calcArt(DECL.art).faisable;
    h += '<div class="' + (ok ? 'note-box' : 'warn-box') + '" style="margin-top:10px">' + (ok ? 'Les réserves suffisent.' : 'Réserves insuffisantes : il faudra racheter, ou forcer la déclaration.') + ' Fabricable au maximum : <b>' + fmt(f) + '</b>. Coût de revient : ' + sept(q * c.cout) + '</div>';
  } else {
    h = '<div class="note-box">Corrige le stock après un inventaire (perte, vol, cadeau…). Stock actuel : <b>' + fmt(c.stock) + '</b> → ' + fmt(c.stock + q) + '</div>';
  }
  el.innerHTML = h;
}
// Quantité vendue au prix catalogue pour un article, toutes lignes du bon confondues (le palier s'applique au total)
function qteGroupe(id) {
  var q = 0; BON.forEach(function (l) { if (l.action === 'Vente' && l.articleId === id && l.prixApplique === '' && !l.contratId) q += num(l.qte); }); return q;
}
function prixLigne(l) {
  if (l.prixApplique !== '' && l.prixApplique != null) return num(l.prixApplique);
  if (l.contratId) { var c = byId(S.contrats, l.contratId); if (c) return num(c.prixUnitaire); }
  if (l.action === 'Vente') return prixVenteQ(art(l.articleId), qteGroupe(l.articleId));
  if (l.action === 'Rachat') return num(art(l.articleId).prixAchat);
  return 0;
}
// Effet des lignes déjà dans le bon sur un article (vente/consommation = négatif)
function enCours(id) {
  var u = 0;
  BON.forEach(function (l) {
    if (l.articleId === id) u += l.action === 'Vente' ? l.qte : -l.qte;
    if (l.action === 'Fabrication') S.recettes.forEach(function (r) { if (r.produitId === l.articleId && r.ingredientId === id) u += l.qte * num(r.qte); });
  });
  return u;
}
function addLigne() {
  var q = num($('d-qte').value);
  if (DECL.action !== 'Ajustement' && !(q > 0)) return toast('Quantité invalide.', true);
  if (!q) return toast('Quantité invalide.', true);
  var a = art(DECL.art);
  var ctr = $('d-ctr') ? $('d-ctr').value : '';
  var c = ctr ? byId(S.contrats, ctr) : null;
  var prix = $('d-prix') && $('d-prix').value !== '' ? $('d-prix').value : '';
  var est = prix !== '' ? num(prix) : c ? num(c.prixUnitaire) : DECL.action === 'Vente' ? prixVenteQ(a, q) : DECL.action === 'Rachat' ? num(a.prixAchat) : 0;
  var d = $('d-date').value;
  BON.push({ action: DECL.action, articleId: DECL.art, qte: q, prixApplique: prix, prixEstime: est, contratId: ctr,
    client: $('d-cli') ? $('d-cli').value : '', paiement: $('d-pay') ? $('d-pay').value : '', notes: $('d-notes').value,
    date: d ? d + ':00' : '', employeId: me() });
  render(); renderChrome();
}
function sceller(forcer) {
  var lignes = BON.map(function (l) { var o = Object.assign({}, l); delete o.prixEstime; o.employeId = me(); return o; });
  call('addOperations', lignes, forcer).then(function (r) {
    if (!r.ok) {
      openModal('<h3>Les réserves ne suffisent pas</h3><table><tr><th>Article</th><th class="n">Requis</th><th class="n">Disponible</th></tr>' +
        r.manques.map(function (m) { return '<tr><td>' + esc(m.nom) + (m.pour ? ' <span class="muted small">(pour ' + esc(m.pour) + ')</span>' : '') + '</td><td class="n">' + fmt(m.requis) + '</td><td class="n neg">' + fmt(m.dispo) + '</td></tr>'; }).join('') +
        '</table><p class="muted">Tu peux corriger le bon, ou le sceller quand même (le stock passera en négatif).</p><div class="actions"><button class="btn ghost" onclick="closeModal()">Corriger</button><button class="btn red" onclick="closeModal();sceller(true)">Sceller quand même</button></div>');
      return;
    }
    BON = []; toast('Bon scellé et consigné au registre.'); setState(r.state);
  });
}

/* ═════════════ Registre ═════════════ */
function vRegistre() {
  var h = header('Registre', 'Toutes les opérations consignées', '<button class="btn sm" onclick="go(\'declarer\')">+ Déclarer</button>');
  h += '<div class="filters">' +
    '<div class="field"><label>Compagnon</label><select onchange="FILT.emp=this.value;render()"><option value="">Tous</option>' + optsEmp(FILT.emp, true) + '</select></div>' +
    '<div class="field"><label>Action</label><select onchange="FILT.action=this.value;render()"><option value="">Toutes</option>' + ['Vente', 'Rachat', 'Fabrication', 'Ajustement'].map(function (x) { return '<option' + (x === FILT.action ? ' selected' : '') + '>' + x + '</option>'; }).join('') + '</select></div>' +
    '<div class="field"><label>Article</label><select onchange="FILT.art=this.value;render()"><option value="">Tous</option>' + optsArticles(S.articles, FILT.art) + '</select></div>' +
    '<div class="field"><label>Du</label><input type="date" value="' + FILT.du + '" onchange="FILT.du=this.value;render()"></div>' +
    '<div class="field"><label>Au</label><input type="date" value="' + FILT.au + '" onchange="FILT.au=this.value;render()"></div></div>';
  var ops = S.operations.filter(function (o) {
    var d = String(o.date).slice(0, 10);
    return (!FILT.emp || o.employeId === FILT.emp) && (!FILT.action || o.action === FILT.action) && (!FILT.art || o.articleId === FILT.art) &&
      (!FILT.du || d >= FILT.du) && (!FILT.au || d <= FILT.au);
  }).sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : (a.id < b.id ? 1 : -1); });
  var tv = 0, ta = 0;
  ops.forEach(function (o) { if (o.action === 'Vente') tv += num(o.montant); if (o.action === 'Rachat') ta += num(o.montant); });
  var deps = S.depenses.filter(function (d) { var x = String(d.date).slice(0, 10); return (!FILT.du || x >= FILT.du) && (!FILT.au || x <= FILT.au) && (!FILT.emp || d.employeId === FILT.emp); });
  var td = deps.reduce(function (s, d) { return s + num(d.montant); }, 0);
  h += '<p class="small"><b>' + ops.length + '</b> opérations · ventes ' + sept(tv) + ' · rachats ' + sept(ta) + ' · dépenses sur la période : ' + sept(td) + ' (' + deps.length + ', voir l\'onglet Dépenses)</p>';
  h += ops.length ? '<div class="tbl-wrap"><table><tr><th>Date</th><th>Compagnon</th><th>Action</th><th>Article</th><th class="n">Qté</th><th class="n">Prix</th><th class="n">Montant</th><th>Client</th><th>Paiement</th><th>Notes</th><th></th></tr>' +
    ops.map(function (o) {
      return '<tr><td>' + dfr(o.date, true) + '</td><td>' + esc(emp(o.employeId).nom) + '</td><td class="act-' + o.action + '">' + o.action + '</td><td>' + esc(art(o.articleId).nom) + '</td><td class="n">' + fmt(o.qte) + '</td><td class="n">' + (num(o.prixApplique) ? fmt(o.prixApplique) : '') + '</td><td class="n">' + (num(o.montant) ? sept(o.montant) : '') + '</td><td>' + esc(o.client) + (o.contratId ? ' <span class="badge b-info">' + esc(o.contratId) + '</span>' : '') + '</td><td>' + (o.paiement === 'En attente' ? '<span class="badge b-warn">En attente</span>' : esc(o.paiement)) + '</td><td class="small">' + esc(o.notes) + '</td><td><button class="icon-btn" title="Supprimer" data-g onclick="delRec(\'Operations\',\'' + o.id + '\')">✕</button></td></tr>';
    }).join('') + '</table></div>' : '<div class="empty">Aucune opération ne correspond.</div>';
  return h;
}
function delRec(table, id) {
  confirmBox('Effacer cette ligne ?', 'L\'entrée <b>' + esc(id) + '</b> sera rayée du grand livre. Les stocks et les comptes seront recalculés.', 'Effacer', function () {
    call('deleteRecord', table, id).then(function (st) { toast('Ligne effacée.'); setState(st); });
  });
}

/* ═════════════ Réserves ═════════════ */
function vReserves() {
  var h = header('Réserves', 'Stocks calculés en direct à partir du registre — les prix se modifient directement dans le tableau',
    '<div class="px-bar"> <button class="btn sm gold" data-g id="px-save" onclick="savePrix()" disabled>Enregistrer les prix</button><button class="btn sm ghost" data-g id="px-reset" onclick="render()" disabled>Annuler</button><button class="btn sm" onclick="inventaire()">Faire l\'inventaire</button><button class="btn sm" data-g onclick="editArticle(null,\'Produit\')">+ Confiserie</button><button class="btn sm ghost" data-g onclick="editArticle(null,\'Ingrédient\')">+ Ingrédient</button></div>');
  h += resTable('Confiseries', actifs('Produit'), true) + '<div style="height:18px"></div>' + resTable('Ingrédients', actifs('Ingrédient'), false);
  var inactifs = S.articles.filter(function (a) { return a.actif !== 'Oui'; });
  if (inactifs.length) h += '<p class="muted small" style="margin-top:12px">' + inactifs.length + ' article(s) inactif(s) masqué(s) — voir le Catalogue.</p>';
  return h;
}
function resTable(title, list, prod) {
  var h = '<div class="card"><h3>' + title + '</h3><div class="tbl-wrap"><table><tr><th>Article</th><th class="n">Stock</th><th style="width:18%"></th><th class="n">Seuil</th>' +
    (prod ? '<th class="n">Prix de vente</th><th class="n">Prix d\'achat</th><th class="n">Fabricable</th>' : '<th class="n">Prix d\'achat</th>') +
    '<th class="n">Valeur</th><th>Statut</th><th></th><th></th></tr>';
  h += list.map(function (a) {
    var c = calcArt(a.id), s = num(a.seuil) || 1, pct = Math.max(0, Math.min(100, c.stock / (s * 2) * 100));
    var act = prod && c.faisable !== null ? 'Fabrication' : 'Rachat';
    return '<tr><td>' + esc(a.nom) + '</td><td class="n"><b class="' + (c.stock < 0 ? 'neg' : '') + '">' + fmt(c.stock) + '</b></td><td><div class="bar' + (c.stock <= num(a.seuil) ? ' low' : '') + '"><i style="width:' + pct + '%"></i></div></td><td class="n">' + fmt(a.seuil) + '</td>' +
      (prod ? '<td class="n">' + champPrix(a, 'prixVente') + '</td><td class="n">' + champPrix(a, 'prixAchat') +
          (c.faisable !== null ? '<div class="paliers" title="Coût calculé d\'après la recette, utilisé tant que le prix d\'achat vaut 0">recette : ' + fmt(c.coutRecette) + '</div>' : '') + '</td>' +
        '<td class="n">' + (c.faisable === null ? '—' : fmt(c.faisable)) + '</td>'
        : '<td class="n">' + champPrix(a, 'prixAchat') + '</td>') +
      '<td class="n">' + sept(c.valeur) + '</td><td>' + statutBadge(c.statut) + '</td><td><button class="btn sm ghost" onclick="DECL.action=\'' + act + '\';DECL.art=\'' + a.id + '\';go(\'declarer\')">' + (act === 'Fabrication' ? 'Fabriquer' : 'Racheter') + '</button></td>' +
      '<td class="res-act"><button class="icon-btn" title="Modifier ' + esc(a.nom) + '" aria-label="Modifier ' + esc(a.nom) + '" data-g onclick="editArticle(\'' + a.id + '\')">✎</button>' +
      '<button class="icon-btn" title="Supprimer ' + esc(a.nom) + '" aria-label="Supprimer ' + esc(a.nom) + '" data-g onclick="supprimerArticle(\'' + a.id + '\')">✕</button></td></tr>';
  }).join('');
  return h + '</table></div></div>';
}

/* Prix modifiables dans les réserves */
function champPrix(a, champ) {
  var v = num(a[champ]);
  if (!S.moi.gestion) return v ? sept(v) : '—';
  return '<input class="px" type="number" min="0" step="0.01" inputmode="decimal" data-id="' + a.id + '" data-champ="' + champ + '" data-init="' + v + '" value="' + v + '" oninput="pxModif(this)" aria-label="' + (champ === 'prixVente' ? 'Prix de vente' : 'Prix d\'achat') + ' de ' + esc(a.nom) + '">';
}
function pxChanges() {
  var out = [];
  document.querySelectorAll('.px').forEach(function (i) {
    if (i.value !== '' && num(i.value) !== num(i.dataset.init)) out.push({ id: i.dataset.id, champ: i.dataset.champ, prix: i.value });
  });
  return out;
}
function pxModif(el) {
  el.classList.toggle('modif', el.value === '' || num(el.value) !== num(el.dataset.init));
  var n = pxChanges().length;
  $('px-save').disabled = !n; $('px-reset').disabled = !n;
  $('px-save').textContent = n ? 'Enregistrer ' + n + ' prix' : 'Enregistrer les prix';
}
function savePrix() {
  var ch = pxChanges();
  if (!ch.length) return;
  call('savePrix', ch).then(function (st) { toast(ch.length + ' prix mis à jour.'); setState(st); });
}

/* Inventaire : on saisit ce qu'on a compté, l'appli crée les ajustements */
function inventaire() {
  var list = S.articles.filter(function (a) { return a.actif === 'Oui'; }).sort(function (a, b) { return a.type === b.type ? a.nom.localeCompare(b.nom) : a.type === 'Produit' ? -1 : 1; });
  openModal('<h3>Inventaire</h3><p class="muted small" style="margin-top:0">Inscris ce que tu as réellement compté. Laisse vide ce que tu n\'as pas vérifié. Chaque écart devient un ajustement au registre.</p>' +
    '<div class="tbl-wrap"><table><tr><th>Article</th><th class="n">Registre</th><th class="n" style="width:110px">Compté</th></tr>' +
    list.map(function (a) { var c = calcArt(a.id); return '<tr><td>' + esc(a.nom) + '</td><td class="n ' + (c.stock < 0 ? 'neg' : '') + '">' + fmt(c.stock) + '</td><td><input class="inv" data-id="' + a.id + '" data-cur="' + c.stock + '" type="number" step="1" style="width:100%;background:rgba(255,252,240,.7);border:1px solid #a88a5a;border-radius:4px;padding:4px 6px"></td></tr>'; }).join('') +
    '</table></div><div class="actions"><button class="btn ghost" onclick="closeModal()">Annuler</button><button class="btn gold" onclick="saveInventaire()">Consigner l\'inventaire</button></div>');
}
function saveInventaire() {
  var lignes = [];
  document.querySelectorAll('.inv').forEach(function (i) {
    if (i.value === '') return;
    var d = num(i.value) - num(i.dataset.cur);
    if (d) lignes.push({ action: 'Ajustement', articleId: i.dataset.id, qte: d, employeId: me(), notes: 'Inventaire' });
  });
  if (!lignes.length) { closeModal(); return toast('Aucun écart : rien à corriger.'); }
  call('addOperations', lignes, true).then(function (r) { closeModal(); toast(lignes.length + ' ajustement(s) consigné(s).'); setState(r.state); });
}

/* ═════════════ Atelier (recettes) ═════════════ */
function vAtelier() {
  var h = header('Atelier', 'Recettes, coûts de revient et marges', '<button class="btn sm gold" onclick="nouvelleRecette()">+ Nouvelle recette</button>');
  h += '<div class="grid g3">' + actifs('Produit').map(function (p) {
    var c = calcArt(p.id), lignes = S.recettes.filter(function (r) { return r.produitId === p.id; });
    var mPct = num(p.prixVente) ? Math.round(c.marge / num(p.prixVente) * 100) : 0;
    return '<div class="card recipe"><div class="head"><h4>' + esc(p.nom) + '</h4><span class="muted small">' + esc(p.categorie) + '</span></div>' +
      (lignes.length ? '<ul>' + lignes.map(function (r) { var i = art(r.ingredientId); return '<li>' + fmt(r.qte) + ' × ' + esc(i.nom) + ' <span class="muted small">(' + fmt(num(r.qte) * num(i.prixAchat)) + ')</span></li>'; }).join('') + '</ul>'
        : '<div class="muted small">' + (num(p.prixAchat) ? 'Article de négoce (racheté ' + fmt(p.prixAchat) + ' l\'unité)' : 'Pas encore de recette') + '</div>') +
      '<div class="small">Coût ' + sept(c.cout) + ' · Prix ' + sept(p.prixVente) + ' · Marge <b class="' + (c.marge >= 0 ? 'pos' : 'neg') + '">' + sept(c.marge) + '</b> (' + mPct + ' %)</div>' +
      (lignes.length ? '<div class="small">Fabricable avec les réserves : <b>' + fmt(c.faisable) + '</b></div>' : '') +
      '<div style="display:flex;gap:6px;flex-wrap:wrap"><button class="btn sm ghost" onclick="editRecette(\'' + p.id + '\')">' + (lignes.length ? 'Modifier la recette' : 'Ajouter une recette') + '</button>' +
      (lignes.length ? '<button class="btn sm ghost danger" onclick="supprimerRecette(\'' + p.id + '\')">Supprimer la recette</button>'
        : '<button class="btn sm ghost danger" data-g onclick="supprimerArticle(\'' + p.id + '\')" title="Retirer cette confiserie du catalogue">Retirer la confiserie</button>') + '</div></div>';
  }).join('') + '</div>';
  return h;
}
var RLINES = [];
function editRecette(pid) {
  RLINES = S.recettes.filter(function (r) { return r.produitId === pid; }).map(function (r) { return { ingredientId: r.ingredientId, qte: r.qte }; });
  drawRecette(pid);
}
function drawRecette(pid) {
  var ings = S.articles.filter(function (a) { return a.type !== 'Produit'; });
  openModal('<h3>Recette — ' + esc(art(pid).nom) + '</h3>' + RLINES.map(function (l, i) {
    return '<div class="row" style="margin-bottom:8px"><div class="field" style="flex:3"><select onchange="RLINES[' + i + '].ingredientId=this.value"><option value="">—</option>' + optsArticles(ings, l.ingredientId) + '</select></div>' +
      '<div class="field" style="flex:1"><input type="number" step="0.01" value="' + esc(l.qte) + '" oninput="RLINES[' + i + '].qte=this.value"></div><button class="icon-btn" onclick="RLINES.splice(' + i + ',1);drawRecette(\'' + pid + '\')">✕</button></div>';
  }).join('') + '<button class="btn sm ghost" onclick="RLINES.push({ingredientId:\'\',qte:1});drawRecette(\'' + pid + '\')">+ Ingrédient</button>' +
    '<p class="muted small">Les quantités sont par unité fabriquée. Le changement s\'applique aussi aux fabrications passées pour le calcul des stocks.</p>' +
    '<div class="actions"><button class="btn ghost" onclick="closeModal()">Annuler</button><button class="btn gold" onclick="saveRecette(\'' + pid + '\')">Enregistrer</button></div>');
}
function supprimerRecette(pid) {
  var p = art(pid);
  var fab = S.operations.filter(function (o) { return o.action === 'Fabrication' && o.articleId === pid; }).reduce(function (s, o) { return s + num(o.qte); }, 0);
  confirmBox('Supprimer la recette de ' + p.nom + ' ?',
    'La confiserie reste au catalogue et dans les réserves, mais on ne pourra plus la fabriquer tant qu\'elle n\'a pas de nouvelle recette.' +
    (fab ? '<br><br>Elle a déjà été fabriquée <b>' + fmt(fab) + '</b> fois : un ajustement sera inscrit au registre pour que les ingrédients déjà utilisés restent décomptés. Les réserves ne bougent pas.' : ''),
    'Supprimer', function () {
      call('supprimerRecette', pid).then(function (st) { toast('Recette de ' + p.nom + ' supprimée.'); setState(st); });
    });
}
function saveRecette(pid) { call('saveRecette', pid, RLINES).then(function (st) { closeModal(); toast('Recette enregistrée.'); setState(st); }); }

/* Nouvelle recette : nouvelle confiserie, ou confiserie existante sans recette */
var NR = null;
function nouvelleRecette() {
  NR = { produitId: '', nom: '', categorie: 'Sucré', prixVente: '', lignes: [{ ingredientId: '', qte: 1 }] };
  drawNouvelleRecette();
}
function drawNouvelleRecette() {
  var sansRecette = actifs('Produit').filter(function (p) { return !S.recettes.some(function (r) { return r.produitId === p.id; }); });
  var ings = S.articles.filter(function (a) { return a.type !== 'Produit' && a.actif === 'Oui'; }).sort(function (a, b) { return a.nom.localeCompare(b.nom); });
  var h = '<h3>Nouvelle recette</h3>' +
    '<div class="field"><label>Pour quelle confiserie ?</label><select onchange="NR.produitId=this.value;drawNouvelleRecette()"><option value="">✚ Une nouvelle confiserie</option>' +
    (sansRecette.length ? '<optgroup label="Confiseries sans recette">' + optsArticles(sansRecette, NR.produitId) + '</optgroup>' : '') + '</select></div>';
  if (!NR.produitId) {
    h += '<div class="row" style="margin-top:10px"><div class="field" style="flex:2"><label>Nom de la confiserie</label><input value="' + esc(NR.nom) + '" oninput="NR.nom=this.value" placeholder="ex. Tarte aux pêches"></div>' +
      '<div class="field"><label>Catégorie</label><input list="nr-cats" value="' + esc(NR.categorie) + '" oninput="NR.categorie=this.value"><datalist id="nr-cats"><option value="Sucré"><option value="Salé"><option value="Boisson"></datalist></div>' +
      '<div class="field"><label>Prix de vente</label><input type="number" min="0" step="0.01" value="' + esc(NR.prixVente) + '" oninput="NR.prixVente=this.value;majCoutNR()"></div></div>';
  }
  h += '<div class="encart"><h4>Ingrédients pour une unité</h4>' + NR.lignes.map(function (l, i) {
    return '<div class="row" style="margin-top:6px"><div class="field" style="flex:3"><select onchange="NR.lignes[' + i + '].ingredientId=this.value;majCoutNR()"><option value="">— Choisis un ingrédient —</option>' + optsArticles(ings, l.ingredientId) + '</select></div>' +
      '<div class="field" style="flex:1"><input type="number" min="0" step="0.01" value="' + esc(l.qte) + '" oninput="NR.lignes[' + i + '].qte=this.value;majCoutNR()" aria-label="Quantité"></div>' +
      '<button class="icon-btn" onclick="NR.lignes.splice(' + i + ',1);drawNouvelleRecette()" aria-label="Retirer">✕</button></div>';
  }).join('') + '<div style="margin-top:8px"><button class="btn sm ghost" onclick="NR.lignes.push({ingredientId:\'\',qte:1});drawNouvelleRecette()">+ Ingrédient</button></div>' +
    '<p class="small" id="nr-cout" style="margin:10px 0 0"></p></div>' +
    '<p class="muted small">Un ingrédient manque ? Ajoute-le d\'abord dans le Catalogue.</p>' +
    '<div class="actions"><button class="btn ghost" onclick="closeModal()">Annuler</button><button class="btn gold" onclick="saveNouvelleRecette()">Créer la recette</button></div>';
  openModal(h);
  majCoutNR();
}
function majCoutNR() {
  var el = $('nr-cout'); if (!el) return;
  var cout = NR.lignes.reduce(function (s, l) { return s + num(l.qte) * num((byId(S.articles, l.ingredientId) || {}).prixAchat); }, 0);
  var pv = NR.produitId ? num(art(NR.produitId).prixVente) : num(NR.prixVente);
  el.innerHTML = 'Coût de revient : <b>' + sept(cout) + '</b>' + (pv ? ' · Marge : <b class="' + (pv - cout >= 0 ? 'pos' : 'neg') + '">' + sept(pv - cout) + '</b> (' + Math.round((pv - cout) / pv * 100) + ' %)' : '');
}
function saveNouvelleRecette() {
  call('nouvelleRecette', NR).then(function (st) { closeModal(); toast('Recette créée.'); setState(st); });
}

/* ═════════════ Catalogue ═════════════ */
function vCatalogue() {
  var h = header('Catalogue', 'Confiseries et ingrédients, prix et seuils', '<div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn sm gold" onclick="carteClients()">🍬 Carte clients (PDF)</button><button class="btn sm" data-g onclick="editMenu(null)">+ Menu</button><button class="btn sm" data-g onclick="editArticle(null,\'Produit\')">+ Confiserie</button><button class="btn sm ghost" data-g onclick="editArticle(null,\'Ingrédient\')">+ Ingrédient</button></div>');
  h += blocMenus();
  ['Produit', 'Ingrédient'].forEach(function (t) {
    var list = S.articles.filter(function (a) { return a.type === t; }).sort(function (a, b) { return a.nom.localeCompare(b.nom); });
    h += '<div class="card" style="margin-bottom:18px"><h3>' + (t === 'Produit' ? 'Confiseries' : 'Ingrédients') + '</h3><div class="tbl-wrap"><table><tr><th>Nom</th><th>Catégorie</th><th class="n">Prix de vente</th><th class="n">Prix d\'achat</th>' + (t === 'Produit' ? '<th class="n">Coût</th><th class="n">Marge</th>' : '') + '<th class="n">Stock initial</th><th class="n">Seuil</th><th>Actif</th><th></th></tr>' +
      list.map(function (a) {
        var c = calcArt(a.id);
        return '<tr' + (a.actif !== 'Oui' ? ' style="opacity:.5"' : '') + '><td>' + esc(a.nom) + '</td><td>' + esc(a.categorie) + '</td><td class="n">' + (num(a.prixVente) ? sept(a.prixVente) : '') + (t === 'Produit' ? textePaliers(a.id) : '') + '</td><td class="n">' + (num(a.prixAchat) ? sept(a.prixAchat) : '') + '</td>' +
          (t === 'Produit' ? '<td class="n">' + sept(c.cout) + '</td><td class="n ' + (c.marge >= 0 ? 'pos' : 'neg') + '">' + fmt(c.marge) + '</td>' : '') +
          '<td class="n">' + fmt(a.stockInitial) + '</td><td class="n">' + fmt(a.seuil) + '</td><td>' + esc(a.actif) + '</td><td><button class="btn sm ghost" data-g onclick="editArticle(\'' + a.id + '\')">Modifier</button></td></tr>';
      }).join('') + '</table></div></div>';
  });
  return h;
}
/* ───────── Menus : plusieurs confiseries vendues ensemble, à un prix choisi ───────── */
function menu(id) { return byId(S.menus || [], id); }
/** Valeur d'un menu : la somme des prix de vente de ses plats (prix conseillé). */
function valeurMenu(plats) { return plats.reduce(function (t, p) { return t + num(art(p.articleId).prixVente) * num(p.qte); }, 0); }
function textePlats(plats) { return plats.map(function (p) { return (num(p.qte) > 1 ? fmt(p.qte) + ' × ' : '') + art(p.articleId).nom; }).join(', '); }
function blocMenus() {
  var list = (S.menus || []).slice().sort(function (a, b) { return a.nom.localeCompare(b.nom); });
  return '<div class="card" style="margin-bottom:18px"><h3>Menus</h3>' + (list.length ? '<div class="tbl-wrap"><table><tr><th>Menu</th><th>Plats</th><th class="n">Valeur des plats</th><th class="n">Prix du menu</th><th class="n">Remise</th><th>Actif</th><th></th></tr>' +
    list.map(function (m) {
      var v = valeurMenu(m.plats), remise = v > 0 ? Math.round((1 - m.prix / v) * 100) : 0;
      return '<tr' + (m.actif !== 'Oui' ? ' style="opacity:.5"' : '') + '><td><b>' + esc(m.nom) + '</b>' + (m.notes ? '<div class="muted small">' + esc(m.notes) + '</div>' : '') + '</td><td>' + esc(textePlats(m.plats)) + '</td>' +
        '<td class="n">' + sept(v) + '</td><td class="n"><b>' + sept(m.prix) + '</b></td><td class="n ' + (remise > 0 ? 'pos' : remise < 0 ? 'neg' : '') + '">' + (remise ? (remise > 0 ? '−' : '+') + Math.abs(remise) + ' %' : '—') + '</td>' +
        '<td>' + esc(m.actif) + '</td><td><button class="btn sm ghost" data-g onclick="editMenu(\'' + m.id + '\')">Modifier</button></td></tr>';
    }).join('') + '</table></div>' : '<p class="muted">Aucun menu pour l\'instant.' + (S.moi.gestion ? ' Compose-en un avec « + Menu » : un nom, des confiseries et un prix.' : '') + '</p>') + '</div>';
}
function editMenu(id) {
  var m = id ? menu(id) : { id: '', nom: '', plats: [], prix: '', actif: 'Oui', notes: '' };
  var prods = actifs('Produit').concat(m.plats.map(function (p) { return art(p.articleId); }).filter(function (a) { return a.actif !== 'Oui' && a.id; }))
    .sort(function (a, b) { return a.nom.localeCompare(b.nom); });
  openModal('<h3>' + (id ? 'Modifier le menu ' + esc(m.nom) : 'Nouveau menu') + '</h3>' +
    '<div class="row"><div class="field" style="flex:2"><label>Nom du menu</label><input id="mn-nom" value="' + esc(m.nom) + '" placeholder="Ex. : Menu du goûter"></div><div class="field"><label>Actif</label><select id="mn-actif"><option' + (m.actif === 'Oui' ? ' selected' : '') + '>Oui</option><option' + (m.actif !== 'Oui' ? ' selected' : '') + '>Non</option></select></div></div>' +
    '<div class="encart"><h4>Plats du menu</h4><div id="mn-plats"></div><div style="margin-top:8px"><button class="btn sm ghost" type="button" id="mn-ajout">+ Plat</button></div></div>' +
    '<div class="row" style="margin-top:10px;align-items:flex-end"><div class="field"><label>Prix du menu</label><input id="mn-prix" type="number" min="0" step="0.01" value="' + esc(m.prix) + '"></div>' +
    '<div class="field"><div class="muted small" id="mn-conseil"></div><button class="btn sm ghost" type="button" id="mn-utiliser" style="margin-top:4px">Utiliser le prix conseillé</button></div></div>' +
    '<div class="field" style="margin-top:10px"><label>Notes (facultatif)</label><input id="mn-notes" value="' + esc(m.notes) + '" placeholder="Ex. : servi le Fredas uniquement"></div>' +
    '<div class="actions">' + (id ? '<button class="btn red" id="mn-suppr" style="margin-right:auto">Supprimer</button>' : '') + '<button class="btn ghost" onclick="closeModal()">Annuler</button><button class="btn gold" id="mn-save">Enregistrer</button></div>');
  var prixTouche = !!id;
  function ligne(p) {
    var d = document.createElement('div');
    d.className = 'pal-row mn-ligne';
    d.innerHTML = '<select class="mn-art" aria-label="Confiserie"><option value="">— Choisir —</option>' + optsArticles(prods, p ? p.articleId : '') + '</select>' +
      '<span>×</span><input type="number" min="1" step="1" class="mn-q" value="' + (p ? esc(p.qte) : 1) + '" aria-label="Quantité">' +
      '<span class="mn-val muted small"></span><button class="icon-btn" type="button" aria-label="Retirer ce plat">✕</button>';
    d.querySelector('button').onclick = function () { d.remove(); majConseil(); };
    d.querySelector('.mn-art').onchange = majConseil; d.querySelector('.mn-q').oninput = majConseil;
    $('mn-plats').appendChild(d);
  }
  function lirePlats() { return [].map.call(document.querySelectorAll('#mn-plats .mn-ligne'), function (r) { return { articleId: r.querySelector('.mn-art').value, qte: r.querySelector('.mn-q').value }; }).filter(function (p) { return p.articleId; }); }
  function majConseil() {
    [].forEach.call(document.querySelectorAll('#mn-plats .mn-ligne'), function (r) { var a = r.querySelector('.mn-art').value; r.querySelector('.mn-val').innerHTML = a ? sept(num(art(a).prixVente) * num(r.querySelector('.mn-q').value)) : ''; });
    var v = valeurMenu(lirePlats());
    $('mn-conseil').innerHTML = 'Prix conseillé : <b>' + sept(v) + '</b><br>(valeur des plats au prix de vente)';
    if (!prixTouche) $('mn-prix').value = v ? Math.round(v * 100) / 100 : '';
  }
  m.plats.forEach(ligne); if (!m.plats.length) ligne(null);
  $('mn-ajout').onclick = function () { ligne(null); };
  $('mn-prix').oninput = function () { prixTouche = true; };
  $('mn-utiliser').onclick = function () { $('mn-prix').value = Math.round(valeurMenu(lirePlats()) * 100) / 100; prixTouche = false; };
  majConseil();
  $('mn-save').onclick = function () {
    call('saveMenu', { id: m.id, nom: $('mn-nom').value, plats: lirePlats(), prix: $('mn-prix').value, actif: $('mn-actif').value, notes: $('mn-notes').value })
      .then(function (st) { closeModal(); toast('Menu enregistré.'); setState(st); });
  };
  if (id) $('mn-suppr').onclick = function () {
    confirmBox('Supprimer ' + m.nom + ' ?', 'Le menu <b>' + esc(m.nom) + '</b> sera retiré du catalogue et de la carte.', 'Supprimer', function () {
      call('supprimerMenu', id).then(function (st) { toast('Menu supprimé.'); setState(st); });
    });
  };
}

function editArticle(id, type) {
  var a = id ? art(id) : { id: '', nom: '', type: type, categorie: '', actif: 'Oui', prixVente: 0, prixAchat: 0, stockInitial: 0, seuil: 20, notes: '' };
  openModal('<h3>' + (id ? 'Modifier ' + esc(a.nom) : 'Nouvel article') + '</h3>' +
    '<div class="row"><div class="field" style="flex:2"><label>Nom</label><input id="a-nom" value="' + esc(a.nom) + '"></div><div class="field"><label>Type</label><select id="a-type"' + (id ? ' disabled' : '') + '><option' + (a.type === 'Produit' ? ' selected' : '') + ' value="Produit">Confiserie</option><option' + (a.type !== 'Produit' ? ' selected' : '') + ' value="Ingrédient">Ingrédient</option></select></div></div>' +
    '<div class="row" style="margin-top:10px"><div class="field"><label>Catégorie</label><input id="a-cat" value="' + esc(a.categorie) + '" placeholder="Sucré, Salé, Fruit…"></div><div class="field"><label>Actif</label><select id="a-actif"><option' + (a.actif === 'Oui' ? ' selected' : '') + '>Oui</option><option' + (a.actif !== 'Oui' ? ' selected' : '') + '>Non</option></select></div></div>' +
    '<div class="row" style="margin-top:10px"><div class="field"><label>Prix de vente</label><input id="a-pv" type="number" step="0.01" value="' + esc(a.prixVente) + '"></div><div class="field"><label>Prix d\'achat / u.</label><input id="a-pa" type="number" step="0.01" value="' + esc(a.prixAchat) + '"></div></div>' +
    '<div class="row" style="margin-top:10px"><div class="field"><label>Stock initial</label><input id="a-si" type="number" step="1" value="' + esc(a.stockInitial) + '"></div><div class="field"><label>Seuil d\'alerte</label><input id="a-seuil" type="number" step="1" value="' + esc(a.seuil) + '"></div></div>' +
    '<div class="field" style="margin-top:10px"><label>Notes</label><input id="a-notes" value="' + esc(a.notes) + '"></div>' +
    '<div class="encart" id="pal-zone"' + (a.type === 'Produit' ? '' : ' style="display:none"') + '><h4>Prix dégressifs</h4><div class="muted small">À partir d\'une certaine quantité, le prix unitaire change. Exemple : dès 50 → 12, dès 150 → 10.</div>' +
    '<div id="pal-list"></div><div style="margin-top:8px"><button class="btn sm ghost" type="button" onclick="ajouterPalier()">+ Palier</button></div></div>' +
    '<div class="actions"><button class="btn ghost" onclick="closeModal()">Annuler</button><button class="btn gold" id="a-save">Enregistrer</button></div>');
  paliersDe(a.id).forEach(function (p) { ajouterPalier(p.qteMin, p.prixUnitaire); });
  if (!id) $('a-type').onchange = function () { $('pal-zone').style.display = this.value === 'Produit' ? '' : 'none'; };
  $('a-save').onclick = function () {
    call('saveArticle', { id: a.id, nom: $('a-nom').value, type: $('a-type').value, categorie: $('a-cat').value, actif: $('a-actif').value,
      prixVente: $('a-pv').value, prixAchat: $('a-pa').value, stockInitial: $('a-si').value, seuil: $('a-seuil').value, notes: $('a-notes').value,
      paliers: $('a-type').value === 'Produit' ? lirePaliers() : undefined })
      .then(function (st) { closeModal(); toast('Article enregistré.'); setState(st); });
  };
}

function supprimerArticle(id) {
  var a = art(id);
  confirmBox('Supprimer ' + a.nom + ' ?', '<b>' + esc(a.nom) + '</b> sera retiré des réserves et du catalogue.', 'Supprimer', function () {
    call('supprimerArticle', id).then(function (r) {
      if (r.ok) { toast(a.nom + ' supprimé.'); return setState(r.state); }
      var l = r.liens, parts = [];
      if (l.operations) parts.push(l.operations + ' ligne' + (l.operations > 1 ? 's' : '') + ' du registre');
      if (l.recettes) parts.push(l.recettes + ' recette' + (l.recettes > 1 ? 's' : ''));
      if (l.contrats) parts.push(l.contrats + ' contrat' + (l.contrats > 1 ? 's' : ''));
      openModal('<h3>' + esc(a.nom) + ' est déjà utilisé</h3><p>On le retrouve dans ' + parts.join(', ') + '. Le supprimer fausserait l\'historique et les comptes.</p>' +
        '<p class="muted">Tu peux plutôt le <b>désactiver</b> : il disparaît des réserves et des listes, mais tout son historique est conservé. Il reste réactivable depuis le Catalogue.</p>' +
        '<div class="actions"><button class="btn ghost" onclick="closeModal()">Annuler</button><button class="btn red" id="art-desact">Désactiver</button></div>');
      $('art-desact').onclick = function () {
        call('supprimerArticle', id, 'desactiver').then(function (r2) { closeModal(); toast(a.nom + ' désactivé.'); setState(r2.state); });
      };
    });
  });
}

function ajouterPalier(q, p) {
  var d = document.createElement('div');
  d.className = 'pal-row';
  d.innerHTML = '<span>dès</span><input type="number" min="2" step="1" class="pal-q" value="' + (q == null ? '' : esc(q)) + '" placeholder="50" aria-label="À partir de"><span>unités →</span>' +
    '<input type="number" min="0" step="0.01" class="pal-p" value="' + (p == null ? '' : esc(p)) + '" placeholder="12" aria-label="Prix unitaire"><span>/ u.</span>' +
    '<button class="icon-btn" type="button" aria-label="Retirer">✕</button>';
  d.querySelector('button').onclick = function () { d.remove(); };
  $('pal-list').appendChild(d);
}
function lirePaliers() {
  return [].map.call(document.querySelectorAll('#pal-list .pal-row'), function (r) { return { qteMin: r.querySelector('.pal-q').value, prix: r.querySelector('.pal-p').value }; });
}

/* Carte des prix pour la clientèle — même style que la boutique, générée dans le navigateur */
var CARTE_CSS = [
  '.carte{width:794px;min-height:1123px;box-sizing:border-box;padding:34px 34px 40px;font-family:"Nunito",system-ui,sans-serif;color:#4a2c22;',
  '  background-color:#fde4ec;background-image:repeating-linear-gradient(135deg,#fde4ec 0 26px,#fff4f8 26px 52px);position:relative}',
  '.carte *{box-sizing:border-box}',
  '.c-panel{position:relative;z-index:1;background:#fffaf3;border:4px solid #fff;border-radius:30px;overflow:hidden;box-shadow:0 8px 0 #ffd3e2}',
  '.c-auvent{height:40px;display:flex}.c-auvent span{flex:0 0 32px}.c-auvent span:nth-child(odd),.c-bas span:nth-child(odd){background:#ff7aa8}.c-auvent span:nth-child(even),.c-bas span:nth-child(even){background:#ffffff}',
  '.c-feston{display:flex;height:16px;margin-top:-1px;overflow:hidden}',
  '.c-feston span{flex:0 0 32px;height:32px;margin-top:-16px;border-radius:50%}',
  '.c-feston span:nth-child(odd){background:#ff7aa8}.c-feston span:nth-child(even){background:#ffffff}',
  '.c-tete{text-align:center;padding:14px 30px 6px}',
  '.c-sceau{width:84px;height:84px;margin:0 auto 6px;border-radius:50%;border:5px solid #fff;',
  '  background-color:#ff7aa8;background-image:repeating-linear-gradient(45deg,#ff7aa8 0 11px,#ffffff 11px 22px);box-shadow:0 0 0 3px #ffd1e1,0 6px 14px rgba(240,86,143,.3);position:relative}',
  '.c-sceau b{position:absolute;left:19px;top:19px;width:36px;height:36px;border-radius:50%;background:#fff;color:#f0568f;',
  '  font-family:"Pacifico",cursive;font-weight:400;font-size:20px;line-height:36px;text-align:center}',
  '.c-titre{font-family:"Pacifico",cursive;color:#f0568f;font-size:44px;line-height:1.25;margin-top:4px}',
  '.c-sous{font-family:"Fredoka",sans-serif;font-weight:600;color:#7b4a35;font-size:15px;letter-spacing:.32em;text-transform:uppercase;margin-top:2px}',
  '.c-date{font-style:italic;color:#a88576;font-size:13px;margin-top:6px}',
  '.c-regle{height:10px;border-radius:999px;margin:16px 30px 4px;overflow:hidden;position:relative;background-color:#ffd1e1;background-image:repeating-linear-gradient(135deg,#ff7aa8 0 10px,#ffffff 10px 20px,#6fd3b5 20px 30px,#ffffff 30px 40px)}',
  '.c-corps{padding:6px 30px 10px}',
  '.c-cat{margin-top:18px;background:#ffffff;border:2px solid #ffd9e6;border-radius:22px;padding:14px 20px 8px;box-shadow:0 5px 0 #ffe3ed}',
  '.c-cat-h{display:flex;align-items:center;gap:10px;margin-bottom:6px}',
  '.c-cat-h span{font-family:"Pacifico",cursive;color:#f0568f;font-size:26px;line-height:1.3}',
  '.c-cat-h i{flex:1;height:0;border-top:4px dotted #ffc2d6}',
  '.c-item{display:flex;align-items:flex-end;gap:8px;padding:8px 0;border-bottom:1px solid #fff0f5}',
  '.c-item:last-child{border-bottom:0}',
  '.c-nom{font-family:"Fredoka",sans-serif;font-weight:500;font-size:18px;color:#5a3426}',
  '.c-pal{margin-top:4px;display:flex;gap:6px;flex-wrap:wrap}',
  '.c-pal span{font-family:"Nunito",sans-serif;font-weight:700;font-size:11.5px;color:#23856a;background:#dcf6ee;border-radius:999px;padding:2px 9px}',
  '.c-pts{flex:1;border-bottom:3px dotted #ffc2d6;margin-bottom:7px;min-width:20px}',
  '.c-prix{font-family:"Fredoka",sans-serif;font-weight:600;font-size:20px;color:#5a3426;white-space:nowrap;display:flex;align-items:center;gap:6px}',
  '.c-prix small{font-family:"Nunito",sans-serif;font-weight:600;font-size:12px;color:#a88576}',
  '.c-coin{display:inline-block;width:16px;height:16px;border-radius:50%;background:#f2c14e;border:2px solid #c99a2e;box-shadow:inset -2px -2px 0 #d9a93a}',
  '.c-pied{text-align:center;padding:16px 30px 6px;font-size:12.5px;color:#a88576}',
  '.c-pied b{font-family:"Pacifico",cursive;font-weight:400;color:#f0568f;font-size:16px}',
  '.cv-fond{position:absolute;left:0;top:0;width:100%;height:100%;z-index:0}',
  '.c-sceau canvas,.c-regle canvas{position:absolute;left:0;top:0;width:100%;height:100%;border-radius:inherit}',
  '.c-sceau b{z-index:1}',
  '.c-bas{height:16px;margin-top:14px;display:flex}.c-bas span{flex:0 0 32px}.c-bas span:nth-child(odd){background:#6fd3b5!important}'
].join('\n');

function carteHtml(pourPdf) {
  var cv = pourPdf ? '<canvas></canvas>' : '';
  var ordre = { 'Sucré': 1, 'Salé': 2, 'Boisson': 3 };
  var prods = S.articles.filter(function (a) { return a.type === 'Produit' && a.actif === 'Oui' && num(a.prixVente) > 0; });
  var cats = {};
  prods.forEach(function (a) { var c = a.categorie || 'Autres délices'; (cats[c] = cats[c] || []).push(a); });
  var noms = Object.keys(cats).sort(function (a, b) { return (ordre[a] || 9) - (ordre[b] || 9) || a.localeCompare(b); });
  var feston = ''; for (var i = 0; i < 26; i++) feston += '<span></span>';
  return '<div class="carte">' + (pourPdf ? '<canvas class="cv-fond"></canvas>' : '') + '<div class="c-panel">' +
    '<div class="c-auvent">' + feston + '</div><div class="c-feston">' + feston + '</div>' +
    '<div class="c-tete"><div class="c-sceau">' + cv + '<b>P</b></div><div class="c-titre">Palais des gourmandises</div>' +
    '<div class="c-sous">Carte des douceurs</div><div class="c-date">' + esc(tamriel(new Date())) + '</div></div>' +
    '<div class="c-regle">' + cv + '</div><div class="c-corps">' +
    noms.map(function (c) {
      return '<div class="c-cat"><div class="c-cat-h"><span>' + esc(c) + '</span><i></i></div>' +
        cats[c].sort(function (a, b) { return a.nom.localeCompare(b.nom); }).map(function (a) {
          var pl = paliersDe(a.id);
          return '<div class="c-item"><div><div class="c-nom">' + esc(a.nom) + '</div>' +
            (pl.length ? '<div class="c-pal">' + pl.map(function (x) { return '<span>dès ' + fmt(x.qteMin) + ' : ' + fmt(x.prixUnitaire) + ' l\'unité</span>'; }).join('') + '</div>' : '') +
            '</div><div class="c-pts"></div><div class="c-prix">' + fmt(a.prixVente) + ' <i class="c-coin"></i><small>septimes</small></div></div>';
        }).join('') + '</div>';
    }).join('') +
    (function () {
      var mns = (S.menus || []).filter(function (m) { return m.actif === 'Oui' && m.plats.length; }).sort(function (a, b) { return a.nom.localeCompare(b.nom); });
      return mns.length ? '<div class="c-cat"><div class="c-cat-h"><span>Menus</span><i></i></div>' + mns.map(function (m) {
        return '<div class="c-item"><div><div class="c-nom">' + esc(m.nom) + '</div><div class="c-pal">' + m.plats.map(function (p) { return '<span>' + (num(p.qte) > 1 ? fmt(p.qte) + ' × ' : '') + esc(art(p.articleId).nom) + '</span>'; }).join('') + '</div></div>' +
          '<div class="c-pts"></div><div class="c-prix">' + fmt(m.prix) + ' <i class="c-coin"></i><small>septimes</small></div></div>';
      }).join('') + '</div>' : '';
    })() +
    '</div><div class="c-pied"><b>Palais des gourmandises</b><br>Prix à l\'unité en septimes · Tarifs dégressifs selon la quantité commandée</div>' +
    '<div class="c-bas">' + feston + '</div></div></div>';
}

function chargerScript(src) {
  return new Promise(function (ok, ko) {
    if (document.querySelector('script[data-src="' + src + '"]')) return ok();
    var s = document.createElement('script');
    s.src = src; s.setAttribute('data-src', src);
    s.onload = function () { ok(); }; s.onerror = function () { ko(new Error('Chargement impossible : ' + src)); };
    document.head.appendChild(s);
  });
}

/** Rayures diagonales dessinées à la main (la capture PDF ne sait pas rendre les dégradés répétés). */
function peindreRayures(cv, couleurs, largeur) {
  var w = cv.parentNode.offsetWidth, h = cv.parentNode.offsetHeight;
  cv.width = w * 2; cv.height = h * 2;
  var c = cv.getContext('2d'); c.scale(2, 2);
  c.fillStyle = couleurs[0]; c.fillRect(0, 0, w, h);
  for (var x = -h, i = 0; x < w + h; x += largeur, i++) {
    c.fillStyle = couleurs[i % couleurs.length];
    c.beginPath(); c.moveTo(x, 0); c.lineTo(x + largeur, 0); c.lineTo(x + largeur + h, h); c.lineTo(x + h, h); c.closePath(); c.fill();
  }
}

/** Rend la carte hors écran puis la transforme en PDF A4 (une ou plusieurs pages). */
function genererCartePdf() { return genererPdf(carteHtml(true)); }
function genererPdf(html) {
  var zone = $('carte-zone');
  if (!zone) { zone = document.createElement('div'); zone.id = 'carte-zone'; zone.style.cssText = 'position:fixed;left:-12000px;top:0;'; document.body.appendChild(zone); }
  zone.innerHTML = html;
  var el = zone.firstChild;
  peindreRayures(el.querySelector('.cv-fond'), ['#fde4ec', '#fff4f8'], 26);
  peindreRayures(el.querySelector('.c-sceau canvas'), ['#ff7aa8', '#ffffff'], 11);
  peindreRayures(el.querySelector('.c-regle canvas'), ['#ff7aa8', '#ffffff', '#6fd3b5', '#ffffff'], 10);
  return Promise.all([
    chargerScript('https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js'),
    chargerScript('https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js'),
    document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve()
  ]).then(function () {
    return html2canvas(el, { scale: 2, backgroundColor: '#fde4ec', useCORS: true, logging: false });
  }).then(function (canvas) {
    var pdf = new window.jspdf.jsPDF({ unit: 'pt', format: 'a4', orientation: 'portrait' });
    var pw = pdf.internal.pageSize.getWidth(), ph = pdf.internal.pageSize.getHeight();
    var hautPage = Math.floor(canvas.width * ph / pw);
    for (var y = 0, n = 0; y < canvas.height; y += hautPage, n++) {
      var h = Math.min(hautPage, canvas.height - y);
      if (n && h < 60) break; // reste de quelques pixels : pas de page blanche
      var c = document.createElement('canvas'); c.width = canvas.width; c.height = hautPage;
      var cx = c.getContext('2d'); cx.fillStyle = '#fde4ec'; cx.fillRect(0, 0, c.width, c.height);
      cx.drawImage(canvas, 0, y, canvas.width, h, 0, 0, canvas.width, h);
      if (n) pdf.addPage();
      pdf.addImage(c.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, pw, ph);
    }
    zone.innerHTML = '';
    return pdf.output('blob');
  });
}

var CARTE_URL = '';
function carteClients() {
  $('loading').classList.add('on');
  genererCartePdf().then(function (blob) {
    $('loading').classList.remove('on');
    if (CARTE_URL) URL.revokeObjectURL(CARTE_URL);
    CARTE_URL = URL.createObjectURL(blob);
    openModal('<h3>Carte des douceurs</h3><p class="muted small" style="margin-top:0">Toutes les confiseries actives avec leur prix et leurs prix dégressifs, aux couleurs de la boutique.</p>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap"><a class="btn gold" style="text-decoration:none" href="' + CARTE_URL + '" download="Carte-Palais-des-gourmandises.pdf">Télécharger le PDF</a>' +
      '<a class="btn" style="text-decoration:none" href="' + CARTE_URL + '" target="_blank" rel="noopener">Ouvrir</a>' +
      '<button class="btn ghost" onclick="imprimerCarte()">Imprimer</button></div>' +
      '<div class="actions"><button class="btn ghost" onclick="closeModal()">Fermer</button></div>');
  }).catch(function (e) {
    $('loading').classList.remove('on');
    toast('La carte n\'a pas pu être générée en PDF : utilise « Imprimer ». (' + (e && e.message ? e.message : e) + ')', true);
    imprimerCarte();
  });
}
function imprimerCarte() {
  var f = document.createElement('iframe');
  f.className = 'print-frame';
  f.onload = function () {
    setTimeout(function () { try { f.contentWindow.focus(); f.contentWindow.print(); } catch (e) { toast('Impression impossible ici.', true); } }, 600);
    setTimeout(function () { f.remove(); }, 60000);
  };
  f.srcdoc = '<!DOCTYPE html><html><head><meta charset="utf-8">' +
    '<link href="https://fonts.googleapis.com/css2?family=Pacifico&family=Fredoka:wght@500;600&family=Nunito:wght@400;600;700&display=swap" rel="stylesheet">' +
    '<style>@page{size:A4;margin:0}html,body{margin:0;-webkit-print-color-adjust:exact;print-color-adjust:exact}.carte{width:100%;min-height:100vh}' + CARTE_CSS + '</style></head><body>' + carteHtml() + '</body></html>';
  document.body.appendChild(f);
}
try { document.head.insertAdjacentHTML('beforeend', '<style>' + CARTE_CSS + '</style>'); } catch (e) {}

/* ═════════════ Devis client (PDF au style de la carte) ═════════════ */
CARTE_CSS += '\n' + [
  '.d-infos{display:flex;gap:14px;margin-top:18px}',
  '.d-box{flex:1;background:#fff;border:2px solid #ffd9e6;border-radius:18px;padding:10px 16px;box-shadow:0 4px 0 #ffe3ed}',
  '.d-box small{display:block;font-family:"Fredoka",sans-serif;font-weight:600;font-size:11px;letter-spacing:.18em;text-transform:uppercase;color:#a88576}',
  '.d-box b{font-family:"Fredoka",sans-serif;font-weight:600;font-size:18px;color:#5a3426}',
  '.d-tab{width:100%;border-collapse:collapse;margin-top:4px}',
  '.d-tab th{font-family:"Fredoka",sans-serif;font-weight:600;font-size:12px;letter-spacing:.12em;text-transform:uppercase;color:#f0568f;text-align:left;padding:6px 6px;border-bottom:3px dotted #ffc2d6}',
  '.d-tab td{padding:9px 6px;border-bottom:1px solid #fff0f5;font-size:15px;vertical-align:middle}',
  '.d-tab .n{text-align:right;white-space:nowrap}',
  '.d-tab td.nm{font-family:"Fredoka",sans-serif;font-weight:500;font-size:17px;color:#5a3426}',
  '.d-tab s{color:#c4a69a;font-size:12.5px;margin-right:4px}',
  '.d-tab .pal{display:inline-block;margin-left:6px;font-weight:700;font-size:11px;color:#23856a;background:#dcf6ee;border-radius:999px;padding:1px 8px;vertical-align:2px}',
  '.d-tot{margin-top:14px;display:flex;justify-content:flex-end}',
  '.d-tot div{background:#fff;border:3px solid #ff7aa8;border-radius:20px;padding:10px 22px;text-align:right;box-shadow:0 5px 0 #ffd3e2}',
  '.d-tot small{display:block;font-family:"Fredoka",sans-serif;font-weight:600;font-size:12px;letter-spacing:.18em;text-transform:uppercase;color:#a88576}',
  '.d-tot b{font-family:"Fredoka",sans-serif;font-weight:600;font-size:30px;color:#f0568f;display:inline-flex;align-items:center;gap:8px}',
  '.d-ok{color:#23856a!important}.d-du{color:#e2465c!important}',
  '.d-tot{align-items:center;gap:16px}.d-tampon{font-family:"Fredoka",sans-serif;font-weight:600;font-size:26px;letter-spacing:.2em;text-transform:uppercase;color:#23856a;border:4px solid #23856a;border-radius:12px;padding:2px 14px;transform:rotate(-8deg);opacity:.85}',
  '.d-eco{margin-top:6px;text-align:right;font-weight:700;font-size:13px;color:#23856a}',
  '.d-note{margin-top:16px;background:#fff7fb;border:2px dashed #ffc2d6;border-radius:16px;padding:10px 16px;font-size:13.5px;color:#7b4a35}',
  '.d-sign{display:flex;justify-content:space-between;gap:20px;margin-top:22px}',
  '.d-sign div{flex:1;border-top:2px dotted #ffc2d6;padding-top:6px;font-size:12px;color:#a88576;text-align:center;min-height:56px}',
  '.d-sign .sg{font-family:"Pacifico",cursive;color:#f0568f;font-size:18px;display:block;margin-top:2px}'
].join('\n');
try { document.head.insertAdjacentHTML('beforeend', '<style>' + CARTE_CSS + '</style>'); } catch (e) {}

function lignesDevis() {
  var g = {}, ordre = [];
  BON.filter(function (l) { return l.action === 'Vente'; }).forEach(function (l) {
    var pu = prixLigne(l), k = l.articleId + '|' + pu;
    if (!g[k]) { g[k] = { a: art(l.articleId), qte: 0, pu: pu }; ordre.push(k); }
    g[k].qte += num(l.qte);
  });
  return ordre.map(function (k) { return g[k]; });
}
function devisHtml(o, pourPdf) {
  var fac = o.type === 'facture';
  var cv = pourPdf ? '<canvas></canvas>' : '';
  var feston = ''; for (var i = 0; i < 26; i++) feston += '<span></span>';
  var L = lignesDevis(), tot = 0, eco = 0;
  var rows = L.map(function (x) {
    var base = num(x.a.prixVente), m = x.qte * x.pu; tot += m; if (base > x.pu) eco += (base - x.pu) * x.qte;
    var s = seuilPalier(x.a, x.qte);
    return '<tr><td class="nm">' + esc(x.a.nom) + (base > x.pu && s && x.pu === prixVenteQ(x.a, x.qte) ? '<span class="pal">tarif dès ' + fmt(s) + '</span>' : '') + '</td>' +
      '<td class="n">' + fmt(x.qte) + '</td><td class="n">' + (base > x.pu ? '<s>' + fmt(base) + '</s>' : '') + fmt(x.pu) + '</td><td class="n"><b>' + fmt(m) + '</b> <i class="c-coin"></i></td></tr>';
  }).join('');
  var paye = fac && o.paye;
  return '<div class="carte">' + (pourPdf ? '<canvas class="cv-fond"></canvas>' : '') + '<div class="c-panel">' +
    '<div class="c-auvent">' + feston + '</div><div class="c-feston">' + feston + '</div>' +
    '<div class="c-tete"><div class="c-sceau">' + cv + '<b>P</b></div><div class="c-titre">Palais des gourmandises</div>' +
    '<div class="c-sous">' + (fac ? 'Facture' : 'Devis') + ' n° ' + esc(o.num) + '</div><div class="c-date">' + esc(tamriel(new Date())) + '</div></div>' +
    '<div class="c-regle">' + cv + '</div><div class="c-corps">' +
    '<div class="d-infos"><div class="d-box"><small>' + (fac ? 'Facturé à' : 'Pour') + '</small><b>' + esc(o.client || '—') + '</b></div>' +
    '<div class="d-box"><small>' + (fac ? 'Vendu par' : 'Établi par') + '</small><b>' + esc(emp(me()).nom) + '</b></div>' +
    (fac ? '<div class="d-box"><small>Paiement</small><b class="' + (paye ? 'd-ok' : 'd-du') + '">' + (paye ? 'Réglée' : 'À régler') + '</b></div>'
      : '<div class="d-box"><small>Valable</small><b>' + fmt(o.validite) + ' jour' + (o.validite > 1 ? 's' : '') + '</b></div>') + '</div>' +
    '<div class="c-cat"><div class="c-cat-h"><span>' + (fac ? 'Détail de la vente' : 'Votre commande') + '</span><i></i></div>' +
    '<table class="d-tab"><tr><th>Confiserie</th><th class="n">Quantité</th><th class="n">Prix unitaire</th><th class="n">Montant</th></tr>' + rows + '</table></div>' +
    '<div class="d-tot">' + (paye ? '<span class="d-tampon">Payé</span>' : '') + '<div><small>' + (paye ? 'Total réglé' : 'Total à régler') + '</small><b>' + fmt(tot) + ' <i class="c-coin"></i></b></div></div>' +
    (eco > 0 ? '<div class="d-eco">Grâce aux tarifs dégressifs, vous économisez ' + fmt(eco) + ' septimes</div>' : '') +
    (o.note ? '<div class="d-note">' + esc(o.note) + '</div>' : '') +
    '<div class="d-sign"><div>Pour le Palais<span class="sg">' + esc(emp(me()).nom) + '</span></div><div>' + (fac ? (paye ? 'Acquitté, merci !' : 'Le client') : 'Bon pour accord, le client') + '</div></div>' +
    '</div><div class="c-pied"><b>Palais des gourmandises</b><br>' + (fac ? 'Prix en septimes · Merci de votre gourmandise, à très bientôt !' : 'Prix en septimes · Ce devis n\'engage la boutique que dans la limite des réserves disponibles') + '</div>' +
    '<div class="c-bas">' + feston + '</div></div></div>';
}
var DOC_TYPE = 'devis';
function numeroDoc(type) {
  var d = new Date(), p2 = function (n) { return ('0' + n).slice(-2); };
  return (type === 'facture' ? 'FA-' : 'DV-') + d.getFullYear() + p2(d.getMonth() + 1) + p2(d.getDate()) + '-' + p2(d.getHours()) + p2(d.getMinutes());
}
function devisModal(type) {
  if (type) DOC_TYPE = type;
  var fac = DOC_TYPE === 'facture';
  var cli = $('dv-cli') ? $('dv-cli').value : '';
  if (!cli) BON.forEach(function (l) { if (!cli && l.action === 'Vente' && l.client) cli = l.client; });
  if (!cli && $('d-cli')) cli = $('d-cli').value;
  var note = $('dv-note') ? $('dv-note').value : '';
  var ventes = BON.filter(function (l) { return l.action === 'Vente'; });
  var payeBon = ventes.length && ventes.every(function (l) { return (l.paiement || 'Payé') === 'Payé'; });
  openModal('<h3>Devis ou facture</h3><p class="muted small" style="margin-top:0">Reprend les ventes du bon en cours, avec les prix dégressifs. Le bon n\'est pas scellé.</p>' +
    '<div class="seg" style="margin-bottom:12px"><button class="' + (fac ? '' : 'on') + '" onclick="devisModal(\'devis\')">📜 Devis</button><button class="' + (fac ? 'on' : '') + '" onclick="devisModal(\'facture\')">🧾 Facture</button></div>' +
    '<div class="row"><div class="field" style="flex:2 1 200px"><label>Client</label><input id="dv-cli" value="' + esc(cli) + '" placeholder="Nom du client"></div>' +
    '<div class="field"><label>N° de ' + (fac ? 'facture' : 'devis') + '</label><input id="dv-num" value="' + numeroDoc(DOC_TYPE) + '"></div>' +
    (fac ? '<div class="field"><label>Paiement</label><select id="dv-paye"><option value="1"' + (payeBon ? ' selected' : '') + '>Réglée</option><option value="0"' + (payeBon ? '' : ' selected') + '>À régler</option></select></div>'
      : '<div class="field"><label>Valable (jours)</label><input id="dv-val" type="number" min="1" value="7"></div>') + '</div>' +
    '<div class="field" style="margin-top:10px"><label>Mot pour le client</label><input id="dv-note" value="' + esc(note) + '" placeholder="facultatif — ex. livraison au Bazar mercredi"></div>' +
    '<div class="actions"><button class="btn ghost" onclick="closeModal()">Annuler</button><button class="btn gold" onclick="devisPdf()">Créer le PDF</button></div>');
}
function devisOpts() {
  return { type: DOC_TYPE, client: $('dv-cli').value.trim(), num: $('dv-num').value.trim() || (DOC_TYPE === 'facture' ? 'FA' : 'DV'),
    validite: $('dv-val') ? Math.max(1, num($('dv-val').value) || 7) : 0, paye: $('dv-paye') ? $('dv-paye').value === '1' : false, note: $('dv-note').value.trim() };
}
var DEVIS_URL = '';
function devisPdf() {
  var o = devisOpts(), lib = o.type === 'facture' ? 'Facture' : 'Devis';
  $('loading').classList.add('on');
  genererPdf(devisHtml(o, true)).then(function (blob) {
    $('loading').classList.remove('on');
    if (DEVIS_URL) URL.revokeObjectURL(DEVIS_URL);
    DEVIS_URL = URL.createObjectURL(blob);
    var nom = lib + '-' + o.num + (o.client ? '-' + o.client.replace(/[^\w\-]+/g, '_') : '') + '.pdf';
    openModal('<h3>' + lib + ' ' + esc(o.num) + ' prêt' + (o.type === 'facture' ? 'e' : '') + '</h3><p class="muted small" style="margin-top:0">' + (o.client ? 'Pour ' + esc(o.client) + '. ' : '') + 'Le bon reste ouvert : scelle-le pour enregistrer la vente.</p>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap"><a class="btn gold" style="text-decoration:none" href="' + DEVIS_URL + '" download="' + esc(nom) + '">Télécharger le PDF</a>' +
      '<a class="btn" style="text-decoration:none" href="' + DEVIS_URL + '" target="_blank" rel="noopener">Ouvrir</a></div>' +
      '<div class="actions"><button class="btn ghost" onclick="closeModal()">Fermer</button></div>');
  }).catch(function (e) {
    $('loading').classList.remove('on');
    toast('Le PDF n\'a pas pu être généré, réessaie dans un instant. (' + (e && e.message ? e.message : e) + ')', true);
  });
}
function imprimerDevis(o) {
  o = o || devisOpts();
  var f = document.createElement('iframe');
  f.className = 'print-frame';
  f.onload = function () {
    setTimeout(function () { try { f.contentWindow.focus(); f.contentWindow.print(); } catch (e) { toast('Impression impossible ici.', true); } }, 600);
    setTimeout(function () { f.remove(); }, 60000);
  };
  f.srcdoc = '<!DOCTYPE html><html><head><meta charset="utf-8">' +
    '<link href="https://fonts.googleapis.com/css2?family=Pacifico&family=Fredoka:wght@500;600&family=Nunito:wght@400;600;700&display=swap" rel="stylesheet">' +
    '<style>@page{size:A4;margin:0}html,body{margin:0;-webkit-print-color-adjust:exact;print-color-adjust:exact}.carte{width:100%;min-height:100vh}' + CARTE_CSS + '</style></head><body>' + devisHtml(o) + '</body></html>';
  document.body.appendChild(f);
}

/* ═════════════ Dépenses ═════════════ */
var CATS_DEP = ['Salaire', 'Loyer', 'Taxe', 'Publicité', 'Matériel', 'Transport', 'Pot-de-vin', 'Autre'];
function vDepenses() {
  var h = header('Dépenses', 'Salaires, réclames et autres frais (hors ingrédients)');
  var tot = {}; S.depenses.forEach(function (d) { tot[d.categorie] = (tot[d.categorie] || 0) + num(d.montant); });
  h += carteLoyerTaxe();
  h += '<div class="split"><div class="card"><h3>Nouvelle dépense</h3>' +
    '<div class="row"><div class="field"><label>Catégorie</label><select id="x-cat">' + CATS_DEP.map(function (c) { return '<option>' + c + '</option>'; }).join('') + '</select></div><div class="field"><label>Montant</label><input id="x-mt" type="number" step="0.01"></div></div>' +
    '<div class="row" style="margin-top:10px"><div class="field"><label>Bénéficiaire</label><input id="x-ben" placeholder="ex. Faelix, Gazette de Bruma"></div><div class="field"><label>Paiement</label><select id="x-pay"><option>Payé</option><option>En attente</option></select></div></div>' +
    '<div class="row" style="margin-top:10px"><div class="field"><label>Date</label><input id="x-date" type="datetime-local" value="' + nowLocal() + '"></div><div class="field" style="flex:2"><label>Notes</label><input id="x-notes"></div></div>' +
    '<div style="margin-top:14px"><button class="btn gold" onclick="addDep()">Consigner</button></div></div>' +
    '<div class="card"><h3>Par catégorie</h3>' + (Object.keys(tot).length ? '<table>' + Object.keys(tot).map(function (k) { return '<tr><td>' + esc(k) + '</td><td class="n">' + sept(tot[k]) + '</td></tr>'; }).join('') + '<tr><td><b>Total</b></td><td class="n"><b>' + sept(S.calc.finances.depenses) + '</b></td></tr></table>' : '<div class="empty">Aucune dépense.</div>') + '</div></div>';
  var list = S.depenses.slice().sort(function (a, b) { return a.date < b.date ? 1 : -1; });
  h += '<div class="card" style="margin-top:16px"><h3>Historique</h3>' + (list.length ? '<div class="tbl-wrap"><table><tr><th>Date</th><th>Catégorie</th><th>Bénéficiaire</th><th class="n">Montant</th><th>Paiement</th><th>Déclaré par</th><th>Notes</th><th></th></tr>' +
    list.map(function (d) {
      return '<tr><td>' + dfr(d.date, true) + '</td><td>' + esc(d.categorie) + '</td><td>' + esc(d.beneficiaire) + '</td><td class="n">' + sept(d.montant) + '</td><td>' + (d.paiement === 'En attente' ? '<button class="btn sm ghost" title="Marquer payé" data-g onclick="payDep(\'' + d.id + '\')">En attente → Payé</button>' : esc(d.paiement)) + '</td><td>' + esc(emp(d.employeId).nom) + '</td><td class="small">' + esc(d.notes) + '</td><td><button class="icon-btn" data-g onclick="delRec(\'Depenses\',\'' + d.id + '\')">✕</button></td></tr>';
    }).join('') + '</table></div>' : '<div class="empty">Rien à signaler.</div>') + '</div>';
  return h;
}
/* Loyer et taxe hebdomadaires */
function carteLoyerTaxe() {
  var R = S.reglages || { loyer: 0, taxe: 0 }, G = S.moi.gestion;
  var etat = function (k) {
    var C = S.calc.charges[k];
    return '<div class="lt-sem"><b>' + (k === 'cette' ? 'Cette semaine' : 'Semaine dernière') + '</b> <span class="muted small">(du ' + dfr(C.lundi) + ')</span><br>' +
      'Loyer : ' + (C.loyerPreleve ? '<span class="badge b-ok">' + fmt(C.loyerPreleve) + ' prélevé ✓</span>' : (R.loyer ? '<span class="badge b-warn">' + fmt(R.loyer) + ' à prélever</span>' : '<span class="badge b-mute">non réglé</span>')) +
      ' · Taxe : ' + (C.taxePrelevee ? '<span class="badge b-ok">' + fmt(C.taxePrelevee) + ' prélevée ✓</span>' : (R.taxe ? (C.taxeDue > 0 ? '<span class="badge b-warn">' + fmt(C.taxeDue) + ' due (' + fmt(R.taxe) + ' % de ' + fmt(C.benefice) + ')</span>' : '<span class="badge b-mute">0 (bénéfice ' + fmt(C.benefice) + ')</span>') : '<span class="badge b-mute">non réglée</span>')) + '</div>';
  };
  return '<div class="card" style="margin-bottom:16px"><div class="card-h"><h3>Loyer et taxe</h3>' +
    (G ? '<div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn sm gold" onclick="preleverCharges()">Prélever</button><button class="btn sm ' + (S.chargesAuto ? 'ghost' : '') + '" onclick="toggleChargesAuto()">' + (S.chargesAuto ? '✓ Prélèvement auto chaque Morndas' : 'Activer le prélèvement auto du Morndas') + '</button></div>' : '') + '</div>' +
    '<div class="lt-grid"><div class="lt-regl">' +
    '<div class="field"><label>Loyer par semaine</label><input id="lt-loyer" type="number" min="0" step="1" value="' + esc(R.loyer) + '"' + (G ? '' : ' disabled') + '></div>' +
    '<div class="field"><label>Taxe (% du bénéfice)</label><input id="lt-taxe" type="number" min="0" max="100" step="0.5" value="' + esc(R.taxe) + '"' + (G ? '' : ' disabled') + '></div>' +
    (G ? '<button class="btn sm" onclick="saveLoyerTaxe()">Enregistrer</button>' : '<span class="muted small">Réglé par le gestionnaire</span>') + '</div>' +
    '<div>' + (!R.loyer && !R.taxe ? '<p class="warn-box small" style="margin:0 0 6px">Loyer et taxe ne sont pas encore réglés : ' + (G ? 'indique les montants à gauche puis clique <b>Enregistrer</b>.' : 'demande au gestionnaire de les renseigner.') + '</p>' : '') + etat('derniere') + etat('cette') + '<p class="muted small" style="margin:6px 0 0">La taxe porte sur le bénéfice de la semaine (ventes − rachats − dépenses, salaires et loyer compris), seulement s\'il est positif. Loyer et taxe deviennent des dépenses déduites du bénéfice de la boutique.</p></div></div></div>';
}
function saveLoyerTaxe() {
  call('setLoyerTaxe', { loyer: $('lt-loyer').value, taxe: $('lt-taxe').value }).then(function (st) { toast('Loyer et taxe enregistrés.'); setState(st); });
}
function preleverCharges() {
  var R = S.reglages || { loyer: 0, taxe: 0 };
  var draw = function (k) {
    var C = S.calc.charges[k];
    var loyer = C.loyerPreleve ? 0 : R.loyer, taxe = C.taxePrelevee ? 0 : C.taxeDue;
    openModal('<h3>Prélever le loyer et la taxe</h3>' +
      '<div class="field"><label>Semaine</label><select id="pc-sem"><option value="derniere"' + (k === 'derniere' ? ' selected' : '') + '>La semaine dernière (du ' + dfr(S.calc.charges.derniere.lundi) + ')</option><option value="cette"' + (k === 'cette' ? ' selected' : '') + '>Cette semaine (du ' + dfr(S.calc.charges.cette.lundi) + ')</option></select></div>' +
      '<table style="margin-top:12px"><tr><td>Loyer</td><td class="n">' + (C.loyerPreleve ? '<span class="badge b-ok">Déjà prélevé</span>' : sept(loyer)) + '</td></tr>' +
      '<tr><td>Bénéfice de la semaine' + (C.loyerPreleve ? '' : ' (loyer déduit)') + '</td><td class="n">' + sept(C.benefice) + '</td></tr>' +
      '<tr><td>Taxe (' + fmt(R.taxe) + ' %)</td><td class="n">' + (C.taxePrelevee ? '<span class="badge b-ok">Déjà prélevée</span>' : sept(taxe)) + '</td></tr></table>' +
      (k === 'cette' ? '<p class="warn-box small" style="margin-top:10px">La semaine n\'est pas finie : la taxe sera calculée sur le bénéfice d\'aujourd\'hui et ne sera plus recalculée ensuite.</p>' : '') +
      '<div class="actions"><button class="btn ghost" onclick="closeModal()">Annuler</button><button class="btn gold" id="pc-ok"' + (loyer + taxe > 0 ? '' : ' disabled') + '>Prélever ' + sept(loyer + taxe) + '</button></div>');
    $('pc-sem').onchange = function () { draw(this.value); };
    $('pc-ok').onclick = function () {
      call('preleverCharges', C.lundi).then(function (r) { closeModal(); toast(r.preleves.length ? 'Prélevé : ' + r.preleves.join(', ') : 'Rien à prélever.'); setState(r.state); });
    };
  };
  draw('derniere');
}
function toggleChargesAuto() {
  call('setChargesAuto', !S.chargesAuto).then(function (st) { toast(st.chargesAuto ? 'Le loyer et la taxe de la semaine écoulée seront prélevés chaque Morndas à l\'aube (après les salaires).' : 'Prélèvement automatique désactivé.'); setState(st); });
}
function addDep() {
  var d = $('x-date').value;
  call('addDepense', { categorie: $('x-cat').value, montant: $('x-mt').value, beneficiaire: $('x-ben').value, paiement: $('x-pay').value,
    date: d ? d + ':00' : '', notes: $('x-notes').value, employeId: me() }).then(function (st) { toast('Dépense consignée.'); setState(st); });
}
function payDep(id) { var d = Object.assign({}, byId(S.depenses, id), { paiement: 'Payé' }); call('addDepense', d).then(function (st) { toast('Marquée comme payée.'); setState(st); }); }

/* ═════════════ Contrats ═════════════ */
var STATUTS_CTR = ['Proposé', 'Accepté', 'En cours', 'Terminé', 'Refusé'];
function vContrats() {
  var h = header('Contrats', 'Commandes en gros et prix négociés', '<button class="btn sm" onclick="editContrat(null)">+ Nouveau contrat</button>');
  if (!S.contrats.length) return h + '<div class="empty">Aucun contrat pour l\'instant. Les ventes liées à un contrat accepté se déduisent automatiquement de la commande.</div>';
  h += '<div class="grid g2">' + S.contrats.slice().reverse().map(function (c) {
    var k = byId(S.calc.contrats, c.id) || {}, a = art(c.articleId), pct = num(c.qteCommandee) ? Math.min(100, k.livre / num(c.qteCommandee) * 100) : 0;
    var cls = { 'Proposé': 'b-info', 'Accepté': 'b-ok', 'En cours': 'b-warn', 'Terminé': 'b-mute', 'Refusé': 'b-bad' }[c.statut] || 'b-mute';
    var ecart = num(c.prixUnitaire) - num(a.prixVente);
    return '<div class="card"><div style="display:flex;justify-content:space-between;gap:8px"><h3 style="margin:0">' + esc(c.client) + '</h3><span class="badge ' + cls + '">' + esc(c.statut) + '</span></div>' +
      '<p style="margin:8px 0">' + fmt(c.qteCommandee) + ' × ' + esc(a.nom) + ' à ' + sept(c.prixUnitaire) + ' = <b>' + sept(k.total) + '</b>' + (ecart < 0 ? ' <span class="muted small">(' + fmt(ecart) + ' / u. vs catalogue)</span>' : '') + '</p>' +
      '<div class="bar"><i style="width:' + pct + '%"></i></div><p class="small" style="margin:6px 0">Livré ' + fmt(k.livre) + ' · reste ' + fmt(k.reste) + (c.echeance ? ' · échéance ' + dfr(c.echeance) : '') + '</p>' +
      (c.notes ? '<p class="muted small" style="margin:0 0 8px">' + esc(c.notes) + '</p>' : '') +
      '<div style="display:flex;gap:6px;flex-wrap:wrap"><button class="btn sm ghost" onclick="editContrat(\'' + c.id + '\')">Modifier</button>' +
      ((c.statut === 'Accepté' || c.statut === 'En cours') && k.reste ? '<button class="btn sm" onclick="livrer(\'' + c.id + '\')">Livrer</button>' : '') +
      '<button class="icon-btn" style="margin-left:auto" onclick="delRec(\'Contrats\',\'' + c.id + '\')">✕</button></div></div>';
  }).join('') + '</div>';
  return h;
}
function editContrat(id) {
  var c = id ? byId(S.contrats, id) : { client: '', articleId: '', qteCommandee: 100, prixUnitaire: '', statut: 'Proposé', echeance: '', notes: '' };
  openModal('<h3>' + (id ? 'Contrat ' + esc(id) : 'Nouveau contrat') + '</h3>' +
    '<div class="row"><div class="field" style="flex:2"><label>Client</label><input id="c-cli" value="' + esc(c.client) + '" placeholder="ex. Comptoir de Bruma"></div><div class="field"><label>Statut</label><select id="c-st">' + STATUTS_CTR.map(function (s) { return '<option' + (s === c.statut ? ' selected' : '') + '>' + s + '</option>'; }).join('') + '</select></div></div>' +
    '<div class="row" style="margin-top:10px"><div class="field" style="flex:2"><label>Confiserie</label><select id="c-art">' + optsArticles(actifs('Produit'), c.articleId) + '</select></div><div class="field"><label>Quantité</label><input id="c-q" type="number" value="' + esc(c.qteCommandee) + '"></div><div class="field"><label>Prix / u.</label><input id="c-p" type="number" step="0.01" value="' + esc(c.prixUnitaire) + '"></div></div>' +
    '<div class="row" style="margin-top:10px"><div class="field"><label>Échéance</label><input id="c-ech" type="date" value="' + esc(String(c.echeance || '').slice(0, 10)) + '"></div><div class="field" style="flex:2"><label>Notes</label><input id="c-notes" value="' + esc(c.notes) + '"></div></div>' +
    '<div class="actions"><button class="btn ghost" onclick="closeModal()">Annuler</button><button class="btn gold" id="c-save">Enregistrer</button></div>');
  $('c-save').onclick = function () {
    call('saveContrat', { id: id || '', date: c.date || '', client: $('c-cli').value, articleId: $('c-art').value, qteCommandee: $('c-q').value, prixUnitaire: $('c-p').value,
      statut: $('c-st').value, echeance: $('c-ech').value, notes: $('c-notes').value }).then(function (st) { closeModal(); toast('Contrat enregistré.'); setState(st); });
  };
}
function livrer(id) {
  var c = byId(S.contrats, id), k = byId(S.calc.contrats, id);
  DECL.action = 'Vente'; DECL.art = c.articleId; go('declarer');
  setTimeout(function () { $('d-qte').value = Math.min(k.reste, Math.max(0, calcArt(c.articleId).stock)) || k.reste; declUpdate(); $('d-ctr').value = id; $('d-cli').value = c.client; declUpdate(); }, 0);
}

/* ═════════════ Missives ═════════════ */
function vMissives() {
  var h = header('Missives', 'Le courrier de la boutique');
  h += '<div class="card" style="margin-bottom:18px"><h3>Rédiger</h3><div class="row"><div class="field"><label>De</label><input id="m-from" value="' + esc(emp(me()).nom) + '"></div><div class="field"><label>À</label><input id="m-to" list="m-dest" placeholder="ex. Méréva"><datalist id="m-dest">' + S.employes.map(function (e) { return '<option value="' + esc(e.nom) + '">'; }).join('') + '<option value="Toute la boutique"></datalist></div></div>' +
    '<div class="field" style="margin-top:10px"><label>Message</label><textarea id="m-msg" rows="3"></textarea></div><div style="margin-top:12px"><button class="btn gold" onclick="sendMissive()">Sceller et envoyer</button></div></div>';
  var list = S.missives.slice().sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : (a.id < b.id ? 1 : -1); });
  h += list.length ? '<div class="grid g2">' + list.map(function (m) {
    return '<div class="letter' + (m.statut !== 'Nouveau' ? ' lu' : '') + '"><div class="wax"></div><div class="meta"><span>' + dfr(m.date) + '</span><span>' + esc(m.statut) + (m.dateTraitement ? ' · traité le ' + esc(m.dateTraitement) : '') + '</span></div>' +
      '<div class="to">De ' + esc(m.expediteur) + ' à ' + esc(m.destinataire) + '</div><p>' + esc(m.message) + '</p>' + (m.notes ? '<p class="muted small">' + esc(m.notes) + '</p>' : '') +
      '<div style="display:flex;gap:6px;flex-wrap:wrap">' + (m.statut === 'Nouveau' ? '<button class="btn sm ghost" onclick="stMissive(\'' + m.id + '\',\'Lu\')">Marquer lue</button>' : '') + (m.statut !== 'Traité' ? '<button class="btn sm ghost" onclick="stMissive(\'' + m.id + '\',\'Traité\')">Traitée</button>' : '') +
      '<button class="icon-btn" style="margin-left:auto" onclick="delRec(\'Missives\',\'' + m.id + '\')">✕</button></div></div>';
  }).join('') + '</div>' : '<div class="empty">La boîte aux lettres est vide.</div>';
  return h;
}
function sendMissive() {
  call('addMissive', { expediteur: $('m-from').value, destinataire: $('m-to').value, message: $('m-msg').value, notePar: emp(me()).nom })
    .then(function (st) { toast('Missive envoyée.'); setState(st); });
}
function stMissive(id, s) { call('setMissiveStatut', id, s).then(setState); }

/* ═════════════ Bilans ═════════════ */
function vBilans() {
  var now = new Date(), day = (now.getDay() + 6) % 7;
  var l = new Date(now); l.setDate(now.getDate() - day - 7); var d = new Date(l); d.setDate(l.getDate() + 6);
  var f = function (x) { return x.getFullYear() + '-' + pad(x.getMonth() + 1) + '-' + pad(x.getDate()); };
  var h = header('Bilans', 'Le récit des semaines', '<button class="btn sm ' + (S.bilanAuto ? 'ghost' : '') + '" onclick="toggleAuto()">' + (S.bilanAuto ? '✓ Bilan auto chaque Morndas' : 'Activer le bilan auto du Morndas') + '</button>');
  h += '<div class="card" style="margin-bottom:18px"><h3>Dresser un bilan</h3><div class="row"><div class="field"><label>Du</label><input id="b-du" type="date" value="' + f(l) + '"></div><div class="field"><label>Au</label><input id="b-au" type="date" value="' + f(d) + '"></div><div class="field" style="flex:3 1 260px"><label>Commentaire</label><input id="b-com" placeholder="Le mot du gestionnaire…"></div><button class="btn gold" onclick="genBilan()">Dresser</button></div></div>';
  var list = S.bilans.slice().sort(function (a, b) { return a.debut < b.debut ? 1 : -1; });
  h += list.length ? list.map(function (b) {
    return '<div class="card" style="margin-bottom:14px"><div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap"><h3 style="margin:0">Du ' + dfr(b.debut) + ' au ' + dfr(b.fin) + '</h3><button class="icon-btn" data-g onclick="delRec(\'Bilans\',\'' + b.id + '\')">✕</button></div>' +
      '<div class="grid g4" style="margin-top:10px">' + kpi('Ventes', sept(b.ventes)) + kpi('Rachats', sept(b.achats)) + kpi('Dépenses', sept(b.depenses)) + kpi('Résultat', '<span class="' + (num(b.resultat) >= 0 ? 'pos' : 'neg') + '">' + sept(b.resultat) + '</span>') + '</div>' +
      '<p class="small" style="margin:10px 0 0">Unités fabriquées : <b>' + fmt(b.fabrique) + '</b>' + (b.meilleureVente ? ' · Meilleure vente : <b>' + esc(b.meilleureVente) + '</b>' : '') + '</p>' +
      blocTaxe(b) +
      (b.commentaire ? '<div class="note-box" style="margin-top:10px"><i>' + esc(b.commentaire) + '</i></div>' : '') + '</div>';
  }).join('') : '<div class="empty">Aucun bilan pour l\'instant.</div>';
  return h;
}
function blocTaxe(b) {
  var T = b.taxe;
  if (!T) return '';
  if (!T.taux && !T.prelevee) return '<div class="tx-bil"><span>🏛️ Taxe</span><span class="muted small">non réglée (onglet Dépenses)</span></div>';
  return '<div class="tx-bil"><span>🏛️ Taxe' + (T.taux ? ' à ' + fmt(T.taux) + ' %' : '') + ' <span class="muted small">sur ' + sept(Math.max(0, num(T.base))) + ' de bénéfice du ' + dfr(b.debut) + ' au ' + dfr(b.fin) + ' = ' + sept(T.montant) + '</span></span>' +
    '<span>' + (T.due > 0 ? '<span class="badge b-warn">' + fmt(T.due) + ' à payer</span> ' : '') + (T.prelevee > 0 ? '<span class="badge b-ok">' + fmt(T.prelevee) + ' déjà prélevée ✓</span>' : '') +
    (!T.due && !T.prelevee ? '<span class="badge b-mute">rien à payer</span>' : '') + '</span></div>';
}
function genBilan() { call('genererBilan', $('b-du').value, $('b-au').value, $('b-com').value).then(function (st) { toast('Bilan dressé.'); setState(st); }); }
function toggleAuto() { call('setBilanAuto', !S.bilanAuto).then(function (st) { toast(st.bilanAuto ? 'Un bilan sera dressé chaque Morndas à l\'aube.' : 'Bilan automatique désactivé.'); setState(st); }); }

/* ═════════════ Compagnons ═════════════ */
function vCompagnons() {
  var P = S.calc.paie.cette, F = S.calc.finances;
  var aPayer = S.employes.filter(function (e) { return e.actif === 'Oui' && num(e.salaire) > 0; });
  var payes = aPayer.filter(function (e) { return P.verses[e.nom]; });
  var h = header('Compagnons', 'L\'équipe de la boutique', '<div class="px-bar">' + (S.moi.gestion ? '<button class="btn sm gold" onclick="verserSalaires()">Verser les salaires</button>' : '') + (estCadre() ? '<button class="btn sm" onclick="creerCompte()">+ Créer un compte</button>' : '') + '</div>');
  h += '<div class="card" style="margin-bottom:16px"><div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;align-items:center"><div><h3 style="margin:0 0 4px">Salaires de la semaine du ' + dfr(P.lundi) + '</h3>' +
    '<div class="small">Salaires de base : <b>' + sept(F.masseSalariale) + '</b> par semaine · base versée : <b>' + payes.length + ' / ' + aPayer.length + '</b> compagnon(s) · déjà versé au total : ' + sept(F.salaires) + '</div>' +
    '<div class="small">Bénéfice net de la semaine (après salaires de base, loyer et taxe) : <b class="' + (num(P.net) >= 0 ? 'pos' : 'neg') + '">' + sept(P.net) + '</b>' +
    (Object.keys(P.primes || {}).length ? ' · primes prévues : <b>' + sept(Object.keys(P.primes).reduce(function (s, k) { return s + num(P.primes[k]); }, 0)) + '</b>' : ' · aucune prime fixée') + '</div></div>' +
    (S.moi.gestion ? '<button class="btn sm ' + (S.salairesAuto ? 'ghost' : '') + '" onclick="toggleSalairesAuto()">' + (S.salairesAuto ? '✓ Versement auto chaque Morndas' : 'Activer le versement auto du Morndas') + '</button>' : '') + '</div></div>';
  h += '<div class="grid g3">' + S.employes.map(function (e) {
    var x = S.calc.employes[e.id] || {};
    var pr = num(e.prime), prime = (P.primes || {})[e.nom] || 0, primeV = (P.primesVersees || {})[e.nom];
    var paie = (num(e.salaire) > 0 || pr > 0) ? '<div class="paie"><span>Base : <b>' + sept(e.salaire) + '</b>' + (pr > 0 ? ' + prime <b>' + fmt(pr) + ' %</b> du bénéfice net' : '') + '</span>' +
      (num(e.salaire) > 0 ? (P.verses[e.nom] ? '<span class="badge b-ok">Base versée ✓</span>' : (e.actif === 'Oui' ? '<span class="badge b-warn">Base à verser</span>' : '')) : '') + '</div>' +
      (pr > 0 ? '<div class="paie"><span>Prime cette semaine : <b>' + sept(primeV || prime) + '</b>' + (primeV ? '' : ' <span class="muted small">(estimée)</span>') + '</span>' + (primeV ? '<span class="badge b-ok">Versée ✓</span>' : '') + '</div>' : '')
      : '<div class="paie"><span class="muted small">Pas de salaire ni de prime fixés</span></div>';
    return '<div class="card"' + (e.actif !== 'Oui' ? ' style="opacity:.55"' : '') + '><div style="display:flex;justify-content:space-between;gap:8px"><h3 style="margin:0;color:var(--ink)">' + esc(e.nom) + '</h3><span class="badge b-info">' + esc(e.role) + '</span></div>' +
      paie + '<table class="small" style="margin-top:10px"><tr><td>Ventes</td><td class="n">' + sept(x.ventes) + '</td></tr><tr><td>Rachats</td><td class="n">' + sept(x.achats) + '</td></tr><tr><td>Unités fabriquées</td><td class="n">' + fmt(x.fabrique) + '</td></tr><tr><td>Dépenses déclarées</td><td class="n">' + sept(x.depenses) + '</td></tr><tr><td>Opérations</td><td class="n">' + fmt(x.nbOps) + '</td></tr></table>' +
      (e.notes ? '<p class="muted small">' + esc(e.notes) + '</p>' : '') + '<div style="margin-top:10px;display:flex;gap:6px;flex-wrap:wrap">' + (e.id === S.moi.id || peutGerer(e) ? '<button class="btn sm ghost" onclick="editEmp(\'' + e.id + '\')">Modifier</button>' : '') +
      (e.id === S.moi.id ? '<button class="btn sm ghost" onclick="monMdp()">Mon mot de passe</button>' : (peutGerer(e) ? '<button class="btn sm ghost" onclick="resetMdp(\'' + e.id + '\')">Nouveau mot de passe</button>' : '')) + '</div></div>';
  }).join('') + '</div>';
  return h;
}
/* Rôles : le gestionnaire gère tout ; l'intendant gère les comptes qui ne sont ni gestionnaire ni intendant. */
function estCadre() { return !!(S.moi.gestion || S.moi.intendant); }
function peutGerer(e) { return !!(S.moi.gestion || (S.moi.intendant && !/gestion|directeur|directrice|intendan/i.test(String(e.role || '')))); }
function optionsRoles() {
  return (S.moi.gestion ? ['Employé', 'Apprenti', 'Coursier', 'Intendant', 'Gestionnaire', 'Directeur', 'Directrice'] : ['Employé', 'Apprenti', 'Coursier'])
    .map(function (r) { return '<option value="' + r + '">'; }).join('');
}
function editEmp(id) {
  var e = emp(id);
  openModal('<h3>' + esc(e.nom) + '</h3><div class="row"><div class="field" style="flex:2"><label>Nom</label><input id="e-nom" value="' + esc(e.nom) + '"></div><div class="field"><label>Rôle</label><input id="e-role" list="e-roles" value="' + esc(e.role) + '"' + (S.moi.gestion ? '' : ' readonly title="Seul un gestionnaire change les rôles"') + '><datalist id="e-roles">' + optionsRoles() + '</datalist></div></div>' +
    '<div class="row" style="margin-top:10px"><div class="field"><label>Actif</label><select id="e-actif"><option' + (e.actif === 'Oui' ? ' selected' : '') + '>Oui</option><option' + (e.actif !== 'Oui' ? ' selected' : '') + '>Non</option></select></div><div class="field" style="flex:2"><label>Notes</label><input id="e-notes" value="' + esc(e.notes) + '"></div></div>' +
    '<div class="row" style="margin-top:10px"><div class="field"><label>Salaire de base / semaine' + (S.moi.gestion ? '' : ' — gestionnaire') + '</label><input id="e-sal" type="number" min="0" step="1" value="' + esc(num(e.salaire)) + '"' + (S.moi.gestion ? '' : ' disabled') + '></div>' +
    '<div class="field"><label>Prime (% du bénéfice net)' + (S.moi.gestion ? '' : ' — gestionnaire') + '</label><input id="e-prime" type="number" min="0" max="100" step="0.5" value="' + esc(num(e.prime)) + '"' + (S.moi.gestion ? '' : ' disabled') + '></div></div>' +
    '<div class="actions"><button class="btn ghost" onclick="closeModal()">Annuler</button><button class="btn gold" id="e-save">Enregistrer</button></div>');
  $('e-save').onclick = function () {
    call('saveEmploye', { id: e.id, nom: $('e-nom').value, role: $('e-role').value, actif: $('e-actif').value, notes: $('e-notes').value, salaire: $('e-sal').value, prime: $('e-prime').value })
      .then(function (st) { closeModal(); toast('Compagnon enregistré.'); setState(st); });
  };
}
function creerCompte() {
  openModal('<h3>Nouveau compte</h3><p class="muted small" style="margin-top:0">Le compagnon se connectera avec ce nom et ce mot de passe, et pourra le changer ensuite.</p>' +
    '<div class="row"><div class="field" style="flex:2"><label>Nom</label><input id="n-nom"></div><div class="field"><label>Rôle</label><input id="n-role" list="n-roles" value="Employé"><datalist id="n-roles">' + optionsRoles() + '</datalist></div></div>' +
    '<div class="row" style="margin-top:10px"><div class="field"><label>Mot de passe</label><input id="n-mdp" value="0000"></div><div class="field" style="flex:2"><label>Notes</label><input id="n-notes"></div></div>' +
    (S.moi.gestion ? '<div class="row" style="margin-top:10px"><div class="field"><label>Salaire de base / semaine</label><input id="n-sal" type="number" min="0" step="1" value="0"></div><div class="field"><label>Prime (% du bénéfice net)</label><input id="n-prime" type="number" min="0" max="100" step="0.5" value="0"></div></div>' : '') +
    '<div class="actions"><button class="btn ghost" onclick="closeModal()">Annuler</button><button class="btn gold" id="n-save">Créer le compte</button></div>');
  $('n-save').onclick = function () {
    var nom = $('n-nom').value, mdp = $('n-mdp').value;
    call('creerCompte', { nom: nom, role: $('n-role').value, mdp: mdp, notes: $('n-notes').value, salaire: $('n-sal') ? $('n-sal').value : 0, prime: $('n-prime') ? $('n-prime').value : 0 })
      .then(function (st) { closeModal(); toast('Compte créé : ' + nom + ' / ' + mdp); setState(st); });
  };
}
function verserSalaires() {
  var choix = [['cette', 'Cette semaine (du ' + dfr(S.calc.paie.cette.lundi) + ')'], ['derniere', 'La semaine dernière (du ' + dfr(S.calc.paie.derniere.lundi) + ')']];
  var draw = function (k) {
    var P = S.calc.paie[k];
    var liste = S.employes.filter(function (e) { return e.actif === 'Oui' && (num(e.salaire) > 0 || num(e.prime) > 0); });
    var total = 0, reste = 0;
    var lignes = liste.map(function (e) {
      var b = num(e.salaire) > 0 && !P.verses[e.nom] ? num(e.salaire) : 0;
      var p = (P.primes || {})[e.nom] || 0, pv = (P.primesVersees || {})[e.nom];
      var pp = p > 0 && !pv ? p : 0;
      total += b + pp; if (b + pp > 0) reste++;
      return '<tr><td>' + esc(e.nom) + '</td><td class="n">' + (num(e.salaire) > 0 ? (P.verses[e.nom] ? '<span class="badge b-ok">versée</span>' : sept(e.salaire)) : '—') + '</td>' +
        '<td class="n">' + (num(e.prime) > 0 ? (pv ? '<span class="badge b-ok">versée</span>' : sept(p) + ' <span class="muted small">(' + fmt(e.prime) + ' %)</span>') : '—') + '</td><td class="n"><b>' + sept(b + pp) + '</b></td></tr>';
    }).join('');
    openModal('<h3>Verser les salaires</h3>' +
      '<div class="field"><label>Semaine</label><select id="v-sem">' + choix.map(function (c) { return '<option value="' + c[0] + '"' + (c[0] === k ? ' selected' : '') + '>' + c[1] + '</option>'; }).join('') + '</select></div>' +
      '<p class="small" style="margin:10px 0 0">Bénéfice net de la semaine : <b class="' + (num(P.net) >= 0 ? 'pos' : 'neg') + '">' + sept(P.net) + '</b> <span class="muted">(ventes − rachats − dépenses − salaires de base − loyer − taxe)</span></p>' +
      (liste.length ? '<table style="margin-top:10px"><tr><th>Compagnon</th><th class="n">Base</th><th class="n">Prime</th><th class="n">À verser</th></tr>' + lignes + '</table>'
        : '<div class="empty">Aucun salaire ni prime fixés : renseigne-les dans la fiche de chaque compagnon.</div>') +
      (k === 'cette' ? '<p class="warn-box small" style="margin-top:10px">La semaine n\'est pas finie : les primes seront calculées sur le bénéfice d\'aujourd\'hui et ne seront plus recalculées ensuite.</p>' : '') +
      '<p class="small" style="margin:10px 0 0">Total à verser : <b>' + sept(total) + '</b>. Base et prime deviennent des dépenses « Salaire », déduites du bénéfice.</p>' +
      '<div class="actions"><button class="btn ghost" onclick="closeModal()">Annuler</button><button class="btn gold" id="v-ok"' + (reste ? '' : ' disabled') + '>Verser ' + sept(total) + '</button></div>');
    $('v-sem').onchange = function () { draw(this.value); };
    $('v-ok').onclick = function () {
      call('verserSalaires', P.lundi).then(function (r) { closeModal(); toast(r.verses.length ? 'Versé : ' + r.verses.join(', ') : 'Rien à verser.'); setState(r.state); });
    };
  };
  draw('derniere');
}
function toggleSalairesAuto() {
  call('setSalairesAuto', !S.salairesAuto).then(function (st) { toast(st.salairesAuto ? 'Les salaires de la semaine écoulée seront versés chaque Morndas à l\'aube.' : 'Versement automatique désactivé.'); setState(st); });
}
function monMdp() {
  openModal('<h3>Mon mot de passe</h3>' +
    '<div class="field"><label>Mot de passe actuel</label><input id="p-old" type="password" autocomplete="current-password"></div>' +
    '<div class="field" style="margin-top:10px"><label>Nouveau mot de passe (4 caractères minimum)</label><input id="p-new" type="password" autocomplete="new-password"></div>' +
    '<div class="field" style="margin-top:10px"><label>Confirme le nouveau</label><input id="p-new2" type="password" autocomplete="new-password"></div>' +
    '<div class="actions"><button class="btn ghost" onclick="closeModal()">Annuler</button><button class="btn gold" id="p-save">Changer</button></div>');
  $('p-save').onclick = function () {
    if ($('p-new').value !== $('p-new2').value) return toast('Les deux nouveaux mots de passe ne correspondent pas.', true);
    call('changerMdp', '', $('p-old').value, $('p-new').value).then(function (st) { closeModal(); toast('Mot de passe changé.'); setState(st); });
  };
}
function resetMdp(id) {
  var e = emp(id);
  openModal('<h3>Nouveau mot de passe</h3><p class="muted small" style="margin-top:0">Pour ' + esc(e.nom) + '. Donne-lui ce mot de passe, il pourra le changer ensuite.</p>' +
    '<div class="field"><label>Mot de passe</label><input id="r-new" value="0000"></div>' +
    '<div class="actions"><button class="btn ghost" onclick="closeModal()">Annuler</button><button class="btn gold" id="r-save">Enregistrer</button></div>');
  $('r-save').onclick = function () {
    var v = $('r-new').value;
    call('changerMdp', id, '', v).then(function (st) { closeModal(); toast('Nouveau mot de passe pour ' + e.nom + ' : ' + v); setState(st); });
  };
}

/* ═════════════ Connexion ═════════════ */
function afficherConnexion(msg) {
  JETON = ''; lsDel('palais.jeton'); S = null;
  $('l-err').textContent = msg || '';
  $('login').classList.add('on');
  closeModal();
  chargerComptes();
  setTimeout(function () { ($('l-nom').value ? $('l-mdp') : $('l-nom')).focus(); }, 50);
}
$('login-form').addEventListener('submit', function (ev) {
  ev.preventDefault();
  var btn = $('l-btn'); btn.disabled = true; $('l-err').textContent = '';
  google.script.run.withSuccessHandler(function (r) {
    JETON = r.jeton; lsSet('palais.jeton', JETON); lsSet('palais.nom', r.nom);
    $('l-mdp').value = ''; btn.disabled = false; $('login').classList.remove('on');
    VIEW = 'accueil'; demarrer();
  }).withFailureHandler(function (e) {
    btn.disabled = false; $('l-err').textContent = e && e.message ? e.message : String(e);
  }).connexion($('l-nom').value, $('l-mdp').value);
});
function chargerComptes() {
  google.script.run.withSuccessHandler(function (noms) {
    var sel = $('l-nom'), cur = sel.value || lsGet('palais.nom') || '';
    sel.innerHTML = '<option value="">— Choisis ton nom —</option>' + noms.map(function (n) {
      return '<option value="' + esc(n) + '"' + (n === cur ? ' selected' : '') + '>' + esc(n) + '</option>';
    }).join('');
    if (sel.value) $('l-mdp').focus();
  }).withFailureHandler(function () {
    $('l-nom').innerHTML = '<option value="">Impossible de charger les comptes</option>';
  }).listeComptes();
}
function seDeconnecter() {
  var j = JETON;
  afficherConnexion('');
  google.script.run.deconnexion(j);
}

/* ═════════════ Démarrage ═════════════ */
function demarrer() {
  call('getState').then(setState).catch(function (e) {
    var msg = e && e.message ? e.message : String(e);
    if (/SESSION/.test(msg)) return;
    $('view').innerHTML = '<div class="splash"><div><h2>Le registre est scellé</h2><p>' + esc(msg) + '</p></div></div>';
  });
}
if (JETON) demarrer(); else afficherConnexion('');
