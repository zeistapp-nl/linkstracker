// Te lezen pagina's: eerst nieuw of net verwerkt (aantal -1), daarna de herstelcontrole (lang niet gecontroleerd).
const MAX = 250;
const gezien = new Set();
const uit = [];
const neem = (naam, soort) => {
  for (const it of $(naam).all()) {
    const r = it.json || {};
    if (uit.length >= MAX) return;
    if (!r.sleutel || !r.app || !r.cms_item_id || gezien.has(r.sleutel)) continue;
    gezien.add(r.sleutel);
    uit.push({ json: {
      sleutel: r.sleutel, app: r.app, rubriek: r.rubriek || '', cms_item_id: String(r.cms_item_id), titel: r.titel || '', soort,
      oud: {
        status: r.status || '', aantal: Number(r.aantal), sha: r.sha || '', structuur: r.structuur || '', gepubliceerd: r.gepubliceerd || '', bijgewerkt: r.bijgewerkt || '',
        reden: r.reden || '', meetbaar: Number(r.meetbaar) || 0, los: Number(r.los) || 0, ongemeten_sinds: r.ongemeten_sinds || '', hersteld_op: r.hersteld_op || '',
        sha_verwerkt: r.sha_verwerkt || '', aangeboden_sha: r.aangeboden_sha || '', aangeboden_op: r.aangeboden_op || '',
      },
    } });
  }
};
neem('Zonder structuur', 'verwerkt');
neem('Lang niet gecontroleerd', 'controle');
return uit;
