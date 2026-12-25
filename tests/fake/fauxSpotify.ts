// Faux Spotify en mémoire (données SIMULÉES) : mêmes formes JSON que l'API Web.
import { createHash } from 'node:crypto';
import type { Config } from '../../src/logic/config';
import { normaliser } from '../../src/logic/texte';
import { mulberry32 } from '../../src/logic/hasard';
import { construireCorpus, rechercherCorpus } from './corpusRealiste';

export interface Reponse { status: number; body: unknown; headers?: Record<string, string> }

export function fauxSpotify(cfg: Config, maintenant: Date, options: { realiste?: boolean; rubriques?: { id: string; titre: string; mots_cles: string[] }[] } = {}) {
  const r = mulberry32(42);
  const tracks: any[] = [], shows: any[] = [], episodes = new Map<string, any>();
  const playlists = new Map<string, string[]>();
  const defis = new Map<string, string>();
  const requetes: string[] = [];
  const urls: string[] = []; // URL complètes, pour vérifier limit et market
  let n = 0;
  const id = (p: string) => `${p}${(++n).toString(36).padStart(6, '0')}`;
  const morceaux = [...cfg.musique_generale, ...cfg.themes.flatMap((t) => t.musique)];
  const vus = new Set<string>();
  for (const m of morceaux) {
    const cle = normaliser(m.artiste + '|' + m.titre);
    if (vus.has(cle)) continue; vus.add(cle);
    const i = m.spotify_id || id('t');
    tracks.push({ id: i, name: m.titre, uri: `spotify:track:${i}`, type: 'track', duration_ms: 150000 + Math.floor(r() * 180000),
      is_playable: true, is_local: false, artists: [{ id: 'a' + i, name: m.artiste, uri: '' }], external_urls: { spotify: `https://open.spotify.com/track/${i}` } });
  }
  const corpus = options.realiste ? construireCorpus(maintenant, options.rubriques ?? []) : null;
  const jour = (k: number) => { const d = new Date(maintenant.getTime() - k * 86400000); return d.toISOString().slice(0, 10); };
  for (const e of cfg.emissions) {
    const sid = id('s');
    if (corpus) { // mode réaliste : les émissions du profil reprennent les épisodes SIMULÉS du corpus
      const cs = corpus.shows.find((c) => normaliser(c.name) === normaliser(e.nom));
      const eps = cs ? corpus.episodes.filter((x) => x.show.id === cs.id).map((x) => ({ ...x.ep, show: { id: sid, name: e.nom, uri: `spotify:show:${sid}` } })) : [];
      for (const ep of eps) episodes.set(ep.id, ep);
      shows.push({ id: sid, name: e.nom, uri: `spotify:show:${sid}`, languages: [e.langue], publisher: cs?.publisher, eps });
      continue;
    }
    const eps = Array.from({ length: 12 }, (_, k) => {
      const eid = id('e');
      const ep = { id: eid, name: `${e.nom} — épisode SIMULÉ ${k + 1}`, uri: `spotify:episode:${eid}`, type: 'episode',
        description: 'Épisode simulé pour les tests.', duration_ms: (4 + Math.floor(r() * 18)) * 60000 + Math.floor(r() * 59000),
        is_playable: true, is_externally_hosted: false, languages: [e.langue], release_date: jour(k * 6 + 1), release_date_precision: 'day',
        external_urls: { spotify: `https://open.spotify.com/episode/${eid}` }, show: { id: sid, name: e.nom, uri: `spotify:show:${sid}` } };
      episodes.set(eid, ep); return ep;
    });
    shows.push({ id: sid, name: e.nom, uri: `spotify:show:${sid}`, languages: [e.langue], eps });
  }
  if (corpus) {
    const duProfil = new Set(cfg.emissions.map((e) => normaliser(e.nom)));
    corpus.shows = corpus.shows.filter((c) => !duProfil.has(normaliser(c.name)));
    corpus.episodes = corpus.episodes.filter((x) => !duProfil.has(normaliser(x.show.name)));
    for (const x of corpus.episodes) episodes.set(x.ep.id, { ...x.ep, show: x.show });
  }
  const page = (items: unknown[]) => ({ items, next: null, total: items.length });
  const sansShow = ({ show, ...e }: any) => e;

  function traiter(methode: string, url: string, headers: Record<string, string>, corps: string): Reponse {
    const u = new URL(url);
    requetes.push(`${methode} ${u.host}${u.pathname}`); urls.push(url);
    if (u.host === 'accounts.spotify.com' && u.pathname === '/api/token') {
      const f = new URLSearchParams(corps);
      if (f.get('grant_type') === 'authorization_code') {
        const defi = defis.get(f.get('code') ?? '');
        const calc = createHash('sha256').update(f.get('code_verifier') ?? '').digest('base64url');
        if (!defi || defi !== calc) return { status: 400, body: { error: 'invalid_grant', error_description: 'code_verifier incorrect' } };
      }
      return { status: 200, body: { access_token: 'jeton-test', token_type: 'Bearer', expires_in: 3600, refresh_token: 'rafraichissement-test', scope: f.get('scope') ?? '' } };
    }
    if (headers['authorization'] !== 'Bearer jeton-test') return { status: 401, body: { error: { status: 401, message: 'Invalid access token' } } };
    const q = u.searchParams, p = u.pathname.replace('/v1', '').split('/').filter(Boolean);
    if (methode === 'GET' && p[0] === 'search') {
      const t = q.get('type'), txt = normaliser(q.get('q') ?? '');
      if (t === 'show') {
        const profil = shows.filter((s) => txt.includes(normaliser(s.name))).map(({ eps, ...s }) => s);
        if (!corpus) return { status: 200, body: { shows: page(profil) } };
        const noms = new Set(profil.map((s) => normaliser(s.name)));
        const autres = rechercherCorpus(corpus, q.get('q') ?? '', 'show', 10, +(q.get('offset') ?? 0)).filter((s) => !noms.has(normaliser(s.name)));
        return { status: 200, body: { shows: page([...profil, ...autres].slice(0, +(q.get('limit') ?? 5))) } };
      }
      if (t === 'track') return { status: 200, body: { tracks: page(tracks.filter((x) => txt.includes(normaliser(x.name)) && txt.includes(normaliser(x.artists[0].name))).slice(0, 10)) } };
      if (t === 'episode') {
        if (!corpus) return { status: 200, body: { episodes: page([null]) } };
        return { status: 200, body: { episodes: page(rechercherCorpus(corpus, q.get('q') ?? '', 'episode', Math.min(10, +(q.get('limit') ?? 5)), +(q.get('offset') ?? 0))) } };
      }
    }
    if (methode === 'GET' && p[0] === 'shows') {
      const s = shows.find((s) => s.id === p[1]);
      if (s) return { status: 200, body: page(s.eps.slice(0, +(q.get('limit') ?? 50)).map(sansShow)) };
      if (corpus && corpus.shows.some((c) => c.id === p[1])) {
        const eps = corpus.episodes.filter((x) => x.show.id === p[1]).map((x) => x.ep).sort((a, b) => b.release_date.localeCompare(a.release_date));
        const off = +(q.get('offset') ?? 0);
        return { status: 200, body: page(eps.slice(off, off + +(q.get('limit') ?? 20))) };
      }
      return { status: 404, body: { error: { status: 404, message: 'Not found' } } };
    }
    if (methode === 'GET' && p[0] === 'episodes') { const e = episodes.get(p[1]); return e ? { status: 200, body: e } : { status: 404, body: {} }; }
    if (methode === 'GET' && p[0] === 'tracks') { const t = tracks.find((t) => t.id === p[1]); return t ? { status: 200, body: t } : { status: 404, body: {} }; }
    if (methode === 'POST' && p[0] === 'me' && p[1] === 'playlists') {
      const pid = id('p'); playlists.set(pid, []);
      const b = JSON.parse(corps);
      return { status: 201, body: { id: pid, name: b.name, uri: `spotify:playlist:${pid}`, external_urls: { spotify: `https://open.spotify.com/playlist/${pid}` } } };
    }
    if (p[0] === 'playlists' && p[2] === 'items') {
      const l = playlists.get(p[1]);
      if (!l) return { status: 404, body: {} };
      if (methode === 'POST') { l.push(...JSON.parse(corps).uris); return { status: 201, body: { snapshot_id: 'x' } }; }
      const off = +(q.get('offset') ?? 0), lim = +(q.get('limit') ?? 50);
      const items = l.slice(off, off + lim).map((uri) => {
        const [, type, i] = uri.split(':');
        return { item: type === 'track' ? tracks.find((t) => t.id === i) : episodes.get(i) };
      });
      return { status: 200, body: { items, next: off + lim < l.length ? 'suite' : null } };
    }
    return { status: 404, body: { error: { status: 404, message: 'Service invalid' } } };
  }
  return { traiter, defis, requetes, urls, playlists };
}

/** fetch() branché sur le faux serveur, pour les tests unitaires. */
export function fetchFaux(f: ReturnType<typeof fauxSpotify>) {
  return async (url: string, init: RequestInit = {}) => {
    const h: Record<string, string> = {};
    for (const [k, v] of Object.entries((init.headers as Record<string, string>) ?? {})) h[k.toLowerCase()] = v;
    const r = f.traiter(init.method ?? 'GET', url, h, (init.body as string) ?? '');
    return new Response(JSON.stringify(r.body), { status: r.status, headers: { 'Content-Type': 'application/json' } });
  };
}
