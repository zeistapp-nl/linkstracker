import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Cache } from './cache.js';
import type { KlikWachtrij, RuweKlik } from './wachtrij.js';
import { normaliseerBron } from './config.js';
import { isContactDoel } from './url.js';

const ID = /^[A-Za-z0-9]{8}$/;
const ANDERE_METHODES = ['GET', 'HEAD', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'] as const;

function hostZonderPoort(req: FastifyRequest): string {
  return (req.headers.host ?? '').trim().toLowerCase().replace(/:\d+$/, '');
}

/**
 * Ontvangstadres voor het kenmerk ping op bel- en maillinks.
 *
 * Een link als <a href="tel:0301234567" ping="https://<adres>/p/<id>"> blijft een gewone bel-link. Bij het
 * tikken stuurt de app op de achtergrond een POST (Content-Type text/ping, inhoud "PING") naar dit adres.
 * De bezoeker merkt daar niets van en wacht er niet op.
 *
 * - Antwoordt altijd direct met 204; het tellen gebeurt daarna en loopt via dezelfde wachtrij als /r/:id,
 *   met dezelfde herkenning van automatisch verkeer en dubbele kliks.
 * - Onbekend of uitgeschakeld id, of een id van een weblink: 204 en alleen de teller ping_genegeerd, geen klik.
 * - De inhoud van het verzoek en de kopregels Ping-From en Ping-To worden niet gelezen en niet bewaard.
 */
export function registreerPing(app: FastifyInstance, cache: Cache, wachtrij: KlikWachtrij) {
  // Elke inhoud is goed (text/ping, leeg, iets anders): ongelezen weggooien, nooit een foutmelding op de inhoud
  app.removeAllContentTypeParsers();
  app.addContentTypeParser('*', (_req, payload, done) => {
    payload.resume();
    done(null, undefined);
  });

  async function verwerk(req: FastifyRequest): Promise<void> {
    const id = (req.params as { id: string }).id;
    if (!ID.test(id)) {
      wachtrij.tellers.ping_genegeerd++;
      return;
    }
    let link;
    try {
      link = await cache.zoek(id);
    } catch {
      // Database onbereikbaar en link niet in de cache: niet te beoordelen, dus niet tellen als klik
      link = null;
    }
    if (!link || !link.actief || !isContactDoel(link.doelUrl)) {
      wachtrij.tellers.ping_genegeerd++;
      return;
    }
    // Zelfde beoordeling van het adres waarop het verzoek binnenkomt als bij /r/:id
    const host = hostZonderPoort(req);
    const hostApp = cache.appsPerDomein.get(host);
    const gedeeldAdres = !!cache.publiekDomein && host === cache.publiekDomein;
    let classificatie: RuweKlik['classificatie'] = 'normaal';
    if (hostApp && hostApp.id !== link.appId) classificatie = 'domein_mismatch';
    else if (!hostApp && !gedeeldAdres) classificatie = 'neutrale_host';
    wachtrij.plaats({
      linkId: link.id,
      appId: link.appId,
      ts: new Date(),
      ip: req.ip,
      ua: req.headers['user-agent'],
      bron: normaliseerBron((req.query as { b?: string }).b),
      classificatie,
    });
  }

  app.route({
    method: 'POST',
    url: '/p/:id',
    config: { rateLimit: { groupId: 'ping' } } as never,
    handler: async (req, reply) => {
      reply.header('Cache-Control', 'no-store, max-age=0');
      reply.header('X-Robots-Tag', 'noindex, nofollow');
      reply.code(204).send();
      // Het antwoord is al weg; wat hierna gebeurt kost de bezoeker geen tijd en mag nooit een fout geven
      try {
        await verwerk(req);
      } catch {
        wachtrij.tellers.ping_genegeerd++;
      }
      return reply;
    },
  });

  // Alleen POST is een melding. Andere methodes (bijvoorbeeld een zoekmachine die het adres opvraagt) tellen nooit als klik.
  app.route({
    method: [...ANDERE_METHODES],
    url: '/p/:id',
    config: { rateLimit: { groupId: 'ping' } } as never,
    handler: async (_req, reply) => {
      reply.header('Allow', 'POST');
      reply.header('Cache-Control', 'no-store, max-age=0');
      reply.header('X-Robots-Tag', 'noindex, nofollow');
      return reply.code(405).send();
    },
  });
}
