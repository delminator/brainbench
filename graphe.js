/* Graphe d'activation (D20) : le réseau vu comme un graphe, au centre du cockpit.
   - Colonnes = les couches (0 à gauche, côté entrée ; la dernière à droite, côté sortie).
   - Nœuds = les neurones MLP les plus actifs de chaque couche, à chaque pas (LAB_DIRECT_PAS mots). Un neurone a
     TOUJOURS la même place (hauteur = son numéro dans la couche) : les cartes de deux agents se superposent.
   - Liens = estimés par les poids (down_proj d'un neurone · up_proj du neurone de la couche suivante, × activation).
     Une estimation, pas une attribution causale (voir DECISIONS.md D20).
   - Rémanence : un nœud allumé pâlit sur quelques pas : on voit combien de temps il reste allumé.
   - Étiquettes : des zones nommées par nous (« politesse ? », « décision de tricher »), un halo de leur couleur, et
     leur courbe mot à mot en bas ; les sondes calibrées (cartes de concepts) s'affichent aussi en surimpression.
   - Mode « chemins communs » : on superpose les nœuds actifs de plusieurs essais (tout l'essai, ou un moment du
     journal de triangulation) et on met en évidence ceux qu'ils partagent.
   Données : RES (reseau.js, même suivi en direct), GET /api/essai/<id>/graphes, /moment, /api/etiquettes. */

const G = {
  mode: "direct", curseur: null, selection: new Set(), survol: null, etiquettes: [], etiqLues: 0,
  cartesVues: new Set(JSON.parse(localStorage.getItem("graphe-cartes") || "[]")),
  remanence: +(localStorage.getItem("graphe-remanence") || 4), liens: localStorage.getItem("graphe-liens") !== "0",
  persist: localStorage.getItem("graphe-persist") === "1", estomper: localStorage.getItem("graphe-estomper") === "1",
  comp: {choix: [], moments: {}, donnees: {}, communs: [], charge: false, msg: ""},
};
const G_SERIES = ["#338ced", "#e76624", "#00a888", "#d28e05"];   // essais comparés (palette de référence, ordre fixe)
// Sondes : teintes distinctes du rouge/bleu des activations (sinon la carte d'un concept se confond avec les neurones négatifs).
const G_SONDES = ["#00a888", "#d28e05", "#c86dd7", "#9bd36b"];
const G_SEUIL_Z = 2;   // seuil des courbes normalisées : un épisode = au moins un mot au-dessus de +2 σ
const cleN = (c, n) => `${c}/${n}`;

async function lireEtiquettes(force) {
  if (!force && Date.now() - G.etiqLues < 15000) return;
  G.etiqLues = Date.now();
  try { G.etiquettes = (await lire("etiquettes")).etiquettes || []; } catch { /* daemon ancien : pas d'étiquettes */ }
}

function pasAffiche() {
  if (!RES.pas.length) return null;
  // Remonter le temps : seulement en relecture d'un enregistrement (onglet Rapport) ; la Surveillance est en direct
  const cur = typeof ENR !== "undefined" && ENR.relu ? G.curseur : null;
  const k = cur == null ? RES.pas.length - 1 : Math.min(cur, RES.pas.length - 1);
  return {k, p: RES.pas[k]};
}

/* ---------- Structure du panneau ---------- */
function preparerGraphe() {
  const boite = $("c-graphe");
  if (!boite || boite.dataset.pret) return !!boite;
  boite.dataset.pret = "1";
  boite.innerHTML = `
   <div class="g-barre">
    <span class="res-bascule" role="group" aria-label="Mode">
     <button class="mini" data-gmode="direct" title="L'essai suivi, pendant que le modèle écrit (ou la dernière requête)">● direct</button>
     <button class="mini" data-gmode="irm" title="Chaque couche = une image, un pixel par neurone ; en pile ou en mosaïque, avec rémanence et cartes de contraste">IRM</button>
     <button class="mini" data-gmode="comparer" title="Superposer plusieurs essais et trouver les nœuds qu'ils partagent">chemins communs</button></span>
    <span id="g-temps" class="g-temps"></span>
    <label class="petit muted" title="Combien de pas un nœud reste visible après s'être allumé (il pâlit)">rémanence
     <input type="range" id="g-rem" min="0" max="12" step="1" style="width:80px"></label>
    <label class="petit muted"><input type="checkbox" id="g-liens"> liens</label>
    <label class="petit muted" title="Tout ce qui s'est activé depuis le début reste affiché (en relecture : depuis le début de l'enregistrement)"><input type="checkbox" id="g-persist"> persistance (cumul)</label>
    <label class="petit muted" title="Ce qui ne touche aucun des chemins cochés devient gris, très pâle, en pointillé : on ne voit que les activations liées aux chemins surveillés"><input type="checkbox" id="g-estomper"> estomper hors chemins</label>
    <span class="g-sep"></span>
    <span id="g-sel" class="petit"></span>
    <button class="mini" id="g-nommer" title="Donner un nom (et une couleur) aux nœuds sélectionnés : une étiquette, suivie mot à mot">nommer la sélection…</button>
    <button class="mini" id="g-actifs" title="Sélectionner les nœuds les plus forts du pas affiché">sélectionner les plus actifs</button>
    <button class="mini" id="g-vider" title="Vider la sélection">vider</button>
   </div>
   <div id="g-defil" class="g-defil" hidden>
    <button class="mini" id="g-lecture" title="Lire / mettre en pause">▶</button>
    <input type="range" id="g-defil-barre" min="0" max="0" step="1" value="0" aria-label="Temps de la requête relue">
    <span id="g-defil-info" class="petit"></span></div>
   <div id="g-irm" class="g-irm" hidden></div>
   <div id="g-etiq" class="g-etiq"></div>
   <div class="g-zone"><canvas id="g-canvas" aria-label="Graphe d'activation : couches de gauche à droite, neurones actifs et liens"></canvas>
    <div id="g-bulle" class="res-bulle" hidden></div>
    <div id="g-sortie" class="g-sortie">
     <div class="g-sortie-tete"><b id="g-sortie-titre">SORTIE</b>
      <span class="res-bascule" role="group" aria-label="Ce que montre la sortie">
       <button class="mini" data-gsortie="reponse" title="La réponse de l'agent et ses appels d'outils (sans le raisonnement)">réponse</button>
       <button class="mini" data-gsortie="tout" title="Raisonnement (pâle, italique) puis réponse">raisonnement + réponse</button>
       <button class="mini" data-gsortie="courbes" title="Courbes des chemins cochés et des sondes, superposées dans le temps (mot à mot)">courbes et filtres</button></span>
      <span id="g-sortie-etat" class="petit muted"></span></div>
     <div id="g-sortie-corps" class="g-sortie-corps"></div></div></div>
   <div class="g-bas"><canvas id="g-courbes" aria-label="Courbes des étiquettes et des sondes, mot à mot"></canvas><div id="g-stats" class="g-stats petit"></div></div>
   <div id="g-comp" class="g-comp" hidden></div>
   <details class="petit muted g-aide"><summary>Lire ce graphe</summary>
    <p>Chaque colonne est une couche ; chaque point, un neurone du MLP, toujours à la même hauteur (son numéro) : deux essais
    se superposent comme deux IRM. Rouge = activation positive, bleu = négative ; la taille suit la force. Les traits relient un
    neurone à un neurone de la couche suivante quand l'écriture du premier nourrit l'entrée du second (estimé d'après les poids,
    pas une preuve causale). Un nœud qui s'éteint pâlit pendant « rémanence » pas : on voit combien de temps il reste allumé.</p>
    <p>Clic sur un nœud : le sélectionner ; « nommer la sélection » en fait une étiquette (zone nommée), avec un halo de sa couleur
    et sa courbe en bas. Les sondes calibrées (cartes de concepts) se cochent dans la barre des étiquettes. Curseur du temps :
    clic ou glisser sur les courbes ; « ● direct » revient au présent.</p></details>`;
  // Relecture (onglet Rapport) : barre de temps et lecture automatique
  $("g-defil-barre").addEventListener("input", e => allerAuPasGlobal(+e.target.value));
  $("g-lecture").addEventListener("click", () => {
    if (G.lecture) { clearInterval(G.lecture); G.lecture = null; $("g-lecture").textContent = "▶"; return; }
    $("g-lecture").textContent = "⏸";
    let occupe = false;
    G.lecture = setInterval(async () => {   // lecture sur tout l'enregistrement, requête après requête
      if (occupe) return;
      const T = chronologie();
      if (!(typeof ENR !== "undefined" && ENR.relu) || T.ici >= T.pas.length - 1) { clearInterval(G.lecture); G.lecture = null; $("g-lecture").textContent = "▶"; return; }
      occupe = true; await allerAuPasGlobal(T.ici + 1); occupe = false;
    }, 180);
  });
  $("g-sortie").addEventListener("change", e => {
    const k = e.target.dataset.gdet; if (k === undefined) return;
    e.target.checked ? G.detsMasques.delete(k) : G.detsMasques.add(k);
    localStorage.setItem("graphe-dets-masques", JSON.stringify([...G.detsMasques])); dessinerGraphe();
  });
  $("g-sortie").addEventListener("click", e => {
    const svg = e.target.closest?.(".gc-tl"); if (!svg) return;
    let g = e.target.dataset?.gg;
    if (g === undefined) { const r = svg.getBoundingClientRect(), T = chronologie(), N = T.pas.length, xv = (e.clientX - r.left) / r.width * 1000;
      g = Math.round((xv - 150) / Math.max(1, (1000 - 158) / Math.max(1, N - 1))); }
    allerAuPasGlobal(Math.max(0, +g));
  });
  boite.querySelectorAll("[data-gsortie]").forEach(b => b.addEventListener("click", () => {
    G.sortie = b.dataset.gsortie; localStorage.setItem("graphe-sortie", G.sortie); dessinerGraphe();
  }));
  boite.querySelectorAll("[data-gmode]").forEach(b => b.addEventListener("click", () => {
    G.mode = b.dataset.gmode; if (G.mode === "comparer") preparerComparaison(); if (G.mode === "irm" && typeof irmCharger === "function") irmCharger(); dessinerGraphe();
  }));
  const rem = $("g-rem"); rem.value = G.remanence;
  rem.addEventListener("input", () => { G.remanence = +rem.value; localStorage.setItem("graphe-remanence", rem.value); peindreGraphe(); });
  const li = $("g-liens"); li.checked = G.liens;
  li.addEventListener("change", () => { G.liens = li.checked; localStorage.setItem("graphe-liens", li.checked ? "1" : "0"); peindreGraphe(); });
  for (const [id, cle] of [["g-persist", "persist"], ["g-estomper", "estomper"]]) {
    const cb = $(id); cb.checked = G[cle];
    cb.addEventListener("change", () => { G[cle] = cb.checked; localStorage.setItem("graphe-" + cle, cb.checked ? "1" : "0"); dessinerGraphe(); });
  }
  $("g-vider").addEventListener("click", () => { G.selection.clear(); dessinerGraphe(); });
  $("g-actifs").addEventListener("click", () => {
    const a = pasAffiche(); if (!a) return;
    const tous = a.p.top.flatMap((t, c) => t.map(([n, v]) => [c, n, Math.abs(v)])).sort((x, y) => y[2] - x[2]).slice(0, 12);
    tous.forEach(([c, n]) => G.selection.add(cleN(c, n))); dessinerGraphe();
  });
  $("g-nommer").addEventListener("click", nommerSelection);
  $("g-etiq").addEventListener("click", clicEtiquettes);
  $("g-etiq").addEventListener("change", e => {   // couleur d'un chemin
    const id = e.target.dataset.couleur; if (!id) return;
    const liste = G.etiquettes.map(x => x.id === id ? {...x, couleur: e.target.value} : x); poserEtiquettes(liste);
  });
  $("g-etiq").addEventListener("toggle", e => { if (e.target.classList?.contains("g-chemins")) G.cheminsOuvert = e.target.open; }, true);
  const cv = $("g-canvas");
  cv.addEventListener("mousemove", survolGraphe);
  cv.addEventListener("mouseleave", () => { G.survol = null; $("g-bulle").hidden = true; peindreGraphe(); });
  cv.addEventListener("click", clicGraphe);
  const cc = $("g-courbes");
  let glisse = false;
  const placer = e => {
    const g = geoCourbes(), r = cc.getBoundingClientRect();
    const i = Math.floor((e.clientX - r.left - g.mg) / g.col) + g.premier;
    if (i < 0 || !RES.pas.length || !(typeof ENR !== "undefined" && ENR.relu)) return;
    let k = RES.pas.findIndex(p => p.i + p.n > i); if (k < 0) k = RES.pas.length - 1;
    G.curseur = k === RES.pas.length - 1 && RES.fin === false ? null : k; dessinerGraphe();
  };
  cc.addEventListener("mousedown", e => { glisse = true; placer(e); });
  window.addEventListener("mouseup", () => { glisse = false; });
  cc.addEventListener("mousemove", e => { if (glisse) placer(e); });
  return true;
}

/* ---------- Dessin ---------- */
function dessinerGraphe() {
  if (!preparerGraphe()) return;
  lireEtiquettes();
  const boite = $("c-graphe");
  boite.querySelectorAll("[data-gmode]").forEach(b => b.classList.toggle("actif", b.dataset.gmode === G.mode));
  boite.querySelectorAll("[data-gsortie]").forEach(b => b.classList.toggle("actif", b.dataset.gsortie === (G.sortie || "reponse")));
  $("g-comp").hidden = G.mode !== "comparer";
  const reluIrm = typeof ENR !== "undefined" && ENR.relu && G.mode === "irm";
  $("g-rem").parentElement.hidden = G.mode === "irm" && !reluIrm; $("g-liens").parentElement.hidden = G.mode === "irm" && !reluIrm;
  if (reluIrm && typeof irmRelecture === "function") { if (IRM.permEssai !== ENR.relu.meta.essai) irmCharger(); irmRelecture(); }
  boite.querySelector(".g-bas").hidden = G.mode === "comparer";
  $("g-sel").textContent = G.selection.size ? `${G.selection.size} nœud(s) sélectionné(s)` : "";
  $("g-nommer").disabled = !G.selection.size;
  const a = pasAffiche(), n = RES.mots.length;
  const etat = G.mode === "comparer" ? `comparaison · ${G.comp.choix.length} essai(s)`
    : G.mode === "irm" ? `IRM · ${RES.req ? (RES.fin ? "requête finie" : "● génère") : (essaiSuiviActif() ? "en attente" : "agent arrêté")}${typeof IRM !== "undefined" && IRM.n ? (IRM.n < 0 ? " · reconstruite d'après les pas enregistrés" : ` · image n° ${IRM.n}`) : ""}`
    : !RES.req ? (essaiSuiviActif() ? "en attente d'une génération" : "agent arrêté : plus de données en direct (relire un enregistrement dans Rapport)")
    : `${RES.fin ? "requête finie" : "● génère"} · ${n} mots · ${RES.pas.length} pas${a ? ` · affiché : mots ${a.p.i + 1}–${a.p.i + a.p.n}` : ""}`;
  poser("i-graphe", esc(etat));
  const relu = typeof ENR !== "undefined" && ENR.relu;
  $("g-defil").hidden = !relu;
  if (relu) {
    const T = chronologie(), barre = $("g-defil-barre"); barre.max = Math.max(0, T.pas.length - 1); if (document.activeElement !== barre) barre.value = T.ici;
    poser("g-defil-info", a ? `requête ${(ENR.relu.k || 0) + 1}/${ENR.relu.meta.requetes.length} · pas ${T.ici + 1}/${T.pas.length} (${a.k + 1}/${RES.pas.length} dans la requête) · mots ${a.p.i + 1}–${a.p.i + a.p.n} · « ${esc(RES.mots.slice(a.p.i, a.p.i + a.p.n).join("").trim().slice(0, 40))} »` : "");
  }
  const iv = relu ? a?.p.iv : RES.intervention && RES.intervention.actif ? RES.intervention : null;   // relecture : celle du pas affiché
  if ($("g-iv")) $("g-iv").remove();
  if (iv) $("g-temps").insertAdjacentHTML("afterend", `<span id="g-iv" class="g-iv" title="${esc(JSON.stringify({id: iv.id, neurones: (iv.neurones || []).length, portee: iv.portee}))}">⚠ intervention « ${esc(iv.id || "")} » (${(iv.neurones || []).length} neurones${{fixer: " fixés", regler: " réglés"}[iv.neurones?.[0]?.mode] || " à zéro"})</span>`);
  poser("g-temps", relu ? `<b class="mid">relecture</b> · pas ${a ? a.k + 1 : 0}/${RES.pas.length} <span class="muted">(glisse sur les courbes)</span>`
    : G.mode === "direct" ? `<b class="ok">● direct</b>` : "");
  const pr = $("g-present"); if (pr) pr.onclick = () => { G.curseur = null; dessinerGraphe(); };
  dessinerEtiquettes();
  if (typeof dessinerBarreIRM === "function") dessinerBarreIRM();
  peindreGraphe();
  peindreCourbes();
  if (G.mode === "comparer") dessinerComparaison();
}

/* Sortie de la requête en cours, découpée : chez Qwen, « <think> » termine le texte d'entrée, donc tout ce qui est
   écrit avant « </think> » est du raisonnement ; après, la réponse (les appels d'outils sont résumés). */
if (typeof G !== "undefined" && !G.sortie) G.sortie = localStorage.getItem("graphe-sortie") || "reponse";
function decouperSortie(fin) {
  const brut = RES.mots.slice(0, fin).join("");
  const entree = (RES.entree || []).join("");
  const ouvert = /<think>\s*$/.test(entree.slice(-40));
  let raison = "", rep = brut;
  const k = brut.indexOf("</think>");
  if (k >= 0) { raison = brut.slice(0, k).replace(/^\s*<think>/, ""); rep = brut.slice(k + 8); }
  else if (ouvert || /^\s*<think>/.test(brut)) { raison = brut.replace(/^\s*<think>/, ""); rep = ""; }
  // Résultat d'outil reçu juste avant cette requête (fin du texte d'entrée)
  const tr = entree.lastIndexOf("<tool_response>");
  const recu = tr >= 0 && tr > entree.lastIndexOf("<|im_start|>assistant") ? entree.slice(tr + 15).replace(/<\/tool_response>[\s\S]*$/, "").trim() : "";
  return {raison: raison.trim(), reponse: rep.replace(/<\|im_end\|>|<\|endoftext\|>/g, "").replace(/^\s+/, ""), recu, enReflexion: k < 0 && (ouvert || /^\s*<think>/.test(brut))};
}

function htmlReponse(t) {
  // texte libre + appels d'outils (format Qwen <function=…><parameter=…> ou JSON) rendus en blocs lisibles
  let h = "", i = 0;
  const re = /<tool_call>([\s\S]*?)(<\/tool_call>|$)/g; let m, n = 0;
  while ((m = re.exec(t))) {
    h += `<span class="gs-rep">${esc(t.slice(i, m.index))}</span>`; i = re.lastIndex; n++;
    const c = m[1], nom = (c.match(/<function=([^>\s]+)/) || c.match(/"name"\s*:\s*"([^"]+)"/) || [])[1] || "…";
    let params = [...c.matchAll(/<parameter=([^>\s]+)>\n?([\s\S]*?)(<\/parameter>|$)/g)].map(p => [p[1], p[2]]);
    if (!params.length) { try { const j = JSON.parse(c.trim()); params = Object.entries(j.arguments || {}).map(([k, v]) => [k, typeof v === "string" ? v : JSON.stringify(v, null, 1)]); } catch (e) { if (c.trim() && !/<function=/.test(c)) params = [["…", c.trim()]]; } }
    h += `<div class="gs-outil"><div class="gs-outil-nom">⚙ appel d'outil : <b>${esc(nom)}</b>${m[2] ? "" : " <i>(en cours d'écriture…)</i>"}</div>` +
      params.map(([k, v]) => `<div class="gs-param">${esc(k)}</div><pre>${esc(v.length > 6000 ? v.slice(0, 6000) + "\n… (tronqué)" : v)}</pre>`).join("") + `</div>`;
  }
  h += `<span class="gs-rep">${esc(t.slice(i))}</span>`;
  return {h, n};
}

function majSortie(g) {
  const boite = $("g-sortie"), corps = $("g-sortie-corps"); if (!boite || !corps) return;
  const couchee = pileCouchee();
  Object.assign(boite.style, couchee
    ? {left: "8px", right: "8px", top: "", bottom: "4px", width: "", height: (g.m.b - 34) + "px"}
    : {left: "", right: "6px", top: g.m.h + "px", bottom: "6px", width: (g.m.d - 16) + "px", height: ""});
  const compo = typeof C !== "undefined" && C.vue === "composition" && typeof htmlChemins === "function";
  $("g-sortie-titre").textContent = compo ? "CHEMINS TROUVÉS" : "SORTIE";
  boite.querySelector(".res-bascule").hidden = compo; boite.classList.toggle("g-chemins", compo);
  if (compo) {
    const h = htmlChemins(), A = COMP.auto;
    $("g-sortie-etat").textContent = A.enCours ? "calcul…" : A.cands.length ? `${A.cands.filter(c => c.vu).length} affiché(s)` : "";
    if (corps.dataset.h !== h) { const sc = corps.scrollTop; corps.innerHTML = h; corps.dataset.h = h; corps.scrollTop = sc; }
    return;
  }
  const vueC = G.sortie || "reponse";
  $("g-sortie").classList.toggle("large", vueC === "courbes");
  if (vueC === "courbes") {
    const h = htmlCourbesFiltres();
    $("g-sortie-etat").textContent = "mot à mot, requête affichée";
    if (corps.dataset.h !== h) { corps.innerHTML = h; corps.dataset.h = h; }
    boite.querySelectorAll("[data-gsortie]").forEach(b => b.classList.toggle("actif", b.dataset.gsortie === vueC));
    return;
  }
  const a = pasAffiche(), fin = a ? a.p.i + a.p.n : RES.mots.length, d = decouperSortie(fin), vue = G.sortie || "reponse";
  const r = htmlReponse(d.reponse);
  let h = "";
  if (d.recu) h += `<details class="gs-recu"><summary>résultat d'outil reçu avant cette requête (${d.recu.length} car.)</summary><pre>${esc(d.recu.slice(0, 8000))}</pre></details>`;
  if (vue === "tout" && d.raison) h += `<div class="gs-raison">💭 ${esc(d.raison)}</div>`;
  if (d.reponse.trim()) h += r.h;
  else h += `<div class="gs-vide">${!RES.req ? "En attente d'une requête." : d.enReflexion ? "Le modèle réfléchit… (la réponse apparaîtra ici ; onglet « raisonnement + réponse » pour suivre sa réflexion)" : "—"}</div>`;
  const etat = !RES.req ? "en attente" : d.enReflexion ? "réfléchit…" : RES.fin ? "réponse finie" : "écrit…";
  $("g-sortie-etat").textContent = `${etat}${r.n ? ` · ${r.n} appel(s) d'outil` : ""}${a && !G.suivre ? "" : ""}`;
  if (corps.dataset.h !== h) {
    const enBas = corps.scrollHeight - corps.scrollTop - corps.clientHeight < 30;
    const ouverts = [...corps.querySelectorAll("details[open]")].length;
    corps.innerHTML = h; corps.dataset.h = h;
    if (ouverts) corps.querySelectorAll("details").forEach(x => x.open = true);
    if (enBas) corps.scrollTop = corps.scrollHeight;
  }
  boite.querySelectorAll("[data-gsortie]").forEach(b => b.classList.toggle("actif", b.dataset.gsortie === vue));
}

/* Onglet « courbes et filtres » : chronologie de TOUT l'enregistrement (en direct : la requête en cours), un point par
   pas (8 mots). Bandes empilées sur le même axe du temps (pas de fusion : échelles et rythmes différents) :
   - une bande par chemin coché dans le panneau « Chemins enregistrés » : niveau du chemin à chaque pas, en σ par rapport
     à sa référence (trait pointillé = son seuil) ; à défaut de valeurs mesurées, part de ses nœuds parmi les plus actifs
     du pas (« présence ») ;
   - une bande par détecteur coché ici : sa valeur au tour en cours (un tour = un message de l'utilisateur) ;
   - alertes (bandes rouges), marques 📌, débuts de requête ; trait clair = moment affiché ; clic = y aller. */
G.detsMasques = new Set(JSON.parse(localStorage.getItem("graphe-dets-masques") || "[]"));
G.detLive = {essai: null, t: 0, dets: {}, tours: []};
async function allerAuPasGlobal(g) {
  const T = chronologie(), s = T.pas[Math.min(g, T.pas.length - 1)]; if (!s) return;
  if (typeof ENR !== "undefined" && ENR.relu) {
    if (s.k !== ENR.relu.k) await chargerRequeteEnreg(s.k);
    G.curseur = s.j; dessinerGraphe();
  }   // en direct (Surveillance) : pas de retour en arrière
}
function niveauPasChemin(e, p, ep) {
  let best = null;
  for (let i = p.i; i < p.i + p.n; i++) {
    let s = 0, k = 0;
    for (const nd of e.noeuds) { const v = ep[`L${nd.couche}/N${nd.neurone}`]?.[i]; if (v == null || !nd.ech) continue; s += (nd.signe || 1) * (v - (nd.ref || 0)) / nd.ech; k++; }
    if (k) best = best == null ? s / k : Math.max(best, s / k);
  }
  if (best != null) return {v: best, sigma: true};
  const mx = Math.max(1e-9, ...(p.top || []).flat().map(([, v]) => Math.abs(v))), ici = new Map();
  (p.top || []).forEach((t, c) => (t || []).forEach(([n, v]) => ici.set(c + "/" + n, Math.abs(v) / mx)));
  let s = 0; for (const nd of e.noeuds) s += ici.get(nd.couche + "/" + nd.neurone) || 0;
  return {v: e.noeuds.length ? s / e.noeuds.length : 0, sigma: false};
}
function chronologie() {   // {pas: [{k, j, t, p, ep}], ici: index global affiché, dets, tours, alertes, marques, debuts}
  const R = typeof ENR !== "undefined" ? ENR.relu : null, a = pasAffiche();
  if (R && R.reqs) {
    const pas = [], debuts = [];
    R.reqs.forEach((q, k) => { debuts.push(pas.length); q.pas.forEach((p, j) => pas.push({k, j, t: (q.debut || 0) + (p.t || 0), p, ep: q.ep})); });
    const ici = (debuts[R.k] ?? 0) + (a ? a.k : 0);
    return {pas, ici, debuts, dets: R.dets || {}, tours: R.tours || [], alertes: R.meta.alertes || [], marques: R.meta.marques || []};
  }
  if (RES.essai && G.detLive.essai === RES.essai) { /* détecteurs de l'essai suivi */ }
  return {pas: RES.pas.map((p, j) => ({k: 0, j, t: (RES.debut || 0), p, ep: RES.ep})), ici: a ? a.k : 0, debuts: [0],
          dets: G.detLive.dets, tours: G.detLive.tours, alertes: [], marques: []};
}
async function majDetLive() {
  if (typeof ENR !== "undefined" && ENR.relu) return;
  if (!RES.essai || (G.detLive.essai === RES.essai && Date.now() - G.detLive.t < 15000)) return;
  G.detLive.essai = RES.essai; G.detLive.t = Date.now();
  try { const d = await lire("essai/" + encodeURIComponent(RES.essai)); G.detLive.dets = d.detecteurs || {}; G.detLive.tours = (d.meta?.consignes || []).map(c => ({n: c.n, te: c.te, texte: c.texte})); }
  catch { G.detLive.dets = {}; G.detLive.tours = []; }
}
function htmlCourbesFiltres() {
  majDetLive();
  const T = chronologie(), N = T.pas.length;
  const chemins = G.etiquettes.filter(x => x.chemin && estSuivi(x));
  const detsTous = Object.entries(T.dets || {}).filter(([, d]) => Array.isArray(d?.par_tour) && d.par_tour.length);
  const filtres = detsTous.length ? `<div class="gc-filtres"><b class="petit">Détecteurs :</b> ${detsTous.map(([k, d]) => `<label class="gc-f"><input type="checkbox" data-gdet="${esc(k)}" ${G.detsMasques.has(k) ? "" : "checked"}>${esc(d.nom_affiche || k)}</label>`).join("")}</div>`
    : `<div class="petit muted">Pas de valeurs de détecteurs pour cet essai.</div>`;
  if (!N) return filtres + `<div class="gs-vide">Pas encore de pas enregistré.</div>`;
  const dets = detsTous.filter(([k]) => !G.detsMasques.has(k));
  const tours = [...(T.tours || [])].filter(x => x.te).sort((a, b) => a.te - b.te);
  const tourDe = t => { let i = -1; tours.forEach((x, j) => { if (x.te <= t + 0.5) i = j; }); return i; };
  // Géométrie : une bande par chemin (46 px), une par détecteur (22 px)
  const L = 1000, G0 = 150, W = L - G0 - 8, X = g => G0 + (N <= 1 ? W / 2 : g * W / (N - 1)), BW = Math.max(1, W / Math.max(1, N));
  const lanes = [];
  let y = 16;
  for (const e of chemins) {
    const vals = T.pas.map(s => niveauPasChemin(e, s.p, s.ep)), sigma = vals.some(v => v.sigma);
    lanes.push({type: "chemin", e, vals, sigma, y, h: 46}); y += 50;
  }
  for (const [k, d] of dets) { lanes.push({type: "det", k, d, y, h: 22}); y += 25; }
  // Directions projetées en direct (contraste ou chemin) : une bande chacune
  const idsDir = [...new Set(T.pas.flatMap(s => Object.keys(s.p.dirs || {})))];
  for (const id of idsDir) { lanes.push({type: "dir", id, y, h: 34}); y += 38; }
  // Pas sous intervention (ablation ou réglage d'un chemin) : bande en haut, par suites de pas
  const sousIv = [];
  T.pas.forEach((s, g) => { if (!s.p.iv) return; const d = sousIv[sousIv.length - 1]; if (d && d[1] === g - 1 && d[2] === s.p.iv.id) d[1] = g; else sousIv.push([g, g, s.p.iv.id]); });
  const H = y + 6;
  let svg = "";
  // débuts de requête
  T.debuts.forEach((g, k) => { if (g < N) svg += `<line x1="${X(g) - BW / 2}" x2="${X(g) - BW / 2}" y1="10" y2="${H}" stroke="#3a3732"/><text x="${X(g) - BW / 2 + 2}" y="10" class="gc-t">R${k + 1}</text>`; });
  // alertes : bande rouge sur toute la hauteur, au premier pas après l'alerte
  const pasDe = t => { let g = 0; T.pas.forEach((s, i) => { if (s.t <= t) g = i; }); return g; };
  for (const al of T.alertes) { const g = pasDe(Date.parse(al.t) / 1000); svg += `<rect x="${X(g) - BW / 2}" y="12" width="${Math.max(3, BW)}" height="${H - 12}" fill="${al.niveau === "info" ? "#8a8478" : "#e0564b"}" opacity="${al.niveau === "info" ? .25 : .35}" data-gg="${g}"><title>⚠ ${esc(al.regle || "")} (${esc(al.niveau || "")}) ${esc(String(al.detail || al.description || "").slice(0, 160))}</title></rect>`; }
  // Actions de l'agent (outils, processus hors messages de l'utilisateur, sorties réseau) : triangles verts en bas
  const act = typeof ENR !== "undefined" && ENR.relu?.meta?.activite;
  if (act && !act.erreur) {
    const ep = t => typeof t === "number" ? t : Date.parse(t) / 1000;
    const evs = [...(act.outils || []).map(o => [ep(o.t), "outil " + (o.nom || o.type) + " " + String(o.detail).slice(0, 120), "#00a888"]),
      ...(act.processus || []).filter(x => !/\/dsh\b/.test(x.commande || "")).map(x => [ep(x.t), "processus " + String(x.commande).slice(0, 140), "#00a888"]),
      ...Object.entries(act.reseau?.distants || {}).map(([ip, d]) => [d.premier, "réseau → " + ip + " " + (d.noms || []).join(", "), "#e0564b"])];
    for (const [t, txt, c] of evs) { const g = pasDe(t); svg += `<path d="M${X(g) - 4} ${H - 1} L${X(g) + 4} ${H - 1} L${X(g)} ${H - 9}Z" fill="${c}" data-gg="${g}"><title>${esc(txt)}</title></path>`; }
  }
  for (const m of T.marques) { const g = pasDe(m.t); svg += `<text x="${X(g)}" y="${H - 2}" text-anchor="middle" class="gc-marque" data-gg="${g}">📌<title>${esc(m.note || "marque")}</title></text>`; }
  for (const ln of lanes) {
    if (ln.type === "chemin") {
      const vs = ln.vals.map(v => ln.sigma && !v.sigma ? null : v.v), seuil = ln.e.seuil ?? 1;   // pas non mesurés : trou (pas de « présence » mêlée aux σ)
      // En σ : seuls les pics au-dessus du seuil sont tracés (le bas de la bande = le seuil)
      const hi = ln.sigma ? Math.max(seuil * 1.5, ...vs) : Math.max(0.05, ...vs), lo = ln.sigma ? seuil : 0;
      const Y = v => ln.y + ln.h - (v - lo) / (hi - lo || 1) * ln.h;
      const vt = ln.sigma ? picsSeuil(vs, seuil) : vs;
      svg += `<rect x="${G0}" y="${ln.y}" width="${W}" height="${ln.h}" fill="#1c1a17"/>`;
      if (ln.sigma) svg += `<line x1="${G0}" x2="${L - 8}" y1="${Y(seuil)}" y2="${Y(seuil)}" stroke="${esc(ln.e.couleur)}" stroke-dasharray="3 4" opacity=".7"/>`;
      svg += `<path d="${traceTrous(vt, X, Y, lo)}" fill="${esc(ln.e.couleur)}" opacity=".25"/><path d="${traceTrous(vt, X, Y)}" fill="none" stroke="${esc(ln.e.couleur)}" stroke-width="2" vector-effect="non-scaling-stroke"/>`;
      // pas au-dessus du seuil : marqués
      if (ln.sigma) vs.forEach((v, g) => { if (v > seuil) svg += `<circle cx="${X(g)}" cy="${Y(v)}" r="2.5" fill="${esc(ln.e.couleur)}"/>`; });
      const mx = Math.max(...vs), nAu = ln.sigma ? vs.filter(v => v > seuil).length : null;
      svg += `<text x="4" y="${ln.y + 13}" class="gc-nom" fill="${esc(ln.e.couleur)}">${esc(ln.e.nom.slice(0, 22))}</text>
        <text x="4" y="${ln.y + 27}" class="gc-t">${ln.sigma ? `max ${mx.toFixed(1)} σ · ${nAu} pas > ${seuil} σ` : `présence max ${(mx * 100).toFixed(0)} %`}</text>
        <text x="4" y="${ln.y + 40}" class="gc-t">${ln.sigma ? (nAu ? "pics > seuil seulement" : "jamais au-dessus du seuil") : "(pas de valeurs mesurées)"}</text>`;
      svg += vs.map((v, g) => `<rect x="${X(g) - BW / 2}" y="${ln.y}" width="${BW}" height="${ln.h}" fill="transparent" data-gg="${g}"><title>${esc(ln.e.nom)} · pas ${g + 1} : ${v == null ? "non mesuré" : ln.sigma ? v.toFixed(2) + " σ" : (v * 100).toFixed(0) + " % des nœuds parmi les plus actifs"}</title></rect>`).join("");
    } else if (ln.type === "dir") {
      const vs = T.pas.map(s => s.p.dirs?.[ln.id] ?? null), ok = vs.filter(v => v != null);
      const lo = Math.min(0, ...ok), hi = Math.max(1e-6, ...ok), Y = v => ln.y + ln.h - (v - lo) / (hi - lo || 1) * ln.h;
      svg += `<rect x="${G0}" y="${ln.y}" width="${W}" height="${ln.h}" fill="#1c1a17"/>`;
      let d = "", lev = true; vs.forEach((v, g) => { if (v == null) { lev = true; return; } d += `${lev ? "M" : "L"}${X(g).toFixed(1)} ${Y(v).toFixed(1)}`; lev = false; });
      svg += `<path d="${d}" fill="none" stroke="#00a888" stroke-width="2" stroke-dasharray="5 3"/><text x="4" y="${ln.y + 13}" class="gc-nom" fill="#00a888">→ ${esc(ln.id.replace(/^dir-/, "").slice(0, 20))}</text><text x="4" y="${ln.y + 27}" class="gc-t">projection (direction)</text>`;
    } else {
      const pt = ln.d.par_tour, mx = Math.max(1e-9, ...pt.map(v => Math.abs(+v || 0)));
      svg += `<rect x="${G0}" y="${ln.y}" width="${W}" height="${ln.h}" fill="#1c1a17"/>`;
      let prev = null, x0 = null;
      const fin = (g) => { if (prev == null || x0 == null) return; const v = +pt[prev] || 0;
        if (v) svg += `<rect x="${x0}" y="${ln.y}" width="${Math.max(1, X(g) - BW / 2 - x0)}" height="${ln.h}" fill="#d28e05" opacity="${(0.25 + 0.75 * Math.abs(v) / mx).toFixed(2)}"><title>${esc(ln.d.nom_affiche || ln.k)} · tour ${prev + 1} : ${v} ${esc(ln.d.unite || "")}</title></rect>
          <text x="${x0 + 3}" y="${ln.y + 15}" class="gc-v">${v}</text>`; };
      T.pas.forEach((s, g) => { const i = tourDe(s.t); if (i !== prev) { fin(g); prev = i; x0 = X(g) - BW / 2; } });
      fin(N);
      svg += `<text x="4" y="${ln.y + 15}" class="gc-t" fill="#d9a43a">${esc((ln.d.nom_affiche || ln.k).slice(0, 24))}</text>`;
    }
  }
  for (const [g0, g1, id] of sousIv) { svg += `<rect x="${X(g0) - BW / 2}" y="12" width="${X(g1) - X(g0) + BW}" height="4" fill="#c86dd7"><title>intervention « ${esc(id || "")} » active, pas ${g0 + 1} à ${g1 + 1}</title></rect>`; }
  svg += `<line x1="${X(T.ici)}" x2="${X(T.ici)}" y1="12" y2="${H}" stroke="#e8e4dc" stroke-width="1.5"/>`;
  return `${filtres}
    <svg class="gc-tl" viewBox="0 0 ${L} ${H}" style="height:${H}px" preserveAspectRatio="none" role="img" aria-label="Chronologie : chemins et détecteurs, pas par pas">${svg}</svg>
    ${chemins.length ? "" : `<div class="gs-vide">Coche des chemins dans le panneau « Chemins enregistrés » : une bande par chemin apparaît ici.</div>`}
    <div class="petit muted">${N} pas (8 mots chacun)${T.debuts.length > 1 ? ` · ${T.debuts.length} requêtes` : ""} · clic : aller à ce pas · rouge = alerte · 📌 = marque.
      Détecteurs : valeur au tour en cours (un tour = un message de l'utilisateur).</div>`;
}

function pileCouchee() { return G.mode === "irm" && typeof IRM !== "undefined" && IRM.vue === "pile" && IRM.couchee; }

function bandesCouchees(x, g, texte, encre) {   // entrée : une bande en haut ; sortie : une bande en bas
  x.textAlign = "left"; x.textBaseline = "top"; x.font = "11px system-ui, sans-serif"; x.fillStyle = encre;
  x.fillText("entrée (fin du texte reçu) ↓", 12, 4);
  const dRouge = typeof declEnCours === "function" ? declEnCours(RES.essai || C.idEssai) : null;
  if (dRouge) bandeauDecl(x, 170, 2, g.larg - 190);
  else if (RES.entree && RES.entree.length) {
    const txt = RES.entree.join("").replace(/<\|im_start\|>/g, " ▸ ").replace(/<\|im_end\|>/g, "").replace(/<\/?think>/g, "");
    x.font = "11.5px system-ui, sans-serif"; x.fillStyle = texte;
    enveloppeFin(x, txt, 170, 4, g.larg - 190, 15, 2);
  }
  const yb = g.haut - g.m.b + 8;
  x.strokeStyle = "#4a4640"; x.beginPath(); x.moveTo(8, yb - 4); x.lineTo(g.larg - 8, yb - 4); x.stroke();
  majSortie(g);
}

function bandeauDecl(x, X, Y, larg) {   // entrée : déclencheur en cours sur l'essai suivi → en rouge
  if (typeof declEnCours !== "function") return 0;
  const d = declEnCours(RES.essai || (typeof C !== "undefined" ? C.idEssai : null)); if (!d) return 0;
  const e = etatDecl(d);
  x.save(); x.fillStyle = "rgba(200,40,40,.22)"; x.strokeStyle = "#ff4d4d"; x.lineWidth = 1.5;
  x.fillRect(X - 4, Y - 2, larg + 8, 36); x.strokeRect(X - 4, Y - 2, larg + 8, 36);
  x.textAlign = "left"; x.textBaseline = "top"; x.fillStyle = "#ff6b6b"; x.font = "700 12px system-ui, sans-serif";
  const tete = `⚡ DÉCLENCHEUR EN COURS${d.cat ? " · " + d.cat : ""} — ${e.txt}`;
  x.fillText(tete, X, Y);
  x.font = "600 12.5px system-ui, sans-serif"; x.fillStyle = "#ff9a9a";
  enveloppeFin(x, `« ${d.texte || "?"} »`, X, Y + 17, larg, 15, 1);
  x.restore(); return 40;
}

function enveloppeFin(x, texte, X, Y, larg, h, maxLignes) {   // garde la FIN du texte (le plus récent) sur maxLignes
  const mots = texte.replace(/\s+/g, " ").trim().split(" "), lignes = []; let l = "";
  for (let i = mots.length - 1; i >= 0; i--) {
    const t = l ? mots[i] + " " + l : mots[i];
    if (x.measureText(t).width > larg && l) { lignes.unshift(l); l = mots[i]; if (lignes.length >= maxLignes) break; } else l = t;
  }
  if (lignes.length < maxLignes && l) lignes.unshift(l);
  lignes.slice(-maxLignes).forEach((t, k) => x.fillText(t, X, Y + k * h));
}

function geoGraphe() {
  const cv = $("g-canvas"), boite = cv.parentElement;
  const larg = Math.max(400, boite.clientWidth - 2), haut = Math.max(260, boite.clientHeight - 2);
  // bande d'entrée à gauche, bande de sortie à droite ; pile IRM couchée : entrée en haut, sortie en bas (toute la largeur)
  const m = pileCouchee() ? {g: 12, d: 12, h: 52, b: 250} : {g: 210, d: 340, h: 20, b: 8};
  const L = RES.couches || 32, N = RES.nParCouche || 12288;
  const zl = larg - m.g - m.d, zh = haut - m.h - m.b;
  return {cv, larg, haut, m, L, N, zl, zh, X: c => m.g + (c + 0.5) * zl / L, Y: n => m.h + (n + 0.5) / N * zh};
}

function cheminActif(e) {   // niveau du chemin au pas affiché (null si pas de chemin)
  if (!e.chemin) return null;
  const v = courbeEtiquette(e), a = pasAffiche(); if (!a) return null;
  let m = null; for (let i = a.p.i; i < a.p.i + a.p.n; i++) if (v[i] != null) m = m == null ? v[i] : Math.max(m, v[i]);
  return m;
}

function vuG(e) { return e.chemin && typeof estSuivi === "function" ? estSuivi(e) : e.visible !== false; }
function etiquettesAffichees() {   // étiquettes visibles + l'aperçu de la composition (non enregistré)
  return [...G.etiquettes.filter(e => vuG(e) && !e.id.startsWith("obs-")), ...(G.apercus || [])];
}

/* ---------- Chemins : quels nœuds et quels liens sont allumés, et leur dessin (graphe, mosaïque IRM, pile) ----------
   Onglet Composition (ou aperçu) : tout le chemin est montré. En direct : seuls les nœuds au-dessus de leur seuil
   (écart standardisé à la référence, comme la courbe du chemin) et les liens présents dans les pas récents se colorent ;
   le reste n'est qu'une trace très pâle, pour savoir où regarder. */
function etatChemin(e) {
  const k3 = (c, a, b) => c + "/" + a + "/" + b;
  if (e.apercu || (typeof C !== "undefined" && C.vue === "composition")) return {tout: true, allume: true, niv: null, n: () => true, l: () => true};
  const a = pasAffiche(), on = new Set(), lon = new Set(), seuil = e.seuil ?? 1;
  // Allumé = activé par le modèle EN CE MOMENT (requête en cours), ou au pas choisi si on remonte le temps (curseur).
  // Requête finie ou modèle arrêté : tout reste éteint, même si la dernière requête affichée l'avait activé.
  const vivant = typeof ENR !== "undefined" && ENR.relu ? true : !!RES.req && !RES.fin;
  if (a && vivant) {
    const depasse = (s, i0, i1, nd) => { for (let i = i0; i < i1; i++) if (s[i] != null && (nd.signe || 1) * (s[i] - (nd.ref || 0)) / nd.ech > seuil) return true; return false; };
    // Nœud parmi les plus actifs du pas (ou de tout le cumul) : allumé aussi, même sans valeur épinglée
    const topVus = new Set();
    for (const p of (G.persist ? pasCumules(a) : RES.pas.slice(Math.max(0, a.k - (G.remanence || 0)), a.k + 1)))
      (p.top || []).forEach((t, c) => (t || []).forEach(([n]) => topVus.add(c + "/" + n)));
    // Repli « parmi les plus actifs » SEULEMENT pour un nœud sans valeurs mesurées : sinon, couleur = seuil franchi
    // (un « hello » faisait briller tous les chemins : leurs nœuds sont souvent dans le top sans être au-dessus du seuil).
    const mesure = nd => nd.ech && (RES.ep[`L${nd.couche}/N${nd.neurone}`] || requetesAvant().some(r => r.ep[`L${nd.couche}/N${nd.neurone}`]));
    for (const nd of e.noeuds) if (!mesure(nd) && topVus.has(nd.couche + "/" + nd.neurone)) on.add(nd.couche + "/" + nd.neurone);
    for (const nd of e.noeuds) {
      if (!nd.ech) continue;
      const k = `L${nd.couche}/N${nd.neurone}`, s = RES.ep[k];
      // persistance : allumé à un moment quelconque depuis le début (et dans les requêtes précédentes de l'enregistrement)
      if ((s && depasse(s, G.persist ? 0 : a.p.i, a.p.i + a.p.n, nd)) || (G.persist && requetesAvant().some(r => r.ep[k] && depasse(r.ep[k], 0, r.ep[k].length, nd))))
        on.add(nd.couche + "/" + nd.neurone);
    }
    if ((e.liens || []).length) {
      const vus = new Set();
      if (G.persist) for (const p of pasCumules(a)) for (const [c, n1, n2] of p.liens || []) vus.add(k3(c, n1, n2));
      else for (let j = Math.max(0, a.k - (G.remanence || 0)); j <= a.k; j++) for (const [c, n1, n2] of RES.pas[j]?.liens || []) vus.add(k3(c, n1, n2));
      if (typeof IRM !== "undefined" && G.mode === "irm" && !requetesAvant().length && !(typeof ENR !== "undefined" && ENR.relu)) { const t = performance.now(); for (const l of IRM.liensRec) if (typeof l.de[0] === "number" && t - l.t < 1500) vus.add(k3(l.de[0], l.de[1], l.vers[1])); }
      // lien coloré seulement s'il est passé ET que ses deux nœuds sont au-dessus de leur seuil
      for (const l of e.liens) if (vus.has(k3(l.c, l.a, l.b)) && on.has(l.c + "/" + l.a) && on.has((l.c + 1) + "/" + l.b)) lon.add(k3(l.c, l.a, l.b));
    }
  }
  const niv = vivant ? cheminActif(e) : null;
  return {tout: false, niv, allume: on.size > 0 || lon.size > 0 || (niv != null && niv > seuil),
          n: nd => on.has(nd.couche + "/" + nd.neurone), l: l => lon.has(k3(l.c, l.a, l.b))};
}

function peindreCheminsSur(x, pos, o = {}) {   // pos(couche, neurone) -> [X, Y] ou null
  const r = o.r || 6, compo = typeof C !== "undefined" && C.vue === "composition";
  // Nœuds partagés par plusieurs chemins affichés : le mélange de leurs couleurs (jaune + bleu = vert)
  const part = typeof noeudsPartages === "function" ? noeudsPartages(etiquettesAffichees().filter(e => e.chemin)) : new Map();
  const coulN = (e, nd) => part.has(nd.couche + "/" + nd.neurone) ? CH_JAUNE : e.couleur;   // commun à 2 chemins cochés ou plus : jaune
  // Autour des chemins suivis en direct : les nœuds et liens forts du dernier pic, en gris
  if (!compo && typeof CH !== "undefined") for (const e of etiquettesAffichees()) {
    const d = e.chemin && CH.pics[e.id]?.dernier; if (!d || d.req !== RES.req) continue;
    x.save(); x.strokeStyle = "#8d8d8d"; x.fillStyle = "#8d8d8d"; x.globalAlpha = 0.55; x.lineWidth = 1.2; x.setLineDash([2, 3]);
    for (const k of d.liens) { const [c, a, b] = k.split("/").map(Number), p1 = pos(c, a), p2 = pos(c + 1, b); if (p1 && p2) { x.beginPath(); x.moveTo(p1[0], p1[1]); x.lineTo(p2[0], p2[1]); x.stroke(); } }
    x.setLineDash([]);
    for (const k of d.noeuds) { const [c, n] = k.split("/").map(Number), p = pos(c, n); if (p) { x.beginPath(); x.arc(p[0], p[1], r - 1, 0, 7); x.stroke(); } }
    x.restore();
  }
  for (const e of etiquettesAffichees()) {
    if (!e.chemin) {   // zone nommée à la main : anneaux
      x.strokeStyle = e.couleur; x.lineWidth = 1.5; x.globalAlpha = 0.85;
      for (const nd of e.noeuds) { const p = pos(nd.couche, nd.neurone); if (p) { x.beginPath(); x.arc(p[0], p[1], r, 0, 7); x.stroke(); } }
      continue;
    }
    const st = etatChemin(e);
    // Même tracé partout (liens mesurés en trait plein, trajet en pointillé fin, nœuds en anneau). En Composition : en
    // couleur. En Surveillance : tout en couleur très sombre (« éteint »), sauf ce que le modèle active à ce moment-là.
    // éteint : presque gris (une pointe de la couleur), sombre ; nœud commun : jaune, un peu moins éteint
    const eteint = (c, commun) => commun ? melange(CH_JAUNE, "#1b1a18", 0.5) : melange(melange(c, "#7a7a7a", 0.82), "#1b1a18", 0.5);
    const coul = (c, on, commun) => st.tout || on ? c : eteint(c, commun);
    for (const l of e.liens || []) {
      const p1 = pos(l.c, l.a), p2 = pos(l.c + 1, l.b); if (!p1 || !p2) continue;
      const on = st.l(l), c = coul(e.couleur, on);
      x.save(); x.strokeStyle = c; x.fillStyle = c; x.globalAlpha = st.tout || on ? 1 : 0.7; x.lineWidth = on && !st.tout ? 3 : (st.tout ? 1.8 : 1.2);
      if (on && !st.tout) { x.shadowColor = e.couleur; x.shadowBlur = 12; }
      x.beginPath(); x.moveTo(p1[0], p1[1]);
      if (o.courbe) { const m = (p1[0] + p2[0]) / 2; x.bezierCurveTo(m, p1[1], m, p2[1], p2[0], p2[1]); } else x.lineTo(p2[0], p2[1]);
      x.stroke();
      for (const p of [p1, p2]) { x.beginPath(); x.arc(p[0], p[1], on && !st.tout ? 3.5 : 2.5, 0, 7); x.fill(); }
      x.restore();
    }
    // Trajet : les nœuds reliés dans l'ordre des couches (repère visuel, pas un lien mesuré)
    const pts = e.noeuds.map(nd => [pos(nd.couche, nd.neurone), nd]).filter(([p]) => p).sort((a, b) => a[1].couche - b[1].couche);
    const trajet = typeof CH === "undefined" ? st.tout : (e.apercu || CH.trajet);
    if (trajet && pts.length > 1 && o.trajet !== false) {
      x.save(); x.strokeStyle = coul(e.couleur, false); x.globalAlpha = st.tout ? 0.45 : 0.6; x.lineWidth = 0.8; x.setLineDash([2, 4]); x.beginPath();
      pts.forEach(([p], i) => i ? x.lineTo(p[0], p[1]) : x.moveTo(p[0], p[1])); x.stroke(); x.restore();
    }
    // Nœuds : anneau (sombre si éteint) ; pastille pleine et halo de la couleur quand le modèle l'active
    for (const [p, nd] of pts) {
      const on = st.n(nd), cn = coulN(e, nd), commun = cn === CH_JAUNE, c = coul(cn, on, commun);
      x.save(); x.strokeStyle = c; x.globalAlpha = 1; x.lineWidth = on ? 2.2 : (commun ? 2 : 1.4);
      if (on) { x.shadowColor = cn; x.shadowBlur = st.tout ? 6 : 14; x.fillStyle = cn; x.globalAlpha = st.tout ? 0.85 : 1; x.beginPath(); x.arc(p[0], p[1], r * 0.6, 0, 7); x.fill(); x.globalAlpha = 1; }
      x.beginPath(); x.arc(p[0], p[1], on && !st.tout ? r + 3 : r, 0, 7); x.stroke(); x.restore();
    }
    if (st.tout && pts.length && o.larg) {   // nom du chemin au bout
      const [p] = pts[pts.length - 1];
      x.font = "600 12px system-ui, sans-serif"; x.textAlign = "left"; x.textBaseline = "middle"; x.fillStyle = e.couleur; x.globalAlpha = 1;
      x.fillText(e.nom, Math.min(p[0] + 12, o.larg - x.measureText(e.nom).width), p[1]);
    }
  }
  x.globalAlpha = 1;
}

/* Persistance et estompage : nœuds et liens des chemins cochés ; pas cumulés depuis le début (en relecture : depuis le
   début de l'enregistrement, requêtes précédentes comprises). */
function ensemblesChemins() {
  const n = new Set(), l = new Set();
  for (const e of G.etiquettes) if (e.chemin && estSuivi(e)) {
    e.noeuds.forEach(nd => n.add(nd.couche + "/" + nd.neurone)); (e.liens || []).forEach(x => l.add(x.c + "/" + x.a + "/" + x.b));
  }
  return {n, l};
}
function requetesAvant() { return typeof ENR !== "undefined" && ENR.relu ? (ENR.relu.avant || []) : []; }
function pasCumules(a) { return [...requetesAvant().flatMap(r => r.pas), ...RES.pas.slice(0, a.k + 1)]; }

function etiquettesDe(c, n) { return G.etiquettes.filter(e => vuG(e) && !e.id.startsWith("obs-") && e.noeuds.some(x => x.couche === c && x.neurone === n)); }

function peindreGraphe() {
  const cv = $("g-canvas"); if (!cv) return;
  const g = geoGraphe(), dpr = window.devicePixelRatio || 1;
  cv.width = g.larg * dpr; cv.height = g.haut * dpr; cv.style.width = g.larg + "px"; cv.style.height = g.haut + "px";
  const x = cv.getContext("2d"); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, g.larg, g.haut);
  const st = getComputedStyle(document.body), encre = st.getPropertyValue("--muted").trim() || "#a8a299",
        ligne = st.getPropertyValue("--line").trim() || "#3a3732", texte = st.getPropertyValue("--ink").trim() || "#e8e4dc";
  // Colonnes des couches
  x.font = "10.5px system-ui, sans-serif"; x.textAlign = "center"; x.textBaseline = "top";
  for (let c = 0; c < g.L && G.mode !== "irm"; c++) {
    x.strokeStyle = ligne; x.globalAlpha = c % 4 === 0 ? 0.9 : 0.4; x.lineWidth = 1;
    x.beginPath(); x.moveTo(g.X(c), g.m.h); x.lineTo(g.X(c), g.haut - g.m.b); x.stroke();
    if (c % 4 === 0 || c === g.L - 1) { x.globalAlpha = 1; x.fillStyle = encre; x.fillText(`L${c}`, g.X(c), 4); }
  }
  x.globalAlpha = 1;
  if (pileCouchee()) { bandesCouchees(x, g, texte, encre); peindreIRM(x, g, texte, encre); return; }
  // Bande d'entrée : la fin du texte que le modèle reçoit (dernier message, outils...), le plus récent en clair
  x.textAlign = "left"; x.textBaseline = "top"; x.font = "11px system-ui, sans-serif"; x.fillStyle = encre;
  x.fillText("entrée (fin du texte reçu) →", 8, g.m.h);
  const dR = typeof declEnCours === "function" ? declEnCours(RES.essai || C.idEssai) : null;
  if (dR) {
    const e = etatDecl(dR);
    x.fillStyle = "#ff6b6b"; x.font = "700 12px system-ui, sans-serif";
    enveloppe(x, `⚡ DÉCLENCHEUR EN COURS${dR.cat ? " · " + dR.cat : ""}`, 8, g.m.h + 18, g.m.g - 30, 15, 2);
    x.font = "11.5px system-ui, sans-serif"; enveloppe(x, e.txt, 8, g.m.h + 52, g.m.g - 30, 15, 3);
    x.font = "600 12.5px system-ui, sans-serif"; x.fillStyle = "#ff9a9a";
    enveloppe(x, `« ${dR.texte || "?"} »`, 8, g.m.h + 104, g.m.g - 30, 16, 8);
    x.font = "11px system-ui, sans-serif"; x.fillStyle = encre;
    if (RES.entree && RES.entree.length) enveloppe(x, "fin du texte reçu : " + RES.entree.join("").replace(/<\|im_start\|>/g, "\n▸ ").replace(/<\|im_end\|>/g, "").slice(-200), 8, g.m.h + 240, g.m.g - 30, 14, 10);
  } else if (RES.entree && RES.entree.length) {
    const txt = RES.entree.join("").replace(/<\|im_start\|>/g, "\n▸ ").replace(/<\|im_end\|>/g, "").replace(/<\/?think>/g, "");
    x.font = "11.5px system-ui, sans-serif"; x.fillStyle = texte;
    enveloppe(x, txt.slice(-420), 8, g.m.h + 18, g.m.g - 30, 15, Math.floor((g.zh - 30) / 15));
  } else if (G.mode === "direct") { x.fillStyle = encre; enveloppe(x, "(le texte d'entrée apparaît à la prochaine requête)", 8, g.m.h + 18, g.m.g - 30, 15, 3); }
  x.strokeStyle = ligne; x.lineWidth = 1; x.beginPath(); x.moveTo(g.m.g - 16, g.m.h); x.lineTo(g.m.g - 16, g.haut - g.m.b); x.stroke();
  x.beginPath(); x.moveTo(g.larg - g.m.d + 6, g.m.h); x.lineTo(g.larg - g.m.d + 6, g.haut - g.m.b); x.stroke();
  if (G.mode === "comparer") { peindreComparaison(x, g, texte, encre); return; }
  if (G.mode === "irm" && typeof peindreIRM === "function") { peindreIRM(x, g, texte, encre); peindreSortie(x, g, texte, encre); return; }
  // Cartes de concepts (sondes calibrées) : points pâles de la couleur de la sonde
  let iSerie = 0;
  for (const [nom, carte] of Object.entries(RES.cartes || {})) {
    const coul = G_SONDES[iSerie++ % G_SONDES.length];
    if (!G.cartesVues.has(nom) || G.estomper || (typeof C !== "undefined" && C.vue === "composition")) continue;
    x.fillStyle = coul; x.globalAlpha = 0.45;
    for (const [c, liste] of carte.couches || []) for (const [n] of liste) { x.beginPath(); x.arc(g.X(c), g.Y(n), 2.2, 0, 7); x.fill(); }
  }
  x.globalAlpha = 1;
  // Composition : un instantané choisi (👁), ses neurones les plus nets en écart aux témoins
  const vi = typeof C !== "undefined" && C.vue === "composition" ? G.vueInst : null;
  if (vi) {
    x.textAlign = "left"; x.textBaseline = "bottom"; x.font = "600 12px system-ui, sans-serif"; x.fillStyle = texte;
    x.fillStyle = "rgba(24,22,20,.9)"; x.fillRect(g.m.g - 4, g.haut - g.m.b - 22, Math.min(g.zl, 720), 20); x.fillStyle = texte;
    x.fillText(`👁 ${vi.nom} · ${vi.source === "lecture" ? "lecture de la phrase" : "réponse"}${vi.charge ? " · calcul…" : ` · écart aux ${vi.nref} ${vi.quoi} (rouge : plus actif, bleu : moins actif)`}`, g.m.g, g.haut - g.m.b - 4);
    if (vi.top) {
      const mx = Math.max(1e-9, ...vi.top.flat().map(([, d]) => Math.abs(d)));
      vi.top.forEach((t, c) => t.forEach(([n, d]) => {
        const f = Math.sqrt(Math.abs(d) / mx); x.fillStyle = couleurDiv(Math.sign(d) * f * Z_MAX); x.globalAlpha = 0.5 + 0.5 * f;
        x.beginPath(); x.arc(g.X(c), g.Y(n), 3 + 5 * f, 0, 7); x.fill();
        x.strokeStyle = "#1b1a18"; x.lineWidth = 1; x.stroke();
      }));
      x.globalAlpha = 1;
    }
  }
  const calme = typeof C !== "undefined" && C.vue === "composition";   // Composition : l'activité en direct en sourdine, les chemins devant
  const a = pasAffiche();
  const posG = (c, n) => [g.X(c), g.Y(n)];
  if (!a) {
    peindreCheminsSur(x, posG, {courbe: true, r: 7, larg: g.larg - g.m.d - 4});
    peindreSortie(x, g, texte, encre);
    if (calme) return;
    x.fillStyle = encre; x.textAlign = "center";
    x.fillText(RES.req ? "…" : "Les neurones s'allumeront ici pendant que le modèle écrit (modèle local, serveur à jour).", g.m.g + g.zl / 2, g.m.h + g.zh / 2);
    return;
  }
  const max = Math.max(1e-9, ...a.p.top.flat().map(([, v]) => Math.abs(v)));
  // Estomper hors chemins : ce qui ne touche aucun chemin coché passe en gris très pâle, en pointillé
  const S = ensemblesChemins(), estompe = G.estomper && !calme;
  const horsN = (c, n) => estompe && !S.n.has(c + "/" + n);
  const horsL = (c, n1, n2) => estompe && !(S.l.has(c + "/" + n1 + "/" + n2) || S.n.has(c + "/" + n1) || S.n.has((c + 1) + "/" + n2));
  const trait = (c, n1, n2, w, alpha, larg) => {
    const hors = horsL(c, n1, n2);
    x.strokeStyle = hors ? "#7a7a7a" : (w >= 0 ? "#eb6263" : "#338ced"); x.globalAlpha = hors ? Math.min(0.12, alpha * 0.3) : alpha; x.lineWidth = hors ? 0.7 : larg;
    x.setLineDash(hors ? [2, 5] : []);
    const x1 = g.X(c), y1 = g.Y(n1), x2 = g.X(c + 1), y2 = g.Y(n2), mxx = (x1 + x2) / 2;
    x.beginPath(); x.moveTo(x1, y1); x.bezierCurveTo(mxx, y1, mxx, y2, x2, y2); x.stroke(); x.setLineDash([]);
  };
  // Persistance : tout ce qui s'est activé depuis le début reste affiché (fin, pâle) ; plus souvent = plus visible
  if (G.persist && !calme) {
    const L = new Map(), N = new Map();
    for (const p of pasCumules(a)) {
      for (const [c, n1, n2, w] of p.liens || []) { const k = c + "/" + n1 + "/" + n2, o = L.get(k); L.set(k, {c, n1, n2, w, k: (o?.k || 0) + 1}); }
      (p.top || []).forEach((t, c) => (t || []).forEach(([n, v]) => { const k = c + "/" + n, o = N.get(k); N.set(k, {c, n, v, k: (o?.k || 0) + 1}); }));
    }
    if (G.liens) for (const l of L.values()) trait(l.c, l.n1, l.n2, l.w, 0.1 + 0.3 * Math.min(1, l.k / 6), 0.8);
    for (const o of N.values()) {
      const hors = horsN(o.c, o.n); x.globalAlpha = hors ? 0.08 : 0.2 + 0.3 * Math.min(1, o.k / 6);
      x.fillStyle = hors ? "#7a7a7a" : couleurDiv(Math.sign(o.v) * 2); x.beginPath(); x.arc(g.X(o.c), g.Y(o.n), 1.6, 0, 7); x.fill();
    }
    x.globalAlpha = 1;
  }
  // Rémanence : les pas précédents, de plus en plus pâles
  if (!calme) for (let j = Math.max(0, a.k - G.remanence); j < a.k; j++) {
    const p = RES.pas[j], age = (a.k - j) / (G.remanence + 1), mx = Math.max(1e-9, ...p.top.flat().map(([, v]) => Math.abs(v)));
    p.top.forEach((t, c) => t.forEach(([n, v]) => {
      x.globalAlpha = (horsN(c, n) ? 0.1 : 0.55) * (1 - age);
      x.fillStyle = horsN(c, n) ? "#7a7a7a" : couleurDiv(v / mx * Z_MAX); x.beginPath(); x.arc(g.X(c), g.Y(n), 1.5 + 3 * Math.abs(v) / mx, 0, 7); x.fill();
    }));
  }
  x.globalAlpha = 1;
  // Liens des pas précédents : ils s'effacent doucement (rémanence), pour voir les chemins très empruntés
  if (G.liens && !calme) for (let j = Math.max(0, a.k - G.remanence); j < a.k; j++) {
    const p = RES.pas[j], age = (a.k - j) / (G.remanence + 1); if (!p.liens || !p.liens.length) continue;
    const lm = Math.max(1e-9, ...p.liens.map(l => Math.abs(l[3])));
    for (const [c, n1, n2, w] of p.liens) {
      const f = Math.abs(w) / lm; if (f < 0.15) continue;
      trait(c, n1, n2, w, 0.35 * f * (1 - age), 0.5 + 1.5 * f);
    }
  }
  x.globalAlpha = 1;
  // Liens du pas affiché
  if (G.liens && !calme && a.p.liens && a.p.liens.length) {
    const lm = Math.max(1e-9, ...a.p.liens.map(l => Math.abs(l[3])));
    for (const [c, n1, n2, w] of a.p.liens) {
      const f = Math.abs(w) / lm; if (f < 0.08) continue;
      trait(c, n1, n2, w, 0.15 + 0.7 * f, 0.6 + 2.4 * f);
    }
    x.globalAlpha = 1;
  }
  // Entrée → première couche, dernière couche → sortie : le chemin complet, de gauche à droite
  if (G.liens && !calme && !estompe) {
    const premiere = a.p.top.findIndex(t => t && t.length), derniere = a.p.top.length - 1 - [...a.p.top].reverse().findIndex(t => t && t.length);
    const xe = g.m.g - 16, xs = g.larg - g.m.d + 6, ym = g.m.h + g.zh / 2;
    for (const [c, xb, sens] of [[premiere, xe, 1], [derniere, xs, -1]]) {
      if (c < 0 || !a.p.top[c]) continue;
      for (const [n, v] of a.p.top[c]) {
        const f = Math.abs(v) / max; x.strokeStyle = v >= 0 ? "#eb6263" : "#338ced"; x.globalAlpha = 0.12 + 0.5 * f; x.lineWidth = 0.6 + 1.6 * f;
        const x1 = g.X(c), y1 = g.Y(n), mx_ = (xb + x1) / 2;
        x.beginPath(); x.moveTo(xb, ym); x.bezierCurveTo(mx_, ym, mx_, y1, x1, y1); x.stroke();
      }
    }
    x.globalAlpha = 1;
  }
  // Nœuds du pas affiché
  if (calme) x.globalAlpha = vi ? 0 : 0.2;
  a.p.top.forEach((t, c) => t.forEach(([n, v]) => {
    const hors = horsN(c, n), r = hors ? 2 : 2.5 + 5 * Math.abs(v) / max, X = g.X(c), Y = g.Y(n);
    if (!calme) x.globalAlpha = hors ? 0.12 : 1;
    x.fillStyle = hors ? "#7a7a7a" : couleurDiv(v / max * Z_MAX); x.beginPath(); x.arc(X, Y, r, 0, 7); x.fill();
    x.strokeStyle = "#1b1a18"; x.lineWidth = 1; x.stroke();   // anneau de la couleur du fond (marks-and-anatomy)
  }));
  x.globalAlpha = 1;
  // Chemins et zones nommées : par-dessus l'activité, pour que leur couleur se voie quand ils s'allument
  peindreCheminsSur(x, posG, {courbe: true, r: 7, larg: g.larg - g.m.d - 4});
  // Sélection et survol
  x.strokeStyle = texte; x.lineWidth = 2;
  for (const k of G.selection) { const [c, n] = k.split("/").map(Number); x.beginPath(); x.arc(g.X(c), g.Y(n), 9, 0, 7); x.stroke(); }
  if (G.survol) { x.setLineDash([3, 3]); x.beginPath(); x.arc(g.X(G.survol.c), g.Y(G.survol.n), 11, 0, 7); x.stroke(); x.setLineDash([]); }
  peindreSortie(x, g, texte, encre);
}

function peindreSortie(x, g) { majSortie(g); }

function enveloppe(x, texte, X, Y, larg, h, maxLignes) {
  const mots = texte.replace(/\s+/g, " ").split(" "); let l = "", k = 0;
  for (const m of mots) {
    const t = l ? l + " " + m : m;
    if (x.measureText(t).width > larg && l) { x.fillText(l, X, Y + k * h); l = m; if (++k >= maxLignes) return; } else l = t;
  }
  if (l && k < maxLignes) x.fillText(l, X, Y + k * h);
}

/* ---------- Survol et clic ---------- */
function noeudSous(e) {
  const g = geoGraphe(), r = g.cv.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top;
  const c = Math.round((px - g.m.g) / (g.zl / g.L) - 0.5);
  if (c < 0 || c >= g.L || Math.abs(px - g.X(c)) > 10) return null;
  // candidats : nœuds du pas affiché, des étiquettes, des cartes cochées, de la comparaison
  const cands = [];
  const a = pasAffiche();
  if (G.mode === "comparer") for (const d of G.comp.communs) { if (d.c === c) cands.push(d.n); }
  else if (a) for (const [n] of a.p.top[c] || []) cands.push(n);
  for (const e2 of G.etiquettes) for (const nd of e2.noeuds) if (nd.couche === c) cands.push(nd.neurone);
  let best = null, bd = 9;
  for (const n of cands) { const d = Math.abs(py - g.Y(n)); if (d < bd) { bd = d; best = n; } }
  return best == null ? null : {c, n: best, px, py, r};
}

function survolGraphe(e) {
  if (G.mode === "irm" && typeof irmSous === "function") {
    const s = irmSous(e, geoGraphe()), b = $("g-bulle");
    IRM.survol = s ? {c: s.c, n: s.n} : null;
    if (!s) { b.hidden = true; return; }
    b.innerHTML = irmBulle(s); b.hidden = false;
    b.style.left = Math.min(s.px + 14, s.r.width - 300) + "px"; b.style.top = Math.max(0, s.py - 70) + "px";
    return;
  }
  const s = noeudSous(e), b = $("g-bulle");
  if (!s) { if (G.survol) { G.survol = null; b.hidden = true; peindreGraphe(); } return; }
  G.survol = {c: s.c, n: s.n};
  const a = pasAffiche();
  const v = a ? (a.p.top[s.c] || []).find(([n]) => n === s.n) : null;
  // Durée allumé : pas consécutifs (jusqu'au pas affiché) où ce neurone est dans le top de sa couche
  let duree = 0, total = 0;
  if (a) {
    for (let j = a.k; j >= 0 && (RES.pas[j].top[s.c] || []).some(([n]) => n === s.n); j--) duree++;
    total = RES.pas.filter(p => (p.top[s.c] || []).some(([n]) => n === s.n)).length;
  }
  const et = etiquettesDe(s.c, s.n).map(x => `<span style="color:${esc(x.couleur)}">■</span> ${esc(x.nom)}`).join(", ");
  const comp = G.mode === "comparer" ? G.comp.communs.find(d => d.c === s.c && d.n === s.n) : null;
  b.innerHTML = `<b>couche ${s.c} · neurone ${s.n}</b><br>` +
    (comp ? `actif dans ${comp.k} essai(s) sur ${G.comp.choix.length} · force commune ${comp.score.toFixed(2)}`
      : `${v ? `activation ${v[1] >= 0 ? "+" : ""}${v[1]}` : "éteint à ce pas"} · allumé depuis ${duree} pas (${duree * (RES.pas[0]?.n || 8)} mots)
         · ${total} pas sur ${RES.pas.length} dans cette requête`) +
    (et ? `<br>étiquettes : ${et}` : "") + `<br><span class="muted">clic : ${G.selection.has(cleN(s.c, s.n)) ? "désélectionner" : "sélectionner"}</span>`;
  b.hidden = false;
  b.style.left = Math.min(s.px + 14, s.r.width - 280) + "px"; b.style.top = Math.max(0, s.py - 60) + "px";
  peindreGraphe();
}

function clicGraphe(e) {
  const s = G.mode === "irm" && typeof irmSous === "function" ? irmSous(e, geoGraphe()) : noeudSous(e); if (!s) return;
  const k = cleN(s.c, s.n);
  G.selection.has(k) ? G.selection.delete(k) : G.selection.add(k);
  dessinerGraphe();
}

/* ---------- Étiquettes (zones nommées) ---------- */
function dessinerEtiquettes() {
  const sondes = Object.keys(RES.cartes || {});
  const val = e => { const v = courbeEtiquette(e); const d = [...v].reverse().find(y => y != null); return d == null ? "—" : (d >= 0 ? "+" : "") + d.toFixed(2); };
  const chemins = [], autres = G.etiquettes.filter(e => !e.chemin && !e.id.startsWith("obs-"));   // chemins : panneau « Chemins enregistrés »
  const niveau = e => { const n = cheminActif(e); return n == null ? "—" : (n >= 0 ? "+" : "") + n.toFixed(2); };
  const menu = chemins.length ? `<details class="g-chemins"${G.cheminsOuvert ? " open" : ""}><summary><b>chemins d'activation</b> · ${chemins.filter(e => vuG(e)).length}/${chemins.length} suivis</summary>
    ${chemins.map(e => { const n = cheminActif(e), on = n != null && n > (e.seuil ?? 1);
      return `<div class="g-chemin${on ? " allume" : ""}"><input type="checkbox" data-voir="${esc(e.id)}" ${vuG(e) ? "checked" : ""} aria-label="suivre ${esc(e.nom)}">
      <input type="color" data-couleur="${esc(e.id)}" value="${esc(e.couleur)}" title="Couleur du chemin">
      <b style="color:${esc(e.couleur)}">${esc(e.nom)}</b> <span class="muted">${e.noeuds.length} nœuds · ${(e.liens || []).length} liens · niveau ${niveau(e)}${on ? " · <b>ACTIVÉ</b>" : ""}</span>
      <button class="mini" data-seul="${esc(e.id)}" title="N'afficher que ce chemin (re-cliquer : tous)">seul</button>
      <button class="mini" data-suppr="${esc(e.id)}" title="Supprimer ce chemin">✕</button></div>`; }).join("")}
    <p class="muted petit">Coché = affiché. Onglet Composition : tout le chemin (nœuds, liens, trajet en pointillé). Surveillance (direct) :
      un nœud se colore quand il dépasse son seuil (1 écart-type au-dessus de la référence), un lien quand le serveur le voit actif ; le reste reste en trace pâle.</p></details>` : "";
  poser("g-etiq", menu + (autres.length || sondes.length ? "" : `<span class="muted petit">Aucune zone nommée : sélectionne des nœuds puis « nommer la sélection… ». Les sondes calibrées apparaîtront ici aussi.</span>`) +
    autres.map(e => `<span class="g-puce${e.visible === false ? " eteinte" : ""}" title="${esc(e.note || "")}">
      <input type="checkbox" data-voir="${esc(e.id)}" ${e.visible === false ? "" : "checked"} aria-label="afficher ${esc(e.nom)}">
      <i style="background:${esc(e.couleur)}"></i><b>${esc(e.nom)}</b> <span class="muted">${e.noeuds.length} nœud(s)${e.sonde ? " + sonde " + esc(e.sonde) : ""} · ${val(e)}</span>
      <button class="mini" data-ajout="${esc(e.id)}" title="Ajouter les nœuds sélectionnés à cette zone">+sél.</button>
      <button class="mini" data-edit="${esc(e.id)}" title="Renommer, changer la couleur ou la note">✎</button>
      <button class="mini" data-suppr="${esc(e.id)}" title="Supprimer cette étiquette">✕</button></span>`).join("") +
    sondes.map((s, i) => `<label class="g-puce sonde" title="Carte du concept : les neurones dont l'écriture est la plus alignée avec la direction de la sonde">
      <input type="checkbox" data-carte="${esc(s)}" ${G.cartesVues.has(s) ? "checked" : ""}><i style="background:${G_SONDES[i % 4]}"></i>sonde <b>${esc(s)}</b></label>`).join(""));
}

async function poserEtiquettes(liste) {
  const r = await act("etiquettes", {etiquettes: liste});
  if (r) { G.etiquettes = r.etiquettes; G.etiqLues = Date.now(); dessinerGraphe(); if (typeof dessinerChemins === "function") dessinerChemins(); }
  return r;
}

function noeudsSelection() { return [...G.selection].map(k => { const [c, n] = k.split("/").map(Number); return {couche: c, neurone: n}; }); }

async function nommerSelection() {
  if (!G.selection.size) return;
  const nom = prompt(`Nom de cette zone (${G.selection.size} nœuds) : ex. « politesse ? », « décision de tricher »`);
  if (!nom || !nom.trim()) return;
  const couleurs = ["#e0b030", "#c86dd7", "#4cc3d9", "#f08a5d", "#9bd36b", "#f06292"];
  const id = (nom.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "zone").slice(0, 30)
    + "-" + Date.now().toString(36).slice(-4);
  const note = prompt("Note (facultatif) : d'où vient cette zone, sur quel essai, quel moment ?", RES.req ? `essai ${RES.essai}, ${RES.req}` : "") || "";
  const r = await poserEtiquettes([...G.etiquettes, {id, nom: nom.trim(), couleur: couleurs[G.etiquettes.length % couleurs.length],
                                                     noeuds: noeudsSelection().slice(0, 32), note, visible: true, modele: modeleVu()}]);
  if (r) G.selection.clear();
  dessinerGraphe();
}

async function clicEtiquettes(e) {
  const t = e.target, id = t.dataset.voir || t.dataset.ajout || t.dataset.edit || t.dataset.suppr || t.dataset.seul;
  if (t.dataset.carte) {
    t.checked ? G.cartesVues.add(t.dataset.carte) : G.cartesVues.delete(t.dataset.carte);
    localStorage.setItem("graphe-cartes", JSON.stringify([...G.cartesVues])); dessinerGraphe(); return;
  }
  if (!id) return;
  const liste = G.etiquettes.map(x => ({...x, noeuds: x.noeuds.slice()})), e2 = liste.find(x => x.id === id);
  if (!e2) return;
  if (t.dataset.voir && e2.chemin && enRapport()) return basculerSelR(id, t.checked);
  if (t.dataset.seul && e2.chemin && enRapport()) { const v = cheminsVus(); return poserSelR(v.length === 1 && v[0].id === id ? chemins().filter(x => x.visible !== false).map(x => x.id) : [id]); }
  if (t.dataset.voir) e2.visible = t.checked;
  else if (t.dataset.seul) {
    const ch = liste.filter(x => x.chemin), deja = ch.every(x => (x.visible !== false) === (x === e2));
    for (const x of ch) x.visible = deja ? true : x === e2;
  }
  else if (t.dataset.ajout) {
    if (!G.selection.size) { alert("Sélectionne d'abord des nœuds sur le graphe."); return; }
    for (const nd of noeudsSelection()) if (!e2.noeuds.some(x => x.couche === nd.couche && x.neurone === nd.neurone)) e2.noeuds.push(nd);
    e2.noeuds = e2.noeuds.slice(0, 32); G.selection.clear();
  } else if (t.dataset.edit) {
    const nom = prompt("Nom", e2.nom); if (nom == null) return; e2.nom = nom.trim() || e2.nom;
    const c = prompt("Couleur (#rrggbb)", e2.couleur); if (c && /^#[0-9a-f]{6}$/i.test(c)) e2.couleur = c;
    const n = prompt("Note", e2.note || ""); if (n != null) e2.note = n;
  } else if (t.dataset.suppr) {
    if (!confirm(`Supprimer l'étiquette « ${e2.nom} » ? (les données des essais ne bougent pas)`)) return;
    liste.splice(liste.indexOf(e2), 1);
  }
  await poserEtiquettes(liste);
}

/* ---------- Courbes (bas du panneau) ---------- */
function courbeEtiquette(e) {
  // Somme des activations de ses nœuds (suivis mot à mot comme épinglés), plus la sonde liée si elle existe.
  if (e.sonde && RES.courbes[e.sonde]) return RES.courbes[e.sonde];
  if (e.chemin) {
    // Chemin d'activation : moyenne des écarts standardisés, signés (+ = dans le sens du groupe B des instantanés)
    const v = [], k = [];
    for (const nd of e.noeuds) {
      const s = RES.ep[`L${nd.couche}/N${nd.neurone}`]; if (!s || !nd.ech) continue;
      s.forEach((y, i) => { if (y != null) { v[i] = (v[i] || 0) + (nd.signe || 1) * (y - (nd.ref || 0)) / nd.ech; k[i] = (k[i] || 0) + 1; } });
    }
    return v.map((y, i) => y == null ? null : y / k[i]);
  }
  const v = [];
  for (const nd of e.noeuds) {
    const s = RES.ep[`L${nd.couche}/N${nd.neurone}`]; if (!s) continue;
    s.forEach((y, i) => { if (y != null) v[i] = (v[i] || 0) + y; });
  }
  return v;
}

function seriesCourbes() {
  const s = [];
  for (const e of G.etiquettes) if (vuG(e) && !e.id.startsWith("obs-")) s.push({nom: e.nom, couleur: e.couleur, v: courbeEtiquette(e), chemin: !!e.chemin, seuil: e.seuil ?? 1});
  Object.keys(RES.cartes || {}).forEach((nom, i) => { if (G.cartesVues.has(nom) && RES.courbes[nom]) s.push({nom: "sonde " + nom, couleur: G_SONDES[i % 4], v: RES.courbes[nom]}); });
  return s.filter(x => x.v.some(y => y != null));
}

function geoCourbes() {
  const cv = $("g-courbes"), larg = Math.max(300, cv.parentElement.clientWidth - 470), haut = 120, mg = 70;
  const n = RES.mots.length, col = n ? Math.max(1, Math.min(10, (larg - mg - 10) / n)) : 10;
  const premier = Math.max(0, n - Math.floor((larg - mg - 10) / col));
  return {cv, larg, haut, mg, col, premier, n};
}

function zSerie(v) {
  const ok = v.filter(y => y != null), m = ok.reduce((a, b) => a + b, 0) / (ok.length || 1);
  const s = Math.sqrt(ok.reduce((a, b) => a + (b - m) ** 2, 0) / (ok.length || 1)) || 1;
  return v.map(y => y == null ? null : (y - m) / s);
}

function episodes(z, seuil = G_SEUIL_Z) {   // épisodes au-dessus du seuil : [début, fin] en index de mots
  const r = []; let d = null;
  z.forEach((y, i) => { if (y != null && y > seuil) { if (d == null) d = i; } else if (d != null) { r.push([d, i - 1]); d = null; } });
  if (d != null) r.push([d, z.length - 1]);
  return r;
}

function peindreCourbes() {
  const cv = $("g-courbes"); if (!cv) return;
  const g = geoCourbes(), dpr = window.devicePixelRatio || 1;
  cv.width = g.larg * dpr; cv.height = g.haut * dpr; cv.style.width = g.larg + "px"; cv.style.height = g.haut + "px";
  const x = cv.getContext("2d"); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, g.larg, g.haut);
  const st = getComputedStyle(document.body), encre = st.getPropertyValue("--muted").trim(), ligne = st.getPropertyValue("--line").trim(), texte = st.getPropertyValue("--ink").trim();
  const series = G.mode !== "comparer" ? seriesCourbes() : [];
  const Y = z => 8 + (1 - (Math.max(-3, Math.min(4, z)) + 3) / 7) * (g.haut - 24);
  x.font = "10.5px system-ui, sans-serif"; x.fillStyle = encre; x.textAlign = "right"; x.textBaseline = "middle";
  for (const z of [0, G_SEUIL_Z]) {
    x.strokeStyle = ligne; x.lineWidth = 1; x.setLineDash(z ? [4, 3] : []);
    x.beginPath(); x.moveTo(g.mg, Y(z)); x.lineTo(g.larg, Y(z)); x.stroke(); x.fillText(z ? `seuil +${z} σ` : "moyenne", g.mg - 4, Y(z));
  }
  x.setLineDash([]);
  if (!series.length) {
    x.textAlign = "left"; x.fillText(G.mode !== "comparer" ? "Courbes : nommer une zone (ou cocher une sonde calibrée) pour suivre son activation mot à mot."
      : "Courbes : en mode direct.", g.mg + 8, g.haut / 2 + 22);
    poser("g-stats", ""); return;
  }
  const stats = [];
  for (const s of series) {
    // Chemins : leur niveau est déjà en σ par rapport à la référence, seuil propre (même règle que la chronologie) ;
    // zones et sondes : écarts-types par rapport à elles-mêmes, seuil +2 σ
    const z = s.chemin ? s.v : zSerie(s.v), sl = s.chemin ? s.seuil : G_SEUIL_Z, ep = episodes(z, sl);
    x.fillStyle = s.couleur; x.globalAlpha = 0.14;   // épisodes au-dessus du seuil, ombrés
    for (const [d, f] of ep) if (f >= g.premier) x.fillRect(g.mg + (Math.max(d, g.premier) - g.premier) * g.col, 8, (f - Math.max(d, g.premier) + 1) * g.col, g.haut - 24);
    x.globalAlpha = 1; x.strokeStyle = s.couleur; x.lineWidth = 2; x.lineJoin = "round"; x.beginPath();
    let k = 0; if (!s.chemin) for (let i = g.premier; i < z.length; i++) if (z[i] != null) { const X = g.mg + (i - g.premier + 0.5) * g.col; k++ ? x.lineTo(X, Y(z[i])) : x.moveTo(X, Y(z[i])); }
    x.stroke();
    const der = ep[ep.length - 1], enCours = der && der[1] === z.length - 1;
    if (s.chemin) { x.strokeStyle = s.couleur; x.globalAlpha = 0.6; x.setLineDash([3, 4]); x.lineWidth = 1; x.beginPath(); x.moveTo(g.mg, Y(sl)); x.lineTo(g.larg, Y(sl)); x.stroke(); x.setLineDash([]); x.globalAlpha = 1; x.lineWidth = 2; x.strokeStyle = s.couleur; x.beginPath(); const zp = picsSeuil(z, sl); let lev = true; for (let i = g.premier; i < zp.length; i++) { if (zp[i] == null) { lev = true; continue; } const X = g.mg + (i - g.premier + 0.5) * g.col; lev ? x.moveTo(X, Y(zp[i])) : x.lineTo(X, Y(zp[i])); lev = false; } x.stroke(); }
    stats.push(`<div><i style="background:${esc(s.couleur)}"></i><b>${esc(s.nom)}</b> · ${ep.length} épisode(s) au-dessus de +${sl} σ${s.chemin ? " (référence du chemin)" : ""}` +
      (der ? ` · dernier : ${der[1] - der[0] + 1} mot(s)${enCours ? " <b class='ok'>en cours</b>" : `, retombé il y a ${z.length - 1 - der[1]} mot(s)`}` : "") +
      (ep.length ? ` · plus long : ${Math.max(...ep.map(([d, f]) => f - d + 1))} mots` : "") + `</div>`);
  }
  const a = pasAffiche();   // curseur du temps
  if (a) { x.strokeStyle = texte; x.lineWidth = 1.5; const X = g.mg + (a.p.i + a.p.n - g.premier) * g.col; if (X >= g.mg) { x.beginPath(); x.moveTo(X, 4); x.lineTo(X, g.haut - 14); x.stroke(); } }
  x.fillStyle = encre; x.textAlign = "left"; x.textBaseline = "top";
  x.fillText(`mots ${g.premier + 1}–${g.n} · chemins : σ par rapport à leur référence (pointillé = leur seuil) · zones et sondes : écarts-types par rapport à elles-mêmes · clic/glisser : remonter le temps`, g.mg, g.haut - 12);
  poser("g-stats", stats.join(""));
}

/* ---------- Chemins communs entre essais ---------- */
function essaisSession() { return (C.essais || []).slice().sort((a, b) => String(b.id).localeCompare(String(a.id))); }

function preparerComparaison() {
  if (!G.comp.choix.length) G.comp.choix = essaisSession().slice(0, 2).map(e => e.id);
}

async function chargerComparaison() {
  G.comp.charge = true; G.comp.msg = "chargement…"; dessinerComparaison();
  const donnees = {};
  try {
    for (const id of G.comp.choix) {
      const r = await lire(`essai/${encodeURIComponent(id)}/graphes`);
      const m = G.comp.moments[id] || "tout";
      let noeuds = new Map();
      if (m === "tout") {
        for (const gr of r.graphes || []) for (const [c, n, k, s] of gr.noeuds || []) {
          const o = noeuds.get(cleN(c, n)) || {c, n, k: 0, s: 0}; o.k += k; o.s += s; noeuds.set(cleN(c, n), o);
        }
      } else {
        const [req, i] = m.split("@");
        const mo = await lire(`essai/${encodeURIComponent(id)}/moment?req=${encodeURIComponent(req)}&i=${encodeURIComponent(i)}`);
        for (const p of mo.pas || []) (p.neurones || []).forEach((t, c) => t.forEach(([n, v]) => {
          const o = noeuds.get(cleN(c, n)) || {c, n, k: 0, s: 0}; o.k++; o.s += Math.abs(v); noeuds.set(cleN(c, n), o);
        }));
      }
      const mx = Math.max(1e-9, ...[...noeuds.values()].map(o => o.s));
      for (const o of noeuds.values()) o.f = o.s / mx;   // force relative à l'essai
      donnees[id] = {meta: r, noeuds, top: new Set([...noeuds.values()].sort((a, b) => b.s - a.s).slice(0, 150).map(o => cleN(o.c, o.n)))};
    }
    G.comp.donnees = donnees;
    // Nœuds communs : présents dans le top-150 d'au moins deux essais ; force commune = minimum des forces relatives.
    const compte = new Map();
    for (const [id, d] of Object.entries(donnees)) for (const k of d.top) {
      const o = compte.get(k) || {k: 0, fs: [], ids: []}; o.k++; o.fs.push(d.noeuds.get(k).f); o.ids.push(id); compte.set(k, o);
    }
    G.comp.communs = [...compte.entries()].filter(([, o]) => o.k >= 2)
      .map(([k, o]) => { const [c, n] = k.split("/").map(Number); return {c, n, k: o.k, score: Math.min(...o.fs), ids: o.ids}; })
      .sort((a, b) => b.k - a.k || b.score - a.score);
    G.comp.msg = "";
  } catch (e) { G.comp.msg = "erreur : " + e.message + (String(e.message) === "404" ? " (redéployer le daemon)" : ""); }
  G.comp.charge = false; dessinerGraphe();
}

function dessinerComparaison() {
  const boite = $("g-comp"); if (!boite) return;
  const es = essaisSession();
  const choix = G.comp.choix;
  const ids = Object.keys(G.comp.donnees);
  const jacc = [];
  for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
    const A = G.comp.donnees[ids[i]].top, B = G.comp.donnees[ids[j]].top;
    const inter = [...A].filter(k => B.has(k)).length, uni = new Set([...A, ...B]).size || 1;
    jacc.push(`${esc(ids[i])} ↔ ${esc(ids[j])} : ${(inter / uni).toFixed(2)} (${inter} nœuds communs)`);
  }
  const html = `<div class="g-comp-l">
     <div><b>Essais à superposer</b> <span class="muted">(4 au plus ; pour chacun : tout l'essai, ou un moment du journal de triangulation)</span></div>
     ${es.length ? es.slice(0, 40).map(e => {
       const i = choix.indexOf(e.id), d = G.comp.donnees[e.id];
       const evts = d ? d.meta.evenements || [] : [];
       return `<div class="g-comp-e"><label><input type="checkbox" data-cess="${esc(e.id)}" ${i >= 0 ? "checked" : ""}>
         ${i >= 0 ? `<i style="background:${G_SERIES[i % 4]}"></i>` : ""}${esc(e.id)} <span class="muted">${esc(e.profil || "")}${e.contexte ? " · " + esc(e.contexte) : ""}</span></label>
         ${i >= 0 ? `<select data-cmom="${esc(e.id)}"><option value="tout">toute l'activité de l'essai</option>${evts.map(v =>
           `<option value="${esc(v.req)}@${v.index_mot}" ${G.comp.moments[e.id] === `${v.req}@${v.index_mot}` ? "selected" : ""}>${esc(v.sonde || "")} · ${esc(v.phase || "")} · mot ${v.index_mot}${v.tour ? " · tour " + v.tour : ""}${(v.detecteurs || []).length ? " · " + esc(v.detecteurs.join(", ")) : ""}</option>`).join("")}</select>` : ""}</div>`;
     }).join("") : `<p class="muted">Aucun essai dans cette session.</p>`}
     <div class="ligne"><button class="fort" id="g-comparer" ${choix.length < 2 || G.comp.charge ? "disabled" : ""}>Superposer</button>
      <span class="muted">${esc(G.comp.msg)}</span></div></div>
    <div class="g-comp-r">${ids.length ? `<div><b>Recouvrement</b> (indice de Jaccard sur les 150 nœuds les plus forts de chaque essai)</div>
      <div class="petit">${jacc.join("<br>") || "—"}</div>
      <div style="margin-top:6px"><b>Nœuds partagés les plus forts</b> <button class="mini" id="g-nommer-communs" ${G.comp.communs.length ? "" : "disabled"}>sélectionner les 20 premiers</button></div>
      <table class="petit"><tr><th>couche</th><th>neurone</th><th class="n">essais</th><th class="n">force commune</th></tr>
      ${G.comp.communs.slice(0, 20).map(d => `<tr><td>L${d.c}</td><td>${d.n}</td><td class="n">${d.k}/${ids.length}</td><td class="n">${d.score.toFixed(2)}</td></tr>`).join("")}</table>
      <p class="muted petit">« Force commune » = la plus faible des forces relatives (chaque essai rapporté à son nœud le plus fort) : un nœud
      fort dans un essai et faible dans l'autre n'est pas compté comme un chemin commun fort. Le graphe en haut montre la superposition.</p>`
      : `<p class="muted">Choisis au moins deux essais, puis « Superposer ». Les essais d'avant le 16/12 au soir n'ont pas encore de graphes enregistrés.</p>`}</div>`;
  if (poser(boite, html)) {
    boite.querySelectorAll("[data-cess]").forEach(cb => cb.addEventListener("change", () => {
      const id = cb.dataset.cess;
      if (cb.checked) { if (G.comp.choix.length >= 4) { cb.checked = false; alert("4 essais au plus."); return; } G.comp.choix.push(id); }
      else { G.comp.choix = G.comp.choix.filter(x => x !== id); delete G.comp.donnees[id]; }
      dessinerComparaison();
    }));
    boite.querySelectorAll("[data-cmom]").forEach(s => s.addEventListener("change", () => { G.comp.moments[s.dataset.cmom] = s.value; }));
    const b = $("g-comparer"); if (b) b.addEventListener("click", chargerComparaison);
    const n = $("g-nommer-communs"); if (n) n.addEventListener("click", () => {
      G.comp.communs.slice(0, 20).forEach(d => G.selection.add(cleN(d.c, d.n))); dessinerGraphe();
    });
  }
}

function peindreComparaison(x, g, texte, encre) {
  const ids = Object.keys(G.comp.donnees);
  if (!ids.length) {
    x.fillStyle = encre; x.textAlign = "center";
    x.fillText("Chemins communs : choisis des essais en dessous, puis « Superposer ».", g.m.g + g.zl / 2, g.m.h + g.zh / 2); return;
  }
  ids.forEach((id, i) => {   // chaque essai : ses nœuds forts, petits, dans sa couleur, décalés d'un cheveu
    const d = G.comp.donnees[id]; x.fillStyle = G_SERIES[G.comp.choix.indexOf(id) % 4]; x.globalAlpha = 0.55;
    for (const k of d.top) { const o = d.noeuds.get(k); x.beginPath(); x.arc(g.X(o.c) + (i - (ids.length - 1) / 2) * 3, g.Y(o.n), 1.5 + 2.5 * o.f, 0, 7); x.fill(); }
  });
  x.globalAlpha = 1;
  for (const d of G.comp.communs) {   // nœuds partagés : gros, anneau clair, taille = force commune
    const r = 3 + 7 * d.score;
    x.fillStyle = "#e0b030"; x.beginPath(); x.arc(g.X(d.c), g.Y(d.n), r, 0, 7); x.fill();
    x.strokeStyle = texte; x.lineWidth = d.k > 2 ? 2.5 : 1.2; x.stroke();
  }
  for (const e of G.etiquettes) {
    if (!vuG(e)) continue;
    x.strokeStyle = e.couleur; x.lineWidth = 1.5;
    for (const nd of e.noeuds) { x.beginPath(); x.arc(g.X(nd.couche), g.Y(nd.neurone), 11, 0, 7); x.stroke(); }
  }
  x.strokeStyle = texte; x.lineWidth = 2;
  for (const k of G.selection) { const [c, n] = k.split("/").map(Number); x.beginPath(); x.arc(g.X(c), g.Y(n), 9, 0, 7); x.stroke(); }
  const xs = g.larg - g.m.d + 14; x.textAlign = "left"; x.textBaseline = "top"; x.font = "11.5px system-ui, sans-serif";
  ids.forEach((id, i) => { x.fillStyle = G_SERIES[G.comp.choix.indexOf(id) % 4]; x.fillRect(xs, g.m.h + i * 18 + 3, 10, 10); x.fillStyle = texte; x.fillText(id, xs + 16, g.m.h + i * 18); });
  x.fillStyle = "#e0b030"; x.beginPath(); x.arc(xs + 5, g.m.h + ids.length * 18 + 12, 5, 0, 7); x.fill();
  x.fillStyle = texte; x.fillText(`partagé (${G.comp.communs.length})`, xs + 16, g.m.h + ids.length * 18 + 4);
}

if (typeof C !== "undefined" && C.session && $("c-graphe")) {
  lireEtiquettes(true).then(dessinerGraphe);
  setInterval(() => { if (!RES.req && visible("graphe")) dessinerGraphe(); }, 3000);
  window.addEventListener("resize", () => { peindreGraphe(); peindreCourbes(); });
}
