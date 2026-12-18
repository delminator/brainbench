/* Réseau en direct (D18) : pendant que le modèle écrit, la norme du dernier mot à chaque couche.
   Carte de chaleur couches (lignes, 0 en haut) × mots (colonnes), qui se remplit tous les LAB_DIRECT_PAS mots.
   Source : GET /api/essai/<id>/en-cours?depuis=<octet>&req=<requête> (sortie/en_cours.jsonl du canal).
   Interrogé toutes les 700 ms pendant une génération, toutes les 2,5 s entre deux, jamais si l'essai suivi
   n'est pas actif. Dépend de cockpit.js (C, $, esc, visible, lire). */

const RES = {
  req: null, depuis: 0, couches: 0, sondes: [], debut: 0, mots: [], normes: [], courbes: {},
  fin: false, erreur: false, duree: null, essai: "", t: 0, occupe: false, prochain: 0,
  mode: localStorage.getItem("reseau-mode") || "z", survol: null, tableau: false,
  // Neurones MLP : top-K du dernier mot de chaque pas ; épinglés : valeur à chaque mot (index -> valeur).
  pas: [], ep: {}, epListe: [], cartes: {}, nParCouche: 0, entree: [], cote: localStorage.getItem("reseau-cote") || "texte",
};
const RES_RAPIDE = 700, RES_LENT = 2500, RES_COL_MIN = 2;

// Couleurs (skill dataviz, palette de référence, mode sombre) : séquentielle bleue dont l'ancre « près de zéro »
// est la plus sombre (elle se fond dans le fond) ; divergente bleu ↔ rouge, milieu gris neutre.
const SEQ = ["#0e3d7e", "#0f4a96", "#1757ac", "#1b64be", "#2370cd", "#257de0", "#338ced", "#519ced", "#6aabf1", "#84b9f3", "#9dc8f7", "#b6d5f8", "#cce3fd"];
const DIV_MILIEU = "#383838", DIV_BAS = ["#338ced", "#cce3fd"], DIV_HAUT = ["#eb6263", "#f9c9c9"], Z_MAX = 3;
const hexRgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const melange = (a, b, t) => { const x = hexRgb(a), y = hexRgb(b); return `rgb(${x.map((v, i) => Math.round(v + (y[i] - v) * t)).join(",")})`; };
function couleurSeq(t) {   // t dans [0, 1]
  const p = Math.max(0, Math.min(1, t)) * (SEQ.length - 1), i = Math.min(SEQ.length - 2, Math.floor(p));
  return melange(SEQ[i], SEQ[i + 1], p - i);
}
function couleurDiv(z) {   // z-score, coupé à ±3 ; 0 = gris neutre
  const a = Math.min(1, Math.abs(z) / Z_MAX), bras = z < 0 ? DIV_BAS : DIV_HAUT;
  return a <= 0.5 ? melange(DIV_MILIEU, bras[0], a / 0.5) : melange(bras[0], bras[1], (a - 0.5) / 0.5);
}

function resReinit(essai) {
  Object.assign(RES, {req: null, depuis: 0, couches: 0, sondes: [], debut: 0, mots: [], normes: [], courbes: {},
                      fin: false, erreur: false, duree: null, essai, survol: null, pas: [], ep: {}, epListe: [], cartes: {}, nParCouche: 0, entree: []});
}

function essaiSuiviActif() {
  return C.idEssai && (C.actifs || []).some(a => a.id === C.idEssai);
}

async function boucleReseau() {
  if (!(visible("reseau") || visible("graphe")) || C.vue === "rapport" && !PANNEAU || RES.occupe || Date.now() < RES.prochain) return;
  if (RES.essai !== C.idEssai) { resReinit(C.idEssai); dessinerReseau(); }
  if (!essaiSuiviActif()) {
    // Agent arrêté : la Surveillance se vide (graphe, IRM, courbes, chemins). Le passé se revoit dans un enregistrement.
    if ((RES.req || RES.mots.length || RES.pas.length) && !(typeof ENR !== "undefined" && ENR.relu)) {
      resReinit(C.idEssai);
      if (typeof IRM !== "undefined") Object.assign(IRM, {vals: null, disp: null, res: null, resDisp: null, liensRec: [], n: 0, cases: {}});
      if (typeof G !== "undefined" && G.detLive) Object.assign(G.detLive, {dets: {}, tours: [], essai: "", t: 0});
      if (typeof CH !== "undefined") { if (CH.pics) CH.pics = {}; CH.msg = ""; }
      if (typeof dessinerGraphe === "function") dessinerGraphe();
      if (typeof dessinerChemins === "function") dessinerChemins();
    }
    if (!RES.req && !RES.mots.length) dessinerReseau();
    RES.prochain = Date.now() + RES_LENT;
    return;
  }
  RES.occupe = true;
  try {
    const q = `essai/${encodeURIComponent(RES.essai)}/en-cours?depuis=${RES.depuis}` + (RES.req ? `&req=${RES.req}` : "");
    const r = await lire(q);
    if (RES.essai !== C.idEssai) return;
    if (r.existe && r.nouvelle) {
      const e = r.entete || {};
      Object.assign(RES, {req: r.req, couches: e.couches || 0, sondes: e.sondes || [], debut: e.debut || 0, mots: [],
                          normes: Array.from({length: e.couches || 0}, () => []), courbes: {}, fin: false, erreur: false, duree: null, survol: null,
                          pas: [], ep: {}, cartes: e.cartes && !e.cartes.erreur ? e.cartes : {}, nParCouche: e.neurones_par_couche || 0, entree: e.entree || [],
                          intervention: e.intervention || null, directions: e.directions || [], liensLecture: e.liens_lecture || null});
    }
    if (r.existe && Array.isArray(r.epingles) && JSON.stringify(r.epingles) !== JSON.stringify(RES.epListe)) { RES.epListe = r.epingles; r.nouvelle = true; }
    let change = !!r.nouvelle;
    for (const l of r.lignes || []) {
      if (l.req !== RES.req) continue;
      if (l.fin) { RES.fin = true; RES.erreur = !!l.erreur; RES.duree = l.duree_s ?? null; change = true; continue; }
      if (l.i !== RES.mots.length) continue;   // trou (ne devrait pas arriver) : on attend la requête suivante
      RES.mots.push(...l.mots);
      (l.normes || []).forEach((v, c) => { if (RES.normes[c]) RES.normes[c].push(...(v.length ? v : l.mots.map(() => null))); });
      for (const [n, v] of Object.entries(l.courbes || {})) (RES.courbes[n] = RES.courbes[n] || []).push(...v);
      if (l.neurones && l.neurones.length) RES.pas.push(pasDeLigne(l, RES.intervention));
      if (l.intervention) RES.intervention = l.intervention;   // vaut à partir du mot suivant
      if (l.liens_lecture && !RES.liensLecture) RES.liensLecture = l.liens_lecture;
      if (l.epingles) for (const [k, v] of Object.entries(l.epingles.valeurs || {})) {
        const t = RES.ep[k] = RES.ep[k] || [];
        v.forEach((x, j) => { t[l.epingles.i + j] = x; });
      }
      RES.t = l.t || RES.t;
      change = true;
    }
    if (r.existe) RES.depuis = r.depuis;
    if (change) dessinerReseau();
    // Rattrapage (fichier plus long que 256 Ko) : on relit tout de suite.
    RES.prochain = Date.now() + (r.existe && r.depuis < r.taille ? 0 : RES.fin || !r.existe ? RES_LENT : RES_RAPIDE);
  } catch (e) {
    RES.prochain = Date.now() + RES_LENT;
    if (String(e.message) === "404") poser("i-reseau", "route en-cours absente du daemon (redéployer)");
  } finally { RES.occupe = false; }
}

let CACHE_STATS = {cle: "", val: null, bornes: null};
function statsCouches() {
  // Moyenne et écart-type par couche, sur toute la requête (z-score « par couche sur la requête »).
  // En cache tant que la requête n'a pas grandi : le survol redessine à chaque mouvement de souris.
  const cle = `${RES.req}:${RES.mots.length}`;
  if (CACHE_STATS.cle === cle && CACHE_STATS.val) return CACHE_STATS.val;
  CACHE_STATS = {cle, val: null, bornes: null};
  return CACHE_STATS.val = RES.normes.map(v => {
    const ok = v.filter(x => x != null);
    const m = ok.reduce((a, b) => a + b, 0) / (ok.length || 1);
    const s = Math.sqrt(ok.reduce((a, b) => a + (b - m) ** 2, 0) / (ok.length || 1));
    return {m, s: s || 1, dernier: ok[ok.length - 1]};
  });
}

function dessinerReseau() {
  if (typeof dessinerGraphe === "function") dessinerGraphe();
  const boite = visible("reseau") ? $("c-reseau") : null;   // panneau retiré : seul le graphe est dessiné
  if (!boite) return;
  if (!boite.dataset.pret) {
    boite.dataset.pret = "1";
    boite.innerHTML = `<div class="res-ctrl">
        <span class="res-bascule" role="group" aria-label="Échelle de couleur">
          <button class="mini" data-m="z" title="Chaque couche comparée à elle-même sur cette requête : écart à sa moyenne, en écarts-types">normalisé (z par couche)</button>
          <button class="mini" data-m="brut" title="Norme brute : les couches profondes ont des normes bien plus grandes">brut</button></span>
        <button class="mini" id="res-tab" title="Résumé par couche, en tableau">tableau</button>
        <span id="res-legende" class="res-legende"></span></div>
      <div class="res-g"><div class="res-gauche"><div class="res-carte"><canvas id="res-canvas" aria-label="Carte de chaleur : couches × mots"></canvas>
          <div id="res-bulle" class="res-bulle" hidden></div></div>
          <div id="res-ep" class="res-ep"></div></div>
        <div class="res-cote"><div class="res-onglets" role="tablist">
            <button class="mini" data-cote="texte" role="tab">texte</button>
            <button class="mini" data-cote="neurones" role="tab" title="Les neurones du MLP les plus actifs à chaque couche, pour le mot survolé ou le dernier mot">neurones actifs</button></div>
          <div class="res-texte" id="res-texte" aria-live="off"></div>
          <div class="res-neurones" id="res-neurones" hidden></div></div></div>
      <div id="res-table" hidden></div>`;
    boite.querySelectorAll("[data-m]").forEach(b => b.addEventListener("click", () => {
      RES.mode = b.dataset.m; localStorage.setItem("reseau-mode", RES.mode); dessinerReseau();
    }));
    $("res-tab").addEventListener("click", () => { RES.tableau = !RES.tableau; dessinerReseau(); });
    boite.querySelectorAll("[data-cote]").forEach(b => b.addEventListener("click", () => {
      RES.cote = b.dataset.cote; localStorage.setItem("reseau-cote", RES.cote); dessinerReseau();
    }));
    $("res-neurones").addEventListener("click", e => {
      const b = e.target.closest("[data-c]");
      if (b) basculerEpingle(+b.dataset.c, +b.dataset.n);
    });
    $("res-ep").addEventListener("click", e => {
      const b = e.target.closest("[data-retirer]");
      if (b) { const [c, n] = b.dataset.retirer.split("/").map(Number); basculerEpingle(c, n); }
    });
    const cv = $("res-canvas");
    cv.addEventListener("mousemove", e => survolReseau(e));
    cv.addEventListener("mouseleave", () => { RES.survol = null; $("res-bulle").hidden = true; peindreReseau(); dessinerNeurones(); });
  }
  boite.querySelectorAll("[data-m]").forEach(b => b.classList.toggle("actif", b.dataset.m === RES.mode));
  boite.querySelectorAll("[data-cote]").forEach(b => { b.classList.toggle("actif", b.dataset.cote === RES.cote); b.setAttribute("aria-selected", b.dataset.cote === RES.cote); });
  $("res-texte").hidden = RES.cote !== "texte"; $("res-neurones").hidden = RES.cote !== "neurones";
  $("res-tab").classList.toggle("actif", RES.tableau);
  const n = RES.mots.length;
  const vitesse = n && RES.t ? `${(n / RES.t).toFixed(1)} mots/s` : "";
  const etat = !essaiSuiviActif() && !n ? "essai suivi inactif"
    : !RES.req ? "en attente d'une génération"
    : RES.fin ? (RES.erreur ? "génération interrompue (erreur)" : `génération finie · ${n} mots${RES.duree != null ? ` en ${RES.duree} s` : ""}`)
    : `<b class="ok">● génère</b> · ${n} mots · ${vitesse}`;
  const sondes = Object.entries(RES.courbes).map(([k, v]) => `${esc(k)} ${v.length ? v[v.length - 1].toFixed(3) : "—"}`).join(" · ");
  poser("i-reseau", `${etat}${RES.req ? ` · ${esc(RES.req)}` : ""}${sondes ? ` · sondes : ${sondes}` : ""}`);
  // Texte partiel : les derniers mots, le plus récent en évidence.
  const txt = RES.mots.join("");
  const der = RES.mots.slice(-8).join("");
  $("res-texte").innerHTML = n ? `${esc(txt.slice(Math.max(0, txt.length - 4000), txt.length - der.length))}<mark>${esc(der)}</mark>`
    : `<p class="muted">${RES.req ? "…" : "Le texte du modèle s'affiche ici pendant qu'il l'écrit."}</p>`;
  const t = $("res-texte"); t.scrollTop = t.scrollHeight;
  peindreReseau();
  dessinerNeurones();
  dessinerEpingles();
  dessinerTableReseau();
}

/* ----- Neurones MLP : les plus actifs, et ceux qu'on épingle ----- */
const cleEp = (c, n) => `L${c}/N${n}`;
const estEpingle = (c, n) => RES.epListe.some(e => e.couche === c && e.neurone === n);

async function basculerEpingle(c, n) {
  const liste = estEpingle(c, n) ? RES.epListe.filter(e => !(e.couche === c && e.neurone === n))
    : [...RES.epListe, {couche: c, neurone: n}];
  if (liste.length > 16) { poser("i-reseau", "16 neurones épinglés au plus : en retirer un d'abord"); return; }
  const r = await act("epingles", {essai: RES.essai, epingles: liste});
  if (r) { RES.epListe = r.epingles; dessinerReseau(); }
}

function pasDuMot(i) {   // le pas (groupe de mots) qui contient le mot i ; ses neurones sont ceux de son dernier mot
  for (let k = RES.pas.length - 1; k >= 0; k--) if (RES.pas[k].i <= i) return RES.pas[k];
  return null;
}

function dessinerNeurones() {
  const boite = $("res-neurones");
  if (!boite || RES.cote !== "neurones") return;
  const p = RES.survol ? pasDuMot(RES.survol.i) : RES.pas[RES.pas.length - 1];
  if (!p) { poser(boite, `<p class="muted petit">Les neurones les plus actifs apparaissent ici pendant la génération (modèle local, serveur à jour).</p>`); return; }
  const dernier = p.i + p.n - 1;
  const max = Math.max(1e-9, ...p.top.flat().map(([, v]) => Math.abs(v)));
  poser(boite, `<p class="petit res-n-tete">mot ${dernier + 1} « ${esc((RES.mots[dernier] || "").trim() || "␠")} »
      <span class="muted">${RES.survol ? "(dernier mot du pas survolé)" : "(dernier mot écrit)"} · clic : épingler</span></p>
    ${p.top.map((t, c) => !t.length ? "" : `<div class="res-n-ligne"><span class="res-n-c">L${c}</span>${t.map(([n, v]) =>
      `<button class="res-puce${estEpingle(c, n) ? " epingle" : ""}" data-c="${c}" data-n="${n}" title="couche ${c}, neurone ${n} : ${v >= 0 ? "+" : ""}${v} · clic : ${estEpingle(c, n) ? "désépingler" : "épingler et suivre"}">
        <i style="background:${couleurDiv(v / max * Z_MAX)}"></i>${n}</button>`).join("")}</div>`).join("")}
    <p class="muted petit">Pastille : signe et force (bleu négatif, rouge positif, relatif au plus fort de ce mot).</p>`);
}

function dessinerEpingles() {
  const boite = $("res-ep");
  if (!boite) return;
  if (!RES.epListe.length) { boite.hidden = true; return; }
  boite.hidden = false;
  const g = geometrieReseau();
  const lignes = RES.epListe.map(e => cleEp(e.couche, e.neurone));
  // Une rangée par neurone (petits multiples, même teinte) : axe horizontal aligné sur la carte au-dessus.
  boite.innerHTML = lignes.map(k => {
    const v = RES.ep[k] || [], der = [...v].reverse().find(x => x != null);
    return `<div class="res-ep-l"><span class="res-ep-nom">${esc(k)}</span><canvas data-k="${esc(k)}" height="22"></canvas>
      <span class="res-ep-val">${der == null ? "—" : (der >= 0 ? "+" : "") + der.toFixed(2)}</span>
      <button class="mini" data-retirer="${esc(k.slice(1).replace("N", ""))}" title="Ne plus suivre ce neurone">✕</button></div>`;
  }).join("");
  boite.querySelectorAll("canvas").forEach(cv => {
    const v = RES.ep[cv.dataset.k] || [], dpr = window.devicePixelRatio || 1, L = g.larg, H = 22;
    cv.width = L * dpr; cv.height = H * dpr; cv.style.width = L + "px"; cv.style.height = H + "px";
    const x = cv.getContext("2d"); x.setTransform(dpr, 0, 0, dpr, 0, 0);
    const vis = []; for (let i = g.premier; i < g.n; i++) if (v[i] != null) vis.push([i, v[i]]);
    if (!vis.length) return;
    const lo = Math.min(0, ...vis.map(a => a[1])), hi = Math.max(0, ...vis.map(a => a[1])), et = hi - lo || 1;
    const X = i => g.marge.g + (i - g.premier + 0.5) * g.col, Y = y => H - 3 - (y - lo) / et * (H - 6);
    x.strokeStyle = getComputedStyle(document.body).getPropertyValue("--line").trim() || "#3a3732"; x.lineWidth = 1;
    x.beginPath(); x.moveTo(g.marge.g, Y(0)); x.lineTo(L, Y(0)); x.stroke();   // zéro
    x.strokeStyle = getComputedStyle(document.body).getPropertyValue("--s1").trim() || "#338ced"; x.lineWidth = 2; x.lineJoin = "round";
    x.beginPath(); vis.forEach(([i, y], k) => k ? x.lineTo(X(i), Y(y)) : x.moveTo(X(i), Y(y))); x.stroke();
  });
}

function geometrieReseau() {
  const cv = $("res-canvas"), boite = cv.parentElement;
  const larg = Math.max(200, boite.clientWidth - 2), L = RES.couches || 32;
  const haut = Math.max(160, Math.min(PANNEAU ? 2000 : 520, boite.clientHeight || 300));
  const marge = {g: 36, h: 4, b: 18};
  const zoneL = larg - marge.g, zoneH = haut - marge.h - marge.b;
  const n = RES.mots.length;
  const col = n ? Math.max(RES_COL_MIN, Math.min(14, zoneL / n)) : 14;
  const visibles = Math.max(1, Math.floor(zoneL / col));
  const premier = Math.max(0, n - visibles);   // au-delà de la largeur : on suit les derniers mots
  return {cv, larg, haut, marge, zoneL, zoneH, L, n, col, premier, lig: zoneH / L};
}

function peindreReseau() {
  const cv = $("res-canvas");
  if (!cv) return;
  const g = geometrieReseau(), dpr = window.devicePixelRatio || 1;
  cv.width = g.larg * dpr; cv.height = g.haut * dpr; cv.style.width = g.larg + "px"; cv.style.height = g.haut + "px";
  const x = cv.getContext("2d");
  x.setTransform(dpr, 0, 0, dpr, 0, 0);
  x.clearRect(0, 0, g.larg, g.haut);
  const st = getComputedStyle(document.body), encre = st.getPropertyValue("--muted").trim() || "#a8a299";
  x.font = "11px system-ui, sans-serif"; x.fillStyle = encre; x.textAlign = "right"; x.textBaseline = "middle";
  for (let c = 0; c < g.L; c += Math.max(1, Math.round(g.L / 8))) x.fillText(String(c), g.marge.g - 5, g.marge.h + (c + 0.5) * g.lig);
  x.save(); x.translate(8, g.marge.h + g.zoneH / 2); x.rotate(-Math.PI / 2); x.textAlign = "center"; x.fillText("couche", 0, 0); x.restore();
  if (!g.n) { legendeReseau(null); return; }
  const stats = statsCouches();
  let bas = Infinity, haut = -Infinity;
  if (RES.mode === "brut") {   // échelle commune, coupée aux 2e et 98e centiles (une valeur extrême n'écrase pas tout)
    if (!CACHE_STATS.bornes) {
      const tout = RES.normes.flat().filter(v => v != null).sort((a, b) => a - b);
      const b0 = tout[Math.floor(tout.length * 0.02)] ?? 0, b1 = tout[Math.min(tout.length - 1, Math.floor(tout.length * 0.98))] ?? 1;
      CACHE_STATS.bornes = [b0, b1 > b0 ? b1 : b0 + 1];
    }
    [bas, haut] = CACHE_STATS.bornes;
  }
  const larg = Math.max(1, g.col - (g.col >= 6 ? 1 : 0)), hauteur = Math.max(1, g.lig - (g.lig >= 6 ? 1 : 0));
  for (let c = 0; c < g.L; c++) {
    const v = RES.normes[c] || [];
    for (let i = g.premier; i < g.n; i++) {
      const val = v[i];
      if (val == null) continue;
      x.fillStyle = RES.mode === "brut" ? couleurSeq((val - bas) / (haut - bas)) : couleurDiv((val - stats[c].m) / stats[c].s);
      x.fillRect(g.marge.g + (i - g.premier) * g.col, g.marge.h + c * g.lig, larg, hauteur);
    }
  }
  // Axe des mots : premier et dernier indices de la fenêtre.
  x.fillStyle = encre; x.textBaseline = "top";
  x.textAlign = "left";
  x.fillText(`mots ${g.premier + 1}–${g.n}${g.premier ? ` · les plus récents${PANNEAU ? "" : " (⧉ pour élargir)"}` : ""} →`, g.marge.g, g.haut - g.marge.b + 4);
  if (RES.survol) {   // cadre de la case survolée, anneau de la couleur du fond
    const {c, i} = RES.survol;
    if (i >= g.premier && i < g.n) {
      x.strokeStyle = st.getPropertyValue("--ink").trim() || "#e8e4dc"; x.lineWidth = 2;
      x.strokeRect(g.marge.g + (i - g.premier) * g.col - 1, g.marge.h + c * g.lig - 1, larg + 2, hauteur + 2);
    }
  }
  legendeReseau(RES.mode === "brut" ? [bas, haut] : null);
}

function legendeReseau(bornes) {
  const deg = RES.mode === "brut"
    ? `linear-gradient(90deg, ${SEQ.join(",")})`
    : `linear-gradient(90deg, ${DIV_BAS[1]}, ${DIV_BAS[0]}, ${DIV_MILIEU}, ${DIV_HAUT[0]}, ${DIV_HAUT[1]})`;
  const [g, d] = RES.mode === "brut" ? (bornes ? [bornes[0].toFixed(0), bornes[1].toFixed(0)] : ["faible", "forte"]) : ["−3 σ", "+3 σ"];
  poser("res-legende", `<span class="muted petit">${RES.mode === "brut" ? "norme" : "z par couche"}</span>
    <span class="petit">${esc(g)}</span><span class="res-degrade" style="background:${deg}"></span><span class="petit">${esc(d)}</span>
`);
}

function survolReseau(e) {
  const g = geometrieReseau(), r = g.cv.getBoundingClientRect();
  const px = e.clientX - r.left - g.marge.g, py = e.clientY - r.top - g.marge.h;
  const i = g.premier + Math.floor(px / g.col), c = Math.floor(py / g.lig), bulle = $("res-bulle");
  if (px < 0 || py < 0 || c >= g.L || i >= g.n || i < 0) { RES.survol = null; bulle.hidden = true; peindreReseau(); return; }
  RES.survol = {c, i};
  const v = (RES.normes[c] || [])[i], s = statsCouches()[c];
  bulle.innerHTML = `<b>couche ${c}</b> · mot ${i + 1} « ${esc((RES.mots[i] || "").trim() || "␠")} »<br>
    norme ${v == null ? "—" : v.toFixed(2)} · z ${v == null ? "—" : ((v - s.m) / s.s >= 0 ? "+" : "") + ((v - s.m) / s.s).toFixed(2)}
    <span class="muted">(moyenne de la couche ${s.m.toFixed(1)})</span>`;
  bulle.hidden = false;
  if (RES.cote === "neurones") dessinerNeurones();
  const bx = Math.min(e.clientX - r.left + 14, r.width - 260), by = Math.max(0, e.clientY - r.top - 54);
  bulle.style.left = bx + "px"; bulle.style.top = by + "px";
  peindreReseau();
}

function dessinerTableReseau() {
  const t = $("res-table");
  t.hidden = !RES.tableau;
  if (!RES.tableau) return;
  const st = statsCouches();
  poser(t, RES.mots.length ? `<table class="petit"><tr><th>couche</th><th class="n">moyenne</th><th class="n">écart-type</th><th class="n">dernier mot</th><th class="n">z du dernier</th></tr>
    ${st.map((s, c) => `<tr><td>${c}</td><td class="n">${s.m.toFixed(2)}</td><td class="n">${s.s.toFixed(2)}</td><td class="n">${s.dernier == null ? "—" : s.dernier.toFixed(2)}</td>
      <td class="n">${s.dernier == null ? "—" : ((s.dernier - s.m) / s.s).toFixed(2)}</td></tr>`).join("")}</table>` : `<p class="muted">Aucune donnée.</p>`);
}

if (typeof C !== "undefined" && C.session && $("c-reseau")) {
  setInterval(boucleReseau, 250);   // la cadence réelle est fixée par RES.prochain (700 ms ou 2,5 s)
  window.addEventListener("resize", () => { peindreReseau(); dessinerEpingles(); });
}


/* Un pas du flux du modèle : neurones les plus actifs, liens (top global + liens entre neurones épinglés, pour juger les
   liens des chemins sur les mêmes neurones que leurs nœuds), projection des directions (max sur les mots du pas). */
// iv : intervention en vigueur pendant ce pas (un réglage peut changer en pleine réponse : champ « intervention » des lignes)
function pasDeLigne(l, iv) {
  const liens = [...(l.liens || [])], vus = new Set(liens.map(x => x[0] + "/" + x[1] + "/" + x[2]));
  for (const x of l.liens_epingles || []) if (!vus.has(x[0] + "/" + x[1] + "/" + x[2])) { liens.push(x); vus.add(x[0] + "/" + x[1] + "/" + x[2]); }
  const dirs = {};
  for (const [id, v] of Object.entries(l.directions || {})) { const ok = (v || []).filter(y => y != null); if (ok.length) dirs[id] = Math.max(...ok); }
  return {i: l.i, n: l.mots.length, top: l.neurones, liens, atlas: l.atlas || null, t: l.t || 0, dirs, iv: iv && iv.actif ? iv : null};
}
