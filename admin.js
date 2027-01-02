const SUPABASE_URL = 'https://zqyqvxonrlccfufqcugt.supabase.co'
const SUPABASE_KEY = 'sb_publishable_u6Qr290l2D-1Mv_ZQSXnCg_uoFM3sRl'
const supabase = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY)

let currentClientId = null
let trainingType = 'indywidualny'
let clientsCache = []
let selectedClients = new Set()
let deleteMode = false
let filters = { from: null, to: null, clients: new Set(), types: new Set() }
let editingTrainingId = null

// Helper: formatuj datę lokalnie (bez przesunięcia UTC)
function toLocalDate(d) {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}
function toLocalDateTime(d) {
  const date = toLocalDate(d)
  const h = String(d.getHours()).padStart(2, '0')
  const min = String(d.getMinutes()).padStart(2, '0')
  return `${date}T${h}:${min}`
}

function showView(id, el) {
  document.querySelectorAll('.view-section').forEach(v => v.classList.remove('active'))
  document.getElementById(id).classList.add('active')
  document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'))
  if (el) el.classList.add('active')
  if (id === 'view-klienci') loadClients()
  if (id === 'view-treningi') loadTrainings()
  if (id === 'view-statystyki') loadStats()
}
function openModal(id) { document.getElementById(id).classList.add('open') }
function closeModal(id) { document.getElementById(id).classList.remove('open') }

async function addClient() {
  const name = document.getElementById('client-name').value.trim()
  const price = parseFloat(document.getElementById('client-price').value) || 0
  const msg = document.getElementById('add-client-msg')
  if (!name) { msg.textContent = 'Podaj imię'; return }
  const { error } = await supabase.from('profiles').insert({
    id: crypto.randomUUID(), email: null, full_name: name, role: 'client', price_per_training: price
  })
  if (error) { msg.textContent = error.message; return }
  msg.style.color = '#4ade80'; msg.textContent = 'Dodano!'
  document.getElementById('client-name').value = ''
  document.getElementById('client-price').value = ''
  setTimeout(() => showView('view-klienci'), 600)
}

async function loadClients() {
  const list = document.getElementById('clients-list')
  list.innerHTML = '<p class="muted">Ładowanie...</p>'
  const { data } = await supabase.from('profiles').select('id, full_name, price_per_training').eq('role','client')
  clientsCache = data || []
  const { data: unpaid } = await supabase.from('training_participants').select('client_id, amount').eq('paid', false)
  const debtMap = {}
  ;(unpaid||[]).forEach(u => { if (u.client_id) debtMap[u.client_id] = (debtMap[u.client_id]||0) + (u.amount||0) })

  // Karnety
  const { data: packages } = await supabase.from('packages').select('*')
  const pkgMap = {}
  ;(packages||[]).forEach(p => {
    if (!pkgMap[p.client_id] || new Date(p.created_at) > new Date(pkgMap[p.client_id].created_at)) {
      pkgMap[p.client_id] = p
    }
  })

  if (!data?.length) { list.innerHTML = '<p class="muted">Brak klientów</p>'; return }

  const sorted = [...data].sort((a, b) => {
    const debtA = debtMap[a.id] || 0
    const debtB = debtMap[b.id] || 0
    if (debtA > 0 && debtB > 0) return debtB - debtA
    if (debtA > 0 && debtB === 0) return -1
    if (debtA === 0 && debtB > 0) return 1
    return (a.full_name || '').localeCompare(b.full_name || '', 'pl')
  })

  list.innerHTML = sorted.map(c => {
    const debt = debtMap[c.id] || 0
    const pkg = pkgMap[c.id]
    let cardClass = debt > 0 ? 'has-debt' : ''
    let extraInfo = ''
    if (pkg && pkg.entries_left > 0 && pkg.price && pkg.entries_total) {
      cardClass = 'has-package'
      // Pozostała wartość z ceny karnetu (nie z ceny za trening)
      const unitPrice = pkg.price / pkg.entries_total
      const remainingValue = Math.round(pkg.entries_left * unitPrice)
      const leftDisplay = Number(pkg.entries_left).toFixed(1).replace('.0','')
      extraInfo = `<span class="package-info">${leftDisplay}/${pkg.entries_total}<br>${remainingValue} zł</span>`
    } else if (debt > 0) {
      extraInfo = `<span class="debt-amount">${debt.toFixed(0)} zł</span>`
    }
    return `<div class="client-card ${cardClass}" onclick="openClient('${c.id}')">
      <strong>${c.full_name}</strong>
      <p class="muted">${c.price_per_training||0} zł / trening</p>
      ${extraInfo}
    </div>`
  }).join('')
}

async function openClient(id) {
  currentClientId = id
  showView('view-klient')
  const { data: c } = await supabase.from('profiles').select('*').eq('id',id).single()
  document.getElementById('detail-name').textContent = c.full_name
  document.getElementById('detail-price').textContent = (c.price_per_training||0) + ' zł / trening'
  await renderClientTrainings(id)
}

async function renderClientTrainings(id) {
  const { data: trainings } = await supabase.from('training_participants')
    .select('*, trainings(training_date, type)').eq('client_id', id)
    .order('trainings(training_date)', {ascending:false})
  const total = trainings?.length || 0
  const unpaid = (trainings||[]).filter(t => !t.paid)
  const toPay = unpaid.reduce((s,t)=>s+(t.amount||0),0)
  const now = new Date()
  const mStart = toLocalDate(new Date(now.getFullYear(), now.getMonth(), 1))
  const mEnd = toLocalDate(new Date(now.getFullYear(), now.getMonth()+1, 0)) + 'T23:59:59'
  const monthSum = (trainings||[]).filter(t => t.trainings.training_date >= mStart && t.trainings.training_date <= mEnd)
    .reduce((s,t)=>s+(t.amount||0),0)

  // Karnety
  const { data: packages } = await supabase.from('packages').select('*').eq('client_id', id).order('created_at', {ascending:false})
  const currentPkg = packages?.[0]
  let pkgInfo = ''
  if (currentPkg && currentPkg.entries_left > 0 && currentPkg.price && currentPkg.entries_total) {
    // Pozostała wartość z ceny karnetu
    const unitPrice = currentPkg.price / currentPkg.entries_total
    const remainingValue = Math.round(currentPkg.entries_left * unitPrice)
    const leftDisplay = Number(currentPkg.entries_left).toFixed(1).replace('.0','')
    pkgInfo = `<span class="package-info-big">Karnet: ${leftDisplay}/${currentPkg.entries_total} · pozostało ${remainingValue} zł</span>`
  } else if (toPay > 0) {
    pkgInfo = `<span style="color:#f87171">Do zapłaty: ${toPay.toFixed(0)} zł</span>`
  } else {
    pkgInfo = `<span style="color:#4ade80">Rozliczony</span>`
  }

  const priceText = (document.getElementById('detail-price').textContent || '').replace(' zł / trening','')
  document.getElementById('detail-price').textContent = ''  // wyczyść stare miejsce
  document.getElementById('detail-stats').innerHTML = `
    <span>Cena: <strong>${priceText} zł</strong></span>
    <span>Wszystkie: <strong>${total}</strong></span>
    <span>Ten miesiąc: <strong>${monthSum.toFixed(0)} zł</strong></span>
  ` + (pkgInfo ? `<div style="width:100%;">${pkgInfo}</div>` : '')

  const tList = document.getElementById('client-trainings')
  if (!trainings?.length) { tList.innerHTML = '<p class="muted">Brak</p>'; return }
  tList.innerHTML = trainings.map(t => {
    const d = new Date(t.trainings.training_date)
    return `<div class="training-card"><span class="${t.paid?'paid':'unpaid'}">${d.toLocaleDateString('pl-PL')} ${d.toLocaleTimeString('pl-PL',{hour:'2-digit',minute:'2-digit'})} – ${t.paid?'Opłacony':'Do zapłaty'}</span></div>`
  }).join('')
}

// ===== HISTORIA (nowe okno) =====
let historyData = { payments: [], trainings: [], packages: [] }
let historyFilter = { year: null, month: null }
let historySort = { payments: 'desc', trainings: 'desc', packages: 'desc' }

async function openHistoryModal() {
  if (!currentClientId) return
  historyFilter = { year: null, month: null }
  document.getElementById('history-year-tiles').style.display = 'none'
  document.getElementById('history-month-tiles').style.display = 'none'
  document.getElementById('history-filter-info').textContent = ''

  // Pobierz dane
  const { data: trainings } = await supabase.from('training_participants')
    .select('*, trainings(training_date, type)').eq('client_id', currentClientId)
    .order('trainings(training_date)', {ascending:false})

  const { data: packages } = await supabase.from('packages').select('*').eq('client_id', currentClientId)
    .order('created_at', {ascending:false})

  historyData.trainings = trainings || []
  historyData.payments = (trainings || []).filter(t => t.paid)
  historyData.packages = packages || []

  renderHistoryContent()
  openModal('modal-history')
}

function renderHistoryContent() {
  const months = ['Styczeń','Luty','Marzec','Kwiecień','Maj','Czerwiec','Lipiec','Sierpień','Wrzesień','Październik','Listopad','Grudzień']
  let html = ''

  // Historia płatności
  html += renderHistoryTable('Historia płatności', 'payments', historyData.payments, (p) => {
    const d = new Date(p.trainings.training_date)
    return `<tr><td>${d.toLocaleDateString('pl-PL')}</td><td>${p.amount||0} zł</td><td>${p.trainings.type||''}</td></tr>`
  }, ['Data', 'Kwota', 'Typ'])

  // Historia treningów
  html += renderHistoryTable('Historia treningów', 'trainings', historyData.trainings, (t) => {
    const d = new Date(t.trainings.training_date)
    return `<tr><td>${d.toLocaleDateString('pl-PL')} ${d.toLocaleTimeString('pl-PL',{hour:'2-digit',minute:'2-digit'})}</td><td>${t.amount||0} zł</td><td>${t.paid?'Opłacony':'Do zapłaty'}</td><td>${t.trainings.type||''}</td></tr>`
  }, ['Data', 'Kwota', 'Status', 'Typ'])

  // Historia karnetów
  html += renderHistoryTable('Historia karnetów', 'packages', historyData.packages, (pkg) => {
    const d = new Date(pkg.created_at)
    const unit = pkg.entries_total ? (pkg.price / pkg.entries_total) : 0
    const leftVal = Math.round((pkg.entries_left || 0) * unit)
    return `<tr><td>${d.toLocaleDateString('pl-PL')}</td><td>${pkg.entries_total}</td><td>${Number(pkg.entries_left||0).toFixed(1).replace('.0','')}</td><td>${pkg.price||0} zł</td><td>${leftVal} zł</td></tr>`
  }, ['Data', 'Wejścia', 'Pozostało', 'Cena', 'Pozostała wartość'])

  document.getElementById('history-content').innerHTML = html
}

function renderHistoryTable(title, key, data, rowFn, headers) {
  let filtered = data
  if (historyFilter.year) {
    filtered = filtered.filter(item => {
      const dateStr = item.trainings?.training_date || item.created_at
      if (!dateStr) return false
      const d = new Date(dateStr)
      if (d.getFullYear() !== historyFilter.year) return false
      if (historyFilter.month !== null && d.getMonth() !== historyFilter.month) return false
      return true
    })
  }
  if (historySort[key] === 'asc') filtered = [...filtered].reverse()

  const headerHtml = headers.map(h => `<th style="text-align:left;padding:6px 8px;border-bottom:1px solid var(--border);">${h}</th>`).join('')
  const rows = filtered.map(rowFn).join('') || '<tr><td colspan="5" class="muted" style="padding:8px;">Brak danych</td></tr>'

  return `<div style="margin-bottom:16px;">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
      <strong>${title}</strong>
      <button class="btn btn-secondary" style="padding:2px 8px;font-size:11px;" onclick="toggleHistorySort('${key}')">Sortuj ${historySort[key]==='desc'?'↓':'↑'}</button>
    </div>
    <table style="width:100%;border-collapse:collapse;font-size:13px;">
      <thead><tr>${headerHtml}</tr></thead>
      <tbody>${rows}</tbody>
    </table>
  </div>`
}

function toggleHistorySort(key) {
  historySort[key] = historySort[key] === 'desc' ? 'asc' : 'desc'
  renderHistoryContent()
}

function openHistoryYearSort() {
  const years = new Set()
  ;[...historyData.trainings, ...historyData.packages].forEach(item => {
    const dateStr = item.trainings?.training_date || item.created_at
    if (dateStr) years.add(new Date(dateStr).getFullYear())
  })
  const yearList = [...years].sort((a,b)=>b-a)
  const box = document.getElementById('history-year-tiles')
  if (box.style.display === 'block') { box.style.display = 'none'; document.getElementById('history-month-tiles').style.display='none'; return }
  box.innerHTML = yearList.map(y => `<div class="client-tile" onclick="selectHistoryYear(${y})">${y}</div>`).join('')
  box.style.display = 'flex'
  document.getElementById('history-month-tiles').style.display = 'none'
}

function selectHistoryYear(year) {
  historyFilter.year = year
  historyFilter.month = null
  const months = ['Styczeń','Luty','Marzec','Kwiecień','Maj','Czerwiec','Lipiec','Sierpień','Wrzesień','Październik','Listopad','Grudzień']
  const box = document.getElementById('history-month-tiles')
  box.innerHTML = months.map((m,i) => `<div class="client-tile" onclick="selectHistoryMonth(${i})">${m}</div>`).join('')
  box.style.display = 'flex'
  document.getElementById('history-year-tiles').style.display = 'none'
  document.getElementById('history-filter-info').textContent = `Filtrowanie: ${year}`
  renderHistoryContent()
}

function selectHistoryMonth(month) {
  historyFilter.month = month
  const months = ['Styczeń','Luty','Marzec','Kwiecień','Maj','Czerwiec','Lipiec','Sierpień','Wrzesień','Październik','Listopad','Grudzień']
  document.getElementById('history-filter-info').textContent = `Filtrowanie: ${months[month]} ${historyFilter.year}`
  document.getElementById('history-month-tiles').style.display = 'none'
  renderHistoryContent()
}

// ===== USUŃ (lista z X) =====
async function openDeleteModal() {
  if (!currentClientId) return
  const content = document.getElementById('delete-content')
  content.innerHTML = '<p class="muted">Ładowanie...</p>'
  openModal('modal-delete')

  const { data: trainings } = await supabase.from('training_participants')
    .select('*, trainings(id, training_date, type)').eq('client_id', currentClientId)
    .order('trainings(training_date)', {ascending:false})

  const { data: packages } = await supabase.from('packages').select('*').eq('client_id', currentClientId)
    .order('created_at', {ascending:false})

  let html = ''

  // Karnety
  html += '<div style="margin-bottom:16px;"><strong>Karnety</strong>'
  if (!packages?.length) {
    html += '<p class="muted">Brak karnetów</p>'
  } else {
    html += packages.map(p => {
      const d = new Date(p.created_at)
      const left = Number(p.entries_left||0).toFixed(1).replace('.0','')
      return `<div style="display:flex;justify-content:space-between;align-items:center;padding:6px 0;border-bottom:1px solid var(--border);">
        <span>${d.toLocaleDateString('pl-PL')} · ${left}/${p.entries_total} · ${p.price||0} zł</span>
        <button class="btn btn-secondary" style="background:#ef4444;padding:2px 8px;font-size:14px;" onclick="deletePackage('${p.id}')">×</button>
      </div>`
    }).join('')
  }
  html += '</div>'

  // Treningi (wszystkie)
  html += '<div style="margin-bottom:16px;"><strong>Treningi</strong>'
  if (!trainings?.length) {
    html += '<p class="muted">Brak treningów</p>'
  } else {
    html += trainings.map(t => {
      const d = new Date(t.trainings.training_date)
      const status = t.paid ? 'Opłacony' : 'Do zapłaty'
      return `<div style="display:flex;justify-content:space-between;align-items:center;padding:6px 0;border-bottom:1px solid var(--border);">
        <span>${d.toLocaleDateString('pl-PL')} ${d.toLocaleTimeString('pl-PL',{hour:'2-digit',minute:'2-digit'})} · ${t.amount||0} zł · ${status}</span>
        <button class="btn btn-secondary" style="background:#ef4444;padding:2px 8px;font-size:14px;" onclick="deleteTrainingParticipant('${t.id}')">×</button>
      </div>`
    }).join('')
  }
  html += '</div>'

  content.innerHTML = html
}

async function deletePackage(id) {
  if (!confirm('Usunąć ten karnet?')) return
  await supabase.from('packages').delete().eq('id', id)
  openDeleteModal()
  openClient(currentClientId)
}

async function deleteTrainingParticipant(id) {
  if (!confirm('Usunąć ten trening z historii klienta?')) return
  await supabase.from('training_participants').delete().eq('id', id)
  openDeleteModal()
  openClient(currentClientId)
}

function setType(type) {
  trainingType = type
  ;['ind','group','fh','tre'].forEach(t => {
    document.getElementById('btn-'+t).className = 'btn btn-secondary'
  })
  const map = {indywidualny:'ind', grupa:'group', fh:'fh', tre:'tre'}
  document.getElementById('btn-'+map[type]).className = 'btn btn-primary'
  const priceInput = document.getElementById('training-price')
  priceInput.style.display = (type === 'grupa' || type === 'tre') ? 'block' : 'none'
  if (type === 'grupa') priceInput.value = 130
  if (type === 'fh') priceInput.value = 100
  if (type === 'tre') priceInput.value = 150
  selectedClients.clear()
  renderClientTiles()
}

function renderClientTiles() {
  const box = document.getElementById('clients-tiles')
  if (trainingType === 'fh' || trainingType === 'tre') { box.innerHTML = ''; return }
  box.innerHTML = clientsCache.map(c => `<div class="client-tile ${selectedClients.has(c.id)?'selected':''}" onclick="toggleClient('${c.id}')">${c.full_name}</div>`).join('')
}

function toggleClient(id) {
  if (trainingType === 'indywidualny') { selectedClients.clear(); selectedClients.add(id) }
  else selectedClients.has(id) ? selectedClients.delete(id) : selectedClients.add(id)
  renderClientTiles()
}

async function openAddTraining() {
  editingTrainingId = null
  document.getElementById('training-modal-title').textContent = 'Dodaj trening'
  const { data } = await supabase.from('profiles').select('id, full_name, price_per_training').eq('role','client')
  clientsCache = data||[]; selectedClients.clear()
  const now = new Date(); now.setMinutes(Math.ceil(now.getMinutes()/5)*5)
  document.getElementById('training-date').value = toLocalDateTime(now)
  setType('indywidualny'); openModal('modal-training')
}

async function editTraining(id) {
  editingTrainingId = id
  document.getElementById('training-modal-title').textContent = 'Edytuj trening'
  const { data: tr } = await supabase.from('trainings').select('*, training_participants(client_id)').eq('id', id).single()
  if (!tr) return
  const { data: cl } = await supabase.from('profiles').select('id, full_name, price_per_training').eq('role','client')
  clientsCache = cl||[]
  selectedClients = new Set((tr.training_participants||[]).map(p => p.client_id))
  setType(tr.type)
  document.getElementById('training-price').value = tr.total_price
  // Upewnij się, że format pasuje do input datetime-local (YYYY-MM-DDTHH:MM)
  document.getElementById('training-date').value = (tr.training_date || '').replace(' ', 'T').slice(0, 16)
  openModal('modal-training')
}

async function saveTraining() {
  const date = document.getElementById('training-date').value
  const selected = [...selectedClients]
  if (!date) { alert('Wybierz datę'); return }
  if ((trainingType === 'indywidualny' || trainingType === 'grupa') && !selected.length) { alert('Wybierz osoby'); return }

  let price = parseFloat(document.getElementById('training-price').value) || 0
  if (trainingType === 'indywidualny' && selected.length) {
    price = clientsCache.find(c=>c.id===selected[0])?.price_per_training || 0
  }
  if (trainingType === 'fh') price = 100
  if (trainingType === 'tre') price = price || 150

  if (editingTrainingId) {
    await supabase.from('training_participants').delete().eq('training_id', editingTrainingId)
    const { error } = await supabase.from('trainings').update({ training_date: date, type: trainingType, total_price: price }).eq('id', editingTrainingId)
    if (error) { alert('Błąd: ' + error.message); return }
  } else {
    const { data: tr, error } = await supabase.from('trainings').insert({ training_date: date, type: trainingType, total_price: price }).select().single()
    if (error) { alert('Błąd: ' + error.message); return }
    editingTrainingId = tr.id
  }

  const amount = selected.length ? price / selected.length : price
  for (const cid of selected) {
    const { data: pkg } = await supabase.from('packages').select('*').eq('client_id',cid).order('created_at',{ascending:false}).limit(1).maybeSingle()
    let paid = false
    if (pkg && pkg.entries_left > 0 && pkg.price && pkg.entries_total) {
      const unitPrice = pkg.price / pkg.entries_total
      const entriesUsed = amount / unitPrice
      const newLeft = Math.max(0, pkg.entries_left - entriesUsed)
      await supabase.from('packages').update({ entries_left: newLeft }).eq('id', pkg.id)
      paid = true
    }
    await supabase.from('training_participants').insert({ training_id: editingTrainingId, client_id: cid, amount, paid })
  }
  closeModal('modal-training')
  editingTrainingId = null
  loadTrainings()
}

function toggleDeleteMode() { deleteMode = !deleteMode; loadTrainings() }
async function deleteTraining(id) {
  if (!confirm('Usunąć trening?')) return
  // Przywróć karnety uczestnikom, jeśli trening był opłacony z karnetu
  const { data: parts } = await supabase.from('training_participants')
    .select('client_id, amount, paid').eq('training_id', id)
  for (const p of parts || []) {
    if (p.paid && p.amount > 0) {
      const { data: pkg } = await supabase.from('packages')
        .select('*').eq('client_id', p.client_id)
        .order('created_at', {ascending:false}).limit(1).maybeSingle()
      if (pkg && pkg.price && pkg.entries_total) {
        const unitPrice = pkg.price / pkg.entries_total
        const entriesToRestore = p.amount / unitPrice
        const newLeft = (pkg.entries_left || 0) + entriesToRestore
        await supabase.from('packages').update({ entries_left: newLeft }).eq('id', pkg.id)
      }
    }
  }
  await supabase.from('trainings').delete().eq('id', id)
  loadTrainings()
  // Odśwież widok klienta jeśli otwarty
  if (currentClientId) openClient(currentClientId)
}
function clearSort() { filters = {from:null,to:null,clients:new Set(),types:new Set()}; loadTrainings() }

async function loadTrainings() {
  const list = document.getElementById('trainings-list')
  const now = new Date()

  // Helper: data lokalna w formacie YYYY-MM-DD (bez przesunięcia UTC)
  const toLocalDate = (d) => {
    const y = d.getFullYear()
    const m = String(d.getMonth() + 1).padStart(2, '0')
    const day = String(d.getDate()).padStart(2, '0')
    return `${y}-${m}-${day}`
  }

  // Domyślnie: tylko bieżący miesiąc
  let from = toLocalDate(new Date(now.getFullYear(), now.getMonth(), 1))
  let to = toLocalDate(new Date(now.getFullYear(), now.getMonth() + 1, 0))

  // Jeśli użytkownik ustawił filtry w sortowaniu – użyj ich
  if (filters.from) from = filters.from
  if (filters.to) to = filters.to

  let query = supabase.from('trainings')
    .select('*, training_participants(client_id, amount, paid, profiles(full_name))')
    .gte('training_date', from)
    .lte('training_date', to + 'T23:59:59')
    .order('training_date', { ascending: false })

  if (filters.types.size) query = query.in('type', [...filters.types])

  const { data } = await query
  let filtered = data || []
  if (filters.clients.size) {
    filtered = filtered.filter(t => t.training_participants?.some(p => filters.clients.has(p.client_id)))
  }

  const isFiltered = filters.from || filters.to || filters.clients.size || filters.types.size
  const emptyMsg = isFiltered ? 'Brak treningów dla wybranych filtrów' : 'Brak treningów w tym miesiącu'

  list.innerHTML = filtered.length ? filtered.map(t => {
    const d = new Date(t.training_date)
    const names = t.training_participants?.map(p => p.profiles?.full_name).join(', ') || (t.type === 'tre' ? 'TRE' : t.type === 'fh' ? 'FH' : t.type)
    const typeClass = 'type-' + (t.type || 'indywidualny')
    const dateStr = d.toLocaleDateString('pl-PL') + ' ' + d.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })
    return `<div class="training-card ${typeClass}" style="display:flex;justify-content:space-between;align-items:center">
      <div class="date-client">
        <span><strong>${dateStr}</strong></span>
        <span class="client-name">${names}</span>
      </div>
      ${deleteMode ? `<div><button class="btn btn-secondary" style="padding:4px 8px;margin-right:4px" onclick="editTraining('${t.id}')">Edytuj</button><button class="btn btn-secondary" style="background:#ef4444;padding:4px 8px" onclick="deleteTraining('${t.id}')">×</button></div>` : ''}
    </div>`
  }).join('') : `<p class="muted">${emptyMsg}</p>`
}

async function openSortModal() {
  const { data } = await supabase.from('trainings').select('training_date')
  const months = new Set(); (data||[]).forEach(t => { const d=new Date(t.training_date); months.add(d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')) })
  document.getElementById('month-tiles').innerHTML = [...months].sort().map(m => `<div class="client-tile" onclick="selectMonth('${m}')">${new Date(m.split('-')[0], m.split('-')[1]-1).toLocaleDateString('pl-PL',{month:'short',year:'numeric'})}</div>`).join('')
  document.getElementById('sort-clients-tiles').innerHTML = clientsCache.map(c => `<div class="client-tile ${filters.clients.has(c.id)?'selected':''}" onclick="toggleSortClient('${c.id}')">${c.full_name}</div>`).join('')
  openModal('modal-sort')
}
function selectMonth(ym) {
  const [y, m] = ym.split('-').map(Number)
  const fromDate = new Date(y, m - 1, 1)
  const toDate = new Date(y, m, 0)
  const pad = n => String(n).padStart(2, '0')
  document.getElementById('sort-from').value = `${fromDate.getFullYear()}-${pad(fromDate.getMonth() + 1)}-${pad(fromDate.getDate())}`
  document.getElementById('sort-to').value = `${toDate.getFullYear()}-${pad(toDate.getMonth() + 1)}-${pad(toDate.getDate())}`
}
function toggleSortClient(id) { filters.clients.has(id)?filters.clients.delete(id):filters.clients.add(id); openSortModal() }
function applySort() {
  filters.from = document.getElementById('sort-from').value||null
  filters.to = document.getElementById('sort-to').value||null
  filters.types = new Set([...document.querySelectorAll('.sort-type.active')].map(b=>b.dataset.type))
  closeModal('modal-sort'); loadTrainings()
}
document.addEventListener('click', e => { if (e.target.classList.contains('sort-type')) e.target.classList.toggle('active') })

function openBuyPackage() { document.getElementById('pkg-entries').value=''; document.getElementById('pkg-price').value=''; openModal('modal-package') }
async function savePackage() {
  const entries = parseInt(document.getElementById('pkg-entries').value)
  const price = parseFloat(document.getElementById('pkg-price').value)||0
  if (!entries||!currentClientId) return

  // Sprawdź czy klient ma już aktywny karnet
  const { data: existing } = await supabase.from('packages')
    .select('*').eq('client_id', currentClientId)
    .order('created_at', {ascending:false}).limit(1).maybeSingle()

  if (existing && existing.entries_left > 0) {
    // Dodaj do istniejącego
    const newTotal = (existing.entries_total || 0) + entries
    const newLeft = (existing.entries_left || 0) + entries
    const newPrice = (existing.price || 0) + price
    await supabase.from('packages').update({
      entries_total: newTotal,
      entries_left: newLeft,
      price: newPrice
    }).eq('id', existing.id)
  } else {
    // Nowy karnet
    await supabase.from('packages').insert({
      client_id: currentClientId,
      entries_total: entries,
      entries_left: entries,
      price
    })
  }
  closeModal('modal-package')
  openClient(currentClientId)
}
function openEditClient() {
  document.getElementById('edit-name').value = document.getElementById('detail-name').textContent
  document.getElementById('edit-price').value = parseFloat(document.getElementById('detail-price').textContent)||0
  openModal('modal-edit')
}
async function saveEditClient() {
  const name = document.getElementById('edit-name').value.trim()
  const price = parseFloat(document.getElementById('edit-price').value)||0
  if (!name||!currentClientId) return
  await supabase.from('profiles').update({ full_name: name, price_per_training: price }).eq('id', currentClientId)
  closeModal('modal-edit'); openClient(currentClientId)
}
async function deleteClient() {
  if (!currentClientId || !confirm('Usunąć klienta?')) return
  await supabase.from('profiles').delete().eq('id', currentClientId)
  closeModal('modal-edit'); showView('view-klienci')
}
async function openPayDebt() {
  const { data } = await supabase.from('training_participants').select('amount').eq('client_id', currentClientId).eq('paid', false)
  const toPay = (data||[]).reduce((s,t)=>s+(t.amount||0),0)
  document.getElementById('pay-info').textContent = `Do zapłaty: ${toPay.toFixed(0)} zł`
  document.getElementById('pay-amount').value = toPay||''
  openModal('modal-pay')
}
async function savePayment() {
  const amount = parseFloat(document.getElementById('pay-amount').value)||0
  if (!amount||!currentClientId) return
  const { data: unpaid } = await supabase.from('training_participants').select('id, amount').eq('client_id', currentClientId).eq('paid', false)
  let rem = amount
  for (const t of unpaid||[]) { if (rem<=0) break; if (rem>=t.amount) { await supabase.from('training_participants').update({paid:true}).eq('id',t.id); rem -= t.amount } }
  closeModal('modal-pay'); openClient(currentClientId)
}
async function undoLastPayment() {
  if (!currentClientId || !confirm('Cofnąć ostatnią płatność?')) return
  const { data: paid } = await supabase.from('training_participants').select('id').eq('client_id', currentClientId).eq('paid', true).order('id',{ascending:false}).limit(5)
  for (const t of paid||[]) await supabase.from('training_participants').update({paid:false}).eq('id', t.id)
  openClient(currentClientId)
}

function getWeekNumber(d) {
  const date = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()))
  const dayNum = date.getUTCDay() || 7
  date.setUTCDate(date.getUTCDate() + 4 - dayNum)
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(),0,1))
  return Math.ceil((((date - yearStart) / 86400000) + 1)/7)
}

async function loadStats() {
  const now = new Date()
  const currentYear = now.getFullYear()
  const currentMonth = now.getMonth()
  window.statsYear = window.statsYear || currentYear
  if (window.statsYear > currentYear || window.statsYear < 2026) window.statsYear = currentYear
  const year = window.statsYear
  const { data: trainings } = await supabase.from('trainings')
    .select('id, type, total_price, training_date, training_participants(client_id, amount, paid, profiles(full_name))')
    .gte('training_date', year+'-01-01')
    .lte('training_date', year+'-12-31T23:59:59')
  const all = trainings || []
  const byMonth = Array.from({length:12}, () => ({ind:0,grp:0,fh:0,tre:0,money:0,weeks:{},clients:{}}))
  all.forEach(t => {
    const d = new Date(t.training_date)
    const m = d.getMonth()
    byMonth[m].money += t.total_price || 0
    if (t.type==='indywidualny') byMonth[m].ind++
    else if (t.type==='grupa') byMonth[m].grp++
    else if (t.type==='fh') byMonth[m].fh++
    else if (t.type==='tre') byMonth[m].tre++
    const wn = getWeekNumber(d)
    if (!byMonth[m].weeks[wn]) byMonth[m].weeks[wn] = {ind:0,grp:0,fh:0,tre:0,money:0}
    byMonth[m].weeks[wn].money += t.total_price || 0
    if (t.type==='indywidualny') byMonth[m].weeks[wn].ind++
    else if (t.type==='grupa') byMonth[m].weeks[wn].grp++
    else if (t.type==='fh') byMonth[m].weeks[wn].fh++
    else if (t.type==='tre') byMonth[m].weeks[wn].tre++
    ;(t.training_participants||[]).forEach(p => {
      if (!p.client_id) return
      if (!byMonth[m].clients[p.client_id]) byMonth[m].clients[p.client_id] = {name:p.profiles?.full_name||'?',count:0,paid:0}
      byMonth[m].clients[p.client_id].count++
      if (p.paid) byMonth[m].clients[p.client_id].paid += p.amount || 0
    })
  })
  const totalMoney = all.reduce((s,t)=>s+(t.total_price||0),0)
  const indTotal = all.filter(t=>t.type==='indywidualny').length
  const grpTotal = all.filter(t=>t.type==='grupa').length
  const fhTotal = all.filter(t=>t.type==='fh').length
  const treTotal = all.filter(t=>t.type==='tre').length
  const clubFee = (indTotal + grpTotal) * 30
  const years = []
  for (let y = 2026; y <= currentYear; y++) years.push(y)
  let yearTabs = years.map(y=>`<button class="btn ${y===year?'btn-primary':'btn-secondary'}" onclick="setStatsYear(${y})">${y}</button>`).join(' ')
  let html = `<div class="btn-row">${yearTabs}</div><div class="stats-box"><strong>Rok ${year}</strong><p class="stats-line">Treningi: ${all.length} | <span class="color-ind">Ind: ${indTotal}</span> | <span class="color-grupa">Grupa: ${grpTotal}</span> | <span class="color-fh">FH: ${fhTotal}</span> | <span class="color-tre">TRE: ${treTotal}</span></p><p class="stats-line">Zarobek: ${totalMoney.toFixed(0)} zł | Netto: ${(totalMoney - clubFee).toFixed(0)} zł</p></div>`
  const months = ['Styczeń','Luty','Marzec','Kwiecień','Maj','Czerwiec','Lipiec','Sierpień','Wrzesień','Październik','Listopad','Grudzień']
  window.monthViews = window.monthViews || {}
  let maxMonth = year===currentYear ? currentMonth : (year>currentYear ? -1 : 11)
  let minMonth = year===2026 ? 10 : 0
  for (let i = maxMonth; i >= minMonth; i--) {
    const m = byMonth[i]
    const view = window.monthViews[i]||'month'
    let topCount = {name:'-',count:0}, topPaid = {name:'-',paid:0}
    Object.values(m.clients).forEach(c => {
      if (c.count > topCount.count) topCount = c
      if (c.paid > topPaid.paid) topPaid = c
    })
    html += `<div class="stats-box">`
    if (view==='month') {
      html += `<div class="stats-header">
        <div>
          <strong>${months[i]}</strong>
          <p class="stats-line"><span class="color-ind">Ind: ${m.ind}</span> | <span class="color-grupa">Grupa: ${m.grp}</span> | <span class="color-fh">FH: ${m.fh}</span> | <span class="color-tre">TRE: ${m.tre}</span></p>
          <p class="stats-line" style="font-weight:700">Zarobek: ${m.money.toFixed(0)} zł | Netto: ${(m.money - (m.ind+m.grp)*30).toFixed(0)} zł</p>
          <p class="muted">Najwięcej treningów: ${topCount.name} (${topCount.count})</p>
          <p class="muted">Najwięcej zapłacił: ${topPaid.name} (${topPaid.paid.toFixed(0)} zł)</p>
        </div>
        <div style="display:flex;flex-direction:column;gap:4px">
          <button class="btn btn-secondary" onclick="toggleMonthView(${i})">Tygodnie</button>
          <button class="btn btn-secondary" onclick="showCalculations(${i})">Obliczenia</button>
        </div>
      </div>`
    } else {
      html += `<div style="display:flex;justify-content:space-between"><button class="btn btn-secondary" style="padding:3px 7px;font-size:11px" onclick="toggleMonthView(${i})">${months[i]}</button><strong>Tygodnie</strong></div>`
      const first = new Date(year,i,1), last = new Date(year,i+1,0)
      const weeks = new Set(); for (let d=new Date(first); d<=last; d.setDate(d.getDate()+1)) weeks.add(getWeekNumber(d))
      ;[...weeks].sort((a,b)=>a-b).forEach(wn => {
        const w = m.weeks[wn]||{ind:0,grp:0,fh:0,tre:0,money:0}
        const total = (w.ind||0) + (w.grp||0) + (w.fh||0) + (w.tre||0)
        const pct = Math.min(100, Math.round((total / 10) * 100))
        const pie = `<svg width="22" height="22" viewBox="0 0 22 22" style="vertical-align:middle;flex-shrink:0;margin-left:6px">
          <circle cx="11" cy="11" r="9" fill="none" stroke="#444" stroke-width="4"/>
          <circle cx="11" cy="11" r="9" fill="none" stroke="#e11d48" stroke-width="4"
            stroke-dasharray="${(pct/100)*56.5} 56.5" stroke-linecap="round"
            transform="rotate(-90 11 11)"/>
          <text x="11" y="13" text-anchor="middle" font-size="7" fill="currentColor" font-weight="600">${pct}%</text>
        </svg>`
        html += `<div style="border-top:1px solid var(--border);margin-top:3px;padding-top:3px;display:flex;align-items:center;justify-content:space-between">
          <div><strong>Tydzień ${wn}</strong><p style="margin:0"><span class="color-ind">Ind:${w.ind}</span> <span class="color-grupa">Grupa:${w.grp}</span> <span class="color-fh">FH:${w.fh}</span> <span class="color-tre">TRE:${w.tre}</span> • ${w.money.toFixed(0)} zł</p></div>
          ${pie}
        </div>`
      })
    }
    html += `</div>`
  }
  document.getElementById('stats-content').innerHTML = html
}

function setStatsYear(y) { window.statsYear = y; loadStats() }
function toggleMonthView(i) { window.monthViews = window.monthViews||{}; window.monthViews[i] = window.monthViews[i]==='weeks'?'month':'weeks'; loadStats() }

async function showCalculations(monthIndex) {
  const year = window.statsYear || new Date().getFullYear()
  const start = toLocalDate(new Date(year, monthIndex, 1))
  const end = toLocalDate(new Date(year, monthIndex + 1, 0)) + 'T23:59:59'
  const { data: trainings } = await supabase.from('trainings').select('training_date, type, total_price, training_participants(amount, profiles(full_name))').gte('training_date', start).lte('training_date', end).order('training_date')
  const months = ['Styczeń','Luty','Marzec','Kwiecień','Maj','Czerwiec','Lipiec','Sierpień','Wrzesień','Październik','Listopad','Grudzień']
  let html = `<div class="stats-box"><strong>Obliczenia – ${months[monthIndex]}</strong>
    <table style="width:100%;font-size:12px;margin-top:8px;border-collapse:collapse"><tr><th>Klient</th><th>Data</th><th>Kwota</th><th>Sala</th><th>Netto</th></tr>`
  let tA=0, tH=0, tN=0
  const fh = [], tre = []
  ;(trainings||[]).forEach(t => {
    if (t.type==='fh') { fh.push(t); return }
    if (t.type==='tre') { tre.push(t); return }
    const parts = t.training_participants||[]
    const hallEach = t.type==='grupa' ? 30/Math.max(parts.length,1) : 30
    parts.forEach(p => {
      const a = p.amount||0; const h = hallEach; const n = a-h
      tA+=a; tH+=h; tN+=n
      html += `<tr><td>${p.profiles?.full_name||''}</td><td>${new Date(t.training_date).toLocaleDateString('pl-PL')}</td><td>${a.toFixed(0)}</td><td>${h.toFixed(0)}</td><td>${n.toFixed(0)}</td></tr>`
    })
  })
  html += `<tr style="font-weight:bold"><td colspan="2">SUMA</td><td>${tA.toFixed(0)}</td><td>${tH.toFixed(0)}</td><td>${tN.toFixed(0)}</td></tr></table>`

  if (fh.length) {
    let s=0; html += `<h4 style="margin-top:12px">FH</h4><table style="width:100%;font-size:12px"><tr><th>Data</th><th>Kwota</th></tr>`
    fh.forEach(t => { s+=t.total_price||0; html += `<tr><td>${new Date(t.training_date).toLocaleDateString('pl-PL')}</td><td>${(t.total_price||0).toFixed(0)}</td></tr>` })
    html += `<tr style="font-weight:bold"><td>SUMA</td><td>${s.toFixed(0)}</td></tr></table>`
  }
  if (tre.length) {
    let s=0; html += `<h4 style="margin-top:12px">TRE</h4><table style="width:100%;font-size:12px"><tr><th>Data</th><th>Kwota</th></tr>`
    tre.forEach(t => { s+=t.total_price||0; html += `<tr><td>${new Date(t.training_date).toLocaleDateString('pl-PL')}</td><td>${(t.total_price||0).toFixed(0)}</td></tr>` })
    html += `<tr style="font-weight:bold"><td>SUMA</td><td>${s.toFixed(0)}</td></tr></table>`
  }

  html += `<button class="btn btn-secondary" style="margin-top:10px;" onclick="sortCalcByClient(${monthIndex})">Sortuj po kliencie</button><div id="calc-sorted"></div></div>`
  document.getElementById('stats-content').innerHTML = html
}

async function sortCalcByClient(monthIndex) {
  const year = window.statsYear || new Date().getFullYear()
  const start = toLocalDate(new Date(year, monthIndex, 1))
  const end = toLocalDate(new Date(year, monthIndex + 1, 0)) + 'T23:59:59'
  const { data: trainings } = await supabase.from('trainings').select('type, training_participants(amount, profiles(full_name))').gte('training_date', start).lte('training_date', end)
  const byClient = {}
  ;(trainings || []).forEach(t => {
    if (t.type === 'fh' || t.type === 'tre') return
    const parts = t.training_participants || []
    const hallEach = t.type === 'grupa' ? 30 / Math.max(parts.length, 1) : 30
    parts.forEach(p => {
      const name = p.profiles?.full_name || '?'
      if (!byClient[name]) byClient[name] = { count: 0, amount: 0, hall: 0 }
      byClient[name].count++
      byClient[name].amount += p.amount || 0
      byClient[name].hall += hallEach
    })
  })

  // Przygotuj dane do sortowania
  const rows = Object.entries(byClient).map(([name, v]) => ({
    name,
    count: v.count,
    amount: v.amount,
    hall: v.hall,
    netto: v.amount - v.hall
  }))

  // Stan sortowania (przechowywany globalnie dla tego widoku)
  if (!window.calcSortState) window.calcSortState = { col: null, dir: 1 }
  const state = window.calcSortState

  function renderTable() {
    let sorted = [...rows]
    if (state.col) {
      sorted.sort((a, b) => {
        let va = a[state.col], vb = b[state.col]
        if (state.col === 'name') {
          return state.dir * va.localeCompare(vb, 'pl')
        }
        return state.dir * (vb - va)  // liczby: od największej do najmniejszej przy dir=1
      })
    }

    let sumC=0, sumA=0, sumH=0, sumN=0
    const arrow = (col) => state.col === col ? (state.dir > 0 ? ' ↓' : ' ↑') : ''
    let html = `<table id="client-summary-table" style="width:100%;font-size:12px;margin-top:10px;border-collapse:collapse;">
      <tr style="border-bottom:1px solid var(--border);cursor:pointer;">
        <th onclick="toggleCalcSort('name')">Klient${arrow('name')}</th>
        <th onclick="toggleCalcSort('count')">Ilość${arrow('count')}</th>
        <th onclick="toggleCalcSort('amount')">Kwota${arrow('amount')}</th>
        <th onclick="toggleCalcSort('hall')">Sala${arrow('hall')}</th>
        <th onclick="toggleCalcSort('netto')">Netto${arrow('netto')}</th>
      </tr>`

    sorted.forEach(r => {
      sumC += r.count; sumA += r.amount; sumH += r.hall; sumN += r.netto
      html += `<tr><td>${r.name}</td><td>${r.count}</td><td>${r.amount.toFixed(0)}</td><td>${r.hall.toFixed(0)}</td><td>${r.netto.toFixed(0)}</td></tr>`
    })
    html += `<tr style="font-weight:bold;border-top:1px solid var(--border);"><td>SUMA</td><td>${sumC}</td><td>${sumA.toFixed(0)}</td><td>${sumH.toFixed(0)}</td><td>${sumN.toFixed(0)}</td></tr></table>`
    document.getElementById('calc-sorted').innerHTML = html
  }

  // Funkcja globalna do przełączania sortowania
  window.toggleCalcSort = function(col) {
    if (state.col === col) {
      // Drugie kliknięcie tej samej kolumny → usuń sortowanie
      state.col = null
      state.dir = 1
    } else {
      state.col = col
      state.dir = 1  // zawsze najpierw malejąco (dla liczb) lub A-Z (dla nazwy)
    }
    renderTable()
  }

  renderTable()
}

async function logout() { await supabase.auth.signOut(); window.location.href = 'index.html' }
function toggleTheme() {
  const isLight = document.body.classList.toggle('light')
  localStorage.setItem('theme', isLight ? 'light' : 'dark')
}
if (localStorage.getItem('theme')==='light') document.body.classList.add('light')

// ========== KALENDARZ ==========
let calYear, calMonth, selectedDate = null
let calMode = null // 'klienci' | 'sok' | 'cykliczne'
let calTemplates = []
let calMarks = {} // { date: templateId }
let calClientBookings = {} // { date: [{ clientId, name, time }] }
let calCyclicTemplates = []
let calCyclicExclusions = {} // { date: [{ templateId, name, start, end }] }
let selectedClientsCal = new Set()
let activeSokTemplate = null
let activeCyclicTemplate = null

async function loadCalendarData() {
  const { data } = await supabase.from('calendar_data').select('id, data')
  if (data) {
    const marks = data.find(d => d.id === 'marks')
    const templates = data.find(d => d.id === 'templates')
    const bookings = data.find(d => d.id === 'client_bookings')
    const cyclicT = data.find(d => d.id === 'cyclic_templates')
    const cyclicE = data.find(d => d.id === 'cyclic_exclusions')
    if (marks) calMarks = marks.data || {}
    if (templates) calTemplates = templates.data || []
    if (bookings) calClientBookings = bookings.data || {}
    if (cyclicT) calCyclicTemplates = cyclicT.data || []
    if (cyclicE) calCyclicExclusions = cyclicE.data || {}
  }
}

async function saveCalendarData() {
  const { error } = await supabase.from('calendar_data').upsert([
    { id: 'marks', data: calMarks },
    { id: 'templates', data: calTemplates },
    { id: 'client_bookings', data: calClientBookings },
    { id: 'cyclic_templates', data: calCyclicTemplates },
    { id: 'cyclic_exclusions', data: calCyclicExclusions }
  ])
  if (error) {
    console.error('Błąd zapisu kalendarza:', error)
    alert('Nie udało się zapisać kalendarza: ' + error.message)
  }
}

async function initCalendar() {
  const now = new Date()
  calYear = now.getFullYear()
  calMonth = now.getMonth()
  await loadCalendarData()
  renderCalendar()
  renderCalBelow()
}

function setCalMode(mode) {
  calMode = calMode === mode ? null : mode
  activeSokTemplate = null
  activeCyclicTemplate = null
  selectedClientsCal.clear()
  selectedDate = null
  ;['cykliczne','klienci','sok'].forEach(m => {
    const btn = document.getElementById('btn-'+m)
    if (btn) btn.style.outline = calMode === m ? '3px solid #ef4444' : 'none'
  })
  renderCalendar()
  renderCalBelow()
}

function renderCalendar() {
  const title = document.getElementById('cal-month-title')
  const grid = document.getElementById('calendar-grid')
  const months = ['Styczeń','Luty','Marzec','Kwiecień','Maj','Czerwiec','Lipiec','Sierpień','Wrzesień','Październik','Listopad','Grudzień']
  title.textContent = months[calMonth] + ' ' + calYear

  const first = new Date(calYear, calMonth, 1)
  const last = new Date(calYear, calMonth + 1, 0)
  const startDay = (first.getDay() + 6) % 7
  let html = ['Pn','Wt','Śr','Cz','Pt','So','Nd'].map(d => `<div style="text-align:center;font-weight:600;padding:4px;color:var(--muted)">${d}</div>`).join('')

  for (let i = 0; i < startDay; i++) html += `<div></div>`

  for (let d = 1; d <= last.getDate(); d++) {
    const dateStr = `${calYear}-${String(calMonth+1).padStart(2,'0')}-${String(d).padStart(2,'0')}`
    const markId = calMarks[dateStr]
    const template = calTemplates.find(t => t.id == markId)
    const bg = template ? template.color : 'transparent'
    const isSelected = selectedDate === dateStr
    const bookings = calClientBookings[dateStr] || []
    const bookingText = bookings.map(b => `${b.time} ${b.name.split(' ')[0]}`).join('<br>')
    const exclusions = calCyclicExclusions[dateStr] || []
    let bars = ''
    exclusions.forEach(ex => {
      const startMin = timeToMin(ex.start)
      const endMin = timeToMin(ex.end)
      const dayStart = 6 * 60
      const dayEnd = 22 * 60
      const top = Math.max(0, ((startMin - dayStart) / (dayEnd - dayStart)) * 100)
      const height = Math.max(4, ((endMin - startMin) / (dayEnd - dayStart)) * 100)
      bars += `<div style="position:absolute;left:2px;right:2px;top:${top}%;height:${height}%;background:rgba(239,68,68,0.7);border-radius:2px;pointer-events:none;"></div>`
    })

    html += `<div onclick="selectCalDay('${dateStr}')" style="aspect-ratio:1;display:flex;flex-direction:column;align-items:center;justify-content:flex-start;border-radius:8px;cursor:pointer;background:${bg};color:${bg==='transparent'?'var(--text)':'#000'};font-weight:${isSelected?'700':'500'};outline:${isSelected?'2px solid #e11d48':'none'};font-size:11px;position:relative;padding:2px;overflow:hidden;">
      ${bars}
      <div style="font-size:13px;position:relative;z-index:1;">${d}</div>
      ${bookingText ? `<div style="font-size:8px;line-height:1.1;text-align:center;max-width:100%;overflow:hidden;position:relative;z-index:1;">${bookingText}</div>` : ''}
    </div>`
  }
  grid.innerHTML = html
}

function calPrev() { calMonth--; if (calMonth < 0) { calMonth = 11; calYear-- } renderCalendar() }
function calNext() { calMonth++; if (calMonth > 11) { calMonth = 0; calYear++ } renderCalendar() }

function selectCalDay(dateStr) {
  selectedDate = dateStr
  renderCalendar()

  if (calMode === 'klienci' && selectedClientsCal.size > 0) {
    showTimePicker(dateStr)
  } else if (calMode === 'sok' && activeSokTemplate) {
    toggleSokOnDay(dateStr)
  } else if (calMode === 'cykliczne' && window.cyclicDeleteActive) {
    removeCyclicFromDay(dateStr)
  } else if (calMode === 'cykliczne' && window.cyclicDeleteCycleActive && activeCyclicTemplate) {
    setDeleteCycleDate(dateStr)
  } else if (calMode === 'cykliczne' && activeCyclicTemplate) {
    applyCyclicToDay(dateStr)
  } else {
    renderCalBelow()
  }
}

function renderCalBelow() {
  const box = document.getElementById('cal-below')
  if (calMode === 'klienci') {
    box.innerHTML = `
      <h3 style="margin:0 0 8px">Wybierz klientów</h3>
      <div id="cal-clients" class="tiles"></div>
      <div id="cal-time-picker" style="display:none;margin-top:10px;"></div>
    `
    renderCalClients()
  } else if (calMode === 'sok') {
    box.innerHTML = `
      <h3 style="margin:0 0 8px">Szablony SOK</h3>
      <div id="sok-templates" class="tiles" style="margin-bottom:8px;"></div>
      <button class="btn btn-primary" onclick="openSokForm()">Dodaj szablon</button>
      <div id="sok-form" style="display:none;margin-top:10px;padding:10px;border:1px solid var(--border);border-radius:8px;">
        <input id="sok-name" placeholder="Nazwa" />
        <div style="display:flex;gap:6px;align-items:center;margin-top:6px;">
          <input id="sok-start" type="time" style="width:auto" />
          <input id="sok-end" type="time" style="width:auto" />
          <input id="sok-color" type="color" value="#facc15" style="width:50px" />
        </div>
        <div style="margin-top:8px;">
          <label class="muted">Godziny treningów (opcjonalnie):</label>
          <div style="display:flex;gap:6px;align-items:center;margin-top:4px;">
            <input id="sok-train-start" type="time" style="width:auto" />
            <input id="sok-train-end" type="time" style="width:auto" />
          </div>
          <p class="muted" style="font-size:11px;margin-top:4px;">Jeśli puste – przy aktywnej zmianie SOK nie można zapisywać treningów.</p>
        </div>
        <div style="margin-top:8px;">
          <button class="btn btn-primary" onclick="saveSokTemplate()">Zapisz</button>
          <button class="btn btn-secondary" onclick="document.getElementById('sok-form').style.display='none'">Anuluj</button>
        </div>
      </div>
    `
    renderSokTemplates()
  } else if (calMode === 'cykliczne') {
    box.innerHTML = `
      <h3 style="margin:0 0 8px">Szablony cykliczne (zajęcia grupowe)</h3>
      <div id="cyclic-templates" class="tiles" style="margin-bottom:8px;"></div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px;">
        <div class="client-tile ${window.cyclicRepeatActive?'selected':''}" style="border-width:3px;min-width:140px;" onclick="toggleCyclicRepeat()">Powtórz cyklicznie</div>
        <div class="client-tile ${window.cyclicDeleteActive?'selected':''}" style="border-width:3px;min-width:80px;background:#ef4444;color:#fff;" onclick="toggleCyclicDelete()">Usuń</div>
        <div class="client-tile ${window.cyclicDeleteCycleActive?'selected':''}" style="border-width:3px;min-width:100px;background:#b91c1c;color:#fff;" onclick="toggleCyclicDeleteCycle()">Usuń cykl</div>
      </div>
      <button class="btn btn-primary" onclick="openCyclicForm()">Dodaj szablon</button>
      <div id="cyclic-form" style="display:none;margin-top:10px;padding:10px;border:1px solid var(--border);border-radius:8px;">
        <input id="cyclic-name" placeholder="Nazwa (np. Grupa wtorek)" />
        <div style="display:flex;gap:6px;align-items:center;margin-top:6px;">
          <input id="cyclic-start" type="time" style="width:auto" />
          <input id="cyclic-end" type="time" style="width:auto" />
        </div>
        <div style="margin-top:8px;">
          <button class="btn btn-primary" onclick="saveCyclicTemplate()">Zapisz</button>
          <button class="btn btn-secondary" onclick="document.getElementById('cyclic-form').style.display='none'">Anuluj</button>
        </div>
      </div>
      <div id="cyclic-until" style="display:none;margin-top:10px;"></div>
    `
    renderCyclicTemplates()
  } else if (selectedDate) {
    showDayDetails(selectedDate)
  } else {
    showNearestTrainings()
  }
}

async function renderCalClients() {
  const { data } = await supabase.from('profiles').select('id, full_name').eq('role','client')
  const el = document.getElementById('cal-clients')
  if (!el) return
  el.innerHTML = (data||[]).map(c => `
    <div class="client-tile ${selectedClientsCal.has(c.id)?'selected':''}" onclick="toggleCalClient('${c.id}')">${c.full_name}</div>
  `).join('')
}

function toggleCalClient(id) {
  selectedClientsCal.has(id) ? selectedClientsCal.delete(id) : selectedClientsCal.add(id)
  renderCalClients()
}

function showTimePicker(dateStr) {
  const box = document.getElementById('cal-time-picker')
  if (!box) return
  box.style.display = 'block'
  box.innerHTML = `
    <p style="margin:0 0 6px">Godzina dla ${dateStr}:</p>
    <input id="cal-time" type="time" value="18:00" style="width:auto" />
    <button class="btn btn-primary" style="margin-left:6px" onclick="saveClientBooking('${dateStr}')">Zapisz</button>
  `
}

async function saveClientBooking(dateStr) {
  const time = document.getElementById('cal-time').value
  if (!time || !selectedClientsCal.size) return
  if (!canBookAt(dateStr, time)) {
    alert('Nie można zapisać – godzina zablokowana przez zajęcia grupowe lub zmianę SOK')
    return
  }
  if (!calClientBookings[dateStr]) calClientBookings[dateStr] = []
  const { data: clients } = await supabase.from('profiles').select('id, full_name, price_per_training').eq('role','client')
  for (const cid of selectedClientsCal) {
    const c = clients?.find(x => x.id === cid)
    const name = c?.full_name || 'Klient'
    const price = c?.price_per_training || 0
    calClientBookings[dateStr].push({ clientId: cid, name, time, price, id: Date.now() + Math.random() })
  }
  await saveCalendarData()
  selectedDate = null
  renderCalendar()
  renderCalBelow()
}

function timeToMin(t) {
  if (!t) return 0
  const [h, m] = t.split(':').map(Number)
  return h * 60 + (m || 0)
}

function canBookAt(dateStr, time) {
  const min = timeToMin(time)
  const exclusions = calCyclicExclusions[dateStr] || []
  for (const ex of exclusions) {
    if (min >= timeToMin(ex.start) && min < timeToMin(ex.end)) return false
  }
  const markId = calMarks[dateStr]
  if (markId) {
    const sok = calTemplates.find(t => t.id == markId)
    if (sok) {
      if (!sok.trainStart || !sok.trainEnd) return false
      if (min < timeToMin(sok.trainStart) || min >= timeToMin(sok.trainEnd)) return false
    }
  }
  return true
}

function showNearestTrainings() {
  const box = document.getElementById('cal-below')
  const now = new Date()
  const today = toLocalDate(now)
  const upcoming = []
  Object.keys(calClientBookings).sort().forEach(date => {
    if (date >= today) {
      (calClientBookings[date] || []).forEach(b => {
        upcoming.push({ date, ...b })
      })
    }
  })
  upcoming.sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))
  const list = upcoming.slice(0, 8).map(b => `<div class="muted">${b.date} ${b.time} – ${b.name}</div>`).join('')
  box.innerHTML = `<h3 style="margin:0 0 8px">Najbliższe treningi</h3>${list || '<p class="muted">Brak</p>'}`
}

function showDayDetails(dateStr) {
  const box = document.getElementById('cal-below')
  const bookings = calClientBookings[dateStr] || []
  const exclusions = calCyclicExclusions[dateStr] || []
  const markId = calMarks[dateStr]
  const sok = calTemplates.find(t => t.id == markId)
  let html = `<h3 style="margin:0 0 8px">${dateStr}</h3>`
  if (sok) html += `<p>SOK: ${sok.name} (${sok.start||''}–${sok.end||''})${sok.trainStart ? ` · treningi ${sok.trainStart}–${sok.trainEnd}` : ' · brak treningów'}</p>`
  if (exclusions.length) html += `<p style="color:#f87171">Zajęcia grupowe: ${exclusions.map(e => `${e.name} ${e.start}–${e.end}`).join(', ')}</p>`
  if (bookings.length) {
    html += bookings.map(b => `<div style="display:flex;justify-content:space-between;align-items:center;padding:4px 0;border-bottom:1px solid var(--border);">
      <span>${b.time} – ${b.name}</span>
      <span>
        <button class="btn btn-secondary" style="padding:2px 8px;font-size:11px;" onclick="editBooking('${dateStr}','${b.id}')">Edytuj</button>
        <button class="btn btn-secondary" style="background:#ef4444;padding:2px 8px;font-size:11px;" onclick="deleteBooking('${dateStr}','${b.id}')">×</button>
      </span>
    </div>`).join('')
  } else html += '<p class="muted">Brak zapisów</p>'
  box.innerHTML = html
}

function showCalEarnings() {
  const box = document.getElementById('cal-below')
  const year = calYear
  const month = calMonth
  const prefix = `${year}-${String(month+1).padStart(2,'0')}`
  const byClient = {}
  let count = 0, money = 0
  Object.keys(calClientBookings).forEach(date => {
    if (date.startsWith(prefix)) {
      (calClientBookings[date] || []).forEach(b => {
        count++
        money += b.price || 0
        if (!byClient[b.clientId]) byClient[b.clientId] = { name: b.name, count: 0, money: 0 }
        byClient[b.clientId].count++
        byClient[b.clientId].money += b.price || 0
      })
    }
  })
  const sala = count * 30
  const netto = money - sala
  const months = ['Styczeń','Luty','Marzec','Kwiecień','Maj','Czerwiec','Lipiec','Sierpień','Wrzesień','Październik','Listopad','Grudzień']
  const rows = Object.values(byClient).sort((a, b) => a.name.localeCompare(b.name, 'pl'))
  const table = rows.map(r => {
    const rSala = r.count * 30
    const rNetto = r.money - rSala
    return `<tr>
      <td style="padding:4px 6px;border-bottom:1px solid var(--border);">${r.name}</td>
      <td style="padding:4px 6px;border-bottom:1px solid var(--border);text-align:center;">${r.count}</td>
      <td style="padding:4px 6px;border-bottom:1px solid var(--border);text-align:right;">${r.money.toFixed(0)}</td>
      <td style="padding:4px 6px;border-bottom:1px solid var(--border);text-align:right;">${rSala.toFixed(0)}</td>
      <td style="padding:4px 6px;border-bottom:1px solid var(--border);text-align:right;font-weight:600;">${rNetto.toFixed(0)}</td>
    </tr>`
  }).join('')
  box.innerHTML = `
    <h3 style="margin:0 0 8px">Zarobek poglądowy – ${months[month]} ${year}</h3>
    <div class="stats-box">
      <p class="stats-line">Treningi indywidualne: <strong>${count}</strong></p>
      <p class="stats-line">Brutto: <strong>${money.toFixed(0)} zł</strong> | Sala: <strong>${sala.toFixed(0)} zł</strong> | Netto: <strong>${netto.toFixed(0)} zł</strong></p>
      <p class="muted" style="margin-top:6px;">Tylko poglądowo. Aktualne wyniki są w Statystykach.</p>
    </div>
    <table style="width:100%;border-collapse:collapse;margin-top:10px;font-size:13px;">
      <thead>
        <tr style="text-align:left;">
          <th style="padding:4px 6px;border-bottom:1px solid var(--border);">Klient</th>
          <th style="padding:4px 6px;border-bottom:1px solid var(--border);text-align:center;">Ilość</th>
          <th style="padding:4px 6px;border-bottom:1px solid var(--border);text-align:right;">Zarobek</th>
          <th style="padding:4px 6px;border-bottom:1px solid var(--border);text-align:right;">Sala</th>
          <th style="padding:4px 6px;border-bottom:1px solid var(--border);text-align:right;">Netto</th>
        </tr>
      </thead>
      <tbody>${table || '<tr><td colspan="5" class="muted" style="padding:6px;">Brak danych</td></tr>'}</tbody>
    </table>
  `
}

function showCalTrainings() {
  const box = document.getElementById('cal-below')
  const today = toLocalDate(new Date())
  const past = []
  Object.keys(calClientBookings).sort().forEach(date => {
    if (date <= today) {
      (calClientBookings[date] || []).forEach(b => {
        past.push({ date, ...b })
      })
    }
  })
  past.sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time))
  let html = `<h3 style="margin:0 0 8px">Odbyte treningi (kalendarz)</h3>`
  if (!past.length) html += '<p class="muted">Brak</p>'
  else html += past.map(b => `<div style="display:flex;justify-content:space-between;align-items:center;padding:6px 0;border-bottom:1px solid var(--border);">
    <span>${b.date} ${b.time} – ${b.name}</span>
    <span>
      <button class="btn btn-fh" style="padding:2px 8px;font-size:14px;" onclick="confirmCalTraining('${b.date}','${b.id}')">+</button>
      <button class="btn btn-secondary" style="background:#ef4444;padding:2px 8px;font-size:14px;" onclick="deleteBooking('${b.date}','${b.id}')">−</button>
    </span>
  </div>`).join('')
  box.innerHTML = html
}

async function confirmCalTraining(dateStr, bookingId) {
  const list = calClientBookings[dateStr] || []
  const b = list.find(x => x.id == bookingId)
  if (!b) return
  const dateTime = dateStr + 'T' + b.time
  const { data: tr, error } = await supabase.from('trainings').insert({
    training_date: dateTime, type: 'indywidualny', total_price: b.price || 0
  }).select().single()
  if (error) { alert(error.message); return }
  await supabase.from('training_participants').insert({
    training_id: tr.id, client_id: b.clientId, amount: b.price || 0, paid: false
  })
  calClientBookings[dateStr] = list.filter(x => x.id != bookingId)
  if (!calClientBookings[dateStr].length) delete calClientBookings[dateStr]
  await saveCalendarData()
  renderCalendar()
  showCalTrainings()
  loadTrainings()
}

function deleteBooking(dateStr, bookingId) {
  if (!confirm('Usunąć ten zapis?')) return
  const list = calClientBookings[dateStr] || []
  calClientBookings[dateStr] = list.filter(x => x.id != bookingId)
  if (!calClientBookings[dateStr].length) delete calClientBookings[dateStr]
  saveCalendarData()
  renderCalendar()
  renderCalBelow()
}

function editBooking(dateStr, bookingId) {
  const list = calClientBookings[dateStr] || []
  const b = list.find(x => x.id == bookingId)
  if (!b) return
  const newTime = prompt('Nowa godzina (HH:MM):', b.time)
  if (!newTime || !/^\d{2}:\d{2}$/.test(newTime)) return
  if (!canBookAt(dateStr, newTime)) { alert('Godzina zablokowana'); return }
  b.time = newTime
  saveCalendarData()
  renderCalendar()
  showDayDetails(dateStr)
}

function openSokForm() { document.getElementById('sok-form').style.display = 'block' }

function saveSokTemplate() {
  const name = document.getElementById('sok-name').value.trim() || 'Szablon'
  const color = document.getElementById('sok-color').value
  const start = document.getElementById('sok-start').value
  const end = document.getElementById('sok-end').value
  const trainStart = document.getElementById('sok-train-start').value
  const trainEnd = document.getElementById('sok-train-end').value
  calTemplates.push({ id: Date.now(), name, color, start, end, trainStart, trainEnd })
  saveCalendarData()
  renderSokTemplates()
  document.getElementById('sok-form').style.display = 'none'
}

function renderSokTemplates() {
  const el = document.getElementById('sok-templates')
  if (!el) return
  el.innerHTML = calTemplates.map(t => `
    <div class="client-tile ${activeSokTemplate==t.id?'selected':''}" style="background:${t.color};color:#000;min-width:100px" onclick="setActiveSok('${t.id}')">${t.name}</div>
  `).join('') || '<p class="muted">Brak szablonów</p>'
}

function setActiveSok(id) {
  activeSokTemplate = activeSokTemplate == id ? null : id
  renderSokTemplates()
}

function toggleSokOnDay(dateStr) {
  if (calMarks[dateStr] == activeSokTemplate) {
    delete calMarks[dateStr]
  } else {
    calMarks[dateStr] = activeSokTemplate
  }
  saveCalendarData()
  renderCalendar()
}

function openCyclicForm() { document.getElementById('cyclic-form').style.display = 'block' }

function saveCyclicTemplate() {
  const name = document.getElementById('cyclic-name').value.trim() || 'Grupa'
  const start = document.getElementById('cyclic-start').value
  const end = document.getElementById('cyclic-end').value
  calCyclicTemplates.push({ id: Date.now(), name, start, end })
  saveCalendarData()
  renderCyclicTemplates()
  document.getElementById('cyclic-form').style.display = 'none'
}

function toggleCyclicRepeat() {
  window.cyclicRepeatActive = !window.cyclicRepeatActive
  if (window.cyclicRepeatActive) { window.cyclicDeleteActive = false; window.cyclicDeleteCycleActive = false }
  renderCalBelow()
}

function toggleCyclicDelete() {
  window.cyclicDeleteActive = !window.cyclicDeleteActive
  if (window.cyclicDeleteActive) { window.cyclicRepeatActive = false; window.cyclicDeleteCycleActive = false }
  renderCalBelow()
}

function toggleCyclicDeleteCycle() {
  window.cyclicDeleteCycleActive = !window.cyclicDeleteCycleActive
  if (window.cyclicDeleteCycleActive) { window.cyclicRepeatActive = false; window.cyclicDeleteActive = false }
  renderCalBelow()
}

function removeCyclicFromDay(dateStr) {
  if (calCyclicExclusions[dateStr]) {
    delete calCyclicExclusions[dateStr]
    saveCalendarData()
    renderCalendar()
  }
}

function renderCyclicTemplates() {
  const el = document.getElementById('cyclic-templates')
  if (!el) return
  el.innerHTML = calCyclicTemplates.map(t => `
    <div class="client-tile ${activeCyclicTemplate==t.id?'selected':''}" style="min-width:100px" onclick="setActiveCyclic('${t.id}')">${t.name}<br><small>${t.start}-${t.end}</small></div>
  `).join('') || '<p class="muted">Brak szablonów</p>'
}

function setActiveCyclic(id) {
  activeCyclicTemplate = activeCyclicTemplate == id ? null : Number(id)
  window.deleteCycleFrom = null
  window.deleteCycleUntil = null
  renderCyclicTemplates()
  if (window.cyclicDeleteCycleActive && activeCyclicTemplate) {
    showDeleteCycleForm()
  }
}

function showDeleteCycleForm() {
  const untilBox = document.getElementById('cyclic-until')
  if (!untilBox) return
  untilBox.style.display = 'block'
  const t = calCyclicTemplates.find(x => x.id == activeCyclicTemplate)
  untilBox.innerHTML = `
    <div style="padding:10px;border:1px solid var(--border);border-radius:8px;margin-top:8px;">
      <p style="margin:0 0 6px"><strong>Usuń cykl: ${t?.name || ''}</strong></p>
      <p class="muted" style="margin:0 0 8px">Kliknij dzień początkowy i końcowy w kalendarzu albo wybierz daty:</p>
      <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
        <input id="cyclic-del-from" type="date" value="${window.deleteCycleFrom || ''}" />
        <input id="cyclic-del-until" type="date" value="${window.deleteCycleUntil || ''}" />
        <button class="btn btn-primary" onclick="confirmDeleteCycle()">Usuń</button>
      </div>
    </div>
  `
}

function setDeleteCycleDate(dateStr) {
  if (!window.deleteCycleFrom) {
    window.deleteCycleFrom = dateStr
  } else if (!window.deleteCycleUntil) {
    window.deleteCycleUntil = dateStr
    if (window.deleteCycleUntil < window.deleteCycleFrom) {
      const tmp = window.deleteCycleFrom
      window.deleteCycleFrom = window.deleteCycleUntil
      window.deleteCycleUntil = tmp
    }
  } else {
    window.deleteCycleFrom = dateStr
    window.deleteCycleUntil = null
  }
  showDeleteCycleForm()
  renderCalendar()
}

function confirmDeleteCycle() {
  const fromInput = document.getElementById('cyclic-del-from')
  const untilInput = document.getElementById('cyclic-del-until')
  const from = fromInput?.value || window.deleteCycleFrom
  const until = untilInput?.value || window.deleteCycleUntil
  if (!from || !until) { alert('Wybierz datę początkową i końcową'); return }
  if (!activeCyclicTemplate) { alert('Najpierw wybierz kafelkę szablonu'); return }
  const tId = Number(activeCyclicTemplate)
  const start = new Date(from + 'T00:00:00')
  const end = new Date(until + 'T23:59:59')
  let removed = 0
  for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
    const ds = toLocalDate(d)
    if (calCyclicExclusions[ds]) {
      const before = calCyclicExclusions[ds].length
      calCyclicExclusions[ds] = calCyclicExclusions[ds].filter(e => Number(e.templateId) !== tId)
      if (calCyclicExclusions[ds].length < before) removed++
      if (!calCyclicExclusions[ds].length) delete calCyclicExclusions[ds]
    }
  }
  saveCalendarData()
  window.deleteCycleFrom = null
  window.deleteCycleUntil = null
  const untilBox = document.getElementById('cyclic-until')
  if (untilBox) untilBox.style.display = 'none'
  renderCalendar()
  alert(removed ? `Usunięto cykl z ${removed} dni` : 'Brak wykluczeń tego szablonu w wybranym zakresie')
}

function applyCyclicToDay(dateStr) {
  const t = calCyclicTemplates.find(x => x.id == activeCyclicTemplate)
  if (!t) return
  const untilBox = document.getElementById('cyclic-until')
  if (window.cyclicRepeatActive) {
    untilBox.style.display = 'block'
    untilBox.innerHTML = `
      <p style="margin:0 0 6px">Do kiedy powtarzać (${dateStr}):</p>
      <input id="cyclic-until-date" type="date" />
      <button class="btn btn-primary" style="margin-left:6px" onclick="confirmCyclic('${dateStr}')">Zastosuj</button>
    `
  } else {
    addCyclicExclusion(dateStr, t)
    saveCalendarData()
    renderCalendar()
  }
}

function confirmCyclic(startDate) {
  const until = document.getElementById('cyclic-until-date').value
  if (!until) { alert('Wybierz datę'); return }
  const t = calCyclicTemplates.find(x => x.id == activeCyclicTemplate)
  if (!t) return
  const start = new Date(startDate)
  const end = new Date(until)
  const dayOfWeek = start.getDay()
  for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
    if (d.getDay() === dayOfWeek) {
      const ds = toLocalDate(d)
      addCyclicExclusion(ds, t)
    }
  }
  saveCalendarData()
  document.getElementById('cyclic-until').style.display = 'none'
  renderCalendar()
}

function addCyclicExclusion(dateStr, t) {
  if (!calCyclicExclusions[dateStr]) calCyclicExclusions[dateStr] = []
  const exists = calCyclicExclusions[dateStr].some(e => e.templateId == t.id)
  if (!exists) {
    calCyclicExclusions[dateStr].push({ templateId: t.id, name: t.name, start: t.start, end: t.end })
  }
}

// Wywołaj przy wejściu w kalendarz
const origShowView = showView
showView = function(id, el) {
  origShowView(id, el)
  if (id === 'view-kalendarz') initCalendar()
}

async function init() {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) { window.location.href = 'index.html'; return }
  const { data: p } = await supabase.from('profiles').select('full_name, role').eq('id', user.id).single()
  if (p?.role !== 'admin') { window.location.href = 'index.html'; return }
  document.getElementById('admin-name').textContent = p.full_name || user.email
  const { data: cl } = await supabase.from('profiles').select('id, full_name').eq('role','client')
  clientsCache = cl||[]
  loadTrainings()
}
init()
