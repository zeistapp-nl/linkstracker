// Maakt de SDK-code voor de subworkflow "Klikrapport: één app en week" uit de losse node-bestanden.
const fs = require('fs');
const pad = __dirname + '/nodes/';
const T = String.fromCharCode(96);
function code(f) {
  const s = fs.readFileSync(pad + f, 'utf8').split('\n').filter((r) => !/^\s*\/\//.test(r)).join('\n').trim();
  if (s.includes(T) || s.includes('${')) throw new Error(f + ' bevat een backtick of ${');
  return T + s.replace(/\\/g, '\\\\') + T;
}
const codeNode = (v, naam, f) => `const ${v} = node({ type: 'n8n-nodes-base.code', version: 2, config: { name: '${naam}', parameters: { mode: 'runOnceForAllItems', language: 'javaScript', jsCode: ${code(f)} } } });`;
const veld = (id, type) => `{ id: '${id}', displayName: '${id}', type: '${type}', display: true, required: false, defaultMatch: false, canBeUsedToMatch: true }`;
const uit = `import { workflow, node, trigger } from '@n8n/workflow-sdk';

const aanroep = trigger({ type: 'n8n-nodes-base.executeWorkflowTrigger', version: 1.3, config: { name: 'Aanroep', parameters: { inputSource: 'workflowInputs', workflowInputs: { values: [{ name: 'app', type: 'string' }, { name: 'week', type: 'string' }, { name: 'mail', type: 'boolean' }, { name: 'proef', type: 'boolean' }] } } } });
${codeNode('instellingen', 'Instellingen', 'instellingen.js')}
const bladLezen = node({ type: 'n8n-nodes-base.httpRequest', version: 4.2, config: { name: 'Blad lezen', parameters: { method: 'GET', url: '={{ $json.leesUrl }}', authentication: 'predefinedCredentialType', nodeCredentialType: 'googleSheetsOAuth2Api', options: { timeout: 60000 } } } });
const kliksPerLink = node({ type: 'n8n-nodes-base.httpRequest', version: 4.2, config: { name: 'Kliks per link', parameters: { method: 'GET', url: "={{ $('Instellingen').first().json.statsUrl }}", authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth', options: { timeout: 60000 } } } });
const kliksPerDag = node({ type: 'n8n-nodes-base.httpRequest', version: 4.2, config: { name: 'Kliks per dag', parameters: { method: 'GET', url: "={{ $('Instellingen').first().json.dagenUrl }}", authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth', options: { timeout: 60000 } } } });
${codeNode('linkpaginas', 'Linkpaginas', 'linkpaginas.js')}
const linksOphalen = node({ type: 'n8n-nodes-base.httpRequest', version: 4.2, config: { name: 'Links ophalen', parameters: { method: 'GET', url: '={{ $json.url }}', authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth', options: { timeout: 120000, batching: { batch: { batchSize: 1, batchInterval: 200 } }, response: { response: { responseFormat: 'text', outputPropertyName: 'data' } } } } } });
const structuur = node({ type: 'n8n-nodes-base.dataTable', version: 1.1, config: { name: 'Structuur', parameters: { resource: 'row', operation: 'get', dataTableId: { __rl: true, mode: 'id', value: 'KLsdrA6TdGMTTZwK' }, matchType: 'allConditions', filters: { conditions: [{ keyName: 'app', condition: 'eq', keyValue: "={{ $('Instellingen').first().json.app }}" }] }, returnAll: true } } });
${codeNode('samenstellen', 'Samenstellen', 'samenstellen.js')}
const kern = node({ type: 'n8n-nodes-base.executeWorkflow', version: 1.2, config: { name: 'Kern: rapport', parameters: { source: 'database', workflowId: { __rl: true, mode: 'id', value: 'g43FD1PMuajsaXt8' }, mode: 'once', workflowInputs: { mappingMode: 'defineBelow', value: { actie: '={{ $json.actie }}', invoer: '={{ $json.invoer }}' }, matchingColumns: [], schema: [${veld('actie', 'string')}, ${veld('invoer', 'object')}] }, options: { waitForSubWorkflow: true } } } });
${codeNode('schrijfopdrachten', 'Schrijfopdrachten', 'schrijfopdrachten.js')}
${codeNode('teSchrijven', 'Te schrijven', 'teschrijven.js')}
const schrijven = node({ type: 'n8n-nodes-base.httpRequest', version: 4.2, config: { name: 'Schrijven', parameters: { method: 'POST', url: "={{ $('Instellingen').first().json.schrijfUrl }}", authentication: 'predefinedCredentialType', nodeCredentialType: 'googleSheetsOAuth2Api', sendBody: true, specifyBody: 'json', jsonBody: '={{ JSON.stringify($json.body) }}', options: { timeout: 120000, batching: { batch: { batchSize: 1, batchInterval: 800 } } } } } });
const wekenSchrijven = node({ type: 'n8n-nodes-base.httpRequest', version: 4.2, config: { name: 'Weken schrijven', parameters: { method: 'POST', url: "={{ $('Instellingen').first().json.schrijfUrl }}", authentication: 'predefinedCredentialType', nodeCredentialType: 'googleSheetsOAuth2Api', sendBody: true, specifyBody: 'json', jsonBody: "={{ JSON.stringify($('Schrijfopdrachten').first().json.weken) }}", options: { timeout: 60000 } } } });
${codeNode('mailKlaarzetten', 'Weekmail klaarzetten', 'mailklaarzetten.js')}
const weekmail = node({ type: 'n8n-nodes-base.gmail', version: 2.1, config: { name: 'Weekmail', parameters: { resource: 'message', operation: 'send', sendTo: 'ONTVANGER', subject: '={{ $json.onderwerp }}', emailType: 'html', message: '={{ $json.html }}', options: { appendAttribution: false } } } });
const mailVastleggen = node({ type: 'n8n-nodes-base.httpRequest', version: 4.2, config: { name: 'Mail vastleggen', parameters: { method: 'POST', url: "={{ $('Instellingen').first().json.schrijfUrl }}", authentication: 'predefinedCredentialType', nodeCredentialType: 'googleSheetsOAuth2Api', sendBody: true, specifyBody: 'json', jsonBody: "={{ JSON.stringify($('Schrijfopdrachten').first().json.mailVast) }}", options: { timeout: 60000 } } } });

export default workflow('linktracking-klikrapport-app-week', 'Linktracking | Klikrapport: één app en week (subworkflow)')
  .add(aanroep)
  .to(instellingen).to(bladLezen).to(kliksPerLink).to(kliksPerDag).to(linkpaginas).to(linksOphalen).to(structuur).to(samenstellen).to(kern)
  .to(schrijfopdrachten).to(teSchrijven).to(schrijven).to(wekenSchrijven).to(mailKlaarzetten).to(weekmail).to(mailVastleggen);
`;
fs.mkdirSync(__dirname + '/uit', { recursive: true });
fs.writeFileSync(__dirname + '/uit/rapport.workflow.js', uit);
console.log('rapport.workflow.js', uit.length, 'tekens');
