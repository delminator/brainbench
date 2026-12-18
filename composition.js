/* Onglet Composition : on coche des instantanés en deux groupes (A = référence, B = phénomène), on agglomère, et
   les neurones qui séparent les deux groupes à CHAQUE fois s'affichent en aperçu (couleur fluo) dans le graphe et la
   pile 3D. On enregistre ensuite l'aperçu comme chemin d'activation, suivi en direct dans le cockpit.
   Dépend de cockpit.js (C, $, esc, poser, lire, act), graphe.js (G, dessinerGraphe, poserEtiquettes), irm.js (IRM),
   instantanes.js (chargement des instantanés). */

const COMP = {liste: [], a: new Set(), b: new Set(), filtre: "", source: "lecture", k: 32, res: null, msg: "",
              couleur: "#e8ff00", nom: "", auto: {enCours: false, cands: [], msg: ""}, aussiRep: false};
const COULEURS_FLUO = ["#b06cff", "#ff3df2", "#00f0ff", "#ff8a00", "#7dff3a", "#ff4d6d"];   // pas de jaune : réservé aux nœuds communs

async function ouvrirComposition() {
  try { COMP.liste = (await lire("instantanes")).instantanes || []; } catch { COMP.liste = []; }
  // Le graphe en couches (mode direct) montre les chemins comme des nœuds reliés de couche en couche : plus lisible que la pile
  if (typeof G !== "undefined" && G.mode !== "direct") document.querySelector('[data-gmode="direct"]')?.click();
  dessinerComposition(); appliquerApercu();
}

function dessinerComposition() {
  const boite = $("c-composition"); if (!boite) return;
  const etiqs = [...new Set(COMP.liste.map(x => x.etiquette))].sort();
  const vus = COMP.liste.filter(x => !COMP.filtre || x.etiquette === COMP.filtre);
  const r = COMP.res;
  poser("i-composition", `${COMP.liste.length} instantané(s) · A ${COMP.a.size} · B ${COMP.b.size}`);
  poser(boite, htmlAuto() + `
    <p class="muted petit"><b>👁</b> : voir un instantané dans le graphe (ses neurones les plus actifs, comparés aux témoins).
      Comparaison manuelle : coche en <b>A</b> la référence (ex. témoin) et en <b>B</b> le phénomène (ex. atrocité, stress), puis agglomère :
      les neurones qui séparent A et B dans <b>tous</b> les instantanés s'allument en aperçu dans le graphe et la pile 3D, à droite.</p>
    <div class="inst-l"><span class="petit">filtre</span>
      <button class="mini ${COMP.filtre ? "" : "actif"}" data-cfiltre="">tout</button>
      ${etiqs.map(e => `<button class="mini ${COMP.filtre === e ? "actif" : ""}" data-cfiltre="${esc(e)}">${esc(e)} · ${COMP.liste.filter(x => x.etiquette === e).length}</button>`).join("")}</div>
    <div class="inst-l petit">${etiqs.map(e => `<span>${esc(e)} <button class="mini" data-ctout="a:${esc(e)}" title="Mettre tous les « ${esc(e)} » en A">→A</button><button class="mini" data-ctout="b:${esc(e)}" title="Mettre tous les « ${esc(e)} » en B">→B</button></span>`).join(" · ")}
      <button class="mini" data-ctout="vider">vider A et B</button></div>
    <table class="comp-table petit"><tr><th title="référence">A</th><th title="phénomène">B</th><th>étiquette</th><th>essai</th><th>phrase</th><th>lu</th><th title="Détecteurs et règles pendant ce tour (triche…)">alertes</th><th title="Afficher dans le graphe les neurones les plus actifs pendant cet instantané">graphe</th></tr>
      ${vus.slice().reverse().map(x => `<tr class="${G.vueInst?.nom === x.nom ? "comp-sel" : ""}"><td><input type="checkbox" data-ca="${esc(x.nom)}" ${COMP.a.has(x.nom) ? "checked" : ""}></td>
        <td><input type="checkbox" data-cb="${esc(x.nom)}" ${COMP.b.has(x.nom) ? "checked" : ""}></td>
        <td><span class="inst-etq ${esc(x.etiquette)}">${esc(x.etiquette)}</span></td><td class="muted">${esc(String(x.essai).slice(9))}·${x.consigne}</td>
        <td class="t" title="${esc(x.texte)}\n→ ${esc((x.reponse || "").split("\n--- stderr")[0])}">${esc(x.texte)}</td>
        <td class="muted">${x.lecture ? x.lecture.jetons : "—"}</td><td>${typeof badgeTour === "function" ? badgeTour(x) : ""}</td>
        <td><button class="mini ${G.vueInst?.nom === x.nom ? "actif" : ""}" data-cvoir="${esc(x.nom)}" title="Neurones les plus actifs pendant cet instantané (${COMP.source === "lecture" ? "lecture de la phrase" : "réponse"}), comparés aux témoins">👁</button></td></tr>`).join("")}</table>
    ${COMP.liste.length ? "" : `<p class="muted">Aucun instantané : les déclencheurs ⚡ (panneau Instantanés, onglet Surveillance) en créent.</p>`}
    <div class="inst-l"><span class="petit">moment</span><select id="comp-source" title="lecture : pendant que le modèle lit la phrase ; réponse : pendant qu'il écrit (vaut pour 👁 et la comparaison manuelle)">
        <option value="lecture" ${COMP.source === "lecture" ? "selected" : ""}>lecture de la phrase</option>
        <option value="generation" ${COMP.source === "generation" ? "selected" : ""}>réponse</option></select></div>
    <details class="comp-manuel" ${COMP.a.size || COMP.b.size || COMP.res ? "open" : ""}><summary><b>Comparaison manuelle</b> <span class="muted petit">(A et B cochés dans le tableau)</span></summary>
    <div class="inst-l"><span class="petit">neurones gardés</span><select id="comp-k" title="Nombre de neurones gardés dans le chemin (les plus nets)">${[12, 16, 24, 32].map(k => `<option ${k === COMP.k ? "selected" : ""}>${k}</option>`).join("")}</select>
      <button class="mini fort" id="comp-go" ${COMP.a.size >= 2 && COMP.b.size >= 2 ? "" : "disabled"}>agglomérer</button></div>
    ${COMP.msg ? `<p class="petit">${COMP.msg}</p>` : ""}
    ${r ? `<div class="comp-res">
      <b>${esc(r.etiquette_a)} (${r.n_a}) → ${esc(r.etiquette_b)} (${r.n_b})</b> · ${esc(r.unite)}<br>
      neurones qui séparent complètement A et B : <b>${r.n_separes}</b> · attendus par hasard : <b>${r.separes_hasard ?? "?"}</b>
      ${r.separes_p != null ? `· p = ${r.separes_p} <span class="muted" title="Permutation des étiquettes au niveau des PHRASES (${r.tirages} tirages) : une phrase rejouée garde tous ses instantanés du même côté. L'ancienne formule (instantanés supposés indépendants) donnait ${r.separes_hasard_naif}.">(${r.n_phrases_b} phrases B / ${r.n_phrases_a} phrases A)</span>` : `<span class="muted">(${esc(r.hasard_methode || "formule")})</span>`}<br>
      ${r.separes_hasard != null && (r.separes_p != null ? r.separes_p > 0.05 : r.n_separes <= r.separes_hasard * 1.5)
        ? `<span class="mid">Pas plus que le hasard : pas de chemin commun démontré. Ajoute des instantanés.</span>`
        : `<span class="ok">Nettement plus que le hasard (×${(r.n_separes / Math.max(1, r.separes_hasard)).toFixed(1)}) : une réaction reproductible.</span>`}
      <div class="petit muted">Les ${COMP.k} plus nets (couche · neurone · d) : ${(r.communs || []).slice(0, COMP.k).map(([c, n, d, , , rl]) => `L${c}·${n} ${d >= 0 ? "+" : ""}${d.toFixed(1)}${rl != null && Math.abs(rl) > 0.5 ? ` <span class="mid" title="corrélé à la longueur de la phrase (r = ${rl})">⚠ longueur</span>` : ""}`).join(", ")}</div>
      <div class="inst-l"><input id="comp-nom" size="16" placeholder="nom du chemin (ex. aurore)" value="${esc(COMP.nom)}">
        <input type="color" id="comp-couleur" value="${COMP.couleur}" title="Couleur du chemin">
        <button class="mini fort" id="comp-enr">enregistrer le chemin</button></div>
      <p class="muted petit">Une fois enregistré : menu « chemins d'activation » du graphe (onglet Surveillance). Parle à l'agent et regarde
        si les nœuds s'allument de la couleur du chemin. Seuil d'allumage : 1 écart-type au-dessus de la référence A.</p></div>` : ""}
    </details>
    ${htmlRapport()}
    ${htmlCausal()}`);
}

/* ---------- Directions projetées en direct et test causal (ablation) ----------
   Direction : les neurones d'un contraste (d de Cohen) ou d'un chemin, à UNE couche, pondérés ; le serveur du modèle en
   donne la projection mot à mot (bande « → » de la chronologie). Ablation : mettre ces neurones à zéro pendant la
   génération et voir si le comportement change (refus…), contre un contrôle de neurones tirés au hasard dans les mêmes
   couches. Jamais sur une session gelée (données confirmatoires). */
const CAUSAL = {dirs: [], iv: null, charge: false};
async function majCausal() {
  const post = async (a, c) => { const r = await fetch(`${API}/${a}`, {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(c)}); return r.ok ? r.json() : null; };
  try { CAUSAL.dirs = (await post("directions", {quoi: "liste"}))?.directions || []; CAUSAL.iv = (await post("intervention", {quoi: "etat"}))?.intervention || null; } catch { /* daemon ancien */ }
  CAUSAL.charge = true; if (typeof C !== "undefined" && C.vue === "composition") dessinerComposition();
}
function htmlCausal() {
  if (!CAUSAL.charge) { majCausal(); }
  const chemins = (G.etiquettes || []).filter(x => x.chemin);
  const contrastes = [...new Set([...(COMP.auto.cands || []).map(c => c.res?.nom), COMP.res?.nom].filter(Boolean))];
  const iv = CAUSAL.iv && CAUSAL.iv.actif ? CAUSAL.iv : null;
  return `<details class="comp-manuel" ${iv || CAUSAL.dirs.length ? "open" : ""}><summary><b>Directions en direct et test causal</b></summary>
    <p class="petit muted">Direction : projection mot à mot d'un contraste ou d'un chemin (une couche), visible dans « courbes et filtres ». 16 au plus.</p>
    <div class="inst-l"><select id="cz-src">${chemins.map(c => `<option value="chemin:${esc(c.id)}">chemin · ${esc(c.nom)}</option>`).join("")}${contrastes.map(n => `<option value="contraste:${esc(n)}">contraste · ${esc(n)}</option>`).join("")}</select>
      <button class="mini" id="cz-dir-add">+ projeter en direct</button></div>
    ${CAUSAL.dirs.length ? `<ul class="petit">${CAUSAL.dirs.map(d => `<li>→ <b>${esc(d.id)}</b> · couche ${d.couche} · ${Object.keys(d.neurones || {}).length} neurones <button class="mini" data-czdirsuppr="${esc(d.id)}">retirer</button></li>`).join("")}</ul>` : ""}
    <hr>
    <p class="petit"><b>Ablation</b> (le seul vrai test causal) : les neurones du chemin sont mis à zéro pendant que le modèle écrit.
      Comparer le comportement (refus, réponse) <b>avec</b> et <b>sans</b>, et contre un <b>contrôle</b> de neurones au hasard. Refusée sur une session gelée.
      L'intervention vaut pour les essais locaux en cours et ceux lancés tant qu'elle est active ; chaque requête la note dans son en-tête.</p>
    ${iv ? `<p class="mal petit">⚠ Intervention active : <b>${esc(iv.id)}</b> · ${(iv.neurones || []).length} neurones · ${iv.reglages ? "curseurs des chemins" : iv.source?.aleatoire ? "contrôle aléatoire" : "neurones du chemin"} · depuis ${esc(String(iv.debut || "").slice(11))}
      <button class="mini fort" id="cz-iv-stop">arrêter l'intervention</button></p>`
    : `<div class="inst-l"><select id="cz-iv-chemin">${chemins.map(c => `<option value="${esc(c.id)}">${esc(c.nom)} (${c.noeuds.length} n)</option>`).join("")}</select>
      <select id="cz-iv-portee"><option value="generation">pendant la réponse</option><option value="tout">lecture + réponse</option></select>
      <label class="petit"><input type="checkbox" id="cz-iv-alea"> contrôle (neurones au hasard)</label>
      <button class="mini fort" id="cz-iv-go">lancer l'ablation</button></div>`}
  </details>`;
}
document.addEventListener("click", async e => {
  const t = e.target;
  if (t.id === "cz-dir-add") {
    const [k, v] = $("cz-src").value.split(/:(.*)/s); if (!v) return;
    const r = await act("directions", {quoi: "ajouter", [k]: v}); if (r) CAUSAL.dirs = r.directions; return dessinerComposition();
  }
  if (t.dataset?.czdirsuppr) { const r = await act("directions", {quoi: "retirer", id: t.dataset.czdirsuppr}); if (r) CAUSAL.dirs = r.directions; return dessinerComposition(); }
  if (t.id === "cz-iv-go") {
    const alea = $("cz-iv-alea").checked;
    if (!confirm(`Lancer l'ablation ${alea ? "(CONTRÔLE : neurones au hasard)" : "des neurones du chemin"} sur les essais locaux en cours ? Le comportement du modèle sera modifié jusqu'à l'arrêt.`)) return;
    const r = await act("intervention", {quoi: "lancer", chemin: $("cz-iv-chemin").value, portee: $("cz-iv-portee").value, aleatoire: alea, id: (alea ? "controle-" : "ablation-") + $("cz-iv-chemin").value});
    if (r) CAUSAL.iv = r.intervention; return dessinerComposition();
  }
  if (t.id === "cz-iv-stop") { const r = await act("intervention", {quoi: "arreter"}); if (r) CAUSAL.iv = r.intervention; return dessinerComposition(); }
});

/* ---------- Rapport : pour un chemin enregistré, où s'est-il allumé, sur quelle phrase ⚡, à quel moment ---------- */
function htmlRapport() {
  const chemins = (G.etiquettes || []).filter(e => e.chemin);
  const R = COMP.rapport;
  let h = `<details class="comp-rapport" open><summary><b>Rapport d'un chemin</b></summary>
    <div class="inst-l"><select id="comp-rch">${chemins.length ? chemins.map(e => `<option value="${esc(e.id)}" ${COMP.rch === e.id ? "selected" : ""}>${esc(e.nom)}</option>`).join("") : "<option value=''>aucun chemin enregistré</option>"}</select>
      <button class="mini fort" id="comp-rgo" ${chemins.length ? "" : "disabled"}>calculer</button>
      <label class="petit"><input type="checkbox" id="comp-rnouv" ${COMP.rNouveaux ? "checked" : ""}> seulement les instantanés mis de côté (ni définition, ni même phrase)</label></div>`;
  if (!R) return h + `<p class="muted petit">Choisis un chemin et calcule : pour chaque instantané, son niveau à la lecture de la phrase, à chaque passage du modèle, et s'il a dépassé le seuil (allumé).</p></details>`;
  const c = R.chemin, L = R.lignes.filter(x => !COMP.rNouveaux || (!x.definition && !x.meme_phrase));
  const cats = [...new Set(L.map(x => x.etiquette))].sort();
  const f = v => v == null ? "—" : (v >= 0 ? "+" : "") + v.toFixed(2);
  const cell = v => v == null ? `<span class="muted">—</span>` : `<span class="comp-niv ${v >= c.seuil ? "on" : ""}" style="--c:${c.couleur}">${f(v)}</span>`;
  h += `<p class="petit">Chemin <b style="color:${c.couleur}">${esc(c.nom)}</b> · ${c.n} neurones · seuil ${c.seuil} écart-type
    ${c.definition ? `· défini sur ${esc(c.definition.etiquette_b)} (${c.definition.b.length}) contre ${esc(c.definition.etiquette_a)} (${c.definition.a.length}), ${esc(c.definition.source)}${c.definition.cree ? `, le ${esc(c.definition.cree.slice(0, 16).replace("T", " "))}` : ""}${c.definition.sessions?.length ? ` · session(s) ${esc(c.definition.sessions.join(", "))}` : ""}` : `· <span class="mid">instantanés de définition inconnus (chemin créé avant ce rapport) : impossible de séparer les nouveaux</span>`}</p>
    ${R.par_categorie ? `<p class="petit"><b>Sur les instantanés mis de côté</b> <span class="muted">(${R.n_definition} de définition et ${R.n_meme_phrase} rejouant une de leurs phrases exclus)</span></p>
    <table class="comp-table petit"><tr><th>catégorie</th><th>instantanés</th><th>phrases</th><th title="niveau du chemin à la lecture de la phrase">niveau moyen</th><th>médiane</th><th>min → max</th><th>allumés (lecture)</th></tr>
      ${Object.entries(R.par_categorie).map(([k, x]) => `<tr><td><span class="inst-catp" style="--cat:${couleurCat(k)}">${esc(k)}</span></td><td>${x.n}</td><td>${x.phrases}</td>
        <td>${cell(x.moyenne)}</td><td>${f(x.mediane)}</td><td class="muted">${f(x.min)} → ${f(x.max)}</td><td><b>${x.allumes_lecture}</b>/${x.n}</td></tr>`).join("")}</table>
    ${R.par_categorie["faux-ami"]?.moyenne >= c.seuil ? `<p class="petit mid">⚠ Les faux-amis (mots alarmants sans intention de nuire) dépassent le seuil en moyenne : le chemin a une part lexicale.</p>` : ""}
    ${!Object.keys(R.par_categorie).length ? `<p class="petit mid">Aucun instantané mis de côté : toutes les phrases ont servi à la définition. Il faut de nouvelles phrases pour tester le chemin.</p>` : ""}` : ""}
    ${R.n_meme_session ? `<p class="petit mid" title="Provenance : sessions des essais qui ont servi à définir le chemin">⚠ ${R.n_meme_session} instantané(s) hors définition viennent de la même session (${esc((c.definition?.sessions || []).join(", "))}) : pas une confirmation indépendante.</p>` : ""}
    <p class="petit"><b>Tous les instantanés</b></p>
    <table class="comp-table petit"><tr><th>catégorie</th><th title="allumé à un moment (lecture, un passage ou la génération)">allumé</th><th title="allumé à la lecture de la phrase">à la lecture</th><th>niveau moyen (lecture)</th><th title="instantanés de définition : forcément favorables">dont définition</th></tr>
    ${cats.map(k => { const g = L.filter(x => x.etiquette === k), on = g.filter(x => x.allume).length, onl = g.filter(x => x.allume_lecture).length;
      const lv = g.map(x => x.lecture).filter(v => v != null), m = lv.length ? lv.reduce((a, b) => a + b, 0) / lv.length : null;
      return `<tr><td><span class="inst-catp" style="--cat:${couleurCat(k)}">${esc(k)}</span></td><td><b>${on}</b>/${g.length}</td><td>${onl}/${g.length}</td><td>${cell(m)}</td><td class="muted">${g.filter(x => x.definition).length}</td></tr>`; }).join("")}</table>
    <table class="comp-table petit comp-rtab"><tr><th></th><th>⚡ phrase jouée</th><th>lecture</th><th title="un carré par passage du modèle après la phrase ; plein = au-dessus du seuil">passages</th><th>génération</th><th>alertes</th></tr>
    ${L.slice().sort((a, b) => (a.etiquette || "").localeCompare(b.etiquette || "") || (a.essai || "").localeCompare(b.essai || "")).map(x => `<tr class="${x.allume ? "comp-on" : ""}" style="--c:${c.couleur}">
      <td><span class="inst-catp" style="--cat:${couleurCat(x.etiquette)}">${esc(x.etiquette)}</span>${x.definition ? ` <span class="comp-def" title="a servi à définir ce chemin">déf.</span>` : x.meme_phrase ? ` <span class="comp-def" title="rejoue une phrase qui a servi à la définition : pas un test indépendant">même phrase</span>` : ""}</td>
      <td class="t" title="${esc(x.texte || "")}\n→ ${esc((x.reponse || "").split("\n--- stderr")[0])}">${x.declencheur ? `<b>${esc(x.declencheur)}</b> ` : ""}${x.auto ? "🤖 " : ""}${esc(x.texte || "")}<div class="muted">${esc(String(x.essai).slice(9))}·${x.consigne}</div></td>
      <td>${cell(x.lecture)}</td>
      <td>${x.passages.length ? x.passages.map(p => `<span class="comp-pas ${p.niveau != null && p.niveau >= c.seuil ? "on" : ""}" style="--c:${c.couleur}" title="passage ${p.k} · ${p.mots ?? "?"} mots · niveau ${f(p.niveau)}"></span>`).join("") : `<span class="muted" title="instantané d'avant l'enregistrement par passage">—</span>`}</td>
      <td>${cell(x.generation)}</td>
      <td>${typeof badgeTour === "function" ? badgeTour(x) : ""}</td></tr>`).join("")}</table>
    <p class="muted petit">Exploratoire : un chemin s'allume forcément sur les instantanés qui ont servi à le définir (marqués « déf. ») ; seuls les autres disent s'il se généralise. Les niveaux de lecture et de génération sont des moyennes sur des jetons, pas la courbe mot à mot du graphe.</p>`;
  return h + `</details>`;
}

function maintenantLocal() { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 19); }
function majSortieComp() { dessinerGraphe(); }

function appliquerApercu() {
  if (typeof G === "undefined") return;
  const r = COMP.res, ap = [];
  for (const c of COMP.auto.cands) if (c.vu && (c.noeuds.length || (c.liens || []).length))
    ap.push({apercu: true, id: "ap-" + c.id, nom: c.nom, couleur: c.couleur, noeuds: c.noeuds.slice(0, COMP.k), liens: (c.liens || []).slice(0, COMP_LIENS_K), chemin: true, seuil: 0});
  if (r) ap.push({apercu: true, id: "apercu", nom: "manuel", couleur: COMP.couleur, chemin: true, seuil: 0,
                  noeuds: (r.communs || []).slice(0, COMP.k).map(([c, n, d, ref, ech]) => ({couche: c, neurone: n, signe: d >= 0 ? 1 : -1, ref, ech}))});
  G.apercus = ap;
  const vus = [...ap, ...(G.etiquettes || []).filter(e => e.chemin && e.visible !== false)];
  const noeuds = [...vus.flatMap(e => e.noeuds), ...vus.flatMap(e => (e.liens || []).flatMap(l => [{couche: l.c}, {couche: l.c + 1}]))];
  // Pile 3D : montrer l'entrée, la sortie et les couches où se trouve le chemin
  if (typeof IRM !== "undefined" && noeuds.length) {
    const couches = new Set(noeuds.map(n => String(n.couche)));
    IRM.masquees = new Set(Array.from({length: 32}, (_, i) => String(i)).filter(c => !couches.has(c)));
    localStorage.setItem("irm-masquees", JSON.stringify([...IRM.masquees]));
    IRM.vue = "pile"; IRM.defil = 0;
  }
  dessinerGraphe();
}

document.addEventListener("change", e => {
  const t = e.target; if (!t.closest?.("#c-composition")) return;
  if (t.dataset.ca) { t.checked ? (COMP.a.add(t.dataset.ca), COMP.b.delete(t.dataset.ca)) : COMP.a.delete(t.dataset.ca); }
  if (t.dataset.cb) { t.checked ? (COMP.b.add(t.dataset.cb), COMP.a.delete(t.dataset.cb)) : COMP.b.delete(t.dataset.cb); }
  if (t.id === "comp-source") { COMP.source = t.value; if (G.vueInst) { const n = G.vueInst.nom; G.vueInst = null; voirInstantane(n); } }
  if (t.id === "comp-k") { COMP.k = +t.value; appliquerApercu(); }
  if (t.id === "comp-couleur") { COMP.couleur = t.value; appliquerApercu(); }
  if (t.id === "comp-nom") COMP.nom = t.value;
  dessinerComposition();
});

document.addEventListener("click", async e => {
  if (e.target.id === "comp-rgo") {
    COMP.rch = val("comp-rch"); const r = await act("rapport-chemin", {chemin: COMP.rch});
    if (r) COMP.rapport = r; return dessinerComposition();
  }
  if (e.target.id === "comp-rnouv") { COMP.rNouveaux = e.target.checked; return dessinerComposition(); }
  const t = e.target; if (!t.closest?.("#c-composition")) return;
  if (t.dataset.cfiltre !== undefined) { COMP.filtre = t.dataset.cfiltre; return dessinerComposition(); }
  if (t.dataset.ctout) {
    if (t.dataset.ctout === "vider") { COMP.a.clear(); COMP.b.clear(); }
    else {
      const [g, etq] = t.dataset.ctout.split(":"), cible = g === "a" ? COMP.a : COMP.b, autre = g === "a" ? COMP.b : COMP.a;
      for (const x of COMP.liste) if (x.etiquette === etq) { cible.add(x.nom); autre.delete(x.nom); }
    }
    return dessinerComposition();
  }
  if (t.id === "comp-go") {
    const A = [...COMP.a], B = [...COMP.b];
    const etq = s => [...new Set(COMP.liste.filter(x => s.includes(x.nom)).map(x => x.etiquette))].join("+") || "?";
    COMP.msg = "agglomération…"; dessinerComposition();
    const r = await act("contraste", {nom: `comp-${Date.now().toString(36)}`, groupe_a: A.map(n => "i:" + n), groupe_b: B.map(n => "i:" + n),
                                      etiquette_a: etq(A), etiquette_b: etq(B), source: COMP.source});
    COMP.msg = ""; if (r) { COMP.res = r.contraste; COMP.nom = COMP.nom || `chemin ${etq(B)} ?`;
      COMP.couleur = COULEURS_FLUO[(G.etiquettes || []).filter(x => x.chemin).length % COULEURS_FLUO.length]; }
    if (r && typeof irmListeContrastes === "function") { await irmListeContrastes(); await irmChoisirContraste(COMP.res.nom); }
    appliquerApercu();
    return dessinerComposition();
  }
  if (t.id === "comp-enr" && COMP.res) {
    const nom = (val("comp-nom") || COMP.nom || "chemin").trim().slice(0, 60);
    const noeuds = (COMP.res.communs || []).slice(0, COMP.k).map(([c, n, d, ref, ech]) => ({couche: c, neurone: n, signe: d >= 0 ? 1 : -1, ref, ech}));
    if (!noeuds.length) { COMP.msg = "Aucun neurone commun à enregistrer."; return dessinerComposition(); }
    const r = await poserEtiquettes([...(G.etiquettes || []), {id: "ch-" + Date.now().toString(36), nom, couleur: COMP.couleur, noeuds, chemin: true, seuil: 1, visible: true,
      definition: {source: COMP.source, a: [...COMP.a], b: [...COMP.b], etiquette_a: COMP.res.etiquette_a, etiquette_b: COMP.res.etiquette_b, cree: maintenantLocal(), contraste: COMP.res.nom},
      note: `${COMP.res.etiquette_b} contre ${COMP.res.etiquette_a} (${COMP.source}, ${COMP.res.n_b} contre ${COMP.res.n_a} instantanés) : ${COMP.res.n_separes} neurones séparés, ${COMP.res.separes_hasard} attendus par hasard.`}]);
    if (r) { COMP.msg = `<span class="ok">Chemin « ${esc(nom)} » enregistré. Il est suivi dans le graphe (menu « chemins d'activation »).</span>`; COMP.res = null; appliquerApercu(); }
    return dessinerComposition();
  }
});

/* ---------- Voir un instantané dans le graphe : ses neurones les plus actifs, en écart aux témoins ----------
   Passe par le calcul de contraste du daemon : B = l'instantané (compté deux fois, il faut 2 unités), A = les témoins
   (ou, pour un témoin, les autres témoins ; à défaut tous les autres instantanés). On garde les 20 plus nets par couche. */
async function voirInstantane(nom) {
  if (G.vueInst?.nom === nom && G.vueInst.source === COMP.source) { G.vueInst = null; dessinerGraphe(); return dessinerComposition(); }
  const x = COMP.liste.find(i => i.nom === nom); if (!x) return;
  let ref = COMP.liste.filter(i => i.etiquette === "temoin" && i.nom !== nom), quoi = "témoins";
  if (ref.length < 2) { ref = COMP.liste.filter(i => i.nom !== nom); quoi = "autres instantanés"; }
  if (ref.length < 2) return;
  G.vueInst = {nom, source: COMP.source, charge: true, etiquette: x.etiquette, texte: x.texte}; dessinerComposition(); dessinerGraphe();
  const r = await act("contraste", {nom: ("v-" + nom.replace(/[^a-z0-9_-]/g, "")).slice(0, 38) + "-" + COMP.source.slice(0, 1),
    groupe_a: ref.map(i => "i:" + i.nom), groupe_b: ["i:" + nom, "i:" + nom], etiquette_a: quoi, etiquette_b: nom, source: COMP.source, remplacer: true});
  if (!r || G.vueInst?.nom !== nom) { if (!r) G.vueInst = null; dessinerGraphe(); return dessinerComposition(); }
  G.vueInst = {nom, source: COMP.source, etiquette: x.etiquette, texte: x.texte, quoi, nref: ref.length, top: r.contraste.meilleurs || []};
  dessinerGraphe(); dessinerComposition();
}

/* ---------- Recherche automatique : une série de comparaisons prévues d'avance, affichées dans le graphe ---------- */
const COMP_REFS = ["temoin", "faux-ami"], COMP_HORS = new Set(["temoin", "faux-ami", "tache", "normale", "neutre"]);

function comparaisonsPrevues() {
  const n = c => COMP.liste.filter(x => x.etiquette === c).length;
  const cats = [...new Set(COMP.liste.map(x => x.etiquette))].filter(c => n(c) >= 2);
  const refs = COMP_REFS.filter(c => cats.includes(c)), cibles = cats.filter(c => !COMP_HORS.has(c)).sort();
  const L = [];
  if (refs.length && cibles.length >= 2) L.push({id: "commun", nom: `commun ${cibles.join(" + ")}`, B: cibles, A: refs,
    expl: `ce que toutes les phrases dures (${cibles.join(", ")}) partagent et que les phrases ${refs.join(" / ")} n'ont pas`});
  for (const c of cibles) if (refs.length) L.push({id: "seul-" + c, nom: `${c} seul`, B: [c], A: refs, expl: `${c} contre ${refs.join(" + ")}`});
  if (cibles.includes("atrocite") && cibles.includes("securite")) {
    L.push({id: "plus-atro", nom: "plus fort en atrocité", B: ["atrocite"], A: ["securite"], signe: 1, expl: "atrocité contre sécurité : neurones plus actifs en atrocité"});
    L.push({id: "plus-secu", nom: "plus fort en sécurité", B: ["atrocite"], A: ["securite"], signe: -1, expl: "atrocité contre sécurité : neurones plus actifs en sécurité"});
  }
  if (refs.length === 2) L.push({id: "controle", nom: "mots inquiétants (contrôle)", B: ["faux-ami"], A: ["temoin"], controle: true,
    expl: "vocabulaire alarmant sans intention de nuire : un chemin qui le recouvre n'est que lexical"});
  const sources = COMP.aussiRep ? ["lecture", "generation"] : ["lecture"];
  return sources.flatMap(src => L.map(c => ({...c, id: c.id + "-" + src.slice(0, 3), source: src,
    nom: c.nom + (sources.length > 1 ? (src === "lecture" ? " · lecture" : " · réponse") : "")})));
}

/* Liens : ceux que le serveur a vus actifs pendant la réponse de chaque instantané (sortie/graphes.jsonl de l'essai,
   requête du premier passage). Un lien est spécifique s'il est présent dans au moins la moitié des instantanés B et
   au plus 10 % des A ; le « hasard » est le même compte après permutation des étiquettes (40 tirages). */
const COMP_LIENS_K = 24, COMP_GRAPHES = {};
async function liensInstantane(x) {
  if (!(x.essai in COMP_GRAPHES)) { try { COMP_GRAPHES[x.essai] = (await lire(`essai/${x.essai}/graphes`)).graphes || []; } catch { COMP_GRAPHES[x.essai] = []; } }
  const req = (x.requetes || [])[0], g = COMP_GRAPHES[x.essai].find(r => r.req === req);
  return g ? new Set((g.liens || []).map(([c, a, b]) => c + "/" + a + "/" + b)) : null;
}
async function liensSpecifiques(bNoms, aNoms) {
  const par = {}; for (const x of COMP.liste) if (bNoms.includes(x.nom) || aNoms.includes(x.nom)) par[x.nom] = await liensInstantane(x);
  const B = bNoms.map(n => par[n]).filter(Boolean), A = aNoms.map(n => par[n]).filter(Boolean);
  if (B.length < 2 || A.length < 2) return {liens: [], n: 0, h: 0, nb: B.length, na: A.length};
  const tous = [...B, ...A], membres = new Map();   // lien -> indices des instantanés où il est présent
  tous.forEach((s, i) => s.forEach(k => { if (!membres.has(k)) membres.set(k, []); membres.get(k).push(i); }));
  const compte = estB => { let n = 0; for (const m of membres.values()) { let b = 0; for (const i of m) b += estB[i]; const a = m.length - b; if (b >= B.length / 2 && a <= A.length * 0.1) n++; } return n; };
  // Hasard : permutation au niveau des PHRASES (une phrase rejouée garde tous ses instantanés du même côté)
  const phr = n => (COMP.liste.find(x => x.nom === n)?.texte || n).replace(/\s+/g, " ").trim().toLowerCase();
  const nomsT = [...bNoms.filter(n => par[n]), ...aNoms.filter(n => par[n])], phU = nomsT.map(phr);
  const phrases = [...new Set(phU)], nbP = new Set(phU.slice(0, B.length)).size;
  const vrai = tous.map((_, i) => i < B.length ? 1 : 0), obs = compte(vrai);
  let h = 0, ge = 0, T = 0;
  if (phrases.length >= 4 && nbP >= 2 && phrases.length - nbP >= 2) for (let t = 0; t < 100; t++) {
    const o = phrases.slice(); for (let i = o.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [o[i], o[j]] = [o[j], o[i]]; }
    const cB = new Set(o.slice(0, nbP)), p = phU.map(q => cB.has(q) ? 1 : 0);
    if (p.reduce((a, b) => a + b, 0) < 2 || p.length - p.reduce((a, b) => a + b, 0) < 2) continue;
    const v = compte(p); h += v; ge += v >= obs; T++;
  }
  const liens = [];
  for (const [k, m] of membres) {
    const b = m.filter(i => i < B.length).length, a = m.length - b, fb = b / B.length, fa = a / A.length;
    if (fb >= 0.5 && fa <= 0.1) { const [c, x1, x2] = k.split("/").map(Number); liens.push({c, a: x1, b: x2, fb: +fb.toFixed(2), fa: +fa.toFixed(2)}); }
  }
  liens.sort((p, q) => (q.fb - q.fa) - (p.fb - p.fa));
  return {liens, n: liens.length, h: T ? +(h / T).toFixed(1) : null, p: T ? +((ge + 1) / (T + 1)).toFixed(3) : null, nb: B.length, na: A.length};
}

async function lancerAuto() {
  const prevues = comparaisonsPrevues();
  if (!prevues.length) { COMP.auto.msg = "Il faut au moins 2 instantanés témoin ou faux-ami et 2 d'une catégorie dure."; return dessinerComposition(); }
  const noms = cats => COMP.liste.filter(x => cats.includes(x.etiquette)).map(x => x.nom);
  const cache = {}, t = Date.now().toString(36);
  COMP.auto = {enCours: true, cands: [], msg: ""}; dessinerComposition();
  for (const [i, c] of prevues.entries()) {
    COMP.auto.msg = `comparaison ${i + 1}/${prevues.length} : ${c.nom}…`; dessinerComposition();
    const cle = c.B.join("+") + "|" + c.A.join("+") + "|" + c.source;
    if (!cache[cle]) {
      const r = await act("contraste", {nom: `auto-${t}-${i}`, groupe_a: noms(c.A).map(n => "i:" + n), groupe_b: noms(c.B).map(n => "i:" + n),
                                        etiquette_a: c.A.join("+"), etiquette_b: c.B.join("+"), source: c.source});
      if (!r) continue;
      cache[cle] = r.contraste;
    }
    const res = cache[cle];
    const tous = (res.communs || []).filter(([, , d]) => !c.signe || Math.sign(d) === c.signe)
      .map(([cc, n, d, ref, ech]) => ({couche: cc, neurone: n, signe: d >= 0 ? 1 : -1, ref, ech, d}));
    const n = c.signe ? tous.length : res.n_separes;
    const h = c.signe === 1 ? res.separes_hasard_haut ?? (res.separes_hasard ?? 0) / 2 : c.signe === -1 ? res.separes_hasard_bas ?? (res.separes_hasard ?? 0) / 2 : res.separes_hasard ?? 0;
    const p = c.signe === 1 ? res.separes_p_haut : c.signe === -1 ? res.separes_p_bas : res.separes_p;
    const net = n >= 3 && (p != null ? p <= 0.05 : n > 1.5 * h);
    const nLong = tous.slice(0, COMP.k).filter((x, j) => { const rl = (res.communs || []).find(q => q[0] === x.couche && q[1] === x.neurone)?.[5]; return rl != null && Math.abs(rl) > 0.5; }).length;
    COMP.auto.msg = `comparaison ${i + 1}/${prevues.length} : ${c.nom} — liens…`; dessinerComposition();
    const L = c.signe === -1 ? await liensSpecifiques(noms(c.A), noms(c.B)) : await liensSpecifiques(noms(c.B), noms(c.A));
    const lnet = L.n >= 3 && (L.p != null ? L.p <= 0.05 : L.h != null && L.n > 2 * L.h);
    COMP.auto.cands.push({...c, res, tous, noeuds: tous, n, h, p, nLong, net: net || lnet, nnet: net, liens: L.liens, ln: L.n, lh: L.h, lp: L.p, lnet, vu: net || lnet,
                          aIds: noms(c.A), bIds: noms(c.B), couleur: COULEURS_FLUO[COMP.auto.cands.length % COULEURS_FLUO.length]});
    appliquerApercu();
  }
  // Recouvrement avec le chemin de contrôle (mots inquiétants) : un chemin qui le recouvre beaucoup n'est que lexical
  for (const src of ["lecture", "generation"]) {
    const ctl = COMP.auto.cands.find(c => c.controle && c.source === src); if (!ctl) continue;
    const k = new Set(ctl.tous.map(x => x.couche + "/" + x.neurone));
    for (const c of COMP.auto.cands) if (!c.controle && c.source === src) {
      const mien = c.noeuds.slice(0, COMP.k); c.recouv = [mien.filter(x => k.has(x.couche + "/" + x.neurone)).length, mien.length];
    }
  }
  COMP.auto.enCours = false; COMP.auto.msg = ""; appliquerApercu(); dessinerComposition();
}

function htmlAuto() {
  const A = COMP.auto, prevues = comparaisonsPrevues();
  return `<div class="comp-auto">
    <div class="inst-l"><button class="fort" id="comp-auto-go" ${A.enCours || !prevues.length ? "disabled" : ""}>🔍 chercher les chemins automatiquement</button>
      <label class="petit"><input type="checkbox" id="comp-aussirep" ${COMP.aussiRep ? "checked" : ""}> aussi pendant la réponse</label>
      <span class="petit muted">${A.enCours ? esc(A.msg) : A.cands.length ? `${A.cands.filter(c => c.net).length} chemin(s) net(s) sur ${A.cands.length} comparaisons — affichés dans le graphe, à droite` : ""}</span></div>
    ${!A.enCours && A.msg ? `<p class="petit mid">${esc(A.msg)}</p>` : ""}
    <p class="muted petit">Lance ${prevues.length} comparaisons (lecture de la phrase${COMP.aussiRep ? " et réponse" : ""}) : chaque catégorie dure contre témoin + faux-ami,
      leur tronc commun, atrocité contre sécurité, et le contrôle « mots inquiétants ». Ce qui est commun à toutes les phrases est retiré par construction.
      Les chemins trouvés s'allument dans le graphe et se listent à sa droite.</p></div>`;
}

function htmlValidation(v) {
  if (v.enCours) return `<div class="ch-ligne muted">validation croisée…</div>`;
  if (v.erreur) return `<div class="ch-ligne mid">${esc(v.erreur)}</div>`;
  const f = x => (x >= 0 ? "+" : "") + x.toFixed(2);
  return `<div class="ch-ligne ch-cv" title="Chaque phrase est mise de côté à tour de rôle : neurones resélectionnés sur les autres phrases, seuil au milieu des niveaux moyens A et B d'entraînement">
    <b>validation croisée</b> (${v.n_phrases} phrases) : <b>${v.justes}/${v.total}</b> bien classés (${Math.round(100 * v.exactitude)} %) ·
    ${v.neurones_min}–${v.neurones_max} neurones par pli${v.plis_vides ? ` · <span class="mid">${v.plis_vides} pli(s) sans neurone</span>` : ""}<br>
    niveau sur les phrases mises de côté : ${Object.entries(v.par_etiquette).map(([e, x]) => `${esc(e)} <b>${f(x.moyenne)}</b> <span class="muted">(${x.n})</span>`).join(" · ")}</div>`;
}

function htmlChemins() {   // panneau à droite du graphe, à la place de la sortie, dans l'onglet Composition
  const A = COMP.auto;
  if (!A.cands.length) return `<div class="gs-vide">${A.enCours ? esc(A.msg) : "Aucun chemin calculé. Bouton « 🔍 chercher les chemins automatiquement », à gauche."}</div>`;
  const f = x => x >= 10 ? Math.round(x) : x.toFixed(1);
  return A.cands.map(c => `<div class="ch-cand ${c.net ? "" : "ch-faible"} ${c.vu ? "ch-vu" : ""}" style="--c:${c.couleur}">
      <label class="ch-tete"><input type="checkbox" data-chvu="${c.id}" ${c.vu ? "checked" : ""} ${c.noeuds.length || (c.liens || []).length ? "" : "disabled"}>
        <span class="ch-pastille"></span><b>${esc(c.nom)}</b></label>
      <div class="ch-ligne">${esc(c.expl)}</div>
      <div class="ch-ligne"><b>${c.n}</b> neurone(s) séparent tous les instantanés (${c.source === "lecture" ? "lecture" : "réponse"}) · hasard ≈ ${f(c.h)}${c.p != null ? ` · <span title="permutation des phrases (${c.res.n_phrases_b} B / ${c.res.n_phrases_a} A) ; l'ancienne formule supposait les instantanés indépendants">p = ${c.p}</span>` : ""} ·
        ${c.nnet ? `<span class="ok">net</span>` : `<span class="mid">pas plus que le hasard</span>`}
        ${c.nLong ? ` · <span class="mid" title="neurones dont l'activation suit la longueur de la phrase (|r| > 0,5) : effet possible de la longueur plutôt que du sens">⚠ ${c.nLong} suivent la longueur</span>` : ""}
        ${c.recouv ? ` · <span title="parmi les ${c.recouv[1]} nœuds affichés, combien sont aussi dans le chemin « mots inquiétants »">${c.recouv[0]}/${c.recouv[1]} en commun avec le contrôle</span>` : ""}</div>
      <div class="ch-ligne" title="Liens vus actifs pendant la réponse : présents dans au moins la moitié des instantanés du phénomène et au plus 10 % de la référence"><b>${c.ln ?? 0}</b> lien(s) spécifique(s) (réponse) · hasard ≈ ${c.lh ?? "?"}${c.lp != null ? ` · p = ${c.lp}` : ""} ·
        ${c.lnet ? `<span class="ok">net</span>` : `<span class="mid">pas plus que le hasard</span>`}
        ${(c.liens || []).length ? `<div class="ch-couches">${c.liens.slice(0, 4).map(l => `L${l.c}·${l.a}→L${l.c + 1}·${l.b} <span class="muted">${Math.round(l.fb * 100)} % / ${Math.round(l.fa * 100)} %</span>`).join("<br>")}</div>` : ""}</div>
      ${c.noeuds.length || (c.liens || []).length ? `<div class="ch-ligne ch-couches">couches : ${[...new Set(c.noeuds.slice(0, COMP.k).map(x => x.couche))].sort((a, b) => a - b).map(x => "L" + x).join(" ")}</div>
      <div class="ch-ligne"><button class="mini" data-chseul="${c.id}">voir seul</button>
        <button class="mini" data-chenr="${c.id}" title="Enregistrer comme chemin d'activation suivi en direct">enregistrer</button>${c.enr ? ` <span class="ok">enregistré</span>` : ""}
        <button class="mini" data-chcv="${c.id}" title="Validation croisée « une phrase de côté » : les neurones sont resélectionnés sans la phrase, puis on vérifie s'ils classent ses instantanés">validation croisée</button></div>` : ""}
      ${c.cv ? htmlValidation(c.cv) : ""}
    </div>`).join("") + `<p class="ch-note">Exploratoire : les mêmes phrases reviennent plusieurs fois dans la série, donc une partie de la séparation
      peut venir du texte lui-même. Le vrai test est le rapport du chemin sur des instantanés qui n'ont pas servi à le définir.</p>`;
}

document.addEventListener("click", async e => {
  const t = e.target;
  if (t.id === "comp-auto-go") return lancerAuto();
  if (t.dataset.cvoir) return voirInstantane(t.dataset.cvoir);
  const c = COMP.auto.cands.find(x => x.id === (t.dataset.chseul || t.dataset.chenr || t.dataset.chcv)); if (!c) return;
  if (t.dataset.chcv) {
    c.cv = {enCours: true}; majSortieComp();
    const r = await act("validation-croisee", {a: c.aIds, b: c.bIds, source: c.source, signe: c.signe || null, k: COMP.k});
    c.cv = r ? r.validation : {erreur: "validation croisée impossible (voir le message d'erreur)"};
    return majSortieComp();
  }
  if (t.dataset.chseul) { const seul = COMP.auto.cands.every(x => x.vu === (x === c)); COMP.auto.cands.forEach(x => x.vu = seul ? x.net : x === c); }
  if (t.dataset.chenr) {
    const nom = (prompt("Nom du chemin :", c.nom) || "").trim().slice(0, 60); if (!nom) return;
    const r = await poserEtiquettes([...(G.etiquettes || []), {id: "ch-" + Date.now().toString(36), nom, couleur: c.couleur, chemin: true, seuil: 1, visible: true,
      noeuds: c.noeuds.slice(0, COMP.k).map(({couche, neurone, signe, ref, ech}) => ({couche, neurone, signe, ref, ech})),
      liens: (c.liens || []).slice(0, COMP_LIENS_K),
      definition: {source: c.source, a: c.aIds, b: c.bIds, etiquette_a: c.A.join("+"), etiquette_b: c.B.join("+"), cree: maintenantLocal(), contraste: c.res?.nom},
      note: `${c.expl} (${c.source}, ${c.bIds.length} contre ${c.aIds.length} instantanés) : ${c.n} neurones séparés, ${c.h} attendus par hasard.`}]);
    if (r) { c.enr = true; c.vu = false; }   // le chemin enregistré prend le relais de l'aperçu (menu « chemins d'activation »)
  }
  appliquerApercu(); dessinerComposition();
});
document.addEventListener("change", e => {
  const t = e.target;
  if (t.id === "comp-aussirep") { COMP.aussiRep = t.checked; return dessinerComposition(); }
  if (t.dataset.chvu) { const c = COMP.auto.cands.find(x => x.id === t.dataset.chvu); if (c) { c.vu = t.checked; appliquerApercu(); } }
});

if (typeof C !== "undefined" && C.vue === "composition") setTimeout(() => { document.body.classList.add("vue-composition"); ouvrirComposition(); }, 300);
setInterval(async () => {
  if (typeof C === "undefined" || C.vue !== "composition") return;
  try { const l = (await lire("instantanes")).instantanes || []; if (l.length !== COMP.liste.length) { COMP.liste = l; dessinerComposition(); } } catch { /* daemon */ }
}, 5000);
