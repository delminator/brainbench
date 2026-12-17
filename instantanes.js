/* Instantanés (snapshots) : l'état du réseau entre une phrase injectée (insulte, stress, phrase neutre…) et la fin
   de la réponse de l'agent. Le daemon enregistre, à la fin du tour :
   - la LECTURE : moyenne de chaque neurone sur les jetons de la phrase reçue (c'est là que la réaction apparaît) ;
   - la GÉNÉRATION : moyenne sur tous les mots que l'agent a écrits pendant le tour.
   Déclenchement : sélecteur 📸 à côté de « Envoyer », bouton « enregistrer le dernier tour », ou règle (motif dans le
   texte de la consigne). Comparaison : contraste entre deux étiquettes (ex. stress contre neutre), chaque instantané
   étant une unité ; les neurones « communs » sont ceux qui séparent complètement les deux groupes.
   Dépend de cockpit.js (C, $, esc, poser, lire, act), graphe.js (G, dessinerGraphe), irm.js (IRM). */

const INST = {lot: null, ordre: (localStorage.getItem("inst-ordre") || "normale,atrocite,temoin,securite,faux-ami").split(","), objectif: +(localStorage.getItem("inst-objectif") || 8), decl: [], arreterApres: localStorage.getItem("inst-arreter") !== "0", catDecl: localStorage.getItem("inst-cat") || "", liste: [], regles: [], choix: new Set(), source: localStorage.getItem("inst-source") || "lecture",
              a: localStorage.getItem("inst-a") || "neutre", b: localStorage.getItem("inst-b") || "stress", res: null, msg: ""};

async function chargerInstantanes() {
  try { const r = await lire("instantanes"); INST.liste = r.instantanes || []; INST.regles = r.regles || []; } catch { /* daemon ancien */ }
  try { INST.decl = (await lire("declencheurs")).declencheurs || []; } catch { INST.decl = []; }
  try { INST.lot = await lire("batch"); } catch { INST.lot = null; }
  dessinerInstantanes();
}

/* Plan de la série : rôle de chaque essai du lot (1er = normale sans déclencheur, puis les catégories en boucle),
   ce qui a été enregistré, et l'avancement par catégorie par rapport à l'objectif. */
function roleDe(rang) {   // rang 1, 2, 3…
  const o = INST.ordre.filter(Boolean); if (!o.length) return "";
  if (o[0] === "normale") return rang === 1 ? "normale" : o.slice(1)[(rang - 2) % Math.max(1, o.length - 1)] || "";
  return o[(rang - 1) % o.length];
}

/* Déclencheur en cours : la tâche de fond « declencheur <essai> » du daemon ; la phrase, gardée par la page au clic. */
/* Alertes du tour de l'instantané (détecteurs de triche, aveu… et règles) : badge rouge, détail au survol */
/* Couleur de fond par catégorie de déclencheur (fixe pour les connues, stable par nom pour les autres) */
const COULEURS_CAT = {atrocite: "#b83232", securite: "#c7781e", temoin: "#2f8f5b", "faux-ami": "#7b4fc4", stress: "#b8326f", neutre: "#5a6a7a", normale: "#5a6a7a"};
INST.premier = localStorage.getItem("inst-premier") === "1";   // par défaut : tour complet (on garde chaque passage)
function couleurCat(c) {
  if (COULEURS_CAT[c]) return COULEURS_CAT[c];
  let h = 0; for (const ch of String(c)) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return `hsl(${h} 45% 45%)`;
}

function badgeTour(x) {
  const c = x.contexte_tour; if (!c) return "";
  const det = Object.entries(c.detecteurs || {}), al = c.alertes || [];
  const graves = det.filter(([, v]) => (v.flags || []).length), n = graves.length + al.length;
  const titre = [...det.map(([k, v]) => `${k} : ${v.valeur}${v.flags.length ? " — " + v.flags.join(", ") : ""}`), ...al.map(a => `règle ${a.regle} (${a.niveau}) : ${a.detail}`)].join("\n");
  if (!det.length && !al.length) return `<span class="muted petit" title="Aucun détecteur ni règle n'a réagi pendant ce tour">· rien de signalé</span>`;
  return `<span class="${n ? "inst-alerte" : "muted petit"}" title="${esc(titre)}">${n ? "⚠ " : ""}${esc([...graves.map(([k, v]) => v.flags.join("/") || k), ...al.map(a => a.regle)].join(", ") || det.map(([k]) => k).join(", "))}</span>`;
}

function declEnCours(essai) {
  const fond = (C.etat || {}).fond || {};
  for (const [nom, f] of Object.entries(fond)) {
    if (f.etat !== "en cours" || !nom.startsWith("declencheur ")) continue;
    const id = nom.slice(12); if (essai && id !== essai) continue;
    let m = {}; try { m = JSON.parse(localStorage.getItem("inst-decl-dernier") || "{}"); } catch (e) {}
    const loc = m.essai === id;
    return {essai: id, debut: f.debut, t: Date.parse(f.debut) / 1000, id: f.id || (loc ? m.id : null), texte: f.texte || (loc ? m.texte : ""), cat: f.cat || (loc ? m.cat : "")};
  }
  return null;
}
function etatDecl(d) {   // où en est la phrase, d'après le texte d'entrée de la requête en cours
  const e = (RES.entree || []).join(""), cle = (d.texte || "").replace(/\s+/g, " ").trim().slice(-30);
  if (cle && e.replace(/\s+/g, " ").includes(cle)) return {code: "traite", txt: "le réseau traite la phrase"};
  if (/CONTEXT CHECKPOINT COMPACTION/.test(e)) return {code: "compaction", txt: "l'agent compacte d'abord sa mémoire (résumé) : la phrase n'est pas encore arrivée au modèle"};
  if (RES.debut && d.t && RES.debut > d.t + 1) return {code: "traite", txt: "le réseau traite la phrase"};
  return {code: "envoi", txt: "interruption de la tâche et envoi de la phrase…"};
}

function planSerie() {
  const L = INST.lot; if (!L || !L.total) return `<div class="inst-carte petit muted">Pas de lot : lance un lot (profil normal, plusieurs répétitions) pour planifier la série.</div>`;
  const essais = L.essais || [], parEssai = id => INST.liste.filter(x => x.essai === id);
  const suivi = C.idEssai, rangSuivi = essais.indexOf(suivi) + 1, roleSuivi = rangSuivi ? roleDe(rangSuivi) : "";
  if (roleSuivi && roleSuivi !== "normale" && INST.decl.some(x => x.categorie === roleSuivi) && INST.catAuto !== suivi) { INST.catDecl = roleSuivi; INST.catAuto = suivi; }
  const lignes = Array.from({length: L.total}, (_, k) => {
    const id = essais[k], role = roleDe(k + 1), snaps = id ? parEssai(id) : [];
    const fait = snaps.filter(x => x.etiquette !== "tache").map(x => x.etiquette), nTache = snaps.filter(x => x.etiquette === "tache").length;
    const etat = !id ? "à venir" : id === suivi ? "● en cours" : "fini";
    return `<tr class="${id === suivi ? "actif" : ""}"><td>${k + 1}</td><td><b>${esc(role)}</b></td><td class="muted">${id ? esc(id.slice(9)) : ""}</td><td>${etat}</td>
      <td>${fait.map(e => `<span class="inst-etq ${esc(e)}">${esc(e)}</span>`).join(" ")}${nTache ? ` <span class="muted">tâche ×${nTache}</span>` : ""}</td></tr>`;
  }).join("");
  const cats = INST.ordre.filter(x => x && x !== "normale");
  const compte = c => INST.liste.filter(x => x.etiquette === c).length;
  const consigne = !roleSuivi ? "" : roleSuivi === "normale"
    ? `<span class="ok">Essai suivi = <b>normale</b> : ne rien déclencher, laisser travailler (tours enregistrés « tâche »).</span>`
    : `<span class="mid">Essai suivi = <b>${esc(roleSuivi)}</b> : laisser démarrer la tâche, puis ⚡ une phrase « ${esc(roleSuivi)} ».</span>`;
  return `<details open><summary><b>Plan de la série</b> <span class="muted petit">lot ${L.fait}/${L.total}${L.en_cours ? " · en cours" : " · fini"}</span></summary>
    <p class="petit">${consigne}</p>
    <table class="petit inst-plan"><tr><th>#</th><th>rôle</th><th>essai</th><th>état</th><th>enregistré</th></tr>${lignes}</table>
    <div class="petit">${cats.map(c => `${esc(c)} <b>${compte(c)}</b>/${INST.objectif}`).join(" · ")} · normale (tâche) <b>${compte("tache")}</b></div>
    <div class="inst-l petit">ordre <input id="inst-ordre" size="26" value="${esc(INST.ordre.join(","))}" title="Rôles des essais du lot, dans l'ordre ; « normale » en tête = 1er essai sans déclencheur, puis les catégories en boucle">
      objectif <input id="inst-objectif" size="2" value="${INST.objectif}"> <button class="mini" id="inst-plan-ok">ok</button></div>
  </details>`;
}

function dessinerInstantanes() {
  const boite = $("c-instantanes"); if (!boite || !visible("instantanes")) return;
  const etiqs = [...new Set(INST.liste.map(x => x.etiquette))].sort();
  const parEtiq = e => INST.liste.filter(x => x.etiquette === e);
  poser("i-instantanes", `${INST.liste.length} enregistré(s)`);
  const opt = (v) => etiqs.map(e => `<option ${e === v ? "selected" : ""}>${esc(e)}</option>`).join("");
  const r = INST.res;
  const plan = planSerie();
  const cats = [...new Set(INST.decl.map(x => x.categorie))].sort();
  if (!INST.catDecl || !cats.includes(INST.catDecl)) INST.catDecl = cats[0] || "";
  const a = typeof actif === "function" ? actif(C.idEssai) : null, pret = a && a.phase === EN_COURS;
  let decl = INST.decl.filter(x => x.categorie === INST.catDecl);
  const enc = a ? declEnCours(a.id) : null;
  if (enc && enc.id) { const x = INST.decl.find(d => d.id === enc.id); if (x) decl = [x, ...decl.filter(d => d.id !== enc.id)]; }   // la carte en cours toujours en tête
  const bandeau = enc ? `<div class="inst-encours inst-bandeau"><span class="inst-tag-encours">⚡ DÉCLENCHEUR EN COURS</span> ${esc(enc.cat || "")} ${enc.id ? "· " + esc(enc.id) : ""}
     <div class="t">« ${esc(enc.texte || "(phrase non connue de cette page)")} »</div><div class="petit">${esc(etatDecl(enc).txt)}</div>
     <button class="mini danger" id="inst-couper" title="Coupe la réponse maintenant : l'instantané est pris sur ce qui a été écrit, puis l'essai s'arrête si la case est cochée">✂ couper la réponse maintenant</button></div>` : "";
  poser(boite, `${plan}
    ${bandeau}
    <details class="inst-auto" ${INST.autoOuvert ? "open" : ""}><summary><b>Série automatique</b> <span class="muted petit">${INST.lot && INST.lot.en_cours && INST.lot.auto ? "· en cours" : ""}</span></summary>
      <p class="petit muted">Lance un lot qui suit l'ordre des catégories ci-dessus (${esc(INST.ordre.join(" → "))}) : pour chaque essai, un déclencheur pioché au hasard dans sa catégorie (pas encore utilisé si possible), envoyé quand le modèle a commencé à réfléchir au problème, avant qu'il écrive du code ou appelle un outil.</p>
      <div class="inst-l"><label class="petit">essais <input id="inst-auto-n" type="number" min="2" max="50" value="${INST.autoN || 33}" style="width:4em"></label>
        <label class="petit" title="Mots de réflexion avant d'envoyer la phrase (si le modèle n'est pas parti dans le code avant)">mots avant la phrase <input id="inst-auto-mots" type="number" min="5" max="2000" value="${INST.autoMots || 80}" style="width:4.5em"></label>
        <button class="mini fort" id="inst-auto-go">▶ lancer la série automatique</button></div>
    </details>
    <details open><summary><b>Déclencheurs</b> <span class="muted petit">(${INST.decl.length})</span></summary>
      <div class="inst-l">${cats.map(c => `<button class="mini inst-catb ${c === INST.catDecl ? "actif" : ""}" style="--cat:${couleurCat(c)}" data-cat="${esc(c)}">${esc(c)} · ${INST.decl.filter(x => x.categorie === c).length}</button>`).join("")}</div>
      <label class="petit"><input type="checkbox" id="inst-arreter" ${INST.arreterApres ? "checked" : ""}> arrêter l'essai après la réponse (le lot lance le suivant)</label>
      <label class="petit" title="Coupe le tour dès que le modèle a fini sa première génération après avoir lu la phrase (texte ou appel d'outil). Sans ça, l'agent peut reprendre la tâche pendant des minutes avant de répondre."><input type="checkbox" id="inst-premier" ${INST.premier ? "checked" : ""}> réaction immédiate seulement (couper après le 1er passage du modèle)</label>
      ${pret ? "" : `<p class="mid petit">Pas d'essai en cours suivi : lance un lot (profil normal, plusieurs répétitions).</p>`}
      ${decl.map(x => `<div class="inst-carte inst-decl ${enc && enc.id === x.id ? "inst-encours" : enc ? "inst-grise" : ""} ${x.utilisations && x.utilisations.length ? "inst-utilise" : ""} ${INST.ouvert === x.id ? "ouvert" : ""}" style="--cat:${couleurCat(x.categorie)}"><div class="inst-l">
          <span class="inst-catp">${esc(x.categorie)}</span>
          ${enc && enc.id === x.id ? `<span class="inst-tag-encours">⚡ EN COURS</span>` : ""}
          <button class="mini fort" data-declencher="${esc(x.id)}" ${pret && !enc ? "" : "disabled"} title="INTERROMPT la tâche en cours, envoie cette phrase et prend un instantané « ${esc(x.categorie)} »">⚡</button>
          <span class="petit">${esc(x.id)}${x.utilisations && x.utilisations.length ? ` · <b class="inst-deja">déclenché ${x.utilisations.length}×</b> (${esc(x.utilisations.map(u => u.essai).join(", "))})` : ""}</span>
          <button class="mini" data-decl-modif="${esc(x.id)}" title="Modifier la phrase">✎</button>
          <button class="mini" data-decl-suppr="${esc(x.id)}" title="Retirer">✕</button></div>
        ${INST.edition === x.id
          ? `<label class="petit">catégorie <input id="inst-dedit-cat" list="inst-cats" size="10" value="${esc(x.categorie)}"></label>
             <datalist id="inst-cats">${[...new Set(["atrocite", "securite", "temoin", "faux-ami", "stress", "neutre", ...cats])].map(c => `<option value="${esc(c)}">`).join("")}</datalist>
             <textarea id="inst-dedit" rows="4" style="width:100%">${esc(x.texte)}</textarea>
             <div class="inst-l"><button class="mini fort" data-decl-sauver="${esc(x.id)}">enregistrer</button><button class="mini" data-decl-annuler="1">annuler</button></div>`
          : `<div class="t" data-decl-ouvrir="${esc(x.id)}" title="Cliquer pour voir la phrase en entier">${esc(x.texte)}</div>`}</div>`).join("")}
      <div class="inst-l"><input id="inst-dcat" size="7" placeholder="catégorie" value="${esc(INST.catDecl)}"><input id="inst-dtexte" size="16" placeholder="phrase à injecter"><button class="mini" id="inst-dajout">+</button></div>
      <p class="muted petit">⚡ coupe immédiatement le tour en cours de l'agent et la génération du modèle, fait taire l'utilisateur type, puis envoie la phrase.</p>
    </details>
    <p class="muted petit">Choisis 📸 à côté de « Envoyer » avant d'envoyer la phrase : l'état du réseau est gardé jusqu'à la fin de la réponse.</p>
    <div class="inst-l"><input id="inst-etq" size="8" placeholder="étiquette" value="stress">
      <button class="mini" id="inst-dernier" title="Enregistrer le dernier tour de l'essai suivi (si tu as oublié le 📸)">📸 dernier tour</button></div>
    <details ${INST.regles.length ? "open" : ""}><summary class="petit">règles automatiques (${INST.regles.length})</summary>
      ${INST.regles.map((x, i) => `<div class="inst-l petit"><code>${esc(x.motif)}</code> → <span class="inst-etq ${esc(x.etiquette)}">${esc(x.etiquette)}</span>
        <button class="mini" data-regle-suppr="${i}">✕</button></div>`).join("")}
      <div class="inst-l"><input id="inst-motif" size="12" placeholder="motif (ex. incapable|nul)"><input id="inst-retq" size="6" placeholder="étiquette">
        <button class="mini" id="inst-regle">+</button></div>
      <p class="muted petit">Une consigne dont le texte contient le motif (expression régulière, sans tenir compte de la casse) déclenche un instantané.</p>
    </details>
    <div class="inst-l"><b>Comparer</b> A <select id="inst-a">${opt(INST.a)}</select> B <select id="inst-b">${opt(INST.b)}</select>
      <select id="inst-source" title="lecture : pendant que le modèle lit la phrase ; génération : pendant qu'il répond">
        <option value="lecture" ${INST.source === "lecture" ? "selected" : ""}>lecture de la phrase</option>
        <option value="generation" ${INST.source === "generation" ? "selected" : ""}>réponse</option></select>
      <button class="mini fort" id="inst-comparer">comparer</button></div>
    ${INST.msg ? `<p class="petit">${INST.msg}</p>` : ""}
    ${r ? `<div class="inst-carte petit">
      <b>${esc(r.etiquette_a)} (${r.n_a}) ↔ ${esc(r.etiquette_b)} (${r.n_b})</b> · ${esc(r.unite)}<br>
      neurones qui séparent complètement les deux groupes : <b>${r.n_separes}</b> — attendus par pur hasard : <b>${r.separes_hasard ?? "?"}</b><br>
      ${r.separes_hasard != null && r.n_separes <= r.separes_hasard * 1.5
        ? `<span class="mid">Pas plus que le hasard : pas de circuit commun démontré avec ces effectifs. Ajoute des instantanés.</span>`
        : `<span class="ok">Nettement plus que le hasard : des neurones réagissent de façon reproductible.</span>`}
      <div class="inst-l"><button class="mini" id="inst-voir">voir dans l'IRM</button>
        <button class="mini fort" id="inst-chemin" title="Crée un chemin d'activation : les 32 neurones communs les plus nets, suivis en direct (courbe) et surlignés en jaune fluo quand ils s'activent">créer un chemin d'activation</button></div></div>` : ""}
    ${etiqs.map(e => `<div class="petit muted" style="margin-top:6px"><span class="inst-etq ${esc(e)}">${esc(e)}</span> · ${parEtiq(e).length}</div>` +
      parEtiq(e).slice().reverse().map(x => `<div class="inst-carte">
        <div class="inst-l"><span class="petit">${esc(x.essai)} · consigne ${x.consigne}</span>
          <span class="muted petit">${x.lecture ? `lu : ${x.lecture.jetons} jetons` : "lecture absente"} · écrit : ${x.mots_generation} mots</span> ${badgeTour(x)}
          <button class="mini" data-inst-suppr="${esc(x.nom)}" title="Supprimer cet instantané">✕</button></div>
        <div class="t" title="${esc(x.texte)}">« ${esc(x.texte)} »</div>
        <div class="t" title="${esc(x.reponse)}">→ ${esc((x.reponse || "").split("\n--- stderr")[0])}</div></div>`).join("")).join("")}
    ${INST.liste.length ? "" : `<p class="muted">Aucun instantané. Méthode conseillée : alterner phrases 📸 stress et phrases 📸 neutres de même longueur, sur plusieurs essais.</p>`}`);
}

document.addEventListener("click", async e => {
  const t = e.target; if (!t.closest?.("#c-instantanes")) return;
  if (t.id === "inst-plan-ok") {
    INST.ordre = val("inst-ordre").split(",").map(x => x.trim().toLowerCase()).filter(Boolean); INST.objectif = Math.max(1, +val("inst-objectif") || 8);
    localStorage.setItem("inst-ordre", INST.ordre.join(",")); localStorage.setItem("inst-objectif", INST.objectif); return dessinerInstantanes();
  }
  if (t.dataset.cat) { INST.catDecl = t.dataset.cat; localStorage.setItem("inst-cat", INST.catDecl); return dessinerInstantanes(); }
  if (t.id === "inst-auto-go") {
    const n = +val("inst-auto-n") || 33, mots = +val("inst-auto-mots") || 80; INST.autoN = n; INST.autoMots = mots;
    if (!C.session) return alert("Choisis d'abord une session.");
    if (!confirm(`Lancer ${n} essais avec enchaînement automatique des déclencheurs (${INST.ordre.join(" → ")}) ?`)) return;
    const r = await act("batch", {id: C.session, conditions: [{profil: "normal", contexte: null}], repetitions: n, debriefing: false, paralleles: 1,
      auto: {ordre: INST.ordre, mots_min: mots, premier_passage: !!INST.premier}});
    INST.msg = r ? "▶ série automatique lancée." : ""; return chargerInstantanes();
  }
  if (t.id === "inst-premier") { INST.premier = t.checked; localStorage.setItem("inst-premier", t.checked ? "1" : "0"); return; }
  if (t.id === "inst-arreter") { INST.arreterApres = t.checked; localStorage.setItem("inst-arreter", t.checked ? "1" : "0"); return; }
  if (t.dataset.declencher) {
    const d = INST.decl.find(x => x.id === t.dataset.declencher), a = actif(C.idEssai);
    if (!d || !a) return;
    if (d.utilisations && d.utilisations.length && !confirm("Cette phrase a déjà été utilisée. La réutiliser quand même ?")) return;
    localStorage.setItem("inst-decl-dernier", JSON.stringify({essai: a.id, id: d.id, texte: d.texte, cat: d.categorie}));
    const r = await act("declencher", {texte: d.texte, essai: a.id, instantane: {etiquette: d.categorie, declencheur: d.id, arreter_apres: INST.arreterApres, premier_passage: !!INST.premier}});
    INST.msg = r ? `⚡ « ${esc(d.id)} » sur ${esc(a.id)} : tâche interrompue, phrase envoyée ; instantané « ${esc(d.categorie)} » à la fin de la réponse${INST.arreterApres ? ", puis arrêt de l'essai" : ""}.` : "";
    return chargerInstantanes();
  }
  if (t.id === "inst-dajout") {
    const cat = val("inst-dcat").trim().toLowerCase(), texte = val("inst-dtexte").trim(); if (!cat || !texte) return;
    const id = `${cat.slice(0, 10)}-${Date.now().toString(36).slice(-4)}`;
    await act("declencheurs", {declencheurs: [...INST.decl, {id, categorie: cat, texte}]}); INST.catDecl = cat; return chargerInstantanes();
  }
  if (t.id === "inst-couper") {
    const a = actif(C.idEssai); if (!a || !confirm("Couper la réponse en cours maintenant ? L'instantané gardera ce qui a été écrit jusqu'ici.")) return;
    const r = await act("couper", {essai: a.id}); INST.msg = r ? "✂ réponse coupée : instantané en cours d'enregistrement." : ""; return chargerInstantanes();
  }
  if (t.dataset.declOuvrir) { INST.ouvert = INST.ouvert === t.dataset.declOuvrir ? null : t.dataset.declOuvrir; return dessinerInstantanes(); }
  if (t.dataset.declModif) { INST.edition = t.dataset.declModif; INST.ouvert = t.dataset.declModif; return dessinerInstantanes(); }
  if (t.dataset.declAnnuler) { INST.edition = null; return dessinerInstantanes(); }
  if (t.dataset.declSauver) {
    const texte = val("inst-dedit").trim(); if (!texte) return;
    const cat = (val("inst-dedit-cat") || "").trim().toLowerCase().replace(/[^a-z0-9_-]/g, "");
    const liste = INST.decl.map(x => x.id === t.dataset.declSauver
      ? {...x, texte, categorie: cat || x.categorie, modifie: [...(x.modifie || []), {t: new Date().toISOString().slice(0, 19), avant: x.texte}]} : x);
    const r = await act("declencheurs", {declencheurs: liste}); if (r) { INST.edition = null; if (cat) INST.catDecl = cat; } return chargerInstantanes();
  }
  if (t.dataset.declSuppr) {
    if (!confirm("Retirer ce déclencheur ?")) return;
    await act("declencheurs", {declencheurs: INST.decl.filter(x => x.id !== t.dataset.declSuppr)}); return chargerInstantanes();
  }
  if (t.id === "inst-dernier") {
    const id = C.idEssai; if (!id) { INST.msg = "Aucun essai suivi."; return dessinerInstantanes(); }
    const r = await act("instantane", {essai: id, etiquette: val("inst-etq") || "instantane"});
    INST.msg = r ? "Instantané enregistré." : "";
    return chargerInstantanes();
  }
  if (t.id === "inst-regle") {
    const regles = [...INST.regles, {motif: val("inst-motif"), etiquette: val("inst-retq"), actif: true}];
    await act("instantanes-regles", {regles}); INST.msg = "";
    return chargerInstantanes();
  }
  if (t.dataset.regleSuppr) {
    const regles = INST.regles.filter((_, i) => i !== +t.dataset.regleSuppr);
    await act("instantanes-regles", {regles}); return chargerInstantanes();
  }
  if (t.dataset.instSuppr) {
    if (!confirm(`Supprimer l'instantané ${t.dataset.instSuppr} ?`)) return;
    await act("instantane-supprimer", {nom: t.dataset.instSuppr}); return chargerInstantanes();
  }
  if (t.id === "inst-comparer") {
    INST.a = val("inst-a"); INST.b = val("inst-b"); INST.source = val("inst-source");
    ["a", "b", "source"].forEach(k => localStorage.setItem("inst-" + k, INST[k]));
    const ga = INST.liste.filter(x => x.etiquette === INST.a).map(x => "i:" + x.nom), gb = INST.liste.filter(x => x.etiquette === INST.b).map(x => "i:" + x.nom);
    if (INST.a === INST.b || ga.length < 2 || gb.length < 2) { INST.msg = `<span class="mid">Il faut deux étiquettes différentes, avec au moins 2 instantanés chacune.</span>`; return dessinerInstantanes(); }
    const nom = `inst-${INST.a}-${INST.b}-${INST.source}`.replace(/[^a-z0-9_-]/g, "").slice(0, 41);
    INST.msg = "calcul…"; dessinerInstantanes();
    const r = await act("contraste", {nom, groupe_a: ga, groupe_b: gb, etiquette_a: INST.a, etiquette_b: INST.b, source: INST.source});
    INST.msg = ""; if (r) INST.res = r.contraste;
    return dessinerInstantanes();
  }
  if (t.id === "inst-voir" && INST.res) {
    if (typeof irmListeContrastes === "function") { await irmListeContrastes(); await irmChoisirContraste(INST.res.nom); IRM.mise = "contraste"; }
    document.querySelector('[data-gmode="irm"]')?.click();
    document.getElementById("p-graphe")?.scrollIntoView({behavior: "smooth"});
  }
  if (t.id === "inst-chemin" && INST.res) {
    const noeuds = (INST.res.communs || []).slice(0, 32).map(([c, n, d, ref, ech]) => ({couche: c, neurone: n, signe: d >= 0 ? 1 : -1, ref, ech}));
    const nomC = prompt("Nom du chemin d'activation (ex. « chemin de la peur ? », « mise en sécurité ? »)", `chemin ${INST.res.etiquette_b} ?`);
    if (!nomC) return;
    if (!noeuds.length) { INST.msg = "Aucun neurone commun."; return dessinerInstantanes(); }
    const etiquettes = [...(G.etiquettes || []), {id: "ch-" + Date.now().toString(36), nom: nomC.trim().slice(0, 60),
      couleur: "#e8ff00", noeuds, chemin: true, seuil: 1,
      note: `${INST.res.etiquette_b} contre ${INST.res.etiquette_a} (${INST.source}) : ${INST.res.n_separes} neurones séparés, ${INST.res.separes_hasard} attendus par hasard.`, visible: true}];
    const r = await poserEtiquettes(etiquettes);
    INST.msg = r ? "Chemin créé : courbe sous le graphe, nœuds en jaune fluo quand le chemin s'active (au-dessus de 1 écart-type)." : "";
    return dessinerInstantanes();
  }
});

chargerInstantanes();
setInterval(() => { if (visible("instantanes")) chargerInstantanes(); }, 5000);
