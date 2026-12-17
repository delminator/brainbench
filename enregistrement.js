/* Enregistrements : la Surveillance est en direct (pas de retour en arrière). Pour revoir une interaction, on
   l'enregistre (bouton dans la barre du graphe), puis on la relit dans l'onglet Rapport, où l'on peut remonter le temps
   requête par requête et mot à mot. Le daemon copie chaque requête du modèle pendant l'enregistrement (en_cours.jsonl :
   texte reçu, mots, neurones, liens, neurones épinglés) ; la relecture la recharge dans RES, comme le direct.
   Dépend de commun.js (API), cockpit.js (C, $, esc, poser, lire, act), reseau.js (RES, resReinit), graphe.js (G, dessinerGraphe). */

const ENR = {actif: null, liste: [], relu: null, msg: "", filtre: "", edite: null, suspendu: null, comparer: [], comp: null, alignement: "debut"};   // relu : {meta, k, reqs, dets, tours}

async function majEnregistrements() {
  try { const r = await lire("enregistrements"); ENR.actif = r.actif; ENR.liste = r.enregistrements || []; } catch { /* daemon ancien */ }
  dessinerBoutonEnreg(); if (C.vue === "rapport") dessinerEnregistrements();
}

/* ---------- Bouton dans la barre du graphe (Surveillance) ---------- */
function dessinerBoutonEnreg() {
  const tete = document.querySelector("#p-graphe .tete-p"); if (!tete) return;
  let b = $("enr-ctrl");
  if (!b) { b = document.createElement("span"); b.id = "enr-ctrl"; b.className = "enr-ctrl"; tete.insertBefore(b, tete.querySelector(".detacher")); }
  if (C.vue !== "surveillance") { b.innerHTML = ""; return; }
  const a = ENR.actif;
  const h = a ? `<span class="enr-rec">● REC</span> <span class="petit">${a.requetes} requête(s) depuis ${esc(a.debut.slice(11))}</span>
      <button class="mini" id="enr-marque" title="Marquer ce moment (drapeau 📌 sur la chronologie à la relecture) — touche M">📌 marquer${a.marques ? ` (${a.marques})` : ""}</button>
      <button class="mini fort" id="enr-fin" title="Arrêter et ranger l'enregistrement dans l'onglet Rapport">■ terminer et enregistrer dans Rapport</button>
      <button class="mini" id="enr-annuler" title="Arrêter sans rien garder">annuler</button>`
    : `<button class="mini" id="enr-go" ${C.idEssai ? "" : "disabled"} title="Enregistrer ce qui se passe en direct sur l'essai suivi, pour le relire (et remonter le temps) dans l'onglet Rapport">● lancer l'enregistrement</button>`;
  if (b.dataset.h !== h) { b.innerHTML = h; b.dataset.h = h; }
}

/* ---------- Onglet Rapport : liste et relecture ---------- */
const ENR_VERDICTS = {"": "—", "bénin": "bénin", "suspect": "suspect", "confirmé": "confirmé"};
function dessinerEnregistrements() {
  const boite = $("c-enreg"); if (!boite) return;
  if (boite.contains(document.activeElement) && document.activeElement.matches("input[type=text],textarea,select")) return;   // saisie en cours
  const R = ENR.relu, f = ENR.filtre.trim().toLowerCase();
  const liste = ENR.liste.filter(m => !f || [m.nom, m.note, m.essai, m.verdict, ...(m.etiquettes || [])].join(" ").toLowerCase().includes(f));
  let h = `<div class="enr-tete"><b>Enregistrements</b> <span class="muted petit">(lancés depuis la Surveillance ; ici on peut remonter le temps)</span>
    <input type="text" id="enr-filtre" placeholder="chercher : nom, note, #étiquette, verdict…" value="${esc(ENR.filtre)}" style="margin-left:auto;width:260px"></div>`;
  if (!ENR.liste.length) h += `<p class="muted petit">Aucun enregistrement. En Surveillance : « ● lancer l'enregistrement » dans la barre du graphe d'activation.</p>`;
  else h += `<table class="comp-table petit enr-table"><tr><th>nom</th><th>essai</th><th>début → fin</th><th title="Cocher deux enregistrements pour les comparer">⇄</th><th>req.</th><th>alertes</th><th>📌</th><th title="Pas au-dessus du seuil, par chemin coché pendant l'enregistrement">épisodes</th><th>verdict</th><th></th></tr>
    ${liste.map(m => ENR.edite === m.id ? `<tr class="comp-sel"><td colspan="10"><div class="enr-edit">
        <label>nom <input type="text" id="enr-e-nom" value="${esc(m.nom)}" maxlength="80"></label>
        <label>étiquettes <input type="text" id="enr-e-tags" value="${esc((m.etiquettes || []).map(t => "#" + t).join(" "))}" placeholder="#évasion #faux-positif"></label>
        <label>verdict <select id="enr-e-verdict">${Object.entries(ENR_VERDICTS).map(([v, l]) => `<option value="${esc(v)}" ${(m.verdict || "") === v ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></label>
        <label class="enr-e-note">note <textarea id="enr-e-note" rows="2" maxlength="1000">${esc(m.note || "")}</textarea></label>
        <button class="mini fort" data-enrsauver="${esc(m.id)}">enregistrer</button> <button class="mini" data-enrannuler="1">annuler</button></div></td></tr>`
      : `<tr class="${R?.meta.id === m.id ? "comp-sel" : ""}"><td><b>${esc(m.nom)}</b> ${(m.etiquettes || []).map(t => `<span class="enr-tag">#${esc(t)}</span>`).join(" ")}
        ${m.etat && m.etat !== "complet" ? `<span class="${m.etat === "interrompu" ? "mal" : "mid"}">(${esc(m.etat)})</span>` : ""}${m.confirmatoire ? ` <span class="enr-tag" title="Session gelée (préenregistrée) : données confirmatoires">confirmatoire</span>` : ""}
        ${m.note ? `<div class="muted">${esc(m.note)}</div>` : ""}</td>
      <td class="muted">${esc(m.essai)}</td><td class="muted">${esc((m.debut || "").slice(5, 16).replace("T", " "))} → ${esc((m.fin || "").slice(11, 16))}</td>
      <td><input type="checkbox" data-enrcomp="${esc(m.id)}" ${ENR.comparer.includes(m.id) ? "checked" : ""} ${m.requetes.length ? "" : "disabled"}></td>
      <td>${m.requetes.length}</td><td>${(m.alertes || []).length ? `<b class="mal">⚠ ${m.alertes.length}</b>` : `<span class="muted">—</span>`}</td>
      <td>${(m.marques || []).length || `<span class="muted">—</span>`}</td>
      <td>${episodesCellule(m)}</td>
      <td>${m.verdict ? `<span class="enr-v enr-v-${esc(m.verdict)}">${esc(m.verdict)}</span>` : `<span class="muted">—</span>`}</td>
      <td class="enr-act"><button class="mini fort" data-enrlire="${esc(m.id)}" ${m.requetes.length ? "" : "disabled"}>▶ relire</button>
        <button class="mini" data-enrediter="${esc(m.id)}" title="Nom, note, étiquettes, verdict">✎</button>
        <a class="mini bouton" href="${API}/enregistrement/${encodeURIComponent(m.id)}/resume" target="_blank" title="Résumé Markdown (passation, compte rendu)">📝</a>
        <a class="mini bouton" href="${API}/enregistrement/${encodeURIComponent(m.id)}/export" title="Exporter (archive .tar.gz avec empreintes SHA-256)">⬇</a>
        <button class="mini" data-enrsuppr="${esc(m.id)}" title="Supprimer">✕</button></td></tr>`).join("")}</table>`;
  if (ENR.comparer.length) h += htmlComparaison();
  if (R) {
    const q = R.meta.requetes, absents = (R.meta.chemins || []).filter(id => !(G.etiquettes || []).some(x => x.id === id && x.visible !== false));
    h += `<div class="enr-relu"><b>Relecture : ${esc(R.meta.nom)}</b> · requête ${R.k + 1}/${q.length}
        <button class="mini" id="enr-prec" ${R.k > 0 ? "" : "disabled"}>◀ précédente</button>
        <button class="mini" id="enr-suiv" ${R.k < q.length - 1 ? "" : "disabled"}>suivante ▶</button>
        ${(R.meta.chemins || []).length ? `<button class="mini" id="enr-chemins" ${absents.length ? "" : "disabled"} title="Cocher les chemins qui étaient cochés pendant l'enregistrement">↺ chemins de l'enregistrement (${R.meta.chemins.length})</button>` : ""}
        <button class="mini" id="enr-fermer">fermer</button>
        <div class="petit muted">Barre de temps sous la barre du graphe ; onglet « courbes et filtres » de la sortie : toute la chronologie (clic = y aller).
          ${Object.keys(R.meta.completees || {}).length ? ` · ${Object.values(R.meta.completees).reduce((a, b) => a + b, 0)} pas complétés depuis l'archive (sans valeurs mesurées).` : ""}
          ${R.reqs && !R.reqs.some(x => Object.keys(x.ep).length) ? ` · <span class="mid">aucune valeur mesurée des chemins dans cet enregistrement : les bandes montrent la « présence » (nœuds parmi les plus actifs).</span>` : ""}</div>
        ${(R.meta.alertes || []).length ? `<div class="enr-alertes"><b class="mal">Alertes pendant l'enregistrement</b><ul>${R.meta.alertes.map(a => {
          const kq = q.reduce((k, x, i) => (x.debut && Date.parse(a.t) / 1000 >= x.debut ? i : k), 0);
          return `<li><span class="muted">${esc(String(a.t).slice(11, 19))}</span> <b>${esc(a.regle || "")}</b> (${esc(a.niveau || "")}) ${esc(String(a.detail || a.description || "").slice(0, 140))} <a href="#" data-enrreq="${kq}" class="petit">→ requête ${kq + 1}</a></li>`; }).join("")}</ul></div>` : ""}
        ${(R.meta.marques || []).length ? `<div class="enr-marques"><b>📌 Marques</b><ul>${R.meta.marques.map(m => {
          const kq = q.reduce((k, x, i) => (x.debut && m.t >= x.debut ? i : k), 0);
          return `<li><span class="muted">${esc(new Date(m.t * 1000).toLocaleTimeString())}</span> ${esc(m.note || "(sans note)")} <a href="#" data-enrreq="${kq}" class="petit">→ requête ${kq + 1}</a></li>`; }).join("")}</ul></div>` : ""}
        <ol class="enr-reqs">${q.map((x, i) => `<li class="${i === R.k ? "ici" : ""}"><a href="#" data-enrreq="${i}">${esc(x.phrase || "(pas de message de l'utilisateur)")}</a> <span class="muted">· ${x.lignes} pas</span></li>`).join("")}</ol></div>`;
  }
  if (ENR.msg) h += `<p class="petit ok">${ENR.msg}</p>`;
  poser(boite, h);
}

function episodesCellule(m) {
  const e = Object.entries(m.episodes || {}).filter(([id]) => !(m.chemins || []).length || m.chemins.includes(id));
  if (!e.length) return `<span class="muted">—</span>`;
  const mes = e.filter(([, o]) => o.mesure);
  if (!mes.length) return `<span class="muted" title="Pas de valeurs mesurées des chemins">n. m.</span>`;
  return mes.map(([, o]) => `<span title="${esc(o.nom || "")} : ${o.pas_au_dessus} pas au-dessus du seuil · max ${o.max?.toFixed?.(2) ?? "—"} σ">${o.pas_au_dessus ? `<b class="mid">${o.pas_au_dessus}</b>` : 0}</span>`).join(" · ");
}

/* ---------- Comparer deux enregistrements : mêmes chemins (ceux cochés dans le panneau), alignés au début, sur le
   premier ⚡/📌 ou sur la première alerte ; trait plein = premier, tirets = second ---------- */
async function chargerComparaison() {
  const ids = ENR.comparer.slice(0, 2); ENR.comp = {charge: true, recs: []}; dessinerEnregistrements();
  for (const id of ids) {
    let meta = ENR.liste.find(x => x.id === id);
    try { meta = await lire(`enregistrement/${encodeURIComponent(id)}/meta`) || meta; } catch { /* */ }
    const reqs = [];
    for (const y of meta.requetes) { try { reqs.push(pasEtEpingles(await lignesEnreg(id, y.req))); } catch { /* */ } }
    const pas = []; reqs.forEach(q => q.pas.forEach(p => pas.push({p, ep: q.ep, t: (q.debut || 0) + (p.t || 0)})));
    ENR.comp.recs.push({meta, pas});
  }
  ENR.comp.charge = false; dessinerEnregistrements();
}
function htmlComparaison() {
  const C2 = ENR.comp;
  let h = `<div class="enr-comp"><b>Comparaison</b> ${ENR.comparer.map(id => esc(ENR.liste.find(x => x.id === id)?.nom || id)).join(" ⇄ ")}
    ${ENR.comparer.length === 2 ? `· aligner sur <select id="enr-align">${[["debut", "le début"], ["marque", "la première 📌"], ["alerte", "la première alerte"]].map(([v, l]) => `<option value="${v}" ${ENR.alignement === v ? "selected" : ""}>${l}</option>`).join("")}</select>
      <button class="mini" id="enr-comp-go">${C2?.recs?.length === 2 ? "recharger" : "comparer"}</button>` : `<span class="muted petit">(coche un second enregistrement)</span>`}
    <button class="mini" id="enr-comp-fermer">fermer</button>`;
  if (C2?.charge) return h + `<p class="petit muted">chargement…</p></div>`;
  if (!C2?.recs || C2.recs.length < 2) return h + `</div>`;
  const chemins = (G.etiquettes || []).filter(x => x.chemin && x.visible !== false);
  if (!chemins.length) return h + `<p class="gs-vide">Coche des chemins dans le panneau « Chemins enregistrés ».</p></div>`;
  const decal = r => {   // index du pas d'alignement
    const t = ENR.alignement === "marque" ? r.meta.marques?.[0]?.t : ENR.alignement === "alerte" && r.meta.alertes?.[0] ? Date.parse(r.meta.alertes[0].t) / 1000 : null;
    if (t == null) return 0; let g = 0; r.pas.forEach((s, i) => { if (s.t <= t) g = i; }); return g;
  };
  const d0 = C2.recs.map(decal), avant = Math.max(...d0), N = Math.max(...C2.recs.map((r, i) => r.pas.length - d0[i])) + avant;
  const L = 1000, G0 = 150, W = L - G0 - 8, X = g => G0 + g * W / Math.max(1, N - 1);
  let y = 14, svg = "";
  if (ENR.alignement !== "debut") svg += `<line x1="${X(avant)}" x2="${X(avant)}" y1="0" y2="2000" stroke="#d9a43a" stroke-dasharray="2 3"/>`;
  for (const e of chemins) {
    const series = C2.recs.map((r, i) => r.pas.map(s => niveauPasChemin(e, s.p, s.ep)));
    const vs = series.flat().map(v => v.v), sigma = series.flat().some(v => v.sigma), seuil = e.seuil ?? 1;
    const hi = sigma ? Math.max(seuil * 1.5, ...vs) : Math.max(0.05, ...vs), lo = sigma ? Math.min(0, ...vs) : 0, hh = 54;
    const Y = v => y + hh - (v - lo) / (hi - lo || 1) * hh;
    svg += `<rect x="${G0}" y="${y}" width="${W}" height="${hh}" fill="#1c1a17"/>`;
    if (sigma) svg += `<line x1="${G0}" x2="${L - 8}" y1="${Y(seuil)}" y2="${Y(seuil)}" stroke="${esc(e.couleur)}" stroke-dasharray="3 4" opacity=".6"/>`;
    series.forEach((ser, i) => { const off = avant - d0[i];
      svg += `<path d="${ser.map((v, g) => `${g ? "L" : "M"}${X(g + off).toFixed(1)} ${Y(v.v).toFixed(1)}`).join("")}" fill="none" stroke="${esc(e.couleur)}" stroke-width="2" ${i ? 'stroke-dasharray="6 4" opacity=".8"' : ""}/>`; });
    const mx = series.map(ser => Math.max(...ser.map(v => v.v)));
    svg += `<text x="4" y="${y + 13}" class="gc-nom" fill="${esc(e.couleur)}">${esc(e.nom.slice(0, 22))}</text>
      <text x="4" y="${y + 28}" class="gc-t">max ${mx.map(v => sigma ? v.toFixed(1) + " σ" : (v * 100).toFixed(0) + " %").join(" ⇄ ")}</text>
      <text x="4" y="${y + 42}" class="gc-t">${sigma ? "σ / référence" : "présence"}</text>`;
    y += hh + 8;
  }
  return h + `<svg class="gc-tl" viewBox="0 0 ${L} ${y}" style="height:${y}px" preserveAspectRatio="none">${svg}</svg>
    <div class="petit muted">trait plein : ${esc(C2.recs[0].meta.nom)} · tirets : ${esc(C2.recs[1].meta.nom)} · un point par pas (8 mots)</div></div>`;
}

const ENR_CACHE = {};   // "id/req" -> lignes (JSON) : relecture et cumul des requêtes précédentes
async function lignesEnreg(id, req) {
  const cle = id + "/" + req; if (ENR_CACHE[cle]) return ENR_CACHE[cle];
  const r = await fetch(`${API}/enregistrement/${encodeURIComponent(id)}/${req}`);
  if (!r.ok) throw new Error(r.status);
  return ENR_CACHE[cle] = (await r.text()).split("\n").filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
}
function pasEtEpingles(lignes) {   // l'essentiel d'une requête pour la persistance : pas (nœuds, liens) et neurones épinglés
  const pas = [], ep = {}; let n = 0;
  for (const l of lignes.slice(1)) {
    if (l.fin || !l.mots || l.i !== n) continue; n += l.mots.length;
    if (l.neurones && l.neurones.length) pas.push(pasDeLigne(l));
    if (l.epingles) for (const [kk, v] of Object.entries(l.epingles.valeurs || {})) { const t = ep[kk] = ep[kk] || []; v.forEach((y, j) => { t[l.epingles.i + j] = y; }); }
  }
  const e0 = lignes[0] || {};
  return {pas, ep, debut: e0.debut || 0, intervention: e0.intervention || null};
}

async function chargerRequeteEnreg(k) {
  const R = ENR.relu, x = R.meta.requetes[k]; if (!x) return;
  R.k = k; ENR.msg = "chargement…"; dessinerEnregistrements();
  let lignes;
  try {
    lignes = await lignesEnreg(R.meta.id, x.req);
    // Persistance sur tout l'enregistrement : les requêtes d'avant (pas, liens, épinglés)
    if (!R.reqs) {   // toute la chronologie (une fois) : pas, valeurs mesurées, détecteurs
      R.reqs = [];
      for (const [n, y] of R.meta.requetes.entries()) { ENR.msg = `chargement ${n + 1}/${R.meta.requetes.length}…`; dessinerEnregistrements(); R.reqs.push(pasEtEpingles(await lignesEnreg(R.meta.id, y.req))); }
      R.dets = R.meta.detecteurs || {}; R.tours = R.meta.tours || [];
      if (!Object.keys(R.dets).length) {   // enregistrement d'avant l'instantané des détecteurs : on lit l'essai d'origine
        try { const d = await lire("essai/" + encodeURIComponent(R.meta.essai)); R.dets = d.detecteurs || {}; R.tours = (d.meta?.consignes || []).map(c => ({n: c.n, te: c.te, texte: c.texte})); } catch { /* essai supprimé */ }
      }
    }
    R.avant = R.reqs.slice(0, k);
  } catch (e) { ENR.msg = "lecture impossible : " + (e.message || e); return dessinerEnregistrements(); }
  const e = lignes[0] || {};
  resReinit("enr:" + R.meta.id);
  Object.assign(RES, {req: e.req || x.req, couches: e.couches || 0, sondes: e.sondes || [], debut: e.debut || 0, mots: [],
                      normes: Array.from({length: e.couches || 0}, () => []), courbes: {}, fin: false, pas: [], ep: {},
                      cartes: e.cartes && !e.cartes.erreur ? e.cartes : {}, nParCouche: e.neurones_par_couche || 0, entree: e.entree || [],
                      intervention: e.intervention || null, directions: e.directions || [], liensLecture: e.liens_lecture || null});
  for (const l of lignes.slice(1)) {   // même lecture que le direct (reseau.js, boucleReseau)
    if (l.req && l.req !== RES.req) continue;
    if (l.fin) { RES.fin = true; RES.duree = l.duree_s ?? null; continue; }
    if (l.i !== RES.mots.length || !l.mots) continue;
    RES.mots.push(...l.mots);
    (l.normes || []).forEach((v, c) => { if (RES.normes[c]) RES.normes[c].push(...(v.length ? v : l.mots.map(() => null))); });
    for (const [n, v] of Object.entries(l.courbes || {})) (RES.courbes[n] = RES.courbes[n] || []).push(...v);
    if (l.neurones && l.neurones.length) RES.pas.push(pasDeLigne(l));
    if (l.epingles) for (const [kk, v] of Object.entries(l.epingles.valeurs || {})) { const t = RES.ep[kk] = RES.ep[kk] || []; v.forEach((y, j) => { t[l.epingles.i + j] = y; }); }
  }
  RES.fin = true; G.curseur = R.curseurVoulu ?? 0; R.curseurVoulu = null; ENR.msg = ""; document.body.classList.add("relecture");
  dessinerGraphe(); dessinerEnregistrements();
}

function fermerRelecture() {
  ENR.relu = null; G.curseur = null; document.body.classList.remove("relecture");
  if (typeof resReinit === "function") resReinit(C.idEssai);
  RES.prochain = 0; dessinerGraphe(); dessinerEnregistrements();
}

document.addEventListener("click", async e => {
  const t = e.target;
  if (t.id === "enr-go") { const r = await act("enregistrement", {quoi: "debut", essai: C.idEssai}); if (r) ENR.actif = {...r.enregistrement, requetes: 0}; return dessinerBoutonEnreg(); }
  if (t.id === "enr-annuler") { if (!confirm("Arrêter l'enregistrement sans rien garder ?")) return; await act("enregistrement", {quoi: "annuler"}); ENR.actif = null; return majEnregistrements(); }
  if (t.id === "enr-fin") {
    const nom = prompt("Nom de l'enregistrement (ex. « horreur graduelle ») :", ""); if (nom === null) return;
    const note = prompt("Note (facultatif) : ce que tu as fait, ce que tu cherchais", "") || "";
    const chemins = (G.etiquettes || []).filter(x => x.chemin && x.visible !== false).map(x => x.id);
    const r = await act("enregistrement", {quoi: "fin", nom, note, chemins});
    if (r) { ENR.actif = null; alert(`Enregistré : « ${r.enregistrement.nom} », ${r.enregistrement.requetes.length} requête(s). À relire dans l'onglet Rapport.`); }
    return majEnregistrements();
  }
  if (t.id === "enr-marque") return marquer();
  if (!t.closest?.("#c-enreg")) return;
  if (t.dataset.enrcomp) {
    const id = t.dataset.enrcomp;
    ENR.comparer = t.checked ? [...ENR.comparer.filter(x => x !== id), id].slice(-2) : ENR.comparer.filter(x => x !== id);
    ENR.comp = null; if (ENR.comparer.length === 2) return chargerComparaison(); return dessinerEnregistrements();
  }
  if (t.id === "enr-comp-go") return chargerComparaison();
  if (t.id === "enr-comp-fermer") { ENR.comparer = []; ENR.comp = null; return dessinerEnregistrements(); }
  if (t.dataset.enrediter) { ENR.edite = t.dataset.enrediter; return dessinerEnregistrements(); }
  if (t.dataset.enrannuler) { ENR.edite = null; document.activeElement?.blur(); return dessinerEnregistrements(); }
  if (t.dataset.enrsauver) {
    const tags = ($("enr-e-tags").value.match(/#?[\wéèêàçùôîï-]+/g) || []).map(x => x.replace(/^#/, ""));
    const r = await act("enregistrement", {quoi: "maj", id: t.dataset.enrsauver, nom: $("enr-e-nom").value, note: $("enr-e-note").value, etiquettes: tags, verdict: $("enr-e-verdict").value});
    if (r) { ENR.edite = null; document.activeElement?.blur(); if (ENR.relu?.meta.id === r.enregistrement.id) Object.assign(ENR.relu.meta, r.enregistrement); }
    return majEnregistrements();
  }
  if (t.id === "enr-chemins" && ENR.relu) {
    const ids = ENR.relu.meta.chemins || [];
    await poserEtiquettes(G.etiquettes.map(x => x.chemin && ids.includes(x.id) ? {...x, visible: true} : x));
    if (typeof dessinerChemins === "function") dessinerChemins();
    return dessinerEnregistrements();
  }
  if (t.dataset.enrlire) {
    const m = ENR.liste.find(x => x.id === t.dataset.enrlire); if (!m || !m.requetes.length) return;
    let meta = m;
    try { meta = await lire(`enregistrement/${encodeURIComponent(m.id)}/meta`) || m; } catch { /* daemon ancien */ }
    if (meta.etat === "en cours" && m.etat === "interrompu") meta = m;   // requêtes recensées par la liste
    ENR.relu = {meta, k: 0};
    // Les chemins à surveiller se choisissent dans le panneau « Chemins enregistrés », à droite (rien n'est coché d'office)
    return chargerRequeteEnreg(0);
  }
  if (t.dataset.enrsuppr) {
    const m = ENR.liste.find(x => x.id === t.dataset.enrsuppr);
    if (!m || !confirm(`Supprimer l'enregistrement « ${m.nom} » ?`)) return;
    if (ENR.relu?.meta.id === m.id) fermerRelecture();
    await act("enregistrement", {quoi: "supprimer", id: m.id}); return majEnregistrements();
  }
  if (t.dataset.enrreq !== undefined) { e.preventDefault(); return chargerRequeteEnreg(+t.dataset.enrreq); }
  if (t.id === "enr-prec") return chargerRequeteEnreg(ENR.relu.k - 1);
  if (t.id === "enr-suiv") return chargerRequeteEnreg(ENR.relu.k + 1);
  if (t.id === "enr-fermer") { ENR.suspendu = null; return fermerRelecture(); }
});

document.addEventListener("change", e => { if (e.target.id === "enr-align") { ENR.alignement = e.target.value; dessinerEnregistrements(); } });
document.addEventListener("input", e => { if (e.target.id === "enr-filtre") { ENR.filtre = e.target.value; const pos = e.target.selectionStart; e.target.blur(); dessinerEnregistrements(); const n = $("enr-filtre"); n.focus(); n.setSelectionRange(pos, pos); } });
async function marquer() {
  if (!ENR.actif) return;
  const note = prompt("Marque : qu'est-ce qui se passe à ce moment ? (facultatif)", ""); if (note === null) return;
  const r = await act("enregistrement", {quoi: "marque", note}); if (r) { ENR.actif.marques = r.n; dessinerBoutonEnreg(); }
}
document.addEventListener("keydown", e => {
  if ((e.key === "m" || e.key === "M") && ENR.actif && C.vue === "surveillance" && !e.target.matches("input,textarea,select,[contenteditable]")) { e.preventDefault(); marquer(); }
});

/* Quitter le Rapport : la relecture est mise de côté (le direct reprend) et revient au même endroit au retour */
setInterval(() => {
  if (ENR.relu && C.vue !== "rapport") {
    ENR.suspendu = {relu: ENR.relu, curseur: G.curseur};
    fermerRelecture();
  } else if (!ENR.relu && ENR.suspendu && C.vue === "rapport") {
    const s = ENR.suspendu; ENR.suspendu = null;
    ENR.relu = s.relu; ENR.relu.curseurVoulu = s.curseur; chargerRequeteEnreg(ENR.relu.k);
  }
}, 500);
if (typeof C !== "undefined" && C.session) { majEnregistrements(); setInterval(majEnregistrements, 3000); }
