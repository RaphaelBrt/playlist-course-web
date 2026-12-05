// Migration de l'historique de la version 1.0 (thèmes) vers la 1.1 (rubriques, durée choisie).
// Rien n'est perdu : concepts, définitions, éléments, motif d'écho et titres d'origine sont conservés.
import type { Config } from './config';
import type { Historique } from './historique';

export const SCHEMA = 2;

export interface RapportMigration {
  courses: number;
  renommees: number;     // theme_id remplacé par celui de la rubrique correspondante (ancien id gardé dans ancien_theme_id)
  completees: number;    // courses auxquelles des champs de la 1.1 ont été ajoutés
  inconnues: string[];   // identifiants sans rubrique : conservés tels quels
}

/** Copie migrée (l'entrée n'est pas modifiée) ; idempotente. */
export function migrerHistorique(h: Historique, cfg: Config): { historique: Historique; rapport: RapportMigration } {
  const copie: Historique = JSON.parse(JSON.stringify(h));
  const ids = new Set(cfg.themes.map((t) => t.id));
  const rapport: RapportMigration = { courses: copie.courses.length, renommees: 0, completees: 0, inconnues: [] };
  for (const c of copie.courses) {
    const cible = cfg.renommages?.[c.theme_id];
    if (cible && cible !== c.theme_id) { c.ancien_theme_id = c.theme_id; c.theme_id = cible; rapport.renommees++; }
    if (!ids.has(c.theme_id) && !rapport.inconnues.includes(c.theme_id)) rapport.inconnues.push(c.theme_id);
    let ajout = false;
    if (c.duree_cible_min === undefined) { c.duree_cible_min = cfg.duree_cible_min; ajout = true; }
    if (c.mode === undefined) { c.mode = 'auto'; ajout = true; }
    if (ajout) rapport.completees++;
  }
  return { historique: copie, rapport };
}
