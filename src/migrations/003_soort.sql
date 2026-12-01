-- Soort link. web = doorsturen via /r/<id>. bellen en mailen = de href (tel:, mailto:) blijft staan
-- en de klik wordt op de achtergrond gemeld via /m/<id>.
ALTER TABLE links ADD COLUMN soort text NOT NULL DEFAULT 'web' CHECK (soort IN ('web','bellen','mailen'));
