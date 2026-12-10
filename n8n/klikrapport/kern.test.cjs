// Tests voor de kern van het klikrapport: node --test n8n/klikrapport/kern.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const K = require('./kern.cjs');

const T = 'https://linkstracker-production.up.railway.app';
const nieuwtje = (a, b) => `<p>Nieuws uit het dorp. <a href="${T}/r/NIEUWS01">Lees verder</a></p>
<p>Advertentie · Bakker Jansen</p><a href="${a}"><img src="banner1.png" alt="Bakker Jansen"></a>
<p>Nog een bericht.</p>
<aside data-week-element="banner"><p>Advertentie · Bakker Jansen</p><a data-week-element="bannerlink" href="${b}"><img src="banner2.png"></a></aside>`;
const vermelding = `<div data-pb-type="Categoriepagina">
<div data-pb-type="Plusvermelding"><h3 data-pb-heading="primary">Bakker Jansen</h3>
 <div data-pb-section="acties"><a data-pb-link="website" href="${T}/r/JANSWEB1">Website</a>
 <a data-pb-link="phone" href="tel:+31301234567" ping="${T}/m/JANSTEL1">Bel</a>
 <a data-pb-link="email" href="mailto:info@bakkerjansen.nl" ping="${T}/m/JANSMAIL">Mail</a>
 <a data-pb-link="social" href="${T}/r/JANSINST">Instagram</a></div></div>
<div data-pb-type="Basisvermelding"><div data-pb-contact-name>Slagerij Pieters</div>
 <a data-pb-link="website" href="${T}/r/PIETWEB1">Website</a></div></div>`;
const LINKS = [
  { id: 'NIEUWS01', url: 'https://www.denieuwsbode.nl/artikel/1' },
  { id: 'BANNER01', url: 'https://www.bakkerjansen.nl/actie?utm_source=zeistapp&utm_medium=banner&utm_campaign=kerst' },
  { id: 'BANNER02', url: 'https://www.bakkerjansen.nl/actie?utm_source=zeistapp&utm_medium=banner&utm_campaign=kerst' },
  { id: 'JANSWEB1', url: 'https://www.bakkerjansen.nl/' },
  { id: 'JANSTEL1', url: 'tel:+31301234567' },
  { id: 'JANSMAIL', url: 'mailto:info@bakkerjansen.nl' },
  { id: 'JANSINST', url: 'https://www.instagram.com/bakkerjansen/' },
  { id: 'PIETWEB1', url: 'https://slagerijpieters.nl' },
];
const PAGINAS = [
  { cms_item_id: '100', rubriek: 'Winkelen', titel: 'Bakkers en slagers', structuur: JSON.stringify(K.structuurVan(vermelding)) },
  { cms_item_id: '200', rubriek: 'Nieuwtjes', titel: 'Zeist vandaag', structuur: JSON.stringify(K.structuurVan(nieuwtje(`${T}/r/BANNER01`, `${T}/r/BANNER02`))) },
];
const stat = (link_id, rubriek, cms_item_id, geldig, extra) => ({ link_id, rubriek, cms_item_id, pagina_titel: 'x', soort: 'web', bestemming: LINKS.find((l) => l.id === link_id).url, totaal: geldig, bots: 0, dubbel: 0, niet_doorgestuurd: 0, geldig, ...extra });

test('ontleedHref: web, bellen, mailen en meetadres', () => {
  assert.equal(K.ontleedHref('https://www.Voorbeeld.nl/pad/?utm_source=x&b=2&a=1#top').sleutel, 'voorbeeld.nl/pad?a=1&b=2');
  assert.equal(K.ontleedHref('tel:+31 (0)30-123 45 67'.replace('(0)', '')).sleutel, 'tel:0301234567');
  assert.equal(K.ontleedHref('mailto:Info@Voorbeeld.nl?subject=Hoi').sleutel, 'mailto:info@voorbeeld.nl');
  assert.equal(K.ontleedHref(`${T}/r/AbCd1234`).meetId, 'AbCd1234');
  assert.equal(K.kanaalVan(K.ontleedHref('https://www.instagram.com/x')), 'social');
  assert.equal(K.kanaalVan(K.ontleedHref('https://wa.me/31612345678')), 'whatsapp');
  assert.equal(K.kanaalVan(K.ontleedHref('https://www.google.com/maps/place/x')), 'route');
  assert.equal(K.kanaalVan(K.ontleedHref('tel:0301234567')), 'bellen');
});

test('ontleedPagina: blokken, namen, vormen en advertenties', () => {
  const v = K.ontleedPagina(vermelding);
  assert.equal(v.enkel, false);
  assert.deepEqual(v.blokken.map((b) => b.naam), ['Bakker Jansen', 'Slagerij Pieters']);
  assert.deepEqual(v.links.map((l) => l.meetId), ['JANSWEB1', 'JANSTEL1', 'JANSMAIL', 'JANSINST', 'PIETWEB1']);
  assert.equal(v.links[0].vorm, 'knop');
  const n = K.ontleedPagina(nieuwtje(`${T}/r/BANNER01`, `${T}/r/BANNER02`));
  assert.deepEqual(n.links.map((l) => [l.vorm, l.naamBron, l.naam]), [['tekst', '', ''], ['afbeelding', 'advertentie', 'Bakker Jansen'], ['afbeelding', 'advertentie', 'Bakker Jansen']]);
});

test('twee banners met dezelfde bestemming blijven apart herkenbaar', () => {
  const urlVanId = new Map(LINKS.map((l) => [l.id, l.url]));
  const plek = K.plekkenVan(K.paginaLinks(PAGINAS[1], urlVanId));
  assert.equal(plek.get('BANNER01'), 'Banner 1 van 2');
  assert.equal(plek.get('BANNER02'), 'Banner 2 van 2');
  assert.equal(plek.get('NIEUWS01'), 'Tekstlink');
});

test('register: vaste ID per ondernemer, ook na opnieuw bouwen en samenvoegen', () => {
  const r1 = K.bouwRegister({ prefix: 'Z', paginas: PAGINAS, links: LINKS });
  assert.deepEqual(r1.ondernemers.map((o) => [o.id, o.naam, o.soort]), [['Z-0001', 'Bakker Jansen', 'Plus'], ['Z-0002', 'Slagerij Pieters', 'Basis']]);
  assert.deepEqual(r1.ondernemers[0].websites, ['bakkerjansen.nl']);
  // Een nieuwe ondernemer erbij: bestaande ID's blijven staan, de nieuwe krijgt het volgende nummer.
  const extra = { cms_item_id: '300', rubriek: 'Winkelen', titel: 'Aardappelboer', structuur: JSON.stringify(K.structuurVan('<div data-pb-type="Winkelpagina"><div data-pb-contact-name>Aardappelboer Arie</div><a href="https://arie.nl">site</a></div>')) };
  const r2 = K.bouwRegister({ prefix: 'Z', paginas: [extra, ...PAGINAS], links: LINKS, bestaand: { koppelingen: r1.koppelingen, ondernemers: r1.ondernemers } });
  assert.deepEqual(r2.ondernemers.map((o) => [o.id, o.naam, o.nieuw]), [['Z-0001', 'Bakker Jansen', false], ['Z-0002', 'Slagerij Pieters', false], ['Z-0003', 'Aardappelboer Arie', true]]);
  // Samenvoegen: alles van Z-0002 telt voortaan bij Z-0001.
  const r3 = K.bouwRegister({ prefix: 'Z', paginas: PAGINAS, links: LINKS, bestaand: { koppelingen: r1.koppelingen, ondernemers: [{ id: 'Z-0002', samenvoegen: 'Z-0001' }] } });
  assert.deepEqual(r3.ondernemers.map((o) => o.id), ['Z-0001']);
});

test('weektelling: bron volgt de plek, kanalen en details tellen op', () => {
  const reg = K.bouwRegister({ prefix: 'Z', paginas: PAGINAS, links: LINKS });
  const index = K.maakIndex(reg.koppelingen, reg.paginaOndernemers, reg.perLink);
  const urlVanId = new Map(LINKS.map((l) => [l.id, l.url]));
  const paginas = new Map(PAGINAS.map((p) => [p.cms_item_id, { plek: K.plekkenVan(K.paginaLinks(p, urlVanId)), gepubliceerd: '2026-12-01' }]));
  const stats = [
    stat('BANNER01', 'Nieuwtjes', '200', 3), stat('BANNER02', 'Nieuwtjes', '200', 2), stat('NIEUWS01', 'Nieuwtjes', '200', 7, { bots: 4, totaal: 11 }),
    stat('JANSWEB1', 'Winkelen', '100', 5), stat('JANSTEL1', 'Winkelen', '100', 1, { soort: 'bellen' }), stat('JANSMAIL', 'Winkelen', '100', 2, { soort: 'mailen' }),
    stat('JANSINST', 'Winkelen', '100', 4), stat('PIETWEB1', 'Winkelen', '100', 1), stat('PIETWEB1', 'Winkelen', '100', 0, { totaal: 3, dubbel: 3 }),
  ];
  const t = K.weekTelling({ week: '2026-W49', stats, index, ondernemers: reg.ondernemers, paginas, dagen: [{ dag: '2026-12-01', geldig: 25, geschat_uniek: 20 }, { dag: '2026-12-02', geldig: 90, geschat_uniek: 8 }] });
  const jansen = t.rijen.find((r) => r.naam === 'Bakker Jansen');
  // Zelfde bestemming, andere plek: 5 kliks uit Nieuwtjes (banners) en 12 uit de gewone vermelding.
  assert.deepEqual([jansen.nieuwtjes, jansen.vermelding, jansen.overig, jansen.totaal], [5, 12, 0, 17]);
  assert.deepEqual([jansen.website, jansen.social, jansen.bellen, jansen.mailen], [10, 4, 1, 2]);
  assert.deepEqual(t.plaatsingen.filter((p) => p.bron === 'nieuwtjes' && p.ondernemer_id).map((p) => [p.plek, p.kliks, p.campagne, p.gepubliceerd]), [['Banner 1 van 2', 3, 'kerst', '2026-12-01'], ['Banner 2 van 2', 2, 'kerst', '2026-12-01']]);
  const c = t.controle;
  assert.equal(c.klopt, true);
  assert.deepEqual([c.geldig, c.toegewezen, c.niet_toegewezen, c.bots, c.dubbel], [25, 18, 7, 4, 3]);
  assert.deepEqual(c.los.map((l) => [l.bron, l.bestemming, l.kliks]), [['nieuwtjes', 'denieuwsbode.nl', 7]]);
  assert.deepEqual(c.verdacht.map((d) => d.dag), ['2026-12-02']);
  // Detail telt op tot de regel van de ondernemer
  assert.equal(t.plaatsingen.filter((p) => p.ondernemer_id === jansen.id).reduce((n, p) => n + p.kliks, 0), jansen.totaal);
  // Niet meetellen: de kliks verdwijnen uit de regels en staan in de meetcontrole
  const t2 = K.weekTelling({ week: '2026-W49', stats, index, ondernemers: reg.ondernemers.map((o) => ({ ...o, meetellen: o.naam === 'Slagerij Pieters' ? 'nee' : 'ja' })), paginas });
  assert.equal(t2.rijen.length, 1);
  assert.equal(t2.controle.niet_meegeteld, 1);
  assert.equal(t2.controle.klopt, true);
});

test('themapagina zonder bedrijfsnaam maakt geen ondernemer, links gaan op bestemming', () => {
  const thema = { cms_item_id: '400', rubriek: 'Vrije tijd', titel: '10 herfstuitjes in de buurt', html: '<p><a href="https://bakkerjansen.nl/herfst">Bakker</a> en <a href="https://slagerijpieters.nl">slager</a></p>' };
  const reg = K.bouwRegister({ prefix: 'Z', paginas: [...PAGINAS, thema], links: LINKS });
  assert.equal(reg.ondernemers.length, 2);
  const index = K.maakIndex(reg.koppelingen, reg.paginaOndernemers, reg.perLink);
  assert.equal(K.wijsToe({ id: 'ANDERS01', url: 'https://bakkerjansen.nl/herfst', rubriek: 'Vrije tijd', cms_item_id: '400' }, index).id, 'Z-0001');
});

test('weken: maandag tot en met zondag, ook rond de jaarwisseling', () => {
  assert.deepEqual(K.weekGrenzen('2026-W50'), { week: '2026-W50', van: '2026-12-07', tot: '2026-12-13' });
  assert.equal(K.vorigeWeek('2026-12-14'), '2026-W50');
  assert.equal(K.weekVan('2027-01-01'), '2026-W53');
  assert.equal(K.vorigeWeek('2027-01-04'), '2026-W53');
  assert.equal(K.weekVan('2024-12-30'), '2025-W01');
});

test('testpagina telt niet mee in de cijfers, wel in de meetcontrole', () => {
  const reg = K.bouwRegister({ prefix: 'Z', paginas: PAGINAS, links: LINKS });
  const index = K.maakIndex(reg.koppelingen, reg.paginaOndernemers, reg.perLink);
  const stats = [stat('JANSWEB1', 'Winkelen', '100', 5), { ...stat('BANNER01', 'Nieuwtjes', '200', 3), pagina_titel: '[TEST] Proefbericht' }];
  const t = K.weekTelling({ week: '2026-W49', stats, index, ondernemers: reg.ondernemers });
  assert.deepEqual([t.controle.geldig, t.controle.toegewezen, t.controle.test, t.controle.klopt], [8, 5, 3, true]);
  assert.equal(t.rijen[0].nieuwtjes, 0);
  const t2 = K.weekTelling({ week: '2026-W49', stats, index, ondernemers: reg.ondernemers, test_meetellen: true });
  assert.deepEqual([t2.rijen[0].nieuwtjes, t2.rijen[0].vermelding, t2.controle.test], [3, 5, 0]);
  assert.equal(K.datumVan('01-12-2026 07:00'), '2026-12-01');
  assert.equal(K.datumVan('2026-12-01T07:00:00+01:00'), '2026-12-01');
});

test('rapport: register in het werkblad blijft leidend, herhalen geeft geen nieuwe ID\'s', () => {
  const links = LINKS.map((l) => ({ id: l.id, oorspronkelijke_url: l.url, doel_url: l.url, rubriek: l.id.startsWith('JANS') || l.id.startsWith('PIET') ? 'Winkelen' : 'Nieuwtjes', cms_item_id: l.id.startsWith('JANS') || l.id.startsWith('PIET') ? '100' : '200', pagina_titel: 'x', soort: l.url.startsWith('tel:') ? 'bellen' : l.url.startsWith('mailto:') ? 'mailen' : 'web', actief: true, aangemaakt: '2026-11-30T10:00:00Z' }));
  const stats = [stat('BANNER01', 'Nieuwtjes', '200', 3), stat('JANSWEB1', 'Winkelen', '100', 5)];
  const r1 = K.maakRapport({ app: 'zeist', prefix: 'Z', week: '2026-W49', paginas: PAGINAS, links, stats, vandaag: '2026-12-07' });
  assert.equal(r1.register.nieuw, 2);
  assert.equal(r1.register.zonder_structuur, 0);
  assert.deepEqual(r1.plaatsingen.filter((p) => p.plek.startsWith('Banner')).map((p) => [p.link_id, p.plek, p.ondernemer_id, p.campagne, p.kanaal]), [['BANNER01', 'Banner 1 van 2', 'Z-0001', 'kerst', 'website'], ['BANNER02', 'Banner 2 van 2', 'Z-0001', 'kerst', 'website']]);
  // Martijn hernoemt de ondernemer en zet de slager op 'niet meetellen': dat blijft zo bij de volgende berekening.
  const aangepast = r1.ondernemers.map((o) => (o.id === 'Z-0001' ? { ...o, naam: 'Bakkerij Jansen Zeist' } : { ...o, meetellen: 'nee' }));
  const r2 = K.maakRapport({ app: 'zeist', prefix: 'Z', week: '2026-W49', paginas: PAGINAS, links, stats, bestaand: { ondernemers: aangepast, koppelingen: [...r1.koppelingen, { sleutel: 'host:denieuwsbode.nl', id: 'Z-0001', handmatig: 'ja' }] } });
  assert.equal(r2.register.nieuw, 0);
  assert.equal(r2.koppelingen.length, r1.koppelingen.length + 1);
  assert.deepEqual(r2.telling.rijen.map((x) => [x.id, x.naam, x.nieuwtjes, x.vermelding]), [['Z-0001', 'Bakkerij Jansen Zeist', 3, 5]]);
  assert.equal(r2.ondernemers.find((o) => o.id === 'Z-0002').meetellen, 'nee');
});
