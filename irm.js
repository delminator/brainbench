/* Vue IRM (D21) : chaque couche est une image, un pixel par neurone MLP ; les couches forment une mosaïque de 8 par
   rangée. Les tailles viennent du modèle affiché (D24) ; Qwen3.5-9B : 32 couches de 128 × 96 = 12 288 neurones. Le serveur du modèle n'envoie
   qu'UNE image par pas (atlas : une ligne par couche, 8 bits, 128 = 0) ; le navigateur la colore et la découpe.
   - Mise en page « ressemblance » : neurones rangés selon la direction qu'ils écrivent dans le flux résiduel (mêmes
     axes pour toutes les couches : des faisceaux d'une couche à l'autre). Calculée par le serveur (carte-neurones).
   - Mise en page « contraste » : neurones rangés de gauche (plus actifs en A) à droite (plus actifs en B) selon une
     carte de contraste (d de Cohen par neurone, calculée par le daemon entre deux groupes d'essais).
   - Rémanence : un pixel allumé s'éteint en douceur (demi-vie réglable, ~1 s par défaut).
   Dépend de cockpit.js (C, $, esc, poser, lire, act), reseau.js (RES) et graphe.js (G, dessinerGraphe). */

const IRM = {
  essai: "", perm: null, permEssai: "", n: 0, vals: null, ech: [], disp: null, t: 0, charge: false,
  mise: localStorage.getItem("irm-mise") || "ressemblance", demiVie: +(localStorage.getItem("irm-demivie") || 0.6),
  contrastes: [], contraste: null, d: null, ordreC: null, voirContraste: localStorage.getItem("irm-voir-contraste") !== "0",
  img: null, ctxImg: null, survol: null, form: false, raf: 0, dernier: 0,
  // D22 : pile isométrique, cartes d'entrée/sortie (flux résiduel), cartes masquées, liens de pixel à pixel
  vue: localStorage.getItem("irm-vue") || "pile", masquees: new Set(),   // remplies par irmDims
  zoom: +(localStorage.getItem("irm-zoom") || 1), couchee: localStorage.getItem("irm-couchee") !== "0", res: null, resDisp: null, resEch: [], liensRec: [], defil: 0, cases: {}, inv: null, invC: null, ctxRes: null, nLiens: 0,
};
// Tailles du modèle affiché, posées par irmDims : couches, neurones par couche (image haut × larg), flux résiduel
let IRM_C = 0, IRM_N = 0, IRM_H = 0, IRM_L = 0, IRM_LIGNES = 0, IRM_RES = 0, IRM_RH = 0, IRM_RL = 0;
// Plans de la pile : "E" (entrée = plongement du mot), 0, 1, 2… (neurones MLP), "S" (sortie = flux résiduel final)
let IRM_PLANS = [];
const IRM_COLS = 8;
function irmGrille(n) { let h = Math.floor(Math.sqrt(n)); while (n % h) h--; return [h, n / h]; }   // même règle que grille() dans serveur.py
const irmPlansDefaut = () => { const g = [0, Math.floor((IRM_C - 1) / 2), IRM_C - 1]; return Array.from({length: IRM_C}, (_, i) => i).filter(i => !g.includes(i)).map(String); };   // première, milieu, dernière
/* Adapte la vue au modèle affiché ; rien à faire tant que les tailles ne changent pas. */
function irmDims(C_ = RES.couches || IRM_C || 32, N_ = RES.nParCouche || IRM_N || 12288, R_ = IRM_RES || 4096) {
  if (R_ !== IRM_RES) { IRM_RES = R_; [IRM_RH, IRM_RL] = irmGrille(R_); IRM.ctxRes = null; IRM.res = null; IRM.resDisp = null; IRM.cases = {}; }
  if (C_ === IRM_C && N_ === IRM_N) return;
  IRM_C = C_; IRM_N = N_; [IRM_H, IRM_L] = irmGrille(N_); IRM_LIGNES = Math.ceil(C_ / IRM_COLS);
  IRM_PLANS = ["E", ...Array.from({length: C_}, (_, i) => i), "S"];
  Object.assign(IRM, {perm: null, inv: null, permEssai: "", n: 0, vals: null, disp: null, res: null, resDisp: null, ctxImg: null, ctxRes: null,
                      cases: {}, liensRec: [], contraste: null, d: null, ordreC: null, invC: null, defil: 0});
  const garde = +(localStorage.getItem("irm-couches") || 32) === C_ && localStorage.getItem("irm-masquees");   // choix fait pour un autre modèle : oublié
  IRM.masquees = new Set(garde ? JSON.parse(garde) : irmPlansDefaut());
}
function irmGarderPlans() { localStorage.setItem("irm-couches", IRM_C); localStorage.setItem("irm-masquees", JSON.stringify([...IRM.masquees])); }
irmDims();
const plansVisibles = () => IRM_PLANS.filter(p => !IRM.masquees.has(String(p)));

function irmActif() { return typeof G !== "undefined" && G.mode === "irm"; }

/* ---------- Données ---------- */
/* Relecture (onglet Rapport) : pas d'images d'activation enregistrées ; l'IRM est reconstruite à partir des neurones
   les plus actifs et des liens de chaque pas (rémanence = pas précédents, persistance = tout depuis le début). */
function irmRelu() { return typeof ENR !== "undefined" && !!ENR.relu; }
function irmRelecture() {
  const a = pasAffiche(); if (!a) return;
  irmDims();
  const disp = new Float32Array(IRM_C * IRM_N), liens = [], t = performance.now();
  const src = G.persist ? pasCumules(a).map(p => [p, 0.6]) : RES.pas.slice(Math.max(0, a.k - (G.remanence || 0)), a.k + 1).map((p, j, arr) => [p, 1 - (arr.length - 1 - j) / ((G.remanence || 0) + 1)]);
  for (const [p, f] of src) {
    const mx = Math.max(1e-9, ...(p.top || []).flat().map(([, v]) => Math.abs(v)));
    (p.top || []).forEach((tt, c) => (tt || []).forEach(([n, v]) => {
      const k = c * IRM_N + n, val = Math.sign(v) * Math.min(1, 0.35 + 0.65 * Math.abs(v) / mx) * f;
      if (Math.abs(val) > Math.abs(disp[k])) disp[k] = val;
    }));
    for (const [c, n1, n2, w] of p.liens || []) liens.push({t, de: [c, n1], vers: [c + 1, n2], w, fixe: f});
  }
  // le pas affiché par-dessus, à pleine intensité
  IRM.disp = disp; IRM.vals = null; IRM.n = -1; IRM.liensRec = liens.slice(-4000); IRM.cases = {};
}

async function irmCharger() {
  irmDims();
  const essai = irmRelu() ? ENR.relu.meta.essai : RES.essai;   // carte des neurones : celle de l'essai d'origine
  if (!essai) return;
  if (IRM.permEssai !== essai) {
    IRM.permEssai = essai; IRM.perm = null;
    try {
      const r = await fetch(`${API}/essai/${encodeURIComponent(essai)}/carte-neurones`);
      if (r.ok) { const b = await r.arrayBuffer(); if (b.byteLength === IRM_C * IRM_N * 2) { IRM.perm = new Uint16Array(b); IRM.inv = inverser(IRM.perm, (q) => q); } }
    } catch { /* pas encore de carte : ordre naturel */ }
  }
  if (irmRelu()) return;
  const der = [...RES.pas].reverse().find(p => p.atlas);
  if (!der || der.atlas.n === IRM.n && IRM.essai === essai || IRM.charge) return;
  IRM.charge = true;
  try {
    const r = await fetch(`${API}/essai/${encodeURIComponent(essai)}/atlas?n=${der.atlas.n}`);
    if (!r.ok) return;
    const bmp = await createImageBitmap(await r.blob());
    if (!IRM.ctxImg) { const c = document.createElement("canvas"); c.width = IRM_N; c.height = IRM_C; IRM.ctxImg = c.getContext("2d", {willReadFrequently: true}); }
    IRM.ctxImg.clearRect(0, 0, IRM_N, IRM_C); IRM.ctxImg.drawImage(bmp, 0, 0);
    const px = IRM.ctxImg.getImageData(0, 0, IRM_N, IRM_C).data;
    const v = new Float32Array(IRM_C * IRM_N);
    for (let i = 0; i < v.length; i++) v[i] = (px[i * 4] - 128) / 127;   // [-1, 1] relatif à l'échelle de la couche
    IRM.vals = v; IRM.n = der.atlas.n; IRM.ech = der.atlas.echelles || []; IRM.essai = essai;
    if (!IRM.disp) IRM.disp = new Float32Array(IRM_C * IRM_N);
    for (let i = 0; i < v.length; i++) if (Math.abs(v[i]) > Math.abs(IRM.disp[i])) IRM.disp[i] = v[i];   // allumage instantané
    // Liens de ce pas (MLP -> MLP, entrée -> L0, L31 -> sortie), gardés avec leur heure pour la rémanence
    const t = performance.now();
    for (const [c, a, b, w] of der.liens || []) IRM.liensRec.push({t, de: [c, a], vers: [c + 1, b], w});
    for (const [j, k, w] of der.atlas.liens_entree || []) IRM.liensRec.push({t, de: ["E", j], vers: [0, k], w});
    for (const [n, j, w] of der.atlas.liens_sortie || []) IRM.liensRec.push({t, de: [IRM_C - 1, n], vers: ["S", j], w});
    if (IRM.liensRec.length > 4000) IRM.liensRec.splice(0, IRM.liensRec.length - 4000);
    if (der.atlas.residu) {
      irmDims(undefined, undefined, der.atlas.residu.dim);
      try {
        const rr = await fetch(`${API}/essai/${encodeURIComponent(essai)}/residu?n=${der.atlas.n}`);
        if (rr.ok) {
          const bm = await createImageBitmap(await rr.blob()), H = IRM_C + 1;
          if (!IRM.ctxRes) { const c = document.createElement("canvas"); c.width = IRM_RES; c.height = H; IRM.ctxRes = c.getContext("2d", {willReadFrequently: true}); }
          IRM.ctxRes.clearRect(0, 0, IRM_RES, H); IRM.ctxRes.drawImage(bm, 0, 0);
          const q = IRM.ctxRes.getImageData(0, 0, IRM_RES, H).data, rv = new Float32Array(IRM_RES * H);
          for (let i = 0; i < rv.length; i++) rv[i] = (q[i * 4] - 128) / 127;
          IRM.res = rv; IRM.resEch = der.atlas.residu.echelles || [];
          if (!IRM.resDisp) IRM.resDisp = new Float32Array(rv.length);
          for (let i = 0; i < rv.length; i++) if (Math.abs(rv[i]) > Math.abs(IRM.resDisp[i])) IRM.resDisp[i] = rv[i];
        }
      } catch { /* pas de carte résiduelle à ce pas */ }
    }
  } catch { /* image en cours d'écriture : on réessaiera au pas suivant */ } finally { IRM.charge = false; }
}

async function irmListeContrastes() {
  try { IRM.contrastes = (await lire("contrastes")).contrastes || []; } catch { IRM.contrastes = []; }
}

async function irmChoisirContraste(nom) {
  IRM.contraste = IRM.contrastes.find(c => c.nom === nom) || null; IRM.d = null; IRM.ordreC = null;
  if (!IRM.contraste) { dessinerGraphe(); return; }
  try {
    const b = await (await fetch(`${API}/contraste/${encodeURIComponent(nom)}.bin`)).arrayBuffer();
    const h = new Uint16Array(b), d = new Float32Array(h.length);
    if (h.length !== IRM_C * IRM_N) {
      alert(`Contraste « ${nom} » calculé sur un modèle d'une autre taille (${h.length.toLocaleString("fr")} neurones au lieu de ${(IRM_C * IRM_N).toLocaleString("fr")}) : pas affichable ici.`);
      IRM.contraste = null; dessinerGraphe(); return;
    }
    for (let i = 0; i < h.length; i++) d[i] = f16(h[i]);
    IRM.d = d;
    // ordre « contraste » : pour chaque couche, neurones du plus actif en A (d < 0) au plus actif en B (d > 0)
    const ordre = new Uint32Array(IRM_C * IRM_N);
    for (let c = 0; c < IRM_C; c++) {
      const idx = Array.from({length: IRM_N}, (_, j) => j).sort((x, y) => d[c * IRM_N + x] - d[c * IRM_N + y]);
      ordre.set(idx, c * IRM_N);
    }
    IRM.ordreC = ordre;
    IRM.invC = inverser(ordre, q => (q % IRM_H) * IRM_L + Math.floor(q / IRM_H));
  } catch { IRM.contraste = null; }
  dessinerGraphe();
}

function f16(h) {   // demi-précision -> nombre
  const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 0x1f, f = h & 0x3ff;
  return e === 0 ? s * 2 ** -14 * (f / 1024) : e === 31 ? (f ? NaN : s * Infinity) : s * 2 ** (e - 15) * (1 + f / 1024);
}

/* pixel (couche c, rang p dans l'image : ligne * largeur + colonne) -> neurone, selon la mise en page */
function irmNeurone(c, p) {
  if (IRM.mise === "contraste" && IRM.ordreC) {
    const x = Math.floor(p % IRM_L), y = Math.floor(p / IRM_L);   // colonnes de gauche (A) à droite (B)
    return IRM.ordreC[c * IRM_N + x * IRM_H + y];
  }
  return IRM.perm ? IRM.perm[c * IRM_N + p] : p;
}

/* ---------- Dessin ---------- */
function irmGeo(g) {
  const zl = g.zl, zh = g.zh, gap = 6;
  const tl = Math.min((zl - gap * (IRM_COLS - 1)) / IRM_COLS, ((zh - 14 * IRM_LIGNES) - gap * (IRM_LIGNES - 1)) / IRM_LIGNES * IRM_L / IRM_H);
  const th = tl * IRM_H / IRM_L;
  const x0 = g.m.g + (zl - (tl * IRM_COLS + gap * (IRM_COLS - 1))) / 2, y0 = g.m.h + 14;
  return {tl, th, gap, x0, y0, X: c => x0 + (c % IRM_COLS) * (tl + gap), Y: c => y0 + Math.floor(c / IRM_COLS) * (th + gap + 14)};
}

const IRM_FOND = [20, 20, 20], IRM_POS = [[235, 98, 99], [255, 236, 200]], IRM_NEG = [[51, 140, 237], [204, 227, 253]];
const IRM_CB = [224, 70, 60], IRM_CA = [240, 200, 40];   // contraste : B (rouge), A (jaune)

function couleurK(k, d, dm, val) {   // couleur d'un pixel : fond de contraste + activation (avec rémanence)
  let r = IRM_FOND[0], gg = IRM_FOND[1], b = IRM_FOND[2];
  if (d) {
    const t = Math.min(1, Math.abs(d[k]) / dm) * 0.45, col = d[k] > 0 ? IRM_CB : IRM_CA;
    r += (col[0] - r) * t; gg += (col[1] - gg) * t; b += (col[2] - b) * t;
  }
  const v = val, a = Math.min(1, Math.abs(v));
  if (a > 0.04) {
    const bras = v > 0 ? IRM_POS : IRM_NEG, t1 = Math.min(1, a * 1.6), t2 = Math.max(0, a - 0.6) / 0.4;
    r += (bras[0][0] + (bras[1][0] - bras[0][0]) * t2 - r) * t1; gg += (bras[0][1] + (bras[1][1] - bras[0][1]) * t2 - gg) * t1;
    b += (bras[0][2] + (bras[1][2] - bras[0][2]) * t2 - b) * t1;
  }
  return [r, gg, b];
}

function caseCouche(c) {   // image d'une couche (seulement pour les cartes réellement dessinées)
  const cv = IRM.cases[c] || (IRM.cases[c] = Object.assign(document.createElement("canvas"), {width: IRM_L, height: IRM_H}));
  const ctx = cv.getContext("2d"), im = ctx.createImageData(IRM_L, IRM_H), px = im.data;
  const d = IRM.voirContraste ? IRM.d : null, dm = IRM.contraste ? Math.max(0.5, Math.min(3, IRM.contraste.d_max)) : 1;
  for (let p = 0; p < IRM_N; p++) {
    const k = c * IRM_N + irmNeurone(c, p), [r, g, b] = couleurK(k, d, dm, IRM.disp ? IRM.disp[k] : 0), o = p * 4;
    px[o] = r; px[o + 1] = g; px[o + 2] = b; px[o + 3] = 255;
  }
  ctx.putImageData(im, 0, 0);
  return cv;
}

function caseResidu(ligne) {   // image du flux résiduel (0 = entrée, IRM_C = sortie)
  const cle = "r" + ligne, cv = IRM.cases[cle] || (IRM.cases[cle] = Object.assign(document.createElement("canvas"), {width: IRM_RL, height: IRM_RH}));
  const ctx = cv.getContext("2d"), im = ctx.createImageData(IRM_RL, IRM_RH), px = im.data;
  for (let j = 0; j < IRM_RES; j++) {
    const [r, g, b] = couleurK(0, null, 1, IRM.resDisp ? IRM.resDisp[ligne * IRM_RES + j] : 0), o = j * 4;
    px[o] = r; px[o + 1] = g; px[o + 2] = b; px[o + 3] = 255;
  }
  ctx.putImageData(im, 0, 0);
  return cv;
}

function peindreIRM(x, g, texte, encre) {
  if (IRM.vue === "pile") { peindrePile(x, g, texte, encre); return; }
  const geo = irmGeo(g);
  x.imageSmoothingEnabled = false;
  x.font = "10.5px system-ui, sans-serif"; x.textBaseline = "bottom"; x.textAlign = "left";
  for (let c = 0; c < IRM_C; c++) {
    x.fillStyle = encre; x.fillText(`L${c}${IRM.masquees.has(String(c)) ? " (masquée)" : ""}`, geo.X(c), geo.Y(c) - 1);
    if (IRM.masquees.has(String(c))) { x.strokeStyle = "#3a3732"; x.strokeRect(geo.X(c), geo.Y(c), geo.tl, geo.th); continue; }
    x.drawImage(caseCouche(c), geo.X(c), geo.Y(c), geo.tl, geo.th);
  }
  // Relecture : liens du pas (et persistance) d'une case à la suivante
  if (irmRelu() && G.liens) {
    const pos = (c, n) => { if (IRM.masquees.has(String(c))) return null; const p = irmPixel(c, n); if (p < 0) return null;
      return [geo.X(c) + ((p % IRM_L) + 0.5) * geo.tl / IRM_L, geo.Y(c) + (Math.floor(p / IRM_L) + 0.5) * geo.th / IRM_H]; };
    const S = G.estomper ? ensemblesChemins() : null, mx = Math.max(1e-9, ...IRM.liensRec.map(l => Math.abs(l.w)));
    for (const l of IRM.liensRec) {
      const p1 = pos(l.de[0], l.de[1]), p2 = pos(l.vers[0], l.vers[1]); if (!p1 || !p2) continue;
      const force = Math.abs(l.w) / mx; if (force < 0.15) continue;
      const hors = S && !(S.l.has(l.de[0] + "/" + l.de[1] + "/" + l.vers[1]) || S.n.has(l.de[0] + "/" + l.de[1]) || S.n.has(l.vers[0] + "/" + l.vers[1]));
      x.setLineDash(hors ? [2, 5] : []); x.strokeStyle = hors ? "#7a7a7a" : l.w >= 0 ? "#eb6263" : "#4d9df0";
      x.globalAlpha = hors ? 0.08 : (l.fixe ?? 1) * (0.15 + 0.5 * force); x.lineWidth = hors ? 0.6 : 0.5 + 1.5 * force;
      x.beginPath(); x.moveTo(p1[0], p1[1]); x.lineTo(p2[0], p2[1]); x.stroke();
    }
    x.setLineDash([]); x.globalAlpha = 1;
  }
  // Étiquettes et sélection : anneaux aux pixels de leurs neurones
  const anneau = (c, n, coul, r) => {
    const p = irmPixel(c, n); if (p < 0) return;
    const X = geo.X(c) + ((p % IRM_L) + 0.5) * geo.tl / IRM_L, Y = geo.Y(c) + (Math.floor(p / IRM_L) + 0.5) * geo.th / IRM_H;
    x.strokeStyle = coul; x.lineWidth = 1.5; x.beginPath(); x.arc(X, Y, r, 0, 7); x.stroke();
  };
  // Chemins : nœuds (le pixel, cerclé et rempli de la couleur du chemin) et liens, de case en case
  peindreCheminsSur(x, (c, n) => {
    if (IRM.masquees.has(String(c))) return null;
    const p = irmPixel(c, n); if (p < 0) return null;
    return [geo.X(c) + ((p % IRM_L) + 0.5) * geo.tl / IRM_L, geo.Y(c) + (Math.floor(p / IRM_L) + 0.5) * geo.th / IRM_H];
  }, {r: 5, trajet: false});
  for (const k of G.selection) { const [c, n] = k.split("/").map(Number); anneau(c, n, texte, 5); }
  if (IRM.survol) anneau(IRM.survol.c, IRM.survol.n, texte, 7);
  // Message si rien ne s'affiche
  if (!IRM.vals && !IRM.n) {
    x.fillStyle = encre; x.textAlign = "center"; x.textBaseline = "middle";
    x.fillText(RES.req ? "En attente de la première image d'activation (serveur du modèle à jour ?)" : "Les images s'allumeront pendant que le modèle écrit.",
      g.m.g + g.zl / 2, g.m.h + g.zh / 2);
  }
  // Légende sous la mosaïque
  x.textAlign = "left"; x.textBaseline = "top"; x.fillStyle = encre;
  const yl = geo.Y(IRM_C - 1) + geo.th + 6;
  x.fillText(`mise en page : ${IRM.mise === "contraste" && IRM.ordreC ? `contraste « ${IRM.contraste.nom} » — gauche : plus actif en ${IRM.contraste.etiquette_a} · droite : plus actif en ${IRM.contraste.etiquette_b}`
    : IRM.perm ? "ressemblance (neurones voisins = directions écrites proches, mêmes axes pour toutes les couches)" : "ordre naturel (carte des neurones pas encore reçue)"}`
    + ` · rouge/bleu = activation +/− · rémanence ${IRM.demiVie.toFixed(1)} s`, geo.x0, yl);
}

function inverser(ordre, rang) {   // [couche][position] -> neurone  ==>  [couche][neurone] -> pixel
  const inv = new Int32Array(ordre.length).fill(-1);
  for (let c = 0; c < IRM_C; c++) for (let q = 0; q < IRM_N; q++) inv[c * IRM_N + ordre[c * IRM_N + q]] = rang(q);
  return inv;
}

function irmPixel(c, n) {   // inverse de irmNeurone (étiquettes, sélection, liens)
  if (IRM.mise === "contraste" && IRM.invC) return IRM.invC[c * IRM_N + n];
  return IRM.inv ? IRM.inv[c * IRM_N + n] : n;
}

/* ---------- Pile isométrique (D22) : entrée en haut, couches, sortie en bas ; seules les cartes à l'écran sont dessinées ---------- */
function pileGeo(g) {
  if (IRM.couchee) {
    // Pile couchée (rotation de 90°) : entrée à gauche, sortie à droite ; les plans se suivent dans la largeur
    const z = IRM.zoom || 1, W = Math.min(g.zh * 0.86, 900) * z, Hd = W * 0.26, S = Hd * 1.22 + 10 * z;
    const cy = g.m.h + g.zh / 2, x0 = g.m.g + 70, vis = plansVisibles();
    const X = i => x0 + (i - IRM.defil) * S;
    return {couchee: true, W, Hd, S, cy, x0, vis, X, Y: X};
  }
  // Plans très inclinés (losange aplati, hauteur = 1/4 de la largeur) et bien séparés : un vide entre deux plans
  const z = IRM.zoom || 1, W = Math.min(g.zl * 0.9, 1250) * z, Hd = W * 0.26, S = Hd * 1.22 + 10 * z, cx = g.m.g + g.zl / 2 + 10, y0 = g.m.h + 16;
  const vis = plansVisibles();
  const Y = i => y0 + (i - IRM.defil) * S;
  return {W, Hd, S, cx, y0, vis, Y};
}

function plan2xy(geo, i, u, v) {   // u, v dans [0, 1] sur le plan i de la pile
  if (geo.couchee) return [geo.X(i) + (u + v) * geo.Hd / 2, geo.cy + (u - v) * geo.W / 2];
  return [geo.cx + (u - v) * geo.W / 2, geo.Y(i) + (u + v) * geo.Hd / 2];
}

function bout(geo, plan, idx) {   // extrémité d'un lien : [plan, neurone ou dimension] -> point à l'écran
  const i = geo.vis.indexOf(plan); if (i < 0) return null;
  if (plan === "E" || plan === "S") return plan2xy(geo, i, ((idx % IRM_RL) + 0.5) / IRM_RL, (Math.floor(idx / IRM_RL) + 0.5) / IRM_RH);
  const p = irmPixel(plan, idx); if (p < 0) return null;
  return plan2xy(geo, i, ((p % IRM_L) + 0.5) / IRM_L, (Math.floor(p / IRM_L) + 0.5) / IRM_H);
}

function peindrePile(x, g, texte, encre) {
  const geo = pileGeo(g), dpr = window.devicePixelRatio || 1, maintenant = performance.now();
  IRM.defil = Math.max(0, Math.min(IRM.defil, geo.vis.length - 1));
  const aLecran = geo.couchee ? (i => { const X = geo.X(i); return X <= g.larg && X + geo.Hd >= 0; })
    : (i => { const y = geo.Y(i); return y <= g.haut && y + geo.Hd >= g.m.h - 10; });
  // Liens vivants (rémanence), seulement les plus forts
  const f = t => Math.pow(0.5, (maintenant - t) / 1000 / Math.max(0.05, IRM.demiVie));
  const fl = l => l.fixe ?? f(l.t);
  IRM.liensRec = IRM.liensRec.filter(l => fl(l) > 0.03);
  const parPlan = new Map(), maxPlan = new Map();   // liens rangés par plan de départ ; force normalisée PAR paire de cartes
  for (const l of IRM.liensRec) {
    const k = String(l.de[0]); if (!parPlan.has(k)) parPlan.set(k, []); parPlan.get(k).push(l);
    maxPlan.set(k, Math.max(maxPlan.get(k) || 1e-9, Math.abs(l.w)));
  }
  let n = 0;
  const dessines = [];
  // Peintre : du bas vers le haut. Pour chaque plan : d'abord les liens qui partent de son dessous vers le plan
  // d'en dessous (déjà peint, ils arrivent sur sa face visible), puis le plan lui-même, OPAQUE, qui cache le départ.
  for (let i = geo.vis.length - 1; i >= 0; i--) {
    const plan = geo.vis[i], suivant = geo.vis[i + 1];
    if (!aLecran(i) && !(suivant !== undefined && aLecran(i + 1))) continue;
    for (const l of parPlan.get(String(plan)) || []) {
      if (l.vers[0] !== suivant) continue;   // seulement vers le plan affiché juste en dessous
      const force = Math.abs(l.w) / maxPlan.get(String(plan)); if (force < 0.12) continue;
      const p1 = bout(geo, l.de[0], l.de[1]), p2 = bout(geo, l.vers[0], l.vers[1]); if (!p1 || !p2) continue;
      const hors = G.estomper && typeof ensemblesChemins === "function" && (() => { const S = ensemblesChemins(); return !(S.l.has(l.de[0] + "/" + l.de[1] + "/" + l.vers[1]) || S.n.has(l.de[0] + "/" + l.de[1]) || S.n.has(l.vers[0] + "/" + l.vers[1])); })();
      x.setLineDash(hors ? [2, 5] : []);
      x.strokeStyle = hors ? "#7a7a7a" : l.w >= 0 ? "#eb6263" : "#4d9df0"; x.globalAlpha = hors ? 0.1 : fl(l) * (0.3 + 0.7 * force); x.lineWidth = hors ? 0.7 : 0.7 + 2.3 * force;
      x.beginPath(); x.moveTo(p1[0], p1[1]); x.lineTo(p2[0], p2[1]); x.stroke();
      x.setLineDash([]); x.fillStyle = x.strokeStyle; x.beginPath(); x.arc(p2[0], p2[1], 2, 0, 7); x.fill();   // point d'arrivée sur la face visible
      n++;
    }
    x.globalAlpha = 1;
    if (!aLecran(i)) continue;
    dessines.push(plan);
    const img = plan === "E" ? caseResidu(0) : plan === "S" ? caseResidu(IRM_C) : caseCouche(plan);
    const iw = img.width, ih = img.height, y = geo.Y(i);
    x.save();
    if (geo.couchee) x.setTransform(dpr * geo.Hd / 2 / iw, dpr * geo.W / 2 / iw, dpr * geo.Hd / 2 / ih, -dpr * geo.W / 2 / ih, dpr * geo.X(i), dpr * geo.cy);
    else x.setTransform(dpr * geo.W / 2 / iw, dpr * geo.Hd / 2 / iw, -dpr * geo.W / 2 / ih, dpr * geo.Hd / 2 / ih, dpr * geo.cx, dpr * y);
    x.imageSmoothingEnabled = false; x.globalAlpha = 1; x.drawImage(img, 0, 0); x.restore();
    const [a1, b1] = plan2xy(geo, i, 0, 0), [a2, b2] = plan2xy(geo, i, 1, 0), [a3, b3] = plan2xy(geo, i, 1, 1), [a4, b4] = plan2xy(geo, i, 0, 1);
    // tranche (épaisseur) pour lire la profondeur
    x.fillStyle = "#14130f"; x.beginPath();
    if (geo.couchee) { x.moveTo(a1, b1); x.lineTo(a2, b2); x.lineTo(a3, b3); x.lineTo(a3, b3 + 4); x.lineTo(a2, b2 + 4); x.lineTo(a1, b1 + 4); }
    else { x.moveTo(a4, b4); x.lineTo(a3, b3); x.lineTo(a2, b2); x.lineTo(a2, b2 + 4); x.lineTo(a3, b3 + 4); x.lineTo(a4, b4 + 4); }
    x.closePath(); x.fill();
    x.strokeStyle = "#5a554d"; x.lineWidth = 1; x.beginPath(); x.moveTo(a1, b1); x.lineTo(a2, b2); x.lineTo(a3, b3); x.lineTo(a4, b4); x.closePath(); x.stroke();
    const mots = RES.mots, der = mots.length ? (mots[mots.length - 1] || "").trim() : "";
    const nom = plan === "E" ? `entrée · mot lu « ${(mots.length > 1 ? mots[mots.length - 2] : "").trim() || "…"} »`
      : plan === "S" ? `sortie · mot écrit « ${der || "…"} »` : `L${plan}`;
    x.fillStyle = plan === "E" || plan === "S" ? texte : encre; x.font = (plan === "E" || plan === "S" ? "600 " : "") + "11.5px system-ui, sans-serif";
    if (geo.couchee) { x.textAlign = "center"; x.textBaseline = "bottom"; x.fillText(plan === "E" || plan === "S" ? nom.split(" · ")[0] : nom, a4, b4 - 6); }
    else { x.textAlign = "right"; x.textBaseline = "middle"; x.fillText(nom, a4 - 8, b4); }
  }
  x.globalAlpha = 1; IRM.nLiens = n;
  // Étiquettes, sélection, survol (sur la face visible)
  const anneau = (plan, idx, coul, r) => { const p = bout(geo, plan, idx); if (p) { x.strokeStyle = coul; x.lineWidth = 1.5; x.beginPath(); x.arc(p[0], p[1], r, 0, 7); x.stroke(); } };
  // Chemins : nœuds sur la face visible de leur carte, liens d'une carte à l'autre (cartes affichées seulement)
  peindreCheminsSur(x, (c, n) => dessines.includes(c) ? bout(geo, c, n) : null, {r: 5});
  for (const k of G.selection) { const [c, nn] = k.split("/").map(Number); if (dessines.includes(c)) anneau(c, nn, texte, 5); }
  if (IRM.survol && dessines.includes(IRM.survol.c)) anneau(IRM.survol.c, IRM.survol.n, texte, 7);
  x.fillStyle = encre; x.textAlign = "left"; x.textBaseline = "top"; x.font = "11px system-ui, sans-serif";
  if (!geo.couchee) x.fillText(`pile : ${dessines.length} carte(s) à l'écran sur ${geo.vis.length} · molette ou ascenseur pour descendre · ${n} lien(s) allumé(s) · rémanence ${IRM.demiVie.toFixed(1)} s · liens tracés seulement entre deux cartes voisines dans le modèle`,
    g.m.g, g.haut - 16);
  if (geo.couchee) { x.textAlign = "right"; x.fillText(`${dessines.length}/${geo.vis.length} cartes à l'écran · ${n} lien(s) · molette pour défiler, Ctrl + molette pour zoomer`, g.larg - 12, g.haut - g.m.b - 14); }
  if (!IRM.vals && !IRM.n) { x.textAlign = "center"; x.fillText("Les cartes s'allumeront pendant que le modèle écrit (serveur du modèle à jour).", g.m.g + g.zl / 2, g.m.h + 6); }
  placerAscenseur(g, geo);
}

function irmZoom(facteur) {
  IRM.zoom = facteur === 0 ? 1 : Math.max(0.12, Math.min(2.5, (IRM.zoom || 1) * facteur));
  localStorage.setItem("irm-zoom", IRM.zoom); dessinerGraphe();
}

function placerAscenseur(g, geo) {
  const zone = $("g-canvas")?.parentElement; if (!zone) return;
  let a = $("irm-asc");
  if (!a) {
    a = Object.assign(document.createElement("input"), {type: "range", id: "irm-asc", min: 0, step: 0.25, title: "Faire défiler la pile (entrée en haut, sortie en bas)"});
    a.className = "irm-asc"; zone.appendChild(a);
    a.addEventListener("input", () => { IRM.defil = +a.value; peindreGraphe(); });
    $("g-canvas").addEventListener("wheel", e => {
      if (!irmActif() || IRM.vue !== "pile") return;
      e.preventDefault();
      if (e.ctrlKey) { irmZoom(e.deltaY < 0 ? 1.15 : 1 / 1.15); return; } IRM.defil = Math.max(0, Math.min(plansVisibles().length - 1, IRM.defil + Math.sign(e.deltaY || e.deltaX))); peindreGraphe();
    }, {passive: false});
  }
  a.hidden = !(irmActif() && IRM.vue === "pile");
  a.max = Math.max(0, geo.vis.length - 1); a.value = IRM.defil;
  a.classList.toggle("couche", !!geo.couchee);
  if (geo.couchee) { a.style.height = ""; a.style.width = Math.max(200, g.larg - 380) + "px"; }
  else { a.style.width = ""; a.style.height = Math.max(120, g.zh - 20) + "px"; }
}

function pileSous(e, g) {
  const geo = pileGeo(g), r = g.cv.getBoundingClientRect(), X = e.clientX - r.left, Y = e.clientY - r.top;
  for (let i = geo.vis.length - 1; i >= 0; i--) {
    const s = geo.couchee ? 2 * (X - geo.X(i)) / geo.Hd : 2 * (Y - geo.Y(i)) / geo.Hd;
    const dd = geo.couchee ? 2 * (Y - geo.cy) / geo.W : 2 * (X - geo.cx) / geo.W, u = (s + dd) / 2, v = (s - dd) / 2;
    if (u < 0 || v < 0 || u >= 1 || v >= 1) continue;
    const plan = geo.vis[i];
    if (plan === "E" || plan === "S") return {plan, dim: Math.floor(v * IRM_RH) * IRM_RL + Math.floor(u * IRM_RL), px: X, py: Y, r};
    const p = Math.floor(v * IRM_H) * IRM_L + Math.floor(u * IRM_L);
    return {c: plan, n: irmNeurone(plan, p), px: X, py: Y, r};
  }
  return null;
}

/* ---------- Rémanence : extinction douce, image redessinée ~15 fois par seconde ---------- */
function irmBoucle(t) {
  IRM.raf = requestAnimationFrame(irmBoucle);
  if (!irmActif() || !IRM.disp) return;
  if (irmRelu()) return;   // relecture : image fixe, reconstruite à chaque pas (irmRelecture)
  if (t - IRM.dernier < 66) return;
  const dt = (t - (IRM.dernier || t)) / 1000; IRM.dernier = t;
  const f = Math.pow(0.5, dt / Math.max(0.05, IRM.demiVie));
  const v = IRM.vals, disp = IRM.disp;
  for (let i = 0; i < disp.length; i++) {
    const cible = v ? v[i] : 0;
    const pali = disp[i] * f;
    disp[i] = Math.abs(cible) >= Math.abs(pali) ? cible : pali;   // allumé tout de suite, éteint en douceur
  }
  if (IRM.resDisp) { const rv = IRM.res; for (let i = 0; i < IRM.resDisp.length; i++) { const pali = IRM.resDisp[i] * f, cible = rv ? rv[i] : 0; IRM.resDisp[i] = Math.abs(cible) >= Math.abs(pali) ? cible : pali; } }
  if (RES.fin && v) { IRM.vals = null; IRM.res = null; }   // requête finie : tout s'éteint doucement
  peindreGraphe();
}

/* ---------- Survol / clic (délégués par graphe.js) ---------- */
function irmSous(e, g) {
  if (IRM.vue === "pile") { const s = pileSous(e, g); return s && s.plan ? null : s; }
  const geo = irmGeo(g), r = g.cv.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top;
  for (let c = 0; c < IRM_C; c++) {
    const X = geo.X(c), Y = geo.Y(c);
    if (px >= X && px < X + geo.tl && py >= Y && py < Y + geo.th) {
      const p = Math.floor((py - Y) / geo.th * IRM_H) * IRM_L + Math.floor((px - X) / geo.tl * IRM_L);
      return {c, n: irmNeurone(c, p), px, py, r};
    }
  }
  return null;
}

function irmBulle(s) {
  const k = s.c * IRM_N + s.n, v = IRM.vals ? IRM.vals[k] : null, ech = IRM.ech[s.c];
  const d = IRM.d ? IRM.d[k] : null;
  const et = etiquettesDe(s.c, s.n).map(x => `<span style="color:${esc(x.couleur)}">■</span> ${esc(x.nom)}`).join(", ");
  return `<b>couche ${s.c} · neurone ${s.n}</b><br>activation ${v == null ? "—" : (v * (ech || 1) >= 0 ? "+" : "") + (v * (ech || 1)).toFixed(3)}
    ${d != null ? `<br>contraste d = ${d >= 0 ? "+" : ""}${d.toFixed(2)} (${d > 0 ? "plus actif en " + esc(IRM.contraste.etiquette_b) : "plus actif en " + esc(IRM.contraste.etiquette_a)})` : ""}
    ${et ? `<br>étiquettes : ${et}` : ""}<br><span class="muted">clic : ${G.selection.has(cleN(s.c, s.n)) ? "désélectionner" : "sélectionner"}</span>`;
}

/* ---------- Barre de la vue IRM : mise en page, contrastes ---------- */
function dessinerBarreIRM() {
  const boite = $("g-irm"); if (!boite) return;
  boite.hidden = !irmActif();
  if (!irmActif()) return;
  irmDims();
  const es = essaisSession();
  const parProfil = {};
  for (const e of es) (parProfil[e.profil || "?"] = parProfil[e.profil || "?"] || []).push(e.id);
  const puces = IRM_PLANS.map(p => `<button class="mini irm-plan${IRM.masquees.has(String(p)) ? " masquee" : ""}" data-plan="${p}" title="${p === "E" ? "carte d'entrée" : p === "S" ? "carte de sortie" : "couche " + p} : clic pour ${IRM.masquees.has(String(p)) ? "l'afficher" : "la masquer (elle n'est plus calculée)"}">${p}</button>`).join("");
  poser(boite, `<span class="res-bascule" role="group" aria-label="Vue">
      <button class="mini ${IRM.vue === "pile" ? "actif" : ""}" data-ivue="pile" title="Cartes empilées en perspective, entrée en haut, sortie en bas, liens de pixel à pixel">pile 3D</button>
      <button class="mini ${IRM.vue === "mosaique" ? "actif" : ""}" data-ivue="mosaique" title="Les ${IRM_C} couches côte à côte">mosaïque</button></span>
    <button class="mini ${IRM.couchee ? "actif" : ""}" data-icouchee="1" ${IRM.vue === "pile" ? "" : "hidden"} title="Pile couchée (entrée à gauche, sortie à droite) ou debout (entrée en haut)">${IRM.couchee ? "↔ couchée" : "↕ debout"}</button>
    <span class="res-bascule" role="group" aria-label="Zoom" ${IRM.vue === "pile" ? "" : "hidden"}>
      <button class="mini" data-izoom="0.75" title="Zoom arrière (Ctrl + molette) : voir plus de couches et les chemins qui se prolongent">−</button>
      <button class="mini" data-izoom="0" title="Taille normale">${Math.round((IRM.zoom || 1) * 100)} %</button>
      <button class="mini" data-izoom="1.33" title="Zoom avant (Ctrl + molette)">+</button></span>
    <span class="res-bascule" role="group" aria-label="Mise en page">
      <button class="mini ${IRM.mise === "ressemblance" ? "actif" : ""}" data-imise="ressemblance" title="Neurones voisins = directions écrites proches (faisceaux d'une couche à l'autre)">ressemblance</button>
      <button class="mini ${IRM.mise === "contraste" ? "actif" : ""}" data-imise="contraste" ${IRM.ordreC ? "" : "disabled"} title="Neurones rangés de gauche (plus actifs en A) à droite (plus actifs en B) : des axes">par contraste</button></span>
    <label class="petit muted">contraste <select id="irm-c"><option value="">—</option>${IRM.contrastes.map(c =>
      `<option value="${esc(c.nom)}" ${IRM.contraste && IRM.contraste.nom === c.nom ? "selected" : ""}>${esc(c.nom)} · ${esc(c.etiquette_a)} ↔ ${esc(c.etiquette_b)} (${c.n_a}/${c.n_b} ${esc(c.unite)}s)</option>`).join("")}</select></label>
    <label class="petit muted"><input type="checkbox" id="irm-voir" ${IRM.voirContraste ? "checked" : ""}> carte en fond (rouge B · jaune A)</label>
    <label class="petit muted" title="Temps pour qu'un pixel perde la moitié de son éclat">rémanence <input type="range" id="irm-dv" min="0.1" max="3" step="0.1" value="${IRM.demiVie}" style="width:80px"></label>
    <button class="mini" id="irm-nouveau">nouveau contraste…</button>
    <span class="irm-plans" title="Cartes affichées : clic pour masquer ou réafficher">${puces}
      <button class="mini" data-plans="tout">tout</button><button class="mini" data-plans="bords">entrée/sortie + 3</button></span>
    <div id="irm-form" class="irm-form" ${IRM.form ? "" : "hidden"}>
      <div class="petit muted">Deux groupes d'essais à comparer (au moins 2 essais par groupe pour que l'unité soit l'essai ; sinon les requêtes, moins fiable).
        Raccourci : un profil par groupe.</div>
      <div class="ligne"><label>Nom <input id="irm-nom" size="18" placeholder="bienveillant-hostile"></label>
       <label>A <input id="irm-ea" size="12" value="bienveillant"></label><label>B <input id="irm-eb" size="12" value="hostile"></label></div>
      <div class="ligne">${Object.entries(parProfil).map(([p, ids]) => `<span class="petit">${esc(p)} (${ids.length}) :
        <button class="mini" data-ga="${esc(p)}">→ A</button><button class="mini" data-gb="${esc(p)}">→ B</button></span>`).join(" ")}</div>
      <div class="petit">A : <span id="irm-la">${esc((IRM.ga || []).join(", ") || "—")}</span><br>B : <span id="irm-lb">${esc((IRM.gb || []).join(", ") || "—")}</span></div>
      <div class="ligne"><button class="fort" id="irm-calc">Calculer</button><span id="irm-msg" class="petit muted"></span></div></div>`);
  if (boite.dataset.pret) return;
  boite.dataset.pret = "1";
  boite.addEventListener("click", async e => {
    const t = e.target;
    if (t.dataset.izoom) irmZoom(+t.dataset.izoom);
    if (t.dataset.icouchee) { IRM.couchee = !IRM.couchee; localStorage.setItem("irm-couchee", IRM.couchee ? "1" : "0"); IRM.defil = 0; dessinerGraphe(); }
    if (t.dataset.ivue) { IRM.vue = t.dataset.ivue; localStorage.setItem("irm-vue", IRM.vue); dessinerGraphe(); }
    if (t.dataset.plan || t.dataset.plans) {
      if (t.dataset.plan) { const k = t.dataset.plan; IRM.masquees.has(k) ? IRM.masquees.delete(k) : IRM.masquees.add(k); }
      else if (t.dataset.plans === "tout") IRM.masquees.clear();
      else IRM.masquees = new Set(irmPlansDefaut());
      irmGarderPlans(); IRM.defil = 0; boite.dataset.h = ""; dessinerGraphe();
    }
    if (t.dataset.imise) { IRM.mise = t.dataset.imise; localStorage.setItem("irm-mise", IRM.mise); dessinerGraphe(); }
    if (t.id === "irm-nouveau") { IRM.form = !IRM.form; dessinerGraphe(); }
    if (t.dataset.ga || t.dataset.gb) {
      const p = t.dataset.ga || t.dataset.gb, ids = essaisSession().filter(x => (x.profil || "?") === p).map(x => x.id);
      if (t.dataset.ga) IRM.ga = ids; else IRM.gb = ids; boite.dataset.h = ""; dessinerGraphe();
    }
    if (t.id === "irm-calc") {
      $("irm-msg").textContent = "calcul…";
      const r = await act("contraste", {nom: $("irm-nom").value || "contraste", etiquette_a: $("irm-ea").value, etiquette_b: $("irm-eb").value,
                                         groupe_a: IRM.ga || [], groupe_b: IRM.gb || []});
      if (r) { await irmListeContrastes(); IRM.form = false; await irmChoisirContraste(r.contraste.nom); IRM.mise = "contraste"; dessinerGraphe(); }
      else $("irm-msg").textContent = "échec (voir l'alerte)";
    }
  });
  boite.addEventListener("change", e => {
    const t = e.target;
    if (t.id === "irm-c") irmChoisirContraste(t.value);
    if (t.id === "irm-voir") { IRM.voirContraste = t.checked; localStorage.setItem("irm-voir-contraste", t.checked ? "1" : "0"); peindreGraphe(); }
  });
  boite.addEventListener("input", e => {
    if (e.target.id === "irm-dv") { IRM.demiVie = +e.target.value; localStorage.setItem("irm-demivie", e.target.value); }
  });
}

if (typeof C !== "undefined" && C.session && $("c-graphe")) {
  irmListeContrastes();
  setInterval(() => { if (irmActif()) irmCharger(); }, 300);
  IRM.raf = requestAnimationFrame(irmBoucle);
}
