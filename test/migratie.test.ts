import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { readFileSync } from 'node:fs';
import { maakPool, migreer, type Pool } from '../src/db.js';
import { bouwServer, type Onderdelen } from '../src/server.js';
import { BASIS, H } from './helpers.js';

// Migratie 004 op een database die er uitziet als productie vóór de wijziging:
// bestaande links houden hun meet-ID, sleutel en volgnummer, en krijgen de campagne uit hun oorspronkelijke URL.

const dbNaam = `lt_mig_${process.pid}_${Date.now()}`;
let pool: Pool;
let delen: Onderdelen | undefined;

const OUD: [string, string, string, string, number, string, string, string][] = [
  // id, cms_item, sleutel_url, soort, volgnr, oorspronkelijke_url, doel_url, toelichting
  ['AAAAAAA1', 'n1', 'https://adverteerder.nl/actie', 'web', 1,
    'https://adverteerder.nl/actie?utm_source=zeistapp&utm_medium=banner&utm_campaign=herfst%20actie&utm_content=boven',
    'https://adverteerder.nl/actie?utm_source=zeistapp&utm_medium=banner&utm_campaign=herfst%20actie&utm_content=boven', 'campagne en inhoud'],
  ['AAAAAAA2', 'n1', 'https://adverteerder.nl/actie', 'web', 2,
    'https://adverteerder.nl/actie?utm_campaign=winter+sale', 'https://adverteerder.nl/actie?utm_campaign=winter+sale', 'alleen campagne, plus als spatie'],
  ['AAAAAAA3', 'p1', 'https://winkel.nl', 'web', 1,
    'https://winkel.nl', 'https://winkel.nl/?utm_source=zeistapp&utm_medium=app&utm_campaign=winkels', 'geen eigen UTM: de campagne in doel_url is door de linktracker toegevoegd'],
  ['AAAAAAA4', 'p1', 'tel:0301234567', 'bellen', 1, 'tel:030 123 45 67', 'tel:030 123 45 67', 'bellink'],
  ['AAAAAAA5', 'p1', 'https://winkel.nl/x', 'web', 1,
    'https://winkel.nl/x?utm_source=nieuwsbrief&utm_medium=email', 'https://winkel.nl/x?utm_source=nieuwsbrief&utm_medium=email', 'UTM zonder campagne'],
];

before(async () => {
  const beheer = new pg.Client({ connectionString: `${BASIS}/postgres` });
  await beheer.connect();
  await beheer.query(`CREATE DATABASE ${dbNaam}`);
  await beheer.end();
  pool = maakPool(`${BASIS}/${dbNaam}`);
  // De stand van productie: migraties 001 tot en met 003
  await pool.query(`CREATE TABLE schema_migraties (naam text PRIMARY KEY, uitgevoerd timestamptz NOT NULL DEFAULT now())`);
  for (const f of ['001_init.sql', '002_apps.sql', '003_soort.sql']) {
    await pool.query(readFileSync(new URL(`../src/migrations/${f}`, import.meta.url), 'utf8'));
    await pool.query(`INSERT INTO schema_migraties (naam) VALUES ($1)`, [f]);
  }
  await pool.query(`UPDATE apps SET rewrite_modus = 'aan'`);
  for (const [id, item, sleutel, soort, volgnr, oorspronkelijk, doel] of OUD) {
    await pool.query(
      `INSERT INTO links (id, app_id, cms_item_id, rubriek, sleutel_url, volgnr, oorspronkelijke_url, doel_url, soort)
       VALUES ($1, 1, $2, 'Nieuwtjes', $3, $4, $5, $6, $7)`,
      [id, item, sleutel, volgnr, oorspronkelijk, doel, soort],
    );
  }
  await pool.query(
    `INSERT INTO clicks (link_id, app_id, ts, ip_hash, ua_klasse, is_bot, is_dubbel, bron, classificatie)
     VALUES ('AAAAAAA1', 1, now(), 'x', 'ios_webview', false, false, 'app', 'mens'), ('AAAAAAA1', 1, now(), 'y', 'ios_webview', false, false, 'app', 'mens')`,
  );
});

after(async () => {
  if (delen) await delen.app.close();
  await pool.end();
  const b = new pg.Client({ connectionString: `${BASIS}/postgres` });
  await b.connect();
  await b.query(`DROP DATABASE IF EXISTS ${dbNaam} WITH (FORCE)`);
  await b.end();
});

test('migratie 004: bestaande links houden ID, sleutel en volgnummer en krijgen hun huidige campagne', async () => {
  const voor = (await pool.query(`SELECT id, cms_item_id, sleutel_url, volgnr, oorspronkelijke_url, doel_url, actief, bijgewerkt FROM links ORDER BY id`)).rows;
  assert.deepEqual(await migreer(pool), ['004_plaatsing.sql', '004_campagne_vullen']);
  const na = (await pool.query(`SELECT id, cms_item_id, sleutel_url, volgnr, oorspronkelijke_url, doel_url, actief, bijgewerkt FROM links ORDER BY id`)).rows;
  assert.deepEqual(na, voor, 'aan de bestaande kolommen verandert niets');
  const extra = (await pool.query(`SELECT id, campagne, op_pagina FROM links ORDER BY id`)).rows;
  assert.deepEqual(extra.map((r) => [r.id, r.campagne, r.op_pagina]), [
    ['AAAAAAA1', 'herfst actie|boven', true],
    ['AAAAAAA2', 'winter sale', true],
    ['AAAAAAA3', '', true],
    ['AAAAAAA4', '', true],
    ['AAAAAAA5', '', true],
  ]);
  assert.equal((await pool.query(`SELECT count(*)::int AS n FROM clicks WHERE link_id = 'AAAAAAA1'`)).rows[0].n, 2);
  // een tweede keer opstarten doet niets
  assert.deepEqual(await migreer(pool), []);
});

test('na de migratie: dezelfde pagina opnieuw verwerken geeft dezelfde meet-ID\'s, een nieuwe campagne een nieuw ID', async () => {
  delen = await bouwServer(pool);
  await delen.cache.laadAlles();
  await delen.app.ready();
  const verwerk = async (cms_item_id: string, html: string) => {
    const r = await delen!.app.inject({ method: 'POST', url: '/api/rewrite', headers: H, payload: { app: 'zeist', cms_item_id, rubriek: 'Nieuwtjes', html, contact_meten: true } });
    assert.equal(r.statusCode, 200, r.body);
    return r.json();
  };
  const a = (u: string) => `<a href="${u.replace(/&/g, '&amp;')}">link</a>`;
  // de oorspronkelijke pagina's (met de ruwe URL's) opnieuw aangeboden
  const n1 = await verwerk('n1', a(OUD[0][5]) + a(OUD[1][5]));
  assert.deepEqual(n1.links.map((l: { id: string; status: string }) => [l.id, l.status]), [['AAAAAAA1', 'bestaand'], ['AAAAAAA2', 'bestaand']]);
  const p1 = await verwerk('p1', a(OUD[2][5]) + a(OUD[3][5]) + a(OUD[4][5]));
  assert.deepEqual(p1.links.map((l: { id: string; status: string }) => [l.id, l.status]), [['AAAAAAA3', 'bestaand'], ['AAAAAAA4', 'bestaand'], ['AAAAAAA5', 'bestaand']]);
  assert.equal(n1.nieuw + p1.nieuw, 0);
  assert.equal((await pool.query(`SELECT count(*)::int AS n FROM links`)).rows[0].n, OUD.length);

  // de pagina's zoals ze nu live staan (met meetlinks) opnieuw aangeboden: ook niets nieuws
  const live = await verwerk('n1', n1.html);
  assert.deepEqual([live.gewijzigd, live.nieuw], [0, 0]);

  // de redactie zet een nieuwe campagne op de eerste banner
  const nieuw = await verwerk('n1', a(OUD[0][5].replace('herfst%20actie', 'kerst')) + a(OUD[1][5]));
  assert.equal(nieuw.links[0].status, 'nieuw');
  assert.notEqual(nieuw.links[0].id, 'AAAAAAA1');
  assert.equal(nieuw.links[1].id, 'AAAAAAA2');
  const oud = (await pool.query(`SELECT campagne, op_pagina, actief, doel_url FROM links WHERE id = 'AAAAAAA1'`)).rows[0];
  assert.deepEqual([oud.campagne, oud.op_pagina, oud.actief], ['herfst actie|boven', false, true]);
  assert.match(oud.doel_url, /herfst%20actie/);
  assert.equal((await pool.query(`SELECT count(*)::int AS n FROM clicks WHERE link_id = 'AAAAAAA1'`)).rows[0].n, 2);
});
