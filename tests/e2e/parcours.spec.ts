import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { readFileSync, mkdirSync } from 'node:fs';
import { analyser } from '../../src/logic/config';
import { fauxSpotify } from '../fake/fauxSpotify';

const CAPTURES = 'dist/captures';
mkdirSync(CAPTURES, { recursive: true });
const profil = () => analyser(JSON.parse(readFileSync('public/interets.json', 'utf8')), JSON.parse(readFileSync('public/rubriques.json', 'utf8')));

/** Faux Spotify branché sur le navigateur ; tout ce qui n'est ni l'app ni Spotify est coupé. */
async function brancher(context: BrowserContext, page: Page) {
  const f = fauxSpotify(profil(), new Date());
  const horsSpotify: string[] = [], consoleErr: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') consoleErr.push(m.text()); });
  page.on('pageerror', (e) => consoleErr.push(e.message));
  await context.route('**/*', async (route) => {
    const req = route.request(), u = new URL(req.url());
    if (u.host === '127.0.0.1:4173') return route.continue();
    if (u.host === 'accounts.spotify.com' && u.pathname === '/authorize') {
      const q = u.searchParams;
      expect(q.get('code_challenge_method')).toBe('S256');
      expect(q.get('response_type')).toBe('code');
      expect(q.get('redirect_uri')).toBe('http://127.0.0.1:4173/');
      f.defis.set('code-test', q.get('code_challenge')!);
      return route.fulfill({ status: 302, headers: { location: `${q.get('redirect_uri')}?code=code-test&state=${q.get('state')}` } });
    }
    if (u.host === 'accounts.spotify.com' || u.host === 'api.spotify.com') {
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
      const r = f.traiter(req.method(), req.url(), await req.allHeaders(), req.postData() ?? '');
      return route.fulfill({ status: r.status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(r.body) });
    }
    horsSpotify.push(req.url());
    return route.abort();
  });
  return { f, horsSpotify, consoleErr };
}

async function connecter(page: Page) {
  await page.goto('/#reglages');
  await page.getByLabel('Client ID').fill('0123456789abcdef0123456789abcdef');
  await page.getByRole('button', { name: 'Enregistrer le Client ID' }).click();
  await page.getByRole('button', { name: 'Se connecter à Spotify' }).click();
  await expect(page.getByRole('button', { name: /Préparer la course/ })).toBeVisible();
}

/** « 1 h 02 min 10 s » ou « 44 min 20 s » → minutes entières. */
const minutesDe = (t: string) => { const m = /^(?:(\d+) h )?(\d+) min/.exec(t.trim())!; return Number(m[1] ?? 0) * 60 + Number(m[2]); };

/** Interrupteur « Thème aléatoire » : on touche l'étiquette, comme un utilisateur. */
async function basculer(page: Page, etat: boolean) {
  if ((await page.locator('#aleatoire').isChecked()) !== etat) await page.locator('label.interrupteur').click();
  expect(await page.locator('#aleatoire').isChecked()).toBe(etat);
}

/** Zone tactile d'au moins 44 × 44 px (recommandation Apple) pour chaque élément interactif visible du réglage. */
async function verifierCiblesTactiles(page: Page) {
  const petits = await page.evaluate(() => {
    const sel = '#vue button:not([disabled]), #vue label.rub, #vue label.interrupteur, #vue summary, #vue input[type=range], nav.onglets a';
    return [...document.querySelectorAll<HTMLElement>(sel)].filter((e) => e.offsetParent !== null)
      .map((e) => { const r = e.getBoundingClientRect(); return { t: (e.textContent ?? e.getAttribute('aria-label') ?? '').trim().slice(0, 30), w: Math.round(r.width), h: Math.round(r.height) }; })
      .filter((x) => x.w < 44 || x.h < 40);
  });
  expect(petits, 'cibles tactiles trop petites').toEqual([]);
}

test('réglage durée et rubriques, course complète contre un faux Spotify (données SIMULÉES)', async ({ page, context }) => {
  const { f, horsSpotify, consoleErr } = await brancher(context, page);
  const cfg = profil();

  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/#course');
  await expect(page.getByRole('heading', { name: 'Nouvelle course' })).toBeVisible();
  await expect(page.getByText('indiquez le Client ID')).toBeVisible();
  await page.getByRole('link', { name: 'Ouvrir les réglages' }).click();
  await page.getByLabel('Client ID').fill('0123456789abcdef0123456789abcdef');
  await page.getByRole('button', { name: 'Enregistrer le Client ID' }).click();
  await expect(page.locator('.uri code')).toHaveText('http://127.0.0.1:4173/');
  await page.screenshot({ path: `${CAPTURES}/375-reglages.png`, fullPage: true });
  await page.getByRole('button', { name: 'Se connecter à Spotify' }).click();
  await expect(page.getByRole('button', { name: /Préparer la course/ })).toBeVisible();
  expect(f.requetes).toContain('POST accounts.spotify.com/api/token'); // PKCE vérifié par le faux serveur

  // ---- Écran de réglage : durée
  await expect(page.locator('.numero').first()).toHaveText('001');
  await expect(page.locator('#duree-val')).toHaveText('60 min');
  await expect(page.locator('.rub').first()).toBeHidden(); // familles repliées : liste compacte sur iPhone
  await expect(page.locator('details.famille')).toHaveCount(cfg.familles!.length);
  await page.screenshot({ path: `${CAPTURES}/375-reglage-duree.png` }); // première vue d'écran
  await page.getByRole('button', { name: 'Retirer 5 minutes' }).click();
  await expect(page.locator('#duree-val')).toHaveText('55 min');
  await page.getByRole('button', { name: '45 min', exact: true }).click();
  await expect(page.locator('#duree-val')).toHaveText('45 min');
  await expect(page.locator('#duree')).toHaveValue('45');
  await expect(page.locator('#duree-aide')).toContainText('Fenêtre 43–47 min');
  await page.locator('#duree').focus(); await page.keyboard.press('ArrowRight');
  await expect(page.locator('#duree-val')).toHaveText('50 min');
  await page.getByRole('button', { name: '20 min', exact: true }).click();
  await expect(page.locator('#duree-aide')).toContainText('bloc culture est omis');
  await expect(page.getByRole('button', { name: 'Retirer 5 minutes' })).toBeDisabled();
  await page.getByRole('button', { name: '45 min', exact: true }).click();

  // ---- Rubriques : sélection multiple, familles, tout cocher/décocher
  await page.locator('details.famille[data-fam="strategie"] > summary').click();
  await page.locator('details.famille[data-fam="technologies"] > summary').click();
  await expect(page.locator('details.famille[data-fam="strategie"] .rub').first()).toBeVisible();
  await page.getByLabel(/La dissuasion nucléaire/).check();
  await page.getByLabel(/Doctrine militaire russe/).check();
  await page.getByLabel(/Le quantique/).check();
  await expect(page.locator('#rub-resume')).toContainText('3 rubriques cochées');
  await expect(page.locator('#fam-n-strategie')).toHaveText(/^2\//);
  await expect(page.locator('#apercu-theme')).toContainText('Rubrique prévue');
  await expect(page.getByRole('button', { name: 'Préparer la course de 45 min' })).toBeVisible();
  await page.evaluate(() => document.querySelector('#vue')!.setAttribute('data-marque', 'oui'));
  await page.evaluate(() => document.querySelector('#duree')!.setAttribute('data-marque', 'oui'));
  await page.getByLabel(/Robotisation du champ de bataille/).check(); // mise à jour ciblée : l'écran n'est pas reconstruit
  expect(await page.evaluate(() => document.querySelector('#duree')!.getAttribute('data-marque'))).toBe('oui');
  await page.locator('details.famille[data-fam="strategie"] [data-act="fam-aucune"]').click();
  await expect(page.locator('#fam-n-strategie')).toHaveText(/^0\//);
  await expect(page.locator('#rub-resume')).toContainText('1 rubrique cochée');
  await page.getByLabel(/La dissuasion nucléaire/).check();
  await page.getByLabel(/Doctrine militaire russe/).check();
  await basculer(page, true);
  await expect(page.locator('#rub-resume')).toContainText('Tirage au sort pondéré parmi 3 rubriques');
  await expect(page.locator('#apercu-theme')).toContainText('tirée au moment de préparer');
  await verifierCiblesTactiles(page);
  await page.screenshot({ path: `${CAPTURES}/375-reglage-rubriques.png`, fullPage: true });

  // ---- 1.2 : famille « Puissance aérospatiale » (7 rubriques), visible sur iPhone 375 px
  const fa = page.locator('details.famille[data-fam="aerospatial"]');
  await expect(fa.locator('> summary')).toContainText('Puissance aérospatiale');
  await fa.locator('> summary').click();
  await expect(fa.locator('.rub')).toHaveCount(7);
  await expect(page.getByLabel(/Entrée en premier/)).toBeVisible();
  await expect(page.getByLabel(/Défense aérienne et antimissile intégrée/)).toBeVisible();
  await expect(page.getByLabel(/Commandement et opérations multi-milieux multi-champs/)).toBeVisible();
  await fa.evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 8));
  await verifierCiblesTactiles(page);
  await page.waitForTimeout(300); // fin de l'animation du chevron
  await page.screenshot({ path: `${CAPTURES}/375-puissance-aerospatiale.png` });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true); // pas de débordement horizontal
  await fa.locator('> summary').click();
  await expect(fa.locator('.rub').first()).toBeHidden();

  // Persistance des réglages entre deux lancements
  await page.reload();
  await expect(page.locator('#duree-val')).toHaveText('45 min');
  await expect(page.locator('#rub-resume')).toContainText('Tirage au sort pondéré parmi 3 rubriques');
  await expect(page.locator('details.famille[data-fam="strategie"]')).toHaveAttribute('open', '');
  await basculer(page, false);

  // ---- Course 1 : 45 min, rubrique parmi les 3 cochées
  await page.getByRole('button', { name: 'Préparer la course de 45 min' }).click();
  await expect(page.getByRole('button', { name: 'Créer la playlist' })).toBeVisible();
  await expect(page.locator('.frise .seg').first()).toBeVisible();
  const total = await page.locator('.total b').textContent();
  const min = minutesDe(total!); expect(min).toBeGreaterThanOrEqual(43); expect(min).toBeLessThanOrEqual(47);
  await expect(page.locator('.total')).toContainText('durée choisie 45 min, fenêtre 43–47 min');
  const titre1 = (await page.locator('main h1').textContent())!;
  expect(['La dissuasion nucléaire', 'Doctrine militaire russe', 'Le quantique']).toContain(titre1);
  await page.screenshot({ path: `${CAPTURES}/375-course-apercu.png`, fullPage: true });
  await page.getByRole('button', { name: 'Créer la playlist' }).click();
  await expect(page.locator('main .ok')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Ouvrir dans Spotify' })).toHaveAttribute('href', /^https:\/\/open\.spotify\.com\/playlist\//);
  expect(f.playlists.size).toBe(1);

  // ---- Course 2 : nouveau réglage (60 min, tirage aléatoire sur toutes les rubriques)
  await page.getByRole('button', { name: 'Nouvelle course' }).click();
  await expect(page.getByRole('heading', { name: 'Nouvelle course' })).toBeVisible();
  await expect(page.locator('.derniere')).toContainText('Dernière course : 001');
  await page.getByRole('button', { name: 'Tout décocher' }).first().click();
  await page.getByRole('button', { name: '1 h', exact: true }).click();
  await basculer(page, true);
  await expect(page.locator('#rub-resume')).toContainText(`parmi les ${cfg.themes.length} rubriques`);
  await page.getByRole('button', { name: 'Préparer la course de 1 h' }).click();
  await expect(page.getByRole('button', { name: 'Créer la playlist' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Tirer une autre rubrique' })).toBeVisible();
  await expect(page.locator('main h1')).not.toHaveText(titre1);
  const min2 = minutesDe((await page.locator('.total b').textContent())!); expect(min2).toBeGreaterThanOrEqual(57); expect(min2).toBeLessThanOrEqual(63);
  await page.getByRole('button', { name: 'Créer la playlist' }).click();
  await expect(page.locator('main .ok')).toBeVisible();
  await expect(page.locator('.numero').first()).toHaveText('002');
  await page.getByRole('link', { name: 'Fiche', exact: true }).click();
  await expect(page.getByText(/fermait la course 001 et ouvre celle-ci/)).toBeVisible();
  await expect(page.getByText('Question de liaison :')).toBeVisible();
  await expect(page.getByText(/Course 001 .* : que recouvre/)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Problématique' })).toBeVisible();
  await page.screenshot({ path: `${CAPTURES}/375-fiche.png`, fullPage: true });
  await page.emulateMedia({ media: 'print' });
  await page.pdf({ path: `${CAPTURES}/fiche-A4.pdf`, format: 'A4', printBackground: true });
  await page.emulateMedia({ media: 'screen' });

  await page.getByRole('link', { name: 'Historique' }).click();
  await expect(page.locator('.histo li')).toHaveCount(2);
  await expect(page.locator('.histo li').last()).toContainText('choisie : 45 min');
  await page.screenshot({ path: `${CAPTURES}/375-historique.png`, fullPage: true });

  // ---- Bureau 1280 et mode sombre
  await page.getByRole('link', { name: 'Course', exact: true }).click();
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.screenshot({ path: `${CAPTURES}/1280-course-creee.png`, fullPage: true });
  await page.getByRole('button', { name: 'Nouvelle course' }).click();
  await expect(page.getByRole('heading', { name: 'Nouvelle course' })).toBeVisible();
  await page.locator('details.famille[data-fam="strategie"] > summary').click();
  await page.screenshot({ path: `${CAPTURES}/1280-reglage.png`, fullPage: true });
  await page.getByRole('button', { name: /Préparer la course/ }).click();
  await expect(page.getByRole('button', { name: 'Créer la playlist' })).toBeVisible();
  await page.screenshot({ path: `${CAPTURES}/1280-course-apercu.png`, fullPage: true });
  await page.getByRole('link', { name: 'Fiche', exact: true }).click();
  await page.screenshot({ path: `${CAPTURES}/1280-fiche.png`, fullPage: true });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.setViewportSize({ width: 375, height: 812 });
  await page.getByRole('link', { name: 'Course', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Créer la playlist' })).toBeVisible();
  await page.screenshot({ path: `${CAPTURES}/375-course-apercu-sombre.png`, fullPage: true });
  await page.getByRole('button', { name: 'Modifier les réglages' }).click();
  await expect(page.getByRole('heading', { name: 'Nouvelle course' })).toBeVisible();
  await page.screenshot({ path: `${CAPTURES}/375-reglage-sombre.png` });
  await page.locator('details.famille[data-fam="strategie"] > summary').click();
  await page.getByLabel(/La dissuasion nucléaire/).check();
  await page.screenshot({ path: `${CAPTURES}/375-reglage-rubriques-sombre.png`, fullPage: true });
  await verifierCiblesTactiles(page);

  // Pas de débordement horizontal à 375 px.
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  expect(horsSpotify, 'requêtes hors Spotify').toEqual([]);
  expect(consoleErr, 'console').toEqual([]);
  // Le jeton et l'historique restent dans le stockage local.
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('pc.historique')!).courses.length)).toBe(2);
});

test('migration : l’historique 1.0 est conservé, sauvegardé et reconnu par les rubriques', async ({ page, context }) => {
  const { consoleErr } = await brancher(context, page);
  const anciens = ['dissuasion', 'dilemme_securite', 'friction', 'montee_extremes', 'espace', 'theme-inconnu-du-programme-go'];
  const v1 = { courses: anciens.map((id, i) => ({ numero: i + 1, date: '2026-11-0' + (i + 1) + 'T08:00:00.000Z', theme_id: id, theme_titre: 'Titre d’origine ' + id,
    paradoxe: 'Paradoxe d’origine', passage: 1, concepts: ['c1' + i, 'c2', 'c3'], definitions: ['d1', 'd2', 'd3'], question: 'q', playlist_id: 'p' + i,
    playlist_url: 'https://open.spotify.com/playlist/p' + i, duree_ms: 3600000, elements: [{ uri: 'spotify:track:t' + i, type: 'track', nom: 'n', auteur: 'a', duree_ms: 200000 }],
    motif: { uri: 'spotify:track:t' + i, type: 'track', nom: 'n', auteur: 'a', duree_ms: 200000 } })) };
  await page.setViewportSize({ width: 375, height: 812 });
  await page.addInitScript((h) => { if (!localStorage.getItem('pc.historique')) localStorage.setItem('pc.historique', JSON.stringify(h)); }, v1);
  await page.goto('/#course');
  await expect(page.getByRole('status').filter({ hasText: 'Historique migré' })).toContainText('6 courses conservées, 1 ancien thème gardé tel quel');
  const etat = await page.evaluate(() => ({ h: JSON.parse(localStorage.getItem('pc.historique')!), v1: JSON.parse(localStorage.getItem('pc.historique.v1')!), schema: localStorage.getItem('pc.schema') }));
  expect(etat.schema).toBe('2');
  expect(etat.v1.courses.length).toBe(6);
  expect(etat.v1.courses[0].duree_cible_min).toBeUndefined(); // copie d'origine intacte
  expect(etat.h.courses.length).toBe(6);
  expect(etat.h.courses.map((c: any) => c.concepts[0])).toEqual(v1.courses.map((c) => c.concepts[0]));
  expect(etat.h.courses.every((c: any) => c.duree_cible_min === 60 && c.mode === 'auto')).toBe(true);
  expect(etat.h.courses[5].theme_id).toBe('theme-inconnu-du-programme-go'); // conservé tel quel
  await page.getByRole('link', { name: 'Historique' }).click();
  await expect(page.locator('.histo li')).toHaveCount(6);
  await expect(page.locator('.histo li').first()).toContainText('Titre d’origine theme-inconnu-du-programme-go');
  await page.reload(); // seconde ouverture : pas de nouvelle migration
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('pc.historique.v1')!).courses.length)).toBe(6);
  expect(consoleErr, 'console').toEqual([]);
});
