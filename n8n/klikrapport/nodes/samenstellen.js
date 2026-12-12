// Controleert de bestemming en zet alle invoer voor de berekening bij elkaar.
const c = $('Instellingen').first().json;
const vr = $('Blad lezen').first().json.valueRanges || [];
const waarden = (i) => (vr[i] && vr[i].values) || [];
const tekst = (v) => (v === undefined || v === null ? '' : String(v));
const inst = new Map(waarden(0).map((r) => [tekst(r[0]).trim(), tekst(r[1]).trim()]));
if (inst.get('app') !== c.app) throw new Error('Bestemming wijkt af: werkblad ' + c.blad + ' hoort bij app "' + (inst.get('app') || '?') + '", niet bij "' + c.app + '". Er is niets geschreven.');
const vanaf = inst.get('bruikbaar vanaf week') || '';
if (vanaf && c.week < vanaf) throw new Error('Week ' + c.week + ' ligt voor de eerste bruikbare week (' + vanaf + ') van ' + c.appnaam + '. Er is niets geschreven.');
const ondernemers = waarden(1).filter((r) => tekst(r[0]).trim()).map((r) => ({ id: tekst(r[0]), naam: tekst(r[1]), soort: tekst(r[2]), websites: tekst(r[3]), telefoon: tekst(r[4]), email: tekst(r[5]), vermeld_op: tekst(r[6]), paginas: r[7], controle: tekst(r[8]), gecontroleerd: tekst(r[9]), samenvoegen: tekst(r[10]), meetellen: tekst(r[11]), sinds: tekst(r[12]) }));
const koppelingen = waarden(2).filter((r) => tekst(r[0]).trim()).map((r) => ({ sleutel: tekst(r[0]), id: tekst(r[1]), handmatig: tekst(r[2]) }));
// De linklijst komt als CSV (alle apps, vaste volgorde); het aantal van deze app komt uit een aparte telling.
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
return [{ json: { actie: 'rapport', invoer: { app: c.app, prefix: c.prefix, week: c.week, vandaag: c.vandaag, paginas, links, stats, dagen, bestaand: { ondernemers, koppelingen }, test_meetellen: /^(ja|j|true|1)$/i.test(inst.get("testpagina's meetellen") || '') } } }];
