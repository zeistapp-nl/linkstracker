// Zet de uitkomst om in schrijfopdrachten. Per week wordt vervangen, nooit bijgeteld: een herstelrun geeft dezelfde rijen opnieuw.
const c = $('Instellingen').first().json;
const r = $input.first().json;
if (r.ok !== true || !r.telling) throw new Error('De berekening gaf geen weektelling terug. Er is niets geschreven.');
const t = r.telling;
const k = t.controle;
if (!k.klopt) throw new Error('De weektelling telt niet op (regels, plaatsingen en totalen verschillen). Er is niets geschreven.');
const vr = $('Blad lezen').first().json.valueRanges || [];
const oud = (i) => (vr[i] && vr[i].values) || [];
const BRON = { nieuwtjes: 'Nieuwtjes', vermelding: 'Gewone vermelding', overig: 'Overige plaatsing', test: 'Testpagina' };
const KANAAL = { website: 'Website', social: 'Social media', bellen: 'Bellen', mailen: 'Mailen', whatsapp: 'WhatsApp', route: 'Route' };
const serie = (d) => { const m = /^([0-9]{4})-([0-9]{2})-([0-9]{2})/.exec(String(d || '')); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86400000 + 25569 : ''; };
const nl = (d) => { const m = /^([0-9]{4})-([0-9]{2})-([0-9]{2})/.exec(String(d || '')); return m ? Number(m[3]) + '-' + Number(m[2]) : String(d || ''); };
const cel = (v) => (v === undefined || v === null ? '' : v);
const vul = (rij, n) => { const u = []; for (let i = 0; i < n; i++) u.push(cel(rij[i])); return u; };
const naamVan = new Map(r.ondernemers.map((o) => [String(o.id), String(o.naam || '')]));
const andere = (i, n) => oud(i).filter((x) => String(cel(x[0])).trim() && x[0] !== c.week).map((x) => { const u = vul(x, n); const nm = naamVan.get(String(u[1])); if (nm && n > 3) u[2] = nm; return u; });
const opWeek = (a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);

// Weken: is de week volledig, en is de week ervoor vergelijkbaar?
const weken = oud(5).filter((w) => String(cel(w[0])).trim()).map((w) => vul(w, 17));
const bestaand = weken.find((w) => w[0] === c.week);
const vorigeWeek = weken.find((w) => w[0] === c.vorige);
const verdacht = (k.verdacht || []).map((d) => d.dag);
// Dekking: pagina's die (een deel van) deze week geen enkele meetlink hadden. Kliks daar zijn niet geteld.
const DEKKING_MIN_PAGINAS = 5;
const DEKKING_MIN_DEEL = 0.02;
const pg = ($('Samenstellen').first().json.invoer || {}).paginas || [];
const metLinks = pg.filter((p) => p.meetbaar > 0).length;
const nietOmgezet = pg.filter((p) => p.status === 'niet_omgezet');
const zonderMeting = pg.filter((p) => p.status !== 'niet_omgezet' && p.ongemeten_sinds && p.ongemeten_sinds <= c.tot && (!p.hersteld_op || p.hersteld_op >= c.van));
const perRubriek = new Map();
for (const p of zonderMeting) perRubriek.set(p.rubriek || 'onbekend', (perRubriek.get(p.rubriek || 'onbekend') || 0) + 1);
const rubriekTop = Array.from(perRubriek).sort((a, b) => b[1] - a[1]).slice(0, 3).map((x) => x[0] + ' ' + x[1]).join(', ');
const deelsLos = pg.filter((p) => p.status === 'klaar' && p.los > 0 && p.los < p.meetbaar);
const verdwenen = pg.filter((p) => p.status === 'verdwenen').length;
const geenToegang = pg.filter((p) => p.status === 'geen_toegang').length;
const nietGelezen = pg.filter((p) => !p.structuur && p.status !== 'verdwenen' && p.status !== 'geen_toegang').length;
const dekkingLaag = zonderMeting.length >= DEKKING_MIN_PAGINAS && zonderMeting.length >= DEKKING_MIN_DEEL * Math.max(1, metLinks);
const volledig = verdacht.length === 0 && !dekkingLaag;
const vergelijkbaar = volledig && !!vorigeWeek && vorigeWeek[5] === 'ja';
const opmerkingen = [];
if (verdacht.length) opmerkingen.push('Let op: ongewoon veel kliks op ' + verdacht.map(nl).join(' en ') + ' (waarschijnlijk automatisch verkeer). De cijfers van deze week zijn minder betrouwbaar.');
if (dekkingLaag) opmerkingen.push('Let op: ' + zonderMeting.length + " pagina's hadden deze week (deels) geen meetlinks (" + rubriekTop + '). Kliks daar zijn niet geteld.');
const opmerking = opmerkingen.join(' ');

// Weekdata: een regel per ondernemer; wie vorige week wel en nu geen kliks had krijgt een nulregel.
const vorige = oud(3).filter((x) => x[0] === c.vorige);
const vorigTotaal = new Map(vorige.map((x) => [String(x[1]), Number(x[6]) || 0]));
const weekRijen = t.rijen.map((x) => [c.week, x.id, x.naam, x.nieuwtjes, x.vermelding, x.overig, x.totaal, x.website, x.social, x.bellen, x.mailen, x.whatsapp, x.route,
  vergelijkbaar ? x.totaal - (vorigTotaal.get(String(x.id)) || 0) : '', vergelijkbaar ? (vorigTotaal.get(String(x.id)) || 0) : '']);
if (vergelijkbaar) {
  const nu = new Set(t.rijen.map((x) => String(x.id)));
  for (const [id, n] of vorigTotaal) if (!nu.has(id) && n > 0 && naamVan.has(id)) weekRijen.push([c.week, id, naamVan.get(id), 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, -n, n]);
}
const weekdata = andere(3, 15).concat(weekRijen).sort(opWeek);

const kliks = andere(4, 16).concat(t.plaatsingen.map((p) => [c.week, p.ondernemer_id, p.naam, BRON[p.bron] || p.bron, p.meegeteld, p.cms_item_id, p.pagina, p.rubriek, serie(p.gepubliceerd), p.plek, KANAAL[p.kanaal] || p.kanaal, p.bestemming, p.campagne, p.kliks, p.link_id, p.toelichting])).sort(opWeek);

const plaatsingen = r.plaatsingen.map((p) => [p.link_id, p.app, p.cms_item_id, p.rubriek, p.pagina, BRON[p.bron] || p.bron, p.plek, KANAAL[p.kanaal] || p.kanaal, p.ondernemer_id, p.ondernemer, p.campagne, p.bestemming, serie(p.gepubliceerd), p.actief, p.op_pagina, p.sinds, p.toelichting]);
const ondernemers = r.ondernemers.map((o) => [o.id, o.naam, o.soort, o.websites, o.telefoon, o.email, o.vermeld_op, o.paginas, o.controle, o.gecontroleerd, o.samenvoegen, o.meetellen, o.sinds].map(cel));
const koppelingen = r.koppelingen.map((x) => [x.sleutel, x.id, cel(x.handmatig)]);

const reg = r.register;
const mc = [
  ['Totaal', 'Alle geregistreerde tikken', '', k.totaal, '', ''],
  ['Totaal', 'Automatisch verkeer (telt niet mee)', '', k.bots, '', ''],
  ['Totaal', 'Dubbele tikken (tellen niet mee)', '', k.dubbel, '', ''],
  ['Totaal', 'Niet doorgestuurd (telt niet mee)', '', k.niet_doorgestuurd, '', ''],
  ['Totaal', 'Geldige kliks', '', k.geldig, '', ''],
  ['Totaal', 'Toegewezen aan ondernemers', '', k.toegewezen, '', ''],
  ['Totaal', 'Niet aan een ondernemer toegewezen', '', k.niet_toegewezen, '', ''],
  ['Totaal', 'Ondernemer telt niet mee', '', k.niet_meegeteld, '', ''],
  ['Totaal', "Testpagina's", '', k.test, '', ''],
  ['Register', 'Ondernemers in het register', '', reg.ondernemers, '', ''],
  ['Register', 'Koppelingen om na te kijken (kolom controle in Ondernemers)', '', reg.te_controleren, '', ''],
  ['Register', 'Oude meetlinks van eerdere paginaversies (geen meetgat)', '', reg.plaatsingen.wees, '', ''],
  ['Dekking', "Pagina's met meetbare links", '', metLinks, '', ''],
  ['Dekking', "Pagina's die deze week (deels) geen meetlinks hadden", '', zonderMeting.length, rubriekTop, ''],
  ['Dekking', "Pagina's waar de verwerking geen meetlinks kan plaatsen", '', nietOmgezet.length, '', ''],
  ['Dekking', "Pagina's met enkele links zonder meetadres", '', deelsLos.length, deelsLos.reduce((n, p) => n + p.los, 0) + ' links', ''],
  ['Dekking', "Adrespagina's die de controle niet kan lezen (alleen op bestemming toegewezen)", '', geenToegang, '', ''],
  ['Dekking', "Pagina's die niet meer in het CMS staan (geschiedenis blijft)", '', verdwenen, '', ''],
  ['Dekking', "Pagina's die nog niet gelezen zijn", '', nietGelezen, '', ''],
];
for (const p of nietOmgezet.slice(0, 100)) mc.push(['Pagina zonder meetlinks', p.titel, p.rubriek, p.meetbaar, 'de verwerking kan hier geen meetlinks plaatsen', p.cms_item_id]);
for (const p of zonderMeting.slice().sort((a, b) => b.meetbaar - a.meetbaar).slice(0, 300)) mc.push(['Pagina zonder meetlinks', p.titel, p.rubriek, p.meetbaar, 'geen meetlinks sinds ' + p.ongemeten_sinds + (p.hersteld_op ? ', hersteld op ' + p.hersteld_op : ', nog niet hersteld'), p.cms_item_id]);
for (const d of k.verdacht || []) mc.push(['Verdachte dag', d.dag, '', d.geldig, d.geldig + ' kliks bij ' + d.uniek + ' bezoekers', '']);
for (const l of k.los || []) mc.push(['Niet toegewezen', l.bestemming, BRON[l.bron] || l.bron, l.kliks, l.reden, l.links]);
const meetcontrole = andere(6, 7).concat(mc.map((x) => [c.week].concat(x))).sort(opWeek);

const weekRij = [c.week, serie(c.van), serie(c.tot), c.label, c.nu, volledig ? 'ja' : 'nee', vergelijkbaar ? 'ja' : 'nee', k.geldig, k.toegewezen, k.niet_toegewezen, k.nieuwtjes, k.vermelding, k.overig, t.rijen.length, verdacht.join(', '), bestaand ? cel(bestaand[15]) : '', opmerking];
const wekenNieuw = weken.filter((w) => w[0] !== c.week).concat([weekRij]).sort(opWeek);
const rijNummer = wekenNieuw.findIndex((w) => w[0] === c.week) + 2;

// Nooit eerst leegmaken: de nieuwe rijen overschrijven de oude en worden aangevuld tot de oude lengte.
const MAX = { Ondernemers: 9999, Koppelingen: 59999, Weekdata: 49999, 'Kliks per plaatsing': 99999, Meetcontrole: 19999, Weken: 499, Plaatsingen: 59999 };
const blok = (tab, rijen, oudeLengte, breedte) => {
  if (rijen.length > MAX[tab]) throw new Error('Tabblad ' + tab + ' is vol (' + rijen.length + ' rijen). Er is niets geschreven.');
  const u = rijen.slice();
  const leeg = Array(breedte).fill('');
  while (u.length < oudeLengte) u.push(leeg);
  return u;
};
const bereik = (tab, rij) => (tab.includes(' ') ? "'" + tab + "'" : tab) + '!A' + rij;
const schrijf = !c.proef;
const uit = [];
const opdracht = (data) => uit.push({ json: { schrijf, body: { valueInputOption: 'RAW', data } } });
opdracht([
  { range: bereik('Ondernemers', 2), values: blok('Ondernemers', ondernemers, oud(1).length, 13) },
  { range: bereik('Koppelingen', 2), values: blok('Koppelingen', koppelingen, oud(2).length, 3) },
  { range: bereik('Weekdata', 2), values: blok('Weekdata', weekdata, oud(3).length, 15) },
  { range: bereik('Kliks per plaatsing', 2), values: blok('Kliks per plaatsing', kliks, oud(4).length, 16) },
  { range: bereik('Meetcontrole', 2), values: blok('Meetcontrole', meetcontrole, oud(6).length, 7) },
]);
const pl = blok('Plaatsingen', plaatsingen, oud(7).length, 17);
for (let i = 0; i < pl.length; i += 2500) opdracht([{ range: bereik('Plaatsingen', i + 2), values: pl.slice(i, i + 2500) }]);

// Samenvatting en weekmail.
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const gaten = [];
if (verdacht.length) gaten.push(esc(opmerkingen[0]));
if (k.niet_toegewezen > 0) gaten.push(k.niet_toegewezen + ' kliks horen niet bij een ondernemer' + ((k.los || []).length ? ' (meeste: ' + k.los.slice(0, 3).map((l) => esc(l.bestemming) + ' ' + l.kliks).join(', ') + ')' : '') + '.');
if (k.test > 0) gaten.push(k.test + " kliks op testpagina's tellen niet mee.");
if (zonderMeting.length > 0) gaten.push((dekkingLaag ? 'Let op: ' : '') + zonderMeting.length + " pagina's hadden deze week (deels) geen meetlinks" + (rubriekTop ? ' (' + esc(rubriekTop) + ')' : '') + '. Kliks daar zijn niet geteld; de pagina' + "'s staan in het tabblad Meetcontrole.");
if (nietOmgezet.length > 0) gaten.push(nietOmgezet.length + " pagina's hebben links waar de verwerking geen meetadres op kan zetten (tabblad Meetcontrole).");
if (deelsLos.length > 0) gaten.push(deelsLos.length + " pagina's hebben enkele links zonder meetadres (" + deelsLos.reduce((n, p) => n + p.los, 0) + ' links).');
if (geenToegang > 0) gaten.push(geenToegang + " adrespagina's kan de controle niet lezen; kliks daar zijn alleen op bestemming toegewezen.");
if (nietGelezen > 0) gaten.push(nietGelezen + " pagina's zijn nog niet gelezen; links daarop zijn alleen op bestemming toegewezen.");
if (reg.te_controleren > 0) gaten.push(reg.te_controleren + ' koppelingen van ondernemers zijn nog niet nagekeken (tabblad Ondernemers, kolom controle).');
if (!vergelijkbaar) gaten.push('Geen verschil met de week ervoor getoond: die week is niet vergelijkbaar.');
const top = t.rijen.slice(0, 5).map((x) => '<li>' + esc(x.naam) + ': ' + x.totaal + ' (Nieuwtjes ' + x.nieuwtjes + ', gewone vermeldingen ' + x.vermelding + (x.overig ? ', overig ' + x.overig : '') + ')</li>').join('');
const html = '<p><b>Klikrapport ' + c.appnaam + ' · ' + esc(c.label) + '</b></p>'
  + '<p><a href="' + c.bladUrl + '">Open het weekrapport</a></p>'
  + '<p>' + k.toegewezen + ' kliks bij ' + t.rijen.length + ' ondernemers: ' + t.rijen.reduce((n, x) => n + x.nieuwtjes, 0) + ' uit Nieuwtjes, ' + t.rijen.reduce((n, x) => n + x.vermelding, 0) + ' uit gewone vermeldingen, ' + t.rijen.reduce((n, x) => n + x.overig, 0) + ' uit overige plaatsingen.<br>Geldige kliks in de hele app: ' + k.geldig + '.</p>'
  + (top ? '<p>Meeste kliks:</p><ol>' + top + '</ol>' : '')
  + '<p><b>Gaten in de meting</b></p>' + (gaten.length ? '<ul>' + gaten.map((g) => '<li>' + g + '</li>').join('') + '</ul>' : '<p>Geen bijzonderheden.</p>');
const alGemaild = !!(bestaand && String(cel(bestaand[15])).trim());
uit.unshift({ json: {
  schrijf: false, app: c.app, appnaam: c.appnaam, week: c.week, label: c.label, proef: c.proef, herstel: !!bestaand,
  mailen: c.mail && !c.proef && !alGemaild, al_gemaild: alGemaild, onderwerp: 'Klikrapport ' + c.appnaam + ' · ' + c.label, html,
  volledig, vergelijkbaar, opmerking, controle: { totaal: k.totaal, bots: k.bots, dubbel: k.dubbel, niet_doorgestuurd: k.niet_doorgestuurd, geldig: k.geldig, toegewezen: k.toegewezen, niet_toegewezen: k.niet_toegewezen, niet_meegeteld: k.niet_meegeteld, test: k.test, nieuwtjes: k.nieuwtjes, vermelding: k.vermelding, overig: k.overig, verdacht, klopt: k.klopt },
  dekking: { met_links: metLinks, zonder_meting: zonderMeting.length, per_rubriek: rubriekTop, niet_omgezet: nietOmgezet.length, deels: deelsLos.length, geen_toegang: geenToegang, verdwenen, niet_gelezen: nietGelezen, laag: dekkingLaag },
  register: reg, rijen: { ondernemers: ondernemers.length, koppelingen: koppelingen.length, weekdata: weekRijen.length, kliks: t.plaatsingen.length, plaatsingen: plaatsingen.length, meetcontrole: mc.length },
  top: t.rijen.slice(0, 8).map((x) => x.naam + ': ' + x.totaal + ' (N ' + x.nieuwtjes + ', V ' + x.vermelding + ', O ' + x.overig + ')'),
  weken: { valueInputOption: 'RAW', data: [{ range: 'Weken!A2', values: blok('Weken', wekenNieuw, oud(5).length, 17) }] },
  mailVast: { valueInputOption: 'RAW', data: [{ range: 'Weken!P' + rijNummer, values: [[c.nu]] }] },
} });
return uit;
