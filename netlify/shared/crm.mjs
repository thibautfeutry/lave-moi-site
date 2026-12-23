// CRM : organisations (prospects et clients), interlocuteurs, historique horodaté des actions.
import { requireUser, HttpError } from './auth.mjs'
import { json, readJson, str, num } from './http.mjs'

const TYPES = ['appel', 'email', 'rdv', 'note', 'relance']
const entier = (v, label, min = 0, max = Infinity) => {
  const n = num(v)
  if (n === null) return null
  if (!Number.isInteger(n) || n < min || n > max) throw new HttpError(400, `${label} : valeur invalide.`)
  return n
}
const listeTexte = (v) => [...new Set((Array.isArray(v) ? v : String(v ?? '').split(/[,;]/)).map((x) => String(x).trim()).filter(Boolean))].slice(0, 20)

const dateOuNull = (v) => {
  const d = str(v, 10)
  if (d && (!/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(Date.parse(d)))) throw new HttpError(400, 'Date de prochaine action invalide.')
  return d
}

export function crmRoutes(sql, log) {
  const action = (contactId, type, description, user, date = null) =>
    sql`INSERT INTO actions (contact_id, type, date_action, description, user_email)
        VALUES (${contactId}, ${type}, ${date ?? new Date().toISOString()}, ${description}, ${user.email})`

  async function statutValide(code) {
    if (!code) return 'identifie'
    const r = await sql`SELECT code FROM crm_statuts WHERE code = ${code}`
    if (!r.length) throw new HttpError(400, 'Statut inconnu.')
    return code
  }

  function champs(b) {
    const nom = str(b.nom, 150)
    if (!nom) throw new HttpError(400, "Le nom de l'organisation est obligatoire.")
    return {
      nom, segment: str(b.segment, 80), activite: str(b.activite, 1000), ville: str(b.ville, 100), adresse: str(b.adresse, 300),
      site_web: str(b.site_web, 200), telephone: str(b.telephone, 40), effectifs: str(b.effectifs, 80),
      chiffre_affaires: str(b.chiffre_affaires, 80), lien_reemploi: str(b.lien_reemploi, 1000), contenants: listeTexte(b.contenants),
      priorite: entier(b.priorite, 'Priorité', 1, 3), volume_annuel: entier(b.volume_annuel, 'Volume annuel'),
      prix_unitaire: num(b.prix_unitaire), prochaine_action: str(b.prochaine_action, 300),
      prochaine_date: dateOuNull(b.prochaine_date), client_id: entier(b.client_id, 'Client', 1),
      sources: str(b.sources, 3000), notes: str(b.notes, 5000),
    }
  }

  async function liste() {
    await requireUser(['admin'])
    const [statuts, contacts, articles] = await Promise.all([
      sql`SELECT * FROM crm_statuts ORDER BY ordre`,
      sql`SELECT c.*, (SELECT max(date_action) FROM actions a WHERE a.contact_id = c.id) AS derniere_action,
                 (SELECT count(*)::int FROM personnes p WHERE p.contact_id = c.id) AS nb_personnes
          FROM contacts c ORDER BY c.nom`,
      sql`SELECT code, libelle, prix_lavage_ht FROM articles WHERE actif ORDER BY code`,
    ])
    return json({ statuts, contacts, articles })
  }

  async function fiche(id) {
    await requireUser(['admin'])
    const c = (await sql`SELECT * FROM contacts WHERE id = ${id}`)[0]
    if (!c) throw new HttpError(404, 'Fiche introuvable.')
    const [personnes, actions] = await Promise.all([
      sql`SELECT * FROM personnes WHERE contact_id = ${id} ORDER BY nom`,
      sql`SELECT * FROM actions WHERE contact_id = ${id} ORDER BY date_action DESC, id DESC`,
    ])
    return json({ ...c, personnes, actions })
  }

  async function creer(req) {
    const user = await requireUser(['admin'])
    const b = await readJson(req)
    const f = champs(b)
    const statut = await statutValide(str(b.statut, 20))
    const r = (await sql`INSERT INTO contacts (nom, segment, activite, ville, adresse, site_web, telephone, effectifs, chiffre_affaires,
        lien_reemploi, contenants, priorite, statut, volume_annuel, prix_unitaire, prochaine_action, prochaine_date, client_id, sources, notes)
      VALUES (${f.nom}, ${f.segment}, ${f.activite}, ${f.ville}, ${f.adresse}, ${f.site_web}, ${f.telephone}, ${f.effectifs}, ${f.chiffre_affaires},
        ${f.lien_reemploi}, ${f.contenants}, ${f.priorite}, ${statut}, ${f.volume_annuel}, ${f.prix_unitaire}, ${f.prochaine_action},
        ${f.prochaine_date}, ${f.client_id}, ${f.sources}, ${f.notes}) RETURNING *`)[0]
    await action(r.id, 'note', 'Fiche créée', user)
    await log(user, 'create', 'contact', r.id, { nom: r.nom })
    return json(r, 201)
  }

  async function modifier(req, id) {
    const user = await requireUser(['admin'])
    const b = await readJson(req)
    const avant = (await sql`SELECT c.statut, s.libelle FROM contacts c JOIN crm_statuts s ON s.code = c.statut WHERE c.id = ${id}`)[0]
    if (!avant) throw new HttpError(404, 'Fiche introuvable.')
    const f = champs(b)
    const statut = await statutValide(str(b.statut, 20) ?? avant.statut)
    const r = (await sql`UPDATE contacts SET nom = ${f.nom}, segment = ${f.segment}, activite = ${f.activite}, ville = ${f.ville},
        adresse = ${f.adresse}, site_web = ${f.site_web}, telephone = ${f.telephone}, effectifs = ${f.effectifs},
        chiffre_affaires = ${f.chiffre_affaires}, lien_reemploi = ${f.lien_reemploi}, contenants = ${f.contenants},
        priorite = ${f.priorite}, statut = ${statut}, volume_annuel = ${f.volume_annuel}, prix_unitaire = ${f.prix_unitaire},
        prochaine_action = ${f.prochaine_action}, prochaine_date = ${f.prochaine_date}, client_id = ${f.client_id},
        sources = ${f.sources}, notes = ${f.notes}, updated_at = now()
      WHERE id = ${id} RETURNING *`)[0]
    if (statut !== avant.statut) {
      const apres = (await sql`SELECT libelle FROM crm_statuts WHERE code = ${statut}`)[0]
      await action(id, 'statut', `Statut : ${avant.libelle} → ${apres.libelle}`, user)
    }
    await log(user, 'update', 'contact', id, { nom: r.nom, statut })
    return json(r)
  }

  // Changement de statut seul (glisser-déposer dans la vue Kanban). Historisé comme depuis la fiche.
  async function changerStatut(req, id) {
    const user = await requireUser(['admin'])
    const b = await readJson(req)
    const avant = (await sql`SELECT c.nom, c.statut, s.libelle FROM contacts c JOIN crm_statuts s ON s.code = c.statut WHERE c.id = ${id}`)[0]
    if (!avant) throw new HttpError(404, 'Fiche introuvable.')
    const statut = await statutValide(str(b.statut, 20))
    if (statut === avant.statut) return json({ ok: true, inchange: true })
    await sql`UPDATE contacts SET statut = ${statut}, updated_at = now() WHERE id = ${id}`
    const apres = (await sql`SELECT libelle FROM crm_statuts WHERE code = ${statut}`)[0]
    await action(id, 'statut', `Statut : ${avant.libelle} → ${apres.libelle}`, user)
    await log(user, 'update', 'contact', id, { nom: avant.nom, statut })
    return json({ ok: true })
  }

  async function supprimer(id) {
    const user = await requireUser(['admin'])
    const r = (await sql`DELETE FROM contacts WHERE id = ${id} RETURNING nom`)[0]
    if (!r) throw new HttpError(404, 'Fiche introuvable.')
    await log(user, 'delete', 'contact', id, r)
    return json({ ok: true })
  }

  async function ajouterAction(req, contactId) {
    const user = await requireUser(['admin'])
    const b = await readJson(req)
    const type = TYPES.includes(b.type) ? b.type : null
    if (!type) throw new HttpError(400, "Type d'action invalide.")
    const description = str(b.description, 5000)
    if (!description) throw new HttpError(400, 'Décrivez l\'action.')
    let date = null
    if (b.date_action) {
      const t = Date.parse(b.date_action)
      if (Number.isNaN(t)) throw new HttpError(400, 'Date invalide.')
      date = new Date(t).toISOString()
    }
    const existe = await sql`SELECT 1 FROM contacts WHERE id = ${contactId}`
    if (!existe.length) throw new HttpError(404, 'Fiche introuvable.')
    await action(contactId, type, description, user, date)
    await sql`UPDATE contacts SET updated_at = now() WHERE id = ${contactId}`
    return json({ ok: true }, 201)
  }

  async function supprimerAction(id) {
    const user = await requireUser(['admin'])
    const r = (await sql`DELETE FROM actions WHERE id = ${id} AND type <> 'statut' RETURNING contact_id, description`)[0]
    if (!r) throw new HttpError(404, 'Action introuvable (les changements de statut ne se suppriment pas).')
    await log(user, 'delete', 'action', id, r)
    return json({ ok: true })
  }

  function personneChamps(b) {
    const nom = str(b.nom, 120)
    if (!nom) throw new HttpError(400, 'Le nom est obligatoire.')
    const email = str(b.email, 200)?.toLowerCase() ?? null
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new HttpError(400, 'E-mail invalide.')
    return { nom, fonction: str(b.fonction, 120), email, telephone: str(b.telephone, 40) }
  }
  async function ajouterPersonne(req, contactId) {
    const user = await requireUser(['admin'])
    const p = personneChamps(await readJson(req))
    const r = (await sql`INSERT INTO personnes (contact_id, nom, fonction, email, telephone)
      VALUES (${contactId}, ${p.nom}, ${p.fonction}, ${p.email}, ${p.telephone}) RETURNING *`)[0]
    await log(user, 'create', 'personne', r.id, { contact_id: contactId })
    return json(r, 201)
  }
  async function modifierPersonne(req, id) {
    const user = await requireUser(['admin'])
    const p = personneChamps(await readJson(req))
    const r = (await sql`UPDATE personnes SET nom = ${p.nom}, fonction = ${p.fonction}, email = ${p.email}, telephone = ${p.telephone}
      WHERE id = ${id} RETURNING *`)[0]
    if (!r) throw new HttpError(404, 'Interlocuteur introuvable.')
    await log(user, 'update', 'personne', id)
    return json(r)
  }
  async function supprimerPersonne(id) {
    const user = await requireUser(['admin'])
    const r = (await sql`DELETE FROM personnes WHERE id = ${id} RETURNING id`)[0]
    if (!r) throw new HttpError(404, 'Interlocuteur introuvable.')
    await log(user, 'delete', 'personne', id)
    return json({ ok: true })
  }

  // Import d'une liste (CSV déjà découpé côté navigateur). Les organisations déjà présentes sont ignorées.
  async function importer(req) {
    const user = await requireUser(['admin'])
    const b = await readJson(req)
    const rows = Array.isArray(b.rows) ? b.rows.slice(0, 2000) : []
    let crees = 0
    const ignores = [], erreurs = []
    for (const [i, row] of rows.entries()) {
      try {
        const f = champs(row)
        const dup = await sql`SELECT id FROM contacts WHERE lower(nom) = lower(${f.nom})`
        if (dup.length) { ignores.push(f.nom); continue }
        const statut = await statutValide(str(row.statut, 20))
        const r = (await sql`INSERT INTO contacts (nom, segment, activite, ville, adresse, site_web, telephone, effectifs, chiffre_affaires,
            lien_reemploi, contenants, priorite, statut, volume_annuel, prix_unitaire, sources, notes)
          VALUES (${f.nom}, ${f.segment}, ${f.activite}, ${f.ville}, ${f.adresse}, ${f.site_web}, ${f.telephone}, ${f.effectifs},
            ${f.chiffre_affaires}, ${f.lien_reemploi}, ${f.contenants}, ${f.priorite}, ${statut}, ${f.volume_annuel}, ${f.prix_unitaire},
            ${f.sources}, ${f.notes}) RETURNING id`)[0]
        await action(r.id, 'note', 'Fiche importée', user)
        crees++
      } catch (e) {
        erreurs.push(`Ligne ${i + 2} : ${e.message}`)
      }
    }
    await log(user, 'import', 'contact', null, { crees, ignores: ignores.length, erreurs: erreurs.length })
    return json({ crees, ignores, erreurs })
  }

  const N = /^\d+$/
  return [
    ['GET', ['crm'], () => liste()],
    ['POST', ['crm', 'import'], (req) => importer(req)],
    ['POST', ['crm', 'contacts'], (req) => creer(req)],
    ['GET', ['crm', 'contacts', N], (req, url, p) => fiche(Number(p[2]))],
    ['PUT', ['crm', 'contacts', N], (req, url, p) => modifier(req, Number(p[2]))],
    ['PUT', ['crm', 'contacts', N, 'statut'], (req, url, p) => changerStatut(req, Number(p[2]))],
    ['DELETE', ['crm', 'contacts', N], (req, url, p) => supprimer(Number(p[2]))],
    ['POST', ['crm', 'contacts', N, 'actions'], (req, url, p) => ajouterAction(req, Number(p[2]))],
    ['DELETE', ['crm', 'actions', N], (req, url, p) => supprimerAction(Number(p[2]))],
    ['POST', ['crm', 'contacts', N, 'personnes'], (req, url, p) => ajouterPersonne(req, Number(p[2]))],
    ['PUT', ['crm', 'personnes', N], (req, url, p) => modifierPersonne(req, Number(p[2]))],
    ['DELETE', ['crm', 'personnes', N], (req, url, p) => supprimerPersonne(Number(p[2]))],
  ]
}
