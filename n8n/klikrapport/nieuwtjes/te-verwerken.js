// De zojuist toegevoegde pagina's, met de velden die de verwerking nodig heeft.
return $('Beslissen').all().filter((i) => i.json.actie === 'nieuw').map((i) => ({ json: i.json }));
