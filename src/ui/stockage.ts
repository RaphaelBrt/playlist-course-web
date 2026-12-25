// Tout reste sur l'appareil (localStorage) : Client ID, jeton, historique, cache, fiche.
import type { Coffre, Jeton } from '../logic/auth';
import { type Cache, cacheVide } from '../logic/catalogue';
import type { Donnees } from '../logic/fiche';
import type { Config } from '../logic/config';
import { type Historique, historiqueVide } from '../logic/historique';
import { SCHEMA, type RapportMigration, migrerHistorique } from '../logic/migration';

/** Réglages de la prochaine course, gardés sur l'appareil entre deux lancements. */
export interface Reglages { duree: number; selection: string[]; aleatoire: boolean; famille?: string } // famille (1.3) : grande rubrique choisie dans la liste déroulante ; '' ou absent : toutes
export const reglagesDefaut = (): Reglages => ({ duree: 60, selection: [], aleatoire: false });

const lire = <T>(k: string, def: T): T => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) as T : def; } catch { return def; } };
const ecrire = (k: string, v: unknown) => localStorage.setItem(k, JSON.stringify(v));

export const stock = {
  clientId: (): string => lire<string>('pc.clientId', '') || ((window as any).PLAYLIST_COURSE_CONFIG?.clientId ?? ''),
  setClientId: (v: string) => ecrire('pc.clientId', v.trim()),
  historique: (): Historique => lire('pc.historique', historiqueVide()),
  setHistorique: (h: Historique) => ecrire('pc.historique', h),
  cache: (): Cache => lire('pc.cache', cacheVide()),
  setCache: (c: Cache) => ecrire('pc.cache', c),
  fiche: (): Donnees | null => {
    const d = lire<any>('pc.fiche', null);
    if (!d) return null;
    d.date = new Date(d.date); d.lu_le = new Date(d.lu_le);
    return d;
  },
  setFiche: (d: Donnees | null) => d ? ecrire('pc.fiche', d) : localStorage.removeItem('pc.fiche'),
  reglages: (): Reglages => ({ ...reglagesDefaut(), ...lire<Partial<Reglages>>('pc.reglages', {}) }),
  setReglages: (r: Reglages) => ecrire('pc.reglages', r),
  schema: (): number => lire<number>('pc.schema', 1),
  /** Première ouverture en 1.1 : sauvegarde l'historique d'origine (pc.historique.v1), puis le migre. */
  migrer: (cfg: Config): RapportMigration | null => {
    if (stock.schema() >= SCHEMA) return null;
    const brut = localStorage.getItem('pc.historique');
    if (brut && !localStorage.getItem('pc.historique.v1')) localStorage.setItem('pc.historique.v1', brut);
    const { historique, rapport } = migrerHistorique(stock.historique(), cfg);
    if (brut) stock.setHistorique(historique);
    ecrire('pc.schema', SCHEMA);
    return rapport;
  },
  pkce: (): { verificateur: string; etat: string; redirection: string } | null => lire('pc.pkce', null),
  setPkce: (v: { verificateur: string; etat: string; redirection: string } | null) => v ? ecrire('pc.pkce', v) : localStorage.removeItem('pc.pkce'),
};

export const coffre: Coffre = {
  lire: () => lire<Jeton | null>('pc.jeton', null),
  ecrire: (j) => ecrire('pc.jeton', j),
  effacer: () => localStorage.removeItem('pc.jeton'),
};
