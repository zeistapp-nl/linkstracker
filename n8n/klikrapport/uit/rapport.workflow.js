import { workflow, node, trigger } from '@n8n/workflow-sdk';

const aanroep = trigger({ type: 'n8n-nodes-base.executeWorkflowTrigger', version: 1.3, config: { name: 'Aanroep', parameters: { inputSource: 'workflowInputs', workflowInputs: { values: [{ name: 'app', type: 'string' }, { name: 'week', type: 'string' }, { name: 'mail', type: 'boolean' }, { name: 'proef', type: 'boolean' }] } } } });
const instellingen = node({ type: 'n8n-nodes-base.code', version: 2, config: { name: 'Instellingen', parameters: { mode: 'runOnceForAllItems', language: 'javaScript', jsCode: `const BLADEN = {
  zeist: { blad: '15r-cOODvJrNFD92VPhiODPDjeCnYa0HsDBEdbI767B4', appnaam: 'ZeistApp', prefix: 'Z' },
  gooisemeren: { blad: '1PjwB4XEifk35wdmXfTbBLBXMI9HaDGlmxZBi7ujgHWM', appnaam: 'GooiseMerenApp', prefix: 'G' },
};
const TRACKER = 'https://linkstracker-production.up.railway.app';
const MAANDEN = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
const DAG = 86400000;
const inv = $input.first().json;
const app = String(inv.app || '').trim();
const b = BLADEN[app];
if (!b) throw new Error('Onbekende app "' + app + '": er is geen klikrapport aan gekoppeld.');
const iso = (t) => new Date(t).toISOString().slice(0, 10);
function weekVan(t) {
  const do_ = t - ((new Date(t).getUTCDay() + 6) % 7) * DAG + 3 * DAG;
  const j = new Date(do_).getUTCFullYear();
  return j + '-W' + String(1 + Math.floor((do_ - Date.UTC(j, 0, 1)) / (7 * DAG))).padStart(2, '0');
}
function maandagVan(week) {
  const m = /^(\\d{4})-W(\\d{2})$/.exec(week);
  if (!m) throw new Error('Ongeldige week "' + week + '" (verwacht bijvoorbeeld 2026-W50).');
  const jan4 = Date.UTC(+m[1], 0, 4);
  return jan4 - ((new Date(jan4).getUTCDay() + 6) % 7) * DAG + (+m[2] - 1) * 7 * DAG;
}
const vandaag = $now.setZone('Europe/Amsterdam').toISODate();
const vandaagT = Date.parse(vandaag + 'T00:00:00Z');
const week = String(inv.week || '').trim() || weekVan(vandaagT - 7 * DAG);
const ma = maandagVan(week);
const zo = ma + 6 * DAG;
if (weekVan(ma) !== week) throw new Error('Week ' + week + ' bestaat niet.');
if (zo >= vandaagT) throw new Error('Week ' + week + ' is nog niet afgelopen; het weekrapport telt alleen afgesloten weken.');
const d1 = new Date(ma);
const d2 = new Date(zo);
const kort = (d, metJaar) => d.getUTCDate() + ' ' + MAANDEN[d.getUTCMonth()] + (metJaar ? ' ' + d.getUTCFullYear() : '');
const begin = d1.getUTCMonth() === d2.getUTCMonth() ? String(d1.getUTCDate()) : kort(d1, d1.getUTCFullYear() !== d2.getUTCFullYear());
const label = 'Week ' + Number(week.slice(6)) + ' · ' + begin + ' t/m ' + kort(d2, true);
const bereiken = ['Instellingen!A1:B4', 'Ondernemers!A2:M', 'Koppelingen!A2:C', 'Weekdata!A2:O', "'Kliks per plaatsing'!A2:P", 'Weken!A2:Q', 'Meetcontrole!A2:G', 'Plaatsingen!A2:A'];
const basis = 'https://sheets.googleapis.com/v4/spreadsheets/' + b.blad;
const q = 'app=' + app + '&van=' + iso(ma) + '&tot=' + iso(zo);
const proef = inv.proef === true || inv.proef === 'true';
return [{ json: {
  app, appnaam: b.appnaam, prefix: b.prefix, blad: b.blad, week, van: iso(ma), tot: iso(zo), vorige: weekVan(ma - 7 * DAG), label,
  mail: (inv.mail === true || inv.mail === 'true') && !proef, proef, vandaag, nu: $now.setZone('Europe/Amsterdam').toFormat('yyyy-MM-dd HH:mm'),
  bladUrl: 'https://docs.google.com/spreadsheets/d/' + b.blad + '/edit',
  leesUrl: basis + '/values:batchGet?valueRenderOption=UNFORMATTED_VALUE&' + bereiken.map((r) => 'ranges=' + encodeURIComponent(r)).join('&'),
  schrijfUrl: basis + '/values:batchUpdate',
  statsUrl: TRACKER + '/api/stats?' + q + '&groep=link&limit=50000',
  dagenUrl: TRACKER + '/api/stats?' + q + '&groep=dag&limit=50000',
  linkUrls: Array.from({ length: 20 }, (x, i) => TRACKER + '/api/links?app=' + app + '&limit=1000&offset=' + i * 1000),
} }];` } } });
const bladLezen = node({ type: 'n8n-nodes-base.httpRequest', version: 4.2, config: { name: 'Blad lezen', parameters: { method: 'GET', url: '={{ $json.leesUrl }}', authentication: 'predefinedCredentialType', nodeCredentialType: 'googleSheetsOAuth2Api', options: { timeout: 60000 } } } });
const kliksPerLink = node({ type: 'n8n-nodes-base.httpRequest', version: 4.2, config: { name: 'Kliks per link', parameters: { method: 'GET', url: "={{ $('Instellingen').first().json.statsUrl }}", authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth', options: { timeout: 60000 } } } });
const kliksPerDag = node({ type: 'n8n-nodes-base.httpRequest', version: 4.2, config: { name: 'Kliks per dag', parameters: { method: 'GET', url: "={{ $('Instellingen').first().json.dagenUrl }}", authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth', options: { timeout: 60000 } } } });
const linkpaginas = node({ type: 'n8n-nodes-base.code', version: 2, config: { name: 'Linkpaginas', parameters: { mode: 'runOnceForAllItems', language: 'javaScript', jsCode: `const c = $('Instellingen').first().json;
const basis = c.statsUrl.split('/api/')[0];
return [{ json: { url: basis + '/api/links?app=' + c.app + '&limit=1' } }, { json: { url: basis + '/api/export/links' } }];` } } });
const linksOphalen = node({ type: 'n8n-nodes-base.httpRequest', version: 4.2, config: { name: 'Links ophalen', parameters: { method: 'GET', url: '={{ $json.url }}', authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth', options: { timeout: 120000, batching: { batch: { batchSize: 1, batchInterval: 200 } }, response: { response: { responseFormat: 'text', outputPropertyName: 'data' } } } } } });
const structuur = node({ type: 'n8n-nodes-base.dataTable', version: 1.1, config: { name: 'Structuur', parameters: { resource: 'row', operation: 'get', dataTableId: { __rl: true, mode: 'id', value: 'KLsdrA6TdGMTTZwK' }, matchType: 'allConditions', filters: { conditions: [{ keyName: 'app', condition: 'eq', keyValue: "={{ $('Instellingen').first().json.app }}" }] }, returnAll: true } } });
const samenstellen = node({ type: 'n8n-nodes-base.code', version: 2, config: { name: 'Samenstellen', parameters: { mode: 'runOnceForAllItems', language: 'javaScript', jsCode: `const c = $('Instellingen').first().json;
const vr = $('Blad lezen').first().json.valueRanges || [];
const waarden = (i) => (vr[i] && vr[i].values) || [];
const tekst = (v) => (v === undefined || v === null ? '' : String(v));
const inst = new Map(waarden(0).map((r) => [tekst(r[0]).trim(), tekst(r[1]).trim()]));
if (inst.get('app') !== c.app) throw new Error('Bestemming wijkt af: werkblad ' + c.blad + ' hoort bij app "' + (inst.get('app') || '?') + '", niet bij "' + c.app + '". Er is niets geschreven.');
const vanaf = inst.get('bruikbaar vanaf week') || '';
if (vanaf && c.week < vanaf) throw new Error('Week ' + c.week + ' ligt voor de eerste bruikbare week (' + vanaf + ') van ' + c.appnaam + '. Er is niets geschreven.');
const ondernemers = waarden(1).filter((r) => tekst(r[0]).trim()).map((r) => ({ id: tekst(r[0]), naam: tekst(r[1]), soort: tekst(r[2]), websites: tekst(r[3]), telefoon: tekst(r[4]), email: tekst(r[5]), vermeld_op: tekst(r[6]), paginas: r[7], controle: tekst(r[8]), gecontroleerd: tekst(r[9]), samenvoegen: tekst(r[10]), meetellen: tekst(r[11]), sinds: tekst(r[12]) }));
const koppelingen = waarden(2).filter((r) => tekst(r[0]).trim()).map((r) => ({ sleutel: tekst(r[0]), id: tekst(r[1]), handmatig: tekst(r[2]) }));
const NL = String.fromCharCode(10);
function csv(tekst) {
  const rijen = [];
  let rij = [];
  let veld = '';
  let q = false;
  for (let i = 0; i < tekst.length; i++) {
    const ch = tekst[i];
    if (q) {
      if (ch === '"') { if (tekst[i + 1] === '"') { veld += '"'; i++; } else q = false; }
      else veld += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { rij.push(veld); veld = ''; }
    else if (ch === NL) { rij.push(veld); rijen.push(rij); rij = []; veld = ''; }
    else veld += ch;
  }
  if (veld !== '' || rij.length) { rij.push(veld); rijen.push(rij); }
  return rijen;
}
const perId = new Map();
let totaal = 0;
let lijst = false;
for (const it of $('Links ophalen').all()) {
  const d = tekst(it.json && it.json.data).trim();
  if (!d) continue;
  if (d[0] === '{') { totaal = Math.max(totaal, Number(JSON.parse(d).totaal) || 0); continue; }
  const rijen = csv(d);
  const kop = rijen.shift() || [];
  const k = (naam) => kop.indexOf(naam);
  const ki = { id: k('id'), app: k('app'), soort: k('soort'), cms: k('cms_item_id'), rubriek: k('rubriek'), titel: k('pagina_titel'), label: k('label'), oud: k('oorspronkelijke_url'), doel: k('doel_url'), actief: k('actief'), sinds: k('aangemaakt') };
  if (ki.id < 0 || ki.app < 0 || ki.cms < 0 || ki.doel < 0 || ki.actief < 0) throw new Error('De linklijst van de tracker heeft een onbekende opmaak (kolommen: ' + kop.join(', ').slice(0, 200) + '). Er is niets geschreven.');
  lijst = true;
  for (const r of rijen) {
    if (r[ki.app] !== c.app || !r[ki.id]) continue;
    perId.set(r[ki.id], { id: r[ki.id], app: r[ki.app], soort: r[ki.soort] || '', cms_item_id: r[ki.cms] || '', rubriek: r[ki.rubriek] || '', pagina_titel: r[ki.titel] || '', label: r[ki.label] || '', oorspronkelijke_url: r[ki.oud] || '', doel_url: r[ki.doel] || '', actief: r[ki.actief] === 'true', aangemaakt: r[ki.sinds] || '' });
  }
}
const links = Array.from(perId.values());
if (!lijst || !totaal || links.length < totaal) throw new Error('Niet alle links opgehaald: ' + links.length + ' van ' + totaal + '. Er is niets geschreven.');
const paginas = $('Structuur').all().map((it) => it.json).filter((p) => p && p.app === c.app).map((p) => ({ cms_item_id: String(p.cms_item_id), rubriek: p.rubriek || '', titel: p.titel || '', structuur: p.structuur || '', gepubliceerd: p.gepubliceerd || '', status: p.status || '', meetbaar: Number(p.meetbaar) || 0, los: Number(p.los) || 0, ongemeten_sinds: p.ongemeten_sinds || '', hersteld_op: p.hersteld_op || '' }));
const stats = ($('Kliks per link').first().json.rijen || []).filter((s) => !s.app || s.app === c.app);
const dagen = $('Kliks per dag').first().json.rijen || [];
return [{ json: { actie: 'rapport', invoer: { app: c.app, prefix: c.prefix, week: c.week, vandaag: c.vandaag, paginas, links, stats, dagen, bestaand: { ondernemers, koppelingen }, test_meetellen: /^(ja|j|true|1)$/i.test(inst.get("testpagina's meetellen") || '') } } }];` } } });
const kern = node({ type: 'n8n-nodes-base.executeWorkflow', version: 1.2, config: { name: 'Kern: rapport', parameters: { source: 'database', workflowId: { __rl: true, mode: 'id', value: 'g43FD1PMuajsaXt8' }, mode: 'once', workflowInputs: { mappingMode: 'defineBelow', value: { actie: '={{ $json.actie }}', invoer: '={{ $json.invoer }}' }, matchingColumns: [], schema: [{ id: 'actie', displayName: 'actie', type: 'string', display: true, required: false, defaultMatch: false, canBeUsedToMatch: true }, { id: 'invoer', displayName: 'invoer', type: 'object', display: true, required: false, defaultMatch: false, canBeUsedToMatch: true }] }, options: { waitForSubWorkflow: true } } } });
const schrijfopdrachten = node({ type: 'n8n-nodes-base.code', version: 2, config: { name: 'Schrijfopdrachten', parameters: { mode: 'runOnceForAllItems', language: 'javaScript', jsCode: `const c = $('Instellingen').first().json;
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

const weken = oud(5).filter((w) => String(cel(w[0])).trim()).map((w) => vul(w, 17));
const bestaand = weken.find((w) => w[0] === c.week);
const vorigeWeek = weken.find((w) => w[0] === c.vorige);
const verdacht = (k.verdacht || []).map((d) => d.dag);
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
return uit;` } } });
const teSchrijven = node({ type: 'n8n-nodes-base.code', version: 2, config: { name: 'Te schrijven', parameters: { mode: 'runOnceForAllItems', language: 'javaScript', jsCode: `return $input.all().filter((i) => i.json.schrijf === true).map((i) => ({ json: { body: i.json.body } }));` } } });
const schrijven = node({ type: 'n8n-nodes-base.httpRequest', version: 4.2, config: { name: 'Schrijven', parameters: { method: 'POST', url: "={{ $('Instellingen').first().json.schrijfUrl }}", authentication: 'predefinedCredentialType', nodeCredentialType: 'googleSheetsOAuth2Api', sendBody: true, specifyBody: 'json', jsonBody: '={{ JSON.stringify($json.body) }}', options: { timeout: 120000, batching: { batch: { batchSize: 1, batchInterval: 800 } } } } } });
const wekenSchrijven = node({ type: 'n8n-nodes-base.httpRequest', version: 4.2, config: { name: 'Weken schrijven', parameters: { method: 'POST', url: "={{ $('Instellingen').first().json.schrijfUrl }}", authentication: 'predefinedCredentialType', nodeCredentialType: 'googleSheetsOAuth2Api', sendBody: true, specifyBody: 'json', jsonBody: "={{ JSON.stringify($('Schrijfopdrachten').first().json.weken) }}", options: { timeout: 60000 } } } });
const mailKlaarzetten = node({ type: 'n8n-nodes-base.code', version: 2, config: { name: 'Weekmail klaarzetten', parameters: { mode: 'runOnceForAllItems', language: 'javaScript', jsCode: `const s = $('Schrijfopdrachten').first().json;
return s.mailen === true ? [{ json: { onderwerp: s.onderwerp, html: s.html } }] : [];` } } });
const weekmail = node({ type: 'n8n-nodes-base.gmail', version: 2.1, config: { name: 'Weekmail', parameters: { resource: 'message', operation: 'send', sendTo: 'ONTVANGER', subject: '={{ $json.onderwerp }}', emailType: 'html', message: '={{ $json.html }}', options: { appendAttribution: false } } } });
const mailVastleggen = node({ type: 'n8n-nodes-base.httpRequest', version: 4.2, config: { name: 'Mail vastleggen', parameters: { method: 'POST', url: "={{ $('Instellingen').first().json.schrijfUrl }}", authentication: 'predefinedCredentialType', nodeCredentialType: 'googleSheetsOAuth2Api', sendBody: true, specifyBody: 'json', jsonBody: "={{ JSON.stringify($('Schrijfopdrachten').first().json.mailVast) }}", options: { timeout: 60000 } } } });

export default workflow('linktracking-klikrapport-app-week', 'Linktracking | Klikrapport: één app en week (subworkflow)')
  .add(aanroep)
  .to(instellingen).to(bladLezen).to(kliksPerLink).to(kliksPerDag).to(linkpaginas).to(linksOphalen).to(structuur).to(samenstellen).to(kern)
  .to(schrijfopdrachten).to(teSchrijven).to(schrijven).to(wekenSchrijven).to(mailKlaarzetten).to(weekmail).to(mailVastleggen);
