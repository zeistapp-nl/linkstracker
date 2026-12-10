// Maakt van kern.cjs de tekst voor de n8n Code-node 'Kern' en de workflowcode van de kern-subworkflow.
// Gebruik: node n8n/klikrapport/bouw.cjs  (uitvoer in n8n/klikrapport/uit/)
const fs = require('fs');
const pad = (f) => __dirname + '/' + f;
const bron = fs.readFileSync(pad('kern.cjs'), 'utf8');
// Commentaarregels, inspringing en lege regels weg: de node bevat alleen de werkende code.
let blok = false;
const regels = [];
for (const r of bron.split('\n')) {
  const t = r.trim();
  if (blok) { if (t.includes('*/')) blok = false; continue; }
  if (t.startsWith('/**') || t.startsWith('/*')) { if (!t.includes('*/')) blok = true; continue; }
  if (!t || t.startsWith('//') || t.startsWith('if (typeof module')) continue;
  regels.push(t);
}
const staart = `
// Gegenereerd uit n8n/klikrapport/kern.cjs in de repo linkstracker. Wijzig de code daar en draai bouw.cjs.
const uit = [];
for (const item of $input.all()) {
  const j = item.json || {};
  const d = j.invoer || {};
  if (j.actie === 'structuur') {
    const st = KERN.structuurVan(String(d.html || ''));
    st.d = String(d.publicatiedatum || '').slice(0, 25);
    st.s = String(d.sha || '');
    uit.push({ json: { ok: true, sleutel: d.sleutel || '', structuur: JSON.stringify(st), aantal: st.l.length } });
  } else if (j.actie === 'rapport') {
    uit.push({ json: { ok: true, ...KERN.maakRapport(d) } });
  } else {
    throw new Error('Onbekende actie: ' + j.actie);
  }
}
return uit;
`;
const code = regels.join('\n') + '\n' + staart.trim() + '\n';
fs.writeFileSync(pad('uit/kern.node.js'), code);
if (code.includes('`') || code.includes('${')) throw new Error('backtick of ${ in de code: past niet in de workflowtekst');
const BT = String.fromCharCode(96);
const wf = [
  "import { workflow, node, trigger } from '@n8n/workflow-sdk';",
  '',
  "const aanroep = trigger({ type: 'n8n-nodes-base.executeWorkflowTrigger', version: 1.3, config: { name: 'Aanroep', parameters: { inputSource: 'workflowInputs', workflowInputs: { values: [{ name: 'actie', type: 'string' }, { name: 'invoer', type: 'object' }] } } } });",
  "const kern = node({ type: 'n8n-nodes-base.code', version: 2, config: { name: 'Kern', parameters: { mode: 'runOnceForAllItems', language: 'javaScript', jsCode: " + BT + code.replace(/\\/g, '\\\\') + BT + ' } } });',
  '',
  "export default workflow('linktracking-klikrapport-kern', 'Linktracking | Klikrapport: kern (subworkflow)')",
  '  .add(aanroep)',
  '  .to(kern);',
  '',
].join('\n');
fs.writeFileSync(pad('uit/kern.workflow.js'), wf);
// Controle: de node-code moet zelfstandig draaien en hetzelfde doen als de bron.
const f = new Function('$input', code);
const K = require('./kern.cjs');
const html = '<div data-pb-type="Winkelpagina"><div data-pb-contact-name>Test</div><a href="https://x.nl/r/AbCd1234">a</a></div>';
const r = f({ all: () => [{ json: { actie: 'structuur', invoer: { html, sha: 's', publicatiedatum: '2026-12-01' } } }] });
const verwacht = { ...K.structuurVan(html), d: '2026-12-01', s: 's' };
if (r[0].json.structuur !== JSON.stringify(verwacht)) throw new Error('node-code wijkt af van de bron');
console.log('kern.node.js', code.length, 'tekens;', 'kern.workflow.js', wf.length, 'tekens');
