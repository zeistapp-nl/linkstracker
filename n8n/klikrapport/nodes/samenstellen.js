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
const links = [];
let totaal = 0;
for (const it of $('Links ophalen').all()) {
  const j = it.json || {};
  totaal = Math.max(totaal, Number(j.totaal) || 0);
  for (const l of j.links || []) if (l && l.app === c.app) links.push(l);
}
if (!totaal || links.length < totaal) throw new Error('Niet alle links opgehaald: ' + links.length + ' van ' + totaal + '. Er is niets geschreven.');
const paginas = $('Structuur').all().map((it) => it.json).filter((p) => p && p.app === c.app).map((p) => ({ cms_item_id: String(p.cms_item_id), rubriek: p.rubriek || '', titel: p.titel || '', structuur: p.structuur || '', gepubliceerd: p.gepubliceerd || '' }));
const stats = ($('Kliks per link').first().json.rijen || []).filter((s) => !s.app || s.app === c.app);
const dagen = $('Kliks per dag').first().json.rijen || [];
return [{ json: { actie: 'rapport', invoer: { app: c.app, prefix: c.prefix, week: c.week, vandaag: c.vandaag, paginas, links, stats, dagen, bestaand: { ondernemers, koppelingen }, test_meetellen: /^(ja|j|true|1)$/i.test(inst.get("testpagina's meetellen") || '') } } }];
