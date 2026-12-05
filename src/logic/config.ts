// Profil d'intérêts (interets.json), portage de internal/config.
export interface Concept { nom: string; definition: string }
export interface Morceau { artiste: string; titre: string; pourquoi?: string; annee?: number; spotify_id?: string }
export interface Theme {
  id: string; titre: string; famille: string; paradoxe: string;
  concepts: Concept[]; questions: string[];
  mots_cles: Record<string, string[]>; musique: Morceau[]; echos: string[];
}
export interface Famille { id: string; libelle: string }
/** Rubrique publiée (rubriques.json) : titres, problématiques, mots-clés et familles génériques. */
export interface Rubrique {
  id: string; titre: string; famille: string; problematique: string;
  mots_cles: string[]; echos?: string[]; notions?: Concept[]; questions?: string[]; anciens_ids?: string[];
}
export interface Rubriques { version: number; familles: Famille[]; rubriques: Rubrique[] }
export interface Emission { nom: string; bloc: string; langue: string }
export interface Bloc {
  id: string; libelle: string; duree_min_min: number; duree_max_min: number;
  fraicheur_jours: number; fraicheur_repli_jours: number;
}
export interface Structure {
  echauffement_min_min: number; blocs_parles: Bloc[]; parole_max_min: number;
  retour_au_calme_min_min: number; morceau_max_min?: number;
}
export interface Config {
  version: number; marche: string; duree_cible_min: number; tolerance_min: number;
  langues: string[]; playlist_publique: boolean; espacement_courses: number[];
  structure: Structure; emissions: Emission[]; musique_generale: Morceau[]; themes: Theme[];
  recherche_ouverte: boolean; emissions_exclues: string[];
  /** Renseignés quand le profil est construit à partir de rubriques.json. */
  familles?: Famille[]; renommages?: Record<string, string>;
}

export class ProfilInvalide extends Error {
  constructor(public erreurs: string[]) {
    super('profil invalide :\n- ' + erreurs.join('\n- '));
  }
}

/** Décode et valide un profil (mêmes règles que verifier-profil).
 *  Avec rubriques.json, les « thèmes » de la course sont les rubriques : chacune reprend, quand
 *  une fiche de même identifiant existe dans interets.json, ses concepts, questions, mots-clés et morceaux. */
export function analyser(brut: unknown, rubriques?: unknown): Config {
  if (!brut || typeof brut !== 'object') throw new ProfilInvalide(['profil illisible : objet JSON attendu']);
  const c = brut as Config;
  c.langues ??= []; c.emissions ??= []; c.musique_generale ??= []; c.themes ??= [];
  c.emissions_exclues ??= []; c.structure ??= { echauffement_min_min: 0, blocs_parles: [], parole_max_min: 0, retour_au_calme_min_min: 0 };
  c.structure.blocs_parles ??= [];
  for (const t of c.themes) { t.concepts ??= []; t.questions ??= []; t.musique ??= []; t.echos ??= []; t.mots_cles ??= {}; }
  if (rubriques !== undefined) appliquerRubriques(c, rubriques);
  valider(c, rubriques === undefined);
  return c;
}

const uniques = <T>(l: T[]) => [...new Set(l)];

/** Remplace c.themes par les rubriques (fiches conceptuelles et musicales de même id rattachées). */
export function appliquerRubriques(c: Config, brut: unknown): void {
  const R = brut as Rubriques;
  if (!R || !Array.isArray(R.rubriques) || !Array.isArray(R.familles)) throw new ProfilInvalide(['rubriques.json : « familles » et « rubriques » attendus']);
  const fiches = new Map(c.themes.map((t) => [t.id, t]));
  const familles = new Set(R.familles.map((f) => f.id));
  const errs: string[] = [];
  const themes: Theme[] = [];
  const renommages: Record<string, string> = {};
  for (const r of R.rubriques) {
    if (!familles.has(r.famille)) errs.push(`rubrique « ${r.id} » : famille inconnue « ${r.famille} »`);
    if (!r.problematique || !r.problematique.trim().endsWith('?')) errs.push(`rubrique « ${r.id} » : la problématique doit être une question`);
    if (!(r.mots_cles?.length >= 3 && r.mots_cles.length <= 6)) errs.push(`rubrique « ${r.id} » : 3 à 6 mots-clés attendus`);
    const f = fiches.get(r.id);
    const concepts = uniques([...(f?.concepts ?? []), ...(r.notions ?? [])].map((x) => x.nom))
      .map((nom) => [...(f?.concepts ?? []), ...(r.notions ?? [])].find((x) => x.nom === nom) as Concept);
    const mots_cles: Record<string, string[]> = {};
    for (const b of c.structure.blocs_parles) mots_cles[b.id] = uniques([...r.mots_cles, ...(f?.mots_cles?.[b.id] ?? [])]).slice(0, 8);
    themes.push({ id: r.id, titre: r.titre, famille: r.famille, paradoxe: r.problematique, concepts,
      questions: [...(r.questions ?? []), ...(f?.questions ?? [])], mots_cles, musique: f?.musique ?? [],
      echos: uniques([...(r.echos ?? []), ...(f?.echos ?? [])]) });
    for (const a of r.anciens_ids ?? []) renommages[a] = r.id;
  }
  const ids = new Set(themes.map((t) => t.id));
  for (const t of themes) t.echos = t.echos.filter((e) => ids.has(e) && e !== t.id);
  for (const a of Object.keys(renommages)) if (!ids.has(renommages[a])) errs.push(`renommage « ${a} » vers une rubrique inconnue`);
  if (errs.length) throw new ProfilInvalide(errs);
  c.themes = themes; c.familles = R.familles; c.renommages = renommages;
}

export const DUREE_MIN = 20, DUREE_MAX = 120, DUREE_PAS = 5, DUREE_DEFAUT = 60;

/** Durée choisie ramenée au pas de 5 min entre 20 et 120 min. */
export function normaliserDuree(d: unknown, defaut = DUREE_DEFAUT): number {
  const n = typeof d === 'number' ? d : Number(d);
  if (!Number.isFinite(n)) return defaut;
  return Math.min(DUREE_MAX, Math.max(DUREE_MIN, Math.round(n / DUREE_PAS) * DUREE_PAS));
}

export interface ParamsCourse {
  cible_min: number; tolerance_min: number; echauffement_min: number; parole_max_min: number;
  retour_calme_min: number; blocs: Bloc[]; intermede_ms: number; max_morceaux_retour: number;
  fonds_initial: number; morceau_max_min: number;
}

/**
 * Le canevas de référence (profil, 60 min) mis à l'échelle de la durée choisie : échauffement,
 * parole maximale, durée des blocs et retour au calme proportionnels ; tolérance de ± 5 % (au moins 1 min) ;
 * en dessous de 30 min, le bloc « culture » est supprimé (deux blocs parlés au lieu de trois).
 * Les fenêtres de fraîcheur (30 jours, repli 90 jours) et la limite de 9 min par morceau restent inchangées.
 */
export function parametresCourse(c: Config, duree: number): ParamsCourse {
  const d = normaliserDuree(duree, c.duree_cible_min);
  const r = d / c.duree_cible_min;
  const s = c.structure;
  const blocs = (d < 30 ? s.blocs_parles.slice(0, 2) : s.blocs_parles).map((b) => {
    const min = r < 1 ? Math.max(2, Math.floor(b.duree_min_min * r)) : b.duree_min_min;
    return { ...b, duree_min_min: min, duree_max_min: Math.max(min + 2, Math.round(b.duree_max_min * r)) };
  });
  return {
    cible_min: d, tolerance_min: Math.max(1, Math.floor(d * c.tolerance_min / c.duree_cible_min + 1e-9)),
    echauffement_min: Math.max(2, Math.round(s.echauffement_min_min * r)),
    parole_max_min: Math.max(blocs.length * 3, Math.round(s.parole_max_min * r)),
    retour_calme_min: Math.max(2, Math.round(s.retour_au_calme_min_min * r)),
    blocs, intermede_ms: Math.round(Math.min(5, Math.max(2.5, 4 * r)) * 60000),
    max_morceaux_retour: Math.max(8, Math.round(8 * r)), fonds_initial: Math.max(8, Math.round(8 * r)),
    morceau_max_min: s.morceau_max_min ?? 0,
  };
}

export function valider(c: Config, fiches = true): void {
  const errs: string[] = [];
  if (typeof c.marche !== 'string' || c.marche.length !== 2) errs.push('marche : code pays à deux lettres attendu (ex. FR)');
  if (!(c.duree_cible_min >= 10 && c.duree_cible_min <= 240)) errs.push('duree_cible_min : entre 10 et 240');
  if (!(c.tolerance_min >= 1 && c.tolerance_min <= 15)) errs.push('tolerance_min : entre 1 et 15');
  if (c.themes.length < 2) errs.push('themes : au moins deux thèmes');
  if (!c.espacement_courses || c.espacement_courses.length === 0) c.espacement_courses = [0, 4, 8, 16];
  const blocs = new Set<string>();
  for (const b of c.structure.blocs_parles) {
    if (!b.id || !(b.duree_min_min >= 1) || !(b.duree_max_min >= b.duree_min_min))
      errs.push(`bloc « ${b.id} » : id, duree_min_min ≥ 1 et duree_max_min ≥ duree_min_min requis`);
    blocs.add(b.id);
  }
  const ids = new Set<string>();
  for (const t of c.themes) {
    if (!t.id || ids.has(t.id)) errs.push(`thème « ${t.id} » : identifiant vide ou en double`);
    ids.add(t.id);
    if (!t.titre || !t.paradoxe) errs.push(`thème « ${t.id} » : titre et paradoxe requis`);
    if (t.concepts.length < 3) errs.push(`thème « ${t.id} » : au moins trois concepts`);
    if (t.questions.length === 0) errs.push(`thème « ${t.id} » : au moins une question`);
    if (fiches && t.musique.length < 2) errs.push(`thème « ${t.id} » : au moins deux morceaux`);
  }
  for (const t of c.themes) for (const e of t.echos)
    if (!ids.has(e)) errs.push(`thème « ${t.id} » : écho vers un thème inconnu « ${e} »`);
  for (const e of c.emissions)
    if (!blocs.has(e.bloc)) errs.push(`émission « ${e.nom} » : bloc inconnu « ${e.bloc} »`);
  if (errs.length) throw new ProfilInvalide(errs);
}

export function themeParId(c: Config, id: string): Theme | undefined {
  return c.themes.find((t) => t.id === id);
}
