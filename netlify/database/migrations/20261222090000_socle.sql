-- Lot 1 : socle de l'espace connecté Lave-moi
-- Référentiels (programmes de lavage, articles et protocoles), clients, journal des actions.

CREATE TABLE programmes (
  code          text PRIMARY KEY,            -- 'P1' … 'P5'
  nom           text NOT NULL,               -- 'Programme 1'
  cycle_machine integer,                      -- numéro de cycle sur la laveuse
  temp_lavage   integer,                      -- °C
  temp_rincage  integer,                      -- °C
  duree_s       integer,                      -- secondes
  pression      numeric(4,1),                 -- bar
  actif         boolean NOT NULL DEFAULT true,
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE articles (
  code            text PRIMARY KEY,           -- 'B01', 'E01', …
  libelle         text NOT NULL,
  bain_prelavage  text,                       -- 'Soude à 2%', 'Péracétique', 'Eau claire'
  rincage_eau_claire boolean NOT NULL DEFAULT true,
  programme_code  text REFERENCES programmes(code),
  consignes       text,                       -- étapes ou points d'attention libres
  prix_lavage_ht  numeric(8,3),               -- € HT par unité (facultatif)
  actif           boolean NOT NULL DEFAULT true,
  updated_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE produits_contenus (
  nom   text PRIMARY KEY                      -- 'Bière', 'Lait', 'Limonade', 'Autre'
);

CREATE TABLE clients (
  id          serial PRIMARY KEY,
  nom         text NOT NULL UNIQUE,
  ville       text,
  emails      text[] NOT NULL DEFAULT '{}',   -- adresses des comptes « client » rattachés
  notes       text,
  actif       boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- Historique horodaté de toutes les modifications faites dans l'espace.
CREATE TABLE journal (
  id          bigserial PRIMARY KEY,
  at          timestamptz NOT NULL DEFAULT now(),
  user_email  text,
  action      text NOT NULL,                  -- 'create' | 'update' | 'delete' | …
  objet       text NOT NULL,                  -- 'article', 'client', …
  objet_id    text,
  details     jsonb
);
CREATE INDEX journal_objet_idx ON journal (objet, objet_id);

-- Données initiales (fichier « FICHIER DE PRODUCTION ESAT », onglets LISTE PROGRAMME, INDEX et BASE ARTICLE).
INSERT INTO programmes (code, nom, cycle_machine, temp_lavage, temp_rincage, duree_s, pression) VALUES
  ('P1', 'Programme 1',  1, 60, 65,  90, 1),
  ('P2', 'Programme 2',  7, 60, 81,  90, 1),
  ('P3', 'Programme 3', 18, 74, 81, 180, 2),
  ('P4', 'Programme 4', 20, 74, 81, 240, 3),
  ('P5', 'Programme 5', 24, 74, 81, 360, 3);

INSERT INTO articles (code, libelle, bain_prelavage, rincage_eau_claire, programme_code) VALUES
  ('B01', 'Bouteille sombre 75 cl',               'Soude à 2%',  true, 'P4'),
  ('B02', 'Bouteille sombre 33 cl',               'Soude à 2%',  true, 'P4'),
  ('B03', 'Bouteille limonade transparente 33 cl', 'Soude à 2%', true, 'P4'),
  ('B04', 'Bouteille à jus 75 cl',                'Soude à 2%',  true, 'P4'),
  ('B05', 'Bouteille lait 1 L',                   'Péracétique', true, 'P5'),
  ('B06', 'Bouteille à jus 1 L',                  'Soude à 2%',  true, 'P4'),
  ('E01', 'Ecocup',                               'Eau claire',  true, 'P2'),
  ('S01', 'Seau 10 L',                            'Péracétique', true, 'P5'),
  ('X01', 'Panier glacier',                       'Eau claire',  true, 'P2');

INSERT INTO produits_contenus (nom) VALUES ('Bière'), ('Lait'), ('Limonade'), ('Autre');

INSERT INTO clients (nom) VALUES
  ('Communauté d''agglomération du Boulonnais (CAB)'),
  ('Brasserie du Goulot'),
  ('Lait Prairies du Boulonnais');
