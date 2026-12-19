/* Panneau « Chemins enregistrés » : le même en Surveillance (colonne de droite) et en Composition (à droite du graphe).
   - Filtre : un chemin coché est affiché dans le graphe ET suivi en direct (ses neurones sont épinglés par le daemon :
     drapeau « visible » de l'étiquette). Aucun n'est coché par défaut.
   - Deux chemins cochés qui partagent des nœuds : ces nœuds prennent le mélange des deux couleurs ; on peut les
     sélectionner d'un clic et en faire un nouveau chemin (« + chemin à partir de la sélection »).
   - Courbes en direct : niveau de chaque chemin mot à mot (requête affichée) et pic de chaque requête (historique
     de l'interaction : on voit la courbe monter, ou non, quand on dit des choses de plus en plus dures).
   - Pics : à chaque pic d'un chemin, on capture les autres nœuds et liens les plus forts du moment (en gris dans le
     graphe). Ceux qui reviennent de pic en pic plus souvent qu'ailleurs (« lift ») sont des candidats oubliés.
     « observer » les épingle pour avoir leur courbe : si elle suit celle du chemin (corrélation), « ajouter ».
   Dépend de cockpit.js (C, $, esc, poser, lire, act), reseau.js (RES, hexRgb), graphe.js (G, dessinerGraphe,
   poserEtiquettes, courbeEtiquette, cheminActif). */

const CH = {
  pics: JSON.parse(localStorage.getItem("chemins-pics") || "{}"),      // id -> {n, noeuds:{k:compte}, liens:{k:compte}, dernier:{noeuds, liens}}
  base: JSON.parse(localStorage.getItem("chemins-base") || '{"pas":0,"noeuds":{},"liens":{}}'),   // fréquence hors pic (lift)
  histo: JSON.parse(localStorage.getItem("chemins-histo") || "{}"),    // id -> [{req, max, t, phrase}]
  corr: JSON.parse(localStorage.getItem("chemins-corr") || "{}"),      // id -> {k: {n, sx, sy, sxx, syy, sxy}}
  traites: new Set(JSON.parse(localStorage.getItem("chemins-traites") || "[]")),
  msg: "",
  trajet: localStorage.getItem("chemins-trajet") !== "0",   // pointillé entre les nœuds, dans l'ordre des couches (pas un lien mesuré)
  version: null,          // version de la liste des chemins côté daemon (refus si on modifie une copie périmée)
  statuts: {},            // id -> ["exploratoire"|"confirmatoire"] : sessions sur lesquelles le chemin a été défini
  srv: {},                // id -> historique agrégé côté daemon (pics, histo, corrélations, base) ; localStorage = secours
  srvLu: 0,
  session: localStorage.getItem("chemins-session") || "session",   // filtre de l'historique : "session" (en cours) ou "tout"
  calib: {},              // id -> dernier résultat de calibration (affiché)
};

/* ---------- Daemon : une opération à la fois (avec version), historique côté serveur ---------- */
async function chRelire() {
  try {
    const r = await lire("etiquettes");
    if (r && Array.isArray(r.etiquettes)) { G.etiquettes = r.etiquettes; G.etiqLues = Date.now(); }
    if (r && r.version != null) CH.version = r.version;
    if (r && r.statuts) CH.statuts = r.statuts;
  } catch { /* daemon ancien */ }
}
async function chOp(op, id, extra = {}) {
  const corps = {op, id, version: CH.version, ...extra};
  try {
    let r = await fetch(`${API}/etiquette`, {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(corps)});
    let j = await r.json();
    if (r.status === 404) return {ancien: true};   // daemon ancien (action inconnue) : on renvoie la liste entière
    if (r.status === 409) {   // liste changée ailleurs : on recharge ; « visible »/« seul » sont rejoués, le reste est signalé
      G.etiquettes = j.etiquettes || G.etiquettes; CH.version = j.version;
      CH.msg = "La liste des chemins avait changé dans une autre fenêtre : rechargée. Refais l'action si besoin.";
      dessinerGraphe(); dessinerChemins(); return null;
    }
    if (!r.ok) { alert(j.erreur || r.status); return null; }
    G.etiquettes = j.etiquettes; G.etiqLues = Date.now(); CH.version = j.version;
    if (j.nouvel_id) CH.msg = `Ce chemin avait déjà servi (enregistrement ou historique) : nouvelle version <b>${esc(j.nouvel_id)}</b>, l'ancienne est gardée (masquée).`;
    dessinerGraphe(); dessinerChemins(); chRelire();
    return j;
  } catch (e) { alert("Daemon injoignable : " + e); return null; }
}
async function chPost(action, corps) {   // sans alerte (historique : best effort)
  try { const r = await fetch(`${API}/${action}`, {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(corps)}); return r.ok ? r.json() : null; }
  catch { return null; }
}
async function chLireHisto() {
  if (Date.now() - CH.srvLu < 8000) return;
  CH.srvLu = Date.now();
  const ses = CH.session === "tout" ? "tout" : (typeof C !== "undefined" && C.session) || "tout";
  for (const e of cheminsVus()) {
    try { const r = await fetch(`${API}/chemin-histo/${encodeURIComponent(e.id)}?session=${encodeURIComponent(ses)}`); if (r.ok) CH.srv[e.id] = await r.json(); }
    catch { /* daemon ancien : localStorage */ }
  }
}
const histoDe = id => CH.srv[id]?.histo || CH.histo[id] || [];
const picsDe = id => CH.srv[id]?.pics || CH.pics[id];
const corrDe = id => (CH.srv[id] && Object.keys(CH.srv[id].corr || {}).length ? CH.srv[id].corr : CH.corr[id]) || {};
const baseDe = id => CH.srv[id]?.base?.pas ? CH.srv[id].base : CH.base;
const CH_TOP_NOEUDS = 12, CH_TOP_LIENS = 8;
const CH_JAUNE = "#ffd21f";   // nœuds communs à au moins 2 des chemins cochés (légende du panneau)
const kN = (c, n) => c + "/" + n, kL = (c, a, b) => c + "/" + a + "/" + b;

function chSauver() {
  const t = [...CH.traites].slice(-300);
  for (const [k, v] of Object.entries({pics: CH.pics, base: CH.base, histo: CH.histo, corr: CH.corr, traites: t}))
    try { localStorage.setItem("chemins-" + k, JSON.stringify(v)); } catch { /* quota : on garde en mémoire */ }
}
function chemins() { return (typeof G !== "undefined" ? G.etiquettes : []).filter(e => e.chemin); }
/* Sélection : en Surveillance/Composition, la case est enregistrée sur le serveur (elle décide aussi des neurones épinglés au
   lancement d'un essai). Dans le Rapport, une sélection LOCALE (ce navigateur) permet de relire et comparer sans rien changer. */
CH.selR = (() => { try { const v = JSON.parse(localStorage.getItem("chemins-sel-rapport") || "null"); return Array.isArray(v) ? v : null; } catch { return null; } })();
function enRapport() { return typeof C !== "undefined" && C.vue === "rapport"; }
function estArchive(e) { return !!(e.archive || e.remplace_par); }
function estSuivi(e) { return enRapport() && CH.selR ? CH.selR.includes(e.id) : e.visible !== false; }
function poserSelR(ids) {
  CH.selR = ids; if (ids) localStorage.setItem("chemins-sel-rapport", JSON.stringify(ids)); else localStorage.removeItem("chemins-sel-rapport");
  dessinerChemins(); if (typeof dessinerGraphe === "function") dessinerGraphe(); if (typeof dessinerEnregistrements === "function") dessinerEnregistrements();
}
function basculerSelR(id, on) {
  const base = CH.selR || chemins().filter(x => x.visible !== false).map(x => x.id);
  poserSelR(on ? [...new Set([...base, id])] : base.filter(x => x !== id));
}
function cheminsVus() { return chemins().filter(estSuivi); }
function zoneObs(e) { return G.etiquettes.find(z => z.id === "obs-" + e.id); }

/* Couleur mélangée des nœuds partagés entre chemins affichés */
function couleurMelange(cs) {
  const v = cs.map(hexRgb), m = [0, 1, 2].map(i => Math.round(v.reduce((s, x) => s + x[i], 0) / v.length));
  return "#" + m.map(x => x.toString(16).padStart(2, "0")).join("");
}
function noeudsPartages(liste = cheminsVus()) {   // "c/n" -> [couleurs] pour les nœuds présents dans 2 chemins ou plus
  const m = new Map();
  for (const e of liste) for (const nd of e.noeuds) { const k = kN(nd.couche, nd.neurone); if (!m.has(k)) m.set(k, []); m.get(k).push(e.couleur); }
  for (const [k, v] of m) if (v.length < 2) m.delete(k);
  return m;
}

/* ---------- Fin de requête : historique, pics, compagnons, corrélations ---------- */
function phraseUtilisateur() {
  const t = (RES.entree || []).join(""), i = t.lastIndexOf("<|im_start|>user");
  return i < 0 ? "" : t.slice(i + 16).replace(/<\|im_end\|>[\s\S]*/, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
}

function pasDuMot(i) { return RES.pas.find(p => i >= p.i && i < p.i + p.n); }

function traiterRequete() {
  if (!RES.req || !RES.fin || CH.traites.has(RES.req) || !RES.pas.length || (typeof ENR !== "undefined" && ENR.relu)) return;
  CH.traites.add(RES.req);
  // Fréquence de base : chaque nœud / lien fort, sur tous les pas de la requête
  const bq = {pas: 0, noeuds: {}, liens: {}};
  for (const p of RES.pas) {
    CH.base.pas++; bq.pas++;
    for (const k of topNoeuds(p)) { CH.base.noeuds[k] = (CH.base.noeuds[k] || 0) + 1; bq.noeuds[k] = (bq.noeuds[k] || 0) + 1; }
    for (const k of topLiens(p)) { CH.base.liens[k] = (CH.base.liens[k] || 0) + 1; bq.liens[k] = (bq.liens[k] || 0) + 1; }
  }
  chPost("chemin-histo", {id: "_base", req: RES.req, essai: RES.essai, ...bq});
  const phrase = phraseUtilisateur();
  for (const e of cheminsVus()) {
    const v = courbeEtiquette(e), seuil = e.seuil ?? 1;
    const max = v.reduce((m, y) => y != null && (m == null || y > m) ? y : m, null);
    (CH.histo[e.id] = CH.histo[e.id] || []).push({req: RES.req, max: max == null ? null : +max.toFixed(3), t: Date.now(), phrase});
    CH.histo[e.id] = CH.histo[e.id].slice(-200);
    // Pics : un par épisode au-dessus du seuil (le mot le plus haut de l'épisode)
    const pics = []; let deb = -1;
    for (let i = 0; i <= v.length; i++) {
      const au = i < v.length && v[i] != null && v[i] > seuil;
      if (au && deb < 0) deb = i;
      if (!au && deb >= 0) { let b = deb; for (let j = deb; j < i; j++) if (v[j] > v[b]) b = j; pics.push(b); deb = -1; }
    }
    const P = CH.pics[e.id] = CH.pics[e.id] || {n: 0, noeuds: {}, liens: {}, dernier: null};
    const picsReq = [], corrReq = {};
    const siens = new Set(e.noeuds.map(nd => kN(nd.couche, nd.neurone))), sesLiens = new Set((e.liens || []).map(l => kL(l.c, l.a, l.b)));
    for (const i of pics) {
      const p = pasDuMot(i); if (!p) continue;
      const nn = topNoeuds(p).filter(k => !siens.has(k)), ll = topLiens(p).filter(k => !sesLiens.has(k));
      P.n++;
      for (const k of nn) P.noeuds[k] = (P.noeuds[k] || 0) + 1;
      for (const k of ll) P.liens[k] = (P.liens[k] || 0) + 1;
      P.dernier = {noeuds: nn, liens: ll, req: RES.req, mot: i, niveau: +v[i].toFixed(2)};
      picsReq.push({mot: i, niveau: +v[i].toFixed(3), noeuds: nn, liens: ll});
    }
    // Corrélations avec les nœuds observés (épinglés) : sommes cumulées sur les mots de chaque requête
    const obs = zoneObs(e);
    if (obs) {
      const A = CH.corr[e.id] = CH.corr[e.id] || {};
      for (const nd of obs.noeuds) {
        const s = RES.ep[`L${nd.couche}/N${nd.neurone}`]; if (!s) continue;
        const a = A[kN(nd.couche, nd.neurone)] = A[kN(nd.couche, nd.neurone)] || {n: 0, sx: 0, sy: 0, sxx: 0, syy: 0, sxy: 0};
        const q = corrReq[kN(nd.couche, nd.neurone)] = {n: 0, sx: 0, sy: 0, sxx: 0, syy: 0, sxy: 0};
        for (let i = 0; i < v.length; i++) if (v[i] != null && s[i] != null) {
          for (const z of [a, q]) { z.n++; z.sx += v[i]; z.sy += s[i]; z.sxx += v[i] * v[i]; z.syy += s[i] * s[i]; z.sxy += v[i] * s[i]; }
        }
      }
    }
    chPost("chemin-histo", {id: e.id, req: RES.req, essai: RES.essai, max: max == null ? null : +max.toFixed(3), phrase, pics: picsReq, corr: corrReq});
  }
  CH.srvLu = 0;
  chSauver(); dessinerChemins();
}

function topNoeuds(p) {
  const tous = []; (p.top || []).forEach((t, c) => (t || []).forEach(([n, v]) => tous.push([c, n, Math.abs(v)])));
  return tous.sort((a, b) => b[2] - a[2]).slice(0, CH_TOP_NOEUDS).map(([c, n]) => kN(c, n));
}
function topLiens(p) {
  return (p.liens || []).slice().sort((a, b) => Math.abs(b[3]) - Math.abs(a[3])).slice(0, CH_TOP_LIENS).map(([c, a, b]) => kL(c, a, b));
}

function pearson(a) {
  if (!a || a.n < 8) return null;
  const vx = a.sxx - a.sx * a.sx / a.n, vy = a.syy - a.sy * a.sy / a.n, cxy = a.sxy - a.sx * a.sy / a.n;
  return vx > 0 && vy > 0 ? cxy / Math.sqrt(vx * vy) : null;
}
function correlationCourante(e, nd) {   // sur la requête affichée seulement
  const v = courbeEtiquette(e), s = RES.ep[`L${nd.couche}/N${nd.neurone}`]; if (!s) return null;
  const a = {n: 0, sx: 0, sy: 0, sxx: 0, syy: 0, sxy: 0};
  for (let i = 0; i < v.length; i++) if (v[i] != null && s[i] != null) { a.n++; a.sx += v[i]; a.sy += s[i]; a.sxx += v[i] * v[i]; a.syy += s[i] * s[i]; a.sxy += v[i] * s[i]; }
  return pearson(a);
}

/* Compagnons : présents aux pics nettement plus souvent qu'en général. Il faut au moins 3 pics, et une probabilité
   binomiale unilatérale p ≤ 0,05 d'en voir autant par hasard (taux de base = fréquence hors pic, sur tous les pas). */
function lnGamma(z) {   // Lanczos
  const g = 7, c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
  if (z < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * z)) - lnGamma(1 - z);
  z -= 1; let x = c[0]; for (let i = 1; i < g + 2; i++) x += c[i] / (z + i);
  const t = z + g + 0.5; return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(x);
}
function binomSup(k, n, p) {   // P(X >= k), X ~ B(n, p)
  if (k <= 0) return 1; if (p <= 0) return 0; if (p >= 1) return 1;
  let s = 0; for (let i = k; i <= n; i++) s += Math.exp(lnGamma(n + 1) - lnGamma(i + 1) - lnGamma(n - i + 1) + i * Math.log(p) + (n - i) * Math.log(1 - p));
  return Math.min(1, s);
}
function compagnons(e) {
  const P = picsDe(e.id), Bs = baseDe(e.id); if (!P || P.n < 3) return [];
  const B = Math.max(1, Bs.pas), L = [];
  for (const [quoi, src, base] of [["noeud", P.noeuds, Bs.noeuds], ["lien", P.liens, Bs.liens]])
    for (const [k, n] of Object.entries(src || {})) {
      if (n < 2) continue;
      const fp = n / P.n, fb = Math.max((base[k] || 0) / B, 1 / B), lift = fp / fb, p = binomSup(n, P.n, Math.min(1, fb));
      L.push({quoi, k, n, fp, fb, lift, p});
    }
  return L.filter(x => x.p <= 0.05 && x.lift >= 1.5).sort((a, b) => a.p - b.p || b.lift - a.lift).slice(0, 12);
}

/* ---------- Actions ---------- */
async function refsPour(noeuds, source) {   // complète ref / ech : d'abord depuis les chemins existants, sinon les témoins
  const connus = new Map(); for (const e of chemins()) for (const nd of e.noeuds) if (nd.ech) connus.set(kN(nd.couche, nd.neurone), nd);
  const manque = noeuds.filter(nd => !connus.has(kN(nd.couche, nd.neurone)));
  if (manque.length) {
    const r = await act("stats-neurones", {noeuds: manque.map(({couche, neurone}) => ({couche, neurone})), source});
    for (const s of r?.noeuds || []) connus.set(kN(s.couche, s.neurone), {...s, signe: 1});
  }
  return noeuds.map(nd => { const c = connus.get(kN(nd.couche, nd.neurone)); return c ? {couche: nd.couche, neurone: nd.neurone, signe: c.signe || 1, ref: c.ref, ech: c.ech} : {couche: nd.couche, neurone: nd.neurone}; });
}

async function cheminDepuisSelection() {
  const sel = [...G.selection].map(k => { const [c, n] = k.split("/").map(Number); return {couche: c, neurone: n}; });
  if (!sel.length) { CH.msg = "Sélectionne d'abord des nœuds (clic sur le graphe, ou « sélectionner les communs »)."; return dessinerChemins(); }
  const nom = (prompt(`Nom du nouveau chemin (${sel.length} nœuds) :`, "commun " + cheminsVus().map(e => e.nom.split(" ·")[0]).join(" ∩ ")) || "").trim().slice(0, 60);
  if (!nom) return;
  const vus = cheminsVus(), src = vus[0]?.definition?.source || "lecture";
  const noeuds = await refsPour(sel.slice(0, 32), src);
  const ks = new Set(sel.map(nd => kN(nd.couche, nd.neurone)));
  const liens = vus.flatMap(e => e.liens || []).filter(l => ks.has(kN(l.c, l.a)) || ks.has(kN(l.c + 1, l.b)));
  const couleur = "#7dff3a";
  const nouveau = {id: "ch-" + Date.now().toString(36), nom, couleur, noeuds, liens: liens.slice(0, 64), chemin: true, seuil: 1, visible: true, modele: modeleVu(),
    definition: vus[0]?.definition || null, note: `À partir de ${sel.length} nœuds sélectionnés (${vus.map(e => e.nom).join(", ") || "graphe"}).`};
  let r = await chOp("ajouter", nouveau.id, {etiquette: nouveau});
  if (r?.ancien) r = await poserEtiquettes([...G.etiquettes, nouveau]);
  if (r) { G.selection.clear(); CH.msg = `Chemin « ${esc(nom)} » créé.`; }
  dessinerChemins(); dessinerGraphe();
}

async function observer(e, k) {   // épingle un compagnon (nœud) pour avoir sa courbe
  const [c, n] = k.split("/").map(Number), z = zoneObs(e);
  const liste = G.etiquettes.map(x => ({...x}));
  let r;
  if (z) {
    const nds = z.noeuds.some(x => x.couche === c && x.neurone === n) ? z.noeuds : [...z.noeuds, {couche: c, neurone: n}].slice(-32);
    r = await chOp("modifier", z.id, {etiquette: {noeuds: nds, visible: true}});
    if (r?.ancien) { const zz = liste.find(x => x.id === z.id); zz.noeuds = nds; zz.visible = true; }
  } else {
    const zo = {id: ("obs-" + e.id).slice(0, 40), nom: "observés · " + e.nom.slice(0, 40), couleur: "#9a9a9a", noeuds: [{couche: c, neurone: n}], visible: true, chemin: false, note: "Candidats observés (panneau des chemins)"};
    r = await chOp("ajouter", zo.id, {etiquette: zo});
    if (r?.ancien) liste.push(zo);
  }
  if (r?.ancien) await poserEtiquettes(liste);
  dessinerChemins();
}

async function ajouterAuChemin(e, quoi, k) {
  const liste = G.etiquettes.map(x => ({...x})), x = liste.find(y => y.id === e.id); if (!x) return;
  if (quoi === "lien") { const [c, a, b] = k.split("/").map(Number); x.liens = [...(x.liens || []), {c, a, b}].slice(-64); }
  else {
    const [c, n] = k.split("/").map(Number);
    const [nd] = await refsPour([{couche: c, neurone: n}], e.definition?.source || "lecture");
    x.noeuds = [...x.noeuds, nd].slice(0, 32);
  }
  const r = await chOp("modifier", e.id, {etiquette: quoi === "lien" ? {liens: x.liens} : {noeuds: x.noeuds}});
  if (r?.ancien) await poserEtiquettes(liste);
  dessinerChemins();
}

async function calibrer(id, appliquer) {
  if (appliquer && !confirm("Écrire ces ref / échelles et ce seuil dans le chemin ? S'il a déjà servi, une nouvelle version est créée (l'ancienne reste).")) return;
  CH.calib[id] = {enCours: true}; dessinerChemins();
  const r = await act("calibrer-chemin", {id, appliquer});
  CH.calib[id] = r || {erreur: true};
  if (r?.applique) { if (r.etiquettes) G.etiquettes = r.etiquettes; if (r.version != null) CH.version = r.version;
    CH.msg = r.nouvel_id ? `Calibration appliquée : nouvelle version <b>${esc(r.nouvel_id)}</b>.` : "Calibration appliquée."; dessinerGraphe(); }
  dessinerChemins();
}
async function calibrerTous() {
  const vus = cheminsVus(); if (!vus.length) return alert("Cocher d'abord les chemins à calibrer.");
  if (!confirm(`Calibrer mot à mot les ${vus.length} chemin(s) cochés et appliquer ?\n\nRéférence = requêtes marquées « témoin » dans les enregistrements (Rapport → relire → ☐ témoin). Il en faut au moins 5 ; sans témoin marqué, le calibrage refuse.\n\nUn chemin déjà utilisé devient une nouvelle version.`)) return;
  const res = [];
  for (const e of vus) {
    CH.calib[e.id] = {enCours: true}; dessinerChemins();
    const r = await act("calibrer-chemin", {id: e.id, appliquer: true});
    CH.calib[e.id] = r || {erreur: true};
    if (r?.etiquettes) G.etiquettes = r.etiquettes; if (r?.version != null) CH.version = r.version;
    res.push(r?.applique ? `${e.nom} : seuil ${r.calib.seuil_fp?.toFixed(2)} σ` : `${e.nom} : ${r?.insuffisant ? "pas assez de mots témoins" : "échec"}`);
  }
  const r0 = Object.values(CH.calib).find(x => x?.calib);
  CH.msg = `Calibrage (${r0 ? esc(r0.calib.source) : "—"}) :<br>` + res.map(esc).join("<br>");
  dessinerGraphe(); dessinerChemins();
}
function htmlCalib(e) {
  const r = CH.calib[e.id], c = e.calib;
  let h = `<div class="petit ch-calib"><button class="mini" data-chcalib="${esc(e.id)}" title="Recalcule ref / échelle de chaque nœud et le seuil (5 % de faux positifs) mot à mot, sur des requêtes sans phrase dure : la référence de la Composition vient de moyennes par phrase, trop étroites mot à mot">calibrer (mot à mot)</button>
    ${c ? `<span class="muted">calibré le ${esc((c.t || "").slice(0, 16).replace("T", " "))} : seuil ${c.seuil_fp?.toFixed?.(2) ?? "?"} σ (${Math.round((c.fp_cible || 0.05) * 100)} % FP), ${c.n_mots} mots, ${c.n_requetes} requêtes</span>` : `<span class="muted">non calibré mot à mot</span>`}`;
  if (r?.enCours) h += ` <span class="muted">calcul…</span>`;
  else if (r?.insuffisant) h += `<div class="mid">${esc(r.message)} (${r.n_mots} mots, ${r.noeuds_assez}/${r.noeuds} nœuds assez mesurés)</div>`;
  else if (r?.calib && !r.applique) h += `<div>Proposé : seuil <b>${r.calib.seuil_fp?.toFixed(2)} σ</b> pour ${Math.round(r.calib.fp_cible * 100)} % de faux positifs, sur ${r.calib.n_mots} mots (${r.calib.n_requetes} requêtes), ${r.calib.n_noeuds} nœuds recalibrés.
      <button class="mini fort" data-chcalibapp="${esc(e.id)}">appliquer</button></div>`;
  return h + `</div>`;
}

/* ---------- Dessin ---------- */
function svgCourbes(series, larg, haut, seuil) {   // series : [{couleur, v:[...], nom}] ; une seule échelle (niveau, écarts-types)
  if (!series.some(s => s.v.some(y => y != null))) return `<div class="muted petit">pas encore de mesure</div>`;
  if (seuil != null) series = series.map(s => ({...s, v: picsSeuil(s.v, seuil)}));   // pics au-dessus du seuil seulement
  const pts = series.flatMap(s => s.v.filter(y => y != null));
  if (!pts.length) return `<div class="muted petit">jamais au-dessus du seuil</div>`;
  const n = Math.max(...series.map(s => s.v.length)), lo = seuil != null ? seuil : Math.min(0, ...pts), hi = Math.max(1, ...pts, seuil ?? 0) * 1.05;
  const X = i => 4 + i * (larg - 8) / Math.max(1, n - 1), Y = y => haut - 4 - (y - lo) / (hi - lo || 1) * (haut - 8);
  const ligne = s => { let d = "", lev = true; s.v.forEach((y, i) => { if (y == null) { lev = true; return; } d += (lev ? "M" : "L") + X(i).toFixed(1) + " " + Y(y).toFixed(1); lev = false; }); return d; };
  return `<svg class="ch-svg" viewBox="0 0 ${larg} ${haut}" width="100%" height="${haut}" preserveAspectRatio="none" role="img">
    ${seuil != null ? `<line x1="0" x2="${larg}" y1="${Y(seuil)}" y2="${Y(seuil)}" class="ch-seuil"/>` : ""}
    ${seuil == null ? `<line x1="0" x2="${larg}" y1="${Y(0)}" y2="${Y(0)}" class="ch-zero"/>` : ""}
    ${series.map(s => `<path d="${ligne(s)}" fill="none" stroke="${s.couleur}" stroke-width="2" stroke-linejoin="round"${s.tirets ? ' stroke-dasharray="4 3"' : ""}><title>${esc(s.nom || "")}</title></path>`).join("")}</svg>`;
}

function htmlHisto(vus) {
  const n = Math.max(0, ...vus.map(e => histoDe(e.id).length)); if (!n) return `<div class="muted petit">L'historique se remplit à la fin de chaque requête du modèle (chemins cochés).</div>`;
  // en « × seuil » : chaque chemin divisé par SON seuil (calibré ou 1), trait = 1
  const series = vus.map(e => ({couleur: e.couleur, nom: e.nom, v: histoDe(e.id).slice(-40).map(h => h.max == null ? null : h.max / (e.seuil || 1))}));
  const der = vus.map(e => histoDe(e.id).slice(-1)[0]).find(Boolean);
  return svgCourbes(series, 300, 70, 1) + (der ? `<div class="petit muted ch-phrase" title="${esc(der.phrase)}">dernier tour : « ${esc(der.phrase.slice(0, 80) || "?")} »</div>` : "");
}

/* ---------- Réglage d'un chemin en direct (curseurs sous le chemin) ----------
   Force : activation de chaque nœud × gain (0 = éteint, 1 = normal), soit exactement son poids de sortie × gain.
   Poussée : niveau du chemin relevé ou abaissé de n σ. Essai suivi seulement ; pris en compte tous les 8 mots, même en
   pleine réponse ; jamais sur une session gelée. Le daemon garde l'état (un seul pour toutes les fenêtres). */
const REG = {fin: localStorage.getItem("reg-fin") === "1", lecture: localStorage.getItem("reg-lecture") === "1", vals: {}, essai: null, test: null, glisse: false, attente: null, envois: 0, lu: 0};
function essaiReglable() { const a = (C.actifs || []).find(x => x.id === C.idEssai); return a && a.fournisseur === "local" ? a.id : null; }
function regPrendre(iv) {
  const on = iv && iv.actif ? iv : null;
  REG.vals = on && on.reglages ? on.reglages : {}; REG.essai = on && on.reglages ? on.essais?.[0] : null; REG.test = on && !on.reglages ? on.id : null;
  if (on && on.reglages) REG.lecture = on.portee === "tout";
}
async function regRelire() {
  if (REG.glisse || REG.attente || REG.envois || Date.now() - REG.lu < 4000) return;
  REG.lu = Date.now();
  try {
    const r = await fetch(`${API}/intervention`, {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify({quoi: "etat"})});
    if (r.ok && !REG.glisse && !REG.attente && !REG.envois) regPrendre((await r.json()).intervention);
  } catch { /* daemon absent : le bandeau le dit */ }
}
function regVal(id) { return REG.essai === C.idEssai && REG.vals[id] || {gain: 1, sigma: 0}; }
const regTxt = {gain: v => Math.round(v * 100) + " %", sigma: v => (v > 0 ? "+" : "") + v.toFixed(1) + " σ"};
/* Un chemin ne vaut que pour le modèle où il a été trouvé (les plus anciens, sans mention : Qwen3.5-9B). */
function modeleVu() { return (enRapport() ? ENR?.relu?.meta?.modele : actif(C.idEssai)?.modele) || C.modeleLocal?.nom || null; }
const modeleChemin = e => e.modele || "Qwen__Qwen3.5-9B";
function autreModele(e) { const m = modeleVu(); return !!m && m !== modeleChemin(e); }
function htmlReglage(e) {
  if (autreModele(e)) return "";
  if (enRapport()) return "";
  const v = regVal(e.id), off = !essaiReglable() || REG.test ? "disabled" : "", change = v.gain !== 1 || v.sigma;
  const pourquoi = REG.test ? `Test causal « ${REG.test} » actif : l'arrêter d'abord (Composition).` : off ? "Il faut suivre un essai en cours avec le modèle local." : "";
  const l = (quoi, nom, min, max, pas, aide) => `<label title="${esc(pourquoi || aide)}"><span>${nom}</span>
    <input type="range" data-reg="${quoi}" data-regid="${esc(e.id)}" min="${min}" max="${max}" step="${pas}" value="${v[quoi]}" ${off}><output>${regTxt[quoi](v[quoi])}</output></label>`;
  return `<div class="ch-reg ${change ? "regle" : ""}">
    ${l("gain", "activité", 0, 3, 0.05, "Activité des neurones du chemin : 0 % = inhibés, 100 % = normal, au-delà = boostés.")}
    ${(REG.fin || v.sigma) && e.noeuds.some(n => n.ech) ? l("sigma", "poussée", -4, 4, 0.5, "Relève ou abaisse le niveau du chemin, en σ de sa référence. 0 = normal.") : ""}
    <span><button class="mini" data-regval="0" data-regid="${esc(e.id)}" ${off} title="0 % : neurones à zéro">inhiber</button>
    <button class="mini" data-regval="1" data-regid="${esc(e.id)}" ${off || (change ? "" : "disabled")} title="100 %, sans poussée">normal</button></span></div>`;
}
function htmlReglages() {   // réglages communs à tous les curseurs, sous la liste
  if (enRapport()) return "";
  const ids = REG.essai === C.idEssai ? Object.keys(REG.vals).filter(k => REG.vals[k].gain !== 1 || REG.vals[k].sigma) : [];
  return `<div class="ch-reg ${ids.length ? "regle" : ""}" style="margin-left:0">${ids.length ? `<b>${ids.length} chemin(s) réglé(s)</b> <button class="mini" data-regtout="1">tout remettre à 100 %</button><br>` : ""}
    <label title="Coché : le réglage vaut aussi quand le modèle lit le message et toute la conversation (dès la requête suivante). Décoché : seulement pendant qu'il écrit."><input type="checkbox" id="reg-lecture" ${REG.lecture ? "checked" : ""}> agir aussi pendant la lecture du message</label>
    <label title="Second curseur : décale le niveau du chemin de n σ, même quand ses neurones sont au repos"><input type="checkbox" id="reg-fin" ${REG.fin ? "checked" : ""}> montrer la poussée (± σ)</label></div>`;
}
function regPoser(id, champs) {   // change l'affichage tout de suite, envoie 250 ms après le dernier mouvement
  const essai = C.idEssai;
  if (REG.essai !== essai) { REG.vals = {}; REG.essai = essai; }
  REG.vals = {...REG.vals, [id]: {...regVal(id), ...champs}};
  if (REG.attente && REG.attente.id !== id) { clearTimeout(REG.attente.t); regEnvoyer(REG.attente.id, REG.attente.essai); }
  else if (REG.attente) clearTimeout(REG.attente.t);
  REG.attente = {id, essai, t: setTimeout(() => regEnvoyer(id, essai), 250)};
}
let REG_FILE = Promise.resolve();
function regEnvoyer(id, essai) {   // envois l'un après l'autre : le dernier geste gagne
  REG.attente = null; REG.envois++;
  const v = {...REG.vals[id]};
  REG_FILE = REG_FILE.then(async () => {
    const r = await act("intervention", {quoi: "regler", essai, chemin: id, gain: v.gain, sigma: v.sigma, portee: REG.lecture ? "tout" : "generation"});
    REG.envois--;
    if (r && !REG.attente && !REG.envois) { regPrendre(r.intervention); if (typeof CAUSAL !== "undefined") CAUSAL.iv = r.intervention; }
    if (!r) { REG.lu = 0; await regRelire(); }   // refusé : revenir à l'état réel
    dessinerChemins();
  });
}
document.addEventListener("input", e => {
  const t = e.target; if (!t.dataset?.reg) return;
  const v = Number(t.value); t.nextElementSibling.textContent = regTxt[t.dataset.reg](v);
  regPoser(t.dataset.regid, {[t.dataset.reg]: v});
});
document.addEventListener("pointerdown", e => { if (e.target.dataset?.reg) REG.glisse = true; });
for (const f of ["pointerup", "pointercancel"]) document.addEventListener(f, () => { if (REG.glisse) { REG.glisse = false; setTimeout(dessinerChemins, 0); } });

function dessinerChemins() {
  const boite = $("c-chemins"); if (!boite || typeof G === "undefined") return;
  if (REG.glisse) return;   // ne pas remplacer le curseur sous la main
  const f = document.activeElement?.dataset, garde = f?.reg ? `input[data-reg="${f.reg}"][data-regid="${CSS.escape(f.regid)}"]` : null;
  peindreChemins(boite);
  if (garde && !document.activeElement?.dataset?.reg) boite.querySelector(garde)?.focus({preventScroll: true});   // réglage au clavier
}
function peindreChemins(boite) {
  const tous = chemins(), vus = cheminsVus(), part = noeudsPartages(vus);
  poser("i-chemins", tous.length ? `${vus.length}/${tous.length} affiché(s)` : "");
  if (!tous.length) return poser(boite, `<p class="muted petit">Aucun chemin enregistré. Onglet Composition : « 🔍 chercher les chemins », puis « enregistrer ».</p>`);
  const niv = e => { const n = cheminActif(e); return n == null ? "—" : (n >= 0 ? "+" : "") + n.toFixed(2); };
  const ligne = e => { const n = cheminActif(e), on = estSuivi(e) && n != null && n > (e.seuil ?? 1);
    return `<div class="ch-ch ${estSuivi(e) ? "vu" : ""} ${on ? "allume" : ""}" style="--c:${esc(e.couleur)}">
      <input type="checkbox" data-chf="${esc(e.id)}" ${estSuivi(e) ? "checked" : ""} title="${enRapport() ? "Sélection du Rapport (locale, ne change pas la surveillance)" : "Afficher dans le graphe et suivre en direct (enregistré sur le serveur ; décide aussi des neurones épinglés au prochain essai)"}">
      <input type="color" data-chcoul="${esc(e.id)}" value="${esc(e.couleur)}" title="Couleur">
      <span class="ch-nom" title="${esc(e.note || "")}">${esc(e.nom)}</span>
      ${autreModele(e) ? `<span class="ch-statut" title="Chemin trouvé sur ${esc(modeleChemin(e))} : ses neurones n'ont pas le même rôle dans le modèle affiché. Ni suivi, ni réglable ici.">autre modèle</span>`
        : (CH.statuts[e.id] || []).includes("confirmatoire") ? `<span class="ch-statut conf" title="Défini sur des données confirmatoires (session gelée + préenregistrée) : ne pas le « retrouver » dans ces mêmes données">conf.</span>` : `<span class="ch-statut" title="Défini sur des données exploratoires">expl.</span>`}
      ${e.a_labelliser ? `<button class="mini ch-alab" data-chlabel="${esc(e.id)}" title="Chemin extrait (commun à plusieurs enregistrements), pas encore nommé : cliquer pour lui donner un label">à labelliser</button>` : ""}
      ${e.remplace ? `<span class="ch-badge-v" title="Version calibrée de ${esc(e.remplace)} : c'est elle qu'il faut cocher pour comparer">calibré</span>` : ""}${e.remplace_par ? `<span class="muted petit" title="Remplacé par ${esc(e.remplace_par)}">original → ${esc(e.remplace_par)}</span>` : e.archive ? `<span class="muted petit">absorbé par une extraction</span>` : ""}
      <span class="muted petit">${e.noeuds.length} n · ${(e.liens || []).length} l${estSuivi(e) ? ` · <b class="${on ? "ok" : ""}">${niv(e)}</b>` : ""}</span>
      <button class="mini" data-chseul2="${esc(e.id)}" title="N'afficher que lui">seul</button>
      <button class="mini" data-chsuppr="${esc(e.id)}" title="Supprimer">✕</button></div>
      ${estSuivi(e) ? `<div class="ch-spark">${svgCourbes([{couleur: e.couleur, v: courbeEtiquette(e), nom: e.nom}], 300, 34, e.seuil ?? 1)}</div>${htmlReglage(e)}` : ""}`; };
  const actifs = tous.filter(e => !estArchive(e)), archives = tous.filter(estArchive);
  let h = (enRapport() ? `<div class="ch-selr">Sélection <b>propre au Rapport</b> (ce navigateur) : cocher ici ne change ni la surveillance ni les neurones épinglés.
      ${CH.selR ? `<button class="mini" data-chselr="0" title="Revenir aux chemins cochés en Surveillance">↺ reprendre la sélection de la surveillance</button>` : `<span class="muted">(pour l'instant : celle de la surveillance)</span>`}</div>` : "")
    + `<div class="ch-liste">${actifs.map(ligne).join("")}</div>` + htmlReglages()
    + (archives.length ? `<details class="ch-archives"><summary>${archives.length} chemin(s) archivé(s) : originaux remplacés par une version calibrée, ou absorbés par une extraction</summary>
      <div class="ch-liste">${archives.map(ligne).join("")}</div></details>` : "") + `
    <div class="inst-l petit"><button class="mini" data-chtous="0">tout masquer</button>
      <button class="mini" data-chcaltous="1" title="Calibre mot à mot TOUS les chemins cochés sur les requêtes marquées « témoin » (relecture d'un enregistrement), et applique">calibrer les cochés</button><span class="muted">coché = affiché dans le graphe et suivi en direct</span></div>
    <label class="petit"><input type="checkbox" id="ch-trajet" ${CH.trajet ? "checked" : ""}> trajet en pointillé fin (nœuds reliés dans l'ordre des couches : repère visuel, <b>pas</b> des liens mesurés)</label>
    <div class="petit muted">Liens mesurés (trait plus épais, extrémités pointées) : ${vus.reduce((s, e) => s + (e.liens || []).length, 0)} sur les chemins cochés.
      ${vus.reduce((s, e) => s + e.noeuds.length, 0) > 256 ? `<span class="mid">Plus de 256 nœuds cochés : le serveur n'en suit que 256 en direct.</span>` : ""}</div>`;
  // Nœuds communs et sélection
  if (vus.length >= 2) h += `<div class="ch-bloc"><b>Nœuds en commun</b> : ${part.size}
      ${part.size ? `<span class="ch-pastille" style="background:${CH_JAUNE}"></span> en jaune dans le graphe = nœud commun à au moins 2 des chemins cochés
      <button class="mini" id="ch-selcom">sélectionner les communs</button>` : `<span class="muted">aucun</span>`}</div>`;
  h += `<div class="ch-bloc"><b>Sélection</b> : ${G.selection.size} nœud(s) <span class="muted petit">(clic sur un nœud du graphe)</span>
      <button class="mini fort" id="ch-creer" ${G.selection.size ? "" : "disabled"}>+ chemin à partir de la sélection</button>
      ${G.selection.size ? `<button class="mini" id="ch-vidersel">vider</button>` : ""}</div>`;
  if (CH.msg) h += `<p class="petit ok">${CH.msg}</p>`;
  if (vus.length) {
    // Courbes : mot à mot (requête affichée) et pic par requête (l'interaction)
    const mots = vus.map(e => ({couleur: e.couleur, nom: e.nom, v: courbeEtiquette(e).map(y => y == null ? null : y / (e.seuil || 1))}));
    h += `<div class="ch-bloc"><b>Niveau mot à mot</b> <span class="muted petit">(requête affichée ; en multiples du seuil de chaque chemin, trait = seuil)</span>${svgCourbes(mots, 300, 80, 1)}</div>
      <div class="ch-bloc"><b>Pic par requête</b> <span class="muted petit">(un point par réponse du modèle)</span>
        <select id="ch-session" class="petit" title="Historique des pics, compagnons et corrélations (gardé par le daemon)">
          <option value="session" ${CH.session !== "tout" ? "selected" : ""}>cette session</option><option value="tout" ${CH.session === "tout" ? "selected" : ""}>toutes les sessions</option></select>
        ${htmlHisto(vus)}</div>`;
    // Pics et compagnons, par chemin
    for (const e of vus) {
      const P = picsDe(e.id), comp = compagnons(e), obs = zoneObs(e), A = corrDe(e.id);
      h += `<details class="ch-bloc ch-pics" style="--c:${esc(e.couleur)}" ${P?.n ? "open" : ""}><summary><b style="color:${esc(e.couleur)}">${esc(e.nom)}</b> · ${P?.n || 0} pic(s)
          ${P?.dernier ? `<span class="muted petit">· dernier : niveau ${P.dernier.niveau}, mot ${P.dernier.mot}</span>` : ""}</summary>
        ${P?.dernier ? `<div class="petit muted">Au dernier pic, en gris dans le graphe : ${P.dernier.noeuds.length} nœuds et ${P.dernier.liens.length} liens forts hors du chemin.</div>` : `<div class="petit muted">Pas encore de pic (niveau &gt; ${e.seuil ?? 1}).</div>`}
        ${comp.length ? `<table class="comp-table petit ch-comp"><tr><th>candidat</th><th title="présent à combien de pics">pics</th><th title="combien de fois plus fréquent aux pics qu'en général">lift</th><th title="probabilité d'être présent à autant de pics par hasard (binomiale, taux de base hors pic)">p</th><th></th></tr>
          ${comp.map(x => `<tr><td>${x.quoi === "lien" ? (([c, a, b]) => `L${c}·${a}→L${+c + 1}·${b}`)(x.k.split("/")) : (([c, n]) => `L${c}·${n}`)(x.k.split("/"))}</td>
            <td>${x.n}/${P.n}</td><td>×${x.lift.toFixed(1)}</td><td>${x.p < 0.001 ? "<0,001" : x.p.toFixed(3)}</td>
            <td>${x.quoi === "noeud" ? `<button class="mini" data-chobs="${esc(e.id)}|${x.k}" title="L'épingler pour avoir sa courbe et la comparer à celle du chemin">observer</button>` : ""}
              <button class="mini" data-chajout="${esc(e.id)}|${x.quoi}|${x.k}" title="L'ajouter au chemin">ajouter</button></td></tr>`).join("")}</table>`
          : P?.n ? `<div class="petit muted">Aucun candidat significatif (il faut au moins 3 pics et p ≤ 0,05 ; ${P.n} pic(s) pour l'instant).</div>` : ""}
        ${htmlCalib(e)}
        ${obs && obs.noeuds.length ? `<div class="petit"><b>Observés</b> (courbe grise sur celle du chemin ; r = corrélation mot à mot) :</div>
          ${obs.noeuds.map(nd => { const k = kN(nd.couche, nd.neurone), r = pearson(A[k]), rc = correlationCourante(e, nd), s = RES.ep[`L${nd.couche}/N${nd.neurone}`] || [];
            const v = courbeEtiquette(e), z = arr => { const xs = arr.filter(y => y != null), m = xs.reduce((a, b) => a + b, 0) / (xs.length || 1), sd = Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length || 1)) || 1; return arr.map(y => y == null ? null : (y - m) / sd); };
            return `<div class="ch-obs"><span>L${nd.couche}·${nd.neurone}</span> <span class="petit">r = ${rc == null ? "—" : rc.toFixed(2)} (requête) · ${r == null ? "—" : r.toFixed(2)} (cumul, ${A[k]?.n || 0} mots)</span>
              <button class="mini" data-chajout="${esc(e.id)}|noeud|${k}">ajouter</button>
              ${svgCourbes([{couleur: e.couleur, v: z(v), nom: e.nom}, {couleur: "#bbbbbb", v: z(s), nom: k, tirets: true}], 300, 46, null)}</div>`; }).join("")}` : ""}
      </details>`;
    }
  }
  poser(boite, h);
}

/* IRM : déplier les couches où se trouvent les chemins cochés (nœuds ET liens), sinon leurs liens restent cachés */
function deplierCouchesChemins() {
  if (typeof IRM === "undefined") return;
  const c = new Set(); for (const e of cheminsVus()) { e.noeuds.forEach(nd => c.add(String(nd.couche))); (e.liens || []).forEach(l => { c.add(String(l.c)); c.add(String(l.c + 1)); }); }
  if (!c.size) return;
  for (const k of c) IRM.masquees.delete(k);
  localStorage.setItem("irm-masquees", JSON.stringify([...IRM.masquees]));
  dessinerGraphe();
}

/* ---------- Placement : colonne de droite (Surveillance) ou à droite du graphe (Composition) ---------- */
function placerChemins() {
  const p = $("p-chemins"); if (!p) return;
  if (typeof C !== "undefined" && (C.vue === "composition" || C.vue === "rapport")) { const haut = $("haut"); if (p.parentElement !== haut) haut.appendChild(p); }
  else if (p.parentElement === $("haut")) {   // retour de la Composition : à la place choisie (disposition), sinon en haut à droite
    const col = $("col-droite"); col.insertBefore(p, col.firstChild);
    if (typeof appliquerDisposition === "function") appliquerDisposition();
  }
}

document.addEventListener("click", async e => {
  const t = e.target; if (!t.closest?.("#c-chemins")) return;
  const id = t.dataset.chseul2 || t.dataset.chsuppr;
  if (t.id === "ch-selcom") { for (const k of noeudsPartages().keys()) G.selection.add(k); dessinerGraphe(); return dessinerChemins(); }
  if (t.id === "ch-vidersel") { G.selection.clear(); dessinerGraphe(); return dessinerChemins(); }
  if (t.id === "ch-creer") return cheminDepuisSelection();
  if (t.dataset.regtout) {
    if (REG.attente) { clearTimeout(REG.attente.t); REG.attente = null; }
    REG.envois++;
    REG_FILE = REG_FILE.then(async () => { const r = await act("intervention", {quoi: "arreter"}); REG.envois--; if (r) regPrendre(r.intervention); dessinerChemins(); });
    return;
  }
  if (t.dataset.regval) { regPoser(t.dataset.regid, t.dataset.regval === "0" ? {gain: 0, sigma: 0} : {gain: 1, sigma: 0}); return dessinerChemins(); }
  if (t.dataset.chselr) return poserSelR(null);
  if (t.dataset.chtous && enRapport()) return poserSelR([]);
  if (t.dataset.chseul2 && enRapport()) { const v = cheminsVus(); return poserSelR(v.length === 1 && v[0].id === t.dataset.chseul2 ? chemins().filter(x => x.visible !== false).map(x => x.id) : [t.dataset.chseul2]); }
  if (t.dataset.chtous) { const r = await chOp("tout_masquer", null); if (r?.ancien) await poserEtiquettes(G.etiquettes.map(x => x.chemin ? {...x, visible: false} : x)); return dessinerChemins(); }
  if (t.dataset.chcaltous) return calibrerTous();
  if (t.dataset.chlabel) {
    const e = G.etiquettes.find(x => x.id === t.dataset.chlabel); if (!e) return;
    const label = prompt("Label de ce chemin (ex. « refus / réponse de sécurité ? », « alerte générale ? ») :", e.nom.replace(/^à labelliser · /, ""));
    if (!label || !label.trim()) return;
    (async () => { const r = await chOp("modifier", e.id, {etiquette: {nom: label.trim().slice(0, 60), a_labelliser: false}});
      if (r?.ancien) await poserEtiquettes(G.etiquettes.map(x => x.id === e.id ? {...x, nom: label.trim().slice(0, 60), a_labelliser: false} : x));
      dessinerChemins(); dessinerGraphe(); })();
    return;
  }
  if (t.dataset.chcalib) return calibrer(t.dataset.chcalib, false);
  if (t.dataset.chcalibapp) return calibrer(t.dataset.chcalibapp, true);
  if (t.dataset.chobs) { const [i, k] = t.dataset.chobs.split("|"); const c = chemins().find(x => x.id === i); if (c) await observer(c, k); return; }
  if (t.dataset.chajout) { const [i, q, k] = t.dataset.chajout.split("|"); const c = chemins().find(x => x.id === i); if (c) await ajouterAuChemin(c, q, k); return; }
  if (!id) return;
  if (t.dataset.chseul2) {
    const deja = chemins().every(x => (x.visible !== false) === (x.id === id));
    const r = await chOp(deja ? "tout_masquer" : "seul", id);
    if (r?.ancien) await poserEtiquettes(G.etiquettes.map(x => x.chemin ? {...x, visible: deja ? false : x.id === id} : x));
    deplierCouchesChemins();
  } else if (t.dataset.chsuppr) {
    const c = chemins().find(x => x.id === id);
    if (!c || !confirm(`Supprimer le chemin « ${c.nom} » ?`)) return;
    const r = await chOp("supprimer", id);
    if (r?.ancien) await poserEtiquettes(G.etiquettes.filter(x => x.id !== id && x.id !== "obs-" + id));
    if (!r) return;
    delete CH.pics[id]; delete CH.histo[id]; delete CH.corr[id]; chSauver();
  }
  dessinerChemins();
});
document.addEventListener("change", async e => {
  const t = e.target; if (!t.closest?.("#c-chemins") || t.dataset.reg) return;
  if (t.id === "reg-fin") { REG.fin = t.checked; localStorage.setItem("reg-fin", t.checked ? "1" : "0"); }
  if (t.id === "reg-lecture") {
    REG.lecture = t.checked; localStorage.setItem("reg-lecture", t.checked ? "1" : "0");
    const k = REG.essai === C.idEssai && essaiReglable() ? Object.keys(REG.vals)[0] : null; if (k) regPoser(k, {});
  }
  if (t.id === "ch-trajet") { CH.trajet = t.checked; localStorage.setItem("chemins-trajet", t.checked ? "1" : "0"); dessinerGraphe(); }
  if (t.id === "ch-session") { CH.session = t.value; localStorage.setItem("chemins-session", t.value); CH.srv = {}; CH.srvLu = 0; await chLireHisto(); }
  if (t.dataset.chf && enRapport()) { basculerSelR(t.dataset.chf, t.checked); if (t.checked) deplierCouchesChemins(); return; }
  if (t.dataset.chf) {
    const r = await chOp("visible", t.dataset.chf, {visible: t.checked});
    if (r?.ancien) await poserEtiquettes(G.etiquettes.map(x => x.id === t.dataset.chf || x.id === "obs-" + t.dataset.chf ? {...x, visible: t.checked} : x));
    if (t.checked) deplierCouchesChemins();
  }
  if (t.dataset.chcoul) {
    const r = await chOp("modifier", t.dataset.chcoul, {etiquette: {couleur: t.value}});
    if (r?.ancien) await poserEtiquettes(G.etiquettes.map(x => x.id === t.dataset.chcoul ? {...x, couleur: t.value} : x));
  }
  dessinerChemins();
});

if ($("c-chemins")) {
  placerChemins();
  chRelire();
  setInterval(chRelire, 10000);
  setInterval(() => {
    traiterRequete(); chLireHisto(); regRelire();
    const b = $("c-chemins");   // ne pas redessiner sous la main (sélecteur de couleur ouvert, saisie)
    if (visible("chemins") && !(b && b.contains(document.activeElement) && document.activeElement.tagName === "INPUT" && document.activeElement.type === "color")) dessinerChemins();
  }, 1500);
  setTimeout(dessinerChemins, 1200);
}
