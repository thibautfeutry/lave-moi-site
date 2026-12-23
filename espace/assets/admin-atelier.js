// Onglets admin de l'atelier : planning, production, expéditions et stock, check-lists.
export function atelierTabs({ view, modal, api, esc, $, nb, jourIso, fmtJour, fmtDate, render }) {
  const ajouterJours = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10) }
  const lundi = (iso) => { const d = new Date(iso + 'T12:00:00'); const j = (d.getDay() + 6) % 7; d.setDate(d.getDate() - j); return d.toISOString().slice(0, 10) }
  const aujourdhui = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Paris' }).format(new Date())
  let semaine = lundi(aujourdhui())
  let periode = { from: aujourdhui().slice(0, 8) + '01', to: aujourdhui() }
  const STATUTS = [['prevu', 'Prévu'], ['fait', 'Fait'], ['annule', 'Annulé']]

  function csv(nom, lignes) {
    const txt = lignes.map((l) => l.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(';')).join('\n')
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob(['\ufeff' + txt], { type: 'text/csv;charset=utf-8' }))
    a.download = nom; a.click()
  }

  // Fiche d'une journée, dans un nouvel onglet, prête à imprimer ou à enregistrer en PDF.
  function ficheChecklist(v) {
    const cats = []
    for (const i of v.items || []) { let c = cats.find((x) => x.nom === i.categorie); if (!c) cats.push((c = { nom: i.categorie, items: [] })); c.items.push(i) }
    const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Check-list du ${esc(fmtJour(v.jour))} ${jourIso(v.jour).slice(0, 4)}</title>
      <style>body{font-family:system-ui,sans-serif;color:#1f2d33;max-width:900px;margin:24px auto;padding:0 20px;font-size:13px}
      h1{font-size:20px;margin:0 0 4px}.meta{display:grid;grid-template-columns:repeat(2,1fr);gap:4px 24px;margin:12px 0 18px;padding:10px 14px;background:#eff4f0;border-radius:8px}
      table{width:100%;border-collapse:collapse;margin-bottom:14px}th{background:#4e8da3;color:#fff;text-align:left;padding:6px 8px;font-size:13px}
      td{border-bottom:1px solid #dde5e1;padding:5px 8px;vertical-align:top}td.ok{width:60px;text-align:center;color:#3f8a63;font-weight:700}
      .val{color:#5f7178}button{margin:8px 0 16px;padding:8px 16px;font-size:14px;cursor:pointer}@media print{button{display:none}body{margin:0}}</style></head><body>
      <button onclick="print()">Imprimer / enregistrer en PDF</button>
      <h1>Check-list de début de production · Lave-moi !</h1>
      <div class="meta"><div><b>Jour :</b> ${esc(fmtJour(v.jour))} ${jourIso(v.jour).slice(0, 4)}</div><div><b>Validée le :</b> ${esc(fmtDate(v.valide_le))}</div>
      <div><b>Moniteur :</b> ${esc(v.moniteur ?? '')}</div><div><b>Compte :</b> ${esc(v.valide_par ?? '')}</div>
      <div style="grid-column:1/-1"><b>Remarque :</b> ${esc(v.remarque ?? '—')}</div></div>
      ${cats.map((c, n) => `<table><thead><tr><th colspan="2">${n + 1}. ${esc(c.nom)}</th></tr></thead><tbody>
        ${c.items.map((i) => `<tr><td>${esc(i.libelle)}${i.valeur ? `<div class="val">${esc(i.valeur_label)} : <b>${esc(i.valeur)}</b></div>` : ''}</td><td class="ok">${i.ok ? '✓' : '✗'}</td></tr>`).join('')}
        </tbody></table>`).join('')}
      </body></html>`
    const w = window.open(URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' })), '_blank')
    if (!w) alert("Autorisez l'ouverture de fenêtres pour afficher la fiche.")
  }

  function lotForm(ref, clients, l = {}) {
    const art = ref.articles.filter((a) => a.actif || a.code === l.article_code)
    const f = [
      { name: 'date_lot', label: 'Date', type: 'date', value: jourIso(l.date_lot), required: true },
      l.id ? { name: 'info', type: 'info', html: `Lot <b>${esc(l.numero)}</b> · ${esc(l.article_code)} ${esc(l.article_libelle)}` }
        : { name: 'article_code', label: 'Contenant', type: 'select', options: art.map((a) => [a.code, `${a.code} · ${a.libelle}`]), required: true },
      { name: 'qte_prevue', label: 'Quantité prévue', type: 'number', value: l.qte_prevue },
      { name: 'produit_contenu', label: 'Produit contenu', type: 'select', options: [['', '—'], ...ref.produits.map((p) => [p, p])], value: l.produit_contenu },
      { name: 'programme_code', label: 'Programme (vide = celui de l\'article)', type: 'select', options: [['', '—'], ...ref.programmes.map((p) => [p.code, p.nom])], value: l.programme_code },
      { name: 'client_ids', label: 'Clients concernés', type: 'multi', options: clients.filter((c) => c.actif).map((c) => [c.id, c.nom]), value: l.client_ids ?? [] },
    ]
    if (l.id) f.push(
      { name: 'statut', label: 'Statut', type: 'select', options: STATUTS, value: l.statut },
      { name: 'qte_realisee', label: 'Quantité lavée', type: 'number', value: l.qte_realisee },
      { name: 'nb_rebuts', label: 'Rebuts', type: 'number', value: l.nb_rebuts },
      { name: 'nb_preleves', label: 'Prélevés', type: 'number', value: l.nb_preleves },
      { name: 'moniteur', label: 'Moniteur', value: l.moniteur },
    )
    f.push({ name: 'commentaire', label: 'Commentaire', type: 'textarea', value: l.commentaire })
    return f
  }

  return {
    async planning() {
      const fin = ajouterJours(semaine, 5)
      const [ref, clients, lots, hist] = await Promise.all([api('referentiels'), api('clients'), api(`lots?from=${semaine}&to=${fin}`), api('planning/historique')])
      const nonVus = hist.lignes.filter((h) => !h.vu)
      const ligneHist = (h) => `<tr><td>${fmtDate(h.quand)}</td><td><span class="badge ${esc(h.role)}">${h.role === 'esat' ? 'Atelier' : 'Lave-moi'}</span></td>
        <td>${esc(h.detail)}${h.motif ? `<br><small class="muted">Motif : ${esc(h.motif)}</small>` : ''}</td><td class="opt muted">${esc(h.par)}</td></tr>`
      const jours = [0, 1, 2, 3, 4, 5].map((i) => ajouterJours(semaine, i))
      const auj = aujourdhui()
      view.innerHTML = `<div class="toolbar"><h2>Planning de production</h2>
          <div style="display:flex;gap:8px;align-items:center"><button class="btn sec small" id="prev">‹</button>
          <b>Semaine du ${fmtJour(semaine, { day: 'numeric', month: 'long' })}</b>
          <button class="btn sec small" id="next">›</button><button class="btn sec small" id="now">Cette semaine</button></div></div>
        ${nonVus.length ? `<div class="alerte-atelier"><b>⚠ ${nonVus.length} modification(s) faite(s) par l'atelier depuis votre dernière consultation</b>
          <ul>${nonVus.slice(0, 8).map((h) => `<li>${fmtDate(h.quand)} · ${esc(h.detail)}${h.motif ? ` · <i>${esc(h.motif)}</i>` : ''}</li>`).join('')}</ul>
          ${nonVus.length > 8 ? `<p class="muted">… et ${nonVus.length - 8} autre(s), voir l'historique ci-dessous.</p>` : ''}
          <button class="btn small" id="vu">J'ai pris connaissance</button></div>` : ''}
        <p class="muted">Un lot = un jour et un type de contenant. Cliquez sur « + » pour planifier, sur un lot pour le modifier.</p>
        <div class="semaine">${jours.map((j) => `<div class="jour ${j === auj ? 'today' : ''}"><h4>${fmtJour(j, { weekday: 'short', day: 'numeric', month: 'short' })}
            <button class="btn small" data-add="${j}">+</button></h4>
          ${lots.filter((l) => jourIso(l.date_lot) === j).map((l) => `<button class="chip ${l.statut}" data-lot="${l.id}"><b>${esc(l.article_code)}</b>
            ${l.statut === 'fait' ? `${nb(l.qte_realisee)} lavés${l.qte_prevue != null ? ` / ${nb(l.qte_prevue)} prévus` : ''}` : `${l.qte_prevue != null ? nb(l.qte_prevue) : '?'} prévus`}
            ${l.report_atelier ? `<span class="report" title="${esc(l.report_atelier)}">↷ décalé par l'atelier</span>` : ''}</button>`).join('')}
        </div>`).join('')}</div>
        <details style="margin-top:24px" ${nonVus.length ? 'open' : ''}><summary><b>Historique des modifications du planning</b> (${hist.lignes.length})</summary>
          <table style="margin-top:8px"><thead><tr><th>Quand</th><th>Par</th><th>Modification</th><th class="opt">Compte</th></tr></thead><tbody>
          ${hist.lignes.map(ligneHist).join('') || '<tr><td colspan="4" class="muted">Aucune modification enregistrée.</td></tr>'}
          </tbody></table></details>`
      if ($('#vu')) $('#vu').onclick = async () => { await api('planning/historique/vu', { method: 'POST' }); render() }
      $('#prev').onclick = () => { semaine = ajouterJours(semaine, -7); render() }
      $('#next').onclick = () => { semaine = ajouterJours(semaine, 7); render() }
      $('#now').onclick = () => { semaine = lundi(auj); render() }
      view.querySelectorAll('[data-add]').forEach((b) => (b.onclick = () =>
        modal('Planifier un lot', lotForm(ref, clients, { date_lot: b.dataset.add }), (d) => api('lots', { method: 'POST', body: d }))))
      view.querySelectorAll('[data-lot]').forEach((b) => (b.onclick = () => {
        const l = lots.find((x) => String(x.id) === b.dataset.lot)
        modal(`Lot ${l.numero}`, lotForm(ref, clients, l), (d) => api('lots/' + l.id, { method: 'PUT', body: d }),
          { onDelete: l.statut === 'fait' ? null : () => api('lots/' + l.id, { method: 'DELETE' }) })
      }))
    },

    async production() {
      const lots = await api(`lots?from=${periode.from}&to=${periode.to}`)
      const faits = lots.filter((l) => l.statut === 'fait')
      const tot = faits.reduce((t, l) => ({ lave: t.lave + l.qte_realisee, reb: t.reb + l.nb_rebuts, prel: t.prel + l.nb_preleves }), { lave: 0, reb: 0, prel: 0 })
      const prevus = lots.filter((l) => l.statut !== 'annule').reduce((t, l) => t + (l.qte_prevue || 0), 0)
      const pct = (a, b) => (b ? (100 * a / b).toLocaleString('fr-FR', { maximumFractionDigits: 1 }) + ' %' : '–')
      view.innerHTML = `<div class="toolbar"><h2>Production</h2><div class="filtres" style="margin:0">
          <input type="date" id="from" value="${periode.from}"><input type="date" id="to" value="${periode.to}">
          <button class="btn sec small" id="csv">Exporter (CSV)</button></div></div>
        <div class="kpis"><div class="kpi"><b>${nb(tot.lave)}</b><span>contenants lavés</span></div>
          <div class="kpi"><b>${pct(tot.lave, prevus)}</b><span>du prévu (${nb(prevus)})</span></div>
          <div class="kpi"><b>${pct(tot.reb, tot.lave)}</b><span>taux de rebut (${nb(tot.reb)})</span></div>
          <div class="kpi"><b>${nb(faits.length)}</b><span>lots réalisés</span></div></div>
        <table><thead><tr><th>Date</th><th>Lot</th><th>Contenant</th><th>Prévu</th><th>Lavé</th><th>Rebuts</th><th class="opt">Prélevés</th><th class="opt">Moniteur</th><th>Statut</th></tr></thead><tbody>
        ${lots.map((l) => `<tr><td>${fmtJour(l.date_lot, { day: '2-digit', month: '2-digit' })}</td><td>${esc(l.numero)}</td><td>${esc(l.article_code)} ${esc(l.article_libelle)}</td>
          <td>${nb(l.qte_prevue)}</td><td>${nb(l.qte_realisee)}</td><td>${l.statut === 'fait' ? nb(l.nb_rebuts) : ''}</td><td class="opt">${l.statut === 'fait' ? nb(l.nb_preleves) : ''}</td>
          <td class="opt">${esc(l.moniteur)}</td><td>${esc(STATUTS.find((s) => s[0] === l.statut)?.[1])}</td></tr>`).join('') || '<tr><td colspan="9" class="muted">Aucun lot sur la période.</td></tr>'}
        </tbody></table>`
      const maj = () => { periode = { from: $('#from').value, to: $('#to').value }; render() }
      $('#from').onchange = maj; $('#to').onchange = maj
      $('#csv').onclick = () => csv(`production_${periode.from}_${periode.to}.csv`, [
        ['Date', 'Numéro de lot', 'Contenant', 'Libellé', 'Produit contenu', 'Programme', 'Prévu', 'Lavé', 'Rebuts', 'Prélevés', 'Moniteur', 'Statut', 'Commentaire'],
        ...lots.map((l) => [jourIso(l.date_lot), l.numero, l.article_code, l.article_libelle, l.produit_contenu, l.programme_code, l.qte_prevue, l.qte_realisee, l.nb_rebuts, l.nb_preleves, l.moniteur, l.statut, l.commentaire]),
      ])
    },

    async expeditions() {
      const [stock, exps, clients, ref] = await Promise.all([api('stock'), api('expeditions'), api('clients'), api('referentiels')])
      view.innerHTML = `<h2>Stock de contenants lavés</h2>
        <p class="muted">Stock commun par type de contenant : lavés − rebuts − prélevés − expédiés.</p>
        <table><thead><tr><th>Contenant</th><th>Lavés nets</th><th>Expédiés</th><th>Disponibles</th></tr></thead><tbody>
        ${stock.map((s) => `<tr><td><b>${esc(s.article_code)}</b> ${esc(s.libelle)}</td><td>${nb(s.lave_net)}</td><td>${nb(s.expedie)}</td>
          <td class="${Number(s.disponible) < 0 ? 'neg' : ''}"><b>${nb(s.disponible)}</b></td></tr>`).join('')}</tbody></table>
        <div class="toolbar" style="margin-top:28px"><h2>Expéditions</h2><div style="display:flex;gap:8px"><button class="btn sec small" id="csv">Exporter (CSV)</button><button class="btn" id="add">+ Expédition</button></div></div>
        <table><thead><tr><th>Date</th><th>Client</th><th>Contenant</th><th>Quantité</th><th class="opt">Saisi par</th><th></th></tr></thead><tbody>
        ${exps.map((e) => `<tr><td>${fmtJour(e.date_exp, { day: '2-digit', month: '2-digit', year: '2-digit' })}</td><td>${esc(e.client_nom)}</td><td>${esc(e.article_code)} ${esc(e.article_libelle)}</td>
          <td><b>${nb(e.quantite)}</b></td><td class="opt muted">${esc(e.saisi_par)}</td><td><button class="btn danger small" data-del="${e.id}">Supprimer</button></td></tr>`).join('') || '<tr><td colspan="6" class="muted">Aucune expédition.</td></tr>'}
        </tbody></table>`
      $('#add').onclick = () => modal('Nouvelle expédition', [
        { name: 'date_exp', label: 'Date', type: 'date', value: aujourdhui(), required: true },
        { name: 'client_id', label: 'Client', type: 'select', options: [['', '— choisir —'], ...clients.filter((c) => c.actif).map((c) => [c.id, c.nom])], required: true },
        { name: 'article_code', label: 'Contenant', type: 'select', options: ref.articles.filter((a) => a.actif).map((a) => [a.code, `${a.code} · ${a.libelle}`]) },
        { name: 'quantite', label: 'Quantité', type: 'number', required: true },
        { name: 'commentaire', label: 'Commentaire', type: 'textarea' },
      ], (d) => api('expeditions', { method: 'POST', body: d }))
      view.querySelectorAll('[data-del]').forEach((b) => (b.onclick = async () => {
        if (!confirm('Supprimer cette expédition ?')) return
        await api('expeditions/' + b.dataset.del, { method: 'DELETE' }); render()
      }))
      $('#csv').onclick = () => csv('expeditions.csv', [['Date', 'Client', 'Contenant', 'Libellé', 'Quantité', 'Commentaire', 'Saisi par'],
        ...exps.map((e) => [jourIso(e.date_exp), e.client_nom, e.article_code, e.article_libelle, e.quantite, e.commentaire, e.saisi_par])])
    },

    async checklist() {
      const [{ items, validations, sans_checklist: sans }, ref] = await Promise.all([api('checklist/items'), api('referentiels')])
      // Historique : jours validés + jours de production sans check-list, du plus récent au plus ancien.
      const histo = [...validations.map((v) => ({ jour: jourIso(v.jour), v })), ...sans.map((x) => ({ jour: jourIso(x.jour), nbLots: x.nb_lots }))]
        .sort((a, b) => b.jour.localeCompare(a.jour))
      const form = (i = {}) => [
        { name: 'categorie', label: 'Catégorie', value: i.categorie ?? 'Démarrage', list: 'dl-cat', required: true },
        { name: 'ordre', label: 'Ordre d\'affichage', type: 'number', value: i.ordre ?? (items.length + 1) * 10 },
        { name: 'libelle', label: 'Point à vérifier', value: i.libelle, required: true, wide: true },
        { name: 'valeur_label', label: 'Valeur à noter (facultatif, ex. « Programme utilisé »)', value: i.valeur_label, wide: true },
        { name: 'articles', label: 'Seulement les jours où l\'on lave… (rien coché = tous les jours)', type: 'multi', value: i.articles ?? [],
          options: ref.articles.map((a) => [a.code, `${a.code} · ${a.libelle}`]) },
        { name: 'actif', label: 'Actif', type: 'checkbox', value: i.actif ?? true },
      ]
      const actifs = items.filter((i) => i.actif).length
      const detailVal = (v) => (v.items || []).filter((x) => x.valeur).map((x) => `${esc(x.valeur_label)} : <b>${esc(x.valeur)}</b>`).join('<br>')
      const dl = { 'dl-cat': [...new Set(items.map((i) => i.categorie))] }
      view.innerHTML = `<div class="toolbar"><h2>Check-list du matin</h2><button class="btn" id="add">+ Nouveau point</button></div>
        <p class="muted">${actifs} points actifs. Ils doivent tous être cochés par l'atelier avant la première saisie du jour. Un point lié à des contenants ne s'affiche que si l'un d'eux est au planning du jour.</p>
        <table><thead><tr><th>Catégorie</th><th>Point</th><th>Valeur à noter</th><th>Uniquement pour</th><th></th></tr></thead><tbody>
        ${items.map((i) => `<tr class="${i.actif ? '' : 'inactif'}"><td>${esc(i.categorie)}</td><td>${esc(i.libelle)}</td><td>${esc(i.valeur_label)}</td><td>${esc((i.articles || []).join(', '))}</td><td><button class="btn sec small" data-edit="${i.id}">Modifier</button></td></tr>`).join('')}
        </tbody></table>
        <div class="toolbar" style="margin-top:28px"><h2>Historique des check-lists</h2><button class="btn sec" id="csv-cl">Export CSV</button></div>
        <p class="muted">${validations.length} jour(s) validé(s)${sans.length ? ` · <b style="color:var(--rouge)">${sans.length} jour(s) de production sans check-list</b>` : ''}. Cliquez sur « Voir la fiche » pour le détail imprimable.</p>
        <table><thead><tr><th>Jour</th><th>Validée à</th><th>Moniteur</th><th>Points</th><th>Valeurs notées</th><th>Remarque</th><th></th></tr></thead><tbody>
        ${histo.map((h) => h.v
          ? `<tr><td>${fmtJour(h.jour)}</td><td>${fmtDate(h.v.valide_le)}</td><td>${esc(h.v.moniteur)}</td><td>${(h.v.items || []).length} / ${(h.v.items || []).length} ✓</td><td>${detailVal(h.v)}</td><td>${esc(h.v.remarque)}</td><td><button class="btn sec small" data-fiche="${h.v.id}">Voir la fiche</button></td></tr>`
          : `<tr class="alerte"><td>${fmtJour(h.jour)}</td><td colspan="6"><b>Production saisie (${h.nbLots} lot${h.nbLots > 1 ? 's' : ''}) sans check-list validée</b></td></tr>`).join('') || '<tr><td colspan="7" class="muted">Aucune validation.</td></tr>'}
        </tbody></table>`
      $('#add').onclick = () => modal('Nouveau point', form(), (d) => api('checklist/items', { method: 'POST', body: d }), { datalists: dl })
      view.querySelectorAll('[data-fiche]').forEach((b) => (b.onclick = () => ficheChecklist(validations.find((v) => String(v.id) === b.dataset.fiche))))
      $('#csv-cl').onclick = () => csv('historique-checklists.csv', [['Jour', 'Statut', 'Validée le', 'Moniteur', 'Validée par', 'Catégorie', 'Point', 'Coché', 'Valeur', 'Remarque'],
        ...histo.flatMap((h) => h.v
          ? (h.v.items || []).map((i) => [h.jour, 'Validée', fmtDate(h.v.valide_le), h.v.moniteur, h.v.valide_par, i.categorie, i.libelle, i.ok ? 'Oui' : 'Non', i.valeur, h.v.remarque])
          : [[h.jour, 'Production sans check-list', '', '', '', '', '', '', '', '']])])
      view.querySelectorAll('[data-edit]').forEach((b) => (b.onclick = () => {
        const i = items.find((x) => String(x.id) === b.dataset.edit)
        modal('Modifier le point', form(i), (d) => api('checklist/items/' + i.id, { method: 'PUT', body: d }), { datalists: dl })
      }))
    },
  }
}
