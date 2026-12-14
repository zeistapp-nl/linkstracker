// Maakt de SDK-code voor de workflow "Linktracking | Nieuwtjes direct verwerken" uit de losse node-bestanden.
const fs = require('fs');
const T = String.fromCharCode(96);
// node bouw-nieuwtjes.cjs --proef zet de proefstand aan: de workflow toont dan alleen wat hij zou doen.
const PROEF = process.argv.includes('--proef');
function code(f) {
  let s = fs.readFileSync(__dirname + '/' + f, 'utf8').trim();
  if (PROEF && f === 'beslissen.js') { if (!s.includes('const PROEF = false;')) throw new Error('PROEF-regel niet gevonden'); s = s.replace('const PROEF = false;', 'const PROEF = true;'); }
  if (s.includes(T) || s.includes('${')) throw new Error(f + ' bevat een backtick of ${');
  return T + s.replace(/\\/g, '\\\\') + T;
}
const codeNode = (v, naam, f) => `const ${v} = node({ type: 'n8n-nodes-base.code', version: 2, config: { name: '${naam}', parameters: { mode: 'runOnceForAllItems', language: 'javaScript', jsCode: ${code(f)} } } });`;
const veld = (id, type) => `{ id: '${id}', displayName: '${id}', type: '${type}', display: true, required: false, defaultMatch: false, canBeUsedToMatch: true }`;
const TABEL = `{ __rl: true, mode: 'id', value: 'Vk3oftvSu1REdkxU', cachedResultName: 'linktracking_migratie' }`;
const uit = `import { workflow, node, trigger, switchCase } from '@n8n/workflow-sdk';

const klok = trigger({ type: 'n8n-nodes-base.scheduleTrigger', version: 1.4, config: { name: 'Elke 5 minuten overdag', parameters: { rule: { interval: [{ field: 'cronExpression', expression: '3-58/5 6-23 * * *' }] } } } });
${codeNode('apps', 'Apps', 'apps.js')}
const leesLijst = node({ type: 'n8n-nodes-base.executeWorkflow', version: 1.2, config: { name: 'CMS: lees lijst', onError: 'continueRegularOutput', parameters: { source: 'database', workflowId: { __rl: true, mode: 'id', value: 'RUAsge6tfdG1heo1' }, mode: 'each', workflowInputs: { mappingMode: 'defineBelow', value: { app: '={{ $json.app }}', actie: 'lees_lijst', rubriek: 'Nieuwtjes', aantal: 100, pagina: 1 }, matchingColumns: [], schema: [${[veld('app', 'string'), veld('actie', 'string'), veld('rubriek', 'string'), veld('aantal', 'number'), veld('pagina', 'number')].join(', ')}] }, options: { waitForSubWorkflow: true } } } });
${codeNode('kandidaten', 'Kandidaten', 'kandidaten.js')}
const alBekend = node({ type: 'n8n-nodes-base.dataTable', version: 1.1, config: { name: 'Al bekend?', alwaysOutputData: true, parameters: { resource: 'row', operation: 'get', dataTableId: ${TABEL}, matchType: 'allConditions', filters: { conditions: [{ keyName: 'sleutel', condition: 'eq', keyValue: '={{ $json.sleutel }}' }] }, returnAll: true } } });
${codeNode('beslissen', 'Beslissen', 'beslissen.js')}
const nieuwOfOpnieuw = switchCase({ version: 3.4, config: { name: 'Nieuw of opnieuw', parameters: { mode: 'expression', numberOutputs: 3, output: "={{ $json.actie === 'nieuw' ? 0 : ($json.actie === 'opnieuw' ? 1 : 2) }}" } } });
${codeNode('nieuweRij', 'Nieuwe rij', 'nieuwe-rij.js')}
const inTabel = node({ type: 'n8n-nodes-base.dataTable', version: 1.1, config: { name: 'In wachtrijtabel zetten', parameters: { resource: 'row', operation: 'insert', dataTableId: ${TABEL}, columns: { mappingMode: 'autoMapInputData', schema: [], value: {} }, options: {} } } });
${codeNode('teVerwerken', 'Te verwerken', 'te-verwerken.js')}
const verwerken = node({ type: 'n8n-nodes-base.executeWorkflow', version: 1.2, config: { name: 'Pagina verwerken', onError: 'continueRegularOutput', parameters: { source: 'database', workflowId: { __rl: true, mode: 'id', value: '6reP2sta5W8X18O6' }, mode: 'each', workflowInputs: { mappingMode: 'defineBelow', value: { sleutel: '={{ $json.sleutel }}', app: '={{ $json.app }}', rubriek: '={{ $json.rubriek }}', cms_item_id: '={{ $json.cms_item_id }}', titel: '={{ $json.titel }}', ondernemer_koppelen: false, contact_meten: true }, matchingColumns: [], schema: [${[veld('sleutel', 'string'), veld('app', 'string'), veld('rubriek', 'string'), veld('cms_item_id', 'string'), veld('titel', 'string'), veld('ondernemer_koppelen', 'boolean'), veld('contact_meten', 'boolean')].join(', ')}] }, options: { waitForSubWorkflow: true } } } });

export default workflow('linktracking-nieuwtjes-direct', 'Linktracking | Nieuwtjes direct verwerken (elke 5 minuten)')
  .add(klok)
  .to(apps).to(leesLijst).to(kandidaten).to(alBekend).to(beslissen)
  .to(nieuwOfOpnieuw
    .onCase(0, nieuweRij.to(inTabel.to(teVerwerken.to(verwerken))))
    .onCase(1, verwerken));
`;
fs.mkdirSync(__dirname + '/../uit', { recursive: true });
const doel = PROEF ? 'nieuwtjes-proef.workflow.js' : 'nieuwtjes.workflow.js';
fs.writeFileSync(__dirname + '/../uit/' + doel, uit);
console.log(doel, uit.length, 'tekens');
