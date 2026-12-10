import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { nieuweOmgeving, rewrite, zetModus } from './helpers.js';
import { UITBARSTING } from '../src/wachtrij.js';

// Dubbele tik versus twee toestellen op hetzelfde wifi, en een crawler die zich als gewone browser voordoet.

let o: Awaited<ReturnType<typeof nieuweOmgeving>>;
let ids: string[];
const IPHONE_18 = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
const IPHONE_17 = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const BASIS = Date.parse('2026-11-24T10:00:00Z');

before(async () => {
  o = await nieuweOmgeving();
  await zetModus(o, 'zeist', 'aan');
  const html = Array.from({ length: 12 }, (_, i) => `<a href="https://bedrijf${i}.nl">Bedrijf ${i}</a>`).join(' ');
  const r = await rewrite(o, { app: 'zeist', cms_item_id: 'rubriek', rubriek: 'Winkels', pagina_titel: 'Winkels', html });
  ids = r.json.links.map((l: { id: string }) => l.id);
  // De stand in het geheugen wordt opgeruimd op de klok; in de test loopt die mee met de kliks
  o.wachtrij.klok = () => BASIS + 60_000;
});
after(async () => o.opruimen());

function klik(link: string, sec: number, ip: string, ua = IPHONE_18, taal = 'nl-NL') {
  o.wachtrij.plaats({ linkId: link, appId: 1, ts: new Date(BASIS + sec * 1000), ip, ua, taal, bron: 'app', classificatie: 'normaal' });
}
async function schrijf() {
  for (let i = 0; i < 100 && o.wachtrij.diepte; i++) await o.wachtrij.flush(true);
}
async function kliks(waar: string, params: unknown[] = []) {
  const { rows } = await o.pool.query(`SELECT link_id, is_bot, is_dubbel, classificatie, ua_klasse, ip_hash FROM clicks WHERE ${waar} ORDER BY ts, id`, params);
  return rows as { link_id: string; is_bot: boolean; is_dubbel: boolean; classificatie: string; ua_klasse: string; ip_hash: string }[];
}

test('zelfde wifi: twee toestellen met een andere user-agent of taal tellen allebei, dezelfde tik binnen 10 s telt één keer', async () => {
  const wifi = '198.51.100.10';
  klik(ids[0], 0, wifi, IPHONE_18, 'nl-NL');   // toestel 1
  klik(ids[0], 2, wifi, IPHONE_17, 'nl-NL');   // toestel 2: zelfde soort toestel, andere versie
  klik(ids[0], 3, wifi, IPHONE_18, 'en-GB');   // toestel 3: zelfde versie, andere taal
  klik(ids[0], 4, wifi, IPHONE_18, 'nl-NL');   // toestel 1 nog een keer binnen 10 s: dubbele tik
  klik(ids[0], 9.9, wifi, IPHONE_18, 'nl-NL'); // nog steeds binnen 10 s na de eerste geldige tik
  klik(ids[0], 12, wifi, IPHONE_18, 'nl-NL');  // na 10 s: telt weer
  await schrijf();
  const rijen = await kliks('link_id = $1 AND ip_hash IS NOT NULL', [ids[0]]);
  assert.deepEqual(rijen.map((k) => k.is_dubbel), [false, false, false, true, true, false]);
  assert.ok(rijen.every((k) => !k.is_bot && k.classificatie === 'mens'));
  // Er wordt niets fijners opgeslagen dan voorheen: alle drie de toestellen hebben dezelfde ip_hash (adres + soort toestel)
  assert.equal(new Set(rijen.map((k) => k.ip_hash)).size, 1);
  assert.ok(rijen.every((k) => k.ua_klasse === 'ios_webview'));
});

test('de taal van het toestel komt mee met een klik op /r en een melding op /m', async () => {
  const r = await rewrite(o, { app: 'zeist', cms_item_id: 'taal', rubriek: 'Winkels', html: `<a href="https://taal.nl">Site</a> <a href="tel:0301112223">Bel</a>`, contact_meten: true });
  const [web, bel] = r.json.links.map((l: { id: string }) => l.id);
  const kop = (taal: string) => ({ host: 'go.zeistapp.nl', 'user-agent': IPHONE_18, 'accept-language': taal });
  for (const taal of ['nl-NL,nl;q=0.9', 'de-DE,de;q=0.9', 'nl-NL,nl;q=0.9']) {
    await o.app.inject({ method: 'GET', url: `/r/${web}`, headers: kop(taal), remoteAddress: '198.51.100.20' });
    await o.app.inject({ method: 'POST', url: `/m/${bel}`, headers: kop(taal), remoteAddress: '198.51.100.20' });
  }
  await schrijf();
  for (const id of [web, bel]) {
    const rijen = await kliks('link_id = $1', [id]);
    assert.deepEqual(rijen.map((k) => k.is_dubbel), [false, false, true], id);
  }
});

test('uitbarsting: 8 verschillende links binnen 60 s vanaf één toestel is automatisch verkeer, ook de eerdere kliks', async () => {
  const crawler = '192.0.2.77';
  // zeven links in een halve minuut: nog geen uitbarsting, de kliks staan als geldig in de database
  for (let i = 0; i < 7; i++) klik(ids[i], 100 + i * 5, crawler, CHROME, '');
  await schrijf();
  let rijen = await kliks('ip_hash = (SELECT ip_hash FROM clicks WHERE link_id = $1 AND ua_klasse = $2 LIMIT 1) AND ua_klasse <> $3', [ids[6], 'desktop', 'ios_webview']);
  assert.equal(rijen.length, 7);
  assert.ok(rijen.every((k) => !k.is_bot && k.classificatie === 'mens'));
  const hash = rijen[0].ip_hash;

  // de achtste link binnen dezelfde minuut: alles uit dat venster telt alsnog als automatisch verkeer
  klik(ids[7], 145, crawler, CHROME, '');
  // intussen klikt een gewone bezoeker op hetzelfde adres met een ander toestel: die blijft geldig
  klik(ids[7], 146, crawler, IPHONE_18, 'nl-NL');
  await schrijf();
  rijen = await kliks('ip_hash = $1', [hash]);
  assert.equal(rijen.length, 8);
  assert.ok(rijen.every((k) => k.is_bot && k.classificatie === 'bot' && k.ua_klasse === UITBARSTING), JSON.stringify(rijen));
  const gewoon = await kliks('link_id = $1 AND ua_klasse = $2 AND ts > $3', [ids[7], 'ios_webview', new Date(BASIS + 140_000).toISOString()]);
  assert.deepEqual(gewoon.map((k) => [k.is_bot, k.classificatie]), [[false, 'mens']]);

  // daarna telt het toestel nog tien minuten als automatisch verkeer, ook met een trager tempo
  klik(ids[8], 400, crawler, CHROME, '');
  klik(ids[0], 700, crawler, CHROME, '');
  // en na die tien minuten (gerekend vanaf de laatste klik) weer als gewone bezoeker
  klik(ids[1], 700 + 601, crawler, CHROME, '');
  await schrijf();
  const na = await kliks('ua_klasse IN ($1, $2) AND ts >= $3', [UITBARSTING, 'desktop', new Date(BASIS + 400_000).toISOString()]);
  assert.deepEqual(na.map((k) => [k.link_id, k.is_bot]), [[ids[8], true], [ids[0], true], [ids[1], false]]);
  assert.equal(o.wachtrij.tellers.uitbarsting, 10);

  // in de cijfers: geen enkele klik van de crawler is geldig, de gewone bezoeker wel
  const st = await o.app.inject({ method: 'GET', url: '/api/stats?app=zeist&van=2026-11-24&tot=2026-11-24&groep=link', headers: { 'x-api-key': 'test-admin-sleutel' } });
  const perLink = Object.fromEntries((st.json().rijen as { link_id: string; geldig: number; bots: number }[]).map((x) => [x.link_id, x]));
  assert.deepEqual([perLink[ids[7]].geldig, perLink[ids[7]].bots], [1, 1]);
  assert.deepEqual([perLink[ids[3]].geldig, perLink[ids[3]].bots], [0, 1]);
});

test('uitbarsting binnen één schrijfbatch: ook dan zijn alle kliks uit het venster automatisch verkeer', async () => {
  const ip = '192.0.2.88';
  for (let i = 0; i < 9; i++) klik(ids[i], 2000 + i * 3, ip, CHROME, 'en-US');
  await schrijf();
  const rijen = await kliks('ts >= $1 AND ts < $2', [new Date(BASIS + 2000_000).toISOString(), new Date(BASIS + 2100_000).toISOString()]);
  assert.equal(rijen.length, 9);
  assert.ok(rijen.every((k) => k.is_bot && k.ua_klasse === UITBARSTING));
});

test('gewone bezoekers worden niet geraakt', async () => {
  const van = BASIS + 3000_000;
  // zeven verschillende links in één minuut
  for (let i = 0; i < 7; i++) klik(ids[i], 3000 + i * 8, '203.0.113.101', IPHONE_18);
  // acht verschillende links, verspreid over twee minuten (nooit acht binnen 60 s)
  for (let i = 0; i < 8; i++) klik(ids[i], 3000 + i * 15, '203.0.113.102', IPHONE_18);
  // twee toestellen op hetzelfde wifi, elk vier verschillende links in een halve minuut: samen acht, maar per toestel vier
  for (let i = 0; i < 4; i++) klik(ids[i], 3000 + i * 7, '203.0.113.103', IPHONE_18);
  for (let i = 4; i < 8; i++) klik(ids[i], 3000 + i * 3, '203.0.113.103', IPHONE_17);
  // tien keer dezelfde link, elke 11 s: één link, dus geen uitbarsting (en geen dubbele tik)
  for (let i = 0; i < 10; i++) klik(ids[11], 3000 + i * 11, '203.0.113.104', IPHONE_18);
  await schrijf();
  const rijen = await kliks('ts >= $1 AND ts < $2', [new Date(van).toISOString(), new Date(van + 300_000).toISOString()]);
  assert.equal(rijen.length, 7 + 8 + 8 + 10);
  assert.ok(rijen.every((k) => !k.is_bot && !k.is_dubbel && k.classificatie === 'mens'), JSON.stringify(rijen.filter((k) => k.is_bot || k.is_dubbel)));
});

test('mislukte schrijfactie: dezelfde batch wordt opnieuw beoordeeld, zonder dubbele rijen of verschoven stand', async () => {
  const ip = '192.0.2.99';
  const w = o.wachtrij as unknown as { schrijf: (...a: unknown[]) => Promise<void> };
  const echt = w.schrijf.bind(o.wachtrij);
  let keer = 0;
  w.schrijf = async (...a: unknown[]) => {
    if (keer++ === 0) throw new Error('database even weg');
    return echt(...a);
  };
  try {
    for (let i = 0; i < 7; i++) klik(ids[i], 5000 + i * 4, ip, CHROME, 'fr-FR');
    assert.equal(await o.wachtrij.flush(true), false);
    assert.equal(o.wachtrij.diepte, 7);
    await schrijf();
  } finally {
    w.schrijf = echt;
  }
  const periode = [new Date(BASIS + 5000_000).toISOString(), new Date(BASIS + 5100_000).toISOString()];
  let rijen = await kliks('ts >= $1 AND ts < $2', periode);
  assert.equal(rijen.length, 7);
  assert.ok(rijen.every((k) => !k.is_bot), 'zeven links: de mislukte poging mag niet als extra kliks hebben meegeteld');
  klik(ids[7], 5000 + 40, ip, CHROME, 'fr-FR');
  await schrijf();
  rijen = await kliks('ts >= $1 AND ts < $2', periode);
  assert.deepEqual([rijen.length, rijen.filter((k) => k.is_bot).length], [8, 8]);
});

test('uitbarstingsregel is uit te zetten en instelbaar', async () => {
  const opties = (o.wachtrij as unknown as { opties: { uitbarsting?: { links: number; vensterMs: number; blokMs: number } } }).opties;
  const oud = opties.uitbarsting;
  assert.deepEqual(oud, { links: 8, vensterMs: 60_000, blokMs: 600_000 });
  try {
    opties.uitbarsting = { links: 0, vensterMs: 60_000, blokMs: 600_000 };
    for (let i = 0; i < 10; i++) klik(ids[i], 7000 + i, '192.0.2.111', CHROME, 'it-IT');
    await schrijf();
    let rijen = await kliks('ts >= $1 AND ts < $2', [new Date(BASIS + 7000_000).toISOString(), new Date(BASIS + 7100_000).toISOString()]);
    assert.ok(rijen.length === 10 && rijen.every((k) => !k.is_bot));
    opties.uitbarsting = { links: 3, vensterMs: 10_000, blokMs: 20_000 };
    for (let i = 0; i < 3; i++) klik(ids[i], 8000 + i * 2, '192.0.2.112', CHROME, 'it-IT');
    await schrijf();
    rijen = await kliks('ts >= $1 AND ts < $2', [new Date(BASIS + 8000_000).toISOString(), new Date(BASIS + 8100_000).toISOString()]);
    assert.ok(rijen.length === 3 && rijen.every((k) => k.is_bot));
  } finally {
    opties.uitbarsting = oud;
  }
});
