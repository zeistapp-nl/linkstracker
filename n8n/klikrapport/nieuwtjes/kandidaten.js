// Nieuwe Nieuwtjes krijgen direct meetlinks. Kandidaat is elk zichtbaar bericht dat korter dan VENSTER_MIN geleden is gepubliceerd.
// Vaste (sticky) pagina's, concepten en testpagina's doen niet mee: die lopen via de uurronde, de nachtronde en de paginacontrole.
// Lukt het lezen van een lijst niet, dan slaat deze ronde die app over; vijf minuten later volgt de volgende ronde.
const VENSTER_MIN = 180;
const CMS_APP = { zeist: '5451', gooisemeren: '5506' };
const MND = { januari: 1, februari: 2, maart: 3, april: 4, mei: 5, juni: 6, juli: 7, augustus: 8, september: 9, oktober: 10, november: 11, december: 12,
  january: 1, february: 2, march: 3, may: 5, june: 6, july: 7, august: 8, october: 10 };
const vragen = $('Apps').all().map((i) => i.json);
const nu = DateTime.now().setZone('Europe/Amsterdam');
const uit = [];
const gezien = new Set();
$input.all().forEach((i, n) => {
  const a = i.json || {};
  const v = vragen[n] || {};
  if (!v.app || a.ok === false || !Array.isArray(a.items)) return;
  if (a.app && CMS_APP[v.app] && String(a.app) !== CMS_APP[v.app]) return;
  const zonderDatum = [];
  let zichtbaar = 0, metDatum = 0;
  for (const it of a.items) {
    const t = String(it.tekst || '');
    if (/^\[(TEST|HULP|VOORBEELD)\]/.test(t)) continue;
    // De CMS-lijst is Nederlands; de Engelse woorden blijven herkend voor het geval de taal wisselt.
    if (!/ (?:Visible|Zichtbaar) /.test(' ' + t + ' ')) continue;
    if (/ Sticky (?:until|tot) /.test(t)) continue;
    zichtbaar++;
    const sleutel = v.app + '|' + it.id;
    if (gezien.has(sleutel)) continue;
    gezien.add(sleutel);
    const basis = { sleutel, app: v.app, rubriek: 'Nieuwtjes', cms_item_id: String(it.id) };
    const m = t.match(/^(.*?)(?: \d+)? (?:Visible|Zichtbaar) (\d{1,2}) ([A-Za-z]+) (\d{4}) (\d{2}):(\d{2})(?: |$)/);
    const maand = m ? MND[m[3].toLowerCase()] : 0;
    const d = maand ? DateTime.fromObject({ year: +m[4], month: maand, day: +m[2], hour: +m[5], minute: +m[6] }, { zone: 'Europe/Amsterdam' }) : null;
    if (!d || !d.isValid) {
      zonderDatum.push({ ...basis, titel: t.split(/ \d+ (?=[A-Z])| (?:Visible|Zichtbaar) /)[0].trim(), gepubliceerd: '', leeftijd_min: 0 });
      continue;
    }
    metDatum++;
    const leeftijd = Math.round(nu.diff(d, 'minutes').minutes);
    if (leeftijd < -2 || leeftijd > VENSTER_MIN) continue;
    uit.push({ json: { ...basis, titel: m[1].trim(), gepubliceerd: d.toISO(), leeftijd_min: leeftijd } });
  }
  // Publicatiedatum nergens herkend: de lijsttekst is veranderd. Dan de bovenste vijf zichtbare berichten nalopen (de lijst staat op nieuwste eerst).
  if (zichtbaar >= 5 && !metDatum) for (const k of zonderDatum.slice(0, 5)) uit.push({ json: k });
});
return uit;
