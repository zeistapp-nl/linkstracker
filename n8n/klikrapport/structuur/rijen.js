// Legt per gelezen pagina de structuur vast. Een mislukte leesactie laat de vorige structuur staan.
// status niet_omgezet = aangeboden aan de verwerking, maar die plaatste geen meetlinks (bijvoorbeeld alleen uitgezonderde adressen).
// aantal: -1 = lezen, -2 = lezen mislukt (elke nacht opnieuw), -3 = pagina bestaat niet meer, -4 = geen toegang, 0 of meer = aantal links.
// AANBIEDEN = true laat de bestaande verwerking pagina's zonder meetlinks opnieuw herschrijven (live pagina's). Aan sinds 13-12-2026, akkoord Martijn.
const AANBIEDEN = true;
const MAX_AANBIEDEN = 60;
const MAX_POGINGEN = 5;
const inv = $('Naar kern').all();
const nu = $now.toISO();
const vandaag = $now.setZone('Europe/Amsterdam').toISODate();
let aangeboden = 0;
const linksIn = (structuur) => { try { const s = JSON.parse(structuur); return Array.isArray(s.l) ? s.l : null; } catch (e) { return null; } };
return $input.all().map((x, i) => {
  const v = inv[i].json;
  const st = x.json;
  if (st.sleutel !== v.invoer.sleutel) throw new Error('Volgorde klopt niet bij ' + v.invoer.sleutel);
  const oud = v._oud || {};
  const rij = {
    sleutel: st.sleutel, structuur: oud.structuur || '', aantal: oud.aantal, sha: oud.sha || '', gepubliceerd: oud.gepubliceerd || '', status: oud.status || '', bijgewerkt: nu,
    reden: v._reden || '', meetbaar: oud.meetbaar || 0, los: oud.los || 0, ongemeten_sinds: oud.ongemeten_sinds || '', hersteld_op: oud.hersteld_op || '',
    sha_verwerkt: oud.sha_verwerkt || '', aangeboden_sha: oud.aangeboden_sha || '', aangeboden_op: oud.aangeboden_op || '', _aanbieden: false,
  };
  if (!v._ok) {
    const oudeLinks = oud.structuur ? linksIn(oud.structuur) : null;
    if (v._code === '404') { rij.status = 'verdwenen'; rij.aantal = -3; if (rij.ongemeten_sinds && !rij.hersteld_op) rij.hersteld_op = vandaag; }
    else if (v._code === '403') { rij.status = 'geen_toegang'; rij.aantal = -4; }
    else if (!(oud.aantal >= 0)) {
      const eerder = String(oud.status || '').indexOf('poging_') === 0 ? Number(String(oud.status).slice(7)) || 0 : 0;
      if (eerder + 1 >= MAX_POGINGEN) { rij.status = oudeLinks ? 'klaar' : 'niet_leesbaar'; rij.aantal = oudeLinks ? oudeLinks.length : -2; }
      else { rij.status = 'poging_' + (eerder + 1); rij.aantal = -1; }
    }
    if (!Number.isFinite(rij.aantal)) rij.aantal = -2;
    return { json: rij };
  }
  const live = v._live === true;
  const sha = v.invoer.sha;
  const meetbaar = v._meetbaar;
  const los = v._los;
  const zonder = live && meetbaar > 0 && los === meetbaar;
  if (zonder) {
    if (!rij.ongemeten_sinds || rij.hersteld_op) {
      const oudeLinks = oud.structuur ? linksIn(oud.structuur) : null;
      const wasAlZonder = !!oudeLinks && oudeLinks.length > 0 && oudeLinks.every((l) => !l[0]) && String(oud.bijgewerkt || '').length >= 10;
      rij.ongemeten_sinds = wasAlZonder ? String(oud.bijgewerkt).slice(0, 10) : vandaag;
      rij.hersteld_op = '';
    }
  } else if (rij.ongemeten_sinds && !rij.hersteld_op) rij.hersteld_op = vandaag;
  rij.structuur = st.structuur;
  rij.aantal = st.aantal;
  rij.sha = sha;
  rij.gepubliceerd = v.invoer.publicatiedatum;
  rij.status = live ? 'klaar' : 'niet_live';
  // Al aangeboden voor deze paginaversie en na twee dagen nog steeds geen meetlinks: de verwerking kan hier niets plaatsen.
  // Twee dagen, omdat de wachtrij van de verwerking rond de zondagse hercontrole ruim een dag achter kan lopen.
  if (zonder && sha && oud.aangeboden_sha === sha && oud.aangeboden_op && Date.parse(nu) - Date.parse(oud.aangeboden_op) >= 48 * 3600 * 1000) rij.status = 'niet_omgezet';
  rij.reden = '';
  rij.meetbaar = meetbaar;
  rij.los = los;
  if (v._soort === 'verwerkt') rij.sha_verwerkt = sha;
  const veranderd = v._soort === 'controle' && ((!!oud.sha_verwerkt && sha !== oud.sha_verwerkt) || (!oud.sha_verwerkt && !!oud.sha && sha !== oud.sha));
  if (AANBIEDEN && live && los > 0 && sha && sha !== oud.aangeboden_sha && (zonder || veranderd) && aangeboden < MAX_AANBIEDEN) {
    aangeboden++;
    rij._aanbieden = true;
    rij.aangeboden_sha = sha;
    rij.aangeboden_op = nu;
  }
  return { json: rij };
});
