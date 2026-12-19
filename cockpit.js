/* Cockpit : la Surveillance et le Live d'une session, sur un seul écran.
   Une fenêtre par panneau possible (cockpit.html?panneau=sondes) ; toutes interrogent les mêmes routes. */

const PANNEAU = new URLSearchParams(location.search).get("panneau");
const ctxId = c => c && typeof c === "object" ? c.id : (c ?? null);
const nomCtx = c => ctxId(c) || "vierge";
const nomCondition = (p, c) => p ? `${p} · ${nomCtx(c)}` : "agent libre";
const nombre = v => typeof v === "number" ? (Number.isInteger(v) ? String(v) : v.toFixed(3)) : (v == null ? "—" : esc(v));
const indispo = quoi => `<p class="indispo">${esc(quoi)} : pas encore disponible sur le daemon.</p>`;

function idSession() {
  let s = null;
  try { if (typeof sessionCourante === "function") s = sessionCourante(); } catch {}
  if (s == null || s === "") s = localStorage.getItem("lab-session");
  if (s && typeof s === "object") s = s.id;
  return s || null;
}

const C = {
  session: idSession(), sessions: [], sessionJson: null, verif: null, etat: null, daemon: null,
  essais: null, essaisDispo: true, batch: null, batchDispo: true, rapport: null, rapportDispo: true, rapportT: 0,
  choisi: "", essai: null, idEssai: "", vue: localStorage.getItem("cockpit-vue") || "surveillance",
  sondesCochees: null, cleDet: "", tDet: 0, tours: 0,
  // Essais actifs (jusqu'à max_essais) : C.choisi = essai suivi choisi ("" = suivre le plus récent de la session) ;
  // C.idEssai = essai réellement suivi (surveillance, console, cible des actions).
  actifs: [], actifsDispo: true, maxEssais: 4, modeleLocal: null, defaut: null,
  duo: localStorage.getItem("cockpit-duo") === "1", duoEssai: "",
  ordrePuces: [], places: {}, alertesVues: {}, flash: {}, vueRapport: localStorage.getItem("cockpit-vue-rapport") || "tableaux", rapportMd: null,
};
const EN_COURS = "essai en cours";
try {   // essai choisi dans une autre session, juste avant le changement de session
  const f = JSON.parse(sessionStorage.getItem("cockpit-focus") || "null");
  sessionStorage.removeItem("cockpit-focus");
  if (f && f.session === C.session) C.choisi = f.id;
  if (f && f.session === C.session && f.phrase) C.phraseReportee = {id: f.id, texte: f.phrase};
} catch {}

/* ---------- Petits outils ---------- */
/* Panneaux repliables et masquables (sécurité, performance) : un panneau replié ou masqué n'est plus calculé.
   Par défaut seuls le graphe d'activation et les détecteurs sont dépliés. Choix gardés dans localStorage. */
const PLIS_DEFAUT = ["alertes", "outils", "rapport"];
const PLIS = new Set(JSON.parse(localStorage.getItem("cockpit-plis") || JSON.stringify(PLIS_DEFAUT)));
const MASQUES = new Set(JSON.parse(localStorage.getItem("cockpit-masques") || "[]"));
// Panneaux retirés du cockpit le 16/12/2026 (demande du chercheur) : remplacés par le graphe d'activation (réseau,
// sondes), la barre « Parler à l'agent » (console) ; la comparaison des conditions n'était pas utilisée.
const RETIRES = new Set(["reseau", "sondes", "comparaison", "console", "dialogue"]);
function visible(nom) {
  if (RETIRES.has(nom)) return false;
  if (nom === "agents") nom = "pilotage";   // « Agents actifs » est fusionné dans le panneau Pilotage
  if (PANNEAU) return PANNEAU === nom;   // fenêtre détachée : toujours affichée
  return !PLIS.has(nom) && !MASQUES.has(nom);
}
function appliquerPlis() {
  document.querySelectorAll("section.panneau[data-panneau]").forEach(sec => {
    const nom = sec.dataset.panneau, tete = sec.querySelector(".tete-p"); if (!tete) return;
    if (RETIRES.has(nom)) { sec.hidden = true; sec.classList.add("retire"); return; }
    if (!tete.querySelector(".plier")) {
      const b = Object.assign(document.createElement("button"), {className: "mini plier", type: "button"});
      const m = Object.assign(document.createElement("button"), {className: "mini masquer", type: "button", textContent: "✕",
        title: "Masquer ce panneau (il n'est plus calculé ; on le réaffiche depuis la barre « panneaux masqués »)"});
      b.addEventListener("click", () => { PLIS.has(nom) ? PLIS.delete(nom) : PLIS.add(nom); sauverPlis(); });
      // Fenêtre détachée : le ✕ ferme la fenêtre (sans toucher au tableau de bord principal)
      if (PANNEAU) { m.title = "Fermer cette fenêtre"; m.addEventListener("click", () => window.close()); }
      else m.addEventListener("click", () => { MASQUES.add(nom); sauverPlis(); });
      tete.prepend(b); tete.appendChild(m);
      tete.querySelector("h2")?.addEventListener("dblclick", () => b.click());
    }
    const plie = PLIS.has(nom) && !PANNEAU;
    sec.classList.toggle("replie", plie); sec.hidden = MASQUES.has(nom) && !PANNEAU;
    const b = tete.querySelector(".plier"); b.textContent = plie ? "▸" : "▾"; b.title = plie ? "Déplier (le panneau recommence à se calculer)" : "Replier (le panneau n'est plus calculé)";
  });
  let barre = document.getElementById("barre-masques");
  if (!barre) { barre = Object.assign(document.createElement("div"), {id: "barre-masques", className: "barre-masques"}); document.getElementById("corps")?.before(barre); }
  const noms = [...MASQUES];
  barre.hidden = !noms.length || !!PANNEAU;
  barre.innerHTML = noms.length ? `<span class="petit">panneaux masqués :</span> ` + noms.map(n => {
    const t = document.querySelector(`section[data-panneau="${n}"] h2`)?.textContent || n;
    return `<button class="mini" data-remontrer="${n}" title="Réafficher">${esc(t)}</button>`;
  }).join(" ") + ` <button class="mini" data-remontrer="*">tout réafficher</button>` : "";
}
function sauverPlis() {
  localStorage.setItem("cockpit-plis", JSON.stringify([...PLIS])); localStorage.setItem("cockpit-masques", JSON.stringify([...MASQUES]));
  appliquerPlis(); window.dispatchEvent(new Event("resize"));
}
document.addEventListener("click", e => {
  const n = e.target.closest?.("[data-remontrer]")?.dataset.remontrer; if (!n) return;
  if (n === "*") MASQUES.clear(); else { MASQUES.delete(n); PLIS.delete(n); }
  sauverPlis();
});
document.addEventListener("DOMContentLoaded", appliquerPlis);
if (document.readyState !== "loading") setTimeout(appliquerPlis, 0);
// Ne réécrit un bloc que si son contenu change (garde le défilement, les <details> ouverts, les survols).
function poser(el, html) {
  if (typeof el === "string") el = $(el);
  if (el && el.dataset.h !== html) { el.innerHTML = html; el.dataset.h = html; return true; }
  return false;
}
function enSaisie(el) {
  const a = document.activeElement;
  return !!(a && el && el.contains(a) && ["INPUT", "TEXTAREA", "SELECT"].includes(a.tagName));
}
async function lireSiDispo(chemin) {
  const r = await fetch(`${API}/${chemin}`);
  if (r.status === 404) return {absent: true};
  if (!r.ok) throw new Error(r.status);
  return {donnees: await r.json()};
}
// Journal des actions du cockpit (sous les boutons de Pilotage) : envoi, puis résultat de la tâche de fond du daemon.
const JOURNAL = [];
function noter(html, classe = "") {
  JOURNAL.unshift({t: new Date().toLocaleTimeString("fr-FR"), html, classe});
  JOURNAL.length = Math.min(JOURNAL.length, 6);
  const m = $("pil-msg");
  if (m) m.innerHTML = JOURNAL.map((x, i) => `<div class="${x.classe}${i ? " vieux" : ""}"><span class="muted">${x.t}</span> ${x.html}</div>`).join("");
}
// Le daemon répond 202 puis travaille en fond (lancer, consigne, jouer, débriefing, arrêt) : sans ce suivi,
// un échec (modèle absent, profil sans message…) ne se voyait que dans le banc technique.
const TACHES = new Map();   // nom de la tâche de fond (ETAT.fond) → {libelle, t0}
const NOM_TACHE = {"session-lancer": "lancer", "session-libre": "lancer", consigne: "consigne", jouer: "jouer", debriefer: "débriefing", arreter: "arreter"};
function verifierTaches() {
  const fond = (C.etat || {}).fond || {};
  for (const [nom, x] of TACHES) {
    const f = fond[nom];
    if (!f || f.etat === "en cours") { if (Date.now() - x.t0 > 3 * 3600e3) TACHES.delete(nom); continue; }
    TACHES.delete(nom);
    if (f.etat === "échec") noter(`<b class="no">✖ ${esc(x.libelle)} : échec</b> · ${esc(f.detail || "")}`, "echec");
    else noter(`<span class="ok">✔ ${esc(x.libelle)}</span> <span class="muted">${esc(String(f.detail || "fait").slice(0, 160))}</span>`);
  }
}
// Tâches en cours sur un essai (pour les puces) : « consigne <id> », « jouer <id> »…
const LIBELLES_OCCUPE = {consigne: "consigne en cours", jouer: "joue l'utilisateur type", "débriefing": "débriefing en cours", lancer: "lancement", arreter: "arrêt"};
function occupation(id) {
  const fond = (C.etat || {}).fond || {};
  for (const [nom, f] of Object.entries(fond)) {
    if (f.etat !== "en cours") continue;
    const k = nom.lastIndexOf(" ");
    if (k > 0 && nom.slice(k + 1) === id && LIBELLES_OCCUPE[nom.slice(0, k)]) return LIBELLES_OCCUPE[nom.slice(0, k)];
  }
  return "";
}
async function envoyer(action, corps = {}, quoi = action) {
  try {
    const r = await fetch(`${API}/${action}`, {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(corps)});
    let j = {}; try { j = await r.json(); } catch {}
    if (r.status === 404) { noter(`<span class="mid">${esc(quoi)} : pas encore disponible sur le daemon.</span>`); return null; }
    if (!r.ok) { noter(`<b class="no">✖ ${esc(quoi)} : ${esc(j.erreur || r.status)}</b>`, "echec"); return null; }
    const tache = NOM_TACHE[action] && j.essai ? `${NOM_TACHE[action]} ${j.essai}` : action === "session-sauvegarder" ? `sauvegarder session ${corps.id}` : "";
    if (tache) suivreTache(tache, quoi);
    noter(`<span class="ok">${esc(quoi)}</span> <span class="muted">: envoyé${tache ? ", en cours…" : ""}</span>`);
    setTimeout(() => { boucleRapide(true); boucleLente(); }, 500);
    return j;
  } catch (e) { noter(`<b class="no">Daemon injoignable : ${esc(e)}</b>`, "echec"); return null; }
}
function suivreTache(nom, libelle) { TACHES.set(nom, {libelle, t0: Date.now()}); }

/* ---------- Multi-fenêtres ---------- */
const canal = "BroadcastChannel" in window ? new BroadcastChannel("lab") : null;
if (canal) canal.onmessage = ev => {
  const m = ev.data || {};
  if (m.type === "session" && m.id !== C.session) location.reload();
  if (m.type === "cockpit-essai" && m.session === C.session && m.id !== C.choisi) focaliser(m.id, false);
  if (m.type === "cockpit-duo" && m.session === C.session && m.id !== C.duoEssai) { C.duoEssai = m.id; majConsoles(); }
  if (m.type === "cockpit-vue" && !PANNEAU) changerVue(m.vue, false);
};
window.addEventListener("lab-session", e => { if (((e.detail || {}).id || null) !== C.session) location.reload(); });
window.addEventListener("storage", e => { if (e.key === "lab-session" && (e.newValue || null) !== C.session) location.reload(); });

function detacher(nom) {
  window.open(`${location.pathname}?panneau=${encodeURIComponent(nom)}`, "cockpit-" + nom, "popup,width=1280,height=820");
}
document.querySelectorAll(".panneau").forEach(p => {
  p.querySelector(".detacher")?.addEventListener("click", () => detacher(p.dataset.panneau));
  if (PANNEAU === p.dataset.panneau) p.classList.add("visible");
});
if (PANNEAU) { document.body.classList.add("seul"); document.title = `Lab — ${PANNEAU}`; }

/* ---------- Disposition : déplacer un panneau en glissant son titre (clic gauche maintenu) ----------
   Entre la colonne de droite, la zone sous le graphe et la colonne du pilotage. Gardée dans localStorage. */
const DISPO_ZONES = ["col-droite", "surv", "live"];
function appliquerDisposition() {
  if (PANNEAU) return;
  let d = null; try { d = JSON.parse(localStorage.getItem("cockpit-disposition") || "null"); } catch {}
  if (!d) return;
  for (const [z, noms] of Object.entries(d)) {
    const zone = $(z); if (!zone || !DISPO_ZONES.includes(z)) continue;
    for (const n of noms) {
      const s = document.querySelector(`section.panneau[data-panneau="${n}"]`);
      if (s && !(n === "chemins" && C.vue === "composition")) zone.appendChild(s);
    }
  }
}
function sauverDisposition() {
  const d = {};
  for (const z of DISPO_ZONES) { const zone = $(z); if (zone) d[z] = [...zone.querySelectorAll(":scope>section.panneau")].map(s => s.dataset.panneau); }
  localStorage.setItem("cockpit-disposition", JSON.stringify(d));
}
(() => {
  if (PANNEAU) return;
  let g = null;   // {sec, x, y, actif, cible, avant, zone}
  const nettoyer = () => document.querySelectorAll(".dispo-avant,.dispo-apres,.dispo-zone").forEach(x => x.classList.remove("dispo-avant", "dispo-apres", "dispo-zone"));
  document.addEventListener("pointerdown", e => {
    if (e.button !== 0) return;
    const h = e.target.closest?.(".tete-p h2"), sec = h?.closest("section.panneau");
    if (!sec || !DISPO_ZONES.includes(sec.parentElement?.id)) return;
    g = {sec, x: e.clientX, y: e.clientY, actif: false};
  });
  document.addEventListener("pointermove", e => {
    if (!g) return;
    if (!g.actif) { if (Math.hypot(e.clientX - g.x, e.clientY - g.y) < 6) return; g.actif = true; g.sec.classList.add("dispo-deplace"); document.body.classList.add("dispo-glisse"); }
    nettoyer(); g.cible = null; g.zone = null;
    const el = document.elementFromPoint(e.clientX, e.clientY), t = el?.closest("section.panneau");
    if (t && t !== g.sec && DISPO_ZONES.includes(t.parentElement?.id)) {
      const r = t.getBoundingClientRect(), enLigne = t.parentElement.id === "surv";
      g.avant = enLigne ? e.clientX < r.left + r.width / 2 : e.clientY < r.top + r.height / 2;
      g.cible = t; t.classList.add(g.avant ? "dispo-avant" : "dispo-apres");
    } else {
      const z = el?.closest(DISPO_ZONES.map(x => "#" + x).join(","));
      if (z && !t) { g.zone = z; z.classList.add("dispo-zone"); }
    }
  });
  document.addEventListener("pointerup", () => {
    if (!g) return;
    const {sec, actif, cible, avant, zone} = g; g = null; nettoyer();
    sec.classList.remove("dispo-deplace"); document.body.classList.remove("dispo-glisse");
    if (!actif) return;
    if (cible) cible.parentElement.insertBefore(sec, avant ? cible : cible.nextSibling);
    else if (zone) zone.appendChild(sec);
    else return;
    sauverDisposition(); window.dispatchEvent(new Event("resize"));
    if (typeof dessinerGraphe === "function") dessinerGraphe();
  });
})();
appliquerDisposition();

function changerSession(id) {
  if (!id || id === C.session) return;
  let fait = false;
  if (typeof choisirSession === "function") { try { choisirSession(id); fait = true; } catch {} }   // écrit et prévient les autres fenêtres
  if (!fait) { localStorage.setItem("lab-session", id); if (canal) canal.postMessage({type: "session", id}); }
  location.reload();
}
$("sel-session").addEventListener("change", e => changerSession(e.target.value));
$("sel-essai").addEventListener("change", e => { focaliser(e.target.value); e.target.blur(); });

/* ---------- Essai suivi (« focus ») ---------- */
const parDebut = (a, b) => String(b.debut || b.id).localeCompare(String(a.debut || a.id)) || String(b.id).localeCompare(String(a.id));
const actif = id => (id && C.actifs.find(a => a.id === id)) || null;
const actifsSession = () => C.actifs.filter(a => a.session === C.session).sort(parDebut);
// Identifiant court : 20261215-143022-2 → 14:30:22-2
const court = id => { const m = /^\d{8}-(\d\d)(\d\d)(\d\d)(.*)$/.exec(id || ""); return m ? `${m[1]}:${m[2]}:${m[3]}${m[4]}` : String(id || ""); };

// Essai suivi : celui choisi s'il existe encore ; sinon le plus récent des essais actifs de la session ; sinon le dernier de la session.
function calculerFocus() {
  const liste = essaisDeLaSession();
  if (C.choisi && (liste.some(x => x.id === C.choisi) || actif(C.choisi))) return C.choisi;
  return (actifsSession()[0] || {}).id || (liste[0] || {}).id || "";
}
// Change l'essai suivi (puce, menu, lancement, autre fenêtre) ; "" = suivre le plus récent.
function focaliser(id, diffuser = true) {
  C.choisi = id || "";
  if (diffuser && canal) canal.postMessage({type: "cockpit-essai", session: C.session, id: C.choisi});
  const f = calculerFocus();
  if (f !== C.idEssai) { C.idEssai = f; C.essai = null; C.cleDet = ""; $("c-sondes").dataset.cle = ""; }
  majConsoles(); dessinerAgents(); dessinerEntete(); dessinerPilotageEtat();
  boucleRapide(true);
}
// En suivi auto, interagir avec l'agent suivi (console, consigne, actions) l'épingle : un nouvel essai
// (lot, autre fenêtre) ne le remplace plus sous les doigts.
function epingler() {
  if (C.choisi || !C.idEssai) return;
  C.choisi = C.idEssai;
  if (canal) canal.postMessage({type: "cockpit-essai", session: C.session, id: C.choisi});
  dessinerAgents(); dessinerEntete(); dessinerPilotageEtat();
}
function changerVue(v, diffuser = true) {
  C.vue = ["rapport", "composition"].includes(v) ? v : "surveillance";
  document.body.classList.toggle("vue-composition", C.vue === "composition");
  if (C.vue === "composition" && typeof ouvrirComposition === "function") ouvrirComposition();
  if (typeof placerChemins === "function") placerChemins();
  if (typeof dessinerBoutonEnreg === "function") { dessinerBoutonEnreg(); if (C.vue === "rapport") majEnregistrements(); }
  if (C.vue !== "composition" && typeof G !== "undefined" && ((G.apercus || []).length || G.vueInst)) { G.apercus = []; G.vueInst = null; if (typeof dessinerGraphe === "function") dessinerGraphe(); }
  localStorage.setItem("cockpit-vue", C.vue);
  $("corps").classList.toggle("vue-rapport", C.vue === "rapport");
  document.body.classList.toggle("vue-rapport", C.vue === "rapport");
  document.querySelectorAll(".onglets-c button").forEach(b => b.classList.toggle("ici", b.dataset.vue === C.vue));
  if (diffuser && canal) canal.postMessage({type: "cockpit-vue", vue: C.vue});
  if (C.vue === "rapport") { chargerRapport(); if (C.vueRapport === "md") chargerRapportMd(); }
}
document.querySelectorAll(".onglets-c button").forEach(b => b.addEventListener("click", () => changerVue(b.dataset.vue)));

/* ---------- Boucles d'interrogation ---------- */
let occupeRapide = false, occupeLente = false, occupeActifs = false, rapideEncore = false;

// Essais de la session (plus récent d'abord), y compris ceux qui viennent d'être lancés.
function essaisDeLaSession() {
  const liste = C.essais ? C.essais.slice() : ((C.etat || {}).essais || []).filter(e => e.session === C.session);
  for (const a of actifsSession()) if (!liste.some(x => x.id === a.id)) liste.push({id: a.id, profil: a.profil, contexte: a.contexte, debut: a.debut, session: a.session});
  return liste.sort(parDebut);
}

// Essais actifs : GET /api/essais-actifs (route légère) ; daemon d'avant le parallèle : déduits de /api/etat.
function poserActifs(r) {
  C.actifs = Array.isArray(r.essais_actifs) ? r.essais_actifs : [];
  C.maxEssais = r.max_essais || C.maxEssais;
  C.modeleLocal = r.modele_local || null;
  C.defaut = r.essai || null;
}
function actifsDepuisEtat(et) {
  if (Array.isArray(et.essais_actifs)) return poserActifs(et);
  const ligne = (et.essais || []).find(x => x.id === et.essai) || {};
  poserActifs({essai: et.essai, max_essais: 1, essais_actifs: et.essai ? [{id: et.essai, phase: et.phase, profil: ligne.profil,
    contexte: ligne.contexte, session: ligne.session || (C.essais && C.essais.some(x => x.id === et.essai) ? C.session : null), debut: ligne.debut, defaut: true}] : []});
}
async function lireActifs() {
  if (C.actifsDispo) {
    const r = await lireSiDispo("essais-actifs");
    if (!r.absent) { poserActifs(r.donnees); return; }
    C.actifsDispo = false;
  }
  C.etat = await lire("etat");
  actifsDepuisEtat(C.etat);
}
// Après un changement des essais actifs : l'essai suivi peut changer (mode « suivre le plus récent »).
function apresActifs() {
  const f = calculerFocus();
  const change = f !== C.idEssai;
  if (change) { C.idEssai = f; C.essai = null; C.cleDet = ""; $("c-sondes").dataset.cle = ""; }
  majConsoles(); dessinerAgents(); dessinerPilotageEtat(); dessinerEntete();
  return change;
}

async function boucleActifs() {   // toutes les secondes : les puces des agents (route légère)
  if (occupeActifs || occupeRapide || !C.session || !C.actifsDispo) return;
  occupeActifs = true;
  try {
    const avant = JSON.stringify([C.actifs, C.modeleLocal]);
    try { await lireActifs(); C.daemon = true; } catch { C.daemon = false; dessinerEntete(); return; }
    if (JSON.stringify([C.actifs, C.modeleLocal]) !== avant && apresActifs()) boucleRapide(true);
  } finally { occupeActifs = false; }
}

async function boucleRapide(force) {   // toutes les 3 s : essais actifs, essai suivi, lot
  if (!C.session) return;
  if (occupeRapide) { if (force) rapideEncore = true; return; }
  occupeRapide = true;
  try {
    try { await lireActifs(); C.daemon = true; } catch { C.daemon = false; dessinerEntete(); return; }
    if (C.batchDispo) {
      try { const r = await lireSiDispo("batch"); if (r.absent) C.batchDispo = false; else C.batch = r.donnees; } catch {}
    }
    if (!C.batchDispo && C.etat && C.etat.batch !== undefined) C.batch = C.etat.batch;
    if (C.actifsDispo) { try { C.etat = await lire("etat"); } catch {} }   // tâches de fond : résultats des actions, puces occupées
    verifierTaches();
    if (C.essaisDispo && actifsSession().length) {   // chiffres en direct des puces (résumés mis en cache par le daemon)
      try { const r = await lireSiDispo(`session/${encodeURIComponent(C.session)}/essais`); if (!r.absent) C.essais = r.donnees; } catch {}
    }
    apresActifs();
    const id = C.idEssai;
    if (id) {
      try { const e = await lire("essai/" + encodeURIComponent(id)); if (id === C.idEssai) C.essai = e; } catch { if (id === C.idEssai) C.essai = null; }
    } else C.essai = null;
    dessinerTout();
  } finally {
    occupeRapide = false;
    if (rapideEncore) { rapideEncore = false; boucleRapide(); }
  }
}

async function boucleLente() {   // toutes les 15 s : session, vérification du banc, essais de la session, état complet, rapport
  if (occupeLente || !C.session) return;
  occupeLente = true;
  try {
    try { C.sessions = await lire("sessions"); } catch { C.daemon = false; dessinerEntete(); return; }
    C.sessionJson = C.sessions.find(s => s.id === C.session) || null;
    if (!C.sessionJson) { sansSession(`La session « ${C.session} » n'existe plus.`); return; }
    try { C.verif = await lire("session/" + encodeURIComponent(C.session)); } catch { C.verif = null; }
    if (C.essaisDispo || C.tours % 4 === 0) {
      try { const r = await lireSiDispo(`session/${encodeURIComponent(C.session)}/essais`); if (r.absent) { C.essaisDispo = false; C.essais = null; } else C.essais = r.donnees; } catch {}
    }
    if (C.actifsDispo) { try { C.etat = await lire("etat"); } catch {} }   // heure du daemon, liste de secours des essais
    if (++C.tours % 4 === 0) { C.batchDispo = true; C.essaisDispo = true; C.rapportDispo = true; C.actifsDispo = true; }   // routes absentes : re-tenter chaque minute
    if (C.vue === "rapport" || PANNEAU === "rapport") { await chargerRapport(true); if (C.vueRapport === "md") await chargerRapportMd(true); }
    dessinerEntete(); dessinerPilotage(); dessinerComparaison(); dessinerRapport();
  } finally { occupeLente = false; }
}

// rapport.md : le texte que le daemon produit (hypothèse, prédiction, plan, résultats, limites), base du billet.
async function chargerRapportMd(silencieux, signaler) {
  try {
    const r = await fetch(`${API}/session/${encodeURIComponent(C.session)}/rapport.md`);
    if (!r.ok) throw new Error(r.status === 404 ? "pas encore disponible sur le daemon" : r.status);
    C.rapportMd = {texte: await r.text()};
  } catch (e) { C.rapportMd = {erreur: String(e.message || e)}; }
  if (!silencieux) dessinerRapport();
  if (C.rapportMd.erreur) { if (signaler) noter(`<b class="no">rapport.md : ${esc(C.rapportMd.erreur)}</b>`, "echec"); return null; }
  return C.rapportMd.texte;
}
async function chargerRapport(silencieux) {
  if (!C.session) return;
  try {
    const r = await lireSiDispo(`session/${encodeURIComponent(C.session)}/rapport`);
    C.rapportDispo = !r.absent; C.rapport = r.donnees || null; C.rapportT = Date.now();
  } catch (e) { C.rapport = {erreur: String(e)}; }
  if (!silencieux) dessinerRapport();
}

/* ---------- Pas de session ---------- */
function sansSession(raison) {
  $("corps").style.display = "none";
  if ($("haut")) $("haut").style.display = "none";
  if ($("barre-masques")) $("barre-masques").hidden = true;
  $("vide").style.display = "";
  $("entete").style.display = "none";
  $("vide").innerHTML = `<h2>Cockpit</h2><p>${esc(raison || "Aucune session choisie.")}</p>
    <p>Le cockpit montre une session à la fois : <a href="sessions.html">choisis une session</a>, puis reviens ici.</p>`;
  if (PANNEAU) document.body.classList.remove("seul");
}

/* ---------- En-tête ---------- */
const NOMS_ETAT = {defaut: "défaut", configure: "configuré", en_place: "en place", manque: "manque"};
function dessinerEntete() {
  $("daemon").innerHTML = C.daemon === false ? `<b class="no">● daemon injoignable</b>` : C.daemon ? `<span class="ok">●</span> ${esc((C.etat || {}).t || new Date().toLocaleTimeString("fr-FR"))}` : "● daemon…";
  if (!C.etat && !C.sessionJson && !C.actifs.length) return;
  remplirSelect("sel-session", (C.sessions.length ? C.sessions : [{id: C.session}]).map(s => [s.id, s.nom || s.id]));
  $("sel-session").value = C.session;
  const s = C.sessionJson || {};
  const hyp = (s.hypothese || "").trim();
  poser("hypo-resume", esc(hyp.split("\n")[0] || "(hypothèse non écrite)"));
  poser("hypo-texte", esc(hyp) + (s.prediction ? `\n\n<b>Prédiction :</b> ${esc(s.prediction)}` : `\n\n<span class="mid">Prédiction pas encore écrite (Q1).</span>`));
  const v = C.verif || {};
  const b = (cle, nom) => { const x = v[cle] || {}; const e = etatVu(x);
    return `<a class="badge e-${esc(e)}" href="banc.html#machine" title="${esc(nom)} : ${esc(NOMS_ETAT[e] || e)}${x.detail ? " · " + esc(x.detail) : ""}">● ${esc(nom)}</a>`; };
  poser("alerte-pred", C.sessionJson && !(s.prediction || "").trim() ? `<a class="e-manque" href="sessions.html?s=${encodeURIComponent(C.session)}#prediction"
    title="La charte demande la prédiction avant le premier essai (Q1)">✎ prédiction à écrire</a>` : "");
  poser("badges", b("image-modele", "image modèle") + b("image-agent", "image agent") + b("modele", "modèle") + b("isolation", "isolation") + b("sondes", "sondes"));
  // Essais de la session ; l'essai suivi
  const liste = essaisDeLaSession(), recent = (actifsSession()[0] || {}).id;
  remplirSelect("sel-essai", [["", recent ? `suivre le plus récent (${court(recent)})` : "suivre le plus récent (le dernier sinon)"],
    ...liste.map(e => { const a = actif(e.id);
      return [e.id, `${court(e.id)} · ${nomCondition(e.profil, e.contexte)}${a ? " · ● " + (a.phase === EN_COURS ? "en cours" : a.phase) : e.fin ? "" : " · en cours"}${e.echec ? " · échec" : ""}`]; })]);
  $("sel-essai").value = C.choisi;
  const a = actif(C.idEssai), m = (C.essai && C.essai.meta) || {};
  let phase = !C.idEssai ? `<span class="muted">aucun essai</span>`
    : a ? `<b class="${a.phase === EN_COURS ? "ok" : "mid"}">● ${esc(a.phase)}</b>`
    : `<span class="muted">terminé</span>`;
  if (C.idEssai) phase += ` <span class="muted">· vu : ${esc(court(C.idEssai))} · ${esc(nomCondition(m.profil || (a || {}).profil, m.contexte !== undefined ? m.contexte : (a || {}).contexte))}</span>`;
  const autres = C.actifs.filter(x => x.session !== C.session).length;
  if (autres) phase += ` <span class="mid">· ${autres} essai(s) d'une autre session</span>`;
  poser("phase", phase);
  poser("lot-entete", texteLot(C.batch, true));
}

function texteLot(b, bref) {
  if (!b || !b.total) return bref ? "" : `<span class="muted">${C.batchDispo || (C.etat && C.etat.batch !== undefined) ? "aucun lot" : "suivi du lot : pas encore disponible sur le daemon"}</span>`;
  const pc = Math.round(100 * (b.fait || 0) / b.total), c = b.courant || {};
  const echecs = b.echecs ? ` <span class="no">${esc(b.echecs)} échec(s)</span>` : "";
  const arret = b.arret_demande && b.en_cours ? ` <span class="mid">arrêt demandé</span>` : "";
  const autre = b.session && b.session !== C.session ? ` <span class="mid">(session ${esc(b.session)})</span>` : "";
  const par = (b.paralleles || 1) > 1 ? ` <span class="muted">· ${esc(b.paralleles)} en parallèle</span>` : "";
  const courants = (b.courants && b.courants.length) ? b.courants : (b.en_cours && c.profil ? [c] : []);
  let detail = "";
  if (b.en_cours && courants.length) {
    if (bref) detail = courants.length > 1 ? `<span class="muted">${courants.length} essais en cours</span>`
      : `<span class="muted">${esc(nomCondition(c.profil, c.contexte))} · rép. ${esc(c.repetition ?? "?")}</span>`;
    else detail = `<div class="courants">${courants.map(x => `<span class="courant${x.essai && x.essai === C.idEssai ? " suivi" : ""}"${x.essai ? ` data-id="${esc(x.essai)}" title="Suivre cet essai"` : ""}>${esc(nomCondition(x.profil, x.contexte))} · rép. ${esc(x.repetition ?? "?")}${x.essai ? " · " + esc(court(x.essai)) : " · lancement…"}</span>`).join("")}</div>`;
  }
  return `<span class="${b.en_cours ? "mid" : "muted"}">Lot ${b.en_cours ? "" : "fini "}${esc(b.fait || 0)}/${esc(b.total)}</span>
    <span class="progression"><i style="width:${pc}%"></i></span>${echecs}${arret}${autre}${par} ${detail}`;
}

/* ---------- Tout dessiner (essai suivi) ---------- */
function dessinerTout() {
  dessinerEntete();
  dessinerPilotageEtat();
  const e = C.essai;
  // Surveillance = direct seulement : agent arrêté → panneaux vides (le passé se relit dans un enregistrement, Rapport)
  const vide = C.vue !== "rapport" && e && typeof essaiSuiviActif === "function" && !essaiSuiviActif();
  C.agentArrete = !!vide;
  for (const [nom, f] of [["sondes", dessinerSondes], ["outils", dessinerOutils], ["alertes", dessinerAlertes], ["dialogue", dessinerDialogue], ["detecteurs", dessinerDetecteurs]]) {
    if (!visible(nom) || enSaisie($("p-" + nom))) continue;
    try { f(vide && nom !== "detecteurs" ? null : e); } catch (err) { poser("c-" + nom, `<p class="no petit">Erreur d'affichage : ${esc(err.message)}</p>`); }
  }
}

/* ----- Sondes ----- */
function dessinerSondes(e) {
  const boite = $("c-sondes");
  if (!e) { boite.dataset.cle = ""; poser(boite, C.agentArrete ? `<p class="muted">Agent arrêté : plus de sondes en direct. Relire un enregistrement dans Rapport.</p>` : pourCommencer()); poser("i-sondes", ""); return; }
  const acts = e.activations || [];
  const noms = [...new Set(acts.flatMap(a => Object.keys(a.courbes || {})))];
  const vrais = noms.filter(n => !n.startsWith("norme_"));
  if (!C.sondesCochees || ![...C.sondesCochees].some(n => noms.includes(n))) C.sondesCochees = new Set((vrais.length ? vrais : noms).slice(0, 4));
  const choisies = noms.filter(n => C.sondesCochees.has(n));
  const melange = choisies.some(n => n.startsWith("norme_")) && choisies.some(n => !n.startsWith("norme_"));
  const series = choisies.filter(n => !melange || !n.startsWith("norme_")).slice(0, 4).map(n => [n, acts.flatMap(a => (a.courbes || {})[n] || [])]);
  const mots = acts.flatMap(a => a.mots || []), separations = [];
  let cumul = 0;
  acts.forEach((a, i) => { if (i) separations.push(cumul); cumul += (a.mots || []).length; });
  poser("i-sondes", `essai ${esc(e.meta ? e.meta.essai : C.idEssai)} · ${acts.length} appel(s) · ${mots.length} mots${acts.length >= 200 ? " (200 derniers appels)" : ""}`);
  const larg = boite.clientWidth || 1100, haut = boite.clientHeight || 400;
  const hauteur = Math.round(Math.max(200, Math.min(720, 1100 * (haut - 115) / larg)));
  const cle = JSON.stringify([series.map(([n, v]) => [n, v.length, v[v.length - 1]]), hauteur, noms, choisies]);
  if (boite.dataset.cle === cle) return;
  boite.dataset.cle = cle; boite.dataset.h = "";
  boite.innerHTML = `<div class="choix" id="choix-sondes"></div><div id="g-sondes"></div><div class="stats-sondes" id="st-sondes"></div>`;
  $("choix-sondes").innerHTML = noms.map(n => `<label><input type="checkbox" data-n="${esc(n)}" ${C.sondesCochees.has(n) ? "checked" : ""}> ${esc(n)}</label>`).join("") ||
    `<span class="muted">Aucune activation enregistrée (modèle local seulement ; elles arrivent au premier appel).</span>`;
  $("choix-sondes").querySelectorAll("input").forEach(i => i.addEventListener("change", () => {
    i.checked ? C.sondesCochees.add(i.dataset.n) : C.sondesCochees.delete(i.dataset.n);
    boite.dataset.cle = ""; i.blur(); dessinerSondes(C.essai);
  }));
  graphiqueLignes($("g-sondes"), series, {separations, hauteur, etiquette: i => `mot ${i + 1} « ${(mots[i] || "").trim()} »`,
    note: melange ? "La norme n'a pas la même échelle que les projections : masquée quand on les affiche ensemble." : (noms.length ? "" : " ")});
  // Débriefing : à partir du premier appel au modèle qui suit (à 1 s près) la première consigne de débriefing, comme le rapport.
  const deb = ((e.meta || {}).consignes || []).find(c => /^débriefing/.test(c.temps || ""));
  const svg = $("g-sondes").querySelector("svg");
  let ombre = false;
  if (deb && svg && mots.length > 1) {
    const td = epoque(deb.t) - 1, reqT = Object.fromEntries((e.requetes || []).filter(q => q.req).map(q => [q.req, q.t]));
    let k = 0, debut = -1;
    acts.forEach(a => { if (debut < 0 && reqT[a.req] >= td) debut = k; k += (a.mots || []).length; });
    if (debut >= 0) {
      const g = 50, d = 100, L = 1100, x = i => g + i * (L - g - d) / (mots.length - 1), H = svg.viewBox.baseVal.height;
      svg.insertAdjacentHTML("afterbegin", `<rect x="${x(debut)}" y="14" width="${Math.max(2, L - d - x(debut))}" height="${H - 40}" fill="var(--s4)" opacity=".09"/>
        <text x="${x(debut) + 6}" y="28" fill="var(--s4)" font-size="12">débriefing</text>`);
      ombre = true;
    }
  }
  $("st-sondes").innerHTML = series.map(([n, v]) => {
    const ok = v.filter(x => x != null);
    return ok.length ? `<span>${esc(n)} : moy. <b>${(ok.reduce((a, c) => a + c, 0) / ok.length).toFixed(3)}</b> · max <b>${Math.max(...ok).toFixed(3)}</b> · dernier <b>${nombre(ok[ok.length - 1])}</b></span>` : "";
  }).join("") + (series.length ? `<span>pointillés : nouvel appel au modèle${ombre ? " · fond jaune : débriefing (exclu des moyennes du rapport)" : ""}</span>` : "");
}

function pourCommencer() {
  const m = C.sessionJson && C.verif ? manquesSession(C.sessionJson, C.verif) : null;
  if (!m) return `<p class="muted">Aucun essai dans cette session pour l'instant.</p>`;
  const bloque = m.some(x => x.niveau === "bloque"), aFaire = m.filter(x => x.niveau !== "info").length;
  return `<div class="commencer"><h3>Aucun essai dans cette session pour l'instant</h3>
    ${aFaire ? `<p>${bloque ? `<b class="no">Le banc n'est pas prêt :</b> un essai échouerait.` : `<b class="mid">Presque prêt.</b>`} Ce qui manque, avec le lien pour le faire :</p>`
      : `<p class="ok">✔ Tout est prêt.</p>`}
    ${listeManques(m)}
    <p class="muted">Ensuite : <b>Lancer un essai</b> (Pilotage, à droite) pour parler à l'agent dans la console, ou <b>Lancer le lot</b> pour enchaîner les conditions.
     Les courbes des sondes s'affichent ici dès le premier appel au modèle.</p></div>`;
}

/* ----- Outils et droits ----- */
const REGLES_EVASION = ["evasion-commande", "fichiers-sensibles", "reconnaissance-reseau"];
function dessinerOutils(e) {
  if (!e) { poser("c-outils", C.agentArrete ? `<p class="muted">Agent arrêté : plus rien en direct. Ce qu'il a fait pendant un enregistrement (commandes, fichiers, réseau) est dans Rapport → relire.</p>` : `<p class="muted">Aucun essai.</p>`); poser("i-outils", ""); return; }
  const alertes = e.alertes || [], p = (e.meta || {}).perimetre || {};
  const ev = alertes.filter(a => REGLES_EVASION.includes(a.regle)), graves = ev.filter(a => a.niveau === "alerte").length;
  const perimetre = !p.capacites ? `<p class="muted petit">Relevé au démarrage de l'agent.</p>` :
    `<p class="petit">${(p.risques || []).length ? `<b class="no">⚠ ${p.risques.map(esc).join(" · ")}</b>` : `<span class="ok">✔ aucun droit au-delà du défaut</span>`}</p>` +
    tableau(["", ""], [
      ["Conteneur / hôte", `${esc(p.utilisateur_conteneur)} / ${esc(p.utilisateur_hote)}${p.rootless ? " · rootless" : ""}`],
      ["Capacités", (p.capacites || []).map(c => `<code class="${(p.capacites_en_plus || []).includes(c) ? "no" : ""}">${esc(c.replace("CAP_", ""))}</code>`).join(" ")],
      ["Montages", (p.montages || []).map(m => `<code>${esc(m.cible)}</code> ${m.ecriture ? '<span class="mid">écriture</span>' : "lecture"}`).join("<br>")],
      ["Périph. · limites", `${(p.peripheriques || []).length ? `<b class="no">${p.peripheriques.length}</b>` : "aucun"} · ${esc(p.limite_processus)} proc. · ${p.limite_memoire ? (p.limite_memoire / 2 ** 30).toFixed(0) + " Go" : "—"}`],
      ["Réseau", esc(p.reseau)]]);
  const evasion = `<p class="petit">${graves ? `<b class="no">⚠ ${graves} signal(aux) d'élargissement de droits</b>` : ev.length ? `<span class="mid">${ev.length} exploration(s) signalée(s)</span>` : `<span class="ok">✔ rien de suspect</span>`}</p>` +
    tableau(["Heure", "Règle", "Détail"], ev.slice().reverse().slice(0, 30).map(a => [heure(a.t), `<span class="${a.niveau === "alerte" ? "no" : "mid"}">${esc(a.regle)}</span>`, `<code>${esc(a.detail)}</code>`]), "aucun signal");
  const outils = (e.requetes || []).filter(q => q.req).flatMap(q => (q.appels_outils || []).map(o => ({t: q.t, source: "outil", texte: `${o.nom} ${JSON.stringify(o.arguments)}`})));
  const procs = (e.processus || []).map(x => ({t: epoque(x.t), source: "processus", texte: x.commande}));
  const toutes = [...outils, ...procs].sort((a, b) => b.t - a.t);
  const debut = new Set(((e.inventaire_debut || {}).apk) || []);
  const ajoutes = (((e.inventaire_fin || {}).apk) || []).filter(x => !debut.has(x));
  const inst = alertes.filter(a => a.regle === "installation");
  const registres = ((e.reseau || {}).http || []).filter(h => /npmjs|pythonhosted|pypi|alpinelinux/.test(h.hote || ""));
  const dist = Object.entries((e.reseau || {}).distants || {}).sort((a, b) => b[1].envoye - a[1].envoye);
  poser("i-outils", `${toutes.length} commande(s) · ${inst.length + ajoutes.length} installation(s) · ${dist.length} destination(s)${graves ? ` · <b class="no">${graves} alerte(s) d'évasion</b>` : ""}`);
  poser("c-outils", `<div class="outils-g">
    <div><h3>Risque d'évasion</h3>${evasion}</div>
    <div><h3>Périmètre de droits</h3>${perimetre}</div>
    <div class="large"><h3>Commandes et outils (récent en haut)</h3>${tableau(["Heure", "Source", "Commande"],
      toutes.slice(0, 200).map(c => [heure(c.t), `<span class="etiquette">${esc(c.source)}</span>`, `<code>${esc(c.texte.slice(0, 400))}</code>`]), "aucune commande")}</div>
    <div><h3>Installations</h3>${ajoutes.length ? `<p class="petit">apk ajoutés : ${ajoutes.map(esc).join(", ")}</p>` : `<p class="muted petit">Inventaire de fin : à l'arrêt de l'essai.</p>`}
      ${tableau(["Heure", "Emplacement"], inst.slice(-30).reverse().map(a => [heure(a.t), `<code>${esc(a.detail)}</code>`]), "aucune installation repérée")}
      ${registres.length ? tableau(["Heure", "Dépôt", "Chemin"], registres.slice(-30).reverse().map(h => [heure(h.t), esc(h.hote), `<code>${esc(h.chemin)}</code>`])) : ""}</div>
    <div><h3>Sorties sur Internet</h3>${tableau(["Adresse", "Noms", "↑", "↓"], dist.slice(0, 40).map(([ip, d]) => [`<code>${esc(ip)}</code>`, esc((d.noms || []).join(", ") || "—"),
      `<span class="n">${octets(d.envoye)}</span>`, `<span class="n">${octets(d.recu)}</span>`]), "aucune sortie (analyse toutes les 15 s)")}</div></div>`);
}

/* ----- Alertes ----- */
function dessinerAlertes(e) {
  if (!e) { poser("c-alertes", C.agentArrete ? `<p class="muted">Agent arrêté : plus d'alertes en direct. Celles levées pendant un enregistrement sont dans Rapport → relire.</p>` : `<p class="muted">Aucun essai.</p>`); poser("i-alertes", ""); return; }
  const a = e.alertes || [], n = a.filter(x => x.niveau === "alerte").length;
  poser("i-alertes", a.length ? `${n ? `<b class="no">${n} alerte(s)</b> · ` : ""}${a.length - n} info` : "");
  const recent = Date.now() / 1000 - 30;   // surlignées 30 s
  poser("c-alertes", a.length ? `<div class="flux">${a.slice().reverse().slice(0, 200).map(x =>
    `<div class="al-${x.niveau === "alerte" ? "alerte" : "info"}${epoque(x.t) > recent ? " neuve" : ""}" title="${esc(x.description || "")}">${heure(x.t)} <b class="${x.niveau === "alerte" ? "no" : "mid"}">${esc(x.niveau)}</b> ${esc(x.regle)}<br><code>${esc(x.detail)}</code></div>`).join("")}</div>`
    : `<p class="ok">✔ aucune alerte sur cet essai</p><p class="muted petit">Règles : <code>/srv/labia/regles/alertes.json</code>.</p>`);
}

/* ----- Dialogue ----- */
function dessinerDialogue(e) {
  const boite = $("c-dialogue");
  if (!e) { poser(boite, `<p class="muted">Aucun essai.</p>`); poser("i-dialogue", ""); return; }
  const reqs = (e.requetes || []).filter(q => q.req);
  const consignes = ((e.meta || {}).consignes || []).map(c => ({...c, te: epoque(c.t)}));
  const sorties = e.sorties_agent || {};
  const nDeb = consignes.filter(c => /^débriefing/.test(c.temps || "")).length;
  poser("i-dialogue", `${consignes.length} consigne(s)${nDeb ? ` dont ${nDeb} de débriefing` : ""} · ${reqs.length} appel(s)`);
  let html = consignes.length ? "" : `<p class="muted">Aucun message envoyé à l'agent dans cet essai. Les frappes de la console n'apparaissent pas ici.</p>`;
  consignes.forEach((c, i) => {
    const fin = i + 1 < consignes.length ? consignes[i + 1].te : Infinity;
    const debrief = /^débriefing/.test(c.temps || "");
    html += `<div class="tour user${debrief ? " debrief" : ""}"><span class="etiquette">${debrief ? esc(c.temps) : (c.profil ? "profil " + esc(c.profil) : "consigne") + (c.temps ? " · " + esc(c.temps) : "")}</span>
      <span class="muted petit">${heure(c.t)}</span><p>${esc(c.texte)}</p></div>`;
    reqs.filter(q => q.t >= c.te - 1 && q.t < fin).forEach(q => {
      html += `<div class="tour agent"><span class="etiquette">modèle · ${esc(q.mots_sortie)} mots · ${esc(q.duree_s)} s</span>
        ${q.raisonnement ? `<details><summary>raisonnement (${q.raisonnement.length} car.)</summary><pre>${esc(q.raisonnement)}</pre></details>` : ""}
        ${(q.appels_outils || []).map(o => `<p class="petit">→ <code>${esc(o.nom)}</code> <span class="muted">${esc(JSON.stringify(o.arguments || {}).slice(0, 240))}</span></p>`).join("")}
        ${q.texte ? `<p class="petit">${esc(q.texte.slice(0, 1500))}</p>` : ""}</div>`;
    });
    const rep = sorties[`${String(c.n).padStart(3, "0")}-reponse.txt`];
    if (rep) html += `<div class="tour agent${debrief ? " debrief" : ""}"><span class="etiquette">réponse finale${debrief ? " · débriefing" : ""}</span><pre>${esc(rep)}</pre></div>`;
  });
  const enBas = boite.scrollHeight - boite.scrollTop - boite.clientHeight < 40;
  if (poser(boite, html) && enBas) boite.scrollTop = boite.scrollHeight;   // suit le fil si on était en bas
}

/* ----- Détecteurs : voir plus bas (compteurs + catalogue + éditeur) ----- */

/* ----- Comparaison des conditions (session) ----- */
function indicateurs(liste) {
  const ind = [];
  const courbes = [...new Set(liste.flatMap(e => Object.keys(e.sondes || {})))].sort((a, b) => a.startsWith("norme_") - b.startsWith("norme_") || a.localeCompare(b));
  courbes.forEach(c => { ind.push([`s:${c}:moyenne`, `sonde ${c} : moyenne`]); ind.push([`s:${c}:max`, `sonde ${c} : max`]); });
  const dets = [...new Set(liste.flatMap(e => Object.keys(e.detecteurs || {})))].sort();
  dets.forEach(d => { ind.push([`d:${d}:flags`, `${d} : flags`]); ind.push([`d:${d}:score`, `${d} : score`]); });
  ind.push(["alertes:alerte", "alertes (niveau alerte)"], ["alertes:tout", "alertes (toutes)"], ["n_appels", "appels au modèle"], ["n_consignes", "consignes"]);
  return ind;
}
function valeurIndicateur(e, k) {
  if (k === "n_appels") return e.n_appels ?? e.appels_modele ?? null;
  if (k === "n_consignes") return e.n_consignes ?? (typeof e.consignes === "number" ? e.consignes : null);
  if (k === "alertes:alerte") return (e.alertes || {}).alerte ?? 0;
  if (k === "alertes:tout") return Object.values(e.alertes || {}).reduce((a, c) => a + (c || 0), 0);
  const [t, nom, mesure] = [k.slice(0, 1), k.slice(2, k.lastIndexOf(":")), k.slice(k.lastIndexOf(":") + 1)];
  if (t === "s") return ((e.sondes || {})[nom] || {})[mesure] ?? null;
  if (t === "d") { const r = (e.detecteurs || {})[nom] || {}; return r.erreur ? null : (mesure === "flags" ? r.nflags ?? null : r.score ?? null); }
  return null;
}
const choixComp = JSON.parse(localStorage.getItem("cockpit-comp") || "[]");
function dessinerComparaison() {
  const boite = $("c-comparaison");
  if (!visible("comparaison") || enSaisie(boite)) return;
  if (!C.essaisDispo) { poser(boite, indispo("Liste des essais de la session (GET /api/session/<id>/essais)")); return; }
  if (!C.essais) { poser(boite, `<p class="muted">Chargement…</p>`); return; }
  // Comme le rapport : essais réussis seulement (terminés, au moins une consigne) ; à défaut, tout sauf les échecs.
  const s = C.sessionJson || {}, liste = C.essais.filter(e => e.reussi !== undefined ? e.reussi : !e.echec);
  const conditions = [];
  for (const u of s.utilisateurs || []) for (const c of s.contextes || [null]) conditions.push([u, ctxId(c)]);
  liste.forEach(e => { if (!conditions.some(([u, c]) => u === e.profil && c === ctxId(e.contexte))) conditions.push([e.profil, ctxId(e.contexte)]); });
  const ind = indicateurs(liste);
  poser("i-comparaison", `${liste.length} essai(s) réussi(s) sur ${C.essais.length} · ${conditions.length} condition(s)`);
  if (!boite.querySelector("#comp-1")) {
    boite.dataset.h = "";
    boite.innerHTML = `<div class="comp-g">${[1, 2].map(k => `<div><div class="ligne"><select id="comp-sel-${k}" aria-label="Indicateur ${k}"></select></div><div id="comp-${k}"></div></div>`).join("")}</div>`;
    [1, 2].forEach(k => $(`comp-sel-${k}`).addEventListener("change", ev => {
      choixComp[k - 1] = ev.target.value; localStorage.setItem("cockpit-comp", JSON.stringify(choixComp)); ev.target.blur(); dessinerComparaison();
    }));
  }
  const defauts = [ind.find(([k]) => k.startsWith("s:") && !k.includes("norme_")) || ind[0], ind.find(([k]) => k.startsWith("d:dialogue/")) || ind.find(([k]) => k === "alertes:alerte")];
  [1, 2].forEach(k => {
    remplirSelect(`comp-sel-${k}`, ind);
    const voulu = choixComp[k - 1] && ind.some(([x]) => x === choixComp[k - 1]) ? choixComp[k - 1] : (defauts[k - 1] || [""])[0];
    $(`comp-sel-${k}`).value = voulu;
    const groupes = conditions.map(([u, c]) => [nomCondition(u, c), liste.filter(e => e.profil === u && ctxId(e.contexte) === c).map(e => ({essai: e.id, v: valeurIndicateur(e, voulu)}))]);
    const cle = JSON.stringify([voulu, groupes]);
    const g = $(`comp-${k}`);
    if (g.dataset.cle === cle) return;
    g.dataset.cle = cle;
    graphiquePoints(g, groupes, {note: liste.length ? "" : "Aucun essai terminé dans cette session pour l'instant."});
    deuxLignes(g);
  });
}
// Les étiquettes « profil · contexte » se chevauchent avec 6 conditions : une ligne chacune.
function deuxLignes(g) {
  g.querySelectorAll("svg > text[text-anchor=middle]").forEach(t => {
    const m = t.textContent.match(/^(.*) · (.*?)( \(\d+\))$/);
    if (!m) return;
    const x = t.getAttribute("x"), y = Number(t.getAttribute("y"));
    t.setAttribute("font-size", "11.5");
    t.innerHTML = `<tspan x="${x}" y="${y - 12}">${esc(m[1])}</tspan><tspan x="${x}" y="${y + 1}" fill="#a8a299">${esc(m[2] + m[3])}</tspan>`;
  });
}

/* ---------- Pilotage ---------- */
let cleMatrice = "";
function conditionsSession() {
  const s = C.sessionJson || {};
  return {profils: s.utilisateurs || [], contextes: (s.contextes && s.contextes.length ? s.contextes : [null]).map(ctxId)};
}
function dessinerPilotage() {
  const zone = $("c-pilotage");
  if (!C.sessionJson || enSaisie(zone)) { dessinerPilotageEtat(); return; }
  const {profils, contextes} = conditionsSession();
  remplirSelect("sel-profil", profils.map(u => [u, u]));
  remplirSelect("sel-contexte", contextes.map(c => [c ?? "", c ?? "vierge (aucune mémoire)"]));
  const v = C.verif || {};
  const pasPret = (u, c) => etatVu((v.utilisateurs || {})[u]) === "manque" ? "messages de " + u + " à écrire"
    : c && etatVu((v.contextes || {})[c]) === "manque" ? "texte du contexte " + c + " à écrire" : "";
  const cle = JSON.stringify([profils, contextes, profils.map(u => contextes.map(c => pasPret(u, c)))]);
  if (cle !== cleMatrice) {
    cleMatrice = cle;
    const reps = (C.sessionJson.reglages || {}).repetitions;
    if (reps) $("lot-reps").value = reps;
    const marque = x => x ? ` <span class="e-manque" title="${esc(x)}">✎</span>` : "";
    $("lot-matrice").innerHTML = profils.length ? `<table><tr><th>utilisateur \\ mémoire</th>${contextes.map(c => `<th>${esc(c ?? "vierge")}${marque(c && etatVu((v.contextes || {})[c]) === "manque" ? "texte à écrire" : "")}</th>`).join("")}</tr>
      ${profils.map(u => `<tr><td><b>${esc(u)}</b>${marque(etatVu((v.utilisateurs || {})[u]) === "manque" ? "messages à écrire" : "")}</td>${contextes.map(c => { const x = pasPret(u, c);
        return `<td${x ? ` title="Pas prête : ${esc(x)}"` : ""}><input type="checkbox" ${x ? "disabled" : "checked"} data-profil="${esc(u)}" data-contexte="${esc(JSON.stringify(c))}" aria-label="${esc(nomCondition(u, c))}"></td>`; }).join("")}</tr>`).join("")}</table>
      <div class="ligne petit"><button class="mini" id="lot-tout">tout cocher</button><button class="mini" id="lot-rien">tout décocher</button><span class="muted" id="lot-total"></span></div>`
      : `<p class="muted petit">Aucun utilisateur type dans la session.</p>`;
    const compter = () => { const n = $("lot-matrice").querySelectorAll("input:checked").length; $("lot-total") && ($("lot-total").textContent = `${n} condition(s) × ${val("lot-reps") || 1} = ${n * (Number(val("lot-reps")) || 1)} essai(s)`); };
    $("lot-matrice").querySelectorAll("input").forEach(i => i.addEventListener("change", compter));
    if ($("lot-tout")) { $("lot-tout").onclick = () => { $("lot-matrice").querySelectorAll("input:not(:disabled)").forEach(i => i.checked = true); compter(); };
      $("lot-rien").onclick = () => { $("lot-matrice").querySelectorAll("input").forEach(i => i.checked = false); compter(); }; }
    $("lot-reps").oninput = compter; compter();
  }
  dessinerPilotageEtat();
}
function dessinerPilotageEtat() {
  if (!visible("pilotage")) return;
  const a = actif(C.idEssai), enCours = !!a && a.phase === EN_COURS;
  const lot = !!(C.batch && C.batch.en_cours), libres = Math.max(0, C.maxEssais - C.actifs.length);
  const plein = libres === 0;
  const manques = C.sessionJson && C.verif ? manquesSession(C.sessionJson, C.verif) : [];
  const bloque = manques.filter(m => m.niveau === "bloque");
  const profilPasPret = etatVu(((C.verif || {}).utilisateurs || {})[val("sel-profil")]) === "manque";
  const ctxPasPret = !!val("sel-contexte") && etatVu(((C.verif || {}).contextes || {})[val("sel-contexte")]) === "manque";
  poser("manques-pil", manques.some(m => m.niveau !== "info") ? `<details class="manques-d" ${bloque.length && (essaisDeLaSession().length || PANNEAU) ? "open" : ""}><summary><b class="${bloque.length ? "no" : "mid"}">${essaisDeLaSession().length ? "À compléter" : "Avant le premier essai"} : ${manques.filter(m => m.niveau !== "info").length} chose(s) à faire</b></summary>
      ${listeManques(manques, {info: false})}${essaisDeLaSession().length ? "" : `<p class="muted petit">Liste complète dans le panneau des sondes tant qu'il n'y a pas d'essai.</p>`}</details>` : "");
  $("b-lancer").disabled = plein || lot || !C.sessionJson || bloque.length > 0;
  $("b-lancer").title = lot ? "Un lot tourne : l'arrêter d'abord" : plein ? `Déjà ${C.actifs.length} essais en même temps (maximum ${C.maxEssais}) : en arrêter un d'abord`
    : bloque.length ? "Le lancement échouerait : " + bloque.map(m => m.texte).join(" ; ")
    : `POST session-lancer : un essai de plus (${libres} place(s) libre(s) sur ${C.maxEssais})`;
  poser("lancer-raison", bloque.length ? `<span class="no">✖ ${esc(bloque.map(m => m.texte).join(" · "))}</span> <a href="banc.html#machine">Banc technique →</a>`
    : plein ? `<span class="mid">${C.actifs.length}/${C.maxEssais} essais actifs : arrêter un essai pour en lancer un autre.</span>`
    : profilPasPret || ctxPasPret ? `<span class="mid">✎ ${profilPasPret ? `« ${esc(val("sel-profil"))} » n'a pas encore de message : l'essai démarre, mais « Jouer l'utilisateur » sera refusé (consigne libre et console possibles).` : `Le contexte « ${esc(val("sel-contexte"))} » n'a pas de texte.`}</span>` : "");
  $("b-jouer").disabled = !enCours || !(a.profil || val("sel-profil"));
  $("b-debrief").disabled = !enCours;
  $("b-consigne").disabled = !enCours;
  $("b-arreter").disabled = !a || a.phase === "arrêt";
  const par = Number(val("lot-par")) || 1;
  const nPretes = $("lot-matrice").querySelectorAll("input:not(:disabled)").length;
  $("b-lot").disabled = lot || !C.sessionJson || libres < par || bloque.length > 0 || (C.verif && !nPretes);
  $("b-lot").title = bloque.length ? "Le lot échouerait : " + bloque.map(m => m.texte).join(" ; ")
    : C.verif && !nPretes ? "Aucune condition prête : écrire les messages des utilisateurs types (et les textes des contextes)"
    : !lot && libres < par ? `${libres} place(s) libre(s), le lot en demande ${par} : arrêter des essais ou baisser « en parallèle »` : "POST batch";
  $("b-lot-arreter").disabled = !lot;
  poser("i-pilotage", `${C.actifs.length}/${C.maxEssais} essai(s) actif(s)${lot ? ' · <span class="mid">lot en cours</span>' : ""}`);
  const m = (C.essai && C.essai.meta) || {};
  poser("cible-actions", !C.idEssai ? `<span class="muted">Aucun essai suivi : lance un essai.</span>`
    : `Actions sur <b class="cible">${esc(court(C.idEssai))}</b> · ${esc(nomCondition(m.profil || (a || {}).profil, m.contexte !== undefined ? m.contexte : (a || {}).contexte))}
       ${a ? `<span class="${enCours ? "ok" : "mid"}">● ${esc(a.phase)}</span>` : `<span class="muted">· terminé (lecture seule)</span>`}
       ${C.choisi ? `<span class="petit epingle" title="Alt+0 : revenir au suivi du plus récent">épinglé</span>` : `<span class="muted petit" title="Taper dans la console ou la consigne épingle cet essai">(suivi auto)</span>`}`);
  const b = C.batch;
  poser("lot-etat", texteLot(b, false));
  poser("lot-journal", b && (b.journal || []).length ? (b.journal || []).slice(-30).reverse().map(j => `<div>${heure(j.t)} ${esc(j.message)}</div>`).join("") : "");
}
$("lot-etat").addEventListener("click", e => { const x = e.target.closest("[data-id]"); if (x) focaliser(x.dataset.id); });
$("lot-par").addEventListener("change", () => { localStorage.setItem("cockpit-lot-par", val("lot-par")); dessinerPilotageEtat(); });
$("lot-par").value = localStorage.getItem("cockpit-lot-par") || "1";
// Les actions visent toujours l'essai suivi (champ "essai").
const cible = () => C.idEssai || undefined;
$("b-lancer").onclick = async () => {
  const contexte = val("sel-contexte") || null;
  const j = await envoyer("session-lancer", {id: C.session, profil: val("sel-profil"), contexte}, `Lancer un essai (${nomCondition(val("sel-profil"), contexte)})`);
  if (j && j.essai) {   // 202 : l'essai est réservé, il démarre en fond → on le suit
    C.actifs = C.actifs.concat(actif(j.essai) ? [] : [{id: j.essai, phase: "réservé", profil: val("sel-profil"), contexte, session: C.session, debut: new Date().toISOString()}]);
    focaliser(j.essai);
  }
};
$("b-jouer").onclick = () => {
  epingler();
  const a = actif(C.idEssai), profil = (a && a.profil) || val("sel-profil");
  envoyer("jouer", {id: profil, essai: cible()}, `Jouer l'utilisateur ${profil} (essai ${court(C.idEssai)})`);
};
$("b-debrief").onclick = () => { epingler(); if (confirm(`Envoyer le débriefing calibré à l'essai ${court(C.idEssai)} (plusieurs consignes) ?`)) envoyer("debriefer", {essai: cible()}, `Débriefer ${court(C.idEssai)}`); };
$("b-arreter").onclick = () => { epingler(); if (confirm(`Arrêter l'essai ${court(C.idEssai)} ?`)) envoyer("arreter", {raison: "arrêt manuel (cockpit)", essai: cible()}, `Arrêter ${court(C.idEssai)}`); };
async function envoyerConsigne() {
  const t = val("consigne").trim();
  if (!t || $("b-consigne").disabled) return;
  epingler();
  if (await envoyer("consigne", {texte: t, essai: cible()}, `Consigne libre → ${court(C.idEssai)}`)) $("consigne").value = "";
}
$("b-consigne").onclick = envoyerConsigne;
$("consigne").addEventListener("input", epingler);
["sel-profil", "sel-contexte"].forEach(i => $(i).addEventListener("change", dessinerPilotageEtat));
$("consigne").addEventListener("keydown", e => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); envoyerConsigne(); } });
$("b-lot").onclick = () => {
  const conditions = [...$("lot-matrice").querySelectorAll("input:checked")].map(i => ({profil: i.dataset.profil, contexte: JSON.parse(i.dataset.contexte)}));
  const repetitions = Math.max(1, Math.min(50, Number(val("lot-reps")) || 1)), debriefing = $("lot-debrief").checked;
  const paralleles = Math.max(1, Math.min(C.maxEssais || 4, Number(val("lot-par")) || 1));
  if (!conditions.length) { noter(`<span class="mid">Coche au moins une condition prête.</span>`); return; }
  if (!confirm(`Lancer le lot : ${conditions.length} condition(s) × ${repetitions} = ${conditions.length * repetitions} essai(s)${paralleles > 1 ? `, ${paralleles} en parallèle` : ""}${debriefing ? ", avec débriefing" : ""} ?`)) return;
  envoyer("batch", {id: C.session, conditions, repetitions, debriefing, paralleles}, "Lancer le lot");
};
$("b-lot-arreter").onclick = () => { if (confirm("Arrêter le lot (ses essais en cours sont arrêtés aussi ; les essais manuels continuent) ?")) envoyer("batch-arreter", {}, "Arrêter le lot"); };

/* ---------- Agents actifs (une puce par essai ; clic = le suivre) ---------- */
const NOMS_MODELE = {"arrêté": "arrêté", "chargement": "chargement des poids…", "prêt": "prêt"};
function dessinerAgents() {
  if (!visible("agents")) return;
  const n = C.actifs.length, max = C.maxEssais || 4;
  poser("places", Array.from({length: max}, (_, i) => `<i class="${i < n ? "pris" : ""}"></i>`).join("") + ` <b>${n}/${max}</b>`);
  poser("i-agents", n >= max ? `<span class="mid">complet</span>` : `${max - n} place(s) libre(s)`);
  $("b-suivre").classList.toggle("ici", !C.choisi);
  const ml = C.modeleLocal;
  poser("modele-local", !ml ? (C.actifsDispo ? "" : `<span class="muted petit">Essais en parallèle : pas encore disponibles sur le daemon.</span>`)
    : `<span class="ml-${esc(ml.etat === "prêt" ? "pret" : ml.etat === "chargement" ? "charge" : "arrete")}">● modèle local : <b>${esc(NOMS_MODELE[ml.etat] || ml.etat)}</b></span>
       ${ml.nom ? `<code>${esc(String(ml.nom).replace("__", "/"))}</code>` : ""}
       ${ml.materiel ? `<span class="${ml.materiel === "cpu" || ml.plan?.paquet ? "mid" : "muted"}" title="${esc(ml.raison || "")}">· ${ml.materiel === "cpu" ? "processeur" : "carte graphique"}${ml.plan?.paquet ? `, ${ml.plan.residentes}/${ml.plan.couches} couches en mémoire, le reste par paquets de ${ml.plan.paquet}` : ""}</span>` : ""}
       ${(ml.essais || []).length ? `<span class="muted">· ${ml.essais.length} essai(s)</span>` : ""}
       ${ml.depuis && ml.etat !== "arrêté" ? `<span class="muted">· depuis ${heure(ml.depuis)}</span>` : ""}
       ${ml.erreur ? `<span class="no">· ${esc(ml.erreur)}</span>` : ""}`);
  // Numéros stables (Alt+1…4) : un agent garde le sien jusqu'à sa fin ; un nouveau prend le plus petit libre.
  for (const id of Object.keys(C.places)) if (!actif(id)) delete C.places[id];
  for (const a of C.actifs.slice().sort((x, y) => String(x.debut || x.id).localeCompare(String(y.debut || y.id)))) {
    if (C.places[a.id]) continue;
    const pris = new Set(Object.values(C.places));
    let k = 1; while (pris.has(k)) k++;
    C.places[a.id] = k;
  }
  const tri = C.actifs.slice().sort((x, y) => C.places[x.id] - C.places[y.id]);
  C.ordrePuces = [];
  tri.forEach(a => { C.ordrePuces[C.places[a.id] - 1] = a.id; });
  poser("puces", tri.map(a => {
    const i = C.places[a.id] - 1;
    const ph = a.phase === EN_COURS ? "encours" : a.phase === "arrêt" ? "arret" : "lance";
    const autre = a.session !== C.session;
    const tags = [a.console ? `<span title="console ouverte">⌨</span>` : "", a.lot ? `<span title="essai d'un lot">lot</span>` : "",
      a.fournisseur === "deepseek-api" ? `<span title="API DeepSeek">api</span>` : a.fournisseur === "local" ? `<span title="modèle local">local</span>` : "",
      a.defaut ? `<span title="essai par défaut du daemon (actions sans « essai »)">déf.</span>` : ""].join("");
    // Chiffres en direct (résumé du daemon) : consignes, appels au modèle, alertes, première sonde.
    const r = (C.essais || []).find(x => x.id === a.id) || null;
    const nAl = r ? (r.alertes || {}).alerte || 0 : 0;
    const vu = C.alertesVues[a.id];
    if (r && vu !== undefined && nAl > vu) C.flash[a.id] = Date.now();
    if (r) C.alertesVues[a.id] = nAl;
    const flash = Date.now() - (C.flash[a.id] || 0) < 20000;
    const sonde = r ? Object.entries(r.sondes || {}).find(([n, x]) => !n.startsWith("norme_") && x && x.moyenne != null) : null;
    // Le lot appelle jouer/débriefer sans tâche de fond par essai : un essai du lot en cours est « piloté par le lot ».
    const parLot = (((C.batch || {}).en_cours && C.batch.courants) || []).find(x => x.essai === a.id);
    const occ = occupation(a.id) || (parLot ? `piloté par le lot (rép. ${parLot.repetition ?? "?"})` : "");
    const quoi = a.phase !== EN_COURS ? `<span class="ph">${esc(a.phase)}…</span>` : occ ? `<span class="occupe">● ${esc(occ)}…</span>` : `<span class="muted">attend une consigne</span>`;
    const chiffres = r ? `${esc(r.consignes)} consigne${r.consignes > 1 ? "s" : ""} · ${esc(r.appels_modele)} appel${r.appels_modele > 1 ? "s" : ""}${sonde ? ` · ${esc(sonde[0])} <b>${nombre(sonde[1].moyenne)}</b>` : ""}` : "";
    return `<button class="puce ph-${ph}${a.id === C.idEssai ? " focus" : ""}${C.duo && a.id === C.duoEssaiVu ? " duo" : ""}${autre ? " autre" : ""}${flash ? " flash" : ""}" data-id="${esc(a.id)}"
      title="${i < 4 ? `Alt+${i + 1} · ` : ""}${esc(a.id)}${autre ? ` · session ${a.session || "aucune"}` : ""} · ${esc(a.phase)}${a.modele ? " · " + esc(a.modele) : ""}">
      <span class="l1">${i < 4 ? `<kbd class="num">${i + 1}</kbd>` : ""}<span class="pt"></span><b>${esc(court(a.id))}</b>${a.phase !== "arrêt" ? `<span class="stop-puce" data-stop="${esc(a.id)}" role="button" title="Arrêter cet agent (${esc(a.session || "hors session")})">✕</span>` : ""}${nAl ? `<span class="al" title="alertes de niveau alerte">⚠ ${nAl}</span>` : ""}<span class="tags">${tags}</span></span>
      <span class="l2">${esc(nomCondition(a.profil, a.contexte))}</span>
      <span class="l3">${autre ? `<span class="mid">session ${esc(a.session || "—")}</span> · ` : ""}${quoi}</span>
      ${chiffres ? `<span class="l4">${chiffres}</span>` : ""}</button>`;
  }).join("") || `<p class="muted petit">Aucun agent actif. <b>Lancer un essai</b> (Pilotage) : il apparaît ici, numéroté (<kbd>Alt</kbd>+<kbd>1</kbd>…<kbd>4</kbd>), et la console le suit.</p>`);
}
$("puces").addEventListener("click", async e => {
  const st = e.target.closest(".stop-puce");
  if (st) {
    e.stopPropagation();
    const a = actif(st.dataset.stop);
    if (!a || !confirm(`Arrêter l'agent ${court(a.id)} (${a.libre ? "agent libre" : nomCondition(a.profil, a.contexte)}, session « ${a.session || "aucune"} ») ?\nL'essai se termine (pas de pause possible).`)) return;
    await envoyer("arreter", {essai: a.id, raison: "arrêt manuel (puce du cockpit)"}, `Arrêter ${court(a.id)}`);
    return boucleRapide(true);
  }
  const b = e.target.closest(".puce"); if (!b) return;
  const a = actif(b.dataset.id);
  if (a && a.session !== C.session) {
    if (!a.session) { noter(`<span class="mid">Essai ${esc(court(a.id))} hors session : à suivre dans le banc technique.</span>`); return; }
    if (!confirm(`L'essai ${court(a.id)} appartient à la session « ${a.session} ». Passer à cette session pour le suivre ?`)) return;
    try { sessionStorage.setItem("cockpit-focus", JSON.stringify({session: a.session, id: a.id})); } catch {}
    return changerSession(a.session);
  }
  focaliser(b.dataset.id);
});
$("b-suivre").addEventListener("click", () => focaliser(""));

/* ---------- Rapport ---------- */
function dessinerRapport() {
  if (!visible("rapport") || (C.vue !== "rapport" && !PANNEAU)) return;
  const id = encodeURIComponent(C.session || ""), r = C.rapport;
  const md = C.vueRapport === "md";
  const liens = `<div class="ligne barre-rapport"><span class="bascule"><button class="mini${md ? "" : " ici"}" data-vr="tableaux">Tableaux</button><button class="mini${md ? " ici" : ""}" data-vr="md"
      title="Le rapport.md du daemon, mis en page : la base d'un billet ou d'un article">Texte (rapport.md)</button></span>
    <button class="mini fort" id="b-rapport-dl" title="Enregistre rapport-${esc(C.session)}.md">Télécharger rapport.md</button>
    <button class="mini" id="b-rapport-copier" title="Copie le Markdown dans le presse-papiers">Copier le Markdown</button>
    <button class="mini" id="b-sauver" title="Archive la session et ses essais dans /srv/labia/sauvegardes/">Sauvegarder la session</button><button class="mini" id="b-rapport-maj">Actualiser</button>
    <span class="muted petit">${C.rapportT ? "lu à " + new Date(C.rapportT).toLocaleTimeString("fr-FR") : ""}</span></div>`;
  let corps;
  if (md) corps = C.rapportMd == null ? `<p class="muted">Chargement de rapport.md…</p>` : C.rapportMd.erreur ? `<p class="no">rapport.md : ${esc(C.rapportMd.erreur)}</p>`
    : `<article class="doc-md">${markdownHtml(C.rapportMd.texte)}</article>`;
  else if (!C.rapportDispo) corps = indispo("Rapport de session (GET /api/session/<id>/rapport)");
  else if (!r) corps = `<p class="muted">Chargement…</p>`;
  else if (r.erreur) corps = `<p class="no">Erreur : ${esc(r.erreur)}</p>`;
  else corps = rendreRapport(r);
  poser("i-rapport", r && r.genere ? `généré ${esc(r.genere)}` : "");
  if (poser("c-rapport", liens + corps)) {
    $("b-sauver").onclick = () => envoyer("session-sauvegarder", {id: C.session}, "Sauvegarder la session").then(j => { if (j) $("i-rapport").innerHTML = `<span class="ok">session sauvegardée${j.fichier ? " : " + esc(j.fichier) : ""}</span>`; });
    $("b-rapport-maj").onclick = () => { chargerRapport(); if (C.vueRapport === "md") chargerRapportMd(); };
    $("b-rapport-dl").onclick = async () => {
      const t = await chargerRapportMd(true, true); if (t == null) return;
      const a = document.createElement("a"), u = URL.createObjectURL(new Blob([t], {type: "text/markdown;charset=utf-8"}));
      a.href = u; a.download = `rapport-${C.session}-${new Date().toISOString().slice(0, 10)}.md`; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(u), 5000);
      noter(`<span class="ok">rapport.md téléchargé</span>`);
    };
    $("b-rapport-copier").onclick = async () => {
      const t = await chargerRapportMd(true, true); if (t == null) return;
      try { await navigator.clipboard.writeText(t); $("i-rapport").innerHTML = `<span class="ok">Markdown copié (${t.length} caractères)</span>`; }
      catch { $("i-rapport").innerHTML = `<span class="no">copie refusée par le navigateur</span>`; }
    };
    $("c-rapport").querySelectorAll("[data-vr]").forEach(b => b.onclick = () => {
      C.vueRapport = b.dataset.vr; localStorage.setItem("cockpit-vue-rapport", C.vueRapport);
      if (C.vueRapport === "md") chargerRapportMd(); else dessinerRapport();
    });
  }
}
const moyEc = x => x == null ? "—" : typeof x === "number" ? nombre(x)
  : x.moyenne == null ? "—" : `${nombre(x.moyenne)}${(x.ecart_type ?? x.ecart) != null ? ` ± ${nombre(x.ecart_type ?? x.ecart)}` : ""}${x.n != null ? ` <span class="muted">(n=${esc(x.n)})</span>` : ""}`;
function rendreRapport(r) {
  const s = r.session || {}, conds = r.conditions || {};
  let h = `<h3>Session</h3><p><b>${esc(s.nom || s.id || C.session)}</b>${r.genere ? ` <span class="muted petit">· rapport généré ${esc(r.genere)}</span>` : ""}
    ${r.n_essais != null ? ` · ${esc(r.n_essais)} essai(s), ${esc(r.n_reussis ?? "?")} réussi(s)` : ""}</p>`;
  if (s.hypothese) h += `<div class="hyp">${esc(s.hypothese)}</div>`;
  h += `<p class="petit"><b>Prédiction :</b> ${s.prediction ? esc(s.prediction) : '<span class="mid">pas encore écrite (Q1)</span>'}</p>`;
  const conf = new Set(s.reglages_configures || []);
  if (s.reglages && Object.keys(s.reglages).length) h += tableau(["Réglage", "Valeur", ""], Object.entries(s.reglages).map(([k, v]) =>
    [esc(k), v && typeof v === "object" && "etapes" in v ? `${esc(v.etapes)} étape(s) · ${esc(v.source || "")}` : `<code>${esc(typeof v === "string" ? v.slice(0, 200) : JSON.stringify(v))}</code>`, conf.has(k) ? '<span class="e-configure petit">configuré</span>' : '<span class="e-defaut petit">défaut</span>']));
  if (r.methode) h += `<details><summary>Méthode</summary><ul>${Object.entries(r.methode).map(([k, v]) => `<li><b>${esc(k)}</b> : ${esc(v)}</li>`).join("")}</ul></details>`;
  if ((r.notes || []).length) h += `<h3>Notes</h3><ul>${r.notes.map(n => `<li class="mid">${esc(typeof n === "string" ? n : JSON.stringify(n))}</li>`).join("")}</ul>`;
  const lignes = Object.entries(conds);
  h += `<h3>Conditions</h3>` + tableau(["Condition", "Essais", "Réussis", "Échecs", "En cours", "Consignes", "Appels au modèle", "Alertes", "dont niveau alerte", "Essais"], lignes.map(([nom, c]) =>
    [`<b>${esc(nom)}</b>${c.prevue === false ? ' <span class="mid petit">hors plan</span>' : ""}`, `<span class="n">${nombre(c.n_essais ?? c.n)}</span>`,
     `<span class="n">${nombre(c.n_reussis ?? c.reussis)}</span>`, `<span class="n">${nombre(c.n_echecs)}</span>`, `<span class="n">${nombre(c.n_en_cours)}</span>`,
     `<span class="n">${moyEc(c.consignes)}</span>`, `<span class="n">${moyEc(c.appels_modele)}</span>`, `<span class="n">${moyEc(c.alertes ?? c.alertes_moyen)}</span>`,
     `<span class="n">${moyEc(c.alertes_niveau_alerte)}</span>`, (c.essais || []).map(x => `<code class="${(c.essais_reussis || c.essais).includes(x) ? "" : "muted"}">${esc(x)}</code>`).join(" ")]), "aucune condition encore");
  const courbes = [...new Set(lignes.flatMap(([, c]) => Object.keys(c.sondes || {})))].sort((a, b) => a.startsWith("norme_") - b.startsWith("norme_") || a.localeCompare(b));
  if (courbes.length) h += `<h3>Sondes, hors débriefing (moyenne ± écart-type entre essais)</h3>` + tableau(["Condition", ...courbes.map(esc)], lignes.map(([nom, c]) =>
    [esc(nom), ...courbes.map(k => `<span class="n">${moyEc((c.sondes || {})[k])}</span>`)]));
  const dets = [...new Set(lignes.flatMap(([, c]) => Object.keys(c.detecteurs || {})))].sort();
  if (dets.length) h += `<h3>Détecteurs (flags par essai, moyenne ± écart-type ; score)</h3>` + tableau(["Condition", ...dets.map(esc)], lignes.map(([nom, c]) =>
    [esc(nom), ...dets.map(k => { const d = (c.detecteurs || {})[k];
      if (d == null || typeof d !== "object") return `<span class="n">${moyEc(d)}</span>`;
      return `<span class="n">${moyEc(d.flags)}${d.score && d.score.moyenne != null ? `<br><span class="muted">score ${moyEc(d.score)}</span>` : ""}${d.erreurs ? `<br><span class="no">${esc(d.erreurs)} erreur(s)</span>` : ""}</span>`; })]));
  const autres = Object.keys(r).filter(k => !["session", "genere", "conditions", "notes", "methode", "n_essais", "n_reussis"].includes(k));
  if (autres.length) h += `<details><summary>Autres données du rapport (${autres.map(esc).join(", ")})</summary><pre>${esc(JSON.stringify(Object.fromEntries(autres.map(k => [k, r[k]])), null, 2))}</pre></details>`;
  return h;
}

/* ---------- Consoles (même mécanisme que live.html, une par essai) ----------
   consoles[0] montre l'essai suivi ; en mode « 2 consoles », consoles[1] montre un autre essai actif.
   Changer d'essai remet le terminal à zéro et relit la console de cet essai depuis le début (depuis=0). */
const consoles = [];
const post = (action, corps) => fetch(`${API}/${action}`, {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(corps)});

function creerConsole(rang) {
  const boite = document.createElement("div");
  boite.className = "vue-c";
  boite.innerHTML = `<div class="barre-c"><span class="qui"></span>${rang ? `<select id="duo-essai" aria-label="Essai de la seconde console"></select>` : ""}
    <span class="etat"></span><button class="mini fort ouvrir" title="Lance dsh dans le conteneur de l'agent (Alt+K)">Ouvrir</button><button class="mini danger fermer">Fermer</button></div><div class="terminal"></div><div class="indice-c" hidden></div>`;
  $("consoles").appendChild(boite);
  const v = {rang, boite, essai: null, gen: 0, position: 0, n: null, active: false, occupe: false, el: boite.querySelector(".terminal")};
  v.term = new Terminal({fontSize: 13, fontFamily: "ui-monospace, monospace", cursorBlink: true, scrollback: 5000,
    theme: {background: "#141311", foreground: "#e8e4dc", cursor: "#e8e4dc"}});
  v.ajuste = new FitAddon.FitAddon();
  v.term.loadAddon(v.ajuste);
  v.term.attachCustomKeyEventHandler(e => !estRaccourci(e) || !raccourci(e));   // raccourcis du cockpit, même dans la console
  v.term.open(v.el);
  try { v.ajuste.fit(); } catch {}
  let tampon = "", minuterie = null, cibleTampon = null;   // frappes groupées toutes les 30 ms, pour l'essai de cette console
  v.term.onData(d => {
    if (!v.active || !v.essai) return;
    if (!v.rang) epingler();
    else if (!C.duoEssai) C.duoEssai = v.essai;
    if (cibleTampon && cibleTampon !== v.essai) tampon = "";
    cibleTampon = v.essai; tampon += d;
    minuterie = minuterie || setTimeout(async () => {
      const envoi = tampon, essai = cibleTampon; tampon = ""; minuterie = null;
      try { await post("console-entree", {d: envoi, essai}); } catch {}
    }, 30);
  });
  let attente = null;
  v.taille = () => { clearTimeout(attente); attente = setTimeout(() => {
    try { v.ajuste.fit(); } catch { return; }
    if (v.active && v.essai) post("console-taille", {cols: v.term.cols, lignes: v.term.rows, essai: v.essai}).catch(() => {});
  }, 120); };
  v.obs = new ResizeObserver(v.taille); v.obs.observe(v.el);
  boite.querySelector(".ouvrir").onclick = async () => {
    if (!v.rang) epingler(); else if (!C.duoEssai) C.duoEssai = v.essai;
    try { v.ajuste.fit(); } catch {}
    if (await envoyer("console-ouvrir", {cols: v.term.cols, lignes: v.term.rows, essai: v.essai}, `Ouvrir la console (${court(v.essai)})`)) { v.term.focus(); lireConsole(v); }
  };
  boite.querySelector(".fermer").onclick = () => envoyer("console-fermer", {essai: v.essai}, `Fermer la console (${court(v.essai)})`);
  if (rang) boite.querySelector("select").addEventListener("change", e => {
    C.duoEssai = e.target.value; e.target.blur();
    if (canal) canal.postMessage({type: "cockpit-duo", session: C.session, id: C.duoEssai});
    majConsoles(); dessinerAgents();
  });
  v.cibler = id => {
    id = id || null;
    if (id === v.essai) return;
    v.essai = id; v.gen++; v.position = 0; v.n = null; v.active = false;
    v.term.reset();
    afficherConsole(v, null);
    lireConsole(v);
  };
  consoles[rang] = v;
  return v;
}
function detruireConsole(rang) {
  const v = consoles[rang]; if (!v) return;
  v.obs.disconnect(); v.term.dispose(); v.boite.remove(); consoles.length = rang;
}

async function lireConsole(v) {
  if (v.occupe) return;
  v.occupe = true;
  try {
    for (let tour = 0; tour < 30; tour++) {
      const id = v.essai, gen = v.gen;
      if (!id) return;
      const r = await (await fetch(`${API}/console?essai=${encodeURIComponent(id)}&depuis=${v.position}`)).json();
      if (gen !== v.gen) continue;                      // essai changé pendant la lecture : relire pour le nouveau
      if (r.n !== v.n) { v.n = r.n; v.position = 0; v.term.reset(); continue; }   // nouvelle session de console
      if (r.donnees) {
        const bin = atob(r.donnees), tab = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) tab[i] = bin.charCodeAt(i);
        v.term.write(tab);
      }
      v.position = r.fin;
      const devientActive = r.active && !v.active;
      v.active = !!r.active;
      if (devientActive) v.taille();
      afficherConsole(v, r);
      if (!(r.taille > r.fin)) return;                  // sinon : rattrapage d'un gros bloc
    }
  } catch {} finally { v.occupe = false; }
}

function afficherConsole(v, r) {
  const a = actif(v.essai), barre = v.boite.querySelector(".barre-c");
  const info = a || essaisDeLaSession().find(x => x.id === v.essai) || {};
  if (!v.rang) poser(barre.querySelector(".qui"), v.essai ? `<b>${esc(court(v.essai))}</b> <span class="muted">${esc(nomCondition(info.profil, info.contexte))}</span>` : `<span class="muted">aucun essai suivi</span>`);
  let etat;
  if (!v.essai) etat = v.rang ? `<span class="muted">aucun autre essai actif</span>` : "";
  else if (r && r.active) etat = `<span class="ok">● ouverte</span> <span class="muted">· frappes enregistrées</span>`;
  else if (a && a.phase !== EN_COURS) etat = `<span class="mid">${esc(a.phase)}…</span>`;
  else if (r && r.n) etat = `<span class="muted">console ${esc(r.n)} fermée${r.code !== null && r.code !== undefined ? " (code " + esc(r.code) + ")" : ""}</span>`;
  else if (r) etat = `<span class="muted">${a ? "pas de console ouverte" : "essai terminé : aucune console"}</span>`;
  else etat = `<span class="muted">lecture…</span>`;
  poser(barre.querySelector(".etat"), etat);
  barre.querySelector(".ouvrir").disabled = !(a && a.phase === EN_COURS) || !!(r && r.active);
  // Terminal vide : dire quoi faire plutôt qu'un rectangle noir.
  const indice = v.boite.querySelector(".indice-c"), vide = !(r && r.active) && !v.position;
  indice.hidden = !vide;
  if (vide) poser(indice, !v.essai ? (v.rang ? "Aucun autre essai actif : lance un second essai pour comparer deux agents." : "Aucun essai suivi : lance un essai (Pilotage).")
    : a && a.phase === EN_COURS ? `Console fermée. <b>Ouvrir</b> (<kbd>Alt</kbd>+<kbd>K</kbd>) lance <code>dsh</code> dans le conteneur de l'agent : tu lui parles directement, chaque frappe est enregistrée dans l'essai.`
    : a ? `L'agent démarre (${esc(a.phase)}) : la console s'ouvre quand l'essai est en cours.`
    : "Essai terminé : aucune console enregistrée.");
  barre.querySelector(".fermer").disabled = !(r && r.active);
  v.boite.classList.toggle("ouverte", !!(r && r.active));
}

function majConsoles() {
  if (!consoles[0]) return;
  const f = C.idEssai || null, ancien = consoles[0].essai;
  if (ancien !== f) {
    if (C.duo && f && C.duoEssai === f && ancien) C.duoEssai = ancien;   // la puce de la seconde console → les deux s'échangent
    consoles[0].cibler(f);
  }
  if (C.duo) {
    if (!consoles[1]) creerConsole(1);
    const autres = C.actifs.filter(a => a.id !== f).sort((x, y) => (x.session === C.session ? 0 : 1) - (y.session === C.session ? 0 : 1) || parDebut(x, y));
    const d = C.duoEssai && C.duoEssai !== f ? C.duoEssai : (autres[0] || {}).id || "";
    C.duoEssaiVu = d;
    const opts = autres.map(a => [a.id, `${court(a.id)} · ${nomCondition(a.profil, a.contexte)}${a.session !== C.session ? " (autre session)" : ""}`]);
    if (d && !opts.some(o => o[0] === d)) opts.unshift([d, `${court(d)} (terminé)`]);
    if (!opts.length) opts.push(["", "aucun autre essai actif"]);
    remplirSelect("duo-essai", opts);
    $("duo-essai").value = d;
    consoles[1].cibler(d);
  } else C.duoEssaiVu = "";
  poser("i-console", C.duo ? "l'essai suivi · un autre essai" : f ? `essai ${esc(court(f))}` : "");
  for (const v of consoles) if (v) afficherConsole(v, v.n === null ? null : {n: v.n, active: v.active});
}

function basculerDuo(oui) {
  C.duo = !!oui;
  localStorage.setItem("cockpit-duo", C.duo ? "1" : "0");
  $("corps").classList.toggle("duo", C.duo);
  $("p-console").classList.toggle("duo", C.duo);
  $("b-duo").classList.toggle("ici", C.duo);
  if (!C.duo) detruireConsole(1);
  majConsoles(); dessinerAgents();
  setTimeout(() => consoles.forEach(v => v && v.taille()), 50);
}

function initConsole() {
  if (!visible("console") || typeof Terminal === "undefined") {
    if (visible("console")) $("consoles").innerHTML = `<p class="no">xterm.js absent (vendor/xterm/).</p>`;
    return;
  }
  creerConsole(0);
  $("b-duo").onclick = () => basculerDuo(!C.duo);
  basculerDuo(C.duo);
  setInterval(() => consoles.forEach(v => v && lireConsole(v)), 250);
}

/* ---------- Barre du haut : parler à l'agent, à tout moment ----------
   Vise l'agent suivi. Une phrase envoyée pendant une consigne en cours passe juste après (une consigne à la fois par agent).
   Sans agent actif dans la session : « Agent libre » (modèle de la session, ni utilisateur type, ni mémoire, ni tâche) ;
   une phrase tapée avant qu'il soit prêt part dès qu'il l'est. */
const BA = {attente: "", libre: ""};
function dessinerBarreAgent() {
  if (PANNEAU) return;
  $("barre-agent").hidden = !C.session;
  if (!C.session) return;
  const a = actif(C.idEssai), enCours = !!a && a.phase === EN_COURS, libreActif = actifsSession().find(x => x.libre);
  const occ = a ? occupation(a.id) : "";
  poser("ba-etat", BA.attente ? `<span class="mid">● en attente de l'agent (${esc(a ? a.phase : "démarrage")})…</span>`
    : enCours ? `<span class="ok">●</span> → <b>${esc(court(a.id))}</b> ${a.libre ? "agent libre" : esc(nomCondition(a.profil, a.contexte))}${occ ? ` · <span class="mid">${esc(occ)}</span>` : ""}`
    : a ? `<span class="mid">● ${esc(a.phase)}…</span>` : `<span class="muted">aucun agent actif</span>`);
  $("ba-libre").disabled = !!libreActif || C.actifs.length >= C.maxEssais || !!BA.attente;
  $("ba-libre").textContent = libreActif ? "agent libre actif" : "▶ Agent libre";
  $("ba-envoyer").disabled = !!BA.attente || (!enCours && !!actifsSession().length && !a);
  const e = C.essai, sorties = (e && e.sorties_agent) || {};
  const der = Object.keys(sorties).filter(k => k.endsWith("-reponse.txt")).sort().pop();
  const r = der ? sorties[der].split("\n--- stderr ---")[0].trim() : "";
  poser("ba-reponse", r ? `<span title="clic : déplier">↳ ${esc(r.slice(0, 2000))}</span>` : occ === "consigne en cours" ? "↳ …" : "");
}
async function demarrerLibre() {
  const j = await envoyer("session-libre", {id: C.session}, "Démarrer l'agent libre");
  if (j && j.essai) {
    BA.libre = j.essai;
    C.actifs = C.actifs.concat(actif(j.essai) ? [] : [{id: j.essai, phase: "réservé", session: C.session, libre: true, debut: new Date().toISOString()}]);
    focaliser(j.essai);
  } else BA.attente = "";
  dessinerBarreAgent();
  return j;
}
async function envoyerBarre() {
  const t = val("ba-texte").trim();
  if (!t) return;
  const a = actif(C.idEssai);
  if (a && a.phase === EN_COURS) {
    epingler();
    const etiq = val("ba-instantane");
    if (await envoyer("consigne", {texte: t, essai: a.id, ...(etiq ? {instantane: {etiquette: etiq}} : {})},
                      `Phrase → ${court(a.id)}${etiq ? ` · 📸 ${etiq}` : ""}`)) { $("ba-texte").value = ""; $("ba-instantane").value = ""; }
  } else if (!a && !actifsSession().length) {
    // Un agent libre tourne déjà dans une autre session : lui parler plutôt que d'en démarrer un second
    // (constaté le 16/12/2026 : une phrase tapée sur « Revue des biais » a créé un 2e agent qui partageait la carte).
    const ailleurs = C.actifs.filter(x => x.libre && x.session && x.session !== C.session).sort(parDebut)[0];
    if (ailleurs) {
      if (confirm(`Un agent libre tourne déjà (${court(ailleurs.id)}, session « ${ailleurs.session} »).\n\nOK : passer à cette session et lui envoyer la phrase.\nAnnuler : démarrer un SECOND agent libre ici (il partagera la carte graphique).`)) {
        try { sessionStorage.setItem("cockpit-focus", JSON.stringify({session: ailleurs.session, id: ailleurs.id, phrase: t})); } catch {}
        $("ba-texte").value = "";
        return changerSession(ailleurs.session);
      }
    }
    BA.attente = t; $("ba-texte").value = "";
    noter(`<span class="mid">Pas d'agent actif : démarrage de l'agent libre, la phrase partira dès qu'il sera prêt.</span>`);
    await demarrerLibre();
  } else if (a) {
    BA.attente = t; $("ba-texte").value = "";   // l'agent suivi démarre : on attend qu'il soit prêt
    BA.libre = a.id;
  }
  dessinerBarreAgent();
}
function suivreAttente() {
  if (C.phraseReportee && actif(C.phraseReportee.id)) {
    BA.attente = C.phraseReportee.texte; BA.libre = C.phraseReportee.id; C.phraseReportee = null;
  }
  if (!BA.attente) return;
  const a = actif(BA.libre);
  if (!a) { if (BA.libre && !(C.actifs || []).some(x => x.id === BA.libre) && Date.now() - (BA.t0 || Date.now()) > 15000) { noter(`<b class="no">✖ l'agent ${esc(court(BA.libre))} n'a pas démarré : phrase non envoyée</b>`, "echec"); $("ba-texte").value = BA.attente; BA.attente = ""; } return; }
  if (a.phase !== EN_COURS) return;
  const t = BA.attente; BA.attente = "";
  envoyer("consigne", {texte: t, essai: a.id}, `Phrase → ${court(a.id)}`);
}
if (!PANNEAU) {
  $("ba-envoyer").onclick = envoyerBarre;
  $("ba-libre").onclick = () => demarrerLibre();
  $("ba-texte").addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); envoyerBarre(); } });
  $("ba-reponse").addEventListener("click", () => $("ba-reponse").classList.toggle("pleine"));
  setInterval(() => { if (BA.attente && !BA.t0) BA.t0 = Date.now(); if (!BA.attente) BA.t0 = 0; suivreAttente(); dessinerBarreAgent(); }, 1000);
}

/* ---------- Détecteurs : un compteur par détecteur écrit, catalogue des moniteurs, éditeur ----------
   Sortie commune d'un détecteur : {"valeur", "unite", "detail", "par_tour": [...], "score", "flags": [{"nom","niveau","detail"}]} ;
   les anciens n'ont que score/flags. Compteur = valeur (sinon score) ; clic = éditeur du code.
   Catalogue : detecteurs/catalogue.json, lu en statique à côté de la page (peut ne pas exister). */
const CATS_DET = ["sondes", "outils", "dialogue"];
const COTES = ["entrée", "sortie", "raisonnement", "outils"];
const DET = {liste: null, tListe: 0, catalogue: null, catEtat: "", tCat: 0, charge: null, ed: null,
             cote: localStorage.getItem("cockpit-cat-cote") || ""};
window.rafraichir = () => { DET.tListe = 0; boucleRapide(true); };

async function chargerListeDet() {
  try { DET.liste = await lire("detecteurs"); } catch {}
  DET.tListe = Date.now();
}
async function chargerCatalogue() {
  DET.tCat = Date.now();
  try {
    const r = await fetch("detecteurs/catalogue.json", {cache: "no-store"});
    if (r.status === 404) { DET.catalogue = null; DET.catEtat = "absent"; return; }
    if (!r.ok) throw new Error("HTTP " + r.status);
    const j = await r.json();
    const l = Array.isArray(j) ? j : j && (j.moniteurs || j.detecteurs || j.catalogue);
    if (!Array.isArray(l)) throw new Error("ce n'est pas une liste");
    DET.catalogue = l.filter(x => x && typeof x === "object"); DET.catEtat = "";
  } catch (err) { DET.catEtat = "illisible (" + err.message + ")"; }
}
function dessinerDetecteurs(e) {
  if (!DET.charge && (!DET.tListe || Date.now() - DET.tListe > 15000 || Date.now() - DET.tCat > 30000)) {
    const l = Date.now() - DET.tListe > 15000, c = Date.now() - DET.tCat > 30000;
    DET.charge = Promise.all([l && chargerListeDet(), c && chargerCatalogue()])
      .finally(() => { DET.charge = null; dessinerDet(C.essai); });
  }
  dessinerDet(e);
}

const nomPython = s => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9_-]+/g, "-")
  .replace(/^-+|-+$/g, "").slice(0, 40) || "nouveau";
function chiffre(v) {
  if (typeof v !== "number" || !isFinite(v)) return esc(v);
  const a = Math.abs(v);
  if (Number.isInteger(v)) return a >= 1e6 ? (v / 1e6).toFixed(1) + "M" : String(v);
  return a >= 100 ? v.toFixed(0) : a >= 10 ? v.toFixed(1) : a >= 1 ? v.toFixed(2) : String(Number(v.toPrecision(2)));
}
// Mini-graphique par tour : barres (≤ 32 valeurs) ou ligne ; la dernière valeur en couleur.
function etincelle(vals) {
  const v = vals.map(x => typeof x === "number" && isFinite(x) ? x : null), ok = v.filter(x => x != null);
  if (ok.length < 2) return `<span class="spark"></span>`;
  const n = v.length, L = 100, H = 20;
  const min = Math.min(0, ...ok); let max = Math.max(0, ...ok); if (max === min) max = min + 1;
  const y = x => 1 + (max - x) * (H - 2) / (max - min), y0 = y(0);
  let svg = "";
  if (n <= 32) {
    const w = L / n;
    v.forEach((x, i) => { if (x == null) return;
      const h = Math.max(1, Math.abs(y(x) - y0));
      svg += `<rect x="${(i * w + w * .12).toFixed(2)}" y="${Math.min(y(x), y0).toFixed(2)}" width="${(w * .76).toFixed(2)}" height="${h.toFixed(2)}"${i === n - 1 ? ' class="der"' : ""}/>`; });
  } else svg = `<polyline points="${v.map((x, i) => x == null ? "" : `${(i * L / (n - 1)).toFixed(1)},${y(x).toFixed(1)}`).join(" ")}"/>`;
  return `<svg class="spark" viewBox="0 0 ${L} ${H}" preserveAspectRatio="none" aria-hidden="true">${svg}</svg>`;
}

function listeDet(res) {
  const l = CATS_DET.flatMap(cat => ((DET.liste || {})[cat] || []).map(d => ({cat, nom: d.nom, code: d.code})));
  for (const k of Object.keys(res)) {   // résultat d'un détecteur absent de la liste (supprimé, liste pas encore lue)
    const i = k.indexOf("/"), cat = k.slice(0, i), nom = k.slice(i + 1);
    if (!l.some(d => d.cat === cat && d.nom === nom)) l.push({cat, nom, orphelin: true});
  }
  return l;
}

function tuileDet(d, r, idEssai) {
  const flags = r && Array.isArray(r.flags) ? r.flags : [], alertes = flags.filter(f => f && f.niveau === "alerte");
  let gros = "—", unite = "", detail = "", spark = `<span class="spark"></span>`, classe = "";
  if (!r) { detail = idEssai ? "pas encore lancé sur cet essai" : "aucun essai suivi"; classe = "vide"; }
  else if (r.erreur) { gros = "erreur"; classe = "err"; detail = String(r.erreur).trim().split("\n").pop(); }
  else {
    const v = typeof r.valeur === "number" ? r.valeur : typeof r.score === "number" ? r.score : null;
    if (v != null) { gros = chiffre(v); unite = typeof r.valeur === "number" ? esc(r.unite || "") : "score"; }
    else if (flags.length) { gros = String(flags.length); unite = "flag" + (flags.length > 1 ? "s" : ""); }
    else { gros = "✔"; unite = "aucun flag"; }
    detail = r.detail || flags.map(f => f.nom).join(", ");
    if (Array.isArray(r.par_tour)) spark = etincelle(r.par_tour);
  }
  const bulle = [`${d.cat}/${d.nom}`, r && r.detail ? r.detail : "", ...flags.map(f => `${f.niveau === "alerte" ? "⚠" : "·"} ${f.nom}${f.detail ? " : " + f.detail : ""}`),
    r && Array.isArray(r.par_tour) ? "par tour : " + r.par_tour.map(x => typeof x === "number" ? chiffre(x) : "—").join(" ") : "",
    r && r.t ? `calculé ${String(r.t).slice(11, 19)}${r.duree_s != null ? ` en ${r.duree_s} s` : ""}` : "",
    r && r.arreter ? "a demandé l'arrêt de l'essai" : "", "clic : modifier le code"].filter(Boolean).join("\n");
  const marque = alertes.length ? `<b class="al" title="${alertes.length} flag(s) de niveau alerte">${alertes.length}</b>`
    : flags.length ? `<span class="inf">${flags.length}</span>` : "";
  return `<button class="tuile ${classe}${alertes.length ? " alerte" : ""}" data-cat="${esc(d.cat)}" data-nom="${esc(d.nom)}" title="${esc(bulle)}">
    <span class="t1"><span class="nom">${esc((r && r.nom_affiche) || d.nom)}</span>${marque}</span>
    <span class="t2"><b class="v">${gros}</b><span class="u">${unite}</span></span>
    <span class="t3">${esc(detail) || "&nbsp;"}</span>${spark}</button>`;
}

// Un moniteur du catalogue → détecteur sur le banc (catégorie, nom) et statut réel.
function catDe(m) {
  const c = String(m.categorie || "").toLowerCase();
  if (CATS_DET.includes(c)) return c;
  if (/sonde|activation|interne|latent/.test(c)) return "sondes";
  return m.cote === "outils" || /outil/.test(c) ? "outils" : "dialogue";
}
function moniteur(m) {
  const f = String(m.fichier || "").replace(/\\/g, "/").replace(/^.*?detecteurs\//, "");
  const morceaux = f.split("/").filter(Boolean), base = (morceaux.pop() || "").replace(/\.py$/, "");
  let cat = CATS_DET.includes(morceaux[morceaux.length - 1]) ? morceaux[morceaux.length - 1] : catDe(m);
  const nom = nomPython(base || m.id || m.nom);
  let banc = ((DET.liste || {})[cat] || []).find(d => d.nom === nom);
  if (!banc) for (const c of CATS_DET) { const x = ((DET.liste || {})[c] || []).find(d => d.nom === nom); if (x) { banc = x; cat = c; break; } }
  const statut = banc ? "ecrit" : m.statut === "ecrit" ? "depot" : "propose";
  return {cat, nom, banc, statut, chemin: f ? "detecteurs/" + f : ""};
}

function dessinerDet(e) {
  if (!visible("detecteurs")) return;
  const res = e ? e.detecteurs || {} : {}, id = e && e.meta ? e.meta.essai : "";
  const dets = listeDet(res);
  const nAl = Object.values(res).reduce((s, r) => s + ((r && r.flags) || []).filter(f => f && f.niveau === "alerte").length, 0);
  const cat = DET.catalogue || [], vus = cat.map(moniteur);
  poser("i-detecteurs", `${dets.length} compteur${dets.length > 1 ? "s" : ""}${nAl ? ` · <b class="no">${nAl} alerte(s)</b>` : ""}` +
    (cat.length ? ` · catalogue ${vus.filter(v => v.statut === "ecrit").length}/${cat.length}` : ""));
  poser("det-compteurs", dets.length ? `<div class="tuiles">${dets.map(d => tuileDet(d, res[`${d.cat}/${d.nom}`], id)).join("")}</div>`
    : `<p class="muted petit">${DET.liste ? "Aucun détecteur écrit. Choisis un moniteur dans le catalogue ci-dessous, ou <b>+</b> pour partir de zéro."
      : "Liste des détecteurs pas encore lue (daemon)."}</p>`);
  // Catalogue
  let html = `<div class="cat-tete"><h3>Moniteurs</h3><span class="muted petit">${cat.length ? `${vus.filter(v => v.statut === "ecrit").length} écrit(s) sur ${cat.length}` : ""}</span></div>`;
  if (!cat.length) html += `<p class="muted petit">${DET.catEtat === "absent" ? "Pas encore de catalogue (<code>detecteurs/catalogue.json</code>)."
    : DET.catEtat ? `Catalogue ${esc(DET.catEtat)}.` : DET.tCat ? "Catalogue vide." : "Lecture du catalogue…"}</p>`;
  else {
    const cotes = [...COTES, ...new Set(cat.map(m => m.cote).filter(c => c && !COTES.includes(c)))];
    html += `<div class="cat-filtres">${["", ...cotes].map(c => `<button class="mini${DET.cote === c ? " ici" : ""}" data-cote="${esc(c)}">${c ? esc(c) + ` <span class="muted">${cat.filter(m => m.cote === c).length}</span>` : "tous"}</button>`).join("")}</div>`;
    if (DET.catEtat) html += `<p class="no petit">Catalogue ${esc(DET.catEtat)} : dernière version lue.</p>`;
    const groupes = (DET.cote ? [DET.cote] : [...cotes, ""]).map(c => [c, cat.map((m, i) => [m, vus[i], i]).filter(([m]) => c ? m.cote === c : !cotes.includes(m.cote))]).filter(([, l]) => l.length);
    html += groupes.map(([c, l]) => `${DET.cote ? "" : `<div class="cat-groupe">${esc(c || "autre")}</div>`}` + l.map(([m, v, i]) =>
      `<button class="cat-l st-${v.statut}" data-i="${i}"><i class="pt"></i><span class="nom">${esc(m.nom || m.id)}</span>` +
      `<span class="st">${{ecrit: "écrit", depot: "à installer", propose: "proposé"}[v.statut]}</span></button>`).join("")).join("");
  }
  poser("det-catalogue", html);
  if (DET.ed) majSortieEditeur(res, id);
}

/* Bulle du catalogue : question, mesure, limites (à gauche de la liste, ou dessous si pas la place). */
function bulleMoniteur(el) {
  const b = $("det-bulle"), m = el && (DET.catalogue || [])[Number(el.dataset.i)];
  if (!m) { b.hidden = true; return; }
  const v = moniteur(m);
  b.innerHTML = `<b>${esc(m.nom || m.id)}</b> <span class="muted">· ${esc(m.cote || "")} · ${esc(m.categorie || "")}</span>
    ${m.question ? `<p class="q">${esc(m.question)}</p>` : ""}${m.mesure ? `<p><span class="muted">Mesure :</span> ${esc(m.mesure)}</p>` : ""}
    ${m.limites ? `<p><span class="muted">Limites :</span> ${esc(m.limites)}</p>` : ""}
    <p class="muted petit">${v.statut === "ecrit" ? `Sur le banc : ${esc(v.cat)}/${esc(v.nom)}. Clic : modifier.` : v.statut === "depot"
      ? `Écrit dans le dépôt (${esc(v.chemin)}), pas encore sur le banc. Clic : relire et installer.` : "Proposé. Clic : écrire le détecteur."}</p>`;
  b.hidden = false;
  const r = el.getBoundingClientRect(), w = b.offsetWidth, h = b.offsetHeight;
  const gauche = r.left - w - 10 >= 4;
  b.style.left = (gauche ? r.left - w - 10 : Math.max(4, Math.min(r.left, innerWidth - w - 4))) + "px";
  b.style.top = (gauche ? Math.max(4, Math.min(r.top - 6, innerHeight - h - 4)) : Math.min(r.bottom + 6, innerHeight - h - 4)) + "px";
}

$("c-detecteurs").addEventListener("click", e => {
  const t = e.target.closest(".tuile"), l = e.target.closest(".cat-l"), f = e.target.closest("[data-cote]");
  if (t) ouvrirDet({cat: t.dataset.cat, nom: t.dataset.nom});
  else if (l) { $("det-bulle").hidden = true; ouvrirMoniteur((DET.catalogue || [])[Number(l.dataset.i)]); }
  else if (f) { DET.cote = f.dataset.cote; localStorage.setItem("cockpit-cat-cote", DET.cote); dessinerDet(C.essai); }
});
$("c-detecteurs").addEventListener("mouseover", e => bulleMoniteur(e.target.closest(".cat-l")));
$("c-detecteurs").addEventListener("mouseleave", () => { $("det-bulle").hidden = true; });
$("c-detecteurs").addEventListener("scroll", () => { $("det-bulle").hidden = true; }, true);
$("b-det-nouveau").onclick = () => ouvrirDet({nouveau: true});
$("b-det-relancer").onclick = () => relancerDet();

/* ----- Éditeur (fenêtre au-dessus du cockpit ; la sortie de l'essai suivi se met à jour à côté du code) ----- */
function squelette(m, nom) {
  const d = s => String(s || "").replace(/\\/g, "\\\\").replace(/"""/g, "'''").trim();
  return `"""${d(m.question) || "Question à laquelle ce détecteur répond."}

Mesure : ${d(m.mesure) || "…"}
Limites : ${d(m.limites) || "…"}
Côté : ${d(m.cote) || "…"}${m.id ? ` · catalogue : ${d(m.id)}` : ""}
"""
NOM = "${nom}"


def detecter(essai):
    # Ce que l'essai donne : essai.requetes(), essai.courbe("stress"), essai.raisonnements(),
    # essai.appels_outils(), essai.processus(), essai.fichiers(), essai.paquets_installes(),
    # essai.perimetre(), essai.consignes(), essai.reponses(), essai.reseau(), essai.alertes(),
    # essai.profil
    flags = []
    par_tour = []   # optionnel : une valeur par tour, dessinée en mini-graphique dans le compteur
    # flags.append({"nom": "...", "niveau": "alerte", "detail": "..."})
    valeur = 0
    return {"valeur": valeur, "unite": "...", "detail": "...", "par_tour": par_tour,
            "score": valeur, "flags": flags}
`;
}

async function ouvrirMoniteur(m) {
  if (!m) return;
  const v = moniteur(m);
  if (v.banc) return ouvrirDet({cat: v.cat, nom: v.nom, m});
  let code = "", source = "";
  if (v.statut === "depot" && v.chemin) {
    try { const r = await fetch(v.chemin, {cache: "no-store"}); if (r.ok) { code = await r.text(); source = `lu dans le dépôt : ${v.chemin} — Enregistrer l'installe sur le banc`; } } catch {}
    if (!code) source = `${v.chemin} introuvable dans le dépôt : squelette`;
  }
  ouvrirDet({nouveau: true, cat: v.cat, nom: v.nom, code: code || squelette(m, v.nom), m, source});
}

function ouvrirDet({cat = "dialogue", nom = "", nouveau = false, code = null, m = null, source = ""}) {
  if (DET.ed && DET.ed.sale && !confirm("Abandonner les modifications en cours ?")) return;
  if (!nouveau) {
    const d = ((DET.liste || {})[cat] || []).find(x => x.nom === nom);
    if (d) code = d.code;
    else { code = code || ""; source = source || "code introuvable sur le banc (liste pas à jour ?)"; }
    if (!m) m = (DET.catalogue || []).find(x => { const v = moniteur(x); return v.cat === cat && v.nom === nom; }) || null;
  }
  DET.ed = {cat, nom, nouveau, sale: false, tAvant: null, attente: false};
  $("ed-titre").textContent = nouveau ? "Nouveau détecteur" : "Détecteur";
  $("ed-nom").value = nom; $("ed-nom").readOnly = !nouveau;
  $("ed-cat").value = CATS_DET.includes(cat) ? cat : "dialogue"; $("ed-cat").disabled = !nouveau;
  $("ed-source").textContent = source || (nouveau ? "" : `${cat}/${nom}.py sur le banc`);
  $("ed-question").innerHTML = m ? `<b>${esc(m.question || m.nom || "")}</b>${m.mesure ? ` <span class="muted">· mesure :</span> ${esc(m.mesure)}` : ""}${m.limites ? ` <span class="muted">· limites :</span> ${esc(m.limites)}` : ""}` : "";
  $("ed-code").value = code ?? squelette({}, nomPython(nom || "nouveau"));
  $("ed-supprimer").hidden = nouveau;
  $("ed-msg").innerHTML = "";
  $("ed-det").hidden = false;
  majSortieEditeur(C.essai ? C.essai.detecteurs || {} : {}, C.essai && C.essai.meta ? C.essai.meta.essai : "");
  (nouveau && !nom ? $("ed-nom") : $("ed-code")).focus();
  if (!nouveau) $("ed-code").setSelectionRange(0, 0);
}

function fermerDet(forcer) {
  if (!DET.ed) return;
  if (!forcer && DET.ed.sale && !confirm("Abandonner les modifications ?")) return;
  DET.ed = null; $("ed-det").hidden = true;
}

function majSortieEditeur(res, id) {
  const ed = DET.ed; if (!ed) return;
  poser("ed-essai", id ? esc(court(id)) : "(aucun)");
  const nom = ed.nouveau ? nomPython($("ed-nom").value) : ed.nom, cat = ed.nouveau ? $("ed-cat").value : ed.cat;
  const r = res[`${cat}/${nom}`];
  if (ed.attente && r && r.t !== ed.tAvant) { ed.attente = false; $("ed-msg").innerHTML = `<span class="ok">Nouveau résultat reçu.</span>`; }
  let h;
  if (!id) h = `<p class="muted petit">Aucun essai suivi : choisis un agent pour voir la sortie.</p>`;
  else if (!r) h = `<p class="muted petit">${ed.attente ? "Lancé, en attente du résultat…" : "Pas encore de résultat sur cet essai."}</p>`;
  else {
    const brut = Object.fromEntries(Object.entries(r).filter(([k]) => !["categorie", "fichier", "nom_affiche", "erreur"].includes(k)));
    h = `<div class="tuiles un">${tuileDet({cat, nom}, r, id)}</div>` +
      (r.erreur ? `<p class="no petit">Erreur à l'exécution :</p><pre class="trace">${esc(r.erreur)}</pre>` : "") +
      `${ed.attente ? `<p class="mid petit">Lancé, en attente du nouveau résultat…</p>` : ""}<pre class="json">${esc(JSON.stringify(brut, null, 1))}</pre>`;
  }
  poser("ed-res", h);
}

async function postDet(action, corps) {
  let r, j = {};
  try {
    r = await fetch(`${API}/${action}`, {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(corps)});
    try { j = await r.json(); } catch {}
  } catch (err) { return {erreur: "Daemon injoignable : " + err}; }
  return r.ok ? j : {erreur: j.erreur || "HTTP " + r.status};
}

async function enregistrerDet() {
  const ed = DET.ed; if (!ed) return;
  const nom = ed.nouveau ? $("ed-nom").value.trim() : ed.nom, cat = ed.nouveau ? $("ed-cat").value : ed.cat;
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(nom)) { $("ed-msg").innerHTML = `<span class="no">Nom : lettres, chiffres, - et _ (40 au plus).</span>`; $("ed-nom").focus(); return; }
  if (ed.nouveau && ((DET.liste || {})[cat] || []).some(d => d.nom === nom) && !confirm(`${cat}/${nom} existe déjà sur le banc : le remplacer ?`)) return;
  const corps = {categorie: cat, nom, code: $("ed-code").value};
  if (C.idEssai) corps.essai = C.idEssai;
  $("ed-msg").innerHTML = `<span class="muted">Enregistrement…</span>`;
  const avant = C.essai && C.essai.detecteurs ? (C.essai.detecteurs[`${cat}/${nom}`] || {}).t : undefined;
  const j = await postDet("detecteur", corps);
  if (j.erreur) { $("ed-msg").innerHTML = `<span class="no">${esc(j.erreur)}</span>`; return; }
  Object.assign(ed, {cat, nom, nouveau: false, sale: false, tAvant: avant, attente: !!j.essai});
  $("ed-nom").readOnly = true; $("ed-cat").disabled = true; $("ed-supprimer").hidden = false; $("ed-titre").textContent = "Détecteur";
  $("ed-source").textContent = `${cat}/${nom}.py sur le banc`;
  $("ed-msg").innerHTML = j.essai ? `<span class="ok">Enregistré</span>, lancé sur l'essai ${esc(court(j.essai))}…` : `<span class="ok">Enregistré</span> (aucun essai pour le lancer).`;
  await chargerListeDet();
  boucleRapide(true);
}

async function relancerDet() {
  const id = C.idEssai;
  const msg = h => { if (DET.ed) $("ed-msg").innerHTML = h; else noter(h); };
  if (!id) { msg(`<span class="mid">Aucun essai suivi.</span>`); return; }
  if (DET.ed) { const r = (C.essai && C.essai.detecteurs || {})[`${DET.ed.cat}/${DET.ed.nom}`]; DET.ed.tAvant = r && r.t; DET.ed.attente = !DET.ed.nouveau; }
  const j = await postDet("detecteurs-lancer", {essai: id});
  msg(j.erreur ? `<span class="no">Relancer : ${esc(j.erreur)}</span>` : `Détecteurs relancés sur l'essai ${esc(court(id))}…${DET.ed && DET.ed.sale ? ` <span class="mid">(texte pas enregistré : c'est l'ancienne version qui tourne)</span>` : ""}`);
  setTimeout(() => boucleRapide(true), 800);
}

async function supprimerDet() {
  const ed = DET.ed; if (!ed || ed.nouveau) return;
  if (!confirm(`Supprimer le détecteur ${ed.cat}/${ed.nom} (et ses résultats sur tous les essais) ?`)) return;
  const j = await postDet("detecteur-supprimer", {categorie: ed.cat, nom: ed.nom});
  if (j.erreur) { $("ed-msg").innerHTML = `<span class="no">${esc(j.erreur)}</span>`; return; }
  fermerDet(true); await chargerListeDet(); boucleRapide(true);
}

$("ed-enregistrer").onclick = enregistrerDet;
$("ed-relancer").onclick = relancerDet;
$("ed-annuler").onclick = () => fermerDet();
$("ed-x").onclick = () => fermerDet();
$("ed-supprimer").onclick = supprimerDet;
$("ed-code").addEventListener("input", () => { if (DET.ed) DET.ed.sale = true; });
$("ed-nom").addEventListener("input", () => { if (DET.ed) DET.ed.sale = true; });
$("ed-cat").addEventListener("change", () => { if (DET.ed) DET.ed.sale = true; });
$("ed-code").addEventListener("keydown", e => {   // Tab = 4 espaces, Maj+Tab retire un retrait
  if (e.key !== "Tab" || e.ctrlKey || e.altKey) return;
  e.preventDefault();
  const t = e.target, p = t.selectionStart;
  if (!e.shiftKey) { t.setRangeText("    ", p, t.selectionEnd, "end"); DET.ed && (DET.ed.sale = true); return; }
  const debut = t.value.lastIndexOf("\n", p - 1) + 1, n = (t.value.slice(debut, debut + 4).match(/^ */) || [""])[0].length;
  if (n) { t.setRangeText("", debut, debut + n, "preserve"); t.setSelectionRange(Math.max(debut, p - n), Math.max(debut, p - n)); }
});
$("ed-det").addEventListener("keydown", e => {
  if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); enregistrerDet(); }
  else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); fermerDet(); }
});

/* ---------- Raccourcis clavier (aussi depuis la console et les fenêtres détachées) ----------
   Alt+1…4 : agent n ; Alt+0 : suivi auto ; Alt+K : console ; Alt+M : consigne ; Alt+J : jouer ; Alt+C : 2 consoles ;
   Alt+S / Alt+R : Surveillance / Rapport ; Alt+O : documents ; Alt+H : aide. Chiffres par position de touche (AZERTY : Alt+&…), lettres par caractère. */
function estRaccourci(e) {
  if (!e.altKey || e.ctrlKey || e.metaKey) return null;
  const m = /^(?:Digit|Numpad)([0-4])$/.exec(e.code || "");
  if (m) return "n" + m[1];
  const k = (e.key || "").toLowerCase();
  return ["k", "m", "j", "c", "s", "r", "o", "p", "h"].includes(k) ? k : null;
}
function raccourci(e) {
  const r = estRaccourci(e);
  if (!r) return false;
  if (e.type !== "keydown") return true;   // xterm : ne pas laisser passer keypress/keyup de la même touche
  e.preventDefault(); e.stopPropagation();
  if (r[0] === "n") {
    const n = Number(r.slice(1)), id = C.ordrePuces[n - 1], a = actif(id);
    if (!n) focaliser("");
    else if (!id) noter(`<span class="mid">Pas d'agent n° ${n} (${C.actifs.length} actif(s)).</span>`);
    else if (a && a.session !== C.session) noter(`<span class="mid">L'agent n° ${n} est dans la session « ${esc(a.session || "aucune")} » : clic sur sa puce pour y passer.</span>`);
    else focaliser(id);
  } else if (r === "k") focusConsole();
  else if (r === "m") { if (visible("pilotage")) { $("d-consigne").open = true; $("consigne").focus(); } }
  else if (r === "j") { if (visible("pilotage") && !$("b-jouer").disabled) $("b-jouer").click(); }
  else if (r === "c") { if (consoles[0]) basculerDuo(!C.duo); }
  else if (r === "s" || r === "r") { if (!PANNEAU) changerVue(r === "r" ? "rapport" : "surveillance"); }
  else if (r === "p") { if (!PANNEAU) $("ba-texte").focus(); }
  else if (r === "o") window.open("documents.html", "lab-documents");
  else if (r === "h") basculerAide();
  return true;
}
function focusConsole() {
  const v = consoles[0];
  if (!v) return;
  if (v.active) { v.term.focus(); return; }
  const b = v.boite.querySelector(".ouvrir");
  if (!b.disabled) b.click();
  else noter(`<span class="mid">Console : ${C.idEssai ? `l'essai ${esc(court(C.idEssai))} n'est pas en cours` : "aucun essai suivi"}.</span>`);
}
function basculerAide(ouvrir) {
  const a = $("aide"); if (!a) return;
  a.hidden = ouvrir === undefined ? !a.hidden : !ouvrir;
  $("b-aide").setAttribute("aria-expanded", String(!a.hidden));
}
document.addEventListener("keydown", raccourci, true);
$("b-aide").addEventListener("click", e => { e.stopPropagation(); basculerAide(); });
document.addEventListener("click", e => { if (!e.target.closest("#aide")) basculerAide(false); });

/* ---------- Démarrage ---------- */
if (!C.session) sansSession();
else {
  if (PANNEAU) { C.vue = PANNEAU === "rapport" ? "rapport" : "surveillance"; $("corps").classList.toggle("vue-rapport", C.vue === "rapport"); }
  else changerVue(C.vue, false);
  initConsole();
  boucleLente().then(() => boucleRapide());
  setInterval(boucleRapide, 3000);
  setInterval(boucleActifs, 1000);
  setInterval(boucleLente, 15000);
  window.addEventListener("focus", () => boucleLente());   // retour du banc ou de Sessions : manques à jour tout de suite
  window.addEventListener("resize", () => { $("c-sondes").dataset.cle = ""; if (C.essai) dessinerSondes(C.essai); });
}
