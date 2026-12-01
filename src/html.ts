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
  /** Bestaand ping-attribuut (meten met een melding), met positie in de bron-HTML */
  ping?: { waarde: string; start: number; eind: number };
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
      const bron = html.slice(loc.startOffset, loc.endOffset);
      const m = bron.match(/=\s*(["']?)/);
      const quote = (m?.[1] ?? '') as '"' | "'" | '';
      const href = attr(el, 'href') ?? '';
      const label = (tekstVan(el).replace(/\s+/g, ' ').trim() || attr(el, 'title') || attr(el, 'aria-label') || '').slice(0, 160);
      const pl = el.sourceCodeLocation.attrs.ping;
      const ping = pl ? { waarde: attr(el, 'ping') ?? '', start: pl.startOffset, eind: pl.endOffset } : undefined;
      uit.push({ href, start: loc.startOffset, eind: loc.endOffset, quote, label, tag: el.tagName, ping });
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

interface Bewerking { start: number; eind: number; tekst: string }

function pasToe(html: string, bewerkingen: Bewerking[]): string {
  let uit = html;
  for (const b of [...bewerkingen].sort((a, z) => z.start - a.start)) uit = uit.slice(0, b.start) + b.tekst + uit.slice(b.eind);
  return uit;
}

/**
 * Past links aan; alle andere tekens blijven byte-voor-byte gelijk.
 * - vervangingen: de waarde van het href-attribuut wordt vervangen (web: doorsturen via de linktracker).
 * - metingen: de href blijft staan en de link krijgt een ping-attribuut, waarmee de pagina de klik
 *   op de achtergrond meldt (bellen en mailen). Een bestaand ping-attribuut wordt vervangen.
 */
export function vervangHrefs(
  html: string,
  vervangingen: { start: number; eind: number; nieuweHref: string; quote: string }[],
  metingen: { link: GevondenLink; url: string }[] = [],
): string {
  const lijst: Bewerking[] = [];
  for (const v of vervangingen) {
    const q = v.quote || '"';
    const waarde = v.nieuweHref.replace(/&/g, '&amp;').replace(q === '"' ? /"/g : /'/g, q === '"' ? '&quot;' : '&#39;');
    lijst.push({ start: v.start, eind: v.eind, tekst: `href=${q}${waarde}${q}` });
  }
  for (const m of metingen) {
    const attribuut = `ping="${m.url.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"`;
    if (m.link.ping) lijst.push({ start: m.link.ping.start, eind: m.link.ping.eind, tekst: attribuut });
    else lijst.push({ start: m.link.eind, eind: m.link.eind, tekst: ` ${attribuut}` });
  }
  return pasToe(html, lijst);
}

/**
 * Controle: is alles behalve de href-waarden identiek? Met isMeetUrl tellen ook de eigen
 * ping-attributen (meten met een melding) niet mee; elk ander ping-attribuut wel.
 */
export function alleenHrefsGewijzigd(origineel: string, nieuw: string, isMeetUrl: (waarde: string) => boolean = () => false): boolean {
  const strip = (h: string) => {
    const lijst: Bewerking[] = [];
    for (const l of vindLinks(h)) {
      lijst.push({ start: l.start, eind: l.eind, tekst: 'href=""' });
      if (l.ping && isMeetUrl(l.ping.waarde)) {
        lijst.push({ start: h[l.ping.start - 1] === ' ' ? l.ping.start - 1 : l.ping.start, eind: l.ping.eind, tekst: '' });
      }
    }
    return pasToe(h, lijst);
  };
  return strip(origineel) === strip(nieuw);
}
