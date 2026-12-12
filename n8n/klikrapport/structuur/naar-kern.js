// Zet elke gelezen pagina klaar voor de structuurberekening en telt de meetbare links en hoeveel daarvan geen meetadres hebben.
// CONTACT_METEN volgt de instelling contact_meten per app in de tracker: alleen dan horen bel- en maillinks een meetadres te hebben.
const CONTACT_METEN = { zeist: true, gooisemeren: false };
const rijen = $('Te lezen').all();
const gelezen = $input.all();
const reAnker = new RegExp('<a[^a-zA-Z>][^>]*>', 'gi');
const reHrefD = new RegExp('[^a-zA-Z-]href *= *"([^"]*)"', 'i');
const reHrefE = new RegExp("[^a-zA-Z-]href *= *'([^']*)'", 'i');
const reWeb = new RegExp('/r/[A-Za-z0-9]{8}($|[?#])');
const rePing = new RegExp('/m/[A-Za-z0-9]{8}');
const reCode = new RegExp('CMS_HTTP_([0-9]{3})');
function tel(html, contact) {
  let meetbaar = 0;
  let los = 0;
  for (const a of html.match(reAnker) || []) {
    const m = a.match(reHrefD) || a.match(reHrefE);
    if (!m) continue;
    const href = m[1].trim();
    const laag = href.toLowerCase();
    const web = laag.indexOf('http://') === 0 || laag.indexOf('https://') === 0;
    const contactlink = laag.indexOf('tel:') === 0 || laag.indexOf('mailto:') === 0;
    if (!web && !(contactlink && contact)) continue;
    meetbaar++;
    const gemeten = web ? reWeb.test(href) : (a.toLowerCase().indexOf('ping') >= 0 && rePing.test(a));
    if (!gemeten) los++;
  }
  return { meetbaar, los };
}
const uit = [];
rijen.forEach((r, i) => {
  const a = (gelezen[i] && gelezen[i].json) || {};
  const it = a.item || {};
  const ok = a.ok === true && typeof it.html === 'string';
  const reden = ok ? '' : String(a.fout || a.error || a.message || 'onbekende fout').slice(0, 200);
  const code = reden.match(reCode);
  const t = ok ? tel(it.html, CONTACT_METEN[r.json.app] === true) : { meetbaar: 0, los: 0 };
  uit.push({ json: {
    actie: 'structuur',
    invoer: { sleutel: r.json.sleutel, html: ok ? it.html : '', publicatiedatum: ok ? String(it.publicatiedatum || '') : '', sha: ok ? String(it.html_sha256 || '') : '' },
    _ok: ok, _live: it.live === true, _code: code ? code[1] : '', _reden: reden, _meetbaar: t.meetbaar, _los: t.los, _soort: r.json.soort, _oud: r.json.oud || {},
  } });
});
return uit;
