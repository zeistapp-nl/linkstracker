import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { nieuweOmgeving, rewrite, zetModus, H } from './helpers.js';
import { vindLinks, alleenHrefsGewijzigd } from '../src/html.js';
import { config } from '../src/config.js';
import { _testStaPriveToe } from '../src/linkcheck.js';

// Bel- en maillinks meten met het kenmerk ping (schakelaar CONTACT_TRACKEN)

let o: Awaited<ReturnType<typeof nieuweOmgeving>>;
before(async () => {
  delete process.env.CONTACT_TRACKEN;
  o = await nieuweOmgeving();
  await zetModus(o, 'zeist', 'aan');
  await zetModus(o, 'gooisemeren', 'aan');
});
after(async () => {
  delete process.env.CONTACT_TRACKEN;
  await o.opruimen();
});

const basis = { app: 'zeist', rubriek: 'Diensten', pagina_titel: 'Praktijk X' };
type Link = { id: string | null; status: string; label: string; doel_url?: string; reden?: string };

async function metSchakelaar<T>(waarde: string, f: () => Promise<T>): Promise<T> {
  process.env.CONTACT_TRACKEN = waarde;
  try {
    return await f();
  } finally {
    delete process.env.CONTACT_TRACKEN;
  }
}
const vind = (r: { json: { links: Link[] } }, label: string) => r.json.links.find((l) => l.label === label)!;

test('schakelaar: standaard uit, "aan" voor alle apps, of een lijst met apps', () => {
  const stand = (v: string | undefined, slug: string) => {
    if (v === undefined) delete process.env.CONTACT_TRACKEN; else process.env.CONTACT_TRACKEN = v;
    try { return config.contactTrackenVoor(slug); } finally { delete process.env.CONTACT_TRACKEN; }
  };
  for (const uit of [undefined, '', 'uit', 'nee', 'true', '1', 'gooisemeren']) assert.equal(stand(uit, 'zeist'), false, String(uit));
  for (const aan of ['aan', ' AAN ', 'zeist', 'template, Zeist']) assert.equal(stand(aan, 'zeist'), true, aan);
});

test('schakelaar uit: bel- en maillinks blijven ongemoeid, ook als er al een ping op staat', async () => {
  const html = `<a href="tel:0306923677">Bellen</a> <a href="mailto:a@b.nl" ping="https://go.zeistapp.nl/p/AAAAAAAA">Mail</a> <a href="https://site.nl">Web</a>`;
  for (const waarde of ['', 'uit', 'gooisemeren']) {
    const r = await metSchakelaar(waarde, () => rewrite(o, { ...basis, cms_item_id: 'uit', html }));
    assert.equal(r.status, 200);
    assert.equal(r.json.gewijzigd <= 1, true);
    assert.ok(r.json.html.startsWith(`<a href="tel:0306923677">Bellen</a> <a href="mailto:a@b.nl" ping="https://go.zeistapp.nl/p/AAAAAAAA">Mail</a> <a href="https://go.zeistapp.nl/r/`), waarde);
    assert.equal(vind(r, 'Bellen').status, 'overgeslagen');
    assert.equal(vind(r, 'Bellen').id, null);
  }
  const l = await o.app.inject({ method: 'GET', url: '/api/links?cms_item_id=uit', headers: H });
  assert.equal(l.json().totaal, 1, 'alleen de weblink is vastgelegd');
});

test('schakelaar aan: bel- en maillinks krijgen een ping, de href blijft staan, en opnieuw verwerken verandert niets', async () => {
  const html = `<p><a href="tel:030 692 3677" data-pb-link="phone">Bellen</a> <a href="mailto:Info@Praktijk.nl?subject=Vraag">Mail</a>\r\n` +
    `<a href="tel:abc">Fout</a> <a href="https://site.nl" target="_blank">Web</a> <a href='tel:0306923677'>Nog eens</a></p>`;
  const r = await metSchakelaar('aan', () => rewrite(o, { ...basis, cms_item_id: 'contact', html }));
  assert.equal(r.status, 200);
  assert.equal(r.json.gevonden, 5);
  assert.equal(r.json.gewijzigd, 4);
  assert.equal(r.json.nieuw, 4);
  const [bel, mail, web, nog] = ['Bellen', 'Mail', 'Web', 'Nog eens'].map((n) => vind(r, n));
  assert.equal(bel.status, 'nieuw');
  assert.equal(bel.doel_url, 'tel:0306923677');
  assert.equal(mail.doel_url, 'mailto:info@praktijk.nl');
  assert.equal(nog.doel_url, 'tel:0306923677');
  assert.notEqual(nog.id, bel.id, 'tweede belknop met hetzelfde nummer krijgt een eigen id');
  assert.equal(vind(r, 'Fout').status, 'geweigerd');
  assert.ok(r.json.waarschuwingen.some((w: string) => w.includes('tel_ongeldig')));
  assert.equal(r.json.html,
    `<p><a href="tel:030 692 3677" ping="https://go.zeistapp.nl/p/${bel.id}" data-pb-link="phone">Bellen</a> ` +
    `<a href="mailto:Info@Praktijk.nl?subject=Vraag" ping="https://go.zeistapp.nl/p/${mail.id}">Mail</a>\r\n` +
    `<a href="tel:abc">Fout</a> <a href="https://go.zeistapp.nl/r/${web.id}" target="_blank">Web</a> ` +
    `<a href='tel:0306923677' ping='https://go.zeistapp.nl/p/${nog.id}'>Nog eens</a></p>`);

  // De verwerkte pagina opnieuw aanbieden: zelfde id's, niets gewijzigd, byte-voor-byte dezelfde HTML
  for (let keer = 0; keer < 2; keer++) {
    const r2 = await metSchakelaar('aan', () => rewrite(o, { ...basis, cms_item_id: 'contact', html: r.json.html }));
    assert.equal(r2.json.gewijzigd, 0);
    assert.equal(r2.json.nieuw, 0);
    assert.equal(r2.json.html, r.json.html);
    assert.deepEqual(['Bellen', 'Mail', 'Nog eens'].map((n) => [vind(r2, n).id, vind(r2, n).status]),
      [[bel.id, 'al_getrackt'], [mail.id, 'al_getrackt'], [nog.id, 'al_getrackt']]);
  }
  // De oorspronkelijke pagina opnieuw aanbieden (bijvoorbeeld opnieuw geplaatst): zelfde id's en dezelfde uitkomst
  const r3 = await metSchakelaar('aan', () => rewrite(o, { ...basis, cms_item_id: 'contact', html }));
  assert.equal(r3.json.nieuw, 0);
  assert.equal(r3.json.bestaand, 4);
  assert.equal(r3.json.html, r.json.html);
  const l = await o.app.inject({ method: 'GET', url: '/api/links?cms_item_id=contact', headers: H });
  assert.equal(l.json().totaal, 4, 'geen dubbele links na herhaald verwerken');
  // redirect_url is het adres dat in de pagina staat: /p/ voor bellen en mailen, /r/ voor web
  const adres = Object.fromEntries(l.json().links.map((x: { id: string; redirect_url: string }) => [x.id, x.redirect_url]));
  assert.equal(adres[bel.id!], `https://go.zeistapp.nl/p/${bel.id}`);
  assert.equal(adres[web.id!], `https://go.zeistapp.nl/r/${web.id}`);
  const csv = (await o.app.inject({ method: 'GET', url: '/api/export/links', headers: H })).body;
  assert.ok(csv.includes(`${mail.id},zeist,https://go.zeistapp.nl/p/${mail.id},contact`));
  assert.ok(csv.includes(`${web.id},zeist,https://go.zeistapp.nl/r/${web.id},contact`));

  // Schakelaar daarna weer uit: de pagina met ping blijft zoals hij is
  const r4 = await rewrite(o, { ...basis, cms_item_id: 'contact', html: r.json.html });
  assert.equal(r4.json.gewijzigd, 0);
  assert.equal(r4.json.html, r.json.html);
});

test('eigen ping met een ander id wordt vervangen; een ping naar een ander adres blijft staan met een waarschuwing', async () => {
  const html = `<a href="tel:0301111111" ping="https://go.zeistapp.nl/p/ZZZZZZZZ">Eigen</a> <a href="tel:0302222222" ping="https://meten.ander.nl/p">Vreemd</a> ` +
    `<a href="mailto:a@b.nl" ping='https://go.zeistapp.nl/p/YYYYYYYY https://meten.ander.nl/p'>Gemengd</a> <a href="tel:0303333333" ping="">Leeg</a> ` +
    `<a href="tel:0304444444" class="x" ping="https://go.gooisemerenapp.nl/p/XXXXXXXX">Andere app</a>`;
  const r = await metSchakelaar('aan', () => rewrite(o, { ...basis, cms_item_id: 'ping-al', html }));
  assert.equal(r.status, 200);
  assert.equal(r.json.gewijzigd, 3);
  const [eigen, leeg, andere] = ['Eigen', 'Leeg', 'Andere app'].map((n) => vind(r, n));
  for (const n of ['Vreemd', 'Gemengd']) {
    assert.equal(vind(r, n).status, 'overgeslagen');
    assert.equal(vind(r, n).reden, 'ping_ander_adres');
    assert.equal(vind(r, n).id, null);
  }
  assert.equal(r.json.waarschuwingen.filter((w: string) => w.includes('ping naar een ander adres')).length, 2);
  assert.equal(r.json.html,
    `<a href="tel:0301111111" ping="https://go.zeistapp.nl/p/${eigen.id}">Eigen</a> <a href="tel:0302222222" ping="https://meten.ander.nl/p">Vreemd</a> ` +
    `<a href="mailto:a@b.nl" ping='https://go.zeistapp.nl/p/YYYYYYYY https://meten.ander.nl/p'>Gemengd</a> <a href="tel:0303333333" ping="https://go.zeistapp.nl/p/${leeg.id}">Leeg</a> ` +
    `<a href="tel:0304444444" class="x" ping="https://go.zeistapp.nl/p/${andere.id}">Andere app</a>`);
  const l = await o.app.inject({ method: 'GET', url: '/api/links?cms_item_id=ping-al', headers: H });
  assert.equal(l.json().totaal, 3, 'links met een ping naar een ander adres worden niet vastgelegd');
  const r2 = await metSchakelaar('aan', () => rewrite(o, { ...basis, cms_item_id: 'ping-al', html: r.json.html }));
  assert.equal(r2.json.gewijzigd, 0);
  assert.equal(r2.json.html, r.json.html);
});

test('pagina gekopieerd naar een ander CMS-item: de ping krijgt het id van de nieuwe pagina', async () => {
  const html = `<a href="tel:0305555555">Bel</a>`;
  const a = await metSchakelaar('aan', () => rewrite(o, { ...basis, cms_item_id: 'kopie-bron', html }));
  const b = await metSchakelaar('aan', () => rewrite(o, { ...basis, cms_item_id: 'kopie-doel', html: a.json.html }));
  assert.equal(b.json.gewijzigd, 1);
  assert.notEqual(b.json.links[0].id, a.json.links[0].id);
  assert.equal(b.json.html, `<a href="tel:0305555555" ping="https://go.zeistapp.nl/p/${b.json.links[0].id}">Bel</a>`);
});

test('schakelaar per app: alleen de genoemde app krijgt het kenmerk', async () => {
  const html = `<a href="tel:0306000000">Bel</a>`;
  const z = await metSchakelaar('gooisemeren', () => rewrite(o, { ...basis, cms_item_id: 'per-app', html }));
  assert.equal(z.json.html, html);
  const g = await metSchakelaar('gooisemeren', () => rewrite(o, { ...basis, app: 'gooisemeren', cms_item_id: 'per-app', html }));
  assert.equal(g.json.html, `<a href="tel:0306000000" ping="https://go.gooisemerenapp.nl/p/${g.json.links[0].id}">Bel</a>`);
});

test('gedeeld publiek adres: de ping wijst naar dat adres', async () => {
  o.cache.publiekDomein = 'linkstracker-production.up.railway.app';
  try {
    const html = `<a href="mailto:info@voorbeeld.nl">Mail</a>`;
    const r = await metSchakelaar('aan', () => rewrite(o, { ...basis, cms_item_id: 'gedeeld', html }));
    const id = r.json.links[0].id;
    assert.equal(r.json.html, `<a href="mailto:info@voorbeeld.nl" ping="https://linkstracker-production.up.railway.app/p/${id}">Mail</a>`);
    const r2 = await metSchakelaar('aan', () => rewrite(o, { ...basis, cms_item_id: 'gedeeld', html: r.json.html }));
    assert.equal(r2.json.gewijzigd, 0);
    assert.equal(r2.json.html, r.json.html);
    // Een ping op het eigen adres van de app is ook van ons en wordt omgezet naar het gedeelde adres
    const oud = `<a href="mailto:info@voorbeeld.nl" ping="https://go.zeistapp.nl/p/${id}">Mail</a>`;
    const r3 = await metSchakelaar('aan', () => rewrite(o, { ...basis, cms_item_id: 'gedeeld', html: oud }));
    assert.equal(r3.json.html, r.json.html);
    assert.equal(r3.json.links[0].id, id);
  } finally {
    o.cache.publiekDomein = '';
  }
});

test('proefmodus en andere bron', async () => {
  const html = `<a href="tel:0307000000">Bel</a> <a href="https://proef.nl">Web</a>`;
  const p = await metSchakelaar('aan', () => rewrite(o, { ...basis, cms_item_id: 'proef-contact', html, dry_run: true }));
  assert.equal(p.json.modus, 'dry_run');
  assert.equal(p.json.html, html);
  assert.equal(p.json.nieuw, 2);
  assert.ok(p.json.waarschuwingen.some((w: string) => w.includes('2 link(s)')));
  const l = await o.app.inject({ method: 'GET', url: '/api/links?cms_item_id=proef-contact', headers: H });
  assert.equal(l.json().totaal, 0, 'proefmodus legt niets vast');
  const n = await metSchakelaar('aan', () => rewrite(o, { ...basis, cms_item_id: 'nb-contact', html, bron: 'nieuwsbrief' }));
  assert.match(n.json.html, /^<a href="tel:0307000000" ping="https:\/\/go\.zeistapp\.nl\/p\/[A-Za-z0-9]{8}\?b=nieuwsbrief">Bel<\/a> /);
});

test('echte Pagina Wizard-HTML: alleen links en eigen pings verschillen, ook met Windows-regeleinden zoals het CMS ze bewaart', async () => {
  const lf = readFileSync(new URL('./fixture-wizard.html', import.meta.url), 'utf8');
  const html = lf.replace(/\r?\n/g, '\r\n');
  const r = await metSchakelaar('aan', () => rewrite(o, { ...basis, cms_item_id: 'wizard-contact', rubriek: 'Sport & Bewegen', html }));
  assert.equal(r.status, 200);
  const voor = vindLinks(html);
  const na = vindLinks(r.json.html);
  const contact = voor.filter((l) => /^(tel|mailto):/.test(l.href));
  assert.equal(contact.length, 2);
  assert.equal(r.json.gewijzigd, voor.filter((l) => /^(https?|tel|mailto):/.test(l.href)).length);
  assert.ok(!alleenHrefsGewijzigd(html, r.json.html), 'zonder de uitzondering voor eigen pings is er een verschil');
  assert.ok(alleenHrefsGewijzigd(html, r.json.html, (w) => w.startsWith('https://go.zeistapp.nl/p/')));
  // Bel- en maillinks: href exact gelijk, ping erbij; weblinks: geen ping
  for (let i = 0; i < voor.length; i++) {
    if (/^(tel|mailto):/.test(voor[i].href)) {
      assert.equal(na[i].href, voor[i].href);
      assert.match(na[i].ping!.waarde, /^https:\/\/go\.zeistapp\.nl\/p\/[A-Za-z0-9]{8}$/);
    } else {
      assert.equal(na[i].ping, undefined);
    }
  }
  assert.ok(r.json.html.includes('href="tel:+31107171805" ping="https://go.zeistapp.nl/p/'));
  // Wat erbij kwam is precies de som van de ingevoegde kenmerken en de langere of kortere hrefs: verder geen teken verschil
  const zonderPing = na.reduce((s, l) => (l.ping ? s.replace(` ping="${l.ping.waarde}"`, '') : s), r.json.html as string);
  assert.ok(alleenHrefsGewijzigd(html, zonderPing));
  assert.equal((r.json.html.match(/\r\n/g) ?? []).length, (html.match(/\r\n/g) ?? []).length, 'regeleinden ongewijzigd');
  const r2 = await metSchakelaar('aan', () => rewrite(o, { ...basis, cms_item_id: 'wizard-contact', rubriek: 'Sport & Bewegen', html: r.json.html }));
  assert.equal(r2.json.gewijzigd, 0);
  assert.equal(r2.json.html, r.json.html);
});

test('beheer: uitgeschakelde bel-link blijft uit bij opnieuw verwerken; bestemming is niet om te leiden', async () => {
  const html = `<a href="tel:0308000000">Bel</a>`;
  const r = await metSchakelaar('aan', () => rewrite(o, { ...basis, cms_item_id: 'beheer', html }));
  const id = r.json.links[0].id;
  const p = await o.app.inject({ method: 'PATCH', url: `/api/links/${id}`, headers: H, payload: { doel_url: 'https://elders.nl/' } });
  assert.equal(p.statusCode, 400);
  const uit = await o.app.inject({ method: 'PATCH', url: `/api/links/${id}`, headers: H, payload: { actief: false } });
  assert.equal(uit.statusCode, 200);
  const r2 = await metSchakelaar('aan', () => rewrite(o, { ...basis, cms_item_id: 'beheer', html: r.json.html }));
  assert.equal(r2.json.html, r.json.html);
  const d = await o.app.inject({ method: 'GET', url: `/api/links/${id}`, headers: H });
  assert.equal(d.json().actief, false);
  assert.equal(d.json().doel_url, 'tel:0308000000');
});

test('een bel-link opvragen via /r/ stuurt niet door en telt niet als klik', async () => {
  const r = await metSchakelaar('aan', () => rewrite(o, { ...basis, cms_item_id: 'geen-omleiding', html: `<a href="tel:0309000000">Bel</a>` }));
  const voor = o.wachtrij.tellers.ontvangen;
  const g = await o.app.inject({ method: 'GET', url: `/r/${r.json.links[0].id}`, headers: { host: 'go.zeistapp.nl', 'user-agent': 'Mozilla/5.0 (iPhone)' } });
  assert.equal(g.statusCode, 404);
  assert.equal(g.headers.location, undefined);
  assert.equal(o.wachtrij.tellers.ontvangen, voor);
});

test('statistieken: kliks uitgesplitst naar web, bellen en mailen, bestaande velden ongewijzigd', async () => {
  const html = `<a href="https://stat.nl">Site</a> <a href="tel:0301234567">Bel</a> <a href="mailto:stat@stat.nl">Mail</a>`;
  const r = await metSchakelaar('aan', () => rewrite(o, { ...basis, cms_item_id: 'stat', rubriek: 'Horeca & Verblijf', pagina_titel: 'Restaurant Stat', html }));
  const [web, bel, mail] = ['Site', 'Bel', 'Mail'].map((n) => vind(r, n).id!);
  const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
  const klik = (linkId: string, iso: string, ip: string, ua = IPHONE) =>
    o.wachtrij.plaats({ linkId, appId: 1, ts: new Date(iso), ip, ua, bron: 'app', classificatie: 'normaal' });
  // Week 46 van 2026: maandag 9 t/m zondag 15 november
  klik(web, '2026-11-10T10:00:00Z', '203.0.113.1');
  klik(web, '2026-11-10T11:00:00Z', '203.0.113.2');
  klik(bel, '2026-11-10T12:00:00Z', '203.0.113.1');
  klik(bel, '2026-11-10T12:00:10Z', '203.0.113.1');   // dubbel binnen 30 seconden
  klik(bel, '2026-11-11T09:00:00Z', '203.0.113.3');
  klik(bel, '2026-11-11T09:30:00Z', '198.51.100.9', 'curl/8.7.1'); // automatisch verkeer
  klik(mail, '2026-11-12T09:00:00Z', '203.0.113.4');
  // De week ervoor
  klik(bel, '2026-11-03T09:00:00Z', '203.0.113.5');
  for (let i = 0; i < 100 && o.wachtrij.diepte; i++) await o.wachtrij.flush(true);

  const s = await o.app.inject({ method: 'GET', url: '/api/stats?van=2026-11-09&tot=2026-11-15&groep=soort', headers: H });
  assert.equal(s.statusCode, 200, s.body);
  const perSoort = Object.fromEntries(s.json().rijen.map((x: { soort: string }) => [x.soort, x]));
  assert.deepEqual(Object.keys(perSoort).sort(), ['bellen', 'mailen', 'web']);
  assert.deepEqual([perSoort.web.totaal, perSoort.web.geldig], [2, 2]);
  assert.deepEqual([perSoort.bellen.totaal, perSoort.bellen.geldig, perSoort.bellen.dubbel, perSoort.bellen.bots], [4, 2, 1, 1]);
  assert.deepEqual([perSoort.mailen.totaal, perSoort.mailen.geldig], [1, 1]);
  assert.ok(s.json().toelichting.soort);

  const sa = await o.app.inject({ method: 'GET', url: '/api/stats?van=2026-11-09&tot=2026-11-15&groep=app,soort&app=zeist', headers: H });
  assert.deepEqual(sa.json().rijen.map((x: { app: string; soort: string; geldig: number }) => [x.app, x.soort, x.geldig]).sort(),
    [['zeist', 'bellen', 2], ['zeist', 'mailen', 1], ['zeist', 'web', 2]]);

  const w = await o.app.inject({ method: 'GET', url: '/api/rapport/week?van=2026-11-09&tot=2026-11-15', headers: H });
  assert.equal(w.statusCode, 200, w.body);
  const j = w.json();
  // Alle velden die het weekrapport in n8n leest bestaan nog
  for (const veld of ['periode', 'vorige_periode', 'tijdzone', 'toelichting', 'per_app', 'per_app_vorige', 'per_rubriek', 'per_bron', 'top_paginas', 'detail', 'ondernemers', 'integriteit']) {
    assert.ok(veld in j, veld);
  }
  for (const veld of ['app', 'totaal', 'bots', 'dubbel', 'niet_doorgestuurd', 'geldig', 'geschat_uniek']) assert.ok(veld in j.per_app[0], veld);
  for (const veld of ['dag', 'app', 'link_id', 'label', 'bestemming', 'cms_item_id', 'pagina_titel', 'rubriek', 'bron', 'totaal', 'geldig', 'geschat_uniek']) assert.ok(veld in j.detail[0], veld);
  assert.equal(j.per_app[0].geldig, 5, 'het totaal telt web, bellen en mailen samen');
  assert.equal(j.per_app_vorige[0].geldig, 1);
  assert.equal(j.per_rubriek[0].rubriek, 'Horeca & Verblijf');
  assert.equal(j.top_paginas[0].cms_item_id, 'stat');
  // Nieuw: uitsplitsing naar soort, ook voor de week ervoor, en het veld soort per detailregel
  assert.deepEqual(j.per_soort.map((x: { app: string; soort: string; geldig: number }) => [x.app, x.soort, x.geldig]).sort(),
    [['zeist', 'bellen', 2], ['zeist', 'mailen', 1], ['zeist', 'web', 2]]);
  assert.deepEqual(j.per_soort_vorige.map((x: { soort: string; geldig: number }) => [x.soort, x.geldig]), [['bellen', 1]]);
  const detail = Object.fromEntries(j.detail.map((x: { link_id: string; soort: string; bestemming: string }) => [x.link_id, x]));
  assert.equal(detail[bel].soort, 'bellen');
  assert.equal(detail[bel].bestemming, 'tel:0301234567');
  assert.equal(detail[mail].soort, 'mailen');
  assert.equal(detail[web].soort, 'web');

  const d = await o.app.inject({ method: 'GET', url: '/api/stats/daily?van=2026-11-09&tot=2026-11-15', headers: H });
  assert.equal(d.statusCode, 200, d.body);
  assert.deepEqual([...new Set(d.json().rijen.map((x: { soort: string }) => x.soort))].sort(), ['bellen', 'mailen', 'web']);
  assert.equal((await o.app.inject({ url: '/api/stats?van=2026-11-09&tot=2026-11-15&groep=soort,drop', headers: H })).statusCode, 400);
});

test('linkcontrole en probleemlijst slaan bel- en mailbestemmingen over', async () => {
  // Eigen omgeving zonder weblinks, zodat de controle geen echt adres opvraagt
  const e = await nieuweOmgeving();
  try {
    await zetModus(e, 'zeist', 'aan');
    const r = await metSchakelaar('aan', () => rewrite(e, { ...basis, cms_item_id: 'lc', html: `<a href="tel:0301234567">Bel</a> <a href="mailto:lc@lc.nl">Mail</a>` }));
    assert.equal(r.json.nieuw, 2);
    const c = await e.app.inject({ method: 'POST', url: '/api/broken-links/check', headers: H, payload: { aantal: 50 } });
    assert.equal(c.statusCode, 200, c.body);
    assert.deepEqual(c.json(), { gecontroleerd_links: 0, unieke_bestemmingen: 0, telling: {} });
    assert.equal((await e.pool.query(`SELECT count(*)::int n FROM link_controles`)).rows[0].n, 0);
    // Staat er toch een oude uitslag bij zo'n link, dan komt die niet op de probleemlijst; een weblink wel
    await e.pool.query(
      `INSERT INTO link_controles (link_id, gecontroleerd, resultaat, detail, opeenvolgend_fout, eerste_fout) VALUES ($1, now(), 'ongeldig', 'protocol_tel', 3, now())`,
      [r.json.links[0].id]);
    await e.pool.query(
      `INSERT INTO links (id, app_id, cms_item_id, sleutel_url, volgnr, oorspronkelijke_url, doel_url) VALUES ('WebLink1', 1, 'lc', 'https://weg.nl', 1, 'https://weg.nl', 'https://weg.nl/')`);
    await e.pool.query(
      `INSERT INTO link_controles (link_id, gecontroleerd, resultaat, http_status, opeenvolgend_fout, eerste_fout) VALUES ('WebLink1', now(), 'definitief', 404, 2, now())`);
    const b = await e.app.inject({ method: 'GET', url: '/api/broken-links', headers: H });
    assert.equal(b.json().aantal, 1);
    assert.equal(b.json().rijen[0].link_id, 'WebLink1');
    // De dagelijkse controle rekent het aantal rondes uit met het aantal weblinks
    const tel = async (q: string) => (await e.app.inject({ method: 'GET', url: `/api/links?actief=true&limit=1${q}`, headers: H })).json().totaal;
    assert.deepEqual([await tel(''), await tel('&soort=web'), await tel('&soort=bellen'), await tel('&soort=mailen')], [3, 1, 1, 1]);
    assert.equal((await e.app.inject({ method: 'GET', url: '/api/links?soort=fax', headers: H })).statusCode, 400);
    const lijst = (await e.app.inject({ method: 'GET', url: '/api/links?cms_item_id=lc&limit=10', headers: H })).json().links;
    assert.deepEqual(lijst.map((x: { soort: string }) => x.soort).sort(), ['bellen', 'mailen', 'web']);
  } finally {
    await e.opruimen();
  }
});

test('linkcontrole raakt een link nooit twee keer binnen een uur, ook niet bij een ronde te veel', async () => {
  // Lokale testserver: /weg bestaat niet (404), /ok wel
  const srv = http.createServer((req, res) => { res.writeHead(req.url === '/ok' ? 200 : 404).end(); });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  const basisUrl = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  const e = await nieuweOmgeving();
  _testStaPriveToe(true);
  try {
    await zetModus(e, 'zeist', 'aan');
    await metSchakelaar('aan', () => rewrite(e, { ...basis, cms_item_id: 'lc2', html: `<a href="tel:0301234567">Bel</a>` }));
    for (const [id, pad] of [['WebWeg01', '/weg'], ['WebGoed1', '/ok']]) {
      await e.pool.query(
        `INSERT INTO links (id, app_id, cms_item_id, sleutel_url, volgnr, oorspronkelijke_url, doel_url) VALUES ($1, 1, 'lc2', $2, 1, $2, $2)`, [id, basisUrl + pad]);
    }
    const ronde = async () => (await e.app.inject({ method: 'POST', url: '/api/broken-links/check', headers: H, payload: { aantal: 1000 } })).json();
    const stand = async () => (await e.pool.query(`SELECT resultaat, opeenvolgend_fout FROM link_controles WHERE link_id = 'WebWeg01'`)).rows[0];
    const ernst = async () => (await e.app.inject({ method: 'GET', url: '/api/broken-links', headers: H })).json().rijen.map((x: { link_id: string; ernst: string }) => [x.link_id, x.ernst]);
    assert.equal((await ronde()).gecontroleerd_links, 2, 'alleen de twee weblinks');
    assert.deepEqual(await stand(), { resultaat: 'definitief', opeenvolgend_fout: 1 });
    // Direct nog een ronde (de dagelijkse controle telde bel- en maillinks mee en doet er dus een te veel)
    assert.equal((await ronde()).gecontroleerd_links, 0);
    assert.deepEqual(await stand(), { resultaat: 'definitief', opeenvolgend_fout: 1 });
    assert.deepEqual(await ernst(), [['WebWeg01', 'waarnemen']], 'één mislukte controle is nog niet ernstig');
    // De volgende dag telt de tweede controle wel
    await e.pool.query(`UPDATE link_controles SET gecontroleerd = now() - interval '23 hours'`);
    assert.equal((await ronde()).gecontroleerd_links, 2);
    assert.deepEqual(await stand(), { resultaat: 'definitief', opeenvolgend_fout: 2 });
    assert.deepEqual(await ernst(), [['WebWeg01', 'ernstig']]);
  } finally {
    _testStaPriveToe(false);
    await e.opruimen();
    srv.closeAllConnections();
    srv.close();
  }
});
