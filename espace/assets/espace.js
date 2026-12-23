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

export const jourIso = (d) => String(d ?? '').slice(0, 10)
export const fmtJour = (d, opts = { weekday: 'long', day: 'numeric', month: 'long' }) =>
  d ? new Date(jourIso(d) + 'T12:00:00').toLocaleDateString('fr-FR', opts) : ''
export const nb = (v) => (v === null || v === undefined || v === '' ? '' : Number(v).toLocaleString('fr-FR'))
export const euros = (v) => Number(v || 0).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 })

// ---------- Fenêtre de saisie générique ----------
// fields : [{ name, label, type, options:[[valeur, libellé]], value, required, help, readonly, wide }]
// types : text | number | email | date | datetime-local | textarea | select | checkbox | multi | stepper | info
export function modal(titre, fields, onSave, { onDelete, okLabel = 'Enregistrer', datalists = {} } = {}) {
  let dlg = document.getElementById('lm-dlg')
  if (!dlg) {
    dlg = document.createElement('dialog'); dlg.id = 'lm-dlg'
    dlg.innerHTML = `<form method="dialog"><h2></h2><div class="lm-body"></div><div class="msg err hidden lm-err"></div>
      <div class="actions"><button type="button" class="btn danger lm-del hidden" style="margin-right:auto">Supprimer</button>
      <button class="btn sec" value="cancel" formnovalidate>Annuler</button><button class="btn lm-ok" value="ok"></button></div></form>`
    document.body.appendChild(dlg)
  }
  const form = dlg.querySelector('form'), errEl = dlg.querySelector('.lm-err')
  dlg.querySelector('h2').textContent = titre
  dlg.querySelector('.lm-ok').textContent = okLabel
  const lists = Object.entries(datalists).map(([id, vals]) => `<datalist id="${id}">${vals.map((v) => `<option value="${esc(v)}">`).join('')}</datalist>`).join('')
  dlg.querySelector('.lm-body').innerHTML = lists + `<div class="row">${fields.map((f) => {
    const id = 'f_' + f.name, v = f.value ?? ''
    const wide = f.wide || ['textarea', 'multi', 'stepper', 'info'].includes(f.type) ? ' style="grid-column:1/-1"' : ''
    let input
    if (f.type === 'info') return `<div${wide}><p class="muted" style="margin:10px 0 0">${f.html}</p></div>`
    if (f.type === 'textarea') input = `<textarea id="${id}" name="${f.name}">${esc(v)}</textarea>`
    else if (f.type === 'select') input = `<select id="${id}" name="${f.name}" ${f.required ? 'required' : ''}>${f.options.map(([ov, ol]) => `<option value="${esc(ov)}" ${String(ov) === String(v) ? 'selected' : ''}>${esc(ol)}</option>`).join('')}</select>`
    else if (f.type === 'checkbox') input = `<input id="${id}" name="${f.name}" type="checkbox" style="width:auto" ${v ? 'checked' : ''}>`
    else if (f.type === 'multi') input = `<div class="multi" id="${id}">${f.options.map(([ov, ol]) => `<label><input type="checkbox" name="${f.name}" value="${esc(ov)}" ${(v || []).map(String).includes(String(ov)) ? 'checked' : ''}>${esc(ol)}</label>`).join('') || '<span class="muted">Aucun choix disponible</span>'}</div>`
    else if (f.type === 'stepper') input = `<div class="stepper"><button type="button" data-step="-1" data-for="${id}">−</button><input id="${id}" name="${f.name}" class="big-num" type="number" inputmode="numeric" min="0" step="1" value="${esc(v)}" ${f.required ? 'required' : ''}><button type="button" data-step="1" data-for="${id}">+</button></div>`
    else input = `<input id="${id}" name="${f.name}" type="${f.type || 'text'}" ${f.type === 'number' ? 'step="any"' : ''} ${f.list ? `list="${f.list}"` : ''} value="${esc(v)}" ${f.required ? 'required' : ''} ${f.readonly ? 'readonly' : ''}>`
    return `<div${wide}><label for="${id}">${esc(f.label)}</label>${input}${f.help ? `<small class="muted">${esc(f.help)}</small>` : ''}</div>`
  }).join('')}</div>`
  dlg.querySelectorAll('[data-step]').forEach((b) => (b.onclick = () => {
    const inp = document.getElementById(b.dataset.for); inp.value = Math.max(0, (Number(inp.value) || 0) + Number(b.dataset.step))
  }))
  errEl.classList.add('hidden')
  const del = dlg.querySelector('.lm-del')
  del.classList.toggle('hidden', !onDelete)
  del.onclick = async () => {
    if (!confirm('Confirmer la suppression ?')) return
    try { await onDelete(); dlg.close() } catch (x) { errEl.textContent = x.message; errEl.classList.remove('hidden') }
  }
  form.onsubmit = async (e) => {
    if (e.submitter?.value !== 'ok') return
    e.preventDefault()
    const data = {}
    fields.filter((f) => f.type !== 'info').forEach((f) => {
      if (f.type === 'multi') data[f.name] = [...form.querySelectorAll(`input[name="${f.name}"]:checked`)].map((i) => i.value)
      else if (f.type === 'checkbox') data[f.name] = form.elements[f.name].checked
      else data[f.name] = form.elements[f.name].value
    })
    const ok = dlg.querySelector('.lm-ok'); ok.disabled = true
    try { await onSave(data); dlg.close() } catch (x) { errEl.textContent = x.message; errEl.classList.remove('hidden') } finally { ok.disabled = false }
  }
  dlg.showModal()
  return dlg
}
