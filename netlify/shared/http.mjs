import { HttpError } from './auth.mjs'

export const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  })

export async function readJson(req) {
  try {
    return await req.json()
  } catch {
    throw new HttpError(400, 'Requête invalide (JSON attendu).')
  }
}

export function handleError(err) {
  if (err instanceof HttpError) return json({ error: err.message }, err.status)
  // Violation de contrainte Postgres (doublon, clé étrangère…), parfois enveloppée par le client SQL.
  const pg = err?.code ? err : err?.cause
  if (pg && typeof pg.code === 'string' && pg.code.startsWith('23')) {
    const msg = pg.code === '23505' ? 'Cette valeur existe déjà.' : 'Donnée incohérente avec une donnée existante.'
    return json({ error: msg }, 409)
  }
  console.error(err)
  return json({ error: 'Erreur serveur.' }, 500)
}

// Nettoyage des champs texte reçus.
export const str = (v, max = 500) => {
  if (v === undefined || v === null) return null
  const s = String(v).trim()
  return s === '' ? null : s.slice(0, max)
}
export const num = (v) => {
  if (v === undefined || v === null || v === '') return null
  const n = Number(String(v).replace(',', '.'))
  if (!Number.isFinite(n)) throw new HttpError(400, `Nombre invalide : ${v}`)
  return n
}
export const bool = (v, dflt = true) => (v === undefined || v === null ? dflt : v === true || v === 'true' || v === 'oui')
