// API de l'espace connecté Lave-moi (lot 1 : socle).
// Toutes les routes vérifient l'identité et le rôle avant de lire ou d'écrire.
import { getDatabase } from '@netlify/database'
import { admin } from '@netlify/identity'
import { requireUser, HttpError, ROLES } from '../shared/auth.mjs'
import { json, readJson, handleError, str, num, bool } from '../shared/http.mjs'
import { atelierRoutes } from '../shared/atelier.mjs'
import { crmRoutes } from '../shared/crm.mjs'

const { sql } = getDatabase()

const log = (user, action, objet, objetId, details = null) =>
  sql`INSERT INTO journal (user_email, action, objet, objet_id, details)
      VALUES (${user.email}, ${action}, ${objet}, ${objetId === null ? null : String(objetId)}, ${details ? JSON.stringify(details) : null})`

// ---------- Profil ----------
async function me() {
  const user = await requireUser()
  let client = null
  if (user.role === 'client') {
    const rows = await sql`SELECT id, nom FROM clients WHERE ${user.email} = ANY(emails) AND actif LIMIT 1`
    client = rows[0] ?? null
  }
  return json({ id: user.id, email: user.email, role: user.role, roles: user.roles, client })
}

// ---------- Référentiels (lecture pour tous les rôles) ----------
async function referentiels() {
  await requireUser()
  const [programmes, articles, produits] = await Promise.all([
    sql`SELECT * FROM programmes ORDER BY code`,
    sql`SELECT * FROM articles ORDER BY code`,
    sql`SELECT nom FROM produits_contenus ORDER BY nom`,
  ])
  return json({ programmes, articles, produits: produits.map((p) => p.nom) })
}

function articleFields(b) {
  const code = str(b.code, 10)?.toUpperCase()
  const libelle = str(b.libelle, 120)
  if (!libelle) throw new HttpError(400, 'Le libellé est obligatoire.')
  return {
    code,
    libelle,
    bain: str(b.bain_prelavage, 80),
    rincage: bool(b.rincage_eau_claire, true),
    prog: str(b.programme_code, 10),
    consignes: str(b.consignes, 4000),
    prix: num(b.prix_lavage_ht),
    actif: bool(b.actif, true),
  }
}

async function createArticle(req) {
  const user = await requireUser(['admin'])
  const f = articleFields(await readJson(req))
  if (!f.code || !/^[A-Z][0-9]{2}$/.test(f.code)) throw new HttpError(400, 'Code article attendu au format lettre + 2 chiffres (ex. B07).')
  const rows = await sql`INSERT INTO articles (code, libelle, bain_prelavage, rincage_eau_claire, programme_code, consignes, prix_lavage_ht, actif)
    VALUES (${f.code}, ${f.libelle}, ${f.bain}, ${f.rincage}, ${f.prog}, ${f.consignes}, ${f.prix}, ${f.actif}) RETURNING *`
  await log(user, 'create', 'article', f.code, rows[0])
  return json(rows[0], 201)
}

async function updateArticle(req, code) {
  const user = await requireUser(['admin'])
  const f = articleFields(await readJson(req))
  const rows = await sql`UPDATE articles SET libelle = ${f.libelle}, bain_prelavage = ${f.bain}, rincage_eau_claire = ${f.rincage},
      programme_code = ${f.prog}, consignes = ${f.consignes}, prix_lavage_ht = ${f.prix}, actif = ${f.actif}, updated_at = now()
    WHERE code = ${code} RETURNING *`
  if (!rows[0]) throw new HttpError(404, 'Article introuvable.')
  await log(user, 'update', 'article', code, rows[0])
  return json(rows[0])
}

async function updateProgramme(req, code) {
  const user = await requireUser(['admin'])
  const b = await readJson(req)
  const rows = await sql`UPDATE programmes SET cycle_machine = ${num(b.cycle_machine)}, temp_lavage = ${num(b.temp_lavage)},
      temp_rincage = ${num(b.temp_rincage)}, duree_s = ${num(b.duree_s)}, pression = ${num(b.pression)},
      actif = ${bool(b.actif, true)}, updated_at = now()
    WHERE code = ${code} RETURNING *`
  if (!rows[0]) throw new HttpError(404, 'Programme introuvable.')
  await log(user, 'update', 'programme', code, rows[0])
  return json(rows[0])
}

// ---------- Clients (admin) ----------
const cleanEmails = (list) =>
  [...new Set((Array.isArray(list) ? list : String(list ?? '').split(/[\s,;]+/))
    .map((e) => String(e).trim().toLowerCase())
    .filter(Boolean))]
    .map((e) => {
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) throw new HttpError(400, `Adresse e-mail invalide : ${e}`)
      return e
    })

async function listClients() {
  await requireUser(['admin'])
  return json(await sql`SELECT * FROM clients ORDER BY actif DESC, nom`)
}

async function saveClient(req, id) {
  const user = await requireUser(['admin'])
  const b = await readJson(req)
  const nom = str(b.nom, 150)
  if (!nom) throw new HttpError(400, 'Le nom du client est obligatoire.')
  const ville = str(b.ville, 100)
  const notes = str(b.notes, 4000)
  const emails = cleanEmails(b.emails)
  const actif = bool(b.actif, true)
  let rows
  if (id === null) {
    rows = await sql`INSERT INTO clients (nom, ville, emails, notes, actif) VALUES (${nom}, ${ville}, ${emails}, ${notes}, ${actif}) RETURNING *`
  } else {
    rows = await sql`UPDATE clients SET nom = ${nom}, ville = ${ville}, emails = ${emails}, notes = ${notes}, actif = ${actif}, updated_at = now()
      WHERE id = ${id} RETURNING *`
    if (!rows[0]) throw new HttpError(404, 'Client introuvable.')
  }
  await log(user, id === null ? 'create' : 'update', 'client', rows[0].id, rows[0])
  return json(rows[0], id === null ? 201 : 200)
}

// ---------- Utilisateurs (admin, via Netlify Identity) ----------
async function listUtilisateurs() {
  await requireUser(['admin'])
  const users = await admin.listUsers({ perPage: 200 })
  return json(users.map((u) => ({
    id: u.id, email: u.email, roles: u.roles ?? [], invitedAt: u.invitedAt ?? null,
    confirmedAt: u.confirmedAt ?? null, lastSignInAt: u.lastSignInAt ?? null,
  })))
}

function checkRole(role) {
  if (!ROLES.includes(role)) throw new HttpError(400, 'Rôle attendu : admin, esat ou client.')
  return role
}

async function inviteUtilisateur(req) {
  const user = await requireUser(['admin'])
  const b = await readJson(req)
  const [email] = cleanEmails([b.email])
  if (!email) throw new HttpError(400, "L'adresse e-mail est obligatoire.")
  const role = checkRole(b.role)
  const clientId = role === 'client' ? num(b.client_id) : null
  if (role === 'client' && !clientId) throw new HttpError(400, 'Choisissez le client auquel rattacher ce compte.')

  // Invitation par e-mail (endpoint GoTrue /invite, jeton opérateur disponible dans les fonctions).
  const ctx = globalThis.netlifyIdentityContext
  if (!ctx?.url || !ctx?.token) throw new HttpError(500, "Netlify Identity n'est pas activé sur ce site.")
  const res = await fetch(`${ctx.url}/invite`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${ctx.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
  })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new HttpError(res.status === 422 ? 409 : 502, body.msg || "L'invitation a échoué.")
  await admin.updateUser(body.id, { app_metadata: { roles: [role] } })

  if (clientId) {
    await sql`UPDATE clients SET emails = array_append(emails, ${email}), updated_at = now()
      WHERE id = ${clientId} AND NOT (${email} = ANY(emails))`
  }
  await log(user, 'invite', 'utilisateur', email, { role, client_id: clientId })
  return json({ id: body.id, email, roles: [role] }, 201)
}

async function updateUtilisateur(req, id) {
  const user = await requireUser(['admin'])
  const b = await readJson(req)
  const role = checkRole(b.role)
  if (id === user.id && role !== 'admin') throw new HttpError(400, 'Vous ne pouvez pas retirer votre propre rôle admin.')
  const u = await admin.updateUser(id, { app_metadata: { roles: [role] } })
  await log(user, 'update', 'utilisateur', u.email, { role })
  return json({ id: u.id, email: u.email, roles: u.roles ?? [] })
}

async function deleteUtilisateur(id) {
  const user = await requireUser(['admin'])
  if (id === user.id) throw new HttpError(400, 'Vous ne pouvez pas supprimer votre propre compte.')
  const u = await admin.getUser(id)
  await admin.deleteUser(id)
  if (u.email) {
    await sql`UPDATE clients SET emails = array_remove(emails, ${u.email.toLowerCase()}), updated_at = now() WHERE ${u.email.toLowerCase()} = ANY(emails)`
  }
  await log(user, 'delete', 'utilisateur', u.email ?? id)
  return json({ ok: true })
}

// ---------- Journal (admin) ----------
async function journal(url) {
  await requireUser(['admin'])
  const limit = Math.min(Math.max(Number(url.searchParams.get('limit')) || 100, 1), 500)
  return json(await sql`SELECT * FROM journal ORDER BY at DESC LIMIT ${limit}`)
}

// ---------- Routeur ----------
// Chaque route : [méthode, segments attendus (texte exact ou RegExp), traitement(req, url, segments)].
const N = /^\d+$/
const ROUTES = [
  ['GET', ['me'], () => me()],
  ['GET', ['referentiels'], () => referentiels()],
  ['POST', ['articles'], (req) => createArticle(req)],
  ['PUT', ['articles', /^[A-Za-z]\d{2}$/], (req, url, p) => updateArticle(req, p[1].toUpperCase())],
  ['PUT', ['programmes', /^[A-Za-z]\d$/], (req, url, p) => updateProgramme(req, p[1].toUpperCase())],
  ['GET', ['clients'], () => listClients()],
  ['POST', ['clients'], (req) => saveClient(req, null)],
  ['PUT', ['clients', N], (req, url, p) => saveClient(req, Number(p[1]))],
  ['GET', ['utilisateurs'], () => listUtilisateurs()],
  ['POST', ['utilisateurs'], (req) => inviteUtilisateur(req)],
  ['PUT', ['utilisateurs', /^[0-9a-f-]{36}$/i], (req, url, p) => updateUtilisateur(req, p[1])],
  ['DELETE', ['utilisateurs', /^[0-9a-f-]{36}$/i], (req, url, p) => deleteUtilisateur(p[1])],
  ['GET', ['journal'], (req, url) => journal(url)],
  ...atelierRoutes(sql, log),
  ...crmRoutes(sql, log),
]

const match = (pattern, parts) =>
  pattern.length === parts.length && pattern.every((seg, i) => (seg instanceof RegExp ? seg.test(parts[i]) : seg === parts[i]))

export default async (req) => {
  const url = new URL(req.url)
  const parts = url.pathname.replace(/^\/api\/?/, '').split('/').filter(Boolean).map(decodeURIComponent)
  const route = ROUTES.find(([m, pattern]) => m === req.method && match(pattern, parts))
  if (!route) return json({ error: 'Route inconnue.' }, 404)
  try {
    return await route[2](req, url, parts)
  } catch (err) {
    return handleError(err)
  }
}

export const config = { path: ['/api', '/api/*'] }
