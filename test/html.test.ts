import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { vindLinks, vervangHrefs, alleenHrefsGewijzigd, pingBewerking, pasToe, type GevondenLink } from '../src/html.js';
import { beoordeelUrl, beoordeelContact, isContactDoel, sleutelUrl, metUtm } from '../src/url.js';

test('vindt links met exacte posities, ook bij enkele en ontbrekende quotes', () => {
  const html = `<p>a <a href="https://x.nl/a?b=1&amp;c=2#d">Een</a> <a class='k' href='https://y.nl'>Twee</a> <a href=https://z.nl/>Drie</a></p>`;
  const l = vindLinks(html);
  assert.equal(l.length, 3);
  assert.equal(l[0].href, 'https://x.nl/a?b=1&c=2#d'); // entiteiten gedecodeerd
  assert.equal(html.slice(l[0].start, l[0].eind), 'href="https://x.nl/a?b=1&amp;c=2#d"');
  assert.equal(l[1].quote, "'");
  assert.equal(l[2].quote, '');
  assert.deepEqual(l.map((x) => x.label), ['Een', 'Twee', 'Drie']);
});

test('vervangen laat alle overige tekens byte-voor-byte gelijk', () => {
  const html = `<div style="x">é ✓ &nbsp; <a target="_blank" rel="noopener" href="https://x.nl/?q=1">Klik</a><!-- c --><img src="a.png"></div>`;
  const l = vindLinks(html);
  const nieuw = vervangHrefs(html, [{ start: l[0].start, eind: l[0].eind, nieuweHref: 'https://go.zeistapp.nl/r/AbCdEf23', quote: l[0].quote }]);
  assert.equal(nieuw, html.replace('href="https://x.nl/?q=1"', 'href="https://go.zeistapp.nl/r/AbCdEf23"'));
  assert.ok(nieuw.includes('target="_blank" rel="noopener"'));
  assert.ok(alleenHrefsGewijzigd(html, nieuw));
  assert.ok(!alleenHrefsGewijzigd(html, nieuw.replace('Klik', 'Klik!')));
});

test('volledig document (doctype/html) wordt ook correct gelezen', () => {
  const html = `<!doctype html><html><head><title>t</title></head><body><a href="https://x.nl">x</a></body></html>`;
  const l = vindLinks(html);
  assert.equal(l.length, 1);
  assert.equal(html.slice(l[0].start, l[0].eind), 'href="https://x.nl"');
});

test('echte Pagina Wizard-HTML: alle links gevonden en vervanging raakt niets anders', () => {
  const html = readFileSync(new URL('./fixture-wizard.html', import.meta.url), 'utf8');
  const l = vindLinks(html);
  const regex = [...html.matchAll(/<a\s[^>]*href=/gi)].length;
  assert.equal(l.length, regex);
  const vervangingen = l.filter((x) => x.href.startsWith('http')).map((x) => ({ start: x.start, eind: x.eind, nieuweHref: 'https://go.zeistapp.nl/r/TESTTEST', quote: x.quote }));
  const nieuw = vervangHrefs(html, vervangingen);
  assert.ok(alleenHrefsGewijzigd(html, nieuw));
  assert.equal(nieuw.length - html.length, vervangingen.reduce((s, v) => s + ('href="https://go.zeistapp.nl/r/TESTTEST"'.length - (v.eind - v.start)), 0));
});

test('URL-beoordeling: veilig, onveilig en niet-http', () => {
  assert.equal(beoordeelUrl('https://www.x.nl/a').ok, true);
  for (const [u, reden] of [
    ['javascript:alert(1)', 'protocol_javascript'], ['mailto:a@b.nl', 'protocol_mailto'], ['tel:+31', 'protocol_tel'],
    ['#anker', 'geen_absolute_url'], ['/intern', 'geen_absolute_url'], ['http://localhost/x', 'interne_host'],
    ['http://192.168.1.1/', 'prive_ip'], ['http://10.0.0.5/', 'prive_ip'], ['http://[::1]/', 'prive_ip'],
    ['https://user:pw@x.nl/', 'inloggegevens_in_url'], ['http://intranet/', 'host_zonder_domein'], ['http://x.nl:22/', 'ongebruikelijke_poort'],
  ] as const) {
    const o = beoordeelUrl(u);
    assert.equal(o.ok, false, u);
    if (!o.ok) assert.equal(o.reden, reden, u);
  }
});

test('sleutel-URL negeert utm, fragment, volgorde en http/https', () => {
  const a = sleutelUrl(new URL('https://X.nl/pad?b=2&a=1&utm_source=zeistapp#top'));
  const b = sleutelUrl(new URL('http://x.nl/pad?a=1&b=2&utm_source=anders'));
  assert.equal(a, b);
  assert.notEqual(a, sleutelUrl(new URL('https://x.nl/pad?a=1')));
});

test('UTM alleen toevoegen als er nog geen is en host niet is uitgezonderd', () => {
  const r = metUtm(new URL('https://x.nl/a?q=1#f'), { source: 'zeistapp', medium: 'app', campaign: 'horeca', uitzonderingen: ['boek.nl'] });
  assert.equal(r.url, 'https://x.nl/a?q=1&utm_source=zeistapp&utm_medium=app&utm_campaign=horeca#f');
  assert.equal(metUtm(new URL('https://x.nl/?utm_source=template'), { source: 'zeistapp', medium: 'app', uitzonderingen: [] }).toegevoegd, false);
  assert.equal(metUtm(new URL('https://www.boek.nl/'), { source: 'zeistapp', medium: 'app', uitzonderingen: ['boek.nl'] }).toegevoegd, false);
});

// ---------- Bel- en maillinks met het kenmerk ping ----------

test('beoordeelContact: telefoonnummers en mailadressen in één vaste schrijfwijze', () => {
  assert.deepEqual(beoordeelContact('tel:030 - 692 36 77'), { ok: true, doel: 'tel:0306923677', soort: 'tel' });
  assert.deepEqual(beoordeelContact('tel:+31(0)30-6923677'), { ok: true, doel: 'tel:+310306923677', soort: 'tel' });
  assert.deepEqual(beoordeelContact('TEL:030%20692%203677'), { ok: true, doel: 'tel:0306923677', soort: 'tel' });
  assert.deepEqual(beoordeelContact('tel:112'), { ok: true, doel: 'tel:112', soort: 'tel' });
  assert.deepEqual(beoordeelContact('mailto:Info@X.nl?subject=Hoi%20daar'), { ok: true, doel: 'mailto:info@x.nl', soort: 'mailto' });
  assert.deepEqual(beoordeelContact(' MAILTO:info%40x.nl '), { ok: true, doel: 'mailto:info@x.nl', soort: 'mailto' });
  for (const fout of ['tel:bel ons', 'tel:', 'tel:12', 'tel:0306923677;ext=12', 'tel:030"><script>', 'tel:%E0%A4%A', 'mailto:geen-adres',
    'mailto:a@b.nl,c@d.nl', 'mailto:', 'https://x.nl', 'sms:0612345678']) {
    assert.equal(beoordeelContact(fout).ok, false, fout);
  }
  assert.equal(isContactDoel('tel:0306923677'), true);
  assert.equal(isContactDoel('mailto:a@b.nl'), true);
  assert.equal(isContactDoel('https://x.nl/tel:030'), false);
});

test('vindLinks geeft het kenmerk ping terug met de exacte plek, ook bij enkele en ontbrekende aanhalingstekens', () => {
  const html = `<a href="tel:030" ping="https://go.zeistapp.nl/p/AbCdEf23">Een</a> <a ping='https://x.nl/a?b=1&amp;c=2' href='mailto:a@b.nl'>Twee</a> ` +
    `<a href=tel:112 PING=https://go.zeistapp.nl/p/AbCdEf24>Drie</a> <a href="tel:1">Vier</a>`;
  const l = vindLinks(html);
  assert.equal(l.length, 4);
  assert.equal(l[0].ping?.waarde, 'https://go.zeistapp.nl/p/AbCdEf23');
  assert.equal(html.slice(l[0].ping!.start, l[0].ping!.eind), 'ping="https://go.zeistapp.nl/p/AbCdEf23"');
  assert.equal(l[1].ping?.waarde, 'https://x.nl/a?b=1&c=2'); // entiteiten gedecodeerd
  assert.equal(l[1].ping?.quote, "'");
  assert.equal(html.slice(l[2].ping!.start, l[2].ping!.eind), 'PING=https://go.zeistapp.nl/p/AbCdEf24');
  assert.equal(l[2].ping?.quote, '');
  assert.equal(l[3].ping, undefined);
});

test('ping toevoegen of vervangen laat de href en alle overige tekens byte-voor-byte gelijk', () => {
  const html = `<p>é ✓ <a class="k" href="tel:030 123" target="_blank">Bel</a>\r\n<a href='mailto:a@b.nl?subject=x&amp;body=y' ping='https://go.zeistapp.nl/p/OUDOUD22' rel="x">Mail</a> <a href=tel:112>Nood</a></p>`;
  const l = vindLinks(html);
  const nieuw = pasToe(html, [
    pingBewerking(l[0], 'https://go.zeistapp.nl/p/AAAAAAAA'),
    pingBewerking(l[1], 'https://go.zeistapp.nl/p/BBBBBBBB?b=nieuwsbrief'),
    pingBewerking(l[2], 'https://go.zeistapp.nl/p/CCCCCCCC'),
  ]);
  assert.equal(nieuw, `<p>é ✓ <a class="k" href="tel:030 123" ping="https://go.zeistapp.nl/p/AAAAAAAA" target="_blank">Bel</a>\r\n` +
    `<a href='mailto:a@b.nl?subject=x&amp;body=y' ping='https://go.zeistapp.nl/p/BBBBBBBB?b=nieuwsbrief' rel="x">Mail</a> <a href=tel:112 ping="https://go.zeistapp.nl/p/CCCCCCCC">Nood</a></p>`);
  // de links zelf zijn niet veranderd
  assert.deepEqual(vindLinks(nieuw).map((x) => x.href), l.map((x) => x.href));
});

test('pasToe weigert overlappende bewerkingen', () => {
  assert.equal(pasToe('abcdef', [{ start: 1, eind: 2, tekst: 'X' }, { start: 4, eind: 4, tekst: 'Y' }]), 'aXcdYef');
  assert.throws(() => pasToe('abcdef', [{ start: 1, eind: 4, tekst: 'x' }, { start: 3, eind: 5, tekst: 'y' }]));
  assert.throws(() => pasToe('abcdef', [{ start: 2, eind: 9, tekst: 'x' }]));
});

test('veiligheidscontrole: naast href-waarden mag alleen een eigen ping op een bel- of maillink verschillen', () => {
  const eigen = (w: string, l: GevondenLink) => /^(tel|mailto):/.test(l.href) && w.trim().split(/\s+/).every((a) => a.startsWith('https://go.zeistapp.nl/'));
  const o = `<p>Tekst <a href="tel:030" class="k">Bel</a> <a href="mailto:a@b.nl" ping="https://ander.nl/meet">Mail</a> <a href="https://x.nl">Web</a></p>`;
  const EIGEN = 'ping="https://go.zeistapp.nl/p/AAAAAAAA"';
  const met = o.replace('href="tel:030"', `href="tel:030" ${EIGEN}`);
  assert.ok(alleenHrefsGewijzigd(o, met, eigen), 'eigen ping toegevoegd');
  assert.ok(alleenHrefsGewijzigd(met, met.replace('AAAAAAAA', 'BBBBBBBB'), eigen), 'eigen ping vervangen');
  assert.ok(alleenHrefsGewijzigd(met, o, eigen), 'eigen ping weg');
  assert.ok(alleenHrefsGewijzigd(o, met.replace('https://x.nl', 'https://go.zeistapp.nl/r/CCCCCCCC'), eigen), 'eigen ping en een href tegelijk');
  assert.ok(!alleenHrefsGewijzigd(o, met), 'zonder toestemming is ook een eigen ping een afwijking');
  const fouten: [string, string][] = [
    ['tekst gewijzigd', met.replace('Bel', 'Bel!')],
    ['ander kenmerk gewijzigd', met.replace('class="k"', 'class="k2"')],
    ['ping naar een ander adres gewijzigd', met.replace('https://ander.nl/meet', 'https://kwaad.nl/meet')],
    ['ping naar een ander adres weggehaald', met.replace(' ping="https://ander.nl/meet"', '')],
    ['ping naar een ander adres toegevoegd', met.replace('href="https://x.nl"', 'href="https://x.nl" ping="https://kwaad.nl/p"')],
    ['eigen ping op een weblink', met.replace('href="https://x.nl"', `href="https://x.nl" ${EIGEN}`)],
    ['extra kenmerk naast de eigen ping', met.replace(EIGEN, `${EIGEN} onclick="x()"`)],
    ['eigen en vreemd adres in één ping', met.replace(EIGEN, 'ping="https://go.zeistapp.nl/p/AAAAAAAA https://kwaad.nl/p"')],
    ['ping op een andere tag', met.replace('<p>', `<p ${EIGEN}>`)],
    ['extra witruimte', met.replace(` ${EIGEN}`, `  ${EIGEN}`)],
    ['href van de bel-link aangepast en tekst erbij', met.replace('>Bel<', '>Bel nu<')],
  ];
  for (const [naam, fout] of fouten) assert.ok(!alleenHrefsGewijzigd(o, fout, eigen), naam);
});
