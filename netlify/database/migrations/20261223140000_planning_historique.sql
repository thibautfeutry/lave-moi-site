-- Historique des modifications du planning de production (qui, quand, quoi, pourquoi).
-- vu = false : modification faite par l'atelier, pas encore consultée par un admin.
CREATE TABLE lots_historique (
  id           serial PRIMARY KEY,
  lot_id       integer REFERENCES lots(id) ON DELETE SET NULL,
  numero       text,
  article_code text,
  date_lot     date,
  quand        timestamptz NOT NULL DEFAULT now(),
  par          text NOT NULL,
  role         text NOT NULL,
  action       text NOT NULL CHECK (action IN ('creation', 'modification', 'report', 'realisation', 'annulation', 'suppression')),
  detail       text NOT NULL,
  motif        text,
  vu           boolean NOT NULL DEFAULT true
);
CREATE INDEX lots_historique_quand ON lots_historique (quand DESC);
CREATE INDEX lots_historique_non_vu ON lots_historique (vu) WHERE NOT vu;
