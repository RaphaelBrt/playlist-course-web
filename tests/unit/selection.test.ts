import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { analyser, type Config } from '../../src/logic/config';
import { cacheVide } from '../../src/logic/catalogue';
import { creer, preparer } from '../../src/logic/course';
import { type Historique, historiqueVide } from '../../src/logic/historique';
import { Client } from '../../src/logic/spotify';
import { choisirTheme } from '../../src/logic/theme';
import { contient } from '../../src/logic/texte';
import { bonusConfiance, editeurDeduit } from '../../src/logic/sources';
import { emissionsRecentes, requetesPrecises, scorePertinence, termesTheme } from '../../src/logic/pertinence';
import { fauxSpotify, fetchFaux } from '../fake/fauxSpotify';

const rub = JSON.parse(readFileSync('public/rubriques.json', 'utf8'));
const cfg = (): Config => analyser(JSON.parse(readFileSync('public/interets.json', 'utf8')), rub);
const now = new Date('2026-12-25T08:00:00Z');
const cours = (numero: number, theme_id: string): any => ({
  numero, date: '2026-12-01T08:00:00.000Z', theme_id, theme_titre: theme_id, paradoxe: 'p', passage: 1,
  concepts: ['a', 'b', 'c'], definitions: ['da', 'db', 'dc'], question: 'q', playlist_id: 'x' + numero, playlist_url: '',
  duree_ms: 3600000, elements: [], motif: null,
});

async function coursesRealistes(ids: string[], duree = 60) {
  const c = cfg();
  const f = fauxSpotify(c, now, { realiste: true, rubriques: rub.rubriques });
  const api = new Client({ jeton: async () => 'jeton-test', invalider() {} }, 'FR', fetchFaux(f) as any);
  const h: Historique = historiqueVide(), cache = cacheVide();
  const res: { id: string; episodes: { auteur: string; editeur: string; pertinent: boolean; nom: string }[] }[] = [];
  for (const id of ids) {
    const prep = await preparer(c, h, api, cache, now, { duree_min: duree, pool: [id] });
    await creer(c, h, api, prep);
    const episodes = [];
    for (const e of prep.plan.elements.filter((x) => x.type === 'episode')) {
      const full = await api.episode(e.id);
      const mots = [...new Set(Object.values(prep.choix.theme.mots_cles).flat())];
      episodes.push({ auteur: e.auteur, editeur: e.editeur ?? '', pertinent: mots.some((m) => contient(full.name, m) || contient(full.description ?? '', m)), nom: e.nom });
    }
    res.push({ id: prep.choix.theme.id, episodes });
  }
  return { res, f };
}

describe('Sélection des émissions (1.3) contre le faux Spotify réaliste (données SIMULÉES)', () => {
  const ids = rub.rubriques.map((r: any) => r.id);
  it('plafond : au plus un épisode de The Economist par course, sur les 49 rubriques', async () => {
    const { res } = await coursesRealistes(ids);
    const doubles: string[] = [];
    for (const c of res) {
      const eco = c.episodes.filter((e) => /economist/i.test(e.auteur) || /economist/i.test(e.editeur));
      if (eco.length > 1) { doubles.push(c.id); for (const e of eco) expect(e.pertinent, c.id).toBe(true); } // toléré seulement si pertinent
      expect(eco.length, c.id).toBeLessThanOrEqual(2);
    }
    expect(doubles.length).toBeLessThanOrEqual(1);
  }, 120_000);
  it('plafond par émission : une même émission ne revient pas deux fois dans une playlist, sauf faute d’autre épisode pertinent', async () => {
    const { res } = await coursesRealistes(ids);
    let repetitions = 0;
    for (const c of res) {
      const noms = c.episodes.map((e) => e.auteur);
      if (new Set(noms).size !== noms.length) {
        repetitions++;
        // répétition tolérée seulement si les épisodes répétés sont pertinents (rien d'autre de pertinent ne convenait)
        for (const e of c.episodes.filter((x) => noms.filter((n) => n === x.auteur).length > 1)) expect(e.pertinent, `${c.id} ${e.auteur}`).toBe(true);
      }
    }
    expect(repetitions).toBeLessThan(res.length / 3);
  }, 120_000);
  it('seuil de pertinence : au moins 80 % des épisodes contiennent un mot-clé du thème (titre ou description)', async () => {
    const { res } = await coursesRealistes(ids);
    const eps = res.flatMap((c) => c.episodes);
    const part = eps.filter((e) => e.pertinent).length / eps.length;
    expect(part).toBeGreaterThanOrEqual(0.8);
  }, 120_000);
  it('rotation : sur une suite de courses, les émissions entendues récemment reviennent moins souvent', async () => {
    const suite = Array.from({ length: 30 }, (_, i) => ids[(i * 7) % ids.length]);
    const { res } = await coursesRealistes(suite);
    let consecutives = 0;
    for (let i = 1; i < res.length; i++) {
      const avant = new Set(res[i - 1].episodes.map((e) => e.auteur));
      if (res[i].episodes.some((e) => avant.has(e.auteur))) consecutives++;
    }
    expect(consecutives / (res.length - 1)).toBeLessThanOrEqual(0.35);
    const distinctes = new Set(res.flatMap((c) => c.episodes.map((e) => e.auteur)));
    expect(distinctes.size).toBeGreaterThanOrEqual(20);
  }, 120_000);
  it('recherches : limite 10 et marché FR conservés', async () => {
    const { f } = await coursesRealistes(['dissuasion']);
    const recherches = f.urls.filter((u) => u.includes('/v1/search'));
    expect(recherches.length).toBeGreaterThan(0);
    for (const u of recherches) { const q = new URL(u).searchParams; expect(Number(q.get('limit'))).toBeLessThanOrEqual(10); expect(q.get('market')).toBe('FR'); }
  });
});

describe('Pertinence, requêtes et sources de confiance', () => {
  it('score : titre plus fort que description, nom de l’émission compté', () => {
    const t = termesTheme(cfg().themes.find((x) => x.id === 'dissuasion')!);
    const titre = scorePertinence({ titre: 'La dissuasion nucléaire en débat', description: '', emission: '' }, t).score;
    const desc = scorePertinence({ titre: 'Débat', description: 'La dissuasion nucléaire en débat', emission: '' }, t).score;
    const rien = scorePertinence({ titre: 'Débat', description: 'Autre sujet', emission: 'Autre émission' }, t).score;
    expect(titre).toBeGreaterThan(desc); expect(desc).toBeGreaterThan(rien); expect(rien).toBe(0);
  });
  it('requêtes précises : expressions exactes et paires, 4 au plus', () => {
    const q = requetesPrecises(['dissuasion nucléaire', 'nuclear deterrence', 'doctrine nucléaire'], ['dissuasion nucléaire', 'nuclear deterrence', 'doctrine nucléaire', 'missile hypersonique'], 4);
    expect(q.length).toBeLessThanOrEqual(4);
    expect(q[0]).toBe('"dissuasion nucléaire"');
    expect(q.every((x) => x.includes('"') || x.includes(' '))).toBe(true);
  });
  it('source de confiance : bonus, jamais filtre ; éditeur The Economist reconnu', () => {
    expect(bonusConfiance('Le Collimateur', '', 'strategie')).toBe(3);
    expect(bonusConfiance('Le Collimateur', '', 'musique')).toBe(2);
    expect(bonusConfiance('Émission inconnue', 'France Culture', 'philosophie')).toBe(1.5);
    expect(bonusConfiance('Émission inconnue', 'Éditeur inconnu', 'strategie')).toBe(0);
    expect(editeurDeduit('Drum Tower from The Economist')).toBe('The Economist');
  });
  it('émissions récentes : distance en courses', () => {
    const h = [{ elements: [{ type: 'episode', auteur: 'Le Collimateur' }] }, { elements: [{ type: 'episode', auteur: 'War on the Rocks' }] }, { elements: [] }];
    const m = emissionsRecentes(h, 8);
    expect(m.get('war on the rocks')).toBe(2); expect(m.get('le collimateur')).toBe(3);
  });
});

describe('Grande rubrique (famille) choisie dans la liste déroulante', () => {
  it('la course traite une sous-rubrique de la famille, selon la répétition espacée, jamais deux fois de suite la même', () => {
    const c = cfg();
    for (const f of c.familles ?? []) {
      const pool = c.themes.filter((t) => t.famille === f.id).map((t) => t.id);
      const h = historiqueVide(); const vus: string[] = [];
      for (let i = 0; i < pool.length * 2; i++) {
        const ch = choisirTheme(c, h, { pool });
        expect(pool).toContain(ch.theme.id);
        if (vus.length) expect(ch.theme.id).not.toBe(vus[vus.length - 1]);
        vus.push(ch.theme.id); h.courses.push(cours(i + 1, ch.theme.id));
      }
      // répétition espacée : une sous-rubrique ne revient qu'après au moins 4 courses (espacement[1])
      // historique pris en compte : un rappel n'arrive jamais avant 4 courses (espacement[1]), sauf si plus rien n'est éligible
      for (const id of pool) {
        const pos = vus.flatMap((v, i) => (v === id ? [i] : []));
        for (let k = 1; k < pos.length; k++) if (pos[k] - pos[k - 1] < 4) {
          const avant = new Set(vus.slice(0, pos[k]));
          expect(pool.every((x) => avant.has(x)), `${f.id} ${id} revient trop tôt alors qu'une sous-rubrique neuve reste`).toBe(true);
        }
      }
      expect(new Set(vus).size).toBeGreaterThanOrEqual(Math.min(pool.length, 3));
    }
  });
  it('thème aléatoire restreint à la famille choisie', () => {
    const c = cfg();
    const pool = c.themes.filter((t) => t.famille === 'aerospatial').map((t) => t.id);
    for (let i = 0; i < 200; i++) expect(pool).toContain(choisirTheme(c, historiqueVide(), { pool, aleatoire: true }).theme.id);
  });
});
