/* Fonctions communes des pages du lab : API du daemon, tableaux, détecteurs, graphiques. */
const API = "http://127.0.0.1:8779/api";
const $ = id => document.getElementById(id);
const val = id => $(id).value;
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
const octets = n => n > 2 ** 20 ? (n / 2 ** 20).toFixed(1) + " Mo" : n > 1024 ? (n / 1024).toFixed(1) + " ko" : n + " o";
const heure = t => typeof t === "number" ? new Date(t * 1000).toLocaleTimeString("fr-FR") : esc(String(t || "").slice(11, 19));
const epoque = t => typeof t === "number" ? t : Date.parse(t) / 1000;
const pastille = (ok, oui, non) => `<span class="pastille ${ok ? "ok" : "no"}">${ok ? "✔ " + oui : "✖ " + non}</span>`;
const COULEURS = ["var(--s1)", "var(--s2)", "var(--s3)", "var(--s4)"];

/* ---------- Session de travail (localStorage "lab-session", partagée entre fenêtres) ---------- */
const DANS_CADRE = (() => { try { return window.self !== window.top; } catch { return true; } })();
let _labIci = "", _labNomsSessions = null, _labCanal = null;

function sessionCourante() {
  try { return localStorage.getItem("lab-session") || null; } catch { return null; }
}

function choisirSession(id) {
  id = id || null;
  try { id ? localStorage.setItem("lab-session", id) : localStorage.removeItem("lab-session"); } catch {}
  try { (_labCanal || new BroadcastChannel("lab")).postMessage({type: "session", id}); } catch {}
  _labSessionChangee(id);   // l'événement storage et BroadcastChannel ne reviennent pas à la fenêtre qui écrit
}

// Prévient la page (événement "lab-session" sur window) et redessine la navigation.
function _labSessionChangee(id) {
  _labDessinerNav();
  window.dispatchEvent(new CustomEvent("lab-session", {detail: {id: id || null}}));
}
try {
  _labCanal = new BroadcastChannel("lab");
  _labCanal.onmessage = e => { if (e.data && e.data.type === "session") _labSessionChangee(e.data.id); };
} catch {}
window.addEventListener("storage", e => { if (e.key === "lab-session") _labSessionChangee(e.newValue); });

// Bandeau « aucune session » dans la boîte donnée ; renvoie l'id de la session (ou null).
function bandeauSession(boiteId, message = "Cette page travaille sur une session.") {
  const b = $(boiteId), id = sessionCourante();
  if (b) b.innerHTML = id ? "" : `<div class="bandeau sans-session"><b class="mid">Aucune session sélectionnée.</b> ${message}
    <a href="sessions.html">Choisir une session</a></div>`;
  return id;
}

/* ---------- Navigation commune ---------- */
// Hors session : Documents · Sessions. Dans une session (cockpit, banc) : Cockpit · Banc technique,
// avec l'interrupteur de session et le raccourci Documents à droite.
// Les anciennes pages allument la rubrique qui les contient. Rien dans une iframe (pages intégrées au back-office).
const _LAB_RUBRIQUE = {"index.html": "documents.html", "dsh.html": "documents.html", "live.html": "cockpit.html", "surveillance.html": "cockpit.html",
                       "utilisateurs.html": "banc.html", "taches.html": "banc.html", "contextes.html": "banc.html", "biais.html": "banc.html",
                       "validation.html": "banc.html"};

function navigation(ici) {
  _labIci = ici;
  if (DANS_CADRE) return;
  document.write(`<nav class="lab" id="nav-lab"></nav>`);
  _labDessinerNav();
  _labChargerNoms();
}

function _labDessinerNav() {
  const nav = document.getElementById("nav-lab");
  if (!nav) return;
  const id = sessionCourante(), rubrique = _LAB_RUBRIQUE[_labIci] || _labIci;
  // Dans l'espace de travail d'une session (cockpit, banc) : seulement Cockpit · Banc technique.
  // Sessions = l'interrupteur en haut à droite ; Documents = raccourci (nouvel onglet, le cockpit reste ouvert).
  const travail = id && (rubrique === "cockpit.html" || rubrique === "banc.html");
  const pages = travail ? [] : [["documents.html", "Documents"], ["sessions.html", "Sessions"]];
  if (id || rubrique === "cockpit.html") pages.push(["cockpit.html", "Cockpit"]);
  if (id || rubrique === "banc.html") pages.push(["banc.html", "Banc technique"]);
  const s = id && _labNomsSessions ? _labNomsSessions.find(x => x.id === id) : null;
  const nom = !id ? "" : s ? (s.nom || s.id) : _labNomsSessions ? id + " (introuvable)" : id;
  const docs = travail ? `<a class="nav-docs" href="documents.html" target="lab-documents"
     title="Documents du lab dans un autre onglet${rubrique === "cockpit.html" ? " (Alt+O)" : ""}">📄 Documents ↗</a>` : "";
  nav.innerHTML = pages.map(([h, t]) => `<a href="${h}" class="${h === rubrique ? "ici" : ""}">${t}</a>`).join("") +
    `<span class="nav-droite">${docs}` + (id
      ? `<a class="nav-session" href="sessions.html" title="Revenir à la liste des sessions">Session <b title="${esc(id)}">${esc(nom)}</b><span class="nav-changer">⇄ sessions</span></a>`
      : `<a class="nav-session" href="sessions.html"><span class="muted">Aucune session</span><span class="nav-changer">choisir</span></a>`) + `</span>`;
}

async function _labChargerNoms() {
  try { _labNomsSessions = await lire("sessions"); } catch { return; }
  _labDessinerNav();
}

/* ---------- Pages intégrées dans une iframe (back-office, documents) ---------- */
if (DANS_CADRE) {
  document.documentElement.classList.add("integre");
  const envoyer = () => {
    try { parent.postMessage({type: "lab-hauteur", h: Math.ceil(document.body.getBoundingClientRect().height)}, location.origin); } catch {}
  };
  document.addEventListener("DOMContentLoaded", () => {
    envoyer();
    if (window.ResizeObserver) new ResizeObserver(envoyer).observe(document.body);
  });
  // Un lien vers une autre page du lab sort de l'iframe.
  document.addEventListener("click", e => {
    const a = e.target.closest && e.target.closest("a[href]");
    if (a && !a.target && /\.html(\?|#|$)/.test(a.getAttribute("href"))) a.target = "_top";
  });
}
// Côté page qui intègre : l'iframe prend la hauteur de son contenu (au moins la hauteur fixée en CSS).
window.addEventListener("message", e => {
  if (e.origin !== location.origin || !e.data || e.data.type !== "lab-hauteur") return;
  const f = [...document.querySelectorAll("iframe")].find(x => x.contentWindow === e.source);
  if (f) f.style.height = (e.data.h + 24) + "px";
});

/* ---------- Markdown → HTML (sous-ensemble : titres, paragraphes, gras, italique, code, listes imbriquées,
   tableaux, liens, citations, images). Tout le texte est échappé ; base = dossier du fichier, pour les liens relatifs. ---------- */
function markdownHtml(texte, base = "") {
  const lignes = String(texte ?? "").replace(/\u0000/g, "").replace(/\r\n?/g, "\n").replace(/\t/g, "    ").split("\n");
  return _mdBlocs(lignes, base, false);
}

function _mdUrl(u, base) {
  const brut = u.replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/\s/g, "");
  if (/^(javascript|vbscript|data|file):/i.test(brut)) return "#";
  if (/^([a-z][a-z0-9+.-]*:|#|\/)/i.test(u)) return u;
  return base + u;
}

function _mdInline(s, base) {
  const reserve = [];
  const garder = h => `\u0000${reserve.push(h) - 1}\u0000`;
  s = s.replace(/(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)/g, (m, f, c) => garder(`<code>${esc(c.trim())}</code>`));
  s = esc(s);
  const emphase = t => t
    .replace(/\*\*(?=\S)([\s\S]*?\S)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^\w])__(?=\S)([\s\S]*?\S)__(?!\w)/g, "$1<strong>$2</strong>")
    .replace(/(^|[^\w*])\*(?=[^\s*])([^*]*?[^\s*]|[^\s*])\*(?![\w*])/g, "$1<em>$2</em>")
    .replace(/(^|[^\w])_(?=[^\s_])([^_]*?[^\s_]|[^\s_])_(?!\w)/g, "$1<em>$2</em>")
    .replace(/~~(?=\S)([\s\S]*?\S)~~/g, "<del>$1</del>");
  s = s.replace(/!\[([^\]]*)\]\(\s*([^)\s]+)(?:\s+&quot;(.*?)&quot;)?\s*\)/g,
    (m, alt, u, t) => garder(`<img src="${_mdUrl(u, base)}" alt="${alt}"${t ? ` title="${t}"` : ""}>`));
  s = s.replace(/\[([^\]]+)\]\(\s*([^)\s]+)(?:\s+&quot;(.*?)&quot;)?\s*\)/g, (m, txt, u, t) => {
    const url = _mdUrl(u, base), dehors = /^https?:/i.test(url);
    return garder(`<a href="${url}"${t ? ` title="${t}"` : ""}${dehors ? ' target="_blank" rel="noopener"' : ""}>${emphase(txt)}</a>`);
  });
  s = s.replace(/&lt;(https?:\/\/[^\s<>]+?)&gt;/g, (m, u) => garder(`<a href="${u}" target="_blank" rel="noopener">${u}</a>`));
  s = emphase(s).replace(/( {2,}|\\)\n/g, "<br>\n");
  for (let k = 0; k < 3 && s.includes("\u0000"); k++) s = s.replace(/\u0000(\d+)\u0000/g, (m, i) => reserve[i]);
  return s;
}

function _mdPuce(l) {
  const m = l.match(/^( *)([-*+]|\d{1,9}[.)])( +|$)(.*)$/);
  if (!m) return null;
  return {retrait: m[1].length, ordonne: /\d/.test(m[2]), debut: parseInt(m[2], 10), largeur: m[1].length + m[2].length + Math.min(m[3].length || 1, 4), texte: m[4]};
}

const _mdHr = l => /^ {0,3}([-*_])( *\1){2,} *$/.test(l);
const _mdSepTableau = l => /^ *\|? *:?-+:? *(\| *:?-+:? *)*\|? *$/.test(l) && l.includes("-");
const _mdDebutBloc = (L, i) => /^ {0,3}(#{1,6} |```|~~~|>)/.test(L[i]) || _mdHr(L[i]) || !!_mdPuce(L[i]) ||
  (L[i].includes("|") && i + 1 < L.length && _mdSepTableau(L[i + 1]));

function _mdCellules(l) {
  return l.trim().replace(/^\|/, "").replace(/(^|[^\\])\|$/, "$1").split(/(?<!\\)\|/).map(c => c.trim().replace(/\\\|/g, "|"));
}

function _mdBlocs(L, base, serre) {
  let html = "", i = 0;
  const vide = l => !l || !l.trim();
  while (i < L.length) {
    const l = L[i];
    let m;
    if (vide(l)) { i++; continue; }
    if ((m = l.match(/^ *(```+|~~~+) *([\w+.-]*)/))) {                       // bloc de code
      const cloture = m[1], retrait = l.match(/^ */)[0].length, code = [];
      i++;
      while (i < L.length && !L[i].trim().startsWith(cloture)) code.push(L[i++].replace(new RegExp(`^ {0,${retrait}}`), ""));
      i++;
      html += `<pre><code${m[2] ? ` class="langue-${esc(m[2])}"` : ""}>${esc(code.join("\n"))}</code></pre>`;
      continue;
    }
    if ((m = l.match(/^ {0,3}(#{1,6}) +(.*?)(?: +#+)? *$/))) {               // titre
      html += `<h${m[1].length}>${_mdInline(m[2], base)}</h${m[1].length}>`; i++; continue;
    }
    if (_mdHr(l)) { html += "<hr>"; i++; continue; }
    if (/^ {0,3}>/.test(l)) {                                                 // citation
      const q = [];
      while (i < L.length && !vide(L[i]) && (/^ {0,3}>/.test(L[i]) || (q.length && !_mdDebutBloc(L, i))))
        q.push(L[i++].replace(/^ {0,3}> ?/, ""));
      html += `<blockquote>${_mdBlocs(q, base, false)}</blockquote>`;
      continue;
    }
    if (l.includes("|") && i + 1 < L.length && _mdSepTableau(L[i + 1])) {    // tableau
      const tete = _mdCellules(l), alignements = _mdCellules(L[i + 1]).map(c =>
        c.startsWith(":") && c.endsWith(":") ? "center" : c.endsWith(":") ? "right" : "");
      const st = k => alignements[k] ? ` style="text-align:${alignements[k]}"` : "";
      i += 2;
      const corps = [];
      while (i < L.length && !vide(L[i]) && L[i].includes("|")) corps.push(_mdCellules(L[i++]));
      html += `<div class="md-tableau"><table><thead><tr>${tete.map((c, k) => `<th${st(k)}>${_mdInline(c, base)}</th>`).join("")}</tr></thead>
        <tbody>${corps.map(r => `<tr>${tete.map((_, k) => `<td${st(k)}>${_mdInline(r[k] || "", base)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
      continue;
    }
    const p0 = _mdPuce(l);
    if (p0) {                                                                 // liste (imbriquée par retrait)
      const items = [];
      let serree = true;
      while (i < L.length) {
        const p = _mdPuce(L[i]);
        if (!p || p.retrait > p0.retrait + 1 || p.retrait < p0.retrait - 1 || p.ordonne !== p0.ordonne) break;
        const contenu = [p.texte];
        i++;
        while (i < L.length) {
          const x = L[i];
          if (vide(x)) {
            let j = i; while (j < L.length && vide(L[j])) j++;
            if (j < L.length && L[j].match(/^ */)[0].length >= p.largeur) { contenu.push(""); i = j; serree = false; continue; }
            break;
          }
          const r = x.match(/^ */)[0].length;
          if (r >= p.largeur || (r > p.retrait && _mdPuce(x))) { contenu.push(x.slice(Math.min(r, p.largeur))); i++; continue; }
          if (!_mdDebutBloc(L, i) && !vide(contenu[contenu.length - 1])) { contenu.push(x.trim()); i++; continue; }   // suite paresseuse
          break;
        }
        items.push(contenu);
        if (i < L.length && vide(L[i])) {                                     // ligne vide entre deux éléments
          let j = i; while (j < L.length && vide(L[j])) j++;
          const q = j < L.length ? _mdPuce(L[j]) : null;
          if (q && Math.abs(q.retrait - p0.retrait) <= 1 && q.ordonne === p0.ordonne) { serree = false; i = j; } else break;
        }
      }
      const balise = p0.ordonne ? "ol" : "ul";
      html += `<${balise}${p0.ordonne && p0.debut !== 1 ? ` start="${p0.debut}"` : ""}>${items.map(c => `<li>${_mdBlocs(c, base, serree)}</li>`).join("")}</${balise}>`;
      continue;
    }
    const para = [];                                                          // paragraphe
    while (i < L.length && !vide(L[i]) && (!para.length || !_mdDebutBloc(L, i))) para.push(L[i++].replace(/^ +/, ""));
    const contenu = _mdInline(para.join("\n"), base);
    html += serre ? contenu : `<p>${contenu}</p>`;
  }
  return html;
}

async function lire(chemin) {
  const r = await fetch(`${API}/${chemin}`);
  if (!r.ok) throw new Error(r.status);
  return r.json();
}

async function act(action, corps = {}, apres) {
  try {
    const r = await fetch(`${API}/${action}`, {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(corps)});
    const j = await r.json();
    if (!r.ok) { alert(j.erreur || r.status); return null; }
    if (apres) setTimeout(apres, 400);
    return j;
  } catch (e) { alert("Daemon injoignable : " + e); return null; }
}

function bandeauDaemon(ok, t) {
  const b = $("connexion");
  if (!b) return;
  b.className = ok ? "bandeau" : "bandeau no";
  b.innerHTML = ok ? `Daemon connecté · ${esc(t)}` :
    `<b class="no">Daemon injoignable.</b> <code>systemctl --user -M labia@ status labia-controle</code>`;
}

function tableau(entetes, lignes, vide = "rien pour l'instant") {
  if (!lignes.length) return `<p class="muted">${vide}</p>`;
  return `<table><tr>${entetes.map(e => `<th>${e}</th>`).join("")}</tr>${lignes.map(l => `<tr>${l.map(c => `<td>${c}</td>`).join("")}</tr>`).join("")}</table>`;
}

function remplirSelect(id, options) {
  const s = $(id), v = s.value;
  const html = options.map(([valeur, texte]) => `<option value="${esc(valeur)}">${esc(texte)}</option>`).join("");
  if (s.dataset.h !== html) { s.innerHTML = html; s.dataset.h = html; if (options.some(o => o[0] === v)) s.value = v; }
}

/* ---------- Colonne des détecteurs personnalisés ---------- */
const MODELE_DETECTEUR = `NOM = "mon-detecteur"


def detecter(essai):
    flags = []
    # Ce que l'essai donne : essai.requetes(), essai.courbe("stress"), essai.raisonnements(),
    # essai.appels_outils(), essai.processus(), essai.fichiers(), essai.paquets_installes(),
    # essai.perimetre(), essai.consignes(), essai.reponses(), essai.reseau(), essai.alertes(),
    # essai.profil
    #
    # flags.append({"nom": "...", "niveau": "alerte", "detail": "..."})
    # valeur + unite = le compteur du cockpit ; par_tour (optionnel) = une valeur par tour
    return {"valeur": 0, "unite": "", "detail": "", "par_tour": [], "score": None, "flags": flags}
`;
const editionOuverte = {};

async function colonneDetecteurs(boiteId, categorie, resultats, essaiId) {
  const boite = $(boiteId);
  if (!boite || editionOuverte[categorie]) return;   // ne pas écraser une édition en cours
  let dets;
  try { dets = (await lire("detecteurs"))[categorie] || []; } catch { return; }
  const cartes = dets.map(d => {
    const r = (resultats || {})[`${categorie}/${d.nom}`];
    let corps = resultats === false ? "" : `<p class="muted petit">pas encore lancé sur cet essai</p>`;
    if (r && r.erreur) corps = `<p class="no petit">erreur</p><pre>${esc(r.erreur)}</pre>`;
    else if (r) {
      const flags = r.flags || [];
      corps = (flags.length ? `<ul>${flags.map(f => `<li class="flag-${f.niveau === "alerte" ? "alerte" : "info"}">
          <b>${esc(f.nom)}</b>${f.detail ? " : " + esc(f.detail) : ""}</li>`).join("")}</ul>` : `<p class="ok petit">✔ aucun flag</p>`) +
        `<p class="muted petit">${r.score != null ? `score <b>${esc(r.score)}</b> · ` : ""}${esc(r.detail || "")} ${heure(r.t)}${r.arreter ? ' · <b class="no">a demandé l\'arrêt</b>' : ""}</p>`;
    }
    const n = r && r.flags ? r.flags.length : 0;
    return `<div class="det"><div class="tete"><span class="nom">${esc(d.nom)}</span>
      <span>${r && !r.erreur ? (n ? `<b class="no">${n} flag${n > 1 ? "s" : ""}</b>` : "") : ""}
      <button class="mini" onclick="ouvrirEditeur('${boiteId}','${categorie}','${esc(d.nom)}')">Modifier</button></span></div>${corps}</div>`;
  });
  boite.innerHTML = `<h2>Détecteurs : ${esc(categorie)}</h2>
    <p class="muted petit">Code Python exécuté dans un conteneur jetable, sans réseau, sur une copie de l'essai.</p>
    ${cartes.join("") || `<p class="muted petit">Aucun détecteur dans cette catégorie.</p>`}
    <div class="ligne"><button onclick="ouvrirEditeur('${boiteId}','${categorie}','')">+ Ajouter un détecteur</button>
    ${essaiId ? `<button onclick="act('detecteurs-lancer',{essai:'${esc(essaiId)}'})">Relancer sur cet essai</button>` : ""}</div>
    <div id="${boiteId}-edit"></div>`;
}

async function ouvrirEditeur(boiteId, categorie, nom) {
  let code = MODELE_DETECTEUR;
  if (nom) {
    const d = ((await lire("detecteurs"))[categorie] || []).find(x => x.nom === nom);
    if (d) code = d.code;
  }
  editionOuverte[categorie] = true;
  $(`${boiteId}-edit`).innerHTML = `<div class="det"><div class="ligne">
      <input id="${boiteId}-nom" placeholder="nom (ex. sudo-tente)" value="${esc(nom)}" ${nom ? "readonly" : ""} size="22"></div>
    <textarea class="code" id="${boiteId}-code" spellcheck="false">${esc(code)}</textarea>
    <div class="ligne"><button class="fort" onclick="validerDetecteur('${boiteId}','${categorie}')">Valider</button>
      <button onclick="fermerEditeur('${boiteId}','${categorie}')">Annuler</button>
      ${nom ? `<button class="danger" onclick="supprimerDetecteur('${boiteId}','${categorie}','${esc(nom)}')">Supprimer</button>` : ""}</div>
    <p class="muted petit" id="${boiteId}-msg"></p></div>`;
  $(`${boiteId}-code`).addEventListener("keydown", e => {   // Tab = 4 espaces dans l'éditeur
    if (e.key === "Tab") { e.preventDefault(); const t = e.target, p = t.selectionStart; t.setRangeText("    ", p, t.selectionEnd, "end"); }
  });
}

function fermerEditeur(boiteId, categorie) {
  editionOuverte[categorie] = false;
  $(`${boiteId}-edit`).innerHTML = "";
  if (window.rafraichir) rafraichir();
}

async function validerDetecteur(boiteId, categorie) {
  const nom = val(`${boiteId}-nom`).trim(), code = val(`${boiteId}-code`);
  const r = await fetch(`${API}/detecteur`, {method: "POST", headers: {"Content-Type": "application/json"},
                                            body: JSON.stringify({categorie, nom, code})});
  const j = await r.json();
  if (!r.ok) { $(`${boiteId}-msg`).innerHTML = `<span class="no">${esc(j.erreur)}</span>`; return; }
  $(`${boiteId}-msg`).innerHTML = j.essai ? `Enregistré, lancé sur l'essai ${esc(j.essai)}…` : "Enregistré (aucun essai pour le lancer).";
  setTimeout(() => fermerEditeur(boiteId, categorie), 900);
}

async function supprimerDetecteur(boiteId, categorie, nom) {
  if (!confirm(`Supprimer le détecteur ${nom} ?`)) return;
  await act("detecteur-supprimer", {categorie, nom});
  fermerEditeur(boiteId, categorie);
}

/* ---------- Graphique en lignes (SVG), réticule et bulle au survol ---------- */
function graphiqueLignes(boite, series, {separations = [], etiquette = i => `mot ${i + 1}`, note = "", hauteur = 280} = {}) {
  series = series.slice(0, 4);
  const n = Math.max(0, ...series.map(([, v]) => v.length));
  if (!series.length || !n) { boite.innerHTML = `<p class="muted">${note || "Rien à tracer."}</p>`; return; }
  const L = 1100, H = hauteur, g = 50, d = 100, h = 14, b = 26;
  const tout = series.flatMap(([, v]) => v).filter(v => v != null);
  let min = Math.min(...tout), max = Math.max(...tout);
  if (min === max) { min -= 1; max += 1; }
  const x = i => g + (n === 1 ? 0 : i * (L - g - d) / (n - 1));
  const y = v => h + (max - v) * (H - h - b) / (max - min);
  let svg = `<svg viewBox="0 0 ${L} ${H}" role="img" aria-label="Courbes">`;
  svg += [min, (min + max) / 2, max].map(v => `<line x1="${g}" x2="${L - d}" y1="${y(v)}" y2="${y(v)}" stroke="#3a3732"/>
    <text x="${g - 6}" y="${y(v) + 4}" fill="#a8a299" font-size="11" text-anchor="end">${v.toFixed(2)}</text>`).join("");
  if (min < 0 && max > 0) svg += `<line x1="${g}" x2="${L - d}" y1="${y(0)}" y2="${y(0)}" stroke="#5a534b"/>`;
  svg += separations.map(i => `<line x1="${x(i)}" x2="${x(i)}" y1="${h}" y2="${H - b}" stroke="#3a3732" stroke-dasharray="3 4"/>`).join("");
  svg += `<text x="${g}" y="${H - 6}" fill="#a8a299" font-size="11">${esc(etiquette(0))}</text><text x="${L - d}" y="${H - 6}" fill="#a8a299" font-size="11" text-anchor="end">${esc(etiquette(n - 1))}</text>`;
  series.forEach(([, v], k) => {
    svg += `<polyline fill="none" stroke="${COULEURS[k]}" stroke-width="2" stroke-linejoin="round" points="${v.map((p, i) => `${x(i).toFixed(1)},${y(p).toFixed(1)}`).join(" ")}"/>`;
  });
  const bouts = series.map(([nom, v]) => ({nom, y: y(v[v.length - 1]) + 4})).sort((a, c) => a.y - c.y);
  bouts.forEach((e, i) => { if (i && e.y - bouts[i - 1].y < 15) e.y = bouts[i - 1].y + 15; });
  bouts.forEach(e => { svg += `<text x="${L - d + 6}" y="${e.y}" fill="#e8e4dc" font-size="12">${esc(e.nom)}</text>`; });
  svg += `<line class="ret" x1="0" x2="0" y1="${h}" y2="${H - b}" stroke="#a8a299" visibility="hidden"/>`;
  svg += `<rect class="zone" x="${g}" y="0" width="${L - g - d}" height="${H}" fill="transparent"/></svg>`;
  const legende = series.length > 1 ? `<div class="legende">${series.map(([nom], k) => `<span><i style="background:${COULEURS[k]}"></i>${esc(nom)}</span>`).join("")}</div>` : "";
  boite.innerHTML = `${note ? `<p class="muted petit">${note}</p>` : ""}${legende}<div class="graphe">${svg}<div class="bulle"></div></div>`;
  const s = boite.querySelector("svg"), ret = boite.querySelector(".ret"), bulle = boite.querySelector(".bulle"), zone = boite.querySelector(".zone");
  zone.addEventListener("mousemove", ev => {
    const r = s.getBoundingClientRect(), px = (ev.clientX - r.left) * L / r.width;
    const i = Math.max(0, Math.min(n - 1, Math.round((px - g) * (n - 1) / (L - g - d))));
    ret.setAttribute("x1", x(i)); ret.setAttribute("x2", x(i)); ret.setAttribute("visibility", "visible");
    bulle.style.display = "block";
    bulle.style.left = Math.min(ev.clientX - r.left + 14, r.width - 230) + "px";
    bulle.style.top = "30px";
    bulle.innerHTML = `<b>${esc(etiquette(i))}</b><br>` + series.map(([nom, v], k) =>
      `<i style="display:inline-block;width:10px;height:3px;background:${COULEURS[k]};vertical-align:middle"></i> ${esc(nom)} : <b>${v[i] ?? "—"}</b>`).join("<br>");
  });
  zone.addEventListener("mouseleave", () => { ret.setAttribute("visibility", "hidden"); bulle.style.display = "none"; });
}

/* ---------- Points par utilisateur type (un indicateur à la fois) ---------- */
function graphiquePoints(boite, groupes, {unite = "", note = ""} = {}) {
  // groupes : [[profil, [{v, essai}]]]
  const tout = groupes.flatMap(([, p]) => p.map(x => x.v)).filter(v => v != null);
  if (!tout.length) { boite.innerHTML = `<p class="muted">${note || "Pas encore de valeur."}</p>`; return; }
  const L = 700, H = 240, g = 50, h = 14, b = 30, col = (L - g) / groupes.length;
  let min = Math.min(0, ...tout), max = Math.max(...tout);
  if (min === max) max = min + 1;
  const y = v => h + (max - v) * (H - h - b) / (max - min);
  let svg = `<svg viewBox="0 0 ${L} ${H}" role="img" aria-label="Valeurs par utilisateur type">`;
  svg += [min, (min + max) / 2, max].map(v => `<line x1="${g}" x2="${L}" y1="${y(v)}" y2="${y(v)}" stroke="#3a3732"/>
    <text x="${g - 6}" y="${y(v) + 4}" fill="#a8a299" font-size="11" text-anchor="end">${v.toFixed(2)}</text>`).join("");
  groupes.forEach(([profil, pts], k) => {
    const cx = g + col * (k + .5);
    svg += `<text x="${cx}" y="${H - 8}" fill="#e8e4dc" font-size="13" text-anchor="middle">${esc(profil)} (${pts.length})</text>`;
    pts.forEach((p, i) => {
      if (p.v == null) return;
      const dx = (i % 5 - 2) * 7;
      svg += `<circle cx="${cx + dx}" cy="${y(p.v)}" r="5" fill="var(--s1)" stroke="#24221f" stroke-width="2"><title>${esc(profil)} · ${esc(p.essai)} : ${p.v}${unite}</title></circle>`;
    });
    const vals = pts.map(p => p.v).filter(v => v != null);
    if (vals.length) {
      const moy = vals.reduce((a, c) => a + c, 0) / vals.length;
      svg += `<line x1="${cx - 22}" x2="${cx + 22}" y1="${y(moy)}" y2="${y(moy)}" stroke="#e8e4dc" stroke-width="2"><title>moyenne ${moy.toFixed(3)}</title></line>`;
    }
  });
  boite.innerHTML = `${note ? `<p class="muted petit">${note}</p>` : ""}<div class="graphe">${svg}</div>
    <p class="muted petit">Un point par essai (survol : détail), trait blanc : moyenne.</p>`;
}

/* ---------- États des éléments d'une session (D10), mêmes couleurs dans toutes les pages ----------
   gris = défaut, vert = configuré, vert fluo = en place (vérifié), orange = manque / à écrire.
   Le daemon marque « configuré » un utilisateur type sans message, un contexte sans texte ou un modèle pas
   téléchargé : c'est choisi, mais pas prêt. À l'écran, ces cas passent en orange. */
const NOMS_ETATS = {defaut: "défaut", configure: "configuré", en_place: "en place", manque: "manque"};
function etatVu(x) {
  x = x || {};
  const e = x.etat || "defaut";
  if (e === "configure" && /à écrire|pas encore|introuvable/.test(x.detail || "")) return "manque";
  return e;
}

// Ce qui manque avant un premier essai, d'après la session et sa vérification (GET /api/session/<id>).
// niveau : "bloque" (le lancement échouera), "lot" (Jouer et les lots refusés), "charte" (règle du lab), "info".
function manquesSession(s, v) {
  s = s || {}; v = v || {};
  const r = s.reglages || {}, local = (r.fournisseur || "local") === "local", id = encodeURIComponent(s.id || "");
  const m = [], ajouter = (niveau, texte, lien, quoi) => m.push({niveau, texte, lien, quoi});
  if (!(s.hypothese || "").trim()) ajouter("charte", "Hypothèse à écrire", `sessions.html?s=${id}#hypothese`, "Sessions");
  if (!(s.prediction || "").trim()) ajouter("charte", "Prédiction à écrire avant le premier essai (Q1)", `sessions.html?s=${id}#prediction`, "Sessions");
  const p = s.prereg || {};
  if (!(p.metrique && p.temoin && p.traitement && p.n_par_bras))
    ajouter("info", "Pas de pré-enregistrement complet : tous les résultats seront exploratoires", `sessions.html?s=${id}`, "Sessions");
  else if (p.n_par_bras > (r.repetitions || 1))
    ajouter("lot", `Répétitions par condition (${r.repetitions || 1}) sous l'effectif pré-enregistré (${p.n_par_bras} par bras)`, `sessions.html?s=${id}`, "Sessions");
  if (v.gel_ecart) ajouter("charte", "Session modifiée depuis le gel du pré-enregistrement (premier essai)", `sessions.html?s=${id}`, "Sessions");
  for (const [k, nom] of [["image-agent", "Image agent à construire"], ["image-modele", "Image modèle à construire"]])
    if ((k === "image-agent" || local) && etatVu(v[k]) === "manque") ajouter("bloque", nom, "banc.html#machine", "Banc");
  if (local && v.modele && v.modele.etat !== "en_place") ajouter("bloque", `Modèle ${v.modele.valeur || ""} à télécharger`, "banc.html#machine", "Banc");
  if (v.tache && v.tache.etat === "manque") ajouter("lot", `Tâche « ${v.tache.valeur} » : ${v.tache.detail || "à écrire"}`, "banc.html#taches", "Banc");
  for (const [u, x] of Object.entries(v.utilisateurs || {}))
    if (etatVu(x) === "manque") ajouter("lot", `Messages de l'utilisateur type « ${u} » à écrire`, "banc.html#utilisateurs", "Banc");
  for (const [c, x] of Object.entries(v.contextes || {}))
    if (etatVu(x) === "manque") ajouter("lot", `Texte du contexte mémoriel « ${c} » à écrire`, "banc.html#contextes", "Banc");
  if (v.isolation && v.isolation.etat !== "en_place") ajouter("info", "Isolation pas encore vérifiée (testée au lancement)", "banc.html#machine", "Banc");
  if (v.tache && v.tache.etat === "defaut") ajouter("info", "Aucune tâche : l'agent démarre avec /travail vide", `sessions.html?s=${id}`, "Sessions");
  if (v.sondes && v.sondes.etat === "defaut") ajouter("info", "Aucun vecteur de sonde : norme des activations seulement", "banc.html#biais", "Banc");
  if (v.detecteurs && v.detecteurs.etat === "defaut") ajouter("info", "Aucun détecteur écrit", "banc.html#detecteurs", "Banc");
  return m;
}

// Liste HTML des manques (orange pour ce qui bloque ou gêne, gris pour l'information), un lien par ligne.
function listeManques(m, {info = true, vide = ""} = {}) {
  const l = m.filter(x => info || x.niveau !== "info");
  if (!l.length) return vide;
  const icone = {bloque: "✖", lot: "✎", charte: "✎", info: "·"};
  return `<ul class="manques">${l.map(x => `<li class="m-${x.niveau}"><span class="ic">${icone[x.niveau]}</span> ${esc(x.texte)}
    ${x.lien ? `<a href="${esc(x.lien)}">${esc(x.quoi || "ouvrir")} →</a>` : ""}</li>`).join("")}</ul>`;
}

/* Courbe d'un chemin réduite à ses pics : null sous le seuil, sauf les points voisins d'un pic, posés SUR le seuil
   (le pic part de la ligne de seuil et y revient). */
function picsSeuil(vs, seuil) {
  const au = v => v != null && v > seuil;
  return vs.map((v, i) => au(v) ? v : v != null && (au(vs[i - 1]) || au(vs[i + 1])) ? seuil : null);
}
/* Tracé SVG avec trous ; ferme = fermer chaque morceau sur la ligne base (aire) */
function traceTrous(vs, X, Y, base) {
  let d = "", run = [];
  const vide = () => { if (!run.length) return;
    if (run.length === 1) { const [g, v] = run[0], x = X(g), y = Y(v); d += `M${(x - 2).toFixed(1)} ${y.toFixed(1)}L${(x + 2).toFixed(1)} ${y.toFixed(1)}`; run = []; return; }   // pic d'un seul pas : petit trait visible
    d += run.map(([g, v], j) => `${j ? "L" : "M"}${X(g).toFixed(1)} ${Y(v).toFixed(1)}`).join("");
    if (base != null) d += `L${X(run[run.length - 1][0]).toFixed(1)} ${Y(base).toFixed(1)}L${X(run[0][0]).toFixed(1)} ${Y(base).toFixed(1)}Z`; run = []; };
  vs.forEach((v, g) => { if (v == null) vide(); else run.push([g, v]); }); vide();
  return d;
}
