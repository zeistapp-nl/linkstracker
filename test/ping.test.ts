import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { nieuweOmgeving, rewrite, zetModus, H } from './helpers.js';
import { config } from '../src/config.js';

// Ontvangstadres POST /p/:id voor het kenmerk ping op bel- en maillinks

let o: Awaited<ReturnType<typeof nieuweOmgeving>>;
let belId: string;
let mailId: string;
let webId: string;
let gmBelId: string;

// Zo meldt de app zich bij een ping (gemeten in de proef van 30-11-2026 in de TemplateApp)
const IPHONE_APP = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
const ANDROID_APP = 'Mozilla/5.0 (Linux; Android 14; SM-A528B Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/158.0.8127.46 Mobile Safari/537.36';
const PING_VAN = 'file:///private/var/containers/Bundle/Application/GEHEIM-TOESTEL-1234/BusinessApps.app/';

async function pagina(omgeving: typeof o, app: string, cmsItemId: string, html: string) {
  process.env.CONTACT_TRACKEN = 'aan';
  try {
    const r = await rewrite(omgeving, { app, cms_item_id: cmsItemId, rubriek: 'Diensten', pagina_titel: 'Praktijk X', html });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    return r.json.links.map((l: { id: string }) => l.id) as string[];
  } finally {
    delete process.env.CONTACT_TRACKEN;
  }
}

before(async () => {
  o = await nieuweOmgeving();
  await zetModus(o, 'zeist', 'aan');
  await zetModus(o, 'gooisemeren', 'aan');
  [belId, mailId, webId] = await pagina(o, 'zeist', '1', `<a href="tel:0306923677">Bel</a> <a href="mailto:info@praktijk.nl">Mail</a> <a href="https://praktijk.nl">Site</a>`);
  [gmBelId] = await pagina(o, 'gooisemeren', '1', `<a href="tel:0356000000">Bel</a>`);
});
after(async () => o.opruimen());

let bezoeker = 0;
/** Verstuurt een ping zoals de app dat doet. Elke aanroep is een andere bezoeker, tenzij ip is opgegeven. */
function ping(id: string, opties: { headers?: Record<string, string | undefined>; payload?: string | null; ip?: string; host?: string; q?: string; methode?: string } = {}, omgeving = o) {
  const headers: Record<string, string> = {
    host: opties.host ?? 'go.zeistapp.nl',
    'user-agent': IPHONE_APP,
    'content-type': 'text/ping',
    'ping-from': PING_VAN,
    'ping-to': 'tel:0306923677',
    'x-forwarded-for': opties.ip ?? `203.0.113.${++bezoeker}`,
  };
  for (const [k, v] of Object.entries(opties.headers ?? {})) {
    if (v === undefined) delete headers[k]; else headers[k] = v;
  }
  const payload = opties.payload === null ? undefined : opties.payload ?? 'PING';
  return omgeving.app.inject({ method: (opties.methode ?? 'POST') as 'POST', url: `/p/${id}${opties.q ?? ''}`, headers, ...(payload === undefined ? {} : { payload }) });
}

const stand = (omgeving = o) => omgeving.wachtrij.tellers.ontvangen + omgeving.wachtrij.tellers.ping_genegeerd;
/** Het antwoord gaat weg vóór het tellen. Wacht tot er `aantal` meldingen zijn beoordeeld en schrijf de wachtrij weg. */
async function verwerkt(vanaf: number, aantal: number, omgeving = o) {
  for (let i = 0; i < 400 && stand(omgeving) < vanaf + aantal; i++) await new Promise((r) => setTimeout(r, 5));
  assert.equal(stand(omgeving), vanaf + aantal, 'aantal beoordeelde meldingen');
  for (let i = 0; i < 100 && omgeving.wachtrij.diepte; i++) await omgeving.wachtrij.flush(true);
}
const kliks = async (linkId: string) =>
  (await o.pool.query(`SELECT classificatie, ua_klasse, is_bot, is_dubbel, bron FROM clicks WHERE link_id = $1 ORDER BY id`, [linkId])).rows;

test('melding vanuit de app op iPhone: direct 204 zonder inhoud, geteld als geldige klik', async () => {
  const voor = stand();
  const r = await ping(belId);
  assert.equal(r.statusCode, 204);
  assert.equal(r.body, '');
  assert.match(String(r.headers['cache-control']), /no-store/);
  assert.equal(r.headers.location, undefined);
  await verwerkt(voor, 1);
  assert.deepEqual(await kliks(belId), [{ classificatie: 'mens', ua_klasse: 'ios_webview', is_bot: false, is_dubbel: false, bron: 'app' }]);
});

test('melding vanuit de app op Android, bij een maillink', async () => {
  const voor = stand();
  const r = await ping(mailId, { headers: { 'user-agent': ANDROID_APP, 'ping-to': 'mailto:info@praktijk.nl', 'ping-from': undefined } });
  assert.equal(r.statusCode, 204);
  await verwerkt(voor, 1);
  assert.deepEqual(await kliks(mailId), [{ classificatie: 'mens', ua_klasse: 'android_webview', is_bot: false, is_dubbel: false, bron: 'app' }]);
});

test('dubbele tik binnen 30 seconden en automatisch verkeer worden herkend, net als bij /r/', async () => {
  const voor = stand();
  await ping(mailId, { ip: '198.51.100.7' });
  await ping(mailId, { ip: '198.51.100.7' });                                   // zelfde bezoeker, direct nog eens
  await ping(mailId, { headers: { 'user-agent': 'curl/8.7.1' } });               // automatisch
  await ping(mailId, { headers: { 'user-agent': '' } });                         // zonder naam: automatisch
  await ping(mailId, { headers: { 'user-agent': 'Mozilla/5.0 (Macintosh) HeadlessChrome/148.0 Safari/537.36' } });
  await verwerkt(voor, 5);
  const rijen = (await kliks(mailId)).slice(1);
  assert.deepEqual(rijen.map((k) => [k.classificatie, k.is_bot, k.is_dubbel]),
    [['mens', false, false], ['mens', false, true], ['bot', true, false], ['bot', true, false], ['bot', true, false]]);
  const s = await o.app.inject({ method: 'GET', url: `/api/stats?van=2000-01-01&tot=2099-12-31&groep=link`, headers: H });
  const mail = s.json().rijen.find((x: { link_id: string }) => x.link_id === mailId);
  assert.deepEqual([mail.totaal, mail.geldig, mail.dubbel, mail.bots], [6, 2, 1, 3]);
});

test('onbekend of ongeldig id: 204, alleen een teller, geen klik', async () => {
  const voor = stand();
  const { ontvangen, ping_genegeerd } = o.wachtrij.tellers;
  const { rows: [{ n }] } = await o.pool.query(`SELECT count(*)::int n FROM clicks`);
  for (const id of ['ZZZZZZZZ', 'kort', 'veel-te-lang-en-met-streepjes', 'AAAA%20AAA']) {
    const r = await ping(id);
    assert.equal(r.statusCode, 204, id);
    assert.equal(r.body, '');
  }
  await verwerkt(voor, 4);
  assert.equal(o.wachtrij.tellers.ontvangen, ontvangen);
  assert.equal(o.wachtrij.tellers.ping_genegeerd, ping_genegeerd + 4);
  assert.equal((await o.pool.query(`SELECT count(*)::int n FROM clicks`)).rows[0].n, n);
});

test('uitgeschakelde link en het id van een weblink: 204, alleen een teller, geen klik', async () => {
  const [uitId] = await pagina(o, 'zeist', 'uit', `<a href="tel:0301111111">Bel</a>`);
  await o.app.inject({ method: 'PATCH', url: `/api/links/${uitId}`, headers: H, payload: { actief: false } });
  const voor = stand();
  const { ontvangen, ping_genegeerd } = o.wachtrij.tellers;
  assert.equal((await ping(uitId)).statusCode, 204);
  assert.equal((await ping(webId)).statusCode, 204);
  await verwerkt(voor, 2);
  assert.equal(o.wachtrij.tellers.ontvangen, ontvangen);
  assert.equal(o.wachtrij.tellers.ping_genegeerd, ping_genegeerd + 2);
  assert.deepEqual(await kliks(uitId), []);
  assert.deepEqual(await kliks(webId), []);
  // De teller komt per dag in de database, zodat hij in /api/status te zien is
  await o.wachtrij.schrijfTellers();
  const m = await o.pool.query(`SELECT waarde FROM metriek_dag WHERE sleutel = 'ping_genegeerd'`);
  assert.ok(Number(m.rows[0].waarde) >= 2);
});

test('andere methodes dan POST tellen nooit als klik', async () => {
  const voor = stand();
  for (const methode of ['GET', 'HEAD', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']) {
    const r = await ping(belId, { methode, payload: null, headers: { 'content-type': undefined } });
    assert.equal(r.statusCode, 405, methode);
    assert.equal(r.headers.allow, 'POST');
    assert.equal(r.headers.location, undefined);
  }
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(stand(), voor, 'geen melding beoordeeld');
  assert.equal(o.wachtrij.diepte, 0);
});

test('de inhoud van het verzoek doet er niet toe: altijd 204', async () => {
  const voor = stand();
  const gevallen: Parameters<typeof ping>[1][] = [
    { payload: null, headers: { 'content-type': undefined } },                 // helemaal leeg
    { payload: 'PING', headers: { 'content-type': undefined } },               // zonder soort
    { payload: '{dit is geen json', headers: { 'content-type': 'application/json' } },
    { payload: 'tekst', headers: { 'content-type': 'text/plain' } },
    { payload: 'a=1&b=2', headers: { 'content-type': 'application/x-www-form-urlencoded' } },
    { payload: 'x'.repeat(100_000) },                                          // veel groter dan een echte ping
  ];
  for (const g of gevallen) {
    const r = await ping(belId, g);
    assert.equal(r.statusCode, 204, JSON.stringify(g).slice(0, 80));
    assert.equal(r.body, '');
  }
  await verwerkt(voor, gevallen.length);
});

test('adres waarop de melding binnenkomt wordt beoordeeld zoals bij /r/', async () => {
  const laatste = async (id: string) => (await kliks(id)).at(-1)!.classificatie;
  let voor = stand();
  await ping(belId, { host: 'go.gooisemerenapp.nl' });                           // link van Zeist via het adres van een andere app
  await verwerkt(voor, 1);
  assert.equal(await laatste(belId), 'domein_mismatch');
  voor = stand();
  await ping(belId, { host: 'linkstracker-production.up.railway.app' });         // nog geen gedeeld adres ingesteld
  await verwerkt(voor, 1);
  assert.equal(await laatste(belId), 'neutrale_host');
  o.cache.publiekDomein = 'linkstracker-production.up.railway.app';
  try {
    voor = stand();
    await ping(belId, { host: 'linkstracker-production.up.railway.app' });
    await ping(gmBelId, { host: 'linkstracker-production.up.railway.app:443' });
    await verwerkt(voor, 2);
    assert.equal(await laatste(belId), 'mens');
    assert.equal(await laatste(gmBelId), 'mens');
  } finally {
    o.cache.publiekDomein = '';
  }
});

test('bron in het adres wordt meegenomen en kan niets anders beïnvloeden', async () => {
  const voor = stand();
  await ping(gmBelId, { host: 'go.gooisemerenapp.nl', q: '?b=nieuwsbrief' });
  await ping(gmBelId, { host: 'go.gooisemerenapp.nl', q: '?b=https://kwaad.nl&url=https://kwaad.nl' });
  await verwerkt(voor, 2);
  assert.deepEqual((await kliks(gmBelId)).slice(-2).map((k) => k.bron), ['nieuwsbrief', 'onbekend']);
});

test('privacy: niets uit de kopregels Ping-From en Ping-To, geen IP-adres en geen volledige toestelnaam in de database', async () => {
  for (const tabel of ['clicks', 'fouten', 'metriek_dag']) {
    const { rows } = await o.pool.query(`SELECT row_to_json(t)::text AS rij FROM ${tabel} t`);
    for (const r of rows) {
      assert.ok(!/GEHEIM|BusinessApps|file:|tel:|mailto:|203\.0\.113|198\.51\.100|Mozilla/i.test(r.rij), `${tabel}: ${r.rij}`);
    }
  }
});

test('database onbereikbaar: toch 204, de klik blijft bewaard en wordt later opgeslagen', async () => {
  const { rows: [{ n: eerst }] } = await o.pool.query(`SELECT count(*)::int n FROM clicks`);
  const echteQuery = o.pool.query.bind(o.pool);
  const echteConnect = o.pool.connect.bind(o.pool);
  const voor = stand();
  (o.pool as unknown as { query: unknown }).query = async () => { throw new Error('verbinding verbroken'); };
  (o.pool as unknown as { connect: unknown }).connect = async () => { throw new Error('verbinding verbroken'); };
  try {
    assert.equal((await ping(belId)).statusCode, 204);
    // Onbekend id terwijl de database weg is: niet te beoordelen, dus geen klik en geen foutmelding
    assert.equal((await ping('QQQQQQQQ')).statusCode, 204);
    for (let i = 0; i < 400 && stand() < voor + 2; i++) await new Promise((r) => setTimeout(r, 5));
    assert.equal(stand(), voor + 2);
    assert.equal(await o.wachtrij.flush(true), false);
    assert.equal(o.wachtrij.diepte, 1, 'klik blijft bewaard');
  } finally {
    (o.pool as unknown as { query: unknown }).query = echteQuery;
    (o.pool as unknown as { connect: unknown }).connect = echteConnect;
  }
  for (let i = 0; i < 100 && o.wachtrij.diepte; i++) await o.wachtrij.flush(true);
  assert.equal((await o.pool.query(`SELECT count(*)::int n FROM clicks`)).rows[0].n, eerst + 1);
});

test('volle wachtrij: de melding wordt geteld als verworpen, het antwoord blijft 204', async () => {
  const w = o.wachtrij as unknown as { opties: { max: number } };
  const oud = w.opties.max;
  const verworpen = o.wachtrij.tellers.verworpen;
  const voor = stand();
  w.opties.max = 0;
  try {
    assert.equal((await ping(belId)).statusCode, 204);
    for (let i = 0; i < 400 && stand() < voor + 1; i++) await new Promise((r) => setTimeout(r, 5));
  } finally {
    w.opties.max = oud;
  }
  assert.equal(o.wachtrij.tellers.verworpen, verworpen + 1);
});

test('integriteit: ontvangen = opgeslagen + verworpen, ook met meldingen erbij', async () => {
  for (let i = 0; i < 100 && o.wachtrij.diepte; i++) await o.wachtrij.flush(true);
  const t = o.wachtrij.tellers;
  assert.equal(t.ontvangen, t.opgeslagen + t.verworpen);
  assert.equal((await o.pool.query(`SELECT count(*)::int n FROM clicks`)).rows[0].n, t.opgeslagen);
});

test('echte verbinding: pings zoals een browser ze stuurt, achter elkaar op dezelfde verbinding', async () => {
  // De andere tests gaan buiten het netwerk om; hier loopt het verzoek door een echte HTTP-verbinding
  const adres = await o.app.listen({ port: 0, host: '127.0.0.1' });
  const agent = new http.Agent({ keepAlive: true, maxSockets: 1 });
  const stuur = (id: string, inhoud: string) => new Promise<{ status: number; body: string }>((resolve, reject) => {
    const req = http.request(`${adres}/p/${id}`, {
      method: 'POST', agent,
      headers: { 'Content-Type': 'text/ping', 'Ping-From': PING_VAN, 'Ping-To': 'tel:0306923677', 'Cache-Control': 'max-age=0', 'User-Agent': IPHONE_APP, 'X-Forwarded-For': `203.0.113.${++bezoeker}` },
    }, (res) => {
      let body = '';
      res.on('data', (d) => { body += d; });
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
    });
    req.on('error', reject);
    req.end(inhoud);
  });
  const voor = stand();
  const { rows: [{ n: eerst }] } = await o.pool.query(`SELECT count(*)::int n FROM clicks`);
  try {
    assert.deepEqual(await stuur(belId, 'PING'), { status: 204, body: '' });
    assert.deepEqual(await stuur(mailId, 'x'.repeat(300_000)), { status: 204, body: '' });
    assert.deepEqual(await stuur('ZZZZZZZZ', 'PING'), { status: 204, body: '' });
    assert.deepEqual(await stuur(belId, 'PING'), { status: 204, body: '' });
  } finally {
    agent.destroy();
  }
  await verwerkt(voor, 4);
  assert.equal((await o.pool.query(`SELECT count(*)::int n FROM clicks`)).rows[0].n, eerst + 3);
});

test('snelheidsbegrenzing: zelfde limiet als /r/, en meldingen gaan nooit ten koste van de redirects', async () => {
  const oud = config.rateLimitRedirect;
  config.rateLimitRedirect = 3;
  const e = await nieuweOmgeving();
  config.rateLimitRedirect = oud;
  try {
    await zetModus(e, 'zeist', 'aan');
    const [bel, web] = await pagina(e, 'zeist', '1', `<a href="tel:0306923677">Bel</a> <a href="https://praktijk.nl">Site</a>`);
    const codes: number[] = [];
    for (let i = 0; i < 5; i++) codes.push((await ping(bel, { ip: '203.0.113.200' }, e)).statusCode);
    assert.deepEqual(codes, [204, 204, 204, 429, 429]);
    // Een andere bezoeker heeft zijn eigen limiet
    assert.equal((await ping(bel, { ip: '203.0.113.201' }, e)).statusCode, 204);
    // De bezoeker die te veel meldingen stuurde kan gewoon doorklikken op een weblink
    const r = await e.app.inject({ method: 'GET', url: `/r/${web}`, headers: { host: 'go.zeistapp.nl', 'user-agent': IPHONE_APP, 'x-forwarded-for': '203.0.113.200' } });
    assert.equal(r.statusCode, 302);
    // en omgekeerd: /r/ heeft dezelfde limiet
    const rcodes: number[] = [r.statusCode];
    for (let i = 0; i < 3; i++) rcodes.push((await e.app.inject({ method: 'GET', url: `/r/${web}`, headers: { host: 'go.zeistapp.nl', 'user-agent': IPHONE_APP, 'x-forwarded-for': '203.0.113.200' } })).statusCode);
    assert.deepEqual(rcodes, [302, 302, 302, 429]);
    // Geweigerde meldingen zijn niet geteld
    for (let i = 0; i < 400 && stand(e) < 4; i++) await new Promise((res) => setTimeout(res, 5));
    assert.equal(stand(e), 4 + 3, 'drie meldingen van de eerste bezoeker, één van de tweede en drie redirects');
  } finally {
    await e.opruimen();
  }
});
