// Rotation des thèmes à répétition espacée, portage de internal/plan/theme.go.
import { type Concept, type Config, type Theme, themeParId } from './config';
import { type Historique, derniere } from './historique';

export interface Choix { theme: Theme; passage: number; raison: string; concepts: Concept[]; question: string }

function lies(a: Theme, b: Theme): boolean {
  return a.echos.includes(b.id) || b.echos.includes(a.id);
}

export interface OptionsTheme {
  force?: string;          // identifiant imposé
  pool?: string[];         // rubriques candidates (vide ou absent : toutes)
  aleatoire?: boolean;     // tirage pondéré au lieu de la rotation déterministe
  rng?: () => number;      // générateur uniforme [0,1), injectable pour les tests
}

/** Poids du tirage : rappel dû > rubrique neuve > rubrique pas encore due (seulement si rien n'est dû ni neuf). */
export function poidsTirage(passages: number, depuis: number, ecart: number, aucuneEligible: boolean): number {
  const eligible = passages === 0 || depuis >= ecart;
  if (eligible && passages > 0) return 3 + Math.min(depuis - ecart, 8) * 0.25;
  if (eligible) return 2;
  return aucuneEligible ? 1 / (1 + Math.max(0, ecart - depuis)) : 0;
}

/**
 * Une rubrique déjà vue redevient éligible après espacement[passages] courses ;
 * un rappel dû passe avant une rubrique neuve ; on préfère une rubrique liée (écho)
 * à la précédente, d'une autre famille ; jamais deux fois de suite la même (sauf si c'est la seule candidate).
 * Déterministe pour un historique donné ; avec « aleatoire », tirage pondéré qui respecte le même espacement.
 */
export function choisirTheme(cfg: Config, h: Historique, options: string | OptionsTheme = ''): Choix {
  const o: OptionsTheme = typeof options === 'string' ? { force: options } : options;
  const n = h.courses.length;
  const passages = new Map<string, number>(), dernier = new Map<string, number>();
  h.courses.forEach((c, i) => { passages.set(c.theme_id, (passages.get(c.theme_id) ?? 0) + 1); dernier.set(c.theme_id, i); });
  const d = derniere(h);
  const prec = d ? themeParId(cfg, d.theme_id) : undefined;
  const construire = (t: Theme, raison: string): Choix => {
    const p = (passages.get(t.id) ?? 0) + 1;
    return { theme: t, passage: p, raison, concepts: conceptsDuPassage(t, p), question: t.questions[(p - 1) % t.questions.length] };
  };
  if (o.force) {
    const t = themeParId(cfg, o.force);
    if (!t) throw new Error(`Thème inconnu : « ${o.force} ».`);
    return construire(t, 'thème imposé');
  }
  const esp = cfg.espacement_courses;
  const ecart = (id: string) => {
    const p = passages.get(id) ?? 0;
    if (p === 0) return 0;
    return p >= esp.length ? esp[esp.length - 1] : esp[p];
  };
  const voulus = new Set(o.pool ?? []);
  let candidats = cfg.themes.filter((t) => voulus.size === 0 || voulus.has(t.id));
  if (!candidats.length) throw new Error('Aucune rubrique sélectionnée n’existe dans le profil.');
  if (candidats.length > 1 && prec) candidats = candidats.filter((t) => t.id !== prec.id);
  const depuisDe = (t: Theme) => dernier.has(t.id) ? n - (dernier.get(t.id) as number) : n + 1000;
  const eligibleT = (t: Theme) => { const p = passages.get(t.id) ?? 0; return p === 0 || depuisDe(t) >= ecart(t.id); };

  if (o.aleatoire) {
    const aucune = !candidats.some(eligibleT);
    const poids = candidats.map((t) => {
      let w = poidsTirage(passages.get(t.id) ?? 0, depuisDe(t), ecart(t.id), aucune);
      if (prec && w > 0) { if (lies(prec, t)) w *= 1.5; if (t.famille === prec.famille) w *= 0.6; }
      return w;
    });
    const somme = poids.reduce((a, b) => a + b, 0);
    let x = (o.rng ?? Math.random)() * somme, i = 0;
    while (i < candidats.length - 1 && (x -= poids[i]) >= 0) i++;
    while (poids[i] === 0 && i > 0) i--; // garde-fou numérique : jamais une rubrique de poids nul
    const t = candidats[i], p = passages.get(t.id) ?? 0;
    const r = p === 0 ? 'nouvelle rubrique' : eligibleT(t) ? `rappel espacé (passage ${p + 1}, ${depuisDe(t)} courses après le précédent)` : 'aucune rubrique éligible : la moins en retard';
    return construire(t, `tirage aléatoire pondéré : ${r}`);
  }

  let meilleur: Theme | undefined, meilleurScore = -(2 ** 30) * 100, raison = '';
  candidats.forEach((t) => {
    const i = cfg.themes.indexOf(t);
    const p = passages.get(t.id) ?? 0;
    const depuis = depuisDe(t);
    const eligible = eligibleT(t);
    let score: number, r: string;
    if (eligible && p > 0) { score = 1000 + (depuis - ecart(t.id)); r = `rappel espacé (passage ${p + 1}, ${depuis} courses après le précédent)`; }
    else if (eligible) { score = 800; r = 'nouveau thème'; }
    else { score = -1000 + (depuis - ecart(t.id)); r = 'aucun thème éligible : le moins en retard'; }
    if (prec) {
      if (lies(prec, t)) { score += 60; r += ', en écho au thème précédent'; }
      if (t.famille === prec.famille) score -= 40;
    }
    score = score * 100 - i; // départage stable par l'ordre du profil
    if (score > meilleurScore) { meilleurScore = score; meilleur = t; raison = r; }
  });
  if (!meilleur) throw new Error('Aucun thème disponible.');
  return construire(meilleur, raison);
}

/** Trois concepts, décalés à chaque passage quand le thème en compte plus de trois. */
export function conceptsDuPassage(t: Theme, passage: number): Concept[] {
  const n = t.concepts.length;
  if (n <= 3) return t.concepts;
  return [0, 1, 2].map((k) => t.concepts[(passage - 1 + k) % n]);
}
