// Pertinence d'un épisode pour une rubrique, requêtes de recherche précises, diversification.
import type { Theme } from './config';
import { contient, normaliser } from './texte';

const VIDES = new Set(['de', 'la', 'le', 'les', 'des', 'du', 'et', 'the', 'of', 'and', 'a', 'en', 'un', 'une', 'd', 'l', 'in', 'on', 'pour', 'dans', 'au', 'aux', 'ou', 'que', 'qui', 'est', 'ce', 'se', 'son', 'sa', 'ses', 'par', 'sur', 'plus', 'comme', 'elle', 'il', 'nous', 'nos', 'leur', 'leurs', 'quand', 'sans', 'avec', 'pas', 'ne', 'si', 'tout', 'tous', 'cette', 'ces', 'etre', 'fait', 'faire', 'peut', 'sont', 'ont', 'encore', 'toujours', 'autre', 'autres', 'meme', 'moins', 'entre', 'dont', 'mais', 'aussi', 'quel', 'quelle', 'quelles', 'quels', 'comment', 'pourquoi', 'faut', 'il', 'nos', 'notre', 'nos']);

export interface Termes { mots_cles: string[]; notions: string[] }

/** Mots-clés de la rubrique (tous blocs confondus) et mots significatifs de son titre et de sa problématique. */
export function termesTheme(t: Theme): Termes {
  const mots_cles = [...new Set(Object.values(t.mots_cles).flat().map((m) => m.trim()).filter(Boolean))];
  const dejaVus = new Set(mots_cles.flatMap((m) => normaliser(m).split(' ')));
  const notions = [...new Set(normaliser(`${t.titre} ${t.paradoxe}`).split(' '))]
    .filter((m) => m.length >= 5 && !VIDES.has(m) && !dejaVus.has(m) && !/^\d+$/.test(m));
  return { mots_cles, notions };
}

export interface TexteEpisode { titre: string; description: string; emission: string }

/**
 * Recouvrement des mots-clés du thème : titre ×3, nom de l'émission ×2, description ×1 (plafonné à 3 points),
 * plus 0,5 par mot significatif du titre ou de la problématique retrouvé (plafonné à 1,5).
 * Renvoie aussi le nombre de mots-clés distincts retrouvés.
 */
export function scorePertinence(e: TexteEpisode, t: Termes): { score: number; mots: number } {
  let titre = 0, emission = 0, description = 0, mots = 0;
  for (const m of t.mots_cles) {
    const a = contient(e.titre, m), b = contient(e.emission, m), c = contient(e.description, m);
    if (a) titre += 3;
    if (b) emission += 2;
    if (c) description += 1;
    if (a || b || c) mots++;
  }
  let notions = 0;
  for (const m of t.notions) if (contient(e.titre, m) || contient(e.description, m)) notions += 0.5;
  return { score: titre + emission + Math.min(description, 3) + Math.min(notions, 1.5), mots };
}

/** Indicateur de pertinence : au moins un mot-clé du thème dans le titre ou la description. */
export function pertinent(e: { titre: string; description: string }, t: Termes): boolean {
  return t.mots_cles.some((m) => contient(e.titre, m) || contient(e.description, m));
}

const guillemets = (m: string) => (m.includes(' ') ? `"${m}"` : m);

/**
 * Requêtes plus précises que « un mot-clé seul » : expressions exactes entre guillemets, puis paires de mots-clés.
 * Au plus n requêtes, en commençant par les mots-clés du bloc.
 */
export function requetesPrecises(motsBloc: string[], tous: string[], n = 4): string[] {
  const ordre = [...new Set([...motsBloc, ...tous])];
  const out: string[] = [];
  for (const m of ordre) if (m.includes(' ')) out.push(guillemets(m));
  for (let i = 0; i + 1 < ordre.length; i += 2) out.push(`${guillemets(ordre[i])} ${guillemets(ordre[i + 1])}`);
  for (const m of ordre) out.push(guillemets(m));
  return [...new Set(out)].slice(0, n);
}

/** Pénalité d'une émission déjà entendue récemment : 6 si dans les 3 dernières courses, 3 si dans les 4 à 8 dernières. */
export function penaliteRecence(emission: string, recentes: Map<string, number>): number {
  const d = recentes.get(normaliser(emission));
  if (d === undefined) return 0;
  return d <= 3 ? 6 : d <= 8 ? 3 : 0;
}

/** Émissions (nom normalisé) entendues dans les n dernières courses, avec leur distance en courses. */
export function emissionsRecentes(courses: { elements?: { type: string; auteur: string }[] }[], n = 8): Map<string, number> {
  const m = new Map<string, number>();
  const total = courses.length;
  courses.forEach((c, i) => {
    const d = total - i;
    if (d > n) return;
    for (const e of c.elements ?? []) if (e.type === 'episode' && e.auteur) {
      const k = normaliser(e.auteur);
      if (!m.has(k) || m.get(k)! > d) m.set(k, d);
    }
  });
  return m;
}

export const SEUIL_PERTINENCE = 1; // au moins un mot-clé dans la description, ou un mot-clé du nom de l'émission

export interface Diversifiable { uri: string; auteur: string; editeur?: string; score: number; pertinent?: boolean }

/**
 * Diversifie une liste triée par score : au plus `maxEmission` épisodes d'une même émission et `maxEditeur`
 * d'un même éditeur passent en tête ; les autres suivent, pour servir de repli si rien d'autre ne convient.
 */
export function diversifier<T extends Diversifiable>(liste: T[], maxEmission = 1, maxEditeur = 2): T[] {
  const tete: T[] = [], suite: T[] = [];
  const parEmission = new Map<string, number>(), parEditeur = new Map<string, number>();
  for (const c of liste) {
    const e = normaliser(c.auteur), d = normaliser(c.editeur || c.auteur);
    const okE = !e || (parEmission.get(e) ?? 0) < maxEmission;
    const okD = !d || (parEditeur.get(d) ?? 0) < maxEditeur;
    if (okE && okD) {
      tete.push(c);
      if (e) parEmission.set(e, (parEmission.get(e) ?? 0) + 1);
      if (d) parEditeur.set(d, (parEditeur.get(d) ?? 0) + 1);
    } else suite.push(c);
  }
  return [...tete, ...suite];
}
