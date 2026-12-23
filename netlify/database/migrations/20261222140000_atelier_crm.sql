-- Lot 2 : atelier (planning, lots, expéditions, check-lists) et CRM.

-- ================= ATELIER =================
-- Un lot = un jour + un type de contenant (règle de lot Lave-moi). Numéro AAMMJJ-CODE-01.
CREATE TABLE lots (
  id              serial PRIMARY KEY,
  date_lot        date NOT NULL,
  article_code    text NOT NULL REFERENCES articles(code),
  numero          text NOT NULL UNIQUE,
  produit_contenu text REFERENCES produits_contenus(nom),
  client_ids      integer[] NOT NULL DEFAULT '{}',   -- clients dont les contenants sont dans le lot (information)
  programme_code  text REFERENCES programmes(code),
  qte_prevue      integer CHECK (qte_prevue >= 0),
  qte_realisee    integer CHECK (qte_realisee >= 0),
  nb_rebuts       integer NOT NULL DEFAULT 0 CHECK (nb_rebuts >= 0),
  nb_preleves     integer NOT NULL DEFAULT 0 CHECK (nb_preleves >= 0),
  moniteur        text,
  statut          text NOT NULL DEFAULT 'prevu' CHECK (statut IN ('prevu', 'fait', 'annule')),
  commentaire     text,
  realise_le      timestamptz,
  realise_par     text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (date_lot, article_code)
);
CREATE INDEX lots_date_idx ON lots (date_lot);

CREATE TABLE expeditions (
  id            serial PRIMARY KEY,
  date_exp      date NOT NULL,
  client_id     integer NOT NULL REFERENCES clients(id),
  article_code  text NOT NULL REFERENCES articles(code),
  quantite      integer NOT NULL CHECK (quantite > 0),
  commentaire   text,
  saisi_par     text,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX expeditions_date_idx ON expeditions (date_exp);

-- Stock de contenants lavés prêts à expédier, commun par type de contenant :
-- lavés - rebuts - prélevés - expédiés.
CREATE VIEW stock AS
SELECT a.code AS article_code, a.libelle,
       COALESCE(l.lave_net, 0) AS lave_net,
       COALESCE(e.expedie, 0) AS expedie,
       COALESCE(l.lave_net, 0) - COALESCE(e.expedie, 0) AS disponible
FROM articles a
LEFT JOIN (SELECT article_code, SUM(qte_realisee - nb_rebuts - nb_preleves) AS lave_net
           FROM lots WHERE statut = 'fait' GROUP BY article_code) l ON l.article_code = a.code
LEFT JOIN (SELECT article_code, SUM(quantite) AS expedie FROM expeditions GROUP BY article_code) e ON e.article_code = a.code;

-- Check-lists du matin (démarrage et vérification machine), obligatoires avant la première saisie.
CREATE TABLE checklist_items (
  id         serial PRIMARY KEY,
  categorie  text NOT NULL,              -- 'Démarrage', 'Machine', 'Hygiène et sécurité'
  libelle    text NOT NULL,
  ordre      integer NOT NULL DEFAULT 0,
  actif      boolean NOT NULL DEFAULT true
);

CREATE TABLE checklist_validations (
  id          serial PRIMARY KEY,
  jour        date NOT NULL UNIQUE,
  items       jsonb NOT NULL,            -- [{id, libelle, ok}] tel que coché ce jour-là
  remarque    text,
  moniteur    text,
  valide_par  text,
  valide_le   timestamptz NOT NULL DEFAULT now()
);

-- Points repris de l'onglet « TO DO » du fichier de production ESAT. Modifiables dans l'admin.
INSERT INTO checklist_items (categorie, libelle, ordre) VALUES
  ('Démarrage', 'Osmoseur vérifié', 10),
  ('Démarrage', 'Adoucisseur vérifié (heure de régénération réglée)', 20),
  ('Machine', 'Niveaux de produits de lavage suffisants', 30),
  ('Machine', 'Intérieur de la laveuse propre', 40),
  ('Hygiène et sécurité', 'EPI portés : tablier, chaussures de sécurité, charlotte, gants anti-chaleur', 50),
  ('Hygiène et sécurité', 'Gel hydroalcoolique en place', 60);

-- ================= CRM =================
CREATE TABLE crm_statuts (
  code         text PRIMARY KEY,
  libelle      text NOT NULL,
  ordre        integer NOT NULL,
  probabilite  numeric(3,2) NOT NULL CHECK (probabilite BETWEEN 0 AND 1)
);
INSERT INTO crm_statuts (code, libelle, ordre, probabilite) VALUES
  ('identifie',   'Prospect identifié',  1, 0.05),
  ('contacte',    'Premier contact',     2, 0.10),
  ('echange',     'Échange / RDV',       3, 0.25),
  ('qualifie',    'Besoin qualifié',     4, 0.40),
  ('proposition', 'Proposition envoyée', 5, 0.60),
  ('test',        'Test / pilote',       6, 0.80),
  ('client',      'Client actif',        7, 1.00),
  ('pause',       'En pause',            8, 0.05),
  ('perdu',       'Perdu',               9, 0.00);

-- Une fiche = une organisation (prospect ou client).
CREATE TABLE contacts (
  id                serial PRIMARY KEY,
  nom               text NOT NULL,
  segment           text,
  activite          text,
  ville             text,
  adresse           text,
  site_web          text,
  telephone         text,
  effectifs         text,
  chiffre_affaires  text,
  lien_reemploi     text,
  contenants        text[] NOT NULL DEFAULT '{}',    -- types de contenants concernés
  priorite          integer CHECK (priorite BETWEEN 1 AND 3),
  statut            text NOT NULL DEFAULT 'identifie' REFERENCES crm_statuts(code),
  volume_annuel     integer CHECK (volume_annuel >= 0),       -- contenants / an (estimation)
  prix_unitaire     numeric(8,3) CHECK (prix_unitaire >= 0),  -- € HT par contenant
  prochaine_action  text,
  prochaine_date    date,
  client_id         integer REFERENCES clients(id),           -- lien avec la fiche client une fois signé
  sources           text,
  notes             text,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX contacts_nom_idx ON contacts (lower(nom));

-- Interlocuteurs d'une organisation (serviront à rattacher les e-mails envoyés).
CREATE TABLE personnes (
  id          serial PRIMARY KEY,
  contact_id  integer NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  nom         text NOT NULL,
  fonction    text,
  email       text,
  telephone   text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX personnes_email_idx ON personnes (lower(email));

-- Historique horodaté des actions commerciales.
CREATE TABLE actions (
  id          bigserial PRIMARY KEY,
  contact_id  integer NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  type        text NOT NULL CHECK (type IN ('appel', 'email', 'rdv', 'note', 'statut', 'relance')),
  date_action timestamptz NOT NULL DEFAULT now(),
  description text,
  user_email  text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX actions_contact_idx ON actions (contact_id, date_action DESC);
