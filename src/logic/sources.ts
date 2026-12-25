// Sources de confiance publiques pour les émissions (podcasts), par famille de rubriques.
// Point de départ : liste des sources de confiance de référence (institutions, revues, médias) ; complétée par des
// émissions dont l'existence a été vérifiée le 2026-12-25 (catalogue public Apple Podcasts ou site de l'éditeur).
// Une source de confiance donne un BONUS de score : ce n'est jamais un filtre exclusif, pour garder de la variété.
import { normaliser } from './texte';

export interface SourceConfiance {
  nom: string;            // nom de l'émission, ou de l'éditeur si « editeur »
  editeur?: boolean;      // vrai : tout podcast de cet éditeur reçoit le bonus
  familles: string[];     // familles de rubriques où la source est particulièrement pertinente ('*' : toutes)
  alias?: string[];       // autres graphies du nom
}

export const SOURCES_CONFIANCE: SourceConfiance[] = [
  // Stratégie, défense, puissance aérospatiale
  { nom: 'Le Collimateur', familles: ['strategie', 'aerospatial', 'geopolitique'] },
  { nom: 'War on the Rocks', familles: ['strategie', 'aerospatial', 'geopolitique'] },
  { nom: 'Cogs of War', familles: ['strategie', 'aerospatial'] },
  { nom: "Le Monde selon l'Ifri", familles: ['strategie', 'geopolitique', 'aerospatial', 'economie'], alias: ["Le Monde selon l'IFRI"] },
  { nom: 'FRS - Fondation pour la recherche stratégique', familles: ['strategie', 'aerospatial'], alias: ['Fondation pour la recherche stratégique'] },
  { nom: 'The Assessment', familles: ['strategie', 'aerospatial', 'geopolitique'] },
  { nom: 'Brussels Sprouts', familles: ['strategie', 'aerospatial', 'geopolitique'] },
  { nom: 'Independent Thinking', familles: ['geopolitique', 'societe'] },
  { nom: 'Chatham House podcast specials', familles: ['geopolitique'] },
  // Actualité internationale
  { nom: 'Les Enjeux internationaux', familles: ['geopolitique', 'strategie', 'societe'] },
  { nom: 'Affaires étrangères', familles: ['geopolitique', 'strategie'] },
  { nom: 'Cultures monde', familles: ['geopolitique', 'societe'] },
  { nom: 'La Chronique du Grand Continent', familles: ['geopolitique', 'societe', 'economie'] },
  { nom: 'Géopolitique', familles: ['geopolitique'] },
  { nom: 'ChinaPower', familles: ['geopolitique', 'technologies'] },
  { nom: 'Sinica Podcast', familles: ['geopolitique'] },
  { nom: 'Russian Roulette', familles: ['geopolitique', 'strategie'] },
  // Technologies, sciences
  { nom: 'La Science CQFD', familles: ['sciences', 'technologies'] },
  { nom: 'La Conversation scientifique', familles: ['sciences', 'technologies'] },
  { nom: 'Nature Podcast', familles: ['sciences', 'technologies'] },
  { nom: "À l'écoute de la science", familles: ['sciences'] },
  { nom: "Qu'est-ce que tu cherches ?, le podcast science du CNRS", familles: ['sciences', 'technologies'], alias: ["Qu'est-ce que tu cherches"] },
  { nom: 'Hard Fork', familles: ['technologies'] },
  { nom: 'The Lawfare Podcast', familles: ['technologies', 'societe', 'strategie'], alias: ['Lawfare'] },
  { nom: 'Rational Security', familles: ['strategie', 'societe'] },
  { nom: 'Collège de France - Sélection', familles: ['sciences', 'philosophie', 'litterature'], alias: ['Collège de France'] },
  // Philosophie et idées
  { nom: 'Avec philosophie', familles: ['philosophie', 'sciences'] },
  { nom: 'Les Chemins de la philosophie', familles: ['philosophie'] },
  { nom: 'La Suite dans les idées', familles: ['philosophie', 'sciences'] },
  { nom: 'Philosophize This!', familles: ['philosophie'], alias: ['Philosophize This'] },
  { nom: 'Philosophy Bites', familles: ['philosophie'] },
  { nom: 'In Our Time: Philosophy', familles: ['philosophie'] },
  { nom: 'In Our Time: Science', familles: ['sciences'] },
  // Littérature, culture, histoire
  { nom: 'La Compagnie des œuvres', familles: ['litterature'], alias: ['La Compagnie des oeuvres'] },
  { nom: 'In Our Time: Culture', familles: ['litterature'] },
  { nom: 'In Our Time: History', familles: ['litterature', 'geopolitique'] },
  { nom: "Le Cours de l'histoire", familles: ['litterature', 'geopolitique'] },
  { nom: 'Concordance des temps', familles: ['litterature'] },
  { nom: 'Affaires sensibles', familles: ['litterature', 'societe'] },
  // Économie
  { nom: "Entendez-vous l'éco ?", familles: ['economie'], alias: ["Entendez-vous l'éco"] },
  { nom: 'EconTalk', familles: ['economie'] },
  // Musique
  { nom: 'Song Exploder', familles: ['musique'] },
  // Éditeurs de confiance (bonus plus faible, quelle que soit l'émission)
  { nom: 'France Culture', editeur: true, familles: ['*'] },
  { nom: 'France Inter', editeur: true, familles: ['geopolitique', 'societe', 'litterature'] },
  { nom: 'BBC Radio 4', editeur: true, familles: ['philosophie', 'litterature', 'sciences'] },
  { nom: 'The Economist', editeur: true, familles: ['*'] },
  { nom: 'CSIS', editeur: true, familles: ['geopolitique', 'strategie', 'aerospatial'], alias: ['Center for Strategic and International Studies'] },
  { nom: 'IISS', editeur: true, familles: ['strategie', 'aerospatial', 'geopolitique'] },
  { nom: 'RUSI', editeur: true, familles: ['strategie', 'aerospatial'] },
  { nom: 'IRSEM', editeur: true, familles: ['strategie', 'aerospatial'] },
  { nom: 'Ifri', editeur: true, familles: ['geopolitique', 'strategie'], alias: ['Institut français des relations internationales'] },
  { nom: 'CNRS', editeur: true, familles: ['sciences'] },
  { nom: 'Collège de France', editeur: true, familles: ['sciences', 'philosophie', 'litterature'] },
];

const noms = (s: SourceConfiance) => [s.nom, ...(s.alias ?? [])].map(normaliser);

/**
 * Bonus de confiance d'une émission : 3 si l'émission est une source de confiance de la famille (2 hors famille),
 * 1,5 si seul l'éditeur est une source de confiance de la famille (1 hors famille), 0 sinon.
 */
export function bonusConfiance(emission: string, editeur: string, famille: string): number {
  const ne = normaliser(emission), nd = normaliser(editeur);
  let bonus = 0;
  for (const s of SOURCES_CONFIANCE) {
    const dansFamille = s.familles.includes('*') || s.familles.includes(famille);
    if (!s.editeur && ne && noms(s).some((n) => ne === n || ne.startsWith(n + ' '))) bonus = Math.max(bonus, dansFamille ? 3 : 2);
    else if (s.editeur && nd && noms(s).some((n) => (' ' + nd + ' ').includes(' ' + n + ' '))) bonus = Math.max(bonus, dansFamille ? 1.5 : 1);
  }
  return bonus;
}

/** Éditeur d'une émission quand l'API ne le donne pas : déduit du nom (ex. « … from The Economist »). */
export function editeurDeduit(emission: string, editeur = ''): string {
  if (editeur) return editeur;
  const n = normaliser(emission);
  if (n.includes('economist')) return 'The Economist';
  return emission; // à défaut, l'émission est son propre éditeur
}
