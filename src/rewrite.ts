import { randomInt } from 'node:crypto';
import type { Pool } from './db.js';
import type { Cache, AppInfo } from './cache.js';
import { config, normaliseerBron } from './config.js';
import { vindLinks, vervangHrefs, alleenHrefsGewijzigd } from './html.js';
import { beoordeelUrl, contactLink, sleutelUrl, metUtm, slugCampagne, hostVan, campagneVan, type ContactSoort } from './url.js';

const ALFABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
export function nieuwId(): string {
  let s = '';
  for (let i = 0; i < 8; i++) s += ALFABET[randomInt(ALFABET.length)];
  return s;
}

export interface RewriteInvoer {
  app: string;
  cms_item_id: string;
  rubriek?: string;
  pagina_titel?: string;
  html: string;
  bron?: string;
  dry_run?: boolean;
  /** Ook bel- en maillinks (tel:, mailto:) registreren en laten meten met een melding. Standaard uit. */
  contact_meten?: boolean;
}

export interface RewriteLink {
  id: string | null;
  status: 'nieuw' | 'bestaand' | 'al_getrackt' | 'overgeslagen' | 'geweigerd';
  label: string;
  oorspronkelijke_url: string;
  doel_url?: string;
  reden?: string;
  soort?: 'web' | ContactSoort;
}

export interface RewriteUitvoer {
  html: string;
  modus: 'uit' | 'dry_run' | 'aan';
  gevonden: number;
  gewijzigd: number;
  nieuw: number;
  bestaand: number;
  links: RewriteLink[];
  waarschuwingen: string[];
}

export class RewriteFout extends Error {
  constructor(public status: number, bericht: string) {
    super(bericht);
  }
}

const STIL_OVERSLAAN = /^(protocol_(mailto|tel|sms|whatsapp|ftp|geo|maps|intent|zeistapp|gooisemerenapp|businessapps)|geen_absolute_url|leeg)$/;

export async function herschrijf(pool: Pool, cache: Cache, invoer: RewriteInvoer, client: string): Promise<RewriteUitvoer> {
  const app = cache.appVoorSlug(invoer.app);
  if (!app || !app.actief) throw new RewriteFout(400, `Onbekende of inactieve app: ${invoer.app}`);
  if (typeof invoer.html !== 'string') throw new RewriteFout(400, 'html ontbreekt');
  if (invoer.html.length > 2_000_000) throw new RewriteFout(413, 'html te groot (max 2 MB)');
  const itemId = String(invoer.cms_item_id ?? '').trim();
  if (!itemId || itemId.length > 100) throw new RewriteFout(400, 'cms_item_id ontbreekt of is te lang');
  const bron = normaliseerBron(invoer.bron);
  if (bron === 'onbekend') throw new RewriteFout(400, `Onbekende bron: ${invoer.bron}`);

  const modus: RewriteUitvoer['modus'] = invoer.dry_run ? 'dry_run' : app.rewriteModus;
  const gevonden = vindLinks(invoer.html);
  const waarschuwingen: string[] = [];
  const resultaat: RewriteLink[] = [];

  if (modus === 'uit') {
    return { html: invoer.html, modus, gevonden: gevonden.length, gewijzigd: 0, nieuw: 0, bestaand: 0, links: [], waarschuwingen: ['tracking staat uit voor deze app'] };
  }

  const eigenDomeinen = new Map<string, AppInfo>();
  for (const a of cache.apps.values()) eigenDomeinen.set(a.domein.toLowerCase(), a);

  // Een eigen meetadres: https://<adres van de linktracker>/m/<id>
  const isMeetUrl = (waarde: string): boolean => {
    try {
      const u = new URL(waarde.trim());
      return cache.isEigenHost(u.hostname) && /^\/m\/[A-Za-z0-9]{8}$/.test(u.pathname);
    } catch {
      return false;
    }
  };

  /**
   * Een link die een (nieuw of bestaand) meet-ID krijgt. url ontbreekt bij een bel- of maillink: daar blijft de href
   * staan en wordt de klik gemeld. kopieVan: de link stond al als meetlink in de pagina, maar met het ID van een andere plek.
   */
  type Voorlopig = { idx: number; soort: 'web' | ContactSoort; url?: URL; sleutel: string; campagne: string; label: string; ruw: string; kopieVan?: string };
  type Kandidaat = Voorlopig & { volgnr: number };
  const voorlopig: Voorlopig[] = [];
  /** Links die al via de linktracker lopen (/r/<id>); of het ID bij deze plek hoort blijkt pas in de database. */
  const getrackt: { idx: number; id: string; label: string; ruw: string }[] = [];

  gevonden.forEach((l, idx) => {
    const ruw = l.href;
    const contact = invoer.contact_meten ? contactLink(ruw) : null;
    if (contact) {
      if (l.ping && !isMeetUrl(l.ping.waarde)) {
        resultaat[idx] = { id: null, status: 'overgeslagen', label: l.label, oorspronkelijke_url: ruw, reden: 'bestaand_ping_attribuut', soort: contact.soort };
        waarschuwingen.push(`Link "${l.label || ruw.slice(0, 60)}" niet gemeten: heeft al een ander ping-attribuut`);
        return;
      }
      voorlopig.push({ idx, soort: contact.soort, sleutel: contact.sleutel, campagne: '', label: l.label, ruw });
      return;
    }
    const oordeel = beoordeelUrl(ruw);
    if (!oordeel.ok) {
      const stil = STIL_OVERSLAAN.test(oordeel.reden);
      resultaat[idx] = { id: null, status: stil ? 'overgeslagen' : 'geweigerd', label: l.label, oorspronkelijke_url: ruw, reden: oordeel.reden };
      if (!stil) waarschuwingen.push(`Link "${l.label || ruw.slice(0, 60)}" niet herschreven: ${oordeel.reden}`);
      return;
    }
    const host = oordeel.url.hostname.toLowerCase();
    const eigen = eigenDomeinen.get(host);
    if (eigen || cache.isEigenHost(host)) {
      const m = oordeel.url.pathname.match(/^\/r\/([A-Za-z0-9]{8})$/);
      resultaat[idx] = { id: m?.[1] ?? null, status: 'al_getrackt', label: l.label, oorspronkelijke_url: ruw };
      if (m) getrackt.push({ idx, id: m[1], label: l.label, ruw });
      return;
    }
    const kaal = hostVan(oordeel.url);
    if (config.nietHerschrijven.some((h) => kaal === h || kaal.endsWith('.' + h))) {
      resultaat[idx] = { id: null, status: 'overgeslagen', label: l.label, oorspronkelijke_url: ruw, reden: 'uitgezonderde_host' };
      return;
    }
    voorlopig.push({ idx, soort: 'web', url: oordeel.url, sleutel: sleutelUrl(oordeel.url), campagne: campagneVan(oordeel.url), label: l.label, ruw });
  });

  const db = await pool.connect();
  const vervangingen: { start: number; eind: number; nieuweHref: string; quote: string }[] = [];
  const metingen: { link: (typeof gevonden)[number]; url: string }[] = [];
  let nieuw = 0;
  let bestaand = 0;
  const cacheUpdates: { id: string; doel: string }[] = [];
  try {
    await db.query('BEGIN');
    // Voorkomt dat twee gelijktijdige verwerkingen van dezelfde pagina dubbele links maken
    await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`${app.id}|${itemId}`]);
    const { rows: bestaandeRijen } = await db.query(
      `SELECT id, sleutel_url, volgnr, campagne, doel_url, oorspronkelijke_url, handmatig_vast, soort, op_pagina FROM links WHERE app_id = $1 AND cms_item_id = $2`,
      [app.id, itemId],
    );
    // Een plaatsing = plek op de pagina (bestemming + volgnummer) binnen één campagne
    const bekend = new Map(bestaandeRijen.map((r) => [`${r.sleutel_url}|${r.volgnr}|${r.campagne}`, r]));
    const eigenRij = new Map(bestaandeRijen.map((r) => [r.id as string, r]));

    // Meetlinks die al in de pagina staan. Hoort het ID bij deze pagina, dan blijft de link zoals hij is.
    // Hoort het bij een andere pagina of app (pagina of blok gekopieerd), of staat hetzelfde ID er vaker in,
    // dan krijgt deze plek een eigen link naar dezelfde bestemming: anders tellen de kliks bij de verkeerde plaatsing.
    const bezet = new Map<string, Set<number>>(); // bestemming -> volgnummers die op deze pagina in gebruik zijn
    const bezetten = (sleutel: string, volgnr: number) => {
      const s = bezet.get(sleutel) ?? new Set<number>();
      bezet.set(sleutel, s);
      s.add(volgnr);
    };
    const gezien = new Set<string>(); // meet-ID's die na deze verwerking in de pagina staan
    const vreemd = [...new Set(getrackt.filter((g) => !eigenRij.has(g.id)).map((g) => g.id))];
    const { rows: vreemdeRijen } = vreemd.length
      ? await db.query(`SELECT id, app_id, cms_item_id, oorspronkelijke_url, doel_url, handmatig_vast, soort FROM links WHERE id = ANY($1::text[])`, [vreemd])
      : { rows: [] };
    const vreemdeRij = new Map(vreemdeRijen.map((r) => [r.id as string, r]));
    for (const g of getrackt) {
      const eigen = eigenRij.get(g.id);
      if (eigen && !gezien.has(g.id)) {
        gezien.add(g.id);
        bezetten(eigen.sleutel_url, eigen.volgnr);
        continue;
      }
      const bronRij = eigen ?? vreemdeRij.get(g.id);
      if (!bronRij) {
        waarschuwingen.push(`Meetlink ${g.id} is onbekend bij de linktracker; link ongewijzigd gelaten`);
        continue;
      }
      if (bronRij.soort !== 'web') continue;
      // Voorlopige paginasleutel (tmp:...): de links worden na het opslaan omgekoppeld naar deze pagina
      if (!eigen && bronRij.app_id === app.id && /^tmp:/.test(bronRij.cms_item_id)) continue;
      const bronUrl: string = bronRij.handmatig_vast ? bronRij.doel_url : bronRij.oorspronkelijke_url;
      const oordeel = beoordeelUrl(bronUrl);
      if (!oordeel.ok || cache.isEigenHost(oordeel.url.hostname)) {
        waarschuwingen.push(`Meetlink ${g.id} hoort bij een andere plek, maar de bestemming is niet bruikbaar; link ongewijzigd gelaten`);
        continue;
      }
      voorlopig.push({ idx: g.idx, soort: 'web', url: oordeel.url, sleutel: sleutelUrl(oordeel.url), campagne: campagneVan(oordeel.url), label: g.label, ruw: bronUrl, kopieVan: g.id });
      waarschuwingen.push(eigen
        ? `Meetlink ${g.id} staat vaker in deze pagina: de herhaling krijgt een eigen meetlink`
        : `Meetlink ${g.id} hoort bij een andere pagina: deze plek krijgt een eigen meetlink`);
    }
    // Volgnummer: het laagste dat op deze pagina nog vrij is voor die bestemming. Zonder meetlinks in de pagina
    // is dat de volgorde van voorkomen (1, 2, 3), zodat opnieuw verwerken dezelfde ID's geeft.
    voorlopig.sort((a, b) => a.idx - b.idx);
    const kandidaten: Kandidaat[] = voorlopig.map((v) => {
      const s = bezet.get(v.sleutel) ?? new Set<number>();
      let volgnr = 1;
      while (s.has(volgnr)) volgnr++;
      bezetten(v.sleutel, volgnr);
      return { ...v, volgnr };
    });
    const ondernemer = await zoekOndernemers(db, app.id, itemId, kandidaten.flatMap((k) => (k.url ? [hostVan(k.url)] : [])));

    for (const k of kandidaten) {
      // Bel- en maillinks: de bestemming is de href zelf, zonder UTM
      const doel = k.url
        ? metUtm(k.url, {
            source: app.utmSource,
            medium: bron,
            campaign: slugCampagne(invoer.rubriek),
            uitzonderingen: config.utmUitzonderingen,
          }).url
        : k.ruw.trim();
      const ondernemerId = ondernemer.perCmsItem ?? (k.url ? ondernemer.perHost.get(hostVan(k.url)) : undefined) ?? null;
      const oud = bekend.get(`${k.sleutel}|${k.volgnr}|${k.campagne}`);
      let id: string;
      let doelGebruikt = doel;
      if (oud) {
        id = oud.id;
        bestaand++;
        if (oud.handmatig_vast) {
          doelGebruikt = oud.doel_url;
          if (oud.doel_url !== doel) waarschuwingen.push(`Link ${id} heeft een handmatig vastgezette bestemming; nieuwe bestemming genegeerd`);
        } else if (oud.doel_url !== doel) {
          await db.query(`INSERT INTO link_wijzigingen (link_id, veld, oud, nieuw, door) VALUES ($1,'doel_url',$2,$3,$4)`, [id, oud.doel_url, doel, `rewrite:${client}`]);
        }
        await db.query(
          `UPDATE links SET rubriek = $2, pagina_titel = $3, label = $4, oorspronkelijke_url = $5, doel_url = $6,
             ondernemer_id = COALESCE(ondernemer_id, $7), actief = true, bijgewerkt = now() WHERE id = $1`,
          [id, invoer.rubriek ?? null, invoer.pagina_titel ?? null, k.label || null, k.ruw, doelGebruikt, ondernemerId],
        );
      } else {
        id = await voegToe(db, [app.id, itemId, invoer.rubriek ?? null, invoer.pagina_titel ?? null, k.sleutel, k.volgnr, k.ruw, doel, k.label || null, ondernemerId, k.soort, k.campagne]);
        nieuw++;
        // Zelfde plek, andere campagne: de vorige link blijft bestaan (kliks, doorsturen) en verwijst hier naar zijn opvolger
        const vorige = bestaandeRijen.find((r) => r.sleutel_url === k.sleutel && r.volgnr === k.volgnr && r.campagne !== k.campagne && r.op_pagina);
        if (vorige) {
          await db.query(`INSERT INTO link_wijzigingen (link_id, veld, oud, nieuw, door) VALUES ($1,'campagne',$2,$3,$4)`,
            [vorige.id, vorige.campagne, `${k.campagne} (nieuwe link ${id})`, `rewrite:${client}`]);
        }
      }
      gezien.add(id);
      cacheUpdates.push({ id, doel: doelGebruikt });
      const adres = `https://${cache.linkDomein(app)}/${k.soort === 'web' ? 'r' : 'm'}/${id}${bron === 'app' ? '' : `?b=${bron}`}`;
      const g = gevonden[k.idx];
      if (k.soort === 'web') vervangingen.push({ start: g.start, eind: g.eind, nieuweHref: adres, quote: g.quote });
      else metingen.push({ link: g, url: adres });
      resultaat[k.idx] = { id: modus === 'aan' || oud ? id : null, status: oud ? 'bestaand' : 'nieuw', label: k.label, oorspronkelijke_url: k.ruw, doel_url: doelGebruikt, soort: k.soort };
      if (k.kopieVan) resultaat[k.idx].reden = `kopie_van_${k.kopieVan}`;
    }
    // Bijhouden welke links nog in de pagina staan. Een link die is weggehaald of vervangen blijft doorsturen,
    // maar is zo te herkennen. Zonder contact_meten zijn bel- en maillinks niet bekeken en blijven ze ongemoeid.
    await db.query(
      `UPDATE links SET op_pagina = (id = ANY($3::text[]))
        WHERE app_id = $1 AND cms_item_id = $2 AND (soort = 'web' OR $4::boolean) AND op_pagina <> (id = ANY($3::text[]))`,
      [app.id, itemId, [...gezien], invoer.contact_meten === true],
    );

    const gewijzigd = vervangingen.length + metingen.length;
    const nieuweHtml = vervangHrefs(invoer.html, vervangingen, metingen);
    if (!alleenHrefsGewijzigd(invoer.html, nieuweHtml, isMeetUrl)) {
      throw new RewriteFout(500, 'Veiligheidscontrole: herschreven HTML wijkt buiten de links af; niets opgeslagen');
    }
    await db.query(
      `INSERT INTO verwerkingen (app_id, cms_item_id, bron, modus, gevonden, gewijzigd, nieuw, waarschuwingen, client)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [app.id, itemId, bron, modus, gevonden.length, gewijzigd, nieuw, JSON.stringify(waarschuwingen), client],
    );
    if (modus === 'aan') {
      await db.query('COMMIT');
      for (const u of cacheUpdates) cache.zet({ id: u.id, appId: app.id, doelUrl: u.doel, actief: true });
      return { html: nieuweHtml, modus, gevonden: gevonden.length, gewijzigd, nieuw, bestaand, links: resultaat.filter(Boolean), waarschuwingen };
    }
    // dry_run: alles terugdraaien, maar wel vastleggen dat er een proefverwerking was
    await db.query('ROLLBACK');
    await pool.query(
      `INSERT INTO verwerkingen (app_id, cms_item_id, bron, modus, gevonden, gewijzigd, nieuw, waarschuwingen, client)
       VALUES ($1,$2,$3,'dry_run',$4,$5,$6,$7,$8)`,
      [app.id, itemId, bron, gevonden.length, gewijzigd, nieuw, JSON.stringify(waarschuwingen), client],
    );
    return { html: invoer.html, modus, gevonden: gevonden.length, gewijzigd: 0, nieuw, bestaand, links: resultaat.filter(Boolean), waarschuwingen: [...waarschuwingen, `proefmodus: ${gewijzigd} link(s) zouden worden herschreven`] };
  } catch (e) {
    await db.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    db.release();
  }
}

async function voegToe(db: import('pg').PoolClient, waarden: unknown[]): Promise<string> {
  for (let poging = 0; poging < 5; poging++) {
    const id = nieuwId();
    try {
      await db.query('SAVEPOINT nieuw_id');
      await db.query(
        `INSERT INTO links (id, app_id, cms_item_id, rubriek, pagina_titel, sleutel_url, volgnr, oorspronkelijke_url, doel_url, label, ondernemer_id, soort, campagne)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
        [id, ...waarden],
      );
      await db.query('RELEASE SAVEPOINT nieuw_id');
      return id;
    } catch (e) {
      await db.query('ROLLBACK TO SAVEPOINT nieuw_id');
      if ((e as { constraint?: string }).constraint !== 'links_pkey') throw e;
    }
  }
  throw new Error('Kon geen uniek link-id maken');
}

async function zoekOndernemers(db: import('pg').PoolClient, appId: number, itemId: string, hosts: string[]) {
  const { rows } = await db.query(
    `SELECT k.type, k.waarde, k.ondernemer_id FROM ondernemer_koppelingen k
       JOIN ondernemers o ON o.id = k.ondernemer_id AND o.app_id = $1 AND o.actief
      WHERE (k.type = 'cms_item' AND k.waarde = $2) OR (k.type = 'host' AND k.waarde = ANY($3))`,
    [appId, itemId, hosts],
  );
  const perHost = new Map<string, number>();
  let perCmsItem: number | undefined;
  for (const r of rows) {
    if (r.type === 'cms_item') perCmsItem = r.ondernemer_id;
    else perHost.set(r.waarde, r.ondernemer_id);
  }
  return { perHost, perCmsItem };
}
