// Een weekmail per app en week; een herstelrun of een week die al gemaild is stopt hier.
const s = $('Schrijfopdrachten').first().json;
return s.mailen === true ? [{ json: { onderwerp: s.onderwerp, html: s.html } }] : [];
