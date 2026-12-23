-- Lot 3 : paramètres partagés du tableau de bord (objectifs de production).
CREATE TABLE parametres (
  cle     text PRIMARY KEY,
  valeur  numeric NOT NULL
);
-- Valeurs reprises du calculateur de productivité (scénario CA : 350 000 contenants/an, 42 semaines travaillées).
INSERT INTO parametres (cle, valeur) VALUES
  ('objectif_annuel', 350000),
  ('semaines_an', 42);
