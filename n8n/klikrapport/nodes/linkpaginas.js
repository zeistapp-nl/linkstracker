// Eerst het aantal links van deze app, daarna de volledige linklijst in één keer (vaste volgorde, geen pagina's die verschuiven).
const c = $('Instellingen').first().json;
const basis = c.statsUrl.split('/api/')[0];
return [{ json: { url: basis + '/api/links?app=' + c.app + '&limit=1' } }, { json: { url: basis + '/api/export/links' } }];
