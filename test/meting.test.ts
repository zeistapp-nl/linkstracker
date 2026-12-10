import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { nieuweOmgeving, rewrite, zetModus, H } from './helpers.js';
import { alleenHrefsGewijzigd } from '../src/html.js';
import { contactLink } from '../src/url.js';

let o: Awaited<ReturnType<typeof nieuweOmgeving>>;
before(async () => {
  o = await nieuweOmgeving();
  await zetModus(o, 'zeist', 'aan');
});
after(async () => o.opruimen());

const basis = { app: 'zeist', rubriek: 'Horeca & Verblijf', pagina_titel: 'De Hoefslag' };
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';

async function kliks(linkId: string) {
  await o.wachtrij.flush(true);
  const { rows } = await o.pool.query(`SELECT is_bot, is_dubbel, classificatie, bron FROM clicks WHERE link_id = $1 ORDER BY id`, [linkId]);
  return rows;
}

test('bel- en maillinks worden herkend en genormaliseerd', () => {
  assert.deepEqual(contactLink('tel:030 - 123 45 67'), { soort: 'bellen', sleutel: 'tel:0301234567' });
  assert.deepEqual(contactLink('TEL:+31%2030%201234567'), { soort: 'bellen', sleutel: 'tel:+31301234567' });
  assert.deepEqual(contactLink('tel:(030)1234567;ext=12'), { soort: 'bellen', sleutel: 'tel:0301234567' });
  assert.deepEqual(contactLink('tel:0612345678?text=Aanvraag%2024%20uur'), { soort: 'bellen', sleutel: 'tel:0612345678' });
  assert.deepEqual(contactLink('mailto:Info@Voorbeeld.nl?subject=Vraag'), { soort: 'mailen', sleutel: 'mailto:info@voorbeeld.nl' });
  assert.equal(contactLink('tel:'), null);
  assert.equal(contactLink('mailto:'), null);
  assert.equal(contactLink('mailto:a@x.nl,b@y.nl'), null);
  assert.equal(contactLink('https://voorbeeld.nl'), null);
});

test('zonder contact_meten blijven bel- en maillinks ongemoeid', async () => {
  const html = `<a href="tel:0301234567">Bel</a> <a href="mailto:info@voorbeeld.nl">Mail</a>`;
  const r = await rewrite(o, { ...basis, cms_item_id: 'uit', html });
  assert.equal(r.json.gewijzigd, 0);
  assert.equal(r.json.html, html);
  const n = await o.pool.query(`SELECT count(*)::int AS n FROM links WHERE cms_item_id = 'uit'`);
  assert.equal(n.rows[0].n, 0);
});

test('met contact_meten: href blijft staan, link krijgt een meetadres, weblink wordt gewoon doorgestuurd', async () => {
  const html = `<p><a class="knop" href="tel:030 123 45 67" target="_self">Bel ons</a>
    <a href='mailto:info@voorbeeld.nl?subject=Vraag'>Mail</a> <a href="https://voorbeeld.nl">Site</a></p>`;
  const r = await rewrite(o, { ...basis, cms_item_id: 'aan', html, contact_meten: true });
  assert.equal(r.status, 200);
  assert.equal(r.json.gewijzigd, 3);
  assert.equal(r.json.nieuw, 3);
  const [bel, mail, site] = r.json.links;
  assert.deepEqual([bel.soort, mail.soort, site.soort], ['bellen', 'mailen', 'web']);
  assert.equal(bel.doel_url, 'tel:030 123 45 67');
  assert.ok(r.json.html.includes(`<a class="knop" href="tel:030 123 45 67" ping="https://go.zeistapp.nl/m/${bel.id}" target="_self">Bel ons</a>`));
  assert.ok(r.json.html.includes(`<a href='mailto:info@voorbeeld.nl?subject=Vraag' ping="https://go.zeistapp.nl/m/${mail.id}">Mail</a>`));
  assert.ok(r.json.html.includes(`<a href="https://go.zeistapp.nl/r/${site.id}">Site</a>`));
  const { rows } = await o.pool.query(`SELECT soort, sleutel_url FROM links WHERE cms_item_id = 'aan' ORDER BY soort`);
  assert.deepEqual(rows, [
    { soort: 'bellen', sleutel_url: 'tel:0301234567' },
    { soort: 'mailen', sleutel_url: 'mailto:info@voorbeeld.nl' },
    { soort: 'web', sleutel_url: 'https://voorbeeld.nl' },
  ]);

  // Opnieuw verwerken van de al verwerkte pagina: zelfde id's, HTML blijft byte-voor-byte gelijk
  const r2 = await rewrite(o, { ...basis, cms_item_id: 'aan', html: r.json.html, contact_meten: true });
  assert.equal(r2.json.html, r.json.html);
  assert.equal(r2.json.nieuw, 0);
  assert.equal(r2.json.links[0].id, bel.id);
  assert.equal(r2.json.links[0].status, 'bestaand');
});

test('tweede belknop met hetzelfde nummer krijgt een eigen id; een vreemd ping-attribuut blijft staan', async () => {
  const html = `<a href="tel:0301234567">Boven</a> <a href="tel:030-1234567">Onder</a>
    <a href="tel:0309999999" ping="https://elders.example/p">Anders</a>`;
  const r = await rewrite(o, { ...basis, cms_item_id: 'dubbel', html, contact_meten: true });
  assert.equal(r.json.gewijzigd, 2);
  assert.notEqual(r.json.links[0].id, r.json.links[1].id);
  assert.equal(r.json.links[2].reden, 'bestaand_ping_attribuut');
  assert.ok(r.json.html.includes(`<a href="tel:0309999999" ping="https://elders.example/p">Anders</a>`));
  assert.equal(r.json.waarschuwingen.length, 1);
});

test('veiligheidscontrole: alleen eigen meetadressen mogen bijkomen', () => {
  const eigen = (w: string) => w.startsWith('https://go.zeistapp.nl/m/');
  const origineel = `<a href="tel:030">Bel</a>`;
  assert.ok(alleenHrefsGewijzigd(origineel, `<a href="tel:030" ping="https://go.zeistapp.nl/m/Abcdefgh">Bel</a>`, eigen));
  assert.ok(!alleenHrefsGewijzigd(origineel, `<a href="tel:030" ping="https://elders.example/m/Abcdefgh">Bel</a>`, eigen));
  assert.ok(!alleenHrefsGewijzigd(origineel, `<a href="tel:030" ping="https://go.zeistapp.nl/m/Abcdefgh">Bel!</a>`, eigen));
  assert.ok(!alleenHrefsGewijzigd(origineel, `<a href="tel:030" ping="https://go.zeistapp.nl/m/Abcdefgh">Bel</a>`), 'zonder meetadressen telt elk ping-attribuut als wijziging');
});

test('melding op het meetadres wordt als klik geteld; alleen POST telt', async () => {
  const r = await rewrite(o, { ...basis, cms_item_id: 'meld', html: `<a href="tel:0301234567">Bel</a>`, contact_meten: true });
  const id = r.json.links[0].id;
  const kop = { host: 'go.zeistapp.nl', 'user-agent': IPHONE };
  // ping-attribuut: POST met text/ping
  const ping = await o.app.inject({ method: 'POST', url: `/m/${id}`, headers: { ...kop, 'content-type': 'text/ping' }, payload: 'PING', remoteAddress: '203.0.113.10' });
  assert.equal(ping.statusCode, 204);
  assert.equal(ping.body, '');
  assert.equal(ping.headers.location, undefined);
  assert.equal(ping.headers['cache-control'], 'no-store, max-age=0');
  // sendBeacon zonder inhoud, en een willekeurig type met onzin als inhoud
  const beacon = await o.app.inject({ method: 'POST', url: `/m/${id}`, headers: kop, remoteAddress: '203.0.113.11' });
  assert.equal(beacon.statusCode, 204);
  const json = await o.app.inject({ method: 'POST', url: `/m/${id}`, headers: { ...kop, 'content-type': 'application/json' }, payload: 'geen json', remoteAddress: '203.0.113.12' });
  assert.equal(json.statusCode, 204);
  // het adres opvragen is geen melding: 405 en geen klik
  const get = await o.app.inject({ method: 'GET', url: `/m/${id}`, headers: kop, remoteAddress: '203.0.113.13' });
  assert.equal(get.statusCode, 405);
  assert.equal(get.headers.allow, 'POST');
  const rijen = await kliks(id);
  assert.equal(rijen.length, 3);
  assert.ok(rijen.every((k) => !k.is_bot && !k.is_dubbel && k.classificatie === 'mens' && k.bron === 'app'));
});

test('dubbele melding binnen het venster, bot en onbekend id', async () => {
  const r = await rewrite(o, { ...basis, cms_item_id: 'dub', html: `<a href="mailto:info@voorbeeld.nl">Mail</a>`, contact_meten: true });
  const id = r.json.links[0].id;
  const kop = { host: 'go.zeistapp.nl', 'user-agent': IPHONE };
  await o.app.inject({ method: 'POST', url: `/m/${id}`, headers: kop, remoteAddress: '203.0.113.20' });
  await o.app.inject({ method: 'POST', url: `/m/${id}`, headers: kop, remoteAddress: '203.0.113.20' });
  await o.app.inject({ method: 'POST', url: `/m/${id}`, headers: { host: 'go.zeistapp.nl', 'user-agent': 'curl/8.14.1' }, remoteAddress: '203.0.113.21' });
  await o.app.inject({ method: 'POST', url: `/m/${id}`, headers: { host: 'go.zeistapp.nl', 'user-agent': 'Mozilla/5.0' }, remoteAddress: '203.0.113.22' });
  const rijen = await kliks(id);
  assert.deepEqual(rijen.map((k) => [k.is_bot, k.is_dubbel]), [[false, false], [false, true], [true, false], [true, false]]);
  const onbekend = await o.app.inject({ method: 'POST', url: '/m/ZZZZZZZZ', headers: kop });
  assert.equal(onbekend.statusCode, 404);
  const fout = await o.app.inject({ method: 'POST', url: '/m/te-kort', headers: kop });
  assert.equal(fout.statusCode, 404);
});

test('statistieken per soort, en de dode-linkcontrole slaat bel- en maillinks over', async () => {
  const vandaag = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Amsterdam' }).format(new Date());
  const s = await o.app.inject({ method: 'GET', url: `/api/stats?van=${vandaag}&tot=${vandaag}&groep=app,soort`, headers: H });
  assert.equal(s.statusCode, 200);
  const perSoort = Object.fromEntries(s.json().rijen.map((x: { soort: string; geldig: number }) => [x.soort, x.geldig]));
  assert.equal(perSoort.bellen, 3);
  assert.equal(perSoort.mailen, 1);
  const week = await o.app.inject({ method: 'GET', url: `/api/rapport/week?van=${vandaag}&tot=${vandaag}`, headers: H });
  assert.ok(week.json().per_soort.some((x: { soort: string }) => x.soort === 'bellen'));
  assert.deepEqual(week.json().per_soort_vorige, []);
  const alleenBel = await o.app.inject({ method: 'GET', url: '/api/links?soort=bellen&limit=1000', headers: H });
  assert.ok(alleenBel.json().links.length >= 1 && alleenBel.json().links.every((l: { soort: string }) => l.soort === 'bellen'));
  assert.ok(week.json().detail.every((x: { soort: string }) => ['bellen', 'mailen'].includes(x.soort)));
  const { rows } = await o.pool.query(
    `SELECT count(*)::int AS n FROM links l WHERE l.actief AND l.soort = 'web'`);
  const controle = await o.app.inject({ method: 'POST', url: '/api/broken-links/check', headers: H, payload: { aantal: 1000 } });
  assert.equal(controle.statusCode, 200);
  const gecontroleerd = await o.pool.query(`SELECT count(*)::int AS n FROM link_controles k JOIN links l ON l.id = k.link_id WHERE l.soort <> 'web'`);
  assert.equal(gecontroleerd.rows[0].n, 0);
  assert.ok(rows[0].n >= 1);
});

test('linkcontrole raakt een link niet twee keer binnen een uur', async () => {
  const voor = await o.pool.query(`SELECT link_id, gecontroleerd FROM link_controles ORDER BY link_id`);
  assert.ok(voor.rows.length >= 1);
  const r = await o.app.inject({ method: 'POST', url: '/api/broken-links/check', headers: H, payload: { aantal: 1000 } });
  assert.equal(r.statusCode, 200);
  const na = await o.pool.query(`SELECT link_id, gecontroleerd FROM link_controles ORDER BY link_id`);
  assert.deepEqual(na.rows, voor.rows);
});
