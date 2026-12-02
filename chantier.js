// Registre local des entrées et sorties, rattaché au projet actif.
function saveSiteMovement() {
  const p = activeProject();
  const name = $('smName').value.trim();
  const qty = n($('smQty').value);
  if (!p || !name || qty <= 0) return alert('Saisissez une désignation et une quantité supérieure à zéro.');
  p.siteMovements = Array.isArray(p.siteMovements) ? p.siteMovements : [];
  p.siteMovements.unshift({
    id: uid('SM'), date: $('smDate').value || new Date().toISOString().slice(0, 10),
    direction: $('smDir').value, category: $('smCat').value, name, qty,
    unit: $('smUnit').value.trim(), amount: n($('smAmount').value),
    party: $('smParty').value.trim(), note: $('smNote').value.trim()
  });
  ['smName', 'smUnit', 'smParty', 'smNote'].forEach(id => $(id).value = '');
  $('smQty').value = '1'; $('smAmount').value = '0';
  save();
}

function deleteSiteMovement(id) {
  const p = activeProject();
  if (!p) return;
  p.siteMovements = (p.siteMovements || []).filter(x => x.id !== id);
  save();
}

function renderSite() {
  const p = activeProject();
  if (!p || !$('siteBody')) return;
  const rows = p.siteMovements || [];
  const filter = $('smFilter')?.value || 'all';
  const shown = filter === 'all' ? rows : rows.filter(x => x.direction === filter);
  const ins = rows.filter(x => x.direction === 'Entrée');
  const outs = rows.filter(x => x.direction === 'Sortie');
  const received = ins.filter(x => x.category === 'Matériaux').reduce((sum, x) => sum + x.qty, 0);
  $('siteProjectTag').textContent = p.nom;
  $('siteKpis').innerHTML = [
    ['Mouvements', rows.length], ['Matériaux reçus (qté)', fmt(received)],
    ['Entrées de caisse', money(ins.reduce((sum, x) => sum + x.amount, 0))],
    ['Sorties / dépenses', money(outs.reduce((sum, x) => sum + x.amount, 0))]
  ].map(([label, value]) => `<div class="chantier-kpi"><small>${label}</small><b>${value}</b></div>`).join('');
  $('siteBody').innerHTML = shown.map(x => `<tr>
    <td>${esc(x.date)}</td><td><span class="movement-type ${x.direction === 'Entrée' ? 'in' : 'out'}">${esc(x.direction)}</span></td>
    <td>${esc(x.category)}</td><td><b>${esc(x.name)}</b></td><td class="r">${fmt(x.qty)}</td><td>${esc(x.unit || '—')}</td>
    <td class="r">${x.amount ? money(x.amount) : '—'}</td><td>${esc(x.party || '—')}</td><td>${esc(x.note || '—')}</td>
    <td><button class="btn red sm" onclick="deleteSiteMovement('${x.id}')">×</button></td></tr>`).join('')
    || '<tr><td colspan="10" class="muted">Aucun mouvement enregistré.</td></tr>';
}

function exportSiteReport() {
  const p = activeProject();
  if (!p) return;
  const rows = p.siteMovements || [];
  const matrix = [['Date', 'Sens', 'Nature', 'Désignation', 'Quantité', 'Unité', 'Montant FCFA', 'Responsable / tiers', 'Observation'],
    ...rows.map(x => [x.date, x.direction, x.category, x.name, x.qty, x.unit, x.amount, x.party, x.note])];
  const csv = matrix.map(row => row.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(';')).join('\r\n');
  download('journal_chantier.csv', new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }));
}

// Provide per-project defaults for older saved records.
const _siteRenderAll = renderAll;
renderAll = function() {
  _siteRenderAll();
  if ($('smDate') && !$('smDate').value) $('smDate').value = new Date().toISOString().slice(0, 10);
  renderSite();
};
