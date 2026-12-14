// Per kandidaat: staat de pagina nog niet in de wachtrijtabel, dan is ze nieuw en wordt ze direct verwerkt.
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
return uit;
