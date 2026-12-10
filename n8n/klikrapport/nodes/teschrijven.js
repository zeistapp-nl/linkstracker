// In een proefrun wordt niets geschreven: dan stopt de keten hier.
return $input.all().filter((i) => i.json.schrijf === true).map((i) => ({ json: { body: i.json.body } }));
