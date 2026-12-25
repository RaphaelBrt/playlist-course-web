// Collecte dans l'API : émissions, épisodes candidats, morceaux, relectures.
// Portage de internal/app/catalogue.go.
import type { Candidat } from './assemblage';
import type { Bloc, Config, Morceau, Theme } from './config';
import { contient, normaliser } from './texte';
import { type Client, type Emission as EmissionAPI, type Episode, type Morceau as MorceauAPI, ErreurAPI, episodeJouable, morceauJouable } from './spotify';
import { bonusConfiance, editeurDeduit } from './sources';
import { SEUIL_PERTINENCE, diversifier, penaliteRecence, requetesPrecises, scorePertinence, termesTheme } from './pertinence';

export interface Cache {
  emissions: Record<string, { id: string; nom: string; absente: boolean; lu: number; editeur?: string }>;
  morceaux: Record<string, { candidat?: Candidat; absent: boolean; lu: number }>;
}
export const cacheVide = (): Cache => ({ emissions: {}, morceaux: {} });
const JOUR = 86_400_000;
const DUREE_CACHE_EMISSION = 30 * JOUR;
const DUREE_CACHE_MORCEAU = 7 * JOUR;

export interface EmissionResolue { nom: string; bloc: string; langue: string; id: string; nomAPI: string; trouvee: boolean; editeur?: string }

/** Âge d'un épisode en jours ; -1 si la date n'est pas au jour près. */
export function ageJours(date: string, precision: string, now: Date): number {
  if (precision && precision !== 'day') return -1;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date ?? '');
  if (!m) return -1;
  const t = new Date(+m[1], +m[2] - 1, +m[3]);
  if (t.getMonth() !== +m[2] - 1) return -1;
  const j = Math.trunc((now.getTime() - t.getTime()) / JOUR);
  return j < 0 ? 0 : j;
}

export function langueOK(langues: string[] | undefined, permises: string[]): boolean {
  if (!permises.length) return true;
  return (langues ?? []).some((l) => permises.includes(l.toLowerCase().split('-')[0]));
}

export function pertinence(e: Pick<Episode, 'name' | 'description'>, mots: string[]): number {
  let n = 0;
  for (const m of mots) {
    if (contient(e.name, m)) n += 2;
    else if (contient(e.description ?? '', m)) n += 1;
  }
  return n;
}

/** Règles de lisibilité « zéro erreur ». */
export function filtrerEpisode(e: Episode | null | undefined, langues: string[], deja: Set<string>): [boolean, string] {
  if (!e) return [false, 'élément vide'];
  if (!episodeJouable(e)) return [false, 'non jouable sur le marché'];
  if (!langueOK(e.languages, langues)) return [false, 'langue hors profil'];
  if (deja.has(e.uri)) return [false, 'déjà diffusé dans une course précédente'];
  return [true, ''];
}

const MOTS_PARASITES = ['karaoke', 'karaoké', 'tribute', 'cover', 'originally performed', 'made famous', 'instrumental version', '8 bit', 'lullaby', 'berceuse'];

export function scoreMorceau(t: MorceauAPI, m: Morceau): number {
  const artisteOK = t.artists.some((a) => normaliser(a.name) === normaliser(m.artiste) || contient(a.name, m.artiste) || contient(m.artiste, a.name));
  if (!artisteOK) return 0;
  const nt = normaliser(t.name), nm = normaliser(m.titre);
  for (const p of MOTS_PARASITES) {
    const np = normaliser(p);
    if (nt.includes(np) && !nm.includes(np)) return 0;
  }
  if (nt === nm) return 4;
  if (nt.startsWith(nm + ' ')) return 3;
  if (contient(t.name, m.titre)) return 2;
  return 0;
}

/** Tri stable par score décroissant. */
export function trier(c: Candidat[]): Candidat[] {
  return c.map((x, i) => [x, i] as const).sort((a, b) => b[0].score - a[0].score || a[1] - b[1]).map(([x]) => x);
}

const candidatMorceau = (t: MorceauAPI): Candidat => ({
  type: 'track', uri: t.uri, id: t.id, nom: t.name, auteur: t.artists.map((a) => a.name).join(', '),
  duree_ms: t.duration_ms, url: t.external_urls?.spotify ?? '', age_jours: -1, score: 0,
});

export class Catalogue {
  constructor(public api: Client, public cache: Cache, public cfg: Config, public now: Date, public journal: (m: string) => void = () => {}) {}

  /** Retrouve chaque émission du profil par /search (type=show), nom normalisé identique. */
  async resoudreEmissions(): Promise<EmissionResolue[]> {
    const out: EmissionResolue[] = [];
    for (const e of this.cfg.emissions) {
      const r: EmissionResolue = { nom: e.nom, bloc: e.bloc, langue: e.langue, id: '', nomAPI: '', trouvee: false };
      const cle = normaliser(e.nom);
      const c = this.cache.emissions[cle];
      if (c && this.now.getTime() - c.lu < DUREE_CACHE_EMISSION) {
        Object.assign(r, { id: c.id, nomAPI: c.nom, trouvee: !c.absente });
        out.push(r); continue;
      }
      const res = await this.api.rechercher(e.nom, ['show'], 10);
      const s = (res.shows?.items ?? []).find((s) => s && normaliser(s.name) === cle);
      if (s) Object.assign(r, { id: s.id, nomAPI: s.name, trouvee: true, editeur: s.publisher ?? '' });
      this.cache.emissions[cle] = { id: r.id, nom: r.nomAPI, absente: !r.trouvee, lu: this.now.getTime(), editeur: r.editeur };
      if (!r.trouvee) this.journal(`Émission introuvable sur Spotify (marché ${this.cfg.marche}) : ${e.nom}`);
      out.push(r);
    }
    return out;
  }

  /**
   * Épisodes candidats d'un bloc (version 1.3) :
   *  1. émissions du profil rattachées au bloc ;
   *  2. recherche ouverte : requêtes précises (expressions exactes, paires de mots-clés) sur les épisodes,
   *     puis sur les émissions, dont on lit les derniers épisodes (le nom de l'émission et l'éditeur sont alors connus) ;
   *  3. score = pertinence (mots-clés du thème dans le titre, la description et le nom de l'émission)
   *     + bonus de source de confiance + fraîcheur (actualité) − pénalité d'émission entendue récemment ;
   *  4. seuil minimal de pertinence, levé seulement si trop peu d'épisodes le franchissent ;
   *  5. diversification : les épisodes en surnombre d'une même émission ou d'un même éditeur passent en fin de liste.
   */
  async episodesCandidats(bloc: Bloc, theme: Theme, emissions: EmissionResolue[], deja: Set<string>, recentes: Map<string, number> = new Map()): Promise<Candidat[]> {
    const mots = theme.mots_cles[bloc.id] ?? [];
    const termes = termesTheme(theme);
    const vus = new Set<string>();
    const principaux: Candidat[] = [], repli: Candidat[] = [];
    const ajouter = (e: Episode | null, auteur: string, editeur: string) => {
      if (!filtrerEpisode(e, this.cfg.langues, deja)[0] || !e || vus.has(e.uri)) return;
      if (auteur && this.cfg.emissions_exclues.some((x) => normaliser(x) === normaliser(auteur))) return;
      vus.add(e.uri);
      const age = ageJours(e.release_date, e.release_date_precision, this.now);
      const nomEmission = auteur || e.show?.name || '';
      const ed = editeurDeduit(nomEmission, editeur || e.show?.publisher || '');
      const { score: pert } = scorePertinence({ titre: e.name, description: e.description ?? '', emission: nomEmission }, termes);
      const c: Candidat = { type: 'episode', uri: e.uri, id: e.id, nom: e.name, auteur: nomEmission, duree_ms: e.duration_ms,
        url: e.external_urls?.spotify ?? '', date_sortie: e.release_date, age_jours: age, score: pert * 4, editeur: ed,
        pertinent: termes.mots_cles.some((m) => contient(e.name, m) || contient(e.description ?? '', m)) };
      (c as Candidat & { _pert: number })._pert = pert;
      c.score += bonusConfiance(nomEmission, ed, theme.famille) * 2;
      c.score -= penaliteRecence(nomEmission, recentes);
      if (!nomEmission) (c as Candidat & { _inconnu: boolean })._inconnu = true;
      if (bloc.fraicheur_jours > 0) {
        if (age >= 0 && age <= bloc.fraicheur_jours) { c.score += (bloc.fraicheur_jours - age) / 6; principaux.push(c); }
        else if (age >= 0 && age <= bloc.fraicheur_repli_jours) {
          c.note = `plus de ${bloc.fraicheur_jours} jours`;
          repli.push(c);
        }
        return;
      }
      principaux.push(c);
    };
    const limite = bloc.fraicheur_jours > 0 ? 20 : 50;
    const dejaLues = new Set<string>();
    for (const em of emissions) {
      if (!em.trouvee || em.bloc !== bloc.id) continue;
      dejaLues.add(em.id);
      let eps: (Episode | null)[];
      try { eps = await this.api.episodesEmission(em.id, limite); }
      catch (err) {
        if (err instanceof ErreurAPI && err.status === 404) { this.journal(`Émission indisponible : ${em.nom}`); continue; }
        throw err;
      }
      for (const e of eps) ajouter(e, em.nomAPI, em.editeur ?? '');
    }
    if (this.cfg.recherche_ouverte) {
      const tous = [...new Set(Object.values(theme.mots_cles).flat())];
      const requetes = requetesPrecises(mots, tous, 4);
      const inconnus: Episode[] = [];
      for (const q of requetes) {
        const res = await this.api.rechercher(q, ['episode'], 10);
        for (const e of res.episodes?.items ?? []) {
          if (!e || vus.has(e.uri) || inconnus.some((x) => x.uri === e.uri)) continue;
          if (e.show?.name) ajouter(e, e.show.name, e.show.publisher ?? '');
          else inconnus.push(e);
        }
      }
      // La recherche d'épisodes ne donne pas l'émission : relecture de GET /episodes/{id} pour les plus prometteurs.
      const prometteurs = inconnus
        .map((e) => ({ e, s: scorePertinence({ titre: e.name, description: e.description ?? '', emission: '' }, termes).score }))
        .sort((a, b) => b.s - a.s).slice(0, 12);
      for (const { e } of prometteurs) {
        try { const full = await this.api.episode(e.id); ajouter(full, full.show?.name ?? '', full.show?.publisher ?? ''); }
        catch (err) { if (!(err instanceof ErreurAPI && (err.status === 404 || err.status === 400))) throw err; }
      }
      // Recherche d'émissions : spécialistes du thème, hors liste du profil.
      const trouvees: EmissionAPI[] = [];
      for (const m of [...new Set([...mots, ...tous])].slice(0, 3)) {
        const res = await this.api.rechercher(m, ['show'], 10);
        for (const sh of res.shows?.items ?? []) if (sh && !dejaLues.has(sh.id) && !trouvees.some((x) => x.id === sh.id)) trouvees.push(sh);
      }
      const classees = trouvees
        .filter((sh) => langueOK(sh.languages, this.cfg.langues) || !(sh.languages ?? []).length)
        .map((sh) => ({ sh, s: scorePertinence({ titre: '', description: '', emission: sh.name }, termes).score + bonusConfiance(sh.name, sh.publisher ?? '', theme.famille) }))
        .sort((a, b) => b.s - a.s).slice(0, 5);
      for (const { sh } of classees) {
        dejaLues.add(sh.id);
        let eps: (Episode | null)[];
        try { eps = await this.api.episodesEmission(sh.id, bloc.fraicheur_jours > 0 ? 20 : 30); }
        catch (err) { if (err instanceof ErreurAPI && (err.status === 404 || err.status === 400)) continue; throw err; }
        for (const e of eps) ajouter(e, sh.name, sh.publisher ?? '');
      }
    }
    // Seuil de pertinence : les épisodes sous le seuil passent après tous les autres (repli seulement), ils ne sont pas supprimés,
    // afin qu'un bloc garde des solutions de rechange d'autres émissions.
    const sousSeuil = (c: Candidat) => (((c as Candidat & { _pert?: number })._pert ?? 0) < SEUIL_PERTINENCE ? 1 : 0);
    const finir = (l: Candidat[]) => {
      const tri = trier(l);
      const bons = diversifier(tri.filter((c) => !sousSeuil(c)), 1, 2);
      const faibles = diversifier(tri.filter((c) => sousSeuil(c)), 1, 2);
      return [...bons, ...faibles];
    };
    return [...finir(principaux), ...finir(repli)];
  }

  async resoudreMorceau(m: Morceau): Promise<Candidat | null> {
    const c = await this.resoudre(m);
    return c ? { ...c, note: m.pourquoi } : null; // la note dépend du thème, pas du cache
  }

  private async resoudre(m: Morceau): Promise<Candidat | null> {
    const cle = normaliser(m.artiste) + '|' + normaliser(m.titre);
    const c = this.cache.morceaux[cle];
    if (c && this.now.getTime() - c.lu < DUREE_CACHE_MORCEAU) return c.absent || !c.candidat ? null : { ...c.candidat };
    // 1. Identifiant noté dans la fiche source : relu dans l'API (jouable, marché).
    if (m.spotify_id) {
      const v = await this.verifierMorceau(m.spotify_id);
      if (v) { this.cache.morceaux[cle] = { candidat: v, absent: false, lu: this.now.getTime() }; return { ...v }; }
      this.journal(`Identifiant de fiche non jouable (marché ${this.cfg.marche}), recherche par titre : ${m.artiste} — ${m.titre}`);
    }
    // 2. Recherche avec filtres de champ, puis requête libre.
    let meilleur: MorceauAPI | null = null, ms = 0;
    for (const q of [`track:${m.titre} artist:${m.artiste}`, `${m.titre} ${m.artiste}`]) {
      const res = await this.api.rechercher(q, ['track'], 10);
      for (const t of res.tracks?.items ?? []) {
        if (!morceauJouable(t)) continue;
        const s = scoreMorceau(t, m);
        if (s > ms) { ms = s; meilleur = t; }
      }
      if (meilleur) break;
    }
    if (!meilleur) {
      this.cache.morceaux[cle] = { absent: true, lu: this.now.getTime() };
      this.journal(`Morceau introuvable ou non jouable : ${m.artiste} — ${m.titre}`);
      return null;
    }
    const cand = candidatMorceau(meilleur);
    this.cache.morceaux[cle] = { candidat: cand, absent: false, lu: this.now.getTime() };
    return { ...cand };
  }

  /** Relit GET /episodes/{id} : jouable, émission non exclue, nom de l'émission. */
  async verifierEpisode(c: Candidat): Promise<[boolean, string]> {
    let e: Episode;
    try { e = await this.api.episode(c.id); }
    catch (err) {
      if (err instanceof ErreurAPI && (err.status === 404 || err.status === 400)) return [false, 'épisode introuvable'];
      throw err;
    }
    if (!episodeJouable(e)) return [false, 'épisode non jouable sur le marché'];
    if (e.show) {
      if (this.cfg.emissions_exclues.some((x) => normaliser(x) === normaliser(e.show!.name))) return [false, 'émission exclue par le profil'];
      c.auteur = e.show.name;
      c.editeur = editeurDeduit(e.show.name, e.show.publisher ?? c.editeur ?? '');
    }
    c.duree_ms = e.duration_ms;
    return [true, ''];
  }

  /** Relit GET /tracks/{id} (écho, identifiants des fiches). */
  async verifierMorceau(id: string): Promise<Candidat | null> {
    let t: MorceauAPI;
    try { t = await this.api.morceau(id); }
    catch (err) {
      if (err instanceof ErreurAPI && (err.status === 404 || err.status === 400)) return null;
      throw err;
    }
    return morceauJouable(t) ? candidatMorceau(t) : null;
  }
}
