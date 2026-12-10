// Kern van het klikrapport per ondernemer.
// Zuivere functies zonder imports: dezelfde tekst draait lokaal (node --test) en in een n8n Code-node.
// In n8n bestaat de klasse URL niet; adressen worden daarom met reguliere expressies ontleed.

const KERN = (() => {
  const NAMEN = {
    nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", eacute: 'é', egrave: 'è', euml: 'ë', ecirc: 'ê',
    iuml: 'ï', iacute: 'í', ouml: 'ö', oacute: 'ó', ocirc: 'ô', uuml: 'ü', uacute: 'ú', aacute: 'á', agrave: 'à', acirc: 'â',
    auml: 'ä', ccedil: 'ç', ntilde: 'ñ', Eacute: 'É', Egrave: 'È', Euml: 'Ë', Ouml: 'Ö', Uuml: 'Ü', Auml: 'Ä',
    ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', middot: '·', bull: '•', reg: '®', copy: '©',
    euro: '€', rsaquo: '›', lsaquo: '‹', raquo: '»', laquo: '«', hellip: '…', trade: '™', deg: '°',
  };
  /** HTML-entiteiten naar gewone tekens. */
  const ent = (s) =>
    String(s == null ? '' : s)
      .replace(/&#(\d+);/g, (m, n) => { try { return String.fromCodePoint(Number(n)); } catch (e) { return m; } })
      .replace(/&#x([0-9a-f]+);/gi, (m, n) => { try { return String.fromCodePoint(parseInt(n, 16)); } catch (e) { return m; } })
      .replace(/&([a-zA-Z]+);/g, (m, n) => (NAMEN[n] !== undefined ? NAMEN[n] : m));
  const plat = (s) => ent(s).replace(/\s+/g, ' ').trim();
  const decodeer = (s) => { try { return decodeURIComponent(s); } catch (e) { return s; } };

  /** Naam zonder hoofdletters, accenten, leestekens en rechtsvorm: bepaalt of twee namen hetzelfde bedrijf zijn. */
  function normNaam(s) {
    return plat(s)
      .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase().replace(/&/g, ' en ')
      .replace(/\b(b\.?v\.?|v\.?o\.?f\.?|n\.?v\.?)(?=\s|$)/g, ' ')
      .replace(/[^a-z0-9]+/g, '');
  }

  const SOCIAL = /(^|\.)(facebook\.com|fb\.com|fb\.me|instagram\.com|linkedin\.com|tiktok\.com|youtube\.com|youtu\.be|x\.com|twitter\.com|pinterest\.[a-z.]+|threads\.net|snapchat\.com|vimeo\.com)$/;
  const WHATSAPP = /(^|\.)(wa\.me|whatsapp\.com)$/;
  // Platforms waar veel bedrijven een eigen pagina op hebben: de host zegt niets, het hele adres wel.
  const GEDEELD = /(^|\.)(bit\.ly|tinyurl\.com|linktr\.ee|treatwell\.nl|fresha\.com|booksy\.com|planity\.com|calendly\.com|google\.[a-z.]+|goo\.gl|g\.page|g\.co|forms\.gle|thuisbezorgd\.nl|ubereats\.com|deliveroo\.nl|tripadvisor\.[a-z.]+|marktplaats\.nl|bol\.com|etsy\.com|funda\.nl|indeed\.com|eventbrite\.[a-z.]+|apple\.com|mailchi\.mp|eepurl\.com|opentable\.[a-z.]+|thefork\.[a-z.]+|formitable\.com|zenchef\.com|couverts\.nl|allefolders\.nl|issuu\.com|canva\.com|whatsapp\.com|wikipedia\.org|wikimedia\.org|kvk\.nl|zorgkaartnederland\.nl|independer\.nl|werkspot\.nl|trustpilot\.com|klantenvertellen\.nl|kiyoh\.com)$/;

  /** Ontleedt een href: soort (web, bellen, mailen, anders), host en de sleutel die de bestemming bepaalt. */
  function ontleedHref(ruw) {
    const h = ent(ruw).trim();
    let m = h.match(/^tel:(.*)$/i);
    if (m) {
      let n = decodeer(m[1].split(/[;?]/)[0]).replace(/[^\d+]/g, '').replace(/(?!^)\+/g, '');
      if (!/\d{3}/.test(n)) return { soort: 'anders', host: '', pad: '', sleutel: '' };
      n = n.replace(/^\+31/, '0').replace(/^0031/, '0').replace(/^\+/, '00');
      return { soort: 'bellen', host: '', pad: '', sleutel: 'tel:' + n };
    }
    m = h.match(/^mailto:([^?]*)/i);
    if (m) {
      const adres = decodeer(m[1]).trim().toLowerCase();
      if (!/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(adres)) return { soort: 'anders', host: '', pad: '', sleutel: '' };
      return { soort: 'mailen', host: '', pad: '', sleutel: 'mailto:' + adres };
    }
    m = h.match(/^https?:\/\/([^\/?#]+)([^?#]*)(\?[^#]*)?/i);
    if (m) {
      const host = m[1].toLowerCase().replace(/^[^@]*@/, '').replace(/:\d+$/, '').replace(/^www\./, '');
      // Een & zonder ? ervoor (bijvoorbeeld .../K1ZX&utm_source=...) hoort niet bij het pad
      let pad = (m[2] || '').replace(/&utm_.*$/i, '').replace(/\/+$/, '');
      const q = (m[3] || '').slice(1).split('&').filter((p) => p && !/^(utm_[^=]*|fbclid|gclid|mc_cid|mc_eid|igshid|igsh|si)(=|$)/i.test(p)).sort().join('&');
      let id = '';
      const r = pad.match(/^\/([rm])\/([A-Za-z0-9]{8})$/);
      if (r) id = r[2];
      return { soort: 'web', host, pad, query: q, sleutel: host + pad + (q ? '?' + q : ''), meetId: id };
    }
    return { soort: 'anders', host: '', pad: '', sleutel: '' };
  }

  function isKaart(o) {
    if (o.soort !== 'web') return false;
    if (/(^|\.)(maps\.app\.goo\.gl|goo\.gl|g\.page|waze\.com|openstreetmap\.org)$/.test(o.host)) return true;
    if (/^maps\.(google|apple)\./.test(o.host)) return true;
    return /(^|\.)google\.[a-z.]+$/.test(o.host) && /^\/maps/.test(o.pad);
  }

  /** Kanaal van een link: website, social, whatsapp, route, bellen, mailen of overig. */
  function kanaalVan(o) {
    if (o.soort === 'bellen') return 'bellen';
    if (o.soort === 'mailen') return 'mailen';
    if (o.soort !== 'web') return 'overig';
    if (WHATSAPP.test(o.host)) return 'whatsapp';
    if (SOCIAL.test(o.host)) return 'social';
    if (isKaart(o)) return 'route';
    return 'website';
  }

  /** Is de host van het bedrijf zelf (en dus een betrouwbaar kenmerk), of van een gedeeld platform? */
  function eigenHost(o) {
    return o.soort === 'web' && !!o.host && !SOCIAL.test(o.host) && !WHATSAPP.test(o.host) && !GEDEELD.test(o.host) && !isKaart(o);
  }

  /** utm_campaign en utm_content uit een adres, voor de herkenbaarheid van de campagne. */
  function campagneVan(url) {
    const u = ent(url);
    const c = (u.match(/[?&]utm_campaign=([^&#]*)/i) || [])[1] || '';
    const i = (u.match(/[?&]utm_content=([^&#]*)/i) || [])[1] || '';
    const m = (u.match(/[?&]utm_medium=([^&#]*)/i) || [])[1] || '';
    return { campagne: decodeer(c), inhoud: decodeer(i), medium: decodeer(m) };
  }

  const GEEN_NAAM = /^(voeg een (logo|foto) toe|adres\s*(&|en)\s*contactgegevens|openingstijden|onze (kracht|producten|diensten|favoriete merken)|sfeerimpressie|contact|let op|nieuw|actie|tip|gratis|korte samenvatting|bedrijfsnaam|naam bedrijf|uw bedrijfsnaam)$/i;
  function isHoofdletterNaam(t) {
    if (t.length < 3 || t.length > 70 || GEEN_NAAM.test(t)) return false;
    const letters = t.replace(/[^A-Za-zÀ-ÿ]/g, '');
    if (letters.length < 3) return false;
    const hoofd = letters.replace(/[^A-ZÀ-Þ]/g, '').length;
    return hoofd / letters.length >= 0.85;
  }
  const attr = (a, naam) => {
    const m = a.match(new RegExp('(?:^|\\s)' + naam + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\')', 'i'));
    return m ? (m[1] !== undefined ? m[1] : m[2]) : null;
  };
  const VERMELDING = /^(Plusvermelding|Basisvermelding)$/;
  const ADVERTENTIE = /^(?:advertentie|gesponsord|sponsor)\s*[·•|:–—-]\s*(.{2,80})$/i;
  const ICOON = /icon|favicon|pijl|locatie\.png|telefoon\.png|email\.png|url\.png|whatsapp/i;

  /**
   * Leest een pagina en geeft alle links in volgorde, met vorm (afbeelding, icoon, knop, tekst) en,
   * waar de pagina dat laat zien, de naam van het bedrijf waar de link bij hoort.
   */
  function ontleedPagina(html) {
    const t = String(html || '');
    const re = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][a-zA-Z0-9]*)\b((?:"[^"]*"|'[^']*'|[^>"'])*)>|([^<]+)/g;
    const links = [];
    const blokken = [];
    const paginaContact = [];
    // sterk: { naam, bij } = naam in hoofdletters, gevolgd door de links vanaf index 'bij'
    const sterk = [];
    let paginaType = '';
    let diepte = 0;
    let blok = null;
    let vang = null;
    let link = null;
    let laatsteTekst = '';
    let sectie = '';
    let m;
    while ((m = re.exec(t))) {
      if (m[0].charCodeAt(1) === 33) continue;
      if (m[4] !== undefined) {
        const s = plat(m[4]);
        if (!s) continue;
        if (vang) vang.tekst += (vang.tekst ? ' ' : '') + s;
        if (link) link.tekst += (link.tekst ? ' ' : '') + s;
        else laatsteTekst = s;
        continue;
      }
      const sluit = m[1] === '/';
      const tag = m[2].toLowerCase();
      const a = m[3] || '';
      if (sluit) {
        if (vang && vang.tag === tag) {
          const naam = vang.tekst.slice(0, 120);
          if (vang.doel === 'contact') { if (blok) blok.naam = blok.naam || naam; else if (naam) paginaContact.push(naam); }
          else if (vang.doel === 'kop') { if (blok) blok.kop = blok.kop || naam; }
          else if (isHoofdletterNaam(naam)) sterk.push({ naam, bij: links.length });
          vang = null;
        }
        if (tag === 'a' && link) {
          const o = ontleedHref(link.href);
          const adv = (link.voor.match(ADVERTENTIE) || [])[1] || '';
          let vorm = 'tekst';
          if (link.img > 0 && !link.tekst) vorm = link.icoon > 0 || link.pb ? 'icoon' : 'afbeelding';
          else if ((link.pb && link.sectie === 'acties') || /button|btn|knop/i.test(link.klasse) || /background(-color)?\s*:/i.test(link.stijl)) vorm = 'knop';
          let meetId = o.meetId || '';
          const pm = link.ping.match(/\/m\/([A-Za-z0-9]{8})(?:[?"'\s]|$)/);
          if (pm) meetId = pm[1];
          links.push({
            pos: links.length + 1, href: ent(link.href).trim(), label: (link.tekst || link.titel || link.alt || '').slice(0, 120),
            vorm, pb: link.pb, blok: link.blok, adv: adv.trim(), meetId, naam: '', naamBron: '',
          });
          link = null;
          laatsteTekst = '';
        }
        if (tag === 'div' || tag === 'section') {
          if (blok && diepte === blok.diepte) blok = null;
          if (diepte > 0) diepte--;
        }
        continue;
      }
      const zelfsluitend = /\/\s*$/.test(a);
      if ((tag === 'div' || tag === 'section') && !zelfsluitend) diepte++;
      const pbType = attr(a, 'data-pb-type');
      if (pbType !== null) {
        const type = plat(pbType);
        if (VERMELDING.test(type)) { blok = { idx: blokken.length, type, naam: '', kop: '', diepte }; blokken.push(blok); }
        else if (!paginaType) paginaType = type;
      } else if (/\sdata-pb-nonmember-entry\b/.test(a)) { blok = { idx: blokken.length, type: 'Niet-lid', naam: '', kop: '', diepte }; blokken.push(blok); }
      const sec = attr(a, 'data-pb-section');
      if (sec !== null) sectie = sec;
      if (!vang) {
        if (/\sdata-pb-contact-name\b/.test(a)) vang = { doel: 'contact', tag, tekst: '' };
        else if (attr(a, 'data-pb-heading') === 'primary') vang = { doel: 'kop', tag, tekst: '' };
        else if (/^(strong|b|h[1-6])$/.test(tag)) vang = { doel: 'sterk', tag, tekst: '' };
      }
      if (tag === 'a') {
        const href = attr(a, 'href');
        if (href !== null && href.trim()) {
          link = {
            href, pb: attr(a, 'data-pb-link') || '', klasse: attr(a, 'class') || '', stijl: attr(a, 'style') || '', ping: attr(a, 'ping') || '',
            titel: plat(attr(a, 'title') || attr(a, 'aria-label') || ''), alt: '', tekst: '', img: 0, icoon: 0,
            voor: laatsteTekst, blok: blok ? blok.idx : -1, sectie,
          };
        }
      } else if (tag === 'img' && link) {
        link.img++;
        if (/\sdata-pb-icon\b/.test(a) || ICOON.test(attr(a, 'src') || '')) link.icoon++;
        if (!link.alt) link.alt = plat(attr(a, 'alt') || '');
      }
    }
    // Oude pagina's zonder vaste opbouw: meerdere namen in hoofdletters, elk gevolgd door links, is een overzichtspagina.
    const metLinks = sterk.filter((s, i) => (i + 1 < sterk.length ? sterk[i + 1].bij : links.length) > s.bij);
    const namenOud = [...new Set(metLinks.map((s) => normNaam(s.naam)))];
    const overzichtOud = blokken.length === 0 && paginaContact.length === 0 && namenOud.length >= 2;
    for (let i = 0; i < links.length; i++) {
      const l = links[i];
      if (l.blok >= 0) { const b = blokken[l.blok]; l.naam = b.naam || b.kop; l.naamBron = 'blok'; l.blokType = b.type; }
      else if (l.adv) { l.naam = l.adv; l.naamBron = 'advertentie'; }
      else if (blokken.length === 0 && paginaContact.length === 1) { l.naam = paginaContact[0]; l.naamBron = 'pagina'; }
      else if (overzichtOud) {
        let n = '';
        for (const s of sterk) { if (s.bij <= i) n = s.naam; else break; }
        l.naam = n; l.naamBron = n ? 'kop' : '';
      }
    }
    const uniekSterk = [...new Set(sterk.map((s) => normNaam(s.naam)))];
    return {
      links,
      blokken: blokken.map((b) => ({ type: b.type, naam: b.naam || b.kop })),
      paginaType,
      /** Eén bedrijf op de pagina: de pagina zelf is de vermelding. */
      enkel: blokken.length === 0 && !overzichtOud && paginaContact.length <= 1,
      paginaNaam: paginaContact.length === 1 ? paginaContact[0] : (uniekSterk.length === 1 ? sterk[0].naam : ''),
    };
  }

  // ---------- Bron van een plaatsing ----------
  const OVERIG_STANDAARD = ['UitAgenda', 'Acties & Folders', 'Vacatures', 'Gemeente', 'Winkelgebieden', 'Fietsen & Wandelen', 'Contact', 'Test'];
  /** Bron van een plaatsing op grond van de rubriek: nieuwtjes, vermelding of overig. */
  function bronVan(rubriek, overig) {
    const r = plat(rubriek);
    if (r === 'Nieuwtjes') return 'nieuwtjes';
    return (overig || OVERIG_STANDAARD).includes(r) ? 'overig' : 'vermelding';
  }

  const KLEIN = /^(de|het|een|van|der|den|en|in|op|voor|bij|aan|te|ter|ten|&)$/;
  const PLAATS = /^(zeist|bussum|naarden|muiden|muiderberg|dolder|austerlitz|bosch|duin|heide|huis|gooise|meren|gooi)$/;
  /** Naam in hoofdletters leesbaar maken: KARAKTER PARKET wordt Karakter Parket. */
  function mooieNaam(n) {
    const s = plat(n);
    if (!isHoofdletterNaam(s)) return s;
    return s.toLowerCase().split(' ').map((w, i) => {
      if (i > 0 && KLEIN.test(w)) return w;
      if (/^([a-z]\.){2,}$/.test(w)) return w.toUpperCase();
      return w.replace(/^([^a-zà-ÿ0-9]*)([a-zà-ÿ])/, (m, a, b) => a + b.toUpperCase());
    }).join(' ');
  }
  const woorden = (s) => plat(s).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !KLEIN.test(w) && !PLAATS.test(w));
  /** Lijken twee namen op hetzelfde bedrijf: gelijk, de een bevat de ander, of een gedeeld kenmerkend woord. */
  function namenLijken(a, b) {
    const x = normNaam(a), y = normNaam(b);
    if (!x || !y) return false;
    if (x === y || x.includes(y) || y.includes(x)) return true;
    const wb = new Set(woorden(b));
    return woorden(a).some((w) => wb.has(w));
  }

  const ALGEMEEN = /^(restaurant|cafe|kapsalon|praktijk|winkel|studio|salon|bakkerij|slagerij|fysio|fysiotherapie|tandarts|huisarts|apotheek|garage|hotel|lunchroom|brasserie|groep|centrum|center|shop|store|nederland|stichting|vereniging|online|webshop|info)$/;
  /** Lijkt de host op de bedrijfsnaam (slotzeist.nl bij Slot Zeist)? Dan is de website van het bedrijf zelf. */
  function hostLijktOp(host, naam) {
    const n = normNaam(naam);
    if (!n || !host) return false;
    const delen = String(host).toLowerCase().split('.').slice(0, -1).map((d) => d.replace(/[^a-z0-9]/g, '')).filter((d) => d.length >= 3);
    const w = woorden(naam).filter((x) => x.length >= 4 && !ALGEMEEN.test(x));
    return delen.some((d) => (n.length >= 4 && d.includes(n)) || (d.length >= 4 && n.includes(d)) || w.some((x) => d.includes(x)));
  }

  /** De kenmerken van één link waaraan een ondernemer te herkennen is. */
  function sleutelsVan(href) {
    const o = ontleedHref(href);
    if (o.soort === 'bellen' || o.soort === 'mailen') return [o.sleutel];
    if (o.soort !== 'web' || o.meetId) return [];
    const uit = ['url:' + o.sleutel];
    if (eigenHost(o)) uit.push('host:' + o.host);
    return uit;
  }
  /** Kenmerken waarop twee vermeldingen tot één ondernemer worden samengevoegd (een routelink of los adres niet). */
  function sterkeSleutel(s) {
    if (/^(host:|tel:|mailto:|naam:)/.test(s)) return true;
    if (!s.startsWith('url:')) return false;
    const o = ontleedHref('https://' + s.slice(4));
    return SOCIAL.test(o.host) || WHATSAPP.test(o.host);
  }

  const VORMEN = ['tekst', 'knop', 'afbeelding', 'icoon'];
  /**
   * Compacte vastlegging van een verwerkte pagina (met meetadressen): per link het meet-ID, de vorm en het bedrijf.
   * Vorm: b = blokken [naam, herkomst, bloktype], l = links [meetId, vormnummer, blokindex of -1], in paginavolgorde.
   */
  function structuurVan(html) {
    const p = ontleedPagina(html);
    const blokken = [];
    const zoek = new Map();
    const links = p.links.map((l) => {
      let bi = -1;
      if (l.naam) {
        const k = l.naamBron + '|' + (l.blok >= 0 ? l.blok : normNaam(l.naam));
        if (!zoek.has(k)) { zoek.set(k, blokken.length); blokken.push([l.naam, l.naamBron, l.blokType || '']); }
        bi = zoek.get(k);
      }
      return [l.meetId || '', Math.max(0, VORMEN.indexOf(l.vorm)), bi];
    });
    return { v: 1, t: p.paginaType, e: p.enkel ? 1 : 0, n: p.paginaNaam, b: blokken, l: links };
  }

  /** De links van een pagina in één vorm, uit de vastgelegde structuur (vers, met meet-ID's) of anders uit de oorspronkelijke HTML. */
  function paginaLinks(pagina, urlVanId) {
    let st = pagina.structuur;
    if (typeof st === 'string' && st) { try { st = JSON.parse(st); } catch (e) { st = null; } }
    if (st && st.v === 1 && Array.isArray(st.l)) {
      const links = [];
      st.l.forEach((x, i) => {
        const b = x[2] >= 0 ? st.b[x[2]] : null;
        const url = x[0] && urlVanId ? urlVanId.get(x[0]) || '' : '';
        links.push({ id: x[0] || '', url, pos: i + 1, vorm: VORMEN[x[1]] || 'tekst', naam: b ? b[0] : '', naamBron: b ? b[1] : '', blokType: b ? b[2] : '', blok: x[2] });
      });
      return { links, enkel: !!st.e, paginaNaam: st.n || '', paginaType: st.t || '', vers: true };
    }
    if (!pagina.html) return null;
    const p = ontleedPagina(pagina.html);
    return {
      links: p.links.map((l) => ({ id: l.meetId || '', url: l.meetId && urlVanId ? urlVanId.get(l.meetId) || '' : l.href, pos: l.pos, vorm: l.vorm, naam: l.naam, naamBron: l.naamBron, blokType: l.blokType || '', blok: l.blok })),
      enkel: p.enkel, paginaNaam: p.paginaNaam, paginaType: p.paginaType, vers: false,
    };
  }

  const SOORT_RANG = { Plus: 4, Pagina: 3, Basis: 2, 'Niet-lid': 1, Advertentie: 0 };
  /**
   * De vermeldingen op één pagina: per bedrijf de naam, de kenmerken van zijn links en (als bekend) de meet-ID's.
   * Bij Nieuwtjes telt alleen een advertentie (banner met "Advertentie · naam") als vermelding.
   */
  function vermeldingenVan(pagina, opties) {
    const o = opties || {};
    const bron = bronVan(pagina.rubriek, o.overig);
    if (bron === 'overig') return [];
    const p = o.ontleed || paginaLinks(pagina, o.urlVanId);
    if (!p) return [];
    if (p.paginaType === 'Aanmeldpagina' || /^aanmelden\b/i.test(plat(pagina.titel))) return [];
    const titelIsNaam = !o.titelRubrieken || o.titelRubrieken.has(plat(pagina.rubriek));
    const per = new Map();
    // Eigen websites op een pagina zonder bedrijfsnaam: één website is het bedrijf, meerdere is vaak een themapagina.
    const eigen = new Set();
    if (p.enkel && !p.paginaNaam) for (const l of p.links) { if (l.naam || !l.url) continue; const h = ontleedHref(l.url); if (eigenHost(h)) eigen.add(h.host); }
    const titelHost = [...eigen].some((h) => hostLijktOp(h, pagina.titel));
    for (const l of p.links) {
      let naam = '';
      let soort = 'Pagina';
      let twijfel = '';
      if (bron === 'nieuwtjes') {
        if (l.naamBron !== 'advertentie') continue;
        naam = l.naam; soort = 'Advertentie';
      } else if (l.naam) {
        naam = l.naam;
        if (l.naamBron === 'advertentie') soort = 'Advertentie';
        else if (l.blokType === 'Plusvermelding') soort = 'Plus';
        else if (l.blokType === 'Basisvermelding') soort = 'Basis';
        else if (l.blokType === 'Niet-lid') soort = 'Niet-lid';
        else if (l.naamBron === 'kop') soort = 'Basis';
      } else if (p.enkel) {
        const titel = plat(pagina.titel);
        if (!p.paginaNaam) {
          // Meerdere eigen websites en geen daarvan lijkt op de titel: een artikel of themapagina, geen bedrijf.
          // De links worden dan op bestemming toegewezen.
          if (eigen.size >= 2 && !titelHost) continue;
          if (titelIsNaam || titelHost || eigen.size === 0) { naam = titel; if (!titelIsNaam && !titelHost) twijfel = 'geen bedrijfsnaam op de pagina gevonden'; }
          else { naam = [...eigen][0]; twijfel = 'geen bedrijfsnaam op de pagina gevonden: website als naam gebruikt'; }
        }
        else if (namenLijken(p.paginaNaam, titel)) naam = titelIsNaam ? titel : p.paginaNaam;
        else if (titelIsNaam && isHoofdletterNaam(p.paginaNaam)) { naam = titel; twijfel = 'naam op de pagina (' + mooieNaam(p.paginaNaam) + ') wijkt af van de paginatitel'; }
        else naam = p.paginaNaam;
      }
      naam = plat(naam);
      const k = normNaam(naam);
      if (!k) continue;
      let v = per.get(k);
      if (!v) { v = { naam: mooieNaam(naam), norm: k, soort, twijfel, cms_item_id: String(pagina.cms_item_id), rubriek: plat(pagina.rubriek), titel: plat(pagina.titel), sleutels: new Set(), ids: new Set(), links: 0 }; per.set(k, v); }
      if (SOORT_RANG[soort] > SOORT_RANG[v.soort]) v.soort = soort;
      v.links++;
      if (l.id) v.ids.add(l.id);
      if (l.url) for (const s of sleutelsVan(l.url)) v.sleutels.add(s);
    }
    // Meerdere eigen websites bij één bedrijf: alleen de website die op de naam lijkt is een kenmerk van dat bedrijf.
    // De andere (leverancier, partner) blijft een plaatsing van dit bedrijf, maar koppelt geen andere vermeldingen aan elkaar.
    for (const v of per.values()) {
      const hosts = [...v.sleutels].filter((s) => s.startsWith('host:')).map((s) => s.slice(5));
      if (hosts.length < 2) continue;
      const vreemd = hosts.filter((h) => !hostLijktOp(h, v.naam) && !hostLijktOp(h, v.titel));
      if (!vreemd.length) continue;
      for (const h of vreemd) {
        v.sleutels.delete('host:' + h);
        for (const s of [...v.sleutels]) if (s.startsWith('url:') && (s === 'url:' + h || s.startsWith('url:' + h + '/') || s.startsWith('url:' + h + '?'))) v.sleutels.delete(s);
      }
      if (vreemd.length === hosts.length && !v.twijfel) v.twijfel = 'meerdere websites, geen lijkt op de naam';
    }
    return [...per.values()];
  }

  /**
   * Bouwt of vult het ondernemersregister van één app.
   * - paginas: [{ cms_item_id, rubriek, titel, html of structuur }]
   * - links: [{ id, url }] uit de linktracker, om meet-ID's in de structuur naar hun bestemming te vertalen
   * - bestaand: { koppelingen: [{ sleutel, id }], ondernemers: [{ id, samenvoegen }] } uit het werkblad; bestaande ID's blijven staan.
   * Geeft per ondernemer een vaste ID (voorvoegsel + volgnummer), de kenmerken en wat gecontroleerd moet worden.
   */
  function bouwRegister(invoer) {
    const prefix = invoer.prefix || 'O';
    const overig = invoer.overig;
    const urlVanId = new Map();
    for (const l of invoer.links || []) if (l && l.id) urlVanId.set(l.id, l.url || '');
    const paginas = (invoer.paginas || []).filter((p) => p && (p.html || p.structuur));
    // Per rubriek: is de paginatitel doorgaans de bedrijfsnaam (winkels, horeca) of een vakgebied (diensten)?
    const telling = new Map();
    const ontleed = new Map();
    for (const p of paginas) {
      if (bronVan(p.rubriek, overig) === 'overig') continue;
      const o = paginaLinks(p, urlVanId);
      if (!o) continue;
      ontleed.set(String(p.cms_item_id), o);
      if (bronVan(p.rubriek, overig) !== 'vermelding') continue;
      const t = telling.get(plat(p.rubriek)) || { enkel: 0, lijkt: 0, blok: 0 };
      if (!o.enkel || o.links.some((l) => l.blok >= 0 && l.naamBron === 'blok')) t.blok++;
      else if (o.paginaNaam) { t.enkel++; if (namenLijken(o.paginaNaam, p.titel)) t.lijkt++; }
      telling.set(plat(p.rubriek), t);
    }
    const titelRubrieken = new Set();
    for (const [r, t] of telling) if (t.enkel >= 3 ? t.lijkt / t.enkel >= 0.6 && t.blok <= t.enkel : t.blok === 0) titelRubrieken.add(r);

    const alle = [];
    for (const p of paginas) {
      const o = ontleed.get(String(p.cms_item_id));
      if (o) for (const v of vermeldingenVan(p, { overig, titelRubrieken, urlVanId, ontleed: o })) alle.push(v);
    }

    // Een kenmerk dat bij drie of meer duidelijk verschillende namen voorkomt is gedeeld (verzamelgebouw, koepel) en voegt niet samen.
    const namenPerSleutel = new Map();
    for (const v of alle) for (const s of v.sleutels) { if (!sterkeSleutel(s)) continue; let n = namenPerSleutel.get(s); if (!n) namenPerSleutel.set(s, (n = new Map())); n.set(v.norm, v.naam); }
    const soortenNamen = (namen) => { const groepen = []; for (const n of namen) { if (!groepen.some((g) => namenLijken(g, n))) groepen.push(n); } return groepen; };
    const gedeeld = new Set([...namenPerSleutel].filter(([, n]) => n.size >= 3 && soortenNamen([...n.values()]).length >= 3).map(([s]) => s));
    const sterk = (v) => ['naam:' + v.norm, ...[...v.sleutels].filter((s) => sterkeSleutel(s) && !gedeeld.has(s))];

    // Bestaande koppelingen: wat al een ID heeft, houdt die ID.
    const best = invoer.bestaand || {};
    const doorverwijzing = new Map();
    for (const o of best.ondernemers || []) if (o && o.samenvoegen && String(o.samenvoegen).trim() !== String(o.id).trim()) doorverwijzing.set(String(o.id).trim(), String(o.samenvoegen).trim());
    const eindId = (id) => { let n = 0; while (doorverwijzing.has(id) && n++ < 10) id = doorverwijzing.get(id); return id; };
    const idVanSleutel = new Map();
    let hoogste = 0;
    const telNr = (id) => { const m = String(id).match(/(\d+)$/); if (m) hoogste = Math.max(hoogste, Number(m[1])); };
    for (const k of best.koppelingen || []) {
      if (!k || !k.sleutel || !k.id) continue;
      telNr(k.id);
      const id = eindId(String(k.id).trim());
      let l = idVanSleutel.get(k.sleutel); if (!l) idVanSleutel.set(k.sleutel, (l = new Set())); l.add(id);
    }
    for (const o of best.ondernemers || []) if (o && o.id) telNr(o.id);

    const vast = new Map(); // index vermelding -> bestaande ID
    alle.forEach((v, i) => {
      for (const s of sterk(v)) { const ids = idVanSleutel.get(s); if (ids && ids.size === 1) { vast.set(i, [...ids][0]); return; } }
    });

    // Nieuwe vermeldingen onderling samenvoegen op gedeelde sterke kenmerken.
    const ouder = alle.map((_, i) => i);
    const vind = (i) => { while (ouder[i] !== i) { ouder[i] = ouder[ouder[i]]; i = ouder[i]; } return i; };
    const eerste = new Map();
    alle.forEach((v, i) => {
      if (vast.has(i)) return;
      for (const s of sterk(v)) { if (eerste.has(s)) ouder[vind(i)] = vind(eerste.get(s)); else eerste.set(s, i); }
    });
    const groepen = new Map();
    alle.forEach((v, i) => {
      const k = vast.has(i) ? 'id:' + vast.get(i) : 'g:' + vind(i);
      let g = groepen.get(k); if (!g) groepen.set(k, (g = { id: vast.get(i) || '', leden: [] })); g.leden.push(v);
    });
    const nieuw = [...groepen.values()].filter((g) => !g.id).sort((a, b) => (a.leden[0].norm < b.leden[0].norm ? -1 : a.leden[0].norm > b.leden[0].norm ? 1 : 0));
    for (const g of nieuw) { hoogste++; g.id = prefix + '-' + String(hoogste).padStart(4, '0'); g.nieuw = true; }

    const ondernemers = [];
    const koppelingen = [];
    const paginaOndernemers = {};
    const perLink = {};
    for (const g of groepen.values()) {
      const namen = new Map();
      let soort = 'Advertentie';
      for (const v of g.leden) {
        const n = namen.get(v.norm) || { naam: v.naam, n: 0, vermelding: 0 }; n.n++; if (v.soort !== 'Advertentie') n.vermelding++; namen.set(v.norm, n);
        if (SOORT_RANG[v.soort] > SOORT_RANG[soort]) soort = v.soort;
      }
      const gekozen = [...namen.values()].sort((a, b) => b.vermelding - a.vermelding || b.n - a.n || a.naam.length - b.naam.length)[0];
      const sleutels = new Set();
      for (const v of g.leden) { sleutels.add('naam:' + v.norm); for (const s of v.sleutels) sleutels.add(s); for (const id of v.ids) perLink[id] = g.id; }
      const controle = [];
      const verschillend = soortenNamen([...namen.values()].map((n) => n.naam));
      if (verschillend.length > 1) controle.push('meerdere namen: ' + verschillend.slice(0, 4).join(' / '));
      const deelt = [...sleutels].filter((s) => gedeeld.has(s));
      if (deelt.length) controle.push('gedeeld kenmerk: ' + deelt.slice(0, 3).map((s) => s.replace(/^(host|url):/, '')).join(', '));
      for (const v of g.leden) if (v.twijfel && !controle.includes(v.twijfel)) controle.push(v.twijfel);
      if (soort === 'Advertentie') controle.push('alleen als advertentie in Nieuwtjes gezien');
      const paginasVan = new Map();
      for (const v of g.leden) {
        if (v.soort !== 'Advertentie') paginasVan.set(v.cms_item_id, v.rubriek + ': ' + v.titel);
        const lijst = (paginaOndernemers[v.cms_item_id] = paginaOndernemers[v.cms_item_id] || []);
        if (!lijst.includes(g.id)) lijst.push(g.id);
      }
      ondernemers.push({
        id: g.id, naam: gekozen.naam, nieuw: !!g.nieuw, soort,
        websites: [...sleutels].filter((s) => s.startsWith('host:')).map((s) => s.slice(5)).sort(),
        telefoons: [...sleutels].filter((s) => s.startsWith('tel:')).map((s) => s.slice(4)).sort(),
        mails: [...sleutels].filter((s) => s.startsWith('mailto:')).map((s) => s.slice(7)).sort(),
        vermeldOp: [...paginasVan.values()].sort(), paginas: paginasVan.size, controle: controle.join('; '),
      });
      for (const s of sleutels) koppelingen.push({ sleutel: s, id: g.id });
    }
    ondernemers.sort((a, b) => (a.id < b.id ? -1 : 1));
    return { ondernemers, koppelingen, paginaOndernemers, perLink, titelRubrieken: [...titelRubrieken].sort(), gedeeld: [...gedeeld].sort(), ontleed };
  }

  /** Maakt de opzoektabel voor het toewijzen: sleutel -> ID's, pagina -> ID's. */
  function maakIndex(koppelingen, paginaOndernemers, perLink) {
    const perSleutel = new Map();
    for (const k of koppelingen || []) {
      if (!k || !k.sleutel || !k.id) continue;
      let l = perSleutel.get(k.sleutel); if (!l) perSleutel.set(k.sleutel, (l = new Set())); l.add(String(k.id));
    }
    const perPagina = new Map();
    for (const [p, ids] of Object.entries(paginaOndernemers || {})) perPagina.set(String(p), new Set(ids));
    return { perSleutel, perPagina, perLink: new Map(Object.entries(perLink || {})) };
  }

  /**
   * Wijst één plaatsing (link op een pagina) toe aan een ondernemer.
   * Op een gewone vermelding telt de plek: de link hoort bij het bedrijf van dat blok of die pagina.
   * In Nieuwtjes en overige plaatsingen telt de bestemming: website, nummer of adres van een bekende ondernemer.
   */
  function wijsToe(link, index, overig) {
    const bron = bronVan(link.rubriek, overig);
    const exact = link.id && index.perLink ? index.perLink.get(link.id) : null;
    if (exact) return { id: exact, bron, wijze: 'meet-ID' };
    const kandidaten = new Set();
    const opUrl = new Set();
    for (const s of sleutelsVan(link.url)) {
      const ids = index.perSleutel.get(s);
      if (!ids) continue;
      for (const id of ids) { kandidaten.add(id); if (!s.startsWith('host:')) opUrl.add(id); }
    }
    const opPagina = index.perPagina.get(String(link.cms_item_id)) || new Set();
    const enige = (set) => (set.size === 1 ? [...set][0] : null);
    if (bron === 'vermelding') {
      const beide = new Set([...kandidaten].filter((id) => opPagina.has(id)));
      const precies = new Set([...opUrl].filter((id) => opPagina.has(id)));
      if (enige(precies)) return { id: enige(precies), bron, wijze: 'blok' };
      if (enige(beide)) return { id: enige(beide), bron, wijze: 'blok' };
      if (beide.size > 1) return { id: null, bron, reden: 'meerdere ondernemers op deze pagina met dit kenmerk', kandidaten: [...beide] };
      if (enige(opPagina)) return { id: enige(opPagina), bron, wijze: 'pagina' };
      if (enige(kandidaten)) return { id: enige(kandidaten), bron, wijze: 'kenmerk' };
      return { id: null, bron, reden: kandidaten.size > 1 ? 'kenmerk hoort bij meerdere ondernemers' : (opPagina.size ? 'link buiten een bedrijfsblok' : 'pagina zonder bekende ondernemer'), kandidaten: [...kandidaten] };
    }
    if (enige(opUrl)) return { id: enige(opUrl), bron, wijze: 'kenmerk' };
    if (enige(kandidaten)) return { id: enige(kandidaten), bron, wijze: 'kenmerk' };
    if (kandidaten.size > 1) {
      const beide = new Set([...kandidaten].filter((id) => opPagina.has(id)));
      if (enige(beide)) return { id: enige(beide), bron, wijze: 'kenmerk' };
      return { id: null, bron, reden: 'kenmerk hoort bij meerdere ondernemers', kandidaten: [...kandidaten] };
    }
    return { id: null, bron, reden: 'bestemming hoort niet bij een bekende ondernemer', kandidaten: [] };
  }

  // ---------- Weektelling ----------
  const KANALEN = ['website', 'social', 'bellen', 'mailen', 'whatsapp', 'route'];
  const VORM_TEKST = { tekst: 'Tekstlink', knop: 'Knop', afbeelding: 'Afbeelding', icoon: 'Icoon' };
  /**
   * De plek van elke link op één pagina: Banner 1 van 2, Knop, Tekstlink. Twee banners met dezelfde bestemming
   * blijven zo apart herkenbaar. Invoer: het resultaat van paginaLinks. Uitvoer: Map meet-ID -> omschrijving.
   */
  function plekkenVan(p) {
    const uit = new Map();
    if (!p || !Array.isArray(p.links)) return uit;
    const banners = p.links.filter((l) => l.vorm === 'afbeelding' && (l.naamBron === 'advertentie' || campagneVan(l.url || '').medium.toLowerCase() === 'banner'));
    const nr = new Map(banners.map((l, i) => [l, i + 1]));
    for (const l of p.links) {
      if (!l.id || uit.has(l.id)) continue;
      uit.set(l.id, nr.has(l) ? (banners.length > 1 ? 'Banner ' + nr.get(l) + ' van ' + banners.length : 'Banner') : (VORM_TEKST[l.vorm] || 'Link'));
    }
    return uit;
  }

  const getal = (x) => { const n = Number(x); return Number.isFinite(n) ? n : 0; };
  /**
   * Telt één week voor één app.
   * - stats: rijen van /api/stats?groep=link (per meetlink: totaal, bots, dubbel, niet_doorgestuurd, geldig)
   * - dagen: rijen van /api/stats?groep=dag (per dag: geldig en geschat_uniek), voor de meetcontrole
   * - index: uit maakIndex; ondernemers: [{ id, naam, meetellen }]
   * - paginas: Map cms_item_id -> { plek: Map meet-ID -> omschrijving, gepubliceerd }
   * Geeft de regels per ondernemer, de plaatsingen (detail, telt op tot de regels) en de meetcontrole.
   */
  function weekTelling(inv) {
    const week = inv.week || '';
    const naamVan = new Map();
    const telNiet = new Set();
    for (const o of inv.ondernemers || []) {
      if (!o || !o.id) continue;
      naamVan.set(String(o.id), plat(o.naam));
      if (/^(nee|n|no|0|false)$/i.test(plat(o.meetellen))) telNiet.add(String(o.id));
    }
    const tot = { totaal: 0, bots: 0, dubbel: 0, niet_doorgestuurd: 0, geldig: 0, toegewezen: 0, niet_toegewezen: 0, niet_meegeteld: 0, test: 0, nieuwtjes: 0, vermelding: 0, overig: 0 };
    const rij = new Map();
    const plaatsingen = [];
    const los = new Map();
    for (const s of inv.stats || []) {
      const geldig = getal(s.geldig);
      tot.totaal += getal(s.totaal); tot.bots += getal(s.bots); tot.dubbel += getal(s.dubbel); tot.niet_doorgestuurd += getal(s.niet_doorgestuurd); tot.geldig += geldig;
      if (geldig <= 0) continue;
      const url = String(s.doel_url || s.bestemming || s.oorspronkelijke_url || '');
      const o = ontleedHref(url);
      const kanaal = s.soort === 'bellen' ? 'bellen' : s.soort === 'mailen' ? 'mailen' : kanaalVan(o);
      const r = wijsToe({ id: s.link_id, url, rubriek: s.rubriek, cms_item_id: s.cms_item_id }, inv.index, inv.overig);
      const pg = inv.paginas ? inv.paginas.get(String(s.cms_item_id)) : null;
      const c = campagneVan(url);
      let plek = pg && pg.plek ? pg.plek.get(s.link_id) || '' : '';
      if (!plek) plek = c.medium.toLowerCase() === 'banner' ? 'Banner' : 'Link';
      // Kliks op testpagina's blijven buiten de cijfers, maar wel zichtbaar in de meetcontrole.
      const isTest = !inv.test_meetellen && (plat(s.rubriek) === 'Test' || /^\[(test|hulp|voorbeeld)\]/i.test(plat(s.pagina_titel)));
      const telt = !isTest && !!r.id && !telNiet.has(r.id);
      plaatsingen.push({
        week, ondernemer_id: r.id || '', naam: r.id ? naamVan.get(r.id) || r.id : '', bron: isTest ? 'test' : r.bron, meegeteld: telt ? 'ja' : 'nee',
        cms_item_id: String(s.cms_item_id || ''), pagina: plat(s.pagina_titel), rubriek: plat(s.rubriek), gepubliceerd: pg && pg.gepubliceerd ? pg.gepubliceerd : '',
        plek, kanaal, bestemming: url.replace(/[?&]utm_[^#]*$/i, ''), campagne: [c.campagne, c.inhoud].filter(Boolean).join(' / '), kliks: geldig,
        link_id: s.link_id, toelichting: isTest ? 'testpagina' : (r.id ? (telt ? r.wijze : 'ondernemer telt niet mee') : r.reden),
      });
      if (isTest) { tot.test += geldig; continue; }
      tot[r.bron] += geldig;
      if (!r.id) {
        tot.niet_toegewezen += geldig;
        const k = r.bron + '|' + (o.host || o.sleutel || 'onbekend') + '|' + r.reden;
        const l = los.get(k) || { bron: r.bron, bestemming: o.host || o.sleutel || 'onbekend', reden: r.reden, kliks: 0, links: 0 };
        l.kliks += geldig; l.links++; los.set(k, l);
        continue;
      }
      if (!telt) { tot.niet_meegeteld += geldig; continue; }
      tot.toegewezen += geldig;
      let x = rij.get(r.id);
      if (!x) { x = { week, id: r.id, naam: naamVan.get(r.id) || r.id, nieuwtjes: 0, vermelding: 0, overig: 0, totaal: 0 }; for (const k of KANALEN) x[k] = 0; rij.set(r.id, x); }
      x[r.bron] += geldig; x.totaal += geldig;
      x[KANALEN.includes(kanaal) ? kanaal : 'website'] += geldig;
    }
    // Dagen waarop het aantal kliks niet past bij het aantal bezoekers: waarschijnlijk een crawler die niet is herkend.
    const perDag = new Map();
    for (const d of inv.dagen || []) {
      const dag = String(d.dag || '').slice(0, 10);
      if (!dag) continue;
      const x = perDag.get(dag) || { dag, geldig: 0, uniek: 0, bots: 0 };
      x.geldig += getal(d.geldig); x.uniek += getal(d.geschat_uniek); x.bots += getal(d.bots); perDag.set(dag, x);
    }
    const dagen = [...perDag.values()].sort((a, b) => (a.dag < b.dag ? -1 : 1));
    const vMin = getal(inv.verdacht_min) || 30;
    const vFactor = getal(inv.verdacht_factor) || 3.5;
    const verdacht = dagen.filter((d) => d.geldig >= vMin && d.geldig >= vFactor * Math.max(1, d.uniek));
    const rijen = [...rij.values()].sort((a, b) => b.totaal - a.totaal || (a.naam < b.naam ? -1 : 1));
    const somRijen = rijen.reduce((n, x) => n + x.totaal, 0);
    return {
      week, rijen, plaatsingen,
      controle: {
        ...tot, ondernemers: rijen.length, dagen, verdacht,
        klopt: somRijen === tot.toegewezen && tot.toegewezen + tot.niet_toegewezen + tot.niet_meegeteld + tot.test === tot.geldig
          && rijen.every((x) => x.nieuwtjes + x.vermelding + x.overig === x.totaal && KANALEN.reduce((n, k) => n + x[k], 0) === x.totaal),
        los: [...los.values()].sort((a, b) => b.kliks - a.kliks),
      },
    };
  }

  /** Maandag tot en met zondag van een ISO-week ('2026-W50'), en de vorige afgesloten week bij een datum (JJJJ-MM-DD, Nederlandse dag). */
  function weekGrenzen(week) {
    const m = String(week).match(/^(\d{4})-W(\d{2})$/);
    if (!m) return null;
    const jan4 = new Date(Date.UTC(Number(m[1]), 0, 4));
    const ma = new Date(jan4.getTime() - ((jan4.getUTCDay() + 6) % 7) * 864e5 + (Number(m[2]) - 1) * 7 * 864e5);
    const iso = (d) => d.toISOString().slice(0, 10);
    return { week, van: iso(ma), tot: iso(new Date(ma.getTime() + 6 * 864e5)) };
  }
  function weekVan(datum) {
    const d = new Date(String(datum).slice(0, 10) + 'T00:00:00Z');
    const do4 = new Date(d.getTime() + (3 - ((d.getUTCDay() + 6) % 7)) * 864e5);
    const jaar = do4.getUTCFullYear();
    const nr = 1 + Math.floor((do4.getTime() - Date.UTC(jaar, 0, 1)) / 864e5 / 7);
    return jaar + '-W' + String(nr).padStart(2, '0');
  }
  function vorigeWeek(datum) {
    const d = new Date(String(datum).slice(0, 10) + 'T00:00:00Z');
    return weekVan(new Date(d.getTime() - 7 * 864e5).toISOString());
  }

  // ---------- Rapport: register bijwerken en een week tellen ----------
  const vandaag = () => new Date().toISOString().slice(0, 10);
  /** Datum uit het CMS (2026-12-01 07:00 of 01-12-2026) als JJJJ-MM-DD. */
  function datumVan(x) {
    const t = plat(x);
    let m = t.match(/(\d{4})-(\d{2})-(\d{2})/);
    if (m) return m[1] + '-' + m[2] + '-' + m[3];
    m = t.match(/(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{4})/);
    return m ? m[3] + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0') : '';
  }
  /**
   * Eén berekening voor één app en één week. Invoer:
   * - app, prefix, week
   * - paginas: rijen uit linktracking_structuur ({ cms_item_id, rubriek, titel, structuur, gepubliceerd })
   * - links: alle meetlinks van de app uit de linktracker (/api/links)
   * - stats, dagen: weekcijfers uit de linktracker
   * - bestaand: { ondernemers, koppelingen } zoals ze nu in het werkblad staan (handmatige keuzes blijven staan)
   * Uitvoer: het bijgewerkte register, alle plaatsingen en de weektelling.
   */
  function maakRapport(inv) {
    const overig = inv.overig;
    const links = (inv.links || []).filter((l) => l && l.id);
    const urlVan = (l) => String(l.oorspronkelijke_url || l.doel_url || l.url || '');
    const best = inv.bestaand || {};
    const oudeOnd = (best.ondernemers || []).filter((o) => o && plat(o.id)).map((o) => ({ ...o, id: plat(o.id) }));
    const oudeKop = (best.koppelingen || []).filter((k) => k && plat(k.sleutel) && plat(k.id)).map((k) => ({ sleutel: plat(k.sleutel), id: plat(k.id), handmatig: plat(k.handmatig) }));
    const reg = bouwRegister({ prefix: inv.prefix, paginas: inv.paginas, links: links.map((l) => ({ id: l.id, url: urlVan(l) })), bestaand: { ondernemers: oudeOnd, koppelingen: oudeKop }, overig });

    // Register: wat in het werkblad staat blijft leidend voor naam en keuzes; de kenmerken worden ververst.
    const doorverwijzing = new Map();
    for (const o of oudeOnd) if (plat(o.samenvoegen) && plat(o.samenvoegen) !== o.id) doorverwijzing.set(o.id, plat(o.samenvoegen));
    const eindId = (id) => { let n = 0; while (doorverwijzing.has(id) && n++ < 10) id = doorverwijzing.get(id); return id; };
    const nieuwVan = new Map(reg.ondernemers.map((o) => [o.id, o]));
    const ondernemers = [];
    const gezien = new Set();
    for (const o of oudeOnd) {
      const n = nieuwVan.get(o.id);
      gezien.add(o.id);
      ondernemers.push({
        id: o.id, naam: plat(o.naam) || (n ? n.naam : o.id), soort: n ? n.soort : plat(o.soort),
        websites: n ? n.websites.join(', ') : plat(o.websites), telefoon: n ? n.telefoons.join(', ') : plat(o.telefoon), email: n ? n.mails.join(', ') : plat(o.email),
        vermeld_op: n ? n.vermeldOp.slice(0, 6).join(' | ') : plat(o.vermeld_op), paginas: n ? n.paginas : getal(o.paginas),
        controle: n ? n.controle : plat(o.controle), gecontroleerd: plat(o.gecontroleerd), samenvoegen: plat(o.samenvoegen), meetellen: plat(o.meetellen) || 'ja', sinds: plat(o.sinds),
      });
    }
    const nieuwe = [];
    for (const n of reg.ondernemers) {
      if (gezien.has(n.id)) continue;
      const r = { id: n.id, naam: n.naam, soort: n.soort, websites: n.websites.join(', '), telefoon: n.telefoons.join(', '), email: n.mails.join(', '), vermeld_op: n.vermeldOp.slice(0, 6).join(' | '), paginas: n.paginas, controle: n.controle, gecontroleerd: '', samenvoegen: '', meetellen: 'ja', sinds: inv.vandaag || vandaag() };
      ondernemers.push(r); nieuwe.push(r);
    }
    // Koppelingen: oude regels blijven (ook van verdwenen pagina's en handmatige), nieuwe komen erbij.
    const koppelingen = [];
    const kopGezien = new Set();
    for (const k of oudeKop) { const id = eindId(k.id); const s = k.sleutel + '>' + id; if (kopGezien.has(s)) continue; kopGezien.add(s); koppelingen.push({ sleutel: k.sleutel, id, handmatig: k.handmatig }); }
    for (const k of reg.koppelingen) { const s = k.sleutel + '>' + k.id; if (kopGezien.has(s)) continue; kopGezien.add(s); koppelingen.push({ sleutel: k.sleutel, id: k.id, handmatig: '' }); }
    const index = maakIndex(koppelingen, reg.paginaOndernemers, reg.perLink);

    // Per pagina: de plek van elke link en de publicatiedatum.
    const urlVanId = new Map(links.map((l) => [l.id, urlVan(l)]));
    const paginas = new Map();
    let zonderStructuur = 0;
    for (const p of inv.paginas || []) {
      if (!p) continue;
      const o = reg.ontleed.get(String(p.cms_item_id)) || paginaLinks(p, urlVanId);
      if (!o || !o.vers) zonderStructuur++;
      let d = plat(p.gepubliceerd);
      if (!d && typeof p.structuur === 'string' && p.structuur) { try { d = plat(JSON.parse(p.structuur).d); } catch (e) { d = ''; } }
      paginas.set(String(p.cms_item_id), { plek: plekkenVan(o), gepubliceerd: datumVan(d), aantal: o ? o.links.length : 0 });
    }
    const naamVan = new Map(ondernemers.map((o) => [o.id, o.naam]));

    // Alle plaatsingen (ook verlopen): app, pagina, bron, plek, soort link, ondernemer en campagne.
    const plaatsingen = [];
    const telP = { totaal: 0, actief: 0, toegewezen: 0, nieuwtjes: 0, vermelding: 0, overig: 0, wees: 0 };
    for (const l of links) {
      const url = urlVan(l);
      const r = wijsToe({ id: l.id, url, rubriek: l.rubriek, cms_item_id: l.cms_item_id }, index, overig);
      const pg = paginas.get(String(l.cms_item_id));
      const c = campagneVan(String(l.doel_url || url));
      const actief = l.actief === true || l.actief === 'true';
      const opPagina = !!(pg && pg.plek.has(l.id));
      const kanaal = l.soort === 'bellen' ? 'bellen' : l.soort === 'mailen' ? 'mailen' : kanaalVan(ontleedHref(url));
      telP.totaal++; if (actief) telP.actief++; if (r.id) telP.toegewezen++; telP[r.bron]++;
      if (actief && pg && pg.aantal > 0 && !opPagina) telP.wees++;
      plaatsingen.push({
        link_id: l.id, app: inv.app || '', cms_item_id: String(l.cms_item_id || ''), rubriek: plat(l.rubriek), pagina: plat(l.pagina_titel), bron: r.bron,
        plek: pg && pg.plek.get(l.id) ? pg.plek.get(l.id) : (c.medium.toLowerCase() === 'banner' ? 'Banner' : ''), kanaal,
        ondernemer_id: r.id || '', ondernemer: r.id ? naamVan.get(r.id) || '' : '', campagne: [c.campagne, c.inhoud].filter(Boolean).join(' / '),
        bestemming: url.replace(/[?&]utm_[^#]*$/i, ''), gepubliceerd: pg ? pg.gepubliceerd : '', actief: actief ? 'ja' : 'nee', op_pagina: opPagina ? 'ja' : (pg && pg.aantal > 0 ? 'nee' : ''),
        sinds: String(l.aangemaakt || '').slice(0, 10), toelichting: r.id ? r.wijze : r.reden,
      });
    }

    const doelVan = new Map(links.map((l) => [l.id, String(l.doel_url || '')]));
    const stats = inv.stats ? inv.stats.map((x) => ({ ...x, doel_url: x.doel_url || doelVan.get(x.link_id) || '' })) : null;
    const telling = stats ? weekTelling({ week: inv.week, stats, dagen: inv.dagen, index, ondernemers, paginas, overig, test_meetellen: inv.test_meetellen, verdacht_min: inv.verdacht_min, verdacht_factor: inv.verdacht_factor }) : null;
    const teControleren = ondernemers.filter((o) => o.controle && !/^(ja|j|x|ok)$/i.test(o.gecontroleerd) && !o.samenvoegen);
    return {
      app: inv.app || '', week: inv.week || '', ondernemers, nieuwe, koppelingen, plaatsingen, telling,
      register: { ondernemers: ondernemers.length, nieuw: nieuwe.length, koppelingen: koppelingen.length, te_controleren: teControleren.length, paginas: paginas.size, zonder_structuur: zonderStructuur, plaatsingen: telP },
    };
  }

  return {
    ent, plat, normNaam, ontleedHref, kanaalVan, eigenHost, isKaart, campagneVan, ontleedPagina, isHoofdletterNaam,
    bronVan, mooieNaam, namenLijken, sleutelsVan, structuurVan, paginaLinks, vermeldingenVan, bouwRegister, maakIndex, wijsToe, OVERIG_STANDAARD,
    hostLijktOp, plekkenVan, weekTelling, maakRapport, datumVan, weekGrenzen, weekVan, vorigeWeek, KANALEN,
  };
})();

if (typeof module !== 'undefined') module.exports = KERN;
