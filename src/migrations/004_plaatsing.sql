-- Een plaatsing is een link op een vaste plek van een pagina, binnen één campagne.
-- campagne: utm_campaign (met |utm_content erachter als die er is) zoals de redactie hem in de link zette; leeg zonder die twee.
--   Wijzigt de campagne, dan krijgt de plek een nieuwe link met een nieuw meet-ID. De oude link houdt zijn kliks en blijft doorsturen.
--   Bestaande links houden hun meet-ID: de kolom begint leeg en wordt direct hierna vanuit de code gevuld (004_campagne_vullen)
--   met de campagne uit de oorspronkelijke URL. Aan sleutel_url en volgnr verandert niets.
-- op_pagina: stond de link bij de laatste verwerking van de pagina nog in de pagina? Een link die van de pagina is gehaald
--   blijft actief (doorsturen) maar is zo te herkennen. Bestaande links staan op true tot hun pagina opnieuw wordt verwerkt.
ALTER TABLE links ADD COLUMN IF NOT EXISTS campagne text NOT NULL DEFAULT '';
ALTER TABLE links ADD COLUMN IF NOT EXISTS op_pagina boolean NOT NULL DEFAULT true;
ALTER TABLE links DROP CONSTRAINT IF EXISTS links_identiteit;
ALTER TABLE links ADD CONSTRAINT links_identiteit UNIQUE (app_id, cms_item_id, sleutel_url, volgnr, campagne);
