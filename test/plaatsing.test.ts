import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { nieuweOmgeving, rewrite, zetModus, H } from './helpers.js';
import { campagneVan } from '../src/url.js';

// Een plaatsing = een link op een vaste plek van een pagina, binnen één campagne.

let o: Awaited<ReturnType<typeof nieuweOmgeving>>;
before(async () => {
  o = await nieuweOmgeving();
  await zetModus(o, 'zeist', 'aan');
  await zetModus(o, 'gooisemeren', 'aan');
});
after(async () => o.opruimen());

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
const nieuwtje = { app: 'zeist', rubriek: 'Nieuwtjes', pagina_titel: 'Zeist vandaag' };
type L = { id: string; status: string; oorspronkelijke_url: string; doel_url?: string; reden?: string };

async function link(id: string) {
  const r = await o.app.inject({ method: 'GET', url: `/api/links/${id}`, headers: H });
  assert.equal(r.statusCode, 200, r.body);
  return r.json();
}
async function lijst(q: string) {
  const r = await o.app.inject({ method: 'GET', url: `/api/links?${q}`, headers: H });
  assert.equal(r.statusCode, 200, r.body);
  return r.json().links as Record<string, unknown>[];
}
const klik = (id: string, ip: string, host = 'go.zeistapp.nl') =>
  o.app.inject({ method: 'GET', url: `/r/${id}`, headers: { host, 'user-agent': IPHONE, 'accept-language': 'nl-NL' }, remoteAddress: ip });
async function schrijfKliks() {
  for (let i = 0; i < 100 && o.wachtrij.diepte; i++) await o.wachtrij.flush(true);
}
const banner = (campagne: string, inhoud = 'boven') =>
  `<p>Advertentie · Adverteerder</p><a href="https://adverteerder.nl/actie?utm_source=zeistapp&amp;utm_medium=banner&amp;utm_campaign=${campagne}&amp;utm_content=${inhoud}"><img src="https://cdn.voorbeeld.nl/banner.png" alt="Banner"></a>`;

test('campagne uit een link: utm_campaign, met utm_content erachter; leeg zonder die twee', () => {
  assert.equal(campagneVan(new URL('https://a.nl/?utm_source=x&utm_medium=banner')), '');
  assert.equal(campagneVan(new URL('https://a.nl/?utm_campaign=herfst')), 'herfst');
  assert.equal(campagneVan(new URL('https://a.nl/?UTM_Campaign=herfst%20actie&utm_content=boven')), 'herfst actie|boven');
  assert.equal(campagneVan(new URL('https://a.nl/?utm_content=onder')), '|onder');
});

test('andere campagne op dezelfde plek geeft een nieuw meet-ID; de oude link houdt zijn kliks en blijft doorsturen', async () => {
  const r1 = await rewrite(o, { ...nieuwtje, cms_item_id: 'campagne', html: banner('herfst') });
  const id1 = (r1.json.links as L[])[0].id;
  assert.equal((await klik(id1, '203.0.113.50')).statusCode, 302);
  assert.equal((await klik(id1, '203.0.113.51')).statusCode, 302);

  const r2 = await rewrite(o, { ...nieuwtje, cms_item_id: 'campagne', html: banner('winter') });
  const l2 = (r2.json.links as L[])[0];
  assert.equal(l2.status, 'nieuw');
  assert.notEqual(l2.id, id1, 'nieuwe campagne = nieuw meet-ID');
  assert.ok(r2.json.html.includes(`/r/${l2.id}`));

  // de oude link stuurt nog door naar zijn oude bestemming, de nieuwe naar de nieuwe
  const oud = await klik(id1, '203.0.113.52');
  assert.equal(oud.statusCode, 302);
  assert.match(String(oud.headers.location), /utm_campaign=herfst/);
  const nw = await klik(l2.id, '203.0.113.53');
  assert.match(String(nw.headers.location), /utm_campaign=winter/);

  const a = await link(id1);
  const b = await link(l2.id);
  assert.deepEqual([a.campagne, a.op_pagina, a.actief, a.volgnr], ['herfst|boven', false, true, 1]);
  assert.deepEqual([b.campagne, b.op_pagina, b.actief, b.volgnr], ['winter|boven', true, true, 1]);
  assert.ok(a.wijzigingen.some((w: { veld: string; oud: string; nieuw: string }) => w.veld === 'campagne' && w.oud === 'herfst|boven' && w.nieuw.includes(l2.id)));

  // kliks blijven bij de plaatsing waar ze op zijn gedaan
  await schrijfKliks();
  const dag = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Amsterdam' }).format(new Date());
  const st = await o.app.inject({ method: 'GET', url: `/api/stats?app=zeist&van=${dag}&tot=${dag}&groep=link`, headers: H });
  const rijen = st.json().rijen as { link_id: string; geldig: number; campagne: string; volgnr: number; op_pagina: boolean }[];
  const sa = rijen.find((x) => x.link_id === id1)!;
  const sb = rijen.find((x) => x.link_id === l2.id)!;
  assert.deepEqual([sa.geldig, sa.campagne, sa.volgnr, sa.op_pagina], [3, 'herfst|boven', 1, false]);
  assert.deepEqual([sb.geldig, sb.campagne, sb.volgnr, sb.op_pagina], [1, 'winter|boven', 1, true]);

  // alleen utm_content anders (andere bannerpositie in de campagne) is ook een nieuwe plaatsing
  const r3 = await rewrite(o, { ...nieuwtje, cms_item_id: 'campagne', html: banner('winter', 'onder') });
  assert.ok(![id1, l2.id].includes((r3.json.links as L[])[0].id));

  // terug naar de eerste campagne: dezelfde plaatsing, dus weer het eerste meet-ID
  const r4 = await rewrite(o, { ...nieuwtje, cms_item_id: 'campagne', html: banner('herfst') });
  assert.equal((r4.json.links as L[])[0].id, id1);
  assert.equal((r4.json.links as L[])[0].status, 'bestaand');
  assert.equal((await link(id1)).op_pagina, true);
  assert.equal((await link(l2.id)).op_pagina, false);
  assert.equal((await lijst('cms_item_id=campagne')).length, 3);
});

test('link zonder eigen campagne houdt zijn meet-ID, ook als de standaard-UTM van de linktracker verandert', async () => {
  const html = `<a href="https://winkel.nl/aanbod">Aanbod</a>`;
  const r1 = await rewrite(o, { app: 'zeist', cms_item_id: 'standaard', rubriek: 'Winkels', pagina_titel: 'Winkel', html });
  const r2 = await rewrite(o, { app: 'zeist', cms_item_id: 'standaard', rubriek: 'Horeca & Verblijf', pagina_titel: 'Winkel', html });
  const id = (r1.json.links as L[])[0].id;
  assert.equal((r2.json.links as L[])[0].id, id);
  assert.equal((r2.json.links as L[])[0].status, 'bestaand');
  const l = await link(id);
  assert.equal(l.campagne, '');
  assert.match(l.doel_url, /utm_campaign=horeca-en-verblijf/);
  // alleen utm_source of utm_medium anders is geen andere campagne
  const r3 = await rewrite(o, { app: 'zeist', cms_item_id: 'standaard', rubriek: 'Winkels', pagina_titel: 'Winkel', html: `<a href="https://winkel.nl/aanbod?utm_source=zeistapp&amp;utm_medium=knop">Aanbod</a>` });
  assert.equal((r3.json.links as L[])[0].id, id);
});

test('twee banners met dezelfde bestemming en campagne in één Nieuwtje blijven twee plaatsingen', async () => {
  const r = await rewrite(o, { ...nieuwtje, cms_item_id: 'tweebanners', html: banner('herfst') + '<p>Nieuws</p>' + banner('herfst') });
  const [a, b] = r.json.links as L[];
  assert.notEqual(a.id, b.id);
  assert.deepEqual([(await link(a.id)).volgnr, (await link(b.id)).volgnr], [1, 2]);
  const r2 = await rewrite(o, { ...nieuwtje, cms_item_id: 'tweebanners', html: banner('herfst') + '<p>Nieuws</p>' + banner('herfst') });
  assert.deepEqual((r2.json.links as L[]).map((l) => l.id), [a.id, b.id]);
  assert.equal(r2.json.nieuw, 0);
});

test('gekopieerde pagina: een meetlink van een andere pagina krijgt hier een eigen meet-ID', async () => {
  const html = `<a href="https://kopie.nl/een">Een</a> <a href="https://kopie.nl/twee?utm_source=zeistapp&amp;utm_medium=banner&amp;utm_campaign=actie">Twee</a>`;
  const a = await rewrite(o, { ...nieuwtje, cms_item_id: 'origineel', html });
  const idsA = (a.json.links as L[]).map((l) => l.id);

  // de pagina is in het CMS gekopieerd: de kopie bevat de meetlinks van het origineel
  const b = await rewrite(o, { ...nieuwtje, cms_item_id: 'kopie', pagina_titel: 'Zeist morgen', html: a.json.html });
  const linksB = b.json.links as L[];
  assert.equal(b.json.gewijzigd, 2);
  assert.equal(b.json.nieuw, 2);
  assert.deepEqual(linksB.map((l) => l.status), ['nieuw', 'nieuw']);
  assert.ok(linksB.every((l) => !idsA.includes(l.id)), 'de kopie heeft eigen meet-ID\'s');
  assert.deepEqual(linksB.map((l) => l.reden), idsA.map((id) => `kopie_van_${id}`));
  assert.ok(linksB.every((l) => b.json.html.includes(`/r/${l.id}`)) && idsA.every((id) => !b.json.html.includes(id)));
  // bestemming en oorspronkelijke URL komen van het origineel (nooit het meetadres zelf)
  assert.deepEqual(linksB.map((l) => l.oorspronkelijke_url), ['https://kopie.nl/een', 'https://kopie.nl/twee?utm_source=zeistapp&utm_medium=banner&utm_campaign=actie']);
  assert.deepEqual(linksB.map((l) => l.doel_url), (a.json.links as L[]).map((l) => l.doel_url));
  const lb = await link(linksB[1].id);
  assert.deepEqual([lb.cms_item_id, lb.pagina_titel, lb.campagne, lb.volgnr], ['kopie', 'Zeist morgen', 'actie', 1]);
  assert.equal(b.json.waarschuwingen.filter((w: string) => w.includes('hoort bij een andere pagina')).length, 2);

  // kliks op de kopie tellen bij de kopie
  assert.equal((await klik(linksB[0].id, '203.0.113.60')).statusCode, 302);

  // opnieuw verwerken van kopie en origineel: niets nieuws, geen dubbele metingen
  const b2 = await rewrite(o, { ...nieuwtje, cms_item_id: 'kopie', pagina_titel: 'Zeist morgen', html: b.json.html });
  assert.deepEqual([b2.json.gewijzigd, b2.json.nieuw, b2.json.html === b.json.html], [0, 0, true]);
  assert.deepEqual((b2.json.links as L[]).map((l) => [l.id, l.status]), linksB.map((l) => [l.id, 'al_getrackt']));
  const a2 = await rewrite(o, { ...nieuwtje, cms_item_id: 'origineel', html: a.json.html });
  assert.deepEqual([a2.json.gewijzigd, a2.json.nieuw], [0, 0]);
  assert.equal((await lijst('cms_item_id=kopie')).length, 2);
  assert.equal((await lijst('cms_item_id=origineel')).length, 2);
  assert.ok((await lijst('cms_item_id=origineel')).every((l) => l.op_pagina === true));
});

test('meetlink van een andere app krijgt een eigen meet-ID van deze app', async () => {
  const a = await rewrite(o, { app: 'zeist', cms_item_id: 'vanzeist', rubriek: 'Nieuwtjes', html: `<a href="https://regio.nl/nieuws">Regio</a>` });
  const g = await rewrite(o, { app: 'gooisemeren', cms_item_id: 'naargm', rubriek: 'Nieuwtjes', html: a.json.html });
  const lg = (g.json.links as L[])[0];
  assert.notEqual(lg.id, (a.json.links as L[])[0].id);
  assert.match(g.json.html, new RegExp(`href="https://go\\.gooisemerenapp\\.nl/r/${lg.id}"`));
  assert.equal((await link(lg.id)).app, 'gooisemeren');
  assert.match(String(lg.doel_url), /utm_source=gooisemerenapp/);
  const r = await klik(lg.id, '203.0.113.61', 'go.gooisemerenapp.nl');
  assert.equal(r.statusCode, 302);
});

test('hetzelfde meet-ID twee keer in één pagina: de herhaling krijgt een eigen meet-ID', async () => {
  const r1 = await rewrite(o, { ...nieuwtje, cms_item_id: 'dubbelblok', html: banner('herfst') });
  const id1 = (r1.json.links as L[])[0].id;
  // het bannerblok is in de pagina gedupliceerd, met meetlink en al
  const r2 = await rewrite(o, { ...nieuwtje, cms_item_id: 'dubbelblok', html: r1.json.html + '<p>Nieuws</p>' + r1.json.html });
  const [eerste, tweede] = r2.json.links as L[];
  assert.deepEqual([eerste.id, eerste.status], [id1, 'al_getrackt']);
  assert.equal(tweede.status, 'nieuw');
  assert.notEqual(tweede.id, id1);
  assert.equal(r2.json.gewijzigd, 1);
  assert.deepEqual([(await link(id1)).volgnr, (await link(tweede.id)).volgnr], [1, 2]);
  const r3 = await rewrite(o, { ...nieuwtje, cms_item_id: 'dubbelblok', html: r2.json.html });
  assert.deepEqual([r3.json.gewijzigd, r3.json.nieuw, r3.json.html === r2.json.html], [0, 0, true]);
});

test('nieuwe link naast een bestaande meetlink naar dezelfde bestemming neemt het volgende volgnummer', async () => {
  const r1 = await rewrite(o, { ...nieuwtje, cms_item_id: 'mix', html: `<a href="https://mix.nl">Boven</a>` });
  const id1 = (r1.json.links as L[])[0].id;
  const r2 = await rewrite(o, { ...nieuwtje, cms_item_id: 'mix', html: `<a href="https://mix.nl">Nieuw bovenaan</a>` + r1.json.html });
  const [nieuw, oud] = r2.json.links as L[];
  assert.deepEqual([oud.id, oud.status], [id1, 'al_getrackt']);
  assert.notEqual(nieuw.id, id1, 'de nieuwe link mag het ID van de bestaande meetlink niet overnemen');
  assert.equal((await link(nieuw.id)).volgnr, 2);
});

test('links met een voorlopige paginasleutel (tmp:) blijven ongemoeid tot ze zijn omgekoppeld', async () => {
  const t = await rewrite(o, { ...nieuwtje, cms_item_id: 'tmp:persbericht:77', html: `<a href="https://pers.nl/bericht">Lees</a>` });
  const id = (t.json.links as L[])[0].id;
  const r = await rewrite(o, { ...nieuwtje, cms_item_id: '32400077', html: t.json.html });
  assert.deepEqual([r.json.gewijzigd, r.json.nieuw], [0, 0]);
  assert.deepEqual((r.json.links as L[]).map((l) => [l.id, l.status]), [[id, 'al_getrackt']]);
  const h = await o.app.inject({ method: 'POST', url: '/api/links/herkoppel', headers: H, payload: { app: 'zeist', van_cms_item_id: 'tmp:persbericht:77', naar_cms_item_id: '32400077' } });
  assert.equal(h.json().verplaatst, 1);
  const na = await rewrite(o, { ...nieuwtje, cms_item_id: '32400077', html: t.json.html });
  assert.deepEqual([na.json.gewijzigd, (na.json.links as L[])[0].id], [0, id]);
});

test('op_pagina: een weggehaalde link blijft doorsturen maar staat niet meer op de pagina', async () => {
  const html = `<a href="https://blijft.nl">Blijft</a> <a href="https://weg.nl">Weg</a> <a href="tel:0301234567">Bel</a>`;
  const r1 = await rewrite(o, { app: 'zeist', cms_item_id: 'weg', rubriek: 'Winkels', html, contact_meten: true });
  const [blijft, weg, bel] = (r1.json.links as L[]).map((l) => l.id);
  const zonder = r1.json.html.replace(/ <a href="[^"]*">Weg<\/a>/, '');
  assert.ok(!zonder.includes(weg));
  // verwerking zonder contact_meten: de bellink is dan niet bekeken en blijft staan zoals hij stond
  await rewrite(o, { app: 'zeist', cms_item_id: 'weg', rubriek: 'Winkels', html: zonder });
  assert.deepEqual([(await link(blijft)).op_pagina, (await link(weg)).op_pagina, (await link(bel)).op_pagina], [true, false, true]);
  assert.equal((await link(weg)).actief, true);
  assert.equal((await klik(weg, '203.0.113.70')).statusCode, 302);
  assert.deepEqual((await lijst('cms_item_id=weg&op_pagina=true')).map((l) => l.id).sort(), [blijft, bel].sort());
  // met contact_meten en zonder de bellink in de pagina verdwijnt ook die van de pagina
  await rewrite(o, { app: 'zeist', cms_item_id: 'weg', rubriek: 'Winkels', html: `<a href="https://blijft.nl">Blijft</a>`, contact_meten: true });
  assert.equal((await link(bel)).op_pagina, false);
  // proefverwerking verandert niets
  await rewrite(o, { app: 'zeist', cms_item_id: 'weg', rubriek: 'Winkels', html: '<p>leeg</p>', dry_run: true });
  assert.equal((await link(blijft)).op_pagina, true);
});

test('volgnr, campagne en op_pagina staan in /api/links en in de export, bestaande velden blijven', async () => {
  const [l] = await lijst('cms_item_id=tweebanners&limit=1');
  for (const veld of ['id', 'app', 'soort', 'cms_item_id', 'rubriek', 'pagina_titel', 'label', 'oorspronkelijke_url', 'doel_url', 'ondernemer_id', 'handmatig_vast', 'actief', 'aangemaakt', 'bijgewerkt', 'redirect_url', 'volgnr', 'campagne', 'op_pagina']) {
    assert.ok(veld in l, veld);
  }
  assert.equal(l.campagne, 'herfst|boven');
  const csv = await o.app.inject({ method: 'GET', url: '/api/export/links', headers: H });
  assert.equal(csv.body.split('\n')[0], 'id,app,soort,redirect_url,cms_item_id,rubriek,pagina_titel,label,oorspronkelijke_url,doel_url,actief,aangemaakt,volgnr,campagne,op_pagina');
});
