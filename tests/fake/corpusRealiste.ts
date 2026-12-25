// Corpus SIMULÉ mais réaliste pour mesurer la sélection des émissions (avant / après).
// Il reproduit trois traits de la recherche Spotify réelle :
//  1. les résultats sont classés par popularité, donc les grandes émissions généralistes
//     (The Economist en tête) remontent dès qu'un mot de la requête apparaît dans leur description ;
//  2. la recherche d'épisodes ne renvoie pas l'émission (GET /episodes/{id} la donne, avec l'éditeur) ;
//  3. les émissions quotidiennes d'actualité publient beaucoup d'épisodes récents.
// Les titres d'épisodes sont SIMULÉS ; les noms d'émissions et d'éditeurs sont des noms publics.
import { mulberry32 } from '../../src/logic/hasard';
import { normaliser } from '../../src/logic/texte';

export interface EmissionCorpus {
  nom: string; editeur: string; langue: 'fr' | 'en'; popularite: number;
  cadence_jours: number; duree_min: [number, number];
  profil: 'generaliste' | 'specialiste' | 'science' | 'idees' | 'culture' | 'musique';
  sujets: string[]; // identifiants de rubriques couvertes (spécialistes)
  description: string;
}

const G = (nom: string, editeur: string, langue: 'fr' | 'en', popularite: number, cadence_jours: number, duree: [number, number], profil: EmissionCorpus['profil'] = 'generaliste'): EmissionCorpus =>
  ({ nom, editeur, langue, popularite, cadence_jours, duree_min: duree, profil, sujets: [], description: '' });
const S = (nom: string, editeur: string, langue: 'fr' | 'en', popularite: number, cadence_jours: number, duree: [number, number], profil: EmissionCorpus['profil'], sujets: string[], description = ''): EmissionCorpus =>
  ({ nom, editeur, langue, popularite, cadence_jours, duree_min: duree, profil, sujets, description });

export const EMISSIONS: EmissionCorpus[] = [
  // Généralistes très populaires : actualité quotidienne ou hebdomadaire, tous sujets.
  G('The Intelligence from The Economist', 'The Economist', 'en', 100, 1, [6, 24]),
  G('The Weekend Intelligence from The Economist', 'The Economist', 'en', 88, 7, [6, 24]),
  G('The Economist Asks', 'The Economist', 'en', 70, 7, [6, 24]),
  G('Babbage from The Economist', 'The Economist', 'en', 72, 7, [6, 24], 'science'),
  G('Checks and Balance from The Economist', 'The Economist', 'en', 66, 7, [6, 24]),
  G('Drum Tower from The Economist', 'The Economist', 'en', 64, 7, [6, 24]),
  G('The Daily', 'The New York Times', 'en', 96, 1, [6, 24]),
  G('Global News Podcast', 'BBC World Service', 'en', 90, 1, [6, 24]),
  G('Les Matins de France Culture', 'France Culture', 'fr', 74, 1, [6, 24]),
  G('Le 7/9', 'France Inter', 'fr', 70, 1, [6, 24]),
  // Émissions du profil (liste d'émissions de confiance de interets.json).
  S('Les Enjeux internationaux', 'France Culture', 'fr', 55, 7, [6, 24], 'generaliste', ['ukraine', 'chine', 'moyen_orient', 'multipolarite', 'europe_defense', 'territoire', 'droit_international', 'democratie_erosion']),
  S('La Chronique du Grand Continent', 'France Culture', 'fr', 40, 7, [6, 24], 'generaliste', ['europe_defense', 'multipolarite', 'democratie_erosion', 'ukraine']),
  S('Le Collimateur', 'Alexandre Jubelin / Binge Audio', 'fr', 45, 7, [6, 24], 'specialiste', ['dissuasion', 'dilemme_securite', 'doctrine_russe', 'robotisation', 'puissance_aerienne', 'guerre_zone_grise', 'commandement', 'systeme_ennemi', 'friction', 'aero_doctrine', 'aero_haute_intensite', 'aero_iamd', 'aero_c2_m2mc', 'aero_drones_masse', 'aero_cycle_activite', 'defense_economie', 'ukraine']),
  S('War on the Rocks', 'Ryan Evans', 'en', 58, 3, [6, 24], 'specialiste', ['dissuasion', 'dilemme_securite', 'doctrine_russe', 'robotisation', 'puissance_aerienne', 'guerre_zone_grise', 'commandement', 'systeme_ennemi', 'cyber', 'aero_doctrine', 'aero_haute_intensite', 'aero_c2_m2mc', 'aero_drones_masse', 'chine', 'ukraine', 'europe_defense', 'espace']),
  S('Nature Podcast', 'Springer Nature Limited', 'en', 60, 7, [6, 24], 'science', ['quantique', 'climat', 'memoire_oubli', 'revolution_ia']),
  S('Hard Fork', 'The New York Times', 'en', 80, 7, [6, 24], 'science', ['revolution_ia', 'alignement_ia', 'cyber', 'finance_risque']),
  S('Avec philosophie', 'France Culture', 'fr', 42, 5, [6, 24], 'idees', ['technique_autonome', 'montee_extremes', 'liberte_securite', 'guerre_juste', 'roseau_pensant', 'biais_cognitifs']),
  S('La Science CQFD', 'France Culture', 'fr', 44, 5, [6, 24], 'science', ['quantique', 'climat', 'memoire_oubli', 'emergence_complexite', 'musique_performance']),
  S('La Conversation scientifique', 'France Culture', 'fr', 30, 7, [6, 24], 'science', ['quantique', 'revolution_ia', 'climat', 'espace']),
  S('Philosophize This!', 'Stephen West', 'en', 62, 10, [6, 24], 'idees', ['technique_autonome', 'montee_extremes', 'liberte_securite', 'guerre_juste', 'roseau_pensant']),
  S('In Our Time: Philosophy', 'BBC Radio 4', 'en', 50, 30, [6, 24], 'idees', ['technique_autonome', 'guerre_juste', 'roseau_pensant', 'liberte_securite', 'montee_extremes']),
  S('Song Exploder', 'Hrishikesh Hirway', 'en', 68, 14, [6, 24], 'musique', ['chanson_memoire', 'musique_performance']),
  S('La Compagnie des œuvres', 'France Culture', 'fr', 20, 7, [6, 24], 'culture', ['roseau_pensant', 'dystopies', 'litterature_guerre']),
  S('In Our Time: Culture', 'BBC Radio 4', 'en', 46, 30, [6, 24], 'culture', ['roseau_pensant', 'dystopies', 'litterature_guerre', 'chanson_memoire']),
  // Spécialistes hors profil, atteignables seulement par la recherche.
  S('Le Monde selon l\'Ifri', 'Institut français des relations internationales', 'fr', 28, 10, [6, 24], 'specialiste', ['dissuasion', 'chine', 'europe_defense', 'multipolarite', 'moyen_orient', 'ukraine', 'espace', 'defense_economie']),
  S('FRS - Fondation pour la recherche stratégique', 'Fondation pour la Recherche Stratégique', 'fr', 18, 21, [6, 24], 'specialiste', ['dissuasion', 'aero_iamd', 'cyber', 'espace', 'aero_espace_operations']),
  S('Cogs of War', 'War on the Rocks', 'en', 36, 7, [6, 24], 'specialiste', ['robotisation', 'aero_drones_masse', 'systeme_ennemi', 'commandement', 'aero_c2_m2mc']),
  S('ChinaPower', 'CSIS | Center for Strategic and International Studies', 'en', 34, 14, [6, 24], 'specialiste', ['chine', 'multipolarite', 'dual_use']),
  S('The Assessment', 'IISS', 'en', 26, 14, [6, 24], 'specialiste', ['europe_defense', 'dilemme_securite', 'moyen_orient', 'defense_economie']),
  S('Independent Thinking', 'Chatham House', 'en', 38, 7, [6, 24], 'specialiste', ['multipolarite', 'democratie_erosion', 'climat', 'droit_international']),
  S('Brussels Sprouts', 'Center for a New American Security | CNAS', 'en', 24, 7, [6, 24], 'specialiste', ['europe_defense', 'aero_doctrine', 'ukraine']),
  S('Affaires étrangères', 'France Culture', 'fr', 36, 7, [6, 24], 'specialiste', ['moyen_orient', 'chine', 'multipolarite', 'territoire', 'ukraine']),
  S('Cultures monde', 'France Culture', 'fr', 40, 1, [6, 24], 'specialiste', ['territoire', 'moyen_orient', 'multipolarite', 'democratie_erosion', 'guerre_cognitive']),
  S('Géopolitique', 'France Inter', 'fr', 48, 7, [6, 24], 'specialiste', ['ukraine', 'moyen_orient', 'chine', 'territoire', 'europe_defense']),
  S('The Lawfare Podcast', 'The Lawfare Institute', 'en', 44, 2, [6, 24], 'specialiste', ['cyber', 'droit_international', 'liberte_securite', 'alignement_ia', 'guerre_zone_grise']),
  S('Sinica Podcast', 'Kaiser Kuo', 'en', 30, 7, [6, 24], 'specialiste', ['chine']),
  S('Les Chemins de la philosophie', 'France Culture', 'fr', 46, 1, [6, 24], 'idees', ['technique_autonome', 'montee_extremes', 'roseau_pensant', 'liberte_securite', 'mesure_cible']),
  S('La Suite dans les idées', 'France Culture', 'fr', 26, 7, [6, 24], 'idees', ['biais_cognitifs', 'mesure_cible', 'emergence_complexite', 'technique_autonome']),
  S('Philosophy Bites', 'Edmonds and Warburton', 'en', 40, 14, [6, 24], 'idees', ['guerre_juste', 'liberte_securite', 'roseau_pensant', 'montee_extremes']),
  S('À l\'écoute de la science', 'POUR LA SCIENCE', 'fr', 22, 14, [6, 24], 'science', ['memoire_oubli', 'quantique', 'biais_cognitifs', 'musique_performance']),
  S('Qu\'est-ce que tu cherches ?, le podcast science du CNRS', 'CNRS', 'fr', 20, 21, [6, 24], 'science', ['quantique', 'climat', 'memoire_oubli']),
  S('Entendez-vous l\'éco ?', 'France Culture', 'fr', 42, 5, [6, 24], 'specialiste', ['effet_rebond', 'finance_risque', 'defense_economie', 'mesure_cible']),
  S('EconTalk', 'Russ Roberts', 'en', 52, 7, [6, 24], 'specialiste', ['effet_rebond', 'finance_risque', 'mesure_cible', 'biais_cognitifs']),
  S('Le Cours de l\'histoire', 'France Culture', 'fr', 44, 1, [6, 24], 'culture', ['litterature_guerre', 'droit_international', 'dystopies', 'friction']),
  S('Concordance des temps', 'France Culture', 'fr', 34, 7, [6, 24], 'culture', ['litterature_guerre', 'dystopies', 'roseau_pensant']),
  S('In Our Time: History', 'BBC Radio 4', 'en', 48, 30, [6, 24], 'culture', ['litterature_guerre', 'dystopies']),
];

// Sujets d'actualité SIMULÉS des généralistes : chacun cite parfois un mot-clé d'une rubrique.
export const SUJETS_GENERALISTES: { titre: string; texte: string; rubriques: string[] }[] = [
  { titre: 'The world in brief', texte: 'The day’s top stories, from markets to diplomacy.', rubriques: [] },
  { titre: 'Why Europe is rearming', texte: 'Defence budgets rise across the continent as NATO members debate European defence and réarmement.', rubriques: ['dilemme_securite', 'europe_defense', 'defense_economie'] },
  { titre: 'Ukraine’s long war', texte: 'The war in Ukraine enters a new phase: drones, artillery and attrition on the front.', rubriques: ['ukraine', 'robotisation', 'aero_drones_masse'] },
  { titre: 'Nuclear fears', texte: 'Nuclear deterrence and arms control are back in the headlines after new missile tests, including hypersonic weapons.', rubriques: ['dissuasion'] },
  { titre: 'AI everywhere', texte: 'Generative AI and large language models are reshaping business; regulators discuss AI safety and the AI Act.', rubriques: ['revolution_ia', 'alignement_ia'] },
  { titre: 'Quantum promises', texte: 'Quantum computing attracts record investment, and cryptographers prepare post-quantum standards.', rubriques: ['quantique'] },
  { titre: 'China and Taiwan', texte: 'Xi Jinping, Taiwan and the US-China rivalry dominate Asia policy.', rubriques: ['chine'] },
  { titre: 'Middle East fault lines', texte: 'Iran, the Gulf and the war in Gaza keep the Middle East unstable.', rubriques: ['moyen_orient'] },
  { titre: 'Cyber attacks on the rise', texte: 'Ransomware gangs and state hackers test cyber defence.', rubriques: ['cyber'] },
  { titre: 'The climate bill', texte: 'Climate change and tipping points raise security concerns; drought spreads.', rubriques: ['climat', 'effet_rebond'] },
  { titre: 'Democracy under strain', texte: 'Democratic backsliding, populism and the rule of law in question.', rubriques: ['democratie_erosion', 'liberte_securite'] },
  { titre: 'Russia’s military thinking', texte: 'Russian military doctrine, hybrid warfare and the Russian army’s adaptation.', rubriques: ['doctrine_russe', 'guerre_zone_grise'] },
  { titre: 'Space race', texte: 'Military satellites, constellations and space warfare.', rubriques: ['espace', 'aero_espace_operations'] },
  { titre: 'Air defence dilemmas', texte: 'Air defence and missile defence face drones and saturation attacks.', rubriques: ['puissance_aerienne', 'aero_iamd', 'aero_haute_intensite'] },
  { titre: 'Markets and risk', texte: 'Shadow banking and systemic risk worry central banks; a crash?', rubriques: ['finance_risque'] },
  { titre: 'How we decide', texte: 'Cognitive biases and decision-making, from Kahneman to everyday heuristics.', rubriques: ['biais_cognitifs', 'mesure_cible'] },
  { titre: 'Books of the year', texte: 'Dystopias, Orwell and the war novel revisited.', rubriques: ['dystopies', 'litterature_guerre'] },
  { titre: 'Songs that last', texte: 'French chanson and the history of rock.', rubriques: ['chanson_memoire'] },
  { titre: 'International law in crisis', texte: 'International law, the UN charter and the International Criminal Court.', rubriques: ['droit_international', 'guerre_juste'] },
  { titre: 'Disinformation wars', texte: 'Cognitive warfare, deepfakes and influence operations.', rubriques: ['guerre_cognitive'] },
  { titre: 'Command in modern war', texte: 'Mission command, leadership and military decision.', rubriques: ['commandement', 'friction', 'systeme_ennemi'] },
  { titre: 'Philosophers on technology', texte: 'Ellul and the philosophy of technology.', rubriques: ['technique_autonome', 'montee_extremes'] },
  { titre: 'Dual-use dilemmas', texte: 'Export controls on critical technologies and dual use.', rubriques: ['dual_use', 'exponentielle'] },
  { titre: 'Borders are back', texte: 'Borders, sovereignty and Arctic geopolitics.', rubriques: ['territoire', 'multipolarite'] },
  { titre: 'Memory and learning', texte: 'How memory works and the spacing effect.', rubriques: ['memoire_oubli', 'emergence_complexite'] },
  { titre: 'Music and effort', texte: 'Music and sport, tempo and concentration.', rubriques: ['musique_performance'] },
  { titre: 'Pascal and the moralists', texte: 'Pascal, Montaigne and the French moralists.', rubriques: ['roseau_pensant'] },
  { titre: 'Air forces under pressure', texte: 'Aircraft readiness, maintenance and pilot retention in air forces.', rubriques: ['aero_cycle_activite', 'aero_doctrine', 'aero_c2_m2mc'] },
];

export interface EpisodeCorpus { ep: any; show: any; popularite: number; texte: string }

export function construireCorpus(maintenant: Date, rubriques: { id: string; titre: string; mots_cles: string[] }[]) {
  const r = mulberry32(2026);
  const motsDe = new Map(rubriques.map((x) => [x.id, x.mots_cles]));
  const jour = (k: number) => new Date(maintenant.getTime() - k * 86400000).toISOString().slice(0, 10);
  const shows: any[] = [], episodes: EpisodeCorpus[] = [];
  let n = 0;
  const id = (p: string) => `${p}r${(++n).toString(36).padStart(5, '0')}`;
  for (const e of EMISSIONS) {
    const sid = id('s');
    const show = { id: sid, name: e.nom, uri: `spotify:show:${sid}`, languages: [e.langue], publisher: e.editeur, description: e.description || `${e.nom} — ${e.editeur}` };
    shows.push(show);
    const nb = Math.min(40, Math.ceil(120 / e.cadence_jours));
    for (let k = 0; k < nb; k++) {
      const eid = id('e');
      let nom: string, desc: string;
      if (e.profil === 'generaliste' && !e.sujets.length) {
        const s = SUJETS_GENERALISTES[Math.floor(r() * SUJETS_GENERALISTES.length)];
        nom = `${s.titre} (${k + 1})`; desc = s.texte;
      } else if (e.sujets.length) {
        // Spécialiste : un épisode sur deux environ traite un de ses sujets, avec ses mots-clés.
        const sujet = e.sujets[Math.floor(r() * e.sujets.length)];
        const mots = motsDe.get(sujet) ?? [];
        if (r() < 0.55 && mots.length) {
          const m1 = mots[Math.floor(r() * mots.length)], m2 = mots[Math.floor(r() * mots.length)];
          nom = `${m1} : débat SIMULÉ ${k + 1}`;
          desc = `Un épisode consacré à ${m1} et ${m2}, avec des chercheurs invités.`;
        } else {
          const autre = e.sujets[Math.floor(r() * e.sujets.length)];
          nom = `Entretien SIMULÉ ${k + 1}`;
          desc = `Discussion de fond autour de ${(motsDe.get(autre) ?? ['stratégie'])[0]}.`;
        }
      } else {
        nom = `${e.nom} — épisode SIMULÉ ${k + 1}`; desc = 'Épisode simulé.';
      }
      const duree = (e.duree_min[0] + r() * (e.duree_min[1] - e.duree_min[0])) * 60000;
      const ep = { id: eid, name: nom, uri: `spotify:episode:${eid}`, type: 'episode', description: desc, duration_ms: Math.round(duree),
        is_playable: true, is_externally_hosted: false, languages: [e.langue], release_date: jour(Math.round(k * e.cadence_jours + r() * 0.9)), release_date_precision: 'day',
        external_urls: { spotify: `https://open.spotify.com/episode/${eid}` } };
      episodes.push({ ep, show, popularite: e.popularite, texte: normaliser(`${nom} ${desc} ${e.nom} ${e.editeur}`) });
    }
  }
  return { shows, episodes };
}

const VIDES = new Set(['de', 'la', 'le', 'les', 'des', 'du', 'et', 'the', 'of', 'and', 'a', 'en', 'un', 'une', 'd', 'l', 'in', 'on', 'pour']);

/** Recherche SIMULÉE : correspondance sur les mots de la requête, classement par popularité puis récence. */
export function rechercherCorpus(corpus: ReturnType<typeof construireCorpus>, q: string, type: string, limite: number, offset = 0) {
  const mots = normaliser(q.replace(/"/g, ' ')).split(' ').filter((m) => m.length > 1 && !VIDES.has(m));
  if (!mots.length) return [];
  const score = (texte: string) => mots.filter((m) => (' ' + texte + ' ').includes(' ' + m) || (m.length >= 5 && texte.includes(m))).length;
  const seuil = Math.max(1, Math.ceil(mots.length / 2));
  if (type === 'episode') {
    return corpus.episodes.map((x) => ({ x, s: score(x.texte) })).filter((y) => y.s >= seuil)
      .sort((a, b) => b.x.popularite - a.x.popularite || b.s - a.s || a.x.ep.release_date.localeCompare(b.x.ep.release_date) * -1)
      .slice(offset, offset + limite).map((y) => y.x.ep);
  }
  if (type === 'show') {
    const pop = new Map(EMISSIONS.map((e) => [e.nom, e.popularite]));
    return corpus.shows.map((s) => ({ s, t: normaliser(`${s.name} ${s.publisher} ${s.description} ` + corpus.episodes.filter((x) => x.show.id === s.id).slice(0, 6).map((x) => x.ep.name + ' ' + x.ep.description).join(' ')) }))
      .map((y) => ({ ...y, sc: score(y.t) })).filter((y) => y.sc >= seuil)
      .sort((a, b) => (pop.get(b.s.name) ?? 0) - (pop.get(a.s.name) ?? 0) || b.sc - a.sc)
      .slice(offset, offset + limite).map((y) => y.s);
  }
  return [];
}
