// Pagina's met meetbare links zonder meetadres gaan opnieuw in de wachtrij van de verwerking.
return $('Rijen').all().filter((it) => it.json._aanbieden === true).map((it) => ({ json: { sleutel: it.json.sleutel, wat: 'links zonder meetadres', wachtrij_sleutel: it.json.sleutel, verlopen_sleutel: '-' } }));
