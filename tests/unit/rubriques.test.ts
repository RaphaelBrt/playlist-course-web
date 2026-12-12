import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { analyser, DUREE_DEFAUT, normaliserDuree, parametresCourse, type Config } from '../../src/logic/config';
import { cacheVide } from '../../src/logic/catalogue';
import { creer, preparer } from '../../src/logic/course';
import { pasGraduation, texte } from '../../src/logic/fiche';
import { mulberry32 } from '../../src/logic/hasard';
import { type Course, type Historique, historiqueVide } from '../../src/logic/historique';
import { migrerHistorique } from '../../src/logic/migration';
import { normaliser } from '../../src/logic/texte';
import { Client } from '../../src/logic/spotify';
import { choisirTheme } from '../../src/logic/theme';
import { fauxSpotify, fetchFaux } from '../fake/fauxSpotify';

const brutInterets = () => JSON.parse(readFileSync('public/interets.json', 'utf8'));
const brutRubriques = () => JSON.parse(readFileSync('public/rubriques.json', 'utf8'));
const cfg = (): Config => analyser(brutInterets(), brutRubriques());
const cours = (numero: number, theme_id: string, extra: Partial<Course> = {}): Course => ({
  numero, date: '2026-11-01T08:00:00.000Z', theme_id, theme_titre: theme_id, paradoxe: 'p', passage: 1,
  concepts: ['a', 'b', 'c'], definitions: ['da', 'db', 'dc'], question: 'q', playlist_id: 'x' + numero, playlist_url: '',
  duree_ms: 3600000, elements: [], motif: null, ...extra,
});

describe('Rubriques publiées', () => {
  const R = brutRubriques();
  it('de 25 à 60 rubriques en familles, problématique en question, 3 à 6 mots-clés, identifiants uniques', () => {
    expect(R.rubriques.length).toBeGreaterThanOrEqual(25);
    expect(R.rubriques.length).toBeLessThanOrEqual(60);
    expect(R.familles.length).toBeGreaterThanOrEqual(7);
    expect(R.rubriques.length).toBe(49);
    const ids = new Set<string>();
    for (const r of R.rubriques) {
      expect(ids.has(r.id)).toBe(false); ids.add(r.id);
      expect(R.familles.some((f: any) => f.id === r.famille)).toBe(true);
      expect(r.problematique.trim().endsWith('?')).toBe(true);
      expect(r.mots_cles.length).toBeGreaterThanOrEqual(3);
      expect(r.mots_cles.length).toBeLessThanOrEqual(6);
      for (const e of r.echos ?? []) expect(R.rubriques.some((x: any) => x.id === e)).toBe(true);
    }
  });
  it('1.2 : famille « Puissance aérospatiale », 7 rubriques complémentaires, aucun identifiant 1.1 supprimé ni déplacé de famille', () => {
    const ids1_1 = ["dissuasion", "dilemme_securite", "friction", "systeme_ennemi", "doctrine_russe", "robotisation", "puissance_aerienne", "guerre_zone_grise", "commandement", "exponentielle", "dual_use", "espace", "revolution_ia", "quantique", "cyber", "alignement_ia", "memoire_oubli", "mesure_cible", "biais_cognitifs", "guerre_cognitive", "emergence_complexite", "climat", "territoire", "chine", "ukraine", "europe_defense", "moyen_orient", "multipolarite", "technique_autonome", "montee_extremes", "liberte_securite", "guerre_juste", "roseau_pensant", "dystopies", "litterature_guerre", "effet_rebond", "defense_economie", "finance_risque", "democratie_erosion", "droit_international", "chanson_memoire", "musique_performance"];
    const ids = R.rubriques.map((r: any) => r.id);
    for (const id of ids1_1) expect(ids).toContain(id); // compatibilité localStorage : aucun identifiant perdu
    const fam = R.familles.find((f: any) => f.id === 'aerospatial');
    expect(fam.libelle).toBe('Puissance aérospatiale');
    const nouvelles = R.rubriques.filter((r: any) => r.famille === 'aerospatial');
    expect(nouvelles.map((r: any) => r.id).sort()).toEqual(['aero_c2_m2mc', 'aero_cycle_activite', 'aero_doctrine', 'aero_drones_masse', 'aero_espace_operations', 'aero_haute_intensite', 'aero_iamd']);
    for (const r of nouvelles) { expect(ids1_1).not.toContain(r.id); expect(r.notions.length).toBeGreaterThanOrEqual(3); expect(r.questions.length).toBeGreaterThanOrEqual(2); }
    expect(R.rubriques.filter((r: any) => r.famille !== 'aerospatial').map((r: any) => r.id)).toEqual(ids1_1); // ordre et familles d'origine intacts
    const c = cfg();
    expect(c.familles!.map((f) => f.id)).toContain('aerospatial');
    expect(c.themes.filter((t) => t.famille === 'aerospatial').length).toBe(7);
    // le thème aléatoire peut tomber sur la nouvelle famille et reste déterministe pour une graine donnée
    const toutes = c.themes.filter((t) => t.famille === 'aerospatial').map((t) => t.id);
    const tires = new Set<string>();
    for (let i = 1; i <= 400; i++) { tires.add(choisirTheme(c, historiqueVide(), { pool: toutes, aleatoire: true, rng: mulberry32(i) }).theme.id); }
    expect([...tires].sort()).toEqual(toutes.sort());
  });
  it('contient les rubriques citées par Raphaël', () => {
    const ids = R.rubriques.map((r: any) => r.id);
    for (const id of ['dissuasion', 'quantique', 'robotisation', 'doctrine_russe', 'revolution_ia']) expect(ids).toContain(id);
  });
  it('construit des thèmes complets : 3 concepts au moins, une question, mots-clés par bloc, musique des fiches conservée', () => {
    const c = cfg();
    expect(c.themes.length).toBe(R.rubriques.length);
    for (const t of c.themes) {
      expect(t.concepts.length).toBeGreaterThanOrEqual(3);
      expect(t.questions.length).toBeGreaterThanOrEqual(1);
      for (const b of c.structure.blocs_parles) { expect(t.mots_cles[b.id].length).toBeGreaterThanOrEqual(3); expect(t.mots_cles[b.id].length).toBeLessThanOrEqual(8); }
    }
    expect(c.themes.find((t) => t.id === 'dissuasion')!.musique.length).toBeGreaterThanOrEqual(2); // fiche Mélomane de même id
  });
  it('confidentialité : aucune mention interne, aucun titre de note (si un clone du vault est fourni par VAULT_RO)', () => {
    const brut = readFileSync('public/rubriques.json', 'utf8');
    for (const mot of ['BA 105', 'BA105', 'Intradef', 'Évreux', 'Evreux', 'Satevis', 'second cerveau', 'vault', 'ma thèse', 'mon mémoire', 'SNT', 'Sigma2', 'EMAAE', 'été 2027', 'bureau emploi', 'carrière', 'Briant', 'Raphaël', 'colonel', 'commandant de base']) expect(brut.toLowerCase()).not.toContain(mot.toLowerCase());
    const vault = process.env.VAULT_RO;
    if (vault && existsSync(vault)) {
      const racine = join(vault, '3_RESSOURCES', '31_Notes permanentes');
      const titres: string[] = [];
      for (const d of readdirSync(racine)) for (const f of readdirSync(join(racine, d))) titres.push(normaliser(f.replace(/\.md$/, '')));
      const texteNorm = normaliser(brut);
      // Exceptions assumées : notes dont le titre est le nom public d'une doctrine ou d'un livre, utile comme mot-clé de recherche.
      const publics = new Set(['auftragstaktik', 'pascal pensees']);
      const fuites = titres.filter((t) => t.length > 12 && !publics.has(t) && texteNorm.includes(t));
      expect(fuites).toEqual([]);
    }
  });
});

describe('Canevas proportionnel à la durée', () => {
  it('pas de 5 min entre 20 et 120, 60 par défaut', () => {
    expect(normaliserDuree(7)).toBe(20); expect(normaliserDuree(200)).toBe(120); expect(normaliserDuree(47)).toBe(45);
    expect(normaliserDuree('abc')).toBe(DUREE_DEFAUT); expect(normaliserDuree(62.4)).toBe(60);
  });
  it('à 60 min : exactement le canevas d’origine (6 min d’échauffement, 42 min de parole, 3 blocs, ± 3 min)', () => {
    const p = parametresCourse(cfg(), 60);
    expect([p.cible_min, p.tolerance_min, p.echauffement_min, p.parole_max_min, p.retour_calme_min, p.blocs.length]).toEqual([60, 3, 6, 42, 3, 3]);
    expect(p.blocs.map((b) => [b.duree_min_min, b.duree_max_min])).toEqual([[3, 25], [3, 25], [3, 20]]);
    expect(p.blocs.map((b) => [b.fraicheur_jours, b.fraicheur_repli_jours])).toEqual([[30, 90], [0, 0], [0, 0]]);
    expect(p.morceau_max_min).toBe(9);
  });
  it('proportions, tolérance d’environ 5 % et fraîcheur inchangée de 20 à 120 min', () => {
    const c = cfg();
    let prec = 0;
    for (let d = 20; d <= 120; d += 5) {
      const p = parametresCourse(c, d);
      expect(p.tolerance_min / d).toBeGreaterThan(0.025); expect(p.tolerance_min / d).toBeLessThanOrEqual(0.0501);
      expect(p.echauffement_min).toBeGreaterThanOrEqual(prec); prec = p.echauffement_min; // monotone
      expect(p.blocs.length).toBe(d < 30 ? 2 : 3);
      expect(p.blocs[0].fraicheur_jours).toBe(30); expect(p.blocs[0].fraicheur_repli_jours).toBe(90);
      expect(p.parole_max_min).toBeLessThan(d); expect(p.morceau_max_min).toBe(9);
    }
    expect(parametresCourse(c, 120).parole_max_min).toBe(84);
    expect(parametresCourse(c, 30).blocs[0].duree_max_min).toBe(13);
  });
  it('graduations de la frise : au plus 5 repères', () => {
    for (const m of [21, 32, 47, 63, 95, 126]) expect(Math.floor(m / pasGraduation(m)) + 1).toBeLessThanOrEqual(5);
    expect(pasGraduation(63)).toBe(15);
  });
});

describe('Courses de 20, 45, 60, 90 et 120 min contre le faux Spotify', () => {
  for (const duree of [20, 45, 60, 90, 120]) {
    it(`${duree} min : durée relue dans la fenêtre, canevas respecté, 3 courses`, async () => {
      const c = cfg(), now = new Date('2026-11-14T08:00:00Z');
      const f = fauxSpotify(c, now);
      const api = new Client({ jeton: async () => 'jeton-test', invalider() {} }, 'FR', fetchFaux(f) as any);
      const h = historiqueVide(), cache = cacheVide();
      const pc = parametresCourse(c, duree);
      for (let i = 0; i < 3; i++) {
        const prep = await preparer(c, h, api, cache, now, { duree_min: duree, aleatoire: i === 1, rng: mulberry32(i + 7) });
        const { donnees, course } = await creer(c, h, api, prep);
        expect(donnees.problemes).toEqual([]);
        const total = donnees.total_ms / 60000;
        expect(Math.abs(total - duree)).toBeLessThanOrEqual(pc.tolerance_min);
        expect(course.duree_cible_min).toBe(duree);
        const els = prep.plan.elements;
        expect(els[0].bloc).toBe('echauffement'); expect(els.at(-1)!.bloc).toBe('retour_au_calme');
        expect(els.filter((e) => e.type === 'episode').reduce((a, e) => a + e.duree_ms, 0)).toBeLessThanOrEqual(pc.parole_max_min * 60000);
        expect(els.filter((e) => e.type === 'track').every((e) => e.duree_ms <= 9 * 60000)).toBe(true);
        expect(new Set(els.map((e) => e.uri)).size).toBe(els.length);
        if (i > 0) expect(els[0].uri).toBe(h.courses[i - 1].motif!.uri); // écho musical conservé
        expect(prep.rappels.length).toBe(Math.min(i, 1) + (i >= 3 ? 1 : 0));
      }
      // Recherche limitée à 10 résultats, marché FR.
      const recherches = f.urls.filter((u) => u.includes('/v1/search'));
      expect(recherches.length).toBeGreaterThan(0);
      for (const u of recherches) { const q = new URL(u).searchParams; expect(Number(q.get('limit'))).toBeLessThanOrEqual(10); expect(q.get('market')).toBe('FR'); }
    });
  }
  it('la fiche texte mentionne la problématique et la durée choisie', async () => {
    const c = cfg(), now = new Date('2026-11-14T08:00:00Z'), f = fauxSpotify(c, now);
    const api = new Client({ jeton: async () => 'jeton-test', invalider() {} }, 'FR', fetchFaux(f) as any);
    const prep = await preparer(c, historiqueVide(), api, cacheVide(), now, { duree_min: 45 });
    const t = texte(prep);
    expect(t).toContain('## Problématique'); expect(t).toContain('Durée choisie : 45 min (± 2 min)');
  });
});

describe('Choix des rubriques et thème aléatoire', () => {
  const histoire = (c: Config, spec: [string, number][]): Historique => { // [id, numéro de course]
    const h = historiqueVide(); let n = 0;
    for (const [id, k] of spec) { while (n < k - 1) { n++; h.courses.push(cours(n, '__autre__')); } n++; h.courses.push(cours(n, id)); }
    return h;
  };
  it('jamais deux fois la même rubrique de suite, jamais une rubrique pas encore due tant qu’une autre est éligible (2000 tirages)', () => {
    const c = cfg();
    // dissuasion vue il y a 2 courses (due après 4), cyber vue il y a 5 (due), dernière : friction
    const h = histoire(c, [['cyber', 1], ['dissuasion', 4], ['friction', 6]]);
    const comptes = new Map<string, number>();
    const r = mulberry32(2026);
    for (let i = 0; i < 2000; i++) {
      const ch = choisirTheme(c, h, { aleatoire: true, rng: r });
      comptes.set(ch.theme.id, (comptes.get(ch.theme.id) ?? 0) + 1);
      expect(ch.raison).toContain('tirage aléatoire pondéré');
    }
    expect(comptes.has('friction')).toBe(false);     // précédente
    expect(comptes.has('dissuasion')).toBe(false);   // pas encore due (vue il y a 3 courses, retour à 4)
    expect(comptes.get('cyber')!).toBeGreaterThan(2000 / c.themes.length * 1.2); // rappel dû : plus probable qu'une rubrique neuve
    expect(comptes.size).toBeGreaterThan(30);        // large couverture
  });
  it('tirage reproductible avec le même générateur, différent avec un autre', () => {
    const c = cfg(), h = historiqueVide();
    const a = Array.from({ length: 20 }, (_, i) => choisirTheme(c, h, { aleatoire: true, rng: mulberry32(i) }).theme.id);
    const b = Array.from({ length: 20 }, (_, i) => choisirTheme(c, h, { aleatoire: true, rng: mulberry32(i) }).theme.id);
    expect(a).toEqual(b);
    expect(new Set(a).size).toBeGreaterThan(5);
  });
  it('sélection multiple : le tirage et la rotation restent dans les rubriques cochées', () => {
    const c = cfg(), pool = ['dissuasion', 'quantique', 'robotisation'];
    const r = mulberry32(5);
    for (let i = 0; i < 300; i++) expect(pool).toContain(choisirTheme(c, historiqueVide(), { pool, aleatoire: true, rng: r }).theme.id);
    const h = historiqueVide(); const vus: string[] = [];
    for (let i = 0; i < 12; i++) { const ch = choisirTheme(c, h, { pool }); vus.push(ch.theme.id); h.courses.push(cours(i + 1, ch.theme.id)); }
    for (const id of vus) expect(pool).toContain(id);
    for (let i = 1; i < vus.length; i++) expect(vus[i]).not.toBe(vus[i - 1]);
    expect(new Set(vus).size).toBe(3);
  });
  it('une seule rubrique cochée : elle est reprise même si elle vient d’être faite ; identifiant inconnu : erreur claire', () => {
    const c = cfg(), h = histoire(c, [['quantique', 1]]);
    expect(choisirTheme(c, h, { pool: ['quantique'] }).theme.id).toBe('quantique');
    expect(choisirTheme(c, h, { pool: ['quantique'], aleatoire: true, rng: mulberry32(1) }).theme.id).toBe('quantique');
    expect(() => choisirTheme(c, h, { force: 'nexiste-pas' })).toThrow(/inconnu/);
    expect(() => choisirTheme(c, h, { pool: ['nexiste-pas'] })).toThrow(/Aucune rubrique/);
    expect(choisirTheme(c, h, 'cyber').theme.id).toBe('cyber'); // ancienne signature conservée
  });
  it('rotation automatique sur 80 courses : retours à 4, 8 puis 16 courses respectés', () => {
    const c = cfg(), h = historiqueVide();
    const dernierePosition = new Map<string, number[]>();
    for (let i = 0; i < 80; i++) {
      const ch = choisirTheme(c, h);
      (dernierePosition.get(ch.theme.id) ?? dernierePosition.set(ch.theme.id, []).get(ch.theme.id)!).push(i);
      h.courses.push(cours(i + 1, ch.theme.id));
    }
    const esp = [0, 4, 8, 16];
    for (const pos of dernierePosition.values()) for (let k = 1; k < pos.length; k++) expect(pos[k] - pos[k - 1]).toBeGreaterThanOrEqual(esp[Math.min(k, 3)]);
  });
});

describe('Migration de l’historique 1.0 vers les rubriques', () => {
  const anciens = ['dissuasion', 'dilemme_securite', 'friction', 'systeme_ennemi', 'montee_extremes', 'technique_autonome', 'effet_rebond', 'mesure_cible', 'exponentielle', 'dual_use', 'liberte_securite', 'territoire', 'memoire_oubli', 'roseau_pensant', 'espace'];
  const v1 = (): Historique => ({ courses: anciens.map((id, i) => cours(i + 1, id, {
    theme_titre: 'Titre d’origine ' + id, concepts: ['x' + i, 'y', 'z'], definitions: ['dx', 'dy', 'dz'],
    elements: [{ uri: `spotify:track:t${i}`, type: 'track', nom: 'n', auteur: 'a', duree_ms: 200000 }, { uri: `spotify:episode:e${i}`, type: 'episode', nom: 'ep', auteur: 'sh', duree_ms: 900000 }],
    motif: { uri: `spotify:track:t${i}`, type: 'track', nom: 'n', auteur: 'a', duree_ms: 200000 } })) });
  it('les 15 anciens thèmes correspondent à des rubriques ; rien n’est perdu ; champs 1.1 ajoutés ; entrée intacte', () => {
    const c = cfg(), h = v1(), avant = JSON.stringify(h);
    const { historique, rapport } = migrerHistorique(h, c);
    expect(JSON.stringify(h)).toBe(avant);
    expect(rapport).toMatchObject({ courses: 15, inconnues: [] });
    expect(historique.courses.length).toBe(15);
    historique.courses.forEach((m, i) => {
      const o = h.courses[i];
      expect(c.themes.some((t) => t.id === m.theme_id)).toBe(true);
      expect(m.theme_titre).toBe(o.theme_titre); expect(m.concepts).toEqual(o.concepts); expect(m.definitions).toEqual(o.definitions);
      expect(m.elements).toEqual(o.elements); expect(m.motif).toEqual(o.motif); expect(m.playlist_id).toBe(o.playlist_id); expect(m.numero).toBe(o.numero);
      expect(m.duree_cible_min).toBe(60); expect(m.mode).toBe('auto');
    });
    const deuxFois = migrerHistorique(historique, c);
    expect(deuxFois.historique).toEqual(historique); expect(deuxFois.rapport.completees).toBe(0);
  });
  it('l’espacement continue de compter les anciens passages (pas de rubrique rejouée trop tôt)', () => {
    const c = cfg(), { historique } = migrerHistorique(v1(), c);
    const ch = choisirTheme(c, historique);
    expect(anciens.slice(-3)).not.toContain(ch.theme.id); // pas les dernières
    for (let i = 0; i < 40; i++) expect(choisirTheme(c, historique, { aleatoire: true, rng: mulberry32(i) }).theme.id).not.toBe(historique.courses.at(-1)!.theme_id);
  });
  it('renommage via anciens_ids ; identifiants sans rubrique conservés tels quels', () => {
    const r = brutRubriques();
    r.rubriques.find((x: any) => x.id === 'dissuasion').anciens_ids = ['dissuasion_v0'];
    const c = analyser(brutInterets(), r);
    const h: Historique = { courses: [cours(1, 'dissuasion_v0'), cours(2, 'theme-importe-du-programme-go')] };
    const { historique, rapport } = migrerHistorique(h, c);
    expect(historique.courses[0]).toMatchObject({ theme_id: 'dissuasion', ancien_theme_id: 'dissuasion_v0' });
    expect(historique.courses[1].theme_id).toBe('theme-importe-du-programme-go');
    expect(rapport).toMatchObject({ renommees: 1, inconnues: ['theme-importe-du-programme-go'] });
    // un historique avec un thème inconnu ne bloque ni le choix automatique ni le tirage
    expect(() => choisirTheme(c, historique)).not.toThrow();
  });
});
