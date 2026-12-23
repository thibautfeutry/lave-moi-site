// Onglet CRM : liste des organisations, synthèse du prévisionnel, fiche détaillée et historique.
export function crmTab({ view, modal, api, esc, $, nb, euros, fmtDate, jourIso, render }) {
  let ficheId = null
  const filtre = { q: '', statut: '', prio: '' }
  const VUE_KEY = 'lavemoi.crmVue'
  let vue = localStorage.getItem(VUE_KEY) === 'kanban' ? 'kanban' : 'liste'
  const PRIX_KEY = 'lavemoi.prixDefaut'
  const prixDefaut = () => Number(localStorage.getItem(PRIX_KEY) ?? 0.3)
  const TYPES = [['appel', 'Appel'], ['email', 'E-mail'], ['rdv', 'Rendez-vous'], ['relance', 'Relance'], ['note', 'Note']]
  const ICONES = { appel: '📞', email: '✉️', rdv: '🤝', relance: '🔔', note: '📝', statut: '➜' }
  const aujourdhui = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Paris' }).format(new Date())
  const ca = (c) => (c.volume_annuel || 0) * (c.prix_unitaire != null ? Number(c.prix_unitaire) : prixDefaut())

  const champs = (statuts, c = {}) => [
    { name: 'nom', label: 'Organisation', value: c.nom, required: true },
    { name: 'statut', label: 'Statut', type: 'select', options: statuts.map((s) => [s.code, s.libelle]), value: c.statut ?? 'identifie' },
    { name: 'priorite', label: 'Priorité (1 = haute)', type: 'select', options: [['', '—'], [1, '1'], [2, '2'], [3, '3']], value: c.priorite },
    { name: 'segment', label: 'Segment', value: c.segment },
    { name: 'ville', label: 'Ville', value: c.ville },
    { name: 'contenants', label: 'Contenants (séparés par des virgules)', value: (c.contenants ?? []).join(', ') },
    { name: 'volume_annuel', label: 'Volume annuel estimé (contenants)', type: 'number', value: c.volume_annuel },
    { name: 'prix_unitaire', label: `Prix € HT / contenant (vide = ${prixDefaut().toLocaleString('fr-FR')} €)`, type: 'number', value: c.prix_unitaire },
    { name: 'prochaine_action', label: 'Prochaine action', value: c.prochaine_action },
    { name: 'prochaine_date', label: 'Date de la prochaine action', type: 'date', value: jourIso(c.prochaine_date) },
    { name: 'telephone', label: 'Téléphone (standard)', value: c.telephone },
    { name: 'site_web', label: 'Site web', value: c.site_web },
    { name: 'adresse', label: 'Adresse', value: c.adresse, wide: true },
    { name: 'effectifs', label: 'Effectifs', value: c.effectifs },
    { name: 'chiffre_affaires', label: "Chiffre d'affaires", value: c.chiffre_affaires },
    { name: 'activite', label: 'Activité', type: 'textarea', value: c.activite },
    { name: 'lien_reemploi', label: 'Lien avec le réemploi', type: 'textarea', value: c.lien_reemploi },
    { name: 'notes', label: 'Notes', type: 'textarea', value: c.notes },
    { name: 'sources', label: 'Sources', type: 'textarea', value: c.sources },
  ]

  // ---------- Import CSV (séparateur ; ou ,) ----------
  function parseCsv(txt) {
    txt = txt.replace(/^\ufeff/, '')
    const sep = (txt.split('\n')[0].match(/;/g) || []).length >= (txt.split('\n')[0].match(/,/g) || []).length ? ';' : ','
    const rows = []; let row = [], cur = '', q = false
    for (let i = 0; i < txt.length; i++) {
      const ch = txt[i]
      if (q) { if (ch === '"' && txt[i + 1] === '"') { cur += '"'; i++ } else if (ch === '"') q = false; else cur += ch }
      else if (ch === '"') q = true
      else if (ch === sep) { row.push(cur); cur = '' }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && txt[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = '' }
      else cur += ch
    }
    if (cur || row.length) { row.push(cur); rows.push(row) }
    const [head, ...data] = rows.filter((r) => r.some((c) => c.trim()))
    return data.map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] ?? '').trim()])))
  }
  // Reconnaît les colonnes du fichier « prospects-lave-moi-import-crm.csv » et des noms simples (nom, ville…).
  function versContact(r, statuts) {
    const g = (...noms) => { for (const n of noms) if (r[n]) return r[n]; return '' }
    const identifie = g('Organisation identifiée')
    const source = g('Nom (fichier source)', 'Nom', 'nom', 'Organisation')
    const nom = identifie && !/^non identifi/i.test(identifie) ? identifie : source
    const colsContenants = ['Grandes bouteilles', 'Petites bouteilles', 'Plateau / vaisselle', 'Ecocup', 'Panier', 'Bocaux']
    const contenants = colsContenants.filter((c) => r[c]).concat(g('contenants') ? g('contenants').split(',') : [])
    const volume = colsContenants.map((c) => Number(String(r[c] ?? '').replace(/\s/g, ''))).find((n) => n > 1) ?? (Number(g('volume_annuel')) || '')
    const libStatut = g('Statut CRM', 'statut')
    const statut = statuts.find((s) => s.libelle.toLowerCase() === libStatut.toLowerCase() || s.code === libStatut)?.code ?? 'identifie'
    const notes = [g('Notes et pistes', 'notes'),
      g('Dirigeant(s) (source publique)') && `Dirigeant(s) : ${g('Dirigeant(s) (source publique)')}`,
      g('Volumes / repères d\'activité') && `Repères : ${g('Volumes / repères d\'activité')}`,
      g('Fiabilité de l\'identification') && `Fiabilité de l'identification : ${g('Fiabilité de l\'identification')}`,
      identifie && nom !== source && `Nom dans le fichier source : ${source}`].filter(Boolean).join('\n')
    return {
      nom, statut, contenants, volume_annuel: volume, priorite: g('Priorité (1-3)', 'priorite'),
      segment: g('Segment', 'segment'), activite: g('Activité', 'activite'), ville: g('Ville', 'ville'), adresse: g('Adresse', 'adresse'),
      site_web: g('Site web', 'site_web'), telephone: g('Téléphone (standard public)', 'telephone'), effectifs: g('Effectifs', 'effectifs'),
      chiffre_affaires: g("Chiffre d'affaires", 'chiffre_affaires'), lien_reemploi: g('Lien avec le réemploi / la consigne', 'lien_reemploi'),
      sources: g('Sources', 'sources'), notes,
    }
  }

  async function liste() {
    const { statuts, contacts } = await api('crm')
    const lib = Object.fromEntries(statuts.map((s) => [s.code, s]))
    // Synthèse du prévisionnel par statut (hors perdus)
    const lignes = statuts.map((s) => {
      const cs = contacts.filter((c) => c.statut === s.code)
      const vol = cs.reduce((t, c) => t + (c.volume_annuel || 0), 0), eur = cs.reduce((t, c) => t + ca(c), 0)
      return { s, n: cs.length, vol, eur, volP: vol * s.probabilite, eurP: eur * s.probabilite }
    }).filter((l) => l.n)
    const T = lignes.reduce((t, l) => ({ n: t.n + l.n, vol: t.vol + l.vol, eur: t.eur + l.eur, volP: t.volP + l.volP, eurP: t.eurP + l.eurP }), { n: 0, vol: 0, eur: 0, volP: 0, eurP: 0 })
    const actifs = contacts.filter((c) => c.statut === 'client')
    const auj = aujourdhui()
    const aRelancer = contacts.filter((c) => c.prochaine_date && jourIso(c.prochaine_date) <= auj && !['perdu', 'client'].includes(c.statut))

    const q = filtre.q.toLowerCase()
    const visibles = contacts.filter((c) => (!q || [c.nom, c.ville, c.segment, c.activite].join(' ').toLowerCase().includes(q))
      && (!filtre.statut || c.statut === filtre.statut) && (!filtre.prio || String(c.priorite) === filtre.prio))

    const listeHtml = () => `<table><thead><tr><th>Organisation</th><th class="opt">Ville</th><th>Statut</th><th>Prio</th><th class="opt">Volume / an</th><th>Prochaine action</th><th class="opt">Dernière action</th></tr></thead><tbody>
      ${visibles.map((c) => {
        const retard = c.prochaine_date && jourIso(c.prochaine_date) <= auj && !['perdu', 'client'].includes(c.statut)
        return `<tr class="clic" data-id="${c.id}"><td><b>${esc(c.nom)}</b><br><small class="muted">${esc(c.segment)}</small></td><td class="opt">${esc(c.ville)}</td>
        <td><span class="badge">${esc(lib[c.statut]?.libelle)}</span></td><td>${c.priorite ?? ''}</td><td class="opt">${nb(c.volume_annuel)}</td>
        <td class="${retard ? 'retard' : ''}">${c.prochaine_date ? new Date(jourIso(c.prochaine_date) + 'T12:00').toLocaleDateString('fr-FR') + ' · ' : ''}${esc(c.prochaine_action)}</td>
        <td class="opt muted">${c.derniere_action ? fmtDate(c.derniere_action) : ''}</td></tr>`
      }).join('') || '<tr><td colspan="7" class="muted">Aucune fiche. Importez le fichier de prospects ou créez une fiche.</td></tr>'}
      </tbody></table>`
    // Vue Kanban : une colonne par statut, cartes déplaçables d'une colonne à l'autre.
    const kanban = () => `<div class="kanban">${statuts.map((s) => {
      const cs = visibles.filter((c) => c.statut === s.code)
      const volP = cs.reduce((t, c) => t + (c.volume_annuel || 0), 0) * s.probabilite
      return `<div class="kcol" data-statut="${s.code}"><div class="khead"><b>${esc(s.libelle)}</b><span>${cs.length}</span>
        <small>${nb(Math.round(volP))} cont./an pondérés · ${Math.round(s.probabilite * 100)} %</small></div>
        <div class="kcards">${cs.map((c) => {
          const retard = c.prochaine_date && jourIso(c.prochaine_date) <= auj && !['perdu', 'client'].includes(c.statut)
          return `<div class="kcard" draggable="true" data-id="${c.id}">
            <div class="kt"><b>${esc(c.nom)}</b>${c.priorite ? `<span class="prio p${c.priorite}">P${c.priorite}</span>` : ''}</div>
            ${c.ville || c.segment ? `<small class="muted">${esc([c.ville, c.segment].filter(Boolean).join(' · '))}</small>` : ''}
            ${c.volume_annuel ? `<div class="kv">${nb(c.volume_annuel)} cont./an · ${euros(ca(c))}</div>` : ''}
            ${c.prochaine_action || c.prochaine_date ? `<div class="ka ${retard ? 'retard' : ''}">${c.prochaine_date ? new Date(jourIso(c.prochaine_date) + 'T12:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) + ' · ' : ''}${esc(c.prochaine_action)}</div>` : ''}
          </div>`
        }).join('')}</div></div>`
    }).join('')}</div>`

    view.innerHTML = `<div class="toolbar"><h2>CRM</h2><div style="display:flex;gap:8px;flex-wrap:wrap">
        <label class="btn sec" style="margin:0">Importer un CSV<input type="file" id="csv" accept=".csv,text/csv" hidden></label>
        <button class="btn" id="add">+ Nouvelle fiche</button></div></div>
      <div class="msg hidden" id="import-msg"></div>
      <div class="kpis">
        <div class="kpi"><b>${nb(Math.round(T.volP))}</b><span>contenants / an, prévisionnel pondéré</span></div>
        <div class="kpi"><b>${euros(T.eurP)}</b><span>CA annuel pondéré</span></div>
        <div class="kpi"><b>${euros(actifs.reduce((t, c) => t + ca(c), 0))}</b><span>CA annuel clients actifs (${actifs.length})</span></div>
        <div class="kpi"><b class="${aRelancer.length ? 'retard' : ''}">${aRelancer.length}</b><span>actions à faire aujourd'hui ou en retard</span></div>
      </div>
      <details style="margin-bottom:16px"><summary><b>Prévisionnel par statut</b> · prix par défaut
          <input id="prix" type="number" step="0.01" min="0" value="${prixDefaut()}" style="width:90px;padding:4px 8px"> € / contenant</summary>
        <table style="margin-top:8px"><thead><tr><th>Statut</th><th>Fiches</th><th>Volume / an</th><th>CA / an</th><th>Probabilité</th><th>Volume pondéré</th><th>CA pondéré</th></tr></thead><tbody>
        ${lignes.map((l) => `<tr><td>${esc(l.s.libelle)}</td><td>${l.n}</td><td>${nb(l.vol)}</td><td>${euros(l.eur)}</td><td>${Math.round(l.s.probabilite * 100)} %</td><td>${nb(Math.round(l.volP))}</td><td>${euros(l.eurP)}</td></tr>`).join('')}
        <tr><td><b>Total</b></td><td><b>${T.n}</b></td><td><b>${nb(T.vol)}</b></td><td><b>${euros(T.eur)}</b></td><td></td><td><b>${nb(Math.round(T.volP))}</b></td><td><b>${euros(T.eurP)}</b></td></tr>
        </tbody></table></details>
      <div class="filtres"><input id="q" placeholder="Rechercher…" value="${esc(filtre.q)}">
        <select id="fs"><option value="">Tous les statuts</option>${statuts.map((s) => `<option value="${s.code}" ${filtre.statut === s.code ? 'selected' : ''}>${esc(s.libelle)}</option>`).join('')}</select>
        <select id="fp"><option value="">Toutes priorités</option>${[1, 2, 3].map((p) => `<option ${filtre.prio === String(p) ? 'selected' : ''}>${p}</option>`).join('')}</select>
        <span class="muted" style="align-self:center">${visibles.length} fiche(s)</span>
        <div class="bascule" style="margin-left:auto"><button data-vue="liste" class="${vue === 'liste' ? 'on' : ''}">☰ Liste</button><button data-vue="kanban" class="${vue === 'kanban' ? 'on' : ''}">▥ Kanban</button></div></div>
      ${vue === 'kanban' ? kanban() : listeHtml()}`

    const refiltre = () => { filtre.q = $('#q').value; filtre.statut = $('#fs').value; filtre.prio = $('#fp').value; render().then(() => { const i = $('#q'); i.focus(); i.setSelectionRange(i.value.length, i.value.length) }) }
    let t; $('#q').oninput = () => { clearTimeout(t); t = setTimeout(refiltre, 300) }
    $('#fs').onchange = refiltre; $('#fp').onchange = refiltre
    $('#prix').onchange = () => { localStorage.setItem(PRIX_KEY, String(Number($('#prix').value) || 0)); render() }
    $('#prix').onclick = (e) => e.stopPropagation()
    $('#add').onclick = () => modal('Nouvelle fiche', champs(statuts), (d) => api('crm/contacts', { method: 'POST', body: d }))
    view.querySelectorAll('tr[data-id], .kcard').forEach((el) => (el.onclick = () => { ficheId = Number(el.dataset.id); render() }))
    view.querySelectorAll('[data-vue]').forEach((b) => (b.onclick = () => { vue = b.dataset.vue; localStorage.setItem(VUE_KEY, vue); render() }))
    // Glisser-déposer : changement de statut historisé côté serveur.
    let glisse = null
    view.querySelectorAll('.kcard').forEach((el) => {
      el.ondragstart = (e) => { glisse = el; el.classList.add('drag'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', el.dataset.id) }
      el.ondragend = () => { el.classList.remove('drag'); view.querySelectorAll('.kcol.over').forEach((c) => c.classList.remove('over')) }
    })
    view.querySelectorAll('.kcol').forEach((col) => {
      col.ondragover = (e) => { if (!glisse) return; e.preventDefault(); col.classList.add('over') }
      col.ondragleave = (e) => { if (!col.contains(e.relatedTarget)) col.classList.remove('over') }
      col.ondrop = async (e) => {
        e.preventDefault(); col.classList.remove('over')
        const el = glisse; glisse = null
        if (!el || el.closest('.kcol') === col) return
        col.querySelector('.kcards').prepend(el)
        try { await api(`crm/contacts/${el.dataset.id}/statut`, { method: 'PUT', body: { statut: col.dataset.statut } }) }
        finally { await render() }
      }
    })
    $('#csv').onchange = async (e) => {
      const f = e.target.files[0]; if (!f) return
      const msg = $('#import-msg')
      try {
        const rows = parseCsv(await f.text()).map((r) => versContact(r, statuts)).filter((r) => r.nom)
        if (!rows.length) throw new Error('Aucune ligne exploitable dans ce fichier.')
        if (!confirm(`Importer ${rows.length} organisation(s) ? Celles qui existent déjà seront ignorées.`)) return
        const res = await api('crm/import', { method: 'POST', body: { rows } })
        await render()
        const m = $('#import-msg')
        m.className = 'msg ' + (res.erreurs.length ? 'err' : 'ok')
        m.innerHTML = `${res.crees} fiche(s) créée(s), ${res.ignores.length} déjà présente(s).${res.erreurs.length ? '<br>' + res.erreurs.map(esc).join('<br>') : ''}`
      } catch (x) { msg.className = 'msg err'; msg.textContent = x.message }
    }
  }

  async function fiche() {
    const [{ statuts }, c] = await Promise.all([api('crm'), api('crm/contacts/' + ficheId)])
    const s = statuts.find((x) => x.code === c.statut)
    const ligne = (label, v) => (v ? `<div><label>${esc(label)}</label><div style="white-space:pre-line">${v}</div></div>` : '')
    const now = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16)
    view.innerHTML = `<div class="toolbar"><button class="btn sec small" id="retour">← Toutes les fiches</button>
        <div style="display:flex;gap:8px"><button class="btn sec small" id="edit">Modifier la fiche</button><button class="btn danger small" id="del">Supprimer</button></div></div>
      <h2>${esc(c.nom)} <span class="badge">${esc(s?.libelle)}</span> ${c.priorite ? `<span class="badge">Priorité ${c.priorite}</span>` : ''}</h2>
      <div class="kpis"><div class="kpi"><b>${nb(c.volume_annuel) || '–'}</b><span>contenants / an estimés</span></div>
        <div class="kpi"><b>${euros(ca(c))}</b><span>CA annuel estimé${c.prix_unitaire == null ? ' (prix par défaut)' : ''}</span></div>
        <div class="kpi"><b>${c.prochaine_date ? new Date(jourIso(c.prochaine_date) + 'T12:00').toLocaleDateString('fr-FR') : '–'}</b><span>${esc(c.prochaine_action) || 'prochaine action'}</span></div></div>
      <div class="row">${ligne('Segment', esc(c.segment))}${ligne('Ville', esc(c.ville))}${ligne('Adresse', esc(c.adresse))}
        ${ligne('Téléphone', esc(c.telephone))}${ligne('Site web', c.site_web ? `<a href="${esc(/^https?:/.test(c.site_web) ? c.site_web : 'https://' + c.site_web)}" target="_blank" rel="noopener">${esc(c.site_web)}</a>` : '')}
        ${ligne('Contenants', esc(c.contenants.join(', ')))}${ligne('Effectifs', esc(c.effectifs))}${ligne("Chiffre d'affaires", esc(c.chiffre_affaires))}</div>
      <div class="row">${ligne('Activité', esc(c.activite))}${ligne('Lien avec le réemploi', esc(c.lien_reemploi))}</div>
      ${ligne('Notes', esc(c.notes))}
      ${c.sources ? `<details style="margin-top:10px"><summary class="muted">Sources</summary><p style="word-break:break-all;font-size:.85rem">${esc(c.sources)}</p></details>` : ''}

      <div class="toolbar" style="margin-top:24px"><h3>Interlocuteurs</h3><button class="btn sec small" id="add-p">+ Interlocuteur</button></div>
      <table><tbody>${c.personnes.map((p) => `<tr><td><b>${esc(p.nom)}</b><br><small class="muted">${esc(p.fonction)}</small></td>
        <td>${p.email ? `<a href="mailto:${esc(p.email)}">${esc(p.email)}</a>` : ''}</td><td>${esc(p.telephone)}</td>
        <td><button class="btn sec small" data-p="${p.id}">Modifier</button></td></tr>`).join('') || '<tr><td class="muted">Aucun interlocuteur.</td></tr>'}</tbody></table>

      <h3 style="margin-top:24px">Historique</h3>
      <form id="f-action" class="card" style="background:var(--gris)"><div class="row">
        <div><label for="a-type">Type</label><select id="a-type">${TYPES.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></div>
        <div><label for="a-date">Date et heure</label><input id="a-date" type="datetime-local" value="${now}"></div></div>
        <label for="a-desc">Ce qui a été fait ou dit</label><textarea id="a-desc" required></textarea>
        <div class="msg err hidden" id="a-err"></div>
        <div class="actions"><button class="btn">Ajouter à l'historique</button></div></form>
      <ul class="timeline">${c.actions.map((a) => `<li><div class="meta">${ICONES[a.type] ?? ''} ${esc(TYPES.find((t) => t[0] === a.type)?.[1] ?? 'Changement de statut')} · ${fmtDate(a.date_action)} · ${esc(a.user_email)}
          ${a.type !== 'statut' ? `<a href="#" data-del-a="${a.id}" class="muted" style="float:right">supprimer</a>` : ''}</div>
        <div style="white-space:pre-line">${esc(a.description)}</div></li>`).join('')}</ul>`

    $('#retour').onclick = () => { ficheId = null; render() }
    $('#edit').onclick = () => modal(c.nom, champs(statuts, c), (d) => api('crm/contacts/' + c.id, { method: 'PUT', body: d }))
    $('#del').onclick = async () => {
      if (!confirm(`Supprimer définitivement la fiche ${c.nom} et tout son historique ?`)) return
      await api('crm/contacts/' + c.id, { method: 'DELETE' }); ficheId = null; render()
    }
    const pForm = (p = {}) => [
      { name: 'nom', label: 'Nom', value: p.nom, required: true }, { name: 'fonction', label: 'Fonction', value: p.fonction },
      { name: 'email', label: 'E-mail', type: 'email', value: p.email }, { name: 'telephone', label: 'Téléphone', value: p.telephone }]
    $('#add-p').onclick = () => modal('Nouvel interlocuteur', pForm(), (d) => api(`crm/contacts/${c.id}/personnes`, { method: 'POST', body: d }))
    view.querySelectorAll('[data-p]').forEach((b) => (b.onclick = () => {
      const p = c.personnes.find((x) => String(x.id) === b.dataset.p)
      modal(p.nom, pForm(p), (d) => api('crm/personnes/' + p.id, { method: 'PUT', body: d }), { onDelete: () => api('crm/personnes/' + p.id, { method: 'DELETE' }) })
    }))
    $('#f-action').onsubmit = async (e) => {
      e.preventDefault()
      try {
        await api(`crm/contacts/${c.id}/actions`, { method: 'POST', body: { type: $('#a-type').value, date_action: new Date($('#a-date').value).toISOString(), description: $('#a-desc').value } })
        render()
      } catch (x) { $('#a-err').textContent = x.message; $('#a-err').classList.remove('hidden') }
    }
    view.querySelectorAll('[data-del-a]').forEach((a) => (a.onclick = async (e) => {
      e.preventDefault(); if (!confirm('Supprimer cette ligne de l\'historique ?')) return
      await api('crm/actions/' + a.dataset.delA, { method: 'DELETE' }); render()
    }))
  }

  return () => (ficheId ? fiche() : liste())
}
