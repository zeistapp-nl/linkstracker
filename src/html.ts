import { parse, parseFragment } from 'parse5';
import type { DefaultTreeAdapterMap } from 'parse5';

type Node = DefaultTreeAdapterMap['node'];
type Element = DefaultTreeAdapterMap['element'];

export interface GevondenLink {
  /** Gedecodeerde waarde van href (entiteiten omgezet) */
  href: string;
  /** Positie van het volledige href-attribuut in de bron-HTML */
  start: number;
  eind: number;
  quote: '"' | "'" | '';
  label: string;
  tag: string;
  /** Het kenmerk ping op dezelfde link, als het er staat: gedecodeerde waarde en positie in de bron-HTML */
  ping?: { waarde: string; start: number; eind: number; quote: '"' | "'" | '' };
}

/** Eén wijziging in de bron-HTML: de tekens van start tot eind maken plaats voor tekst (start = eind: invoegen). */
export interface Bewerking {
  start: number;
  eind: number;
  tekst: string;
}

function tekstVan(n: Node): string {
  if (n.nodeName === '#text') return (n as DefaultTreeAdapterMap['textNode']).value;
  const kinderen = (n as Element).childNodes;
  if (!kinderen) return '';
  return kinderen.map(tekstVan).join(' ');
}

function attr(el: Element, naam: string): string | undefined {
  return el.attrs.find((a) => a.name === naam)?.value;
}

function quoteVan(bron: string): '"' | "'" | '' {
  return (bron.match(/=\s*(["']?)/)?.[1] ?? '') as '"' | "'" | '';
}

/** Zoekt alle <a href> en <area href> met hun exacte positie in de originele HTML. */
export function vindLinks(html: string): GevondenLink[] {
  // Volledig document (Pagina Wizard levert soms <!doctype>/<html>) of fragment
  const isDocument = /^\s*(<!doctype|<html)/i.test(html);
  const root = isDocument
    ? parse(html, { sourceCodeLocationInfo: true })
    : parseFragment(html, { sourceCodeLocationInfo: true });
  const uit: GevondenLink[] = [];
  const stapel: Node[] = [root as unknown as Node];
  while (stapel.length) {
    const n = stapel.pop()!;
    const el = n as Element;
    if ((el.tagName === 'a' || el.tagName === 'area') && el.sourceCodeLocation?.attrs?.href) {
      const loc = el.sourceCodeLocation.attrs.href;
      const quote = quoteVan(html.slice(loc.startOffset, loc.endOffset));
      const href = attr(el, 'href') ?? '';
      const label = (tekstVan(el).replace(/\s+/g, ' ').trim() || attr(el, 'title') || attr(el, 'aria-label') || '').slice(0, 160);
      const link: GevondenLink = { href, start: loc.startOffset, eind: loc.endOffset, quote, label, tag: el.tagName };
      const pingLoc = el.sourceCodeLocation.attrs.ping;
      if (pingLoc) {
        link.ping = {
          waarde: attr(el, 'ping') ?? '',
          start: pingLoc.startOffset,
          eind: pingLoc.endOffset,
          quote: quoteVan(html.slice(pingLoc.startOffset, pingLoc.endOffset)),
        };
      }
      uit.push(link);
    }
    // template-inhoud en gewone kinderen
    const tpl = (n as DefaultTreeAdapterMap['template']).content;
    if (tpl) stapel.push(tpl as unknown as Node);
    const kinderen = (n as Element).childNodes;
    if (kinderen) for (let i = kinderen.length - 1; i >= 0; i--) stapel.push(kinderen[i]);
  }
  uit.sort((a, b) => a.start - b.start);
  return uit;
}

function kenmerk(naam: string, waarde: string, quote: string): string {
  const q = quote || '"';
  const w = waarde.replace(/&/g, '&amp;').replace(q === '"' ? /"/g : /'/g, q === '"' ? '&quot;' : '&#39;');
  return `${naam}=${q}${w}${q}`;
}

/** Vervangt het href-attribuut op de opgegeven plek; aanhalingstekens blijven zoals ze waren. */
export function hrefBewerking(v: { start: number; eind: number; nieuweHref: string; quote: string }): Bewerking {
  return { start: v.start, eind: v.eind, tekst: kenmerk('href', v.nieuweHref, v.quote) };
}

/**
 * Zet het kenmerk ping op een link. Staat er al een ping, dan wordt alleen dat kenmerk vervangen;
 * anders komt het met één spatie direct achter het href-attribuut. De href zelf blijft ongemoeid.
 */
export function pingBewerking(link: GevondenLink, url: string): Bewerking {
  if (link.ping) return { start: link.ping.start, eind: link.ping.eind, tekst: kenmerk('ping', url, link.ping.quote) };
  return { start: link.eind, eind: link.eind, tekst: ' ' + kenmerk('ping', url, link.quote) };
}

/** Voert de bewerkingen uit; alle tekens daarbuiten blijven byte-voor-byte gelijk. Overlappende bewerkingen zijn een fout. */
export function pasToe(html: string, bewerkingen: Bewerking[]): string {
  const lijst = [...bewerkingen].sort((a, b) => b.start - a.start || b.eind - a.eind);
  let uit = html;
  let grens = html.length;
  for (const b of lijst) {
    if (b.start < 0 || b.eind < b.start || b.eind > grens) throw new Error('Bewerkingen overlappen of vallen buiten de HTML');
    uit = uit.slice(0, b.start) + b.tekst + uit.slice(b.eind);
    grens = b.start;
  }
  return uit;
}

/** Vervangt alleen de opgegeven href-attributen; alle andere tekens blijven byte-voor-byte gelijk. */
export function vervangHrefs(html: string, vervangingen: { start: number; eind: number; nieuweHref: string; quote: string }[]): string {
  return pasToe(html, vervangingen.map(hrefBewerking));
}

/**
 * Controle: is alles behalve de href-waarden identiek?
 * Met eigenPing mogen daarnaast ping-kenmerken verschillen (toegevoegd, vervangen of weg) waarvoor die functie
 * true geeft: de eigen kenmerken van de klikmeting. Elke andere afwijking, ook een ping naar een ander adres
 * of een ping op een andere tag dan a/area, blijft een verschil.
 */
export function alleenHrefsGewijzigd(
  origineel: string,
  nieuw: string,
  eigenPing?: (waarde: string, link: GevondenLink) => boolean,
): boolean {
  const strip = (h: string) => {
    const weg: Bewerking[] = [];
    for (const l of vindLinks(h)) {
      weg.push({ start: l.start, eind: l.eind, tekst: 'href=""' });
      if (eigenPing && l.ping && eigenPing(l.ping.waarde, l)) {
        // Het kenmerk en precies één witruimteteken ervoor: een toegevoegde ping wordt zo gelijk aan "geen ping"
        const metSpatie = l.ping.start > 0 && /\s/.test(h[l.ping.start - 1]);
        weg.push({ start: metSpatie ? l.ping.start - 1 : l.ping.start, eind: l.ping.eind, tekst: '' });
      }
    }
    return pasToe(h, weg);
  };
  return strip(origineel) === strip(nieuw);
}
