// Client minimal Netlify Identity (GoTrue) + appels à l'API de l'espace, sans dépendance.
const ID = '/.netlify/identity'
const KEY = 'lavemoi.session'

const store = {
  get() { try { return JSON.parse(localStorage.getItem(KEY)) } catch { return null } },
  set(s) {
    localStorage.setItem(KEY, JSON.stringify(s))
    document.cookie = `nf_jwt=${encodeURIComponent(s.access_token)}; path=/; secure; samesite=lax`
  },
  clear() {
    localStorage.removeItem(KEY)
    document.cookie = 'nf_jwt=; path=/; secure; samesite=lax; expires=Thu, 01 Jan 1970 00:00:00 GMT'
  },
}

const withExpiry = (t) => ({ ...t, expires_at: Date.now() + (t.expires_in ?? 3600) * 1000 })

async function idFetch(path, opts = {}) {
  const res = await fetch(ID + path, opts)
  const body = await res.json().catch(() => ({}))
  if (!res.ok) {
    const raw = body.error_description || body.msg || body.error || ''
    const fr = {
      'No user found with that email, or password invalid.': 'E-mail ou mot de passe incorrect.',
      'Email not confirmed': "Compte pas encore activé : utilisez le lien reçu par e-mail.",
    }
    throw new Error(fr[raw] || raw || `Erreur ${res.status}`)
  }
  return body
}

const form = (o) => ({ method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(o).toString() })
const jsonReq = (method, o, token) => ({
  method,
  headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  body: JSON.stringify(o),
})

export async function login(email, password) {
  store.set(withExpiry(await idFetch('/token', form({ grant_type: 'password', username: email, password }))))
}

async function refresh() {
  const s = store.get()
  if (!s?.refresh_token) throw new Error('Session expirée')
  try {
    store.set(withExpiry(await idFetch('/token', form({ grant_type: 'refresh_token', refresh_token: s.refresh_token }))))
  } catch (e) { store.clear(); throw e }
}

export async function token() {
  const s = store.get()
  if (!s) return null
  if (Date.now() > s.expires_at - 60_000) await refresh()
  return store.get().access_token
}

export async function logout() {
  const s = store.get()
  if (s) fetch(ID + '/logout', { method: 'POST', headers: { Authorization: `Bearer ${s.access_token}` } }).catch(() => {})
  store.clear()
  location.href = '/espace/'
}

// Liens reçus par e-mail : invitation, mot de passe oublié, confirmation.
export const acceptInvite = async (t, password) => store.set(withExpiry(await idFetch('/verify', jsonReq('POST', { token: t, password, type: 'signup' }))))
export const startRecovery = async (t) => store.set(withExpiry(await idFetch('/verify', jsonReq('POST', { token: t, type: 'recovery' }))))
export const setPassword = async (password) => idFetch('/user', jsonReq('PUT', { password }, await token()))
export const requestRecovery = (email) => idFetch('/recover', jsonReq('POST', { email }))

// Appel à l'API ; renvoie vers la connexion si la session n'est plus valide.
export async function api(path, { method = 'GET', body } = {}) {
  let t
  try { t = await token() } catch { t = null }
  if (!t) { location.href = '/espace/'; throw new Error('Non connecté') }
  const call = (tok) => fetch('/api/' + path, {
    method,
    headers: { Authorization: `Bearer ${tok}`, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  let res = await call(t)
  if (res.status === 401) {
    try { await refresh(); res = await call(store.get().access_token) } catch { location.href = '/espace/'; throw new Error('Session expirée') }
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || `Erreur ${res.status}`)
  return data
}

export const HOME = { admin: '/espace/admin/', esat: '/espace/esat/', client: '/espace/client/' }

// À appeler en tête de chaque page protégée : vérifie le rôle, remplit l'en-tête.
export async function guard(role) {
  const me = await api('me')
  if (me.role !== role && !(me.role === 'admin' && role !== 'client')) {
    location.href = HOME[me.role] ?? '/espace/'
    return new Promise(() => {}) // la page s'arrête là pendant la redirection
  }
  const u = document.querySelector('[data-user]')
  if (u) u.innerHTML = `${esc(me.email)}<br><a href="#" data-logout>Se déconnecter</a>`
  document.querySelector('[data-logout]')?.addEventListener('click', (e) => { e.preventDefault(); logout() })
  return me
}

export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
export const $ = (s, el = document) => el.querySelector(s)
export const fmtDate = (d) => d ? new Date(d).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : ''
