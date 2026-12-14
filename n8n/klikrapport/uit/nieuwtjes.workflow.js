import { workflow, node, trigger, switchCase } from '@n8n/workflow-sdk';

const klok = trigger({ type: 'n8n-nodes-base.scheduleTrigger', version: 1.4, config: { name: 'Elke 5 minuten overdag', parameters: { rule: { interval: [{ field: 'cronExpression', expression: '3-58/5 6-23 * * *' }] } } } });
const apps = node({ type: 'n8n-nodes-base.code', version: 2, config: { name: 'Apps', parameters: { mode: 'runOnceForAllItems', language: 'javaScript', jsCode: `// Beide apps, elk één lijstpagina van Nieuwtjes (100 regels: de vaste pagina's en de nieuwste berichten).
return [{ json: { app: 'zeist' } }, { json: { app: 'gooisemeren' } }];` } } });
const leesLijst = node({ type: 'n8n-nodes-base.executeWorkflow', version: 1.2, config: { name: 'CMS: lees lijst', onError: 'continueRegularOutput', parameters: { source: 'database', workflowId: { __rl: true, mode: 'id', value: 'RUAsge6tfdG1heo1' }, mode: 'each', workflowInputs: { mappingMode: 'defineBelow', value: { app: '={{ $json.app }}', actie: 'lees_lijst', rubriek: 'Nieuwtjes', aantal: 100, pagina: 1 }, matchingColumns: [], schema: [{ id: 'app', displayName: 'app', type: 'string', display: true, required: false, defaultMatch: false, canBeUsedToMatch: true }, { id: 'actie', displayName: 'actie', type: 'string', display: true, required: false, defaultMatch: false, canBeUsedToMatch: true }, { id: 'rubriek', displayName: 'rubriek', type: 'string', display: true, required: false, defaultMatch: false, canBeUsedToMatch: true }, { id: 'aantal', displayName: 'aantal', type: 'number', display: true, required: false, defaultMatch: false, canBeUsedToMatch: true }, { id: 'pagina', displayName: 'pagina', type: 'number', display: true, required: false, defaultMatch: false, canBeUsedToMatch: true }] }, options: { waitForSubWorkflow: true } } } });
const kandidaten = node({ type: 'n8n-nodes-base.code', version: 2, config: { name: 'Kandidaten', parameters: { mode: 'runOnceForAllItems', language: 'javaScript', jsCode: `// Nieuwe Nieuwtjes krijgen direct meetlinks. Kandidaat is elk zichtbaar bericht dat korter dan VENSTER_MIN geleden is gepubliceerd.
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
    if (/^\\[(TEST|HULP|VOORBEELD)\\]/.test(t)) continue;
    // De CMS-lijst is Nederlands; de Engelse woorden blijven herkend voor het geval de taal wisselt.
    if (!/ (?:Visible|Zichtbaar) /.test(' ' + t + ' ')) continue;
    if (/ Sticky (?:until|tot) /.test(t)) continue;
    zichtbaar++;
    const sleutel = v.app + '|' + it.id;
    if (gezien.has(sleutel)) continue;
    gezien.add(sleutel);
    const basis = { sleutel, app: v.app, rubriek: 'Nieuwtjes', cms_item_id: String(it.id) };
    const m = t.match(/^(.*?)(?: \\d+)? (?:Visible|Zichtbaar) (\\d{1,2}) ([A-Za-z]+) (\\d{4}) (\\d{2}):(\\d{2})(?: |$)/);
    const maand = m ? MND[m[3].toLowerCase()] : 0;
    const d = maand ? DateTime.fromObject({ year: +m[4], month: maand, day: +m[2], hour: +m[5], minute: +m[6] }, { zone: 'Europe/Amsterdam' }) : null;
    if (!d || !d.isValid) {
      zonderDatum.push({ ...basis, titel: t.split(/ \\d+ (?=[A-Z])| (?:Visible|Zichtbaar) /)[0].trim(), gepubliceerd: '', leeftijd_min: 0 });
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
return uit;` } } });
const alBekend = node({ type: 'n8n-nodes-base.dataTable', version: 1.1, config: { name: 'Al bekend?', alwaysOutputData: true, parameters: { resource: 'row', operation: 'get', dataTableId: { __rl: true, mode: 'id', value: 'Vk3oftvSu1REdkxU', cachedResultName: 'linktracking_migratie' }, matchType: 'allConditions', filters: { conditions: [{ keyName: 'sleutel', condition: 'eq', keyValue: '={{ $json.sleutel }}' }] }, returnAll: true } } });
const beslissen = node({ type: 'n8n-nodes-base.code', version: 2, config: { name: 'Beslissen', parameters: { mode: 'runOnceForAllItems', language: 'javaScript', jsCode: `// Per kandidaat: staat de pagina nog niet in de wachtrijtabel, dan is ze nieuw en wordt ze direct verwerkt.
// Een directe verwerking die mislukte wordt opnieuw geprobeerd: niet vaker dan eens per OPNIEUW_NA_MIN en tot OPNIEUW_TOT_MIN na publicatie.
// Daarna neemt de nachtronde het over. Fouten in de controle na opslaan worden nooit automatisch herhaald.
// Pagina's die al in de wachtrij staan (wachtend) of klaar zijn blijven hier ongemoeid.
// PROEF = true: alleen tonen wat er zou gebeuren, er wordt niets geschreven.
const PROEF = false;
const OPNIEUW_NA_MIN = 10, OPNIEUW_TOT_MIN = 60;
const kandidaten = $('Kandidaten').all().map((i) => i.json);
const rijen = new Map();
for (const i of $input.all()) { const r = i.json || {}; if (r.sleutel) rijen.set(r.sleutel, r); }
const nu = Date.now();
const uit = [];
for (const k of kandidaten) {
  const b = rijen.get(k.sleutel);
  let actie = '';
  if (!b) actie = 'nieuw';
  else if (b.status === 'fout' && !/^Controle na schrijven|^Teruglezen/.test(String(b.fout || ''))) {
    const laatst = Date.parse(b.bijgewerkt || b.updatedAt || '') || 0;
    if (k.leeftijd_min <= OPNIEUW_TOT_MIN && nu - laatst >= OPNIEUW_NA_MIN * 60000) actie = 'opnieuw';
  }
  if (!actie) continue;
  uit.push({ json: { actie: PROEF ? 'proef_' + actie : actie, sleutel: k.sleutel, app: k.app, rubriek: 'Nieuwtjes', cms_item_id: k.cms_item_id, titel: k.titel, ondernemer_koppelen: false, gepubliceerd: k.gepubliceerd, leeftijd_min: k.leeftijd_min } });
}
return uit;` } } });
const nieuwOfOpnieuw = switchCase({ version: 3.4, config: { name: 'Nieuw of opnieuw', parameters: { mode: 'expression', numberOutputs: 3, output: "={{ $json.actie === 'nieuw' ? 0 : ($json.actie === 'opnieuw' ? 1 : 2) }}" } } });
const nieuweRij = node({ type: 'n8n-nodes-base.code', version: 2, config: { name: 'Nieuwe rij', parameters: { mode: 'runOnceForAllItems', language: 'javaScript', jsCode: `// Rij voor de wachtrijtabel. De status is 'fout' met de tekst 'Verwerking afgebroken' tot de verwerking hieronder klaar is:
// zo pakt de gewone wachtrij de pagina niet tegelijk op, en blijft de verwerking onverhoopt steken, dan probeert de nachtronde het vanzelf opnieuw.
return $input.all().map((i) => { const k = i.json; return { json: { sleutel: k.sleutel, app: k.app, rubriek: 'Nieuwtjes', cms_item_id: String(k.cms_item_id), titel: k.titel, status: 'fout', ondernemer_koppelen: false, gewijzigd: 0, links: '', fout: 'Verwerking afgebroken: directe verwerking van dit Nieuwtje is niet afgerond', html_voor: '', sha_voor: '', sha_na: '', bijgewerkt: $now.toISO() } }; });` } } });
const inTabel = node({ type: 'n8n-nodes-base.dataTable', version: 1.1, config: { name: 'In wachtrijtabel zetten', parameters: { resource: 'row', operation: 'insert', dataTableId: { __rl: true, mode: 'id', value: 'Vk3oftvSu1REdkxU', cachedResultName: 'linktracking_migratie' }, columns: { mappingMode: 'autoMapInputData', schema: [], value: {} }, options: {} } } });
const teVerwerken = node({ type: 'n8n-nodes-base.code', version: 2, config: { name: 'Te verwerken', parameters: { mode: 'runOnceForAllItems', language: 'javaScript', jsCode: `// De zojuist toegevoegde pagina's, met de velden die de verwerking nodig heeft.
return $('Beslissen').all().filter((i) => i.json.actie === 'nieuw').map((i) => ({ json: i.json }));` } } });
const verwerken = node({ type: 'n8n-nodes-base.executeWorkflow', version: 1.2, config: { name: 'Pagina verwerken', onError: 'continueRegularOutput', parameters: { source: 'database', workflowId: { __rl: true, mode: 'id', value: '6reP2sta5W8X18O6' }, mode: 'each', workflowInputs: { mappingMode: 'defineBelow', value: { sleutel: '={{ $json.sleutel }}', app: '={{ $json.app }}', rubriek: '={{ $json.rubriek }}', cms_item_id: '={{ $json.cms_item_id }}', titel: '={{ $json.titel }}', ondernemer_koppelen: false, contact_meten: true }, matchingColumns: [], schema: [{ id: 'sleutel', displayName: 'sleutel', type: 'string', display: true, required: false, defaultMatch: false, canBeUsedToMatch: true }, { id: 'app', displayName: 'app', type: 'string', display: true, required: false, defaultMatch: false, canBeUsedToMatch: true }, { id: 'rubriek', displayName: 'rubriek', type: 'string', display: true, required: false, defaultMatch: false, canBeUsedToMatch: true }, { id: 'cms_item_id', displayName: 'cms_item_id', type: 'string', display: true, required: false, defaultMatch: false, canBeUsedToMatch: true }, { id: 'titel', displayName: 'titel', type: 'string', display: true, required: false, defaultMatch: false, canBeUsedToMatch: true }, { id: 'ondernemer_koppelen', displayName: 'ondernemer_koppelen', type: 'boolean', display: true, required: false, defaultMatch: false, canBeUsedToMatch: true }, { id: 'contact_meten', displayName: 'contact_meten', type: 'boolean', display: true, required: false, defaultMatch: false, canBeUsedToMatch: true }] }, options: { waitForSubWorkflow: true } } } });

export default workflow('linktracking-nieuwtjes-direct', 'Linktracking | Nieuwtjes direct verwerken (elke 5 minuten)')
  .add(klok)
  .to(apps).to(leesLijst).to(kandidaten).to(alBekend).to(beslissen)
  .to(nieuwOfOpnieuw
    .onCase(0, nieuweRij.to(inTabel.to(teVerwerken.to(verwerken))))
    .onCase(1, verwerken));
