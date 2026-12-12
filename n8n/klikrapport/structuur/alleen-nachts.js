// Alleen in de nachtelijke ronde (04:00): mislukte leesacties opnieuw proberen.
return $('Terugkijken').first().json.nacht === true ? [{ json: { nacht: true } }] : [];
