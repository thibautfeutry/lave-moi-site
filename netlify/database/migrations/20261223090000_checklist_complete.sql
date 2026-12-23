-- Check-list complète de début de production (fichier « Check list de début de production.xlsx », 34 points).
-- valeur_label : le point demande aussi une valeur à noter (dosage, programme...).
-- articles     : le point ne s'affiche que si un lot du jour porte sur l'un de ces contenants (NULL = tous les jours).
ALTER TABLE checklist_items ADD COLUMN valeur_label text;
ALTER TABLE checklist_items ADD COLUMN articles text[];

-- Les 6 points provisoires (onglet TO DO) sont remplacés. Ils restent en base, désactivés.
UPDATE checklist_items SET actif = false;

INSERT INTO checklist_items (categorie, libelle, ordre, valeur_label, articles) VALUES
  ('Zone sale', 'Les plans de travail sont nettoyés, désinfectés et libres de tout objet', 110, NULL, NULL),
  ('Zone sale', 'Les couloirs de circulation sont dégagés', 120, NULL, NULL),
  ('Zone sale', 'Le bac de mise au rebut est identifié, disponible et vide', 130, NULL, NULL),
  ('Zone sale', 'La poubelle de déchets est identifiée, disponible et vide', 140, NULL, NULL),
  ('Zone sale', 'Le bac de trempage est rempli : à la température préconisée (environ 40 °C), au volume préconisé, avec le dosage de produit caustique préconisé', 150, 'Dosage du produit caustique', NULL),
  ('Zone sale', 'Le bipper pour maîtriser le temps de trempage est disponible et fonctionnel', 160, NULL, NULL),
  ('Zone sale', 'Au moins 10 caisses CFP vides sont disponibles pour manipuler les bouteilles', 170, NULL, '{B01,B02,B03,B04,B05,B06}'),
  ('Zone sale', 'Le point d''eau est opérationnel : pas de fuite, essuie-tout et savon disponibles', 180, NULL, NULL),

  ('Zone propre', 'Les plans de travail sont nettoyés, désinfectés et libres de tout objet', 210, NULL, NULL),
  ('Zone propre', 'Les couloirs de circulation sont dégagés', 220, NULL, NULL),
  ('Zone propre', 'Le sol a été nettoyé', 230, NULL, NULL),
  ('Zone propre', 'Les personnes travaillant en zone propre sont bien identifiées', 240, NULL, NULL),
  ('Zone propre', 'Le « contrôleur final », qui valide le produit fini avant palettisation, est bien identifié', 250, NULL, NULL),
  ('Zone propre', 'L''accès à la zone propre est restreint (rubalise ou autre)', 260, NULL, NULL),
  ('Zone propre', 'Le bac de mise au rebut est identifié, disponible et vide', 270, NULL, NULL),
  ('Zone propre', 'La poubelle de déchets est identifiée, disponible et vide', 280, NULL, NULL),
  ('Zone propre', 'Un gel hydroalcoolique mobile est disponible sur le plan de travail de contrôle', 290, NULL, NULL),
  ('Zone propre', 'Le distributeur mural de la zone propre contient du gel hydroalcoolique', 300, NULL, NULL),
  ('Zone propre', 'Une palette et un intercalaire adaptés à la production prévue sont en place', 310, NULL, NULL),
  ('Zone propre', 'Le plan de palettisation est communiqué au « contrôleur final »', 320, NULL, NULL),

  ('État de la laveuse', 'Il y a du sel dans l''adoucisseur', 410, NULL, NULL),
  ('État de la laveuse', 'Il y a du produit de lavage dans la laveuse (tube gris)', 420, NULL, NULL),
  ('État de la laveuse', 'Il y a du produit de rinçage dans la laveuse (tube bleu)', 430, NULL, NULL),
  ('État de la laveuse', 'L''intérieur de la laveuse est propre', 440, NULL, NULL),
  ('État de la laveuse', 'L''eau du bac sous la grille de protection est propre', 450, NULL, NULL),
  ('État de la laveuse', 'Le voyant de lancement de lavage est bleu', 460, NULL, NULL),

  ('Paramétrage de la laveuse', 'Le bon bras de lavage est installé (bras ou raccord panier)', 510, NULL, NULL),
  ('Paramétrage de la laveuse', 'La rondelle de réduction de pression est installée (Ecocup)', 520, NULL, '{E01}'),
  ('Paramétrage de la laveuse', 'Le programme de lavage correspond aux préconisations du client', 530, 'Programme utilisé', NULL),
  ('Paramétrage de la laveuse', 'Un premier cycle de test par laveuse est fait : température de lavage OK, température de rinçage OK, contenants propres en sortie', 540, NULL, NULL),

  ('Bonnes pratiques d''hygiène', 'Les opérateurs portent des chaussures de sécurité', 610, NULL, NULL),
  ('Bonnes pratiques d''hygiène', 'Les opérateurs portent blouse et charlotte', 620, NULL, NULL),
  ('Bonnes pratiques d''hygiène', 'Les opérateurs portent des gants adaptés à leur poste (gants Capécure au trempage)', 630, NULL, NULL),
  ('Bonnes pratiques d''hygiène', 'Les opérateurs se sont lavé les mains', 640, NULL, NULL);
