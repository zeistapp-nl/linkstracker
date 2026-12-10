// Koppelt elke app vast aan zijn eigen werkblad en bepaalt de week (maandag t/m zondag, Nederlandse tijd).
const BLADEN = {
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
  const m = /^(\d{4})-W(\d{2})$/.exec(week);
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
} }];
