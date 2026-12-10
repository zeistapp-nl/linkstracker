import type { Pool } from './db.js';
import { registreerFout } from './db.js';
import { DagSleutels, amsterdamDag, ipHash, toestelHash } from './privacy.js';
import { beoordeelUa } from './bots.js';

export interface RuweKlik {
  linkId: string;
  appId: number;
  ts: Date;
  ip: string;
  ua: string | undefined;
  /** Accept-Language van het verzoek; helpt twee toestellen achter hetzelfde adres uit elkaar te houden */
  taal?: string;
  bron: string;
  /** mens/bot wordt in de worker bepaald; overige classificaties worden vooraf gezet */
  classificatie: 'normaal' | 'inactief' | 'domein_mismatch' | 'neutrale_host';
}

export interface Tellers {
  ontvangen: number;
  opgeslagen: number;
  verworpen: number;
  mislukte_flushes: number;
  onbekend_id: number;
  head: number;
  /** Kliks die als uitbarsting van automatisch verkeer zijn aangemerkt (ook alsnog aangemerkte eerdere kliks) */
  uitbarsting: number;
}

/** Klasse waaraan een klik uit een uitbarsting in de cijfers te herkennen is. */
export const UITBARSTING = 'bot:uitbarsting';

export interface UitbarstingOpties {
  /** Zoveel verschillende links binnen het venster vanaf één toestel = automatisch verkeer. 0 = regel uit. */
  links: number;
  vensterMs: number;
  /** Zo lang telt het toestel daarna nog als automatisch verkeer */
  blokMs: number;
}

/** Eén recente klik van een toestel. idx = plek in de batch die nu wordt weggeschreven, -1 = staat al in de database. */
interface Spoor { t: number; link: string; ts: string; hash: string; idx: number; bot: boolean }

/**
 * Begrensde wachtrij voor klikregistratie.
 * - Redirect plaatst alleen een gebeurtenis in geheugen (O(1)), wacht nooit op de database.
 * - Worker schrijft in batches binnen één transactie; bij een fout blijven de gebeurtenissen staan
 *   en wordt opnieuw geprobeerd met oplopende wachttijd.
 * - Bij een volle wachtrij wordt de nieuwste gebeurtenis verworpen en geteld (nooit ongemerkt).
 * - Tellers worden per dag in metriek_dag weggeschreven: ontvangen = opgeslagen + verworpen + in wachtrij.
 * - Bij afsluiten (SIGTERM) wordt de wachtrij leeggeschreven binnen een tijdslimiet.
 *
 * Dubbele klik: zelfde link vanaf hetzelfde toestel (IP-adres + volledige user-agent + taal, alleen als hash in het geheugen)
 * binnen het venster. Twee toestellen op hetzelfde wifi met een andere user-agent of taal tellen dus allebei.
 * Beperking: twee toestellen van exact hetzelfde type, met dezelfde versie en taal, achter hetzelfde adres, die binnen het
 * venster op dezelfde link tikken, zijn niet te onderscheiden; de tweede telt dan als dubbel.
 *
 * Uitbarsting: een toestel dat binnen korte tijd op veel verschillende links klikt (een crawler die pagina's afloopt en zich
 * als gewone browser voordoet) is automatisch verkeer. Ook de kliks die het in dat venster al deed worden alsnog bot.
 */
export class KlikWachtrij {
  private rij: RuweKlik[] = [];
  private timer: NodeJS.Timeout | null = null;
  private bezig = false;
  private wachtTot = 0;
  private backoffMs = 1000;
  private recent = new Map<string, number>(); // dubbelcontrole: link|toestel -> tijdstip
  private venster = new Map<string, Spoor[]>(); // uitbarsting: toestel -> recente kliks
  private geblokkeerd = new Map<string, number>(); // uitbarsting: toestel -> telt als automatisch verkeer tot dit tijdstip
  private gemeldeTellers: Tellers;
  tellers: Tellers = { ontvangen: 0, opgeslagen: 0, verworpen: 0, mislukte_flushes: 0, onbekend_id: 0, head: 0, uitbarsting: 0 };
  laatsteFlushOk: Date | null = null;
  laatsteFout: string | null = null;
  /** Klok voor het opruimen van de stand in het geheugen; in tests te vervangen */
  klok: () => number = Date.now;
  maxDiepte = 0;

  constructor(
    private pool: Pool,
    private sleutels: DagSleutels,
    private opties: { max: number; batch: number; intervalMs: number; dubbelVensterMs: number; uitbarsting?: UitbarstingOpties },
  ) {
    this.gemeldeTellers = { ...this.tellers };
  }

  get diepte(): number {
    return this.rij.length;
  }

  plaats(k: RuweKlik): boolean {
    this.tellers.ontvangen++;
    if (this.rij.length >= this.opties.max) {
      this.tellers.verworpen++;
      return false;
    }
    this.rij.push(k);
    if (this.rij.length > this.maxDiepte) this.maxDiepte = this.rij.length;
    return true;
  }

  start(): void {
    this.timer = setInterval(() => void this.flush(), this.opties.intervalMs);
    this.timer.unref();
  }

  async stop(timeoutMs = 8000): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    const eind = Date.now() + timeoutMs;
    this.wachtTot = 0;
    while (this.rij.length && Date.now() < eind) {
      const ok = await this.flush(true);
      if (!ok) await new Promise((r) => setTimeout(r, 300));
    }
    if (this.rij.length) {
      this.tellers.verworpen += this.rij.length;
      console.error(JSON.stringify({ niveau: 'fout', soort: 'afsluiten_niet_leeg', verloren: this.rij.length }));
      this.rij = [];
    }
    await this.schrijfTellers().catch(() => {});
  }

  /** Schrijft één batch weg. Geeft true als er niets mis ging. */
  async flush(forceer = false): Promise<boolean> {
    if (this.bezig || !this.rij.length) return true;
    if (!forceer && Date.now() < this.wachtTot) return true;
    this.bezig = true;
    const batch = this.rij.slice(0, this.opties.batch);
    try {
      const { rijen, nieuwRecent, nieuwVenster, nieuwBlok, alsnogBot, uitbarsting } = await this.verrijk(batch);
      await this.schrijf(rijen, alsnogBot);
      // Pas na een geslaagde schrijfactie overnemen: bij een mislukte flush wordt dezelfde batch opnieuw beoordeeld
      for (const [k, t] of nieuwRecent) this.recent.set(k, t);
      for (const [k, spoor] of nieuwVenster) this.venster.set(k, spoor.map((x) => ({ ...x, idx: -1 })));
      for (const [k, t] of nieuwBlok) this.geblokkeerd.set(k, t);
      this.tellers.uitbarsting += uitbarsting;
      this.rij.splice(0, batch.length);
      this.tellers.opgeslagen += batch.length;
      this.laatsteFlushOk = new Date();
      this.backoffMs = 1000;
      this.wachtTot = 0;
      return true;
    } catch (e) {
      this.tellers.mislukte_flushes++;
      this.laatsteFout = (e as Error).message;
      this.wachtTot = Date.now() + this.backoffMs;
      this.backoffMs = Math.min(this.backoffMs * 2, 30000);
      console.error(JSON.stringify({ niveau: 'fout', soort: 'klik_flush', bericht: this.laatsteFout, wachtrij: this.rij.length }));
      return false;
    } finally {
      this.bezig = false;
    }
  }

  private async verrijk(batch: RuweKlik[]) {
    const uit: unknown[][] = [];
    const nieuwRecent = new Map<string, number>();
    const nieuwVenster = new Map<string, Spoor[]>();
    const nieuwBlok = new Map<string, number>();
    const alsnogBot: Spoor[] = [];
    let uitbarsting = 0;
    const u = this.opties.uitbarsting && this.opties.uitbarsting.links > 0 ? this.opties.uitbarsting : null;
    const nu = this.klok();
    for (const [k, t] of this.recent) if (nu - t > this.opties.dubbelVensterMs * 2) this.recent.delete(k);
    if (u) {
      for (const [k, spoor] of this.venster) if (!spoor.length || nu - spoor[spoor.length - 1].t > u.vensterMs * 2) this.venster.delete(k);
      for (const [k, tot] of this.geblokkeerd) if (nu > tot + u.vensterMs) this.geblokkeerd.delete(k);
    }
    for (const k of batch) {
      const ua = beoordeelUa(k.ua);
      const dag = amsterdamDag(k.ts);
      const dagSleutel = await this.sleutels.sleutel(dag);
      const hash = ipHash(dagSleutel, k.ip, ua.klasse);
      const toestel = toestelHash(dagSleutel, k.ip, k.ua, k.taal);
      const t = k.ts.getTime();
      const ts = k.ts.toISOString();
      let isBot = ua.isBot;
      let klasse = ua.klasse;
      if (u && !isBot) {
        // Kopie per toestel: de gedeelde stand verandert pas na een geslaagde schrijfactie
        const spoor = (nieuwVenster.get(toestel) ?? (this.venster.get(toestel) ?? []).map((x) => ({ ...x })))
          .filter((x) => Math.abs(t - x.t) < u.vensterMs);
        const deze: Spoor = { t, link: k.linkId, ts, hash, idx: uit.length, bot: false };
        spoor.push(deze);
        nieuwVenster.set(toestel, spoor);
        const blokTot = nieuwBlok.get(toestel) ?? this.geblokkeerd.get(toestel);
        const veelLinks = new Set(spoor.map((x) => x.link)).size >= u.links;
        if (veelLinks || (blokTot !== undefined && t < blokTot)) {
          isBot = true;
          klasse = UITBARSTING;
          deze.bot = true;
          uitbarsting++;
          nieuwBlok.set(toestel, t + u.blokMs);
          // De kliks die dit toestel in het venster al deed, tellen alsnog als automatisch verkeer
          if (veelLinks) {
            for (const x of spoor) {
              if (x.bot) continue;
              x.bot = true;
              uitbarsting++;
              if (x.idx >= 0) {
                uit[x.idx][4] = UITBARSTING;
                uit[x.idx][5] = true;
                uit[x.idx][6] = false;
                uit[x.idx][8] = 'bot';
              } else alsnogBot.push(x);
            }
          }
        }
      }
      const sleutel = `${k.linkId}|${toestel}`;
      const vorige = nieuwRecent.get(sleutel) ?? this.recent.get(sleutel);
      const isDubbel = !isBot && vorige !== undefined && t - vorige < this.opties.dubbelVensterMs;
      if (!isBot && !isDubbel) nieuwRecent.set(sleutel, t);
      const classificatie = isBot ? 'bot' : k.classificatie === 'normaal' ? 'mens' : k.classificatie;
      uit.push([k.linkId, k.appId, ts, hash, klasse, isBot, isDubbel, k.bron, classificatie]);
    }
    return { rijen: uit, nieuwRecent, nieuwVenster, nieuwBlok, alsnogBot, uitbarsting };
  }

  private async schrijf(rijen: unknown[][], alsnogBot: Spoor[] = []): Promise<void> {
    if (!rijen.length) return;
    const kol = 9;
    const waarden: unknown[] = [];
    const plekken = rijen.map((r, i) => {
      waarden.push(...r);
      return `(${Array.from({ length: kol }, (_, j) => `$${i * kol + j + 1}`).join(',')})`;
    });
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `INSERT INTO clicks (link_id, app_id, ts, ip_hash, ua_klasse, is_bot, is_dubbel, bron, classificatie) VALUES ${plekken.join(',')}`,
        waarden,
      );
      if (alsnogBot.length) {
        // Eerder weggeschreven kliks van hetzelfde toestel uit het venster van de uitbarsting
        await client.query(
          `UPDATE clicks c SET is_bot = true, is_dubbel = false, ua_klasse = $4, classificatie = 'bot'
             FROM unnest($1::text[], $2::timestamptz[], $3::text[]) AS x(link_id, ts, ip_hash)
            WHERE c.link_id = x.link_id AND c.ts = x.ts AND c.ip_hash = x.ip_hash AND NOT c.is_bot`,
          [alsnogBot.map((x) => x.link), alsnogBot.map((x) => x.ts), alsnogBot.map((x) => x.hash), UITBARSTING],
        );
      }
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw e;
    } finally {
      client.release();
    }
  }

  /** Delta's van tellers naar metriek_dag (aanroepen per minuut). */
  async schrijfTellers(): Promise<void> {
    const delta: [string, number][] = [];
    for (const k of Object.keys(this.tellers) as (keyof Tellers)[]) {
      const d = this.tellers[k] - this.gemeldeTellers[k];
      if (d) delta.push([k, d]);
    }
    if (!delta.length) return;
    const dag = amsterdamDag();
    try {
      for (const [k, d] of delta) {
        await this.pool.query(
          `INSERT INTO metriek_dag (dag, sleutel, waarde) VALUES ($1, $2, $3)
           ON CONFLICT (dag, sleutel) DO UPDATE SET waarde = metriek_dag.waarde + EXCLUDED.waarde`,
          [dag, k, d],
        );
        this.gemeldeTellers[k as keyof Tellers] += d;
      }
      if (delta.some(([k]) => k === 'verworpen')) {
        await registreerFout(this.pool, 'kliks_verworpen', { aantal: delta.find(([k]) => k === 'verworpen')![1] });
      }
    } catch {
      /* volgende minuut opnieuw */
    }
  }
}
