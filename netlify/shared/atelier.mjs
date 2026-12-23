// Atelier : planning des lots, saisie du lavage et des expéditions, stock, check-lists du matin.
import { requireUser, HttpError } from './auth.mjs'
import { json, readJson, str, num } from './http.mjs'

const ISO = /^\d{4}-\d{2}-\d{2}$/
// Date du jour à Paris (l'atelier travaille à l'heure française).
export const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Paris' }).format(new Date())
const dateParam = (v, label = 'date') => {
  const d = str(v, 10)
  if (!d || !ISO.test(d) || Number.isNaN(Date.parse(d))) throw new HttpError(400, `Date invalide (${label}).`)
  return d
}
const entier = (v, label) => {
  const n = num(v)
  if (n === null) return null
  if (!Number.isInteger(n) || n < 0) throw new HttpError(400, `${label} : nombre entier positif attendu.`)
  return n
}
const ids = (v) => (Array.isArray(v) ? v : []).map(Number).filter((n) => Number.isInteger(n) && n > 0)
// Les colonnes DATE peuvent revenir en chaîne ou en objet Date (minuit local) selon le pilote.
export const isoDate = (d) => (typeof d === 'string' ? d.slice(0, 10)
  : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`)
const numeroLot = (date, code) => `${date.slice(2, 4)}${date.slice(5, 7)}${date.slice(8, 10)}-${code}-01`

const fr = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`
const MOTIFS_MAX = 500

export function atelierRoutes(sql, log) {
  // Historique du planning : chaque création, modification, report et réalisation de lot.
  // Les actions de l'atelier restent « non vues » tant qu'un admin ne les a pas consultées.
  const hist = (lot, user, action, detail, motif = null) =>
    sql`INSERT INTO lots_historique (lot_id, numero, article_code, date_lot, par, role, action, detail, motif, vu)
        VALUES (${lot.id}, ${lot.numero}, ${lot.article_code}, ${isoDate(lot.date_lot)}, ${user.email}, ${user.role},
                ${action}, ${detail}, ${motif}, ${user.role !== 'esat'})`

  // Points du jour : ceux de tous les jours, plus ceux liés à un contenant lavé ce jour-là (ex. rondelle Ecocup).
  async function checklistDuJour(jour) {
    const [items, val] = await Promise.all([
      sql`SELECT id, categorie, libelle, valeur_label, articles FROM checklist_items
          WHERE actif AND (articles IS NULL OR cardinality(articles) = 0 OR articles && COALESCE(
            (SELECT array_agg(article_code) FROM lots WHERE date_lot = ${jour} AND statut <> 'annule'), '{}'::text[]))
          ORDER BY ordre, id`,
      sql`SELECT * FROM checklist_validations WHERE jour = ${jour}`,
    ])
    return { items, validation: val[0] ?? null }
  }

  async function exigerChecklist(user, jour) {
    // Règle : à l'atelier, aucune saisie du jour tant que la check-list du matin n'est pas validée.
    if (user.role !== 'esat' || jour !== today()) return
    const v = await sql`SELECT 1 FROM checklist_validations WHERE jour = ${jour}`
    if (!v.length) throw new HttpError(409, "Validez d'abord la check-list du matin.")
  }

  // ---------- Écran « Aujourd'hui » de l'atelier ----------
  async function jour(url) {
    await requireUser(['esat', 'admin'])
    const d = url.searchParams.get('date') ? dateParam(url.searchParams.get('date')) : today()
    const [checklist, lots, stock, clients, moniteurs] = await Promise.all([
      checklistDuJour(d),
      sql`SELECT l.*, a.libelle AS article_libelle FROM lots l JOIN articles a ON a.code = l.article_code
          WHERE l.date_lot = ${d} AND l.statut <> 'annule' ORDER BY l.statut DESC, l.article_code`,
      sql`SELECT * FROM stock ORDER BY article_code`,
      sql`SELECT id, nom FROM clients WHERE actif ORDER BY nom`,
      sql`SELECT DISTINCT moniteur FROM lots WHERE moniteur IS NOT NULL AND realise_le > now() - interval '120 days' ORDER BY moniteur`,
    ])
    return json({ date: d, today: today(), checklist, lots, stock, clients, moniteurs: moniteurs.map((m) => m.moniteur) })
  }

  async function validerChecklist(req) {
    const user = await requireUser(['esat', 'admin'])
    const b = await readJson(req)
    const jourV = b.date ? dateParam(b.date) : today()
    const coches = new Set(ids(b.items))
    const { items, validation } = await checklistDuJour(jourV)
    if (validation) throw new HttpError(409, 'La check-list de ce jour est déjà validée.')
    const manquants = items.filter((i) => !coches.has(i.id))
    if (manquants.length) throw new HttpError(400, `Points non cochés : ${manquants.map((i) => i.libelle).join(' ; ')}`)
    const valeurs = b.valeurs && typeof b.valeurs === 'object' ? b.valeurs : {}
    const valeur = (i) => str(valeurs[i.id], 120)
    const sansValeur = items.filter((i) => i.valeur_label && !valeur(i))
    if (sansValeur.length) throw new HttpError(400, `Valeur à noter : ${sansValeur.map((i) => i.valeur_label).join(' ; ')}`)
    const snapshot = items.map((i) => ({ id: i.id, categorie: i.categorie, libelle: i.libelle, ok: true,
      ...(i.valeur_label ? { valeur_label: i.valeur_label, valeur: valeur(i) } : {}) }))
    const rows = await sql`INSERT INTO checklist_validations (jour, items, remarque, moniteur, valide_par)
      VALUES (${jourV}, ${JSON.stringify(snapshot)}, ${str(b.remarque, 1000)}, ${str(b.moniteur, 80)}, ${user.email}) RETURNING *`
    await log(user, 'validate', 'checklist', jourV, { moniteur: rows[0].moniteur, remarque: rows[0].remarque })
    return json(rows[0], 201)
  }

  // ---------- Lots ----------
  async function listLots(url) {
    await requireUser(['esat', 'admin'])
    const from = dateParam(url.searchParams.get('from') ?? today(), 'début')
    const to = dateParam(url.searchParams.get('to') ?? from, 'fin')
    return json(await sql`SELECT l.*, a.libelle AS article_libelle,
        (SELECT h.detail || COALESCE(' · ' || h.motif, '') FROM lots_historique h
          WHERE h.lot_id = l.id AND h.role = 'esat' AND h.action = 'report' ORDER BY h.quand DESC LIMIT 1) AS report_atelier
      FROM lots l JOIN articles a ON a.code = l.article_code
      WHERE l.date_lot BETWEEN ${from} AND ${to} ORDER BY l.date_lot, l.article_code`)
  }

  async function createLot(req) {
    const user = await requireUser(['esat', 'admin'])
    const b = await readJson(req)
    const d = dateParam(b.date_lot, 'date du lot')
    if (user.role === 'esat' && d !== today()) throw new HttpError(403, "L'atelier ne peut ajouter un lot que pour aujourd'hui.")
    await exigerChecklist(user, d)
    const code = str(b.article_code, 10)?.toUpperCase()
    const art = (await sql`SELECT code, programme_code FROM articles WHERE code = ${code} AND actif`)[0]
    if (!art) throw new HttpError(400, 'Contenant inconnu.')
    const existe = await sql`SELECT id, statut FROM lots WHERE date_lot = ${d} AND article_code = ${code}`
    if (existe.length) throw new HttpError(409, `Un lot ${code} existe déjà ce jour-là : modifiez-le plutôt.`)
    const rows = await sql`INSERT INTO lots (date_lot, article_code, numero, produit_contenu, client_ids, programme_code, qte_prevue, commentaire)
      VALUES (${d}, ${code}, ${numeroLot(d, code)}, ${str(b.produit_contenu, 40)}, ${ids(b.client_ids)},
              ${str(b.programme_code, 10) ?? art.programme_code}, ${entier(b.qte_prevue, 'Quantité prévue')}, ${str(b.commentaire, 2000)})
      RETURNING *`
    await log(user, 'create', 'lot', rows[0].numero, rows[0])
    await hist(rows[0], user, 'creation', `Lot ${code} ${user.role === 'esat' ? 'non prévu ajouté' : 'planifié'} le ${fr(d)}${rows[0].qte_prevue != null ? ` (${rows[0].qte_prevue} prévus)` : ''}`)
    return json(rows[0], 201)
  }

  // Modification du planning (admin) : tant que le lot n'est pas réalisé, tout est modifiable.
  async function updateLot(req, id) {
    const user = await requireUser(['admin'])
    const b = await readJson(req)
    const lot = (await sql`SELECT * FROM lots WHERE id = ${id}`)[0]
    if (!lot) throw new HttpError(404, 'Lot introuvable.')
    const d = b.date_lot ? dateParam(b.date_lot, 'date du lot') : lot.date_lot
    const dIso = isoDate(d)
    const statut = ['prevu', 'fait', 'annule'].includes(b.statut) ? b.statut : lot.statut
    const rows = await sql`UPDATE lots SET date_lot = ${dIso}, numero = ${numeroLot(dIso, lot.article_code)},
        produit_contenu = ${str(b.produit_contenu, 40)}, client_ids = ${ids(b.client_ids)},
        programme_code = ${str(b.programme_code, 10)}, qte_prevue = ${entier(b.qte_prevue, 'Quantité prévue')},
        qte_realisee = ${entier(b.qte_realisee, 'Quantité lavée')}, nb_rebuts = ${entier(b.nb_rebuts, 'Rebuts') ?? 0},
        nb_preleves = ${entier(b.nb_preleves, 'Prélevés') ?? 0}, moniteur = ${str(b.moniteur, 80)},
        statut = ${statut}, commentaire = ${str(b.commentaire, 2000)}, updated_at = now()
      WHERE id = ${id} RETURNING *`
    await log(user, 'update', 'lot', rows[0].numero, rows[0])
    const n = rows[0], diffs = []
    const avantD = isoDate(lot.date_lot)
    if (avantD !== dIso) diffs.push(`date ${fr(avantD)} → ${fr(dIso)}`)
    if (lot.qte_prevue !== n.qte_prevue) diffs.push(`prévu ${lot.qte_prevue ?? '?'} → ${n.qte_prevue ?? '?'}`)
    if (lot.statut !== n.statut) diffs.push(`statut ${lot.statut} → ${n.statut}`)
    if (lot.qte_realisee !== n.qte_realisee) diffs.push(`lavés ${lot.qte_realisee ?? '–'} → ${n.qte_realisee ?? '–'}`)
    if (lot.programme_code !== n.programme_code) diffs.push(`programme ${lot.programme_code ?? '–'} → ${n.programme_code ?? '–'}`)
    if (diffs.length) await hist(n, user, n.statut === 'annule' && lot.statut !== 'annule' ? 'annulation' : avantD !== dIso ? 'report' : 'modification',
      `Lot ${n.article_code} : ${diffs.join(', ')}`)
    return json(rows[0])
  }

  // Report d'un ordre de production à une autre date (atelier ou admin), avec motif obligatoire pour l'atelier.
  async function reporterLot(req, id) {
    const user = await requireUser(['esat', 'admin'])
    const b = await readJson(req)
    const lot = (await sql`SELECT * FROM lots WHERE id = ${id}`)[0]
    if (!lot) throw new HttpError(404, 'Lot introuvable.')
    if (lot.statut !== 'prevu') throw new HttpError(409, 'Seul un lot prévu (non réalisé, non annulé) peut être décalé.')
    const d = dateParam(b.date_lot, 'nouvelle date')
    const avant = isoDate(lot.date_lot)
    if (d === avant) throw new HttpError(400, 'Choisissez une autre date.')
    if (user.role === 'esat' && d < today()) throw new HttpError(403, "L'atelier ne peut pas décaler un lot dans le passé.")
    const motif = str(b.motif, MOTIFS_MAX)
    if (user.role === 'esat' && !motif) throw new HttpError(400, 'Indiquez la raison du décalage.')
    const conflit = await sql`SELECT 1 FROM lots WHERE date_lot = ${d} AND article_code = ${lot.article_code} AND id <> ${id}`
    if (conflit.length) throw new HttpError(409, `Il y a déjà un lot ${lot.article_code} le ${fr(d)}. Choisissez une autre date ou demandez à Lave-moi de regrouper.`)
    const rows = await sql`UPDATE lots SET date_lot = ${d}, numero = ${numeroLot(d, lot.article_code)}, updated_at = now()
      WHERE id = ${id} RETURNING *`
    await log(user, 'report', 'lot', rows[0].numero, { de: avant, a: d, motif })
    await hist(rows[0], user, 'report', `Lot ${lot.article_code} décalé du ${fr(avant)} au ${fr(d)}`, motif)
    return json(rows[0])
  }

  // ---------- Historique du planning (admin) ----------
  async function historique(url) {
    await requireUser(['admin'])
    const nonVus = url.searchParams.get('non_vus') === '1'
    const rows = nonVus
      ? await sql`SELECT * FROM lots_historique WHERE NOT vu ORDER BY quand DESC`
      : await sql`SELECT * FROM lots_historique ORDER BY quand DESC LIMIT 300`
    const [{ n }] = await sql`SELECT count(*)::int AS n FROM lots_historique WHERE NOT vu`
    return json({ non_vus: n, lignes: rows })
  }
  async function marquerVu() {
    const user = await requireUser(['admin'])
    const r = await sql`UPDATE lots_historique SET vu = true WHERE NOT vu RETURNING id`
    await log(user, 'update', 'planning_historique', 'vu', { n: r.length })
    return json({ ok: true, n: r.length })
  }

  // Saisie du réalisé (atelier ou admin).
  async function realiserLot(req, id) {
    const user = await requireUser(['esat', 'admin'])
    const b = await readJson(req)
    const lot = (await sql`SELECT * FROM lots WHERE id = ${id}`)[0]
    if (!lot) throw new HttpError(404, 'Lot introuvable.')
    const jourLot = isoDate(lot.date_lot)
    if (user.role === 'esat' && jourLot !== today()) throw new HttpError(403, "L'atelier ne peut saisir que les lots du jour.")
    await exigerChecklist(user, jourLot)
    const q = entier(b.qte_realisee, 'Quantité lavée')
    if (q === null) throw new HttpError(400, 'Indiquez la quantité lavée.')
    const reb = entier(b.nb_rebuts, 'Rebuts') ?? 0
    const prel = entier(b.nb_preleves, 'Prélevés') ?? 0
    if (reb + prel > q) throw new HttpError(400, 'Les rebuts et prélèvements dépassent la quantité lavée.')
    const rows = await sql`UPDATE lots SET qte_realisee = ${q}, nb_rebuts = ${reb}, nb_preleves = ${prel},
        moniteur = ${str(b.moniteur, 80)}, commentaire = ${str(b.commentaire, 2000) ?? lot.commentaire},
        statut = 'fait', realise_le = now(), realise_par = ${user.email}, updated_at = now()
      WHERE id = ${id} RETURNING *`
    await log(user, 'realise', 'lot', rows[0].numero, { qte_realisee: q, nb_rebuts: reb, nb_preleves: prel, moniteur: rows[0].moniteur })
    const ecart = lot.qte_prevue != null ? ` pour ${lot.qte_prevue} prévus (écart ${q - lot.qte_prevue >= 0 ? '+' : ''}${q - lot.qte_prevue})` : ''
    await hist(rows[0], user, 'realisation', `Lot ${lot.article_code} ${lot.statut === 'fait' ? 'corrigé' : 'réalisé'} : ${q} lavés${ecart}, ${reb} rebuts, ${prel} prélevés`)
    return json(rows[0])
  }

  async function deleteLot(id) {
    const user = await requireUser(['admin'])
    const rows = await sql`DELETE FROM lots WHERE id = ${id} AND statut <> 'fait' RETURNING *`
    if (!rows[0]) throw new HttpError(409, 'Lot introuvable ou déjà réalisé (passez-le en « annulé » si besoin).')
    await hist({ ...rows[0], id: null }, user, 'suppression', `Lot ${rows[0].article_code} du ${fr(isoDate(rows[0].date_lot))} supprimé`)
    await log(user, 'delete', 'lot', rows[0].numero)
    return json({ ok: true })
  }

  // ---------- Expéditions et stock ----------
  async function listExpeditions(url) {
    await requireUser(['esat', 'admin'])
    const from = dateParam(url.searchParams.get('from') ?? '2000-01-01', 'début')
    const to = dateParam(url.searchParams.get('to') ?? '2100-01-01', 'fin')
    return json(await sql`SELECT e.*, c.nom AS client_nom, a.libelle AS article_libelle FROM expeditions e
      JOIN clients c ON c.id = e.client_id JOIN articles a ON a.code = e.article_code
      WHERE e.date_exp BETWEEN ${from} AND ${to} ORDER BY e.date_exp DESC, e.id DESC LIMIT 500`)
  }

  async function createExpedition(req) {
    const user = await requireUser(['esat', 'admin'])
    const b = await readJson(req)
    const d = b.date_exp ? dateParam(b.date_exp, "date d'expédition") : today()
    if (user.role === 'esat' && d !== today()) throw new HttpError(403, "L'atelier ne peut saisir que les expéditions du jour.")
    await exigerChecklist(user, d)
    const q = entier(b.quantite, 'Quantité')
    if (!q) throw new HttpError(400, 'Indiquez la quantité expédiée.')
    const clientId = entier(b.client_id, 'Client')
    if (!clientId) throw new HttpError(400, 'Choisissez le client.')
    const rows = await sql`INSERT INTO expeditions (date_exp, client_id, article_code, quantite, commentaire, saisi_par)
      VALUES (${d}, ${clientId}, ${str(b.article_code, 10)?.toUpperCase()}, ${q}, ${str(b.commentaire, 1000)}, ${user.email}) RETURNING *`
    await log(user, 'create', 'expedition', rows[0].id, rows[0])
    return json(rows[0], 201)
  }

  async function deleteExpedition(id) {
    const user = await requireUser(['admin'])
    const rows = await sql`DELETE FROM expeditions WHERE id = ${id} RETURNING *`
    if (!rows[0]) throw new HttpError(404, 'Expédition introuvable.')
    await log(user, 'delete', 'expedition', id, rows[0])
    return json({ ok: true })
  }

  async function stock() {
    await requireUser(['esat', 'admin'])
    return json(await sql`SELECT * FROM stock ORDER BY article_code`)
  }

  // ---------- Paramétrage des check-lists (admin) ----------
  async function listItems() {
    await requireUser(['admin'])
    // Historique complet + jours où de la production a été saisie sans check-list validée.
    const [items, validations, sans] = await Promise.all([
      sql`SELECT * FROM checklist_items ORDER BY actif DESC, ordre, id`,
      sql`SELECT * FROM checklist_validations ORDER BY jour DESC`,
      sql`SELECT l.date_lot AS jour, count(*)::int AS nb_lots FROM lots l
          WHERE l.statut = 'fait' AND NOT EXISTS (SELECT 1 FROM checklist_validations v WHERE v.jour = l.date_lot)
          GROUP BY l.date_lot ORDER BY l.date_lot DESC`,
    ])
    return json({ items, validations, sans_checklist: sans })
  }
  async function saveItem(req, id) {
    const user = await requireUser(['admin'])
    const b = await readJson(req)
    const libelle = str(b.libelle, 200), categorie = str(b.categorie, 60) ?? 'Démarrage'
    if (!libelle) throw new HttpError(400, 'Le libellé est obligatoire.')
    const ordre = entier(b.ordre, 'Ordre') ?? 100
    const actif = b.actif === undefined ? true : !!b.actif
    const valeurLabel = str(b.valeur_label, 80)
    const articles = (Array.isArray(b.articles) ? b.articles : []).map((a) => str(a, 20)).filter(Boolean)
    const arts = articles.length ? articles : null
    const rows = id === null
      ? await sql`INSERT INTO checklist_items (categorie, libelle, ordre, actif, valeur_label, articles)
          VALUES (${categorie}, ${libelle}, ${ordre}, ${actif}, ${valeurLabel}, ${arts}) RETURNING *`
      : await sql`UPDATE checklist_items SET categorie = ${categorie}, libelle = ${libelle}, ordre = ${ordre}, actif = ${actif},
          valeur_label = ${valeurLabel}, articles = ${arts} WHERE id = ${id} RETURNING *`
    if (!rows[0]) throw new HttpError(404, 'Point introuvable.')
    await log(user, id === null ? 'create' : 'update', 'checklist_item', rows[0].id, rows[0])
    return json(rows[0], id === null ? 201 : 200)
  }

  const N = /^\d+$/
  return [
    ['GET', ['atelier', 'jour'], (req, url) => jour(url)],
    ['POST', ['atelier', 'checklist'], (req) => validerChecklist(req)],
    ['GET', ['lots'], (req, url) => listLots(url)],
    ['POST', ['lots'], (req) => createLot(req)],
    ['PUT', ['lots', N], (req, url, p) => updateLot(req, Number(p[1]))],
    ['POST', ['lots', N, 'realisation'], (req, url, p) => realiserLot(req, Number(p[1]))],
    ['POST', ['lots', N, 'report'], (req, url, p) => reporterLot(req, Number(p[1]))],
    ['GET', ['planning', 'historique'], (req, url) => historique(url)],
    ['POST', ['planning', 'historique', 'vu'], () => marquerVu()],
    ['DELETE', ['lots', N], (req, url, p) => deleteLot(Number(p[1]))],
    ['GET', ['expeditions'], (req, url) => listExpeditions(url)],
    ['POST', ['expeditions'], (req) => createExpedition(req)],
    ['DELETE', ['expeditions', N], (req, url, p) => deleteExpedition(Number(p[1]))],
    ['GET', ['stock'], () => stock()],
    ['GET', ['checklist', 'items'], () => listItems()],
    ['POST', ['checklist', 'items'], (req) => saveItem(req, null)],
    ['PUT', ['checklist', 'items', N], (req, url, p) => saveItem(req, Number(p[2]))],
  ]
}
