import './styles.css';
import { Session, echanger } from '../logic/auth';
import { type Config, DUREE_DEFAUT, DUREE_MAX, DUREE_MIN, DUREE_PAS, analyser, normaliserDuree, parametresCourse } from '../logic/config';
import { type Preparation, creer, preparer } from '../logic/course';
import { type Donnees, dateFr, duree, dureeCourte, pasGraduation, echoMusical, horloge, minutes, num3, passage, pont, source, texte as ficheTexte } from '../logic/fiche';
import { lireHistorique } from '../logic/historique';
import { migrerHistorique } from '../logic/migration';
import { defi, etatAleatoire, nouveauVerificateur, urlAutorisation, uriRedirection, verifierRedirection } from '../logic/pkce';
import { COMPTES_BASE, Client } from '../logic/spotify';
import { choisirTheme } from '../logic/theme';
import { type Reglages, coffre, stock } from './stockage';

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const $ = <T extends HTMLElement>(s: string) => document.querySelector(s) as T;
const app = $('#vue');
const statut = $('#statut');

let cfg: Config | null = null;
let erreurProfil = '';
let prep: Preparation | null = null;
let reglages: Reglages = stock.reglages();
let dernierCree: Donnees | null = null; // course créée pendant cette session : affichée jusqu'à « Nouvelle course »
const famillesOuvertes = new Set<string>();
let rapportMigration = '';
let occupe = '';
let erreur = '';
const redirection = () => uriRedirection(location);
const connecte = () => !!coffre.lire();
const session = new Session(coffre, (i, o) => fetch(i, o));
const api = () => new Client(session, cfg!.marche);

function annoncer(m: string) { statut.textContent = m; }

// ---------- Connexion PKCE ----------
async function seConnecter() {
  const verificateur = nouveauVerificateur(), etat = etatAleatoire(), r = redirection();
  stock.setPkce({ verificateur, etat, redirection: r });
  location.assign(urlAutorisation(COMPTES_BASE, stock.clientId(), r, etat, await defi(verificateur)));
}

async function retourConnexion(): Promise<string> {
  const q = new URLSearchParams(location.search);
  if (!q.has('code') && !q.has('error')) return '';
  history.replaceState(null, '', location.pathname + '#reglages');
  const p = stock.pkce();
  stock.setPkce(null);
  if (q.get('error')) return `Connexion refusée par Spotify (${q.get('error')}).`;
  if (!p) return 'Connexion terminée hors de l’app (stockage différent) : relancez « Se connecter » depuis l’app installée.';
  if (p.etat !== q.get('state')) return 'Réponse de Spotify non reconnue (état différent) : relancez la connexion.';
  try {
    coffre.ecrire(await echanger((i, o) => fetch(i, o), stock.clientId(), q.get('code')!, p.redirection, p.verificateur));
    return 'ok';
  } catch (e) { return (e as Error).message; }
}

// ---------- Frise ----------
const kind = (bloc: string) => ['echauffement', 'intermede', 'retour_au_calme'].includes(bloc) ? 'musique' : bloc;
const NOMS: Record<string, string> = { musique: 'Musique', actualite: 'Actualité', idee: 'Idées', culture: 'Culture' };

function frise(d: Donnees): string {
  const cible = d.cible_min ?? cfg!.duree_cible_min, tol = d.tolerance_min ?? cfg!.tolerance_min;
  const echelle = (cible + tol) * 60000;
  const debutFenetre = ((cible - tol) * 60000) / echelle * 100;
  const segs = d.plan.elements.map((e) => `<span class="seg k-${kind(e.bloc)}" style="width:${(e.duree_ms / echelle) * 100}%" title="${esc(e.nom)} · ${esc(duree(e.duree_ms))}"></span>`).join('');
  const parts: Record<string, number> = {};
  for (const e of d.plan.elements) parts[kind(e.bloc)] = (parts[kind(e.bloc)] ?? 0) + e.duree_ms;
  const pas = pasGraduation(echelle / 60000);
  const ticks = Array.from({ length: Math.floor(echelle / 60000 / pas) + 1 }, (_, i) => i * pas).map((m) => `<span class="tick" style="left:${(m * 60000 / echelle) * 100}%">${m}</span>`).join('');
  return `<figure class="frise" aria-label="Déroulé de la course : ${esc(duree(d.total_ms))}">
    <div class="piste"><span class="fenetre" style="left:${debutFenetre}%" aria-hidden="true"></span>${segs}</div>
    <div class="ticks" aria-hidden="true">${ticks}</div>
    <figcaption><ul class="legende">${Object.entries(parts).map(([k, ms]) => `<li><i class="pastille k-${k}" aria-hidden="true"></i>${NOMS[k] ?? k} <b>${minutes(ms)} min</b></li>`).join('')}</ul>
    <p class="total"><b>${esc(duree(d.total_ms))}</b> ${d.total_relu ? 'relus dans la playlist' : 'prévus'} · durée choisie ${cible} min, fenêtre ${cible - tol}–${cible + tol} min</p></figcaption></figure>`;
}

function programme(d: Donnees): string {
  return `<ol class="programme">${d.plan.elements.map((e) => `<li class="k-${kind(e.bloc)}">
    <span class="h">${horloge(e.debut_ms)}</span>
    <span class="quoi"><span class="bloc">${esc(e.libelle)}</span>
      ${e.url ? `<a href="${esc(e.url)}" target="_blank" rel="noopener">${esc(e.nom)}</a>` : esc(e.nom)}
      <span class="meta">${esc(e.auteur || '—')} · ${esc(duree(e.duree_ms))}${e.type === 'episode' && e.date_sortie ? ` · diffusé le ${esc(e.date_sortie)}` : ''}${e.note ? ` · ${esc(e.note)}` : ''}</span></span></li>`).join('')}</ol>
    ${d.plan.blocs_vides.length ? `<p class="avert">Blocs sans épisode adapté, remplacés par de la musique : ${esc(d.plan.blocs_vides.join(', '))}.</p>` : ''}`;
}

// ---------- Réglage de la course : durée et rubriques ----------
const enHeures = (min: number) => dureeCourte(min);
const PRESETS = [20, 30, 45, 60, 90, 120];
const pool = (): string[] => reglages.selection.filter((id) => cfg!.themes.some((t) => t.id === id));

function libelleCanevas(): string {
  const p = parametresCourse(cfg!, reglages.duree);
  const noms = p.blocs.map((b) => ({ actualite: 'actualité', idee: 'idées', culture: 'culture' } as Record<string, string>)[b.id] ?? b.id).join(', ');
  return `Fenêtre ${p.cible_min - p.tolerance_min}–${p.cible_min + p.tolerance_min} min (± ${p.tolerance_min}). ${p.echauffement_min} min d’échauffement, blocs parlés (${noms}) jusqu’à ${p.parole_max_min} min de parole, retour au calme d’au moins ${p.retour_calme_min} min.${p.blocs.length < 3 ? ' Format court : le bloc culture est omis.' : ''}`;
}

function resumeSelection(): string {
  const n = pool().length;
  if (reglages.aleatoire) return n ? `Tirage au sort pondéré parmi ${n} rubrique${n > 1 ? 's' : ''} cochée${n > 1 ? 's' : ''}, selon la répétition espacée.` : `Tirage au sort pondéré parmi les ${cfg!.themes.length} rubriques, selon la répétition espacée.`;
  if (!n) return 'Aucune rubrique cochée : rotation automatique parmi toutes, selon la répétition espacée.';
  return n === 1 ? '1 rubrique cochée : la course portera sur elle.' : `${n} rubriques cochées : la rotation espacée choisit la prochaine parmi elles.`;
}

function apercuProchaine(): string {
  if (reglages.aleatoire) return 'Rubrique tirée au moment de préparer la course.';
  try { const c = choisirTheme(cfg!, stock.historique(), { pool: pool() }); return `Rubrique prévue : ${c.theme.titre} (${c.raison}).`; }
  catch (e) { return (e as Error).message; }
}

const remplissage = (d: number) => Math.round(((d - DUREE_MIN) / (DUREE_MAX - DUREE_MIN)) * 100);

function sectionDuree(): string {
  const d = reglages.duree;
  return `<section class="reglage" aria-labelledby="h-duree"><h2 id="h-duree">Durée de la course</h2>
    <div class="duree">
      <button type="button" class="btn pas" data-act="duree-moins" aria-label="Retirer ${DUREE_PAS} minutes"${d <= DUREE_MIN ? ' disabled' : ''}>−</button>
      <output id="duree-val" for="duree" aria-live="polite"><b>${d}</b> min</output>
      <button type="button" class="btn pas" data-act="duree-plus" aria-label="Ajouter ${DUREE_PAS} minutes"${d >= DUREE_MAX ? ' disabled' : ''}>+</button>
    </div>
    <input type="range" id="duree" name="duree" class="curseur" min="${DUREE_MIN}" max="${DUREE_MAX}" step="${DUREE_PAS}" value="${d}" aria-label="Durée en minutes" aria-valuetext="${d} minutes" style="--rempli:${remplissage(d)}%">
    <div class="presets" role="group" aria-label="Durées usuelles">${PRESETS.map((v) => `<button type="button" class="chip" data-act="duree-fixe" data-v="${v}" aria-pressed="${v === d}">${enHeures(v)}</button>`).join('')}</div>
    <p class="aide" id="duree-aide">${esc(libelleCanevas())}</p></section>`;
}

function carteRubrique(t: Config['themes'][number]): string {
  const coche = reglages.selection.includes(t.id);
  return `<label class="rub"><input type="checkbox" data-rub="${esc(t.id)}"${coche ? ' checked' : ''}>
    <span class="rub-corps"><b>${esc(t.titre)}</b><span class="rub-q">${esc(t.paradoxe)}</span></span></label>`;
}

function sectionRubriques(): string {
  const familles = cfg!.familles ?? [];
  const parFam = (f: string) => cfg!.themes.filter((t) => t.famille === f);
  const nb = (f: string) => parFam(f).filter((t) => reglages.selection.includes(t.id)).length;
  return `<section class="reglage" aria-labelledby="h-rub"><h2 id="h-rub">Rubriques</h2>
    <label class="interrupteur"><input type="checkbox" role="switch" id="aleatoire"${reglages.aleatoire ? ' checked' : ''}>
      <span class="piste-sw" aria-hidden="true"></span><span class="sw-texte"><b>Thème aléatoire</b><span class="aide">Tirage pondéré qui respecte la répétition espacée (retours à 4, 8 et 16 courses).</span></span></label>
    <p class="aide" id="rub-resume" aria-live="polite">${esc(resumeSelection())}</p>
    <div class="actions"><button type="button" class="btn petit" data-act="rub-toutes">Tout cocher</button><button type="button" class="btn petit" data-act="rub-aucune">Tout décocher</button></div>
    ${familles.map((f) => `<details class="famille" data-fam="${esc(f.id)}"${famillesOuvertes.has(f.id) || nb(f.id) ? ' open' : ''}>
      <summary><span class="fam-nom">${esc(f.libelle)}</span><span class="fam-n" id="fam-n-${esc(f.id)}">${nb(f.id)}/${parFam(f.id).length}</span></summary>
      <div class="actions"><button type="button" class="btn petit" data-act="fam-toutes" data-fam="${esc(f.id)}">Tout cocher</button><button type="button" class="btn petit" data-act="fam-aucune" data-fam="${esc(f.id)}">Tout décocher</button></div>
      <div class="rubriques">${parFam(f.id).map(carteRubrique).join('')}</div></details>`).join('')}</section>`;
}

/** Met à jour l'écran de réglage sans le reconstruire (conserve défilement, focus et familles ouvertes). */
function majReglagesUI() {
  const d = reglages.duree;
  const v = document.querySelector('#duree-val'); if (!v) return;
  v.innerHTML = `<b>${d}</b> min`;
  const r = $<HTMLInputElement>('#duree'); r.value = String(d); r.setAttribute('aria-valuetext', `${d} minutes`); r.style.setProperty('--rempli', `${remplissage(d)}%`);
  document.querySelector('[data-act="duree-moins"]')!.toggleAttribute('disabled', d <= DUREE_MIN);
  document.querySelector('[data-act="duree-plus"]')!.toggleAttribute('disabled', d >= DUREE_MAX);
  document.querySelectorAll<HTMLElement>('[data-act="duree-fixe"]').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.v) === d)));
  $('#duree-aide').textContent = libelleCanevas();
  $('#rub-resume').textContent = resumeSelection();
  const cible = document.querySelector('#apercu-theme'); if (cible) cible.textContent = apercuProchaine();
  const lib = document.querySelector('#lib-preparer'); if (lib) lib.textContent = `Préparer la course de ${enHeures(d)}`;
  for (const f of cfg!.familles ?? []) {
    const ts = cfg!.themes.filter((t) => t.famille === f.id);
    const n = document.querySelector(`#fam-n-${f.id}`); if (n) n.textContent = `${ts.filter((t) => reglages.selection.includes(t.id)).length}/${ts.length}`;
  }
  document.querySelectorAll<HTMLInputElement>('input[data-rub]').forEach((i) => { i.checked = reglages.selection.includes(i.dataset.rub!); });
  stock.setReglages(reglages);
}

// ---------- Vues ----------
function vueCourse(): string {
  if (!cfg) return `<h1>Course du jour</h1><p class="erreur">${esc(erreurProfil || 'Chargement du profil…')}</p>`;
  const h = stock.historique();
  const d: Donnees | null = prep ?? dernierCree;
  const cree = !prep && dernierCree && !dernierCree.apercu ? dernierCree : null;
  const numero = d?.numero ?? (h.courses.at(-1)?.numero ?? 0) + 1;
  let action = '';
  if (!stock.clientId()) action = `<p>Pour commencer, indiquez le Client ID de votre application Spotify.</p><a class="btn primaire" href="#reglages">Ouvrir les réglages</a>`;
  else if (!connecte()) action = `<button class="btn primaire" data-act="connexion">Se connecter à Spotify</button>`;
  else if (occupe) action = `<p class="occupe" role="status">${esc(occupe)}</p>`;
  else if (prep) action = `<div class="actions"><button class="btn primaire" data-act="creer">Créer la playlist</button><button class="btn" data-act="preparer">${reglages.aleatoire ? 'Tirer une autre rubrique' : 'Préparer à nouveau'}</button><button class="btn" data-act="reglages">Modifier les réglages</button></div>`;
  else if (cree) action = `<div class="actions"><a class="btn primaire" href="${esc(cree.playlist_url ?? '')}" target="_blank" rel="noopener">Ouvrir dans Spotify</a><a class="btn" href="#fiche">Voir la fiche</a><button class="btn" data-act="nouvelle">Nouvelle course</button></div>`;
  if (!d) {
    const der = h.courses.at(-1);
    const peutPreparer = stock.clientId() && connecte() && !occupe;
    return `<header class="tete"><p class="numero" aria-label="Course ${numero}">${num3(numero)}</p>
      <div><h1>Nouvelle course</h1><p class="sous">Choisissez la durée et les rubriques.</p></div></header>
      ${erreur ? `<p class="erreur" role="alert">${esc(erreur)}</p>` : ''}
      ${rapportMigration ? `<p class="aide" role="status">${esc(rapportMigration)}</p>` : ''}
      ${sectionDuree()}${sectionRubriques()}
      ${der ? `<p class="derniere">Dernière course : ${num3(der.numero)} · ${esc(der.theme_titre)}${der.playlist_url ? ` · <a href="${esc(der.playlist_url)}" target="_blank" rel="noopener">Spotify</a>` : ''} · <a href="#fiche">fiche</a></p>` : ''}
      <div class="barre-action">${peutPreparer ? `<p class="aide" id="apercu-theme">${esc(apercuProchaine())}</p><button class="btn primaire large" data-act="preparer"><span id="lib-preparer">Préparer la course de ${enHeures(reglages.duree)}</span></button>` : `<div class="zone-action">${action}</div>`}</div>`;
  }
  const choix = d.choix;
  return `<header class="tete"><p class="numero" aria-label="Course ${numero}">${num3(numero)}</p>
    <div><h1>${esc(choix.theme.titre)}</h1><p class="sous">${esc(libelleFamille(choix.theme.famille))} · ${esc(passage(choix))}${d.cible_min ? ` · ${esc(enHeures(d.cible_min))}` : ''}</p></div></header>
    <blockquote class="paradoxe">${esc(choix.theme.paradoxe)}</blockquote>
    <p class="question"><span>Question pendant la course</span>${esc(choix.question)}</p>
    ${erreur ? `<p class="erreur" role="alert">${esc(erreur)}</p>` : ''}
    ${frise(d)}
    ${cree && cree.problemes?.length ? `<p class="erreur">Écarts à la relecture : ${esc(cree.problemes.join(' ; '))}</p>` : ''}
    ${cree && !cree.problemes?.length ? `<p class="ok">Playlist créée et relue : ${cree.plan.elements.length} éléments, tous jouables.</p>` : ''}
    <div class="zone-action">${action}</div>
    <h2>Programme</h2>${programme(d)}`;
}

function libelleFamille(id: string): string { return cfg?.familles?.find((f) => f.id === id)?.libelle ?? id; }

function vueFiche(): string {
  const d = prep ?? stock.fiche();
  if (!d || !cfg) return `<h1>Fiche</h1><p>Aucune fiche pour l’instant. Préparez une course pour obtenir sa fiche.</p><a class="btn" href="#course">Course du jour</a>`;
  const p = pont(d), e = echoMusical(d);
  return `<article class="fiche">
    ${d.apercu ? '<p class="bandeau">Aperçu : playlist pas encore créée.</p>' : ''}
    <header class="tete"><p class="numero">${num3(d.numero)}</p><div><h1>${esc(d.choix.theme.titre)}</h1><p class="sous">${esc(libelleFamille(d.choix.theme.famille))} · ${esc(dateFr(d.date))} · ${esc(passage(d.choix))}${d.cible_min ? ` · ${esc(enHeures(d.cible_min))}` : ''}</p></div></header>
    <h2>Problématique</h2><blockquote class="paradoxe">${esc(d.choix.theme.paradoxe)}</blockquote>
    <h2>Trois concepts à retenir</h2><ol class="concepts">${d.choix.concepts.map((c) => `<li><b>${esc(c.nom)}</b> — ${esc(c.definition)}</li>`).join('')}</ol>
    <h2>Question pendant la course</h2><p>${esc(d.choix.question)}</p>
    <h2>Lien avec la course précédente</h2><p>${esc(p.texte)}</p>${p.liaison ? `<p class="liaison"><b>Question de liaison :</b> ${esc(p.liaison)}</p>` : ''}
    ${e ? `<p><b>Écho musical :</b> ${esc(e)}</p>` : ''}
    ${d.rappels.length ? `<h2>Rappels espacés</h2><p class="aide">Répondez sans regarder ; réponses en fin de fiche.</p><ul>${d.rappels.map((r) => `<li>Course ${num3(r.course)} (${esc(r.titre)}) : que recouvre « ${esc(r.concept)} » ?</li>`).join('')}</ul>` : ''}
    <h2>Programme</h2>${frise(d)}${programme(d)}
    ${d.playlist_url ? `<p><a href="${esc(d.playlist_url)}" target="_blank" rel="noopener">Ouvrir la playlist dans Spotify</a></p>` : ''}
    ${d.rappels.length ? `<section class="reponses"><h2>Réponses des rappels</h2><ul>${d.rappels.map((r) => `<li><b>${esc(r.concept)}</b> : ${esc(r.definition)}</li>`).join('')}</ul></section>` : ''}
    <p class="source">${esc(source(d))}</p>
    <div class="actions ecran"><button class="btn primaire" data-act="imprimer">Imprimer (A4)</button><button class="btn" data-act="copier">Copier en texte</button></div></article>`;
}

function vueHistorique(): string {
  const h = stock.historique();
  const liste = h.courses.slice().reverse().map((c) => `<li><span class="numero petit">${num3(c.numero)}</span>
    <span class="quoi"><b>${esc(c.theme_titre)}</b><span class="meta">${esc(dateFr(new Date(c.date)))} · ${esc(duree(c.duree_ms))}${c.duree_cible_min ? ` (choisie : ${esc(enHeures(c.duree_cible_min))})` : ''} · passage ${c.passage}</span>
    <span class="meta">${esc((c.concepts ?? []).join(', '))}</span></span>
    ${c.playlist_url ? `<a class="btn petit" href="${esc(c.playlist_url)}" target="_blank" rel="noopener" aria-label="Ouvrir la course ${c.numero} dans Spotify">Ouvrir</a>` : ''}</li>`).join('');
  return `<h1>Historique</h1>
    ${h.courses.length ? `<p class="aide">${h.courses.length} course${h.courses.length > 1 ? 's' : ''}. Aucun épisode n’est rediffusé d’une course à l’autre.</p><ol class="histo">${liste}</ol>`
      : '<p>Aucune course pour l’instant. Votre première playlist apparaîtra ici.</p>'}
    <h2>Sauvegarde</h2><p class="aide">L’historique est gardé sur cet appareil. Exportez-le de temps en temps ; le fichier est compatible avec le programme Mac et Windows (historique.json).</p>
    <div class="actions"><button class="btn" data-act="exporter">Exporter</button>
    <label class="btn">Importer<input type="file" accept="application/json,.json" id="import" class="cache"></label>
    ${h.courses.length ? '<button class="btn danger" data-act="effacer">Effacer l’historique</button>' : ''}</div>`;
}

function vueReglages(): string {
  const r = redirection(), diag = verifierRedirection(r);
  return `<h1>Réglages</h1>
    <h2>Application Spotify</h2>
    <form id="form-client"><label for="client">Client ID</label>
    <input id="client" name="client" value="${esc(stock.clientId())}" autocomplete="off" autocapitalize="none" spellcheck="false" inputmode="text" placeholder="32 caractères, ex. 1a2b3c…" enterkeyhint="done">
    <button class="btn" type="submit">Enregistrer le Client ID</button></form>
    <p class="aide">Le Client ID n’est pas un secret. Le « Client secret » ne sert pas et ne doit être saisi nulle part.</p>
    <p><b>URI de redirection à déclarer</b> dans le tableau de bord Spotify :</p>
    <p class="uri"><code translate="no">${esc(r)}</code> <button class="btn petit" data-act="copier-uri">Copier</button></p>
    ${diag.ok ? '' : `<p class="erreur">${esc(diag.raison)}</p>`}
    <h2>Connexion</h2>
    <p>${connecte() ? 'Connecté à Spotify. Jeton gardé sur cet appareil uniquement.' : 'Non connecté.'}</p>
    <div class="actions">${connecte() ? '<button class="btn" data-act="deconnexion">Se déconnecter</button>' : `<button class="btn primaire" data-act="connexion"${stock.clientId() && diag.ok ? '' : ' disabled'}>Se connecter à Spotify</button>`}</div>
    <h2>Rubriques et profil</h2>
    ${cfg ? `<p>${cfg.themes.length} rubriques en ${(cfg.familles ?? []).length} familles, ${cfg.emissions.length} émissions, ${cfg.musique_generale.length + cfg.themes.reduce((a, t) => a + t.musique.length, 0)} morceaux (fiches Mélomane). Marché ${esc(cfg.marche)}, durée de course au choix de ${DUREE_MIN} à ${DUREE_MAX} min (${DUREE_DEFAUT} min par défaut).</p>` : `<p class="erreur">${esc(erreurProfil)}</p>`}
    <p class="aide">Aucune donnée ne quitte l’appareil, sauf les appels à Spotify.</p>`;
}

const VUES: Record<string, () => string> = { course: vueCourse, fiche: vueFiche, historique: vueHistorique, reglages: vueReglages };
function rendre() {
  const v = location.hash.slice(1) || 'course';
  const f = VUES[v] ?? vueCourse;
  app.innerHTML = f();
  document.querySelectorAll('nav a').forEach((a) => a.toggleAttribute('aria-current', a.getAttribute('href') === '#' + (VUES[v] ? v : 'course')));
  document.title = { course: 'Nouvelle course', fiche: 'Fiche', historique: 'Historique', reglages: 'Réglages' }[VUES[v] ? v : 'course'] + ' · Playlist course';
}

// ---------- Actions ----------
async function agir(act: string) {
  erreur = '';
  try {
    if (act === 'connexion') return await seConnecter();
    if (act === 'deconnexion') { coffre.effacer(); prep = null; annoncer('Déconnecté.'); }
    if (act === 'preparer') {
      occupe = 'Recherche des émissions et des morceaux dans Spotify…'; rendre();
      const cache = stock.cache();
      dernierCree = null; rapportMigration = '';
      try { prep = await preparer(cfg!, stock.historique(), api(), cache, new Date(), { duree_min: reglages.duree, pool: pool(), aleatoire: reglages.aleatoire }, (m) => annoncer(m)); stock.setFiche(prep); }
      finally { stock.setCache(cache); occupe = ''; }
      annoncer(`Course prête : ${duree(prep.total_ms)}.`);
    }
    if (act === 'creer' && prep) {
      occupe = 'Création de la playlist, puis relecture…'; rendre();
      const h = stock.historique();
      try { const { donnees } = await creer(cfg!, h, api(), prep); stock.setHistorique(h); stock.setFiche(donnees); prep = null; dernierCree = donnees; }
      finally { occupe = ''; }
      annoncer('Playlist créée et relue.');
    }
    if (act === 'nouvelle') { dernierCree = null; prep = null; }
    if (act === 'reglages') { prep = null; dernierCree = null; }
    if (act === 'imprimer') return window.print();
    if (act === 'copier') { const d = prep ?? stock.fiche(); if (d) { await navigator.clipboard.writeText(ficheTexte(d)); annoncer('Fiche copiée.'); } return; }
    if (act === 'copier-uri') { await navigator.clipboard.writeText(redirection()); annoncer('URI copiée.'); return; }
    if (act === 'exporter') {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(stock.historique(), null, 2)], { type: 'application/json' }));
      a.download = `historique-courses-${new Date().toISOString().slice(0, 10)}.json`; a.click();
      return;
    }
    if (act === 'effacer' && confirm('Effacer l’historique de cet appareil ? Exportez-le d’abord si besoin.')) { stock.setHistorique({ courses: [] }); stock.setFiche(null); dernierCree = null; }
  } catch (e) { erreur = (e as Error).message; annoncer(erreur); }
  rendre();
}

/** Actions de réglage : mises à jour ciblées du DOM (pas de rendu complet). */
function actionReglage(b: HTMLElement): boolean {
  const act = b.dataset.act!;
  const tous = cfg!.themes.map((t) => t.id);
  const deFam = (f: string) => cfg!.themes.filter((t) => t.famille === f).map((t) => t.id);
  if (act === 'duree-moins') reglages.duree = normaliserDuree(reglages.duree - DUREE_PAS);
  else if (act === 'duree-plus') reglages.duree = normaliserDuree(reglages.duree + DUREE_PAS);
  else if (act === 'duree-fixe') reglages.duree = normaliserDuree(b.dataset.v);
  else if (act === 'rub-toutes') reglages.selection = tous;
  else if (act === 'rub-aucune') reglages.selection = [];
  else if (act === 'fam-toutes') reglages.selection = [...new Set([...reglages.selection, ...deFam(b.dataset.fam!)])];
  else if (act === 'fam-aucune') reglages.selection = reglages.selection.filter((id) => !deFam(b.dataset.fam!).includes(id));
  else return false;
  majReglagesUI();
  return true;
}
document.addEventListener('click', (ev) => {
  const b = (ev.target as HTMLElement).closest<HTMLElement>('[data-act]');
  if (b && !(b as HTMLButtonElement).disabled) { ev.preventDefault(); if (cfg && actionReglage(b)) return; void agir(b.dataset.act!); }
});
document.addEventListener('input', (ev) => {
  const t = ev.target as HTMLInputElement;
  if (t.id === 'duree' && cfg) { reglages.duree = normaliserDuree(t.value); majReglagesUI(); }
});
document.addEventListener('toggle', (ev) => {
  const el = ev.target as HTMLDetailsElement;
  if (el.matches?.('details.famille')) { el.open ? famillesOuvertes.add(el.dataset.fam!) : famillesOuvertes.delete(el.dataset.fam!); }
}, true);
document.addEventListener('change', async (ev) => {
  const t = ev.target as HTMLInputElement;
  if (t.id === 'aleatoire') { reglages.aleatoire = t.checked; majReglagesUI(); }
  if (t.dataset?.rub) {
    const sel = new Set(reglages.selection);
    t.checked ? sel.add(t.dataset.rub) : sel.delete(t.dataset.rub);
    reglages.selection = cfg!.themes.map((x) => x.id).filter((id) => sel.has(id)); majReglagesUI();
  }
  if (t.id === 'import' && t.files?.[0]) {
    try { const { historique } = migrerHistorique(lireHistorique(JSON.parse(await t.files[0].text())), cfg!); stock.setHistorique(historique); annoncer('Historique importé.'); }
    catch (e) { annoncer((e as Error).message); alert((e as Error).message); }
    rendre();
  }
});
document.addEventListener('submit', (ev) => {
  ev.preventDefault();
  stock.setClientId(($('#client') as HTMLInputElement).value);
  annoncer('Client ID enregistré.'); rendre();
});
window.addEventListener('hashchange', rendre);

(async () => {
  const msg = await retourConnexion();
  try {
    const [r, rr] = await Promise.all([fetch('./interets.json', { cache: 'no-cache' }), fetch('./rubriques.json', { cache: 'no-cache' })]);
    cfg = analyser(await r.json(), await rr.json());
    reglages.duree = normaliserDuree(reglages.duree);
    reglages.selection = reglages.selection.filter((id) => cfg!.themes.some((t) => t.id === id));
    const m = stock.migrer(cfg);
    if (m) rapportMigration = `Historique migré vers les rubriques : ${m.courses} course${m.courses > 1 ? 's' : ''} conservée${m.courses > 1 ? 's' : ''}${m.inconnues.length ? `, ${m.inconnues.length} ancien${m.inconnues.length > 1 ? 's' : ''} thème${m.inconnues.length > 1 ? 's' : ''} gardé${m.inconnues.length > 1 ? 's' : ''} tel${m.inconnues.length > 1 ? 's' : ''} quel${m.inconnues.length > 1 ? 's' : ''}` : ''}. Copie d’origine : pc.historique.v1.`;
  } catch (e) { erreurProfil = 'Profil interets.json illisible : ' + (e as Error).message; }
  if (msg === 'ok') { location.hash = '#course'; annoncer('Connecté à Spotify.'); }
  else if (msg) { erreur = msg; location.hash = '#reglages'; }
  rendre();
  if (erreur && location.hash === '#reglages') app.insertAdjacentHTML('afterbegin', `<p class="erreur" role="alert">${esc(erreur)}</p>`);
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('./sw.js').catch(() => {});
})();
