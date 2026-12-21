const SUPABASE_URL = 'https://zqyqvxonrlccfufqcugt.supabase.co'
const SUPABASE_KEY = 'sb_publishable_u6Qr290l2D-1Mv_ZQSXnCg_uoFM3sRl'
const supabase = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY)

let currentClientId = null
let trainingType = 'indywidualny'
let clientsCache = []
let selectedClients = new Set()
let deleteMode = false
let filters = { from: null, to: null, clients: new Set(), types: new Set() }
let showAllClientsInSort = false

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
    id: crypto.randomUUID(),
    email: null,
    full_name: name,
    role: 'client',
    price_per_training: price
  })

  if (error) { msg.textContent = 'Błąd: ' + error.message; return }
  msg.style.color = '#4ade80'
  msg.textContent = 'Dodano!'
  document.getElementById('client-name').value = ''
  document.getElementById('client-price').value = ''
  setTimeout(() => showView('view-klienci'), 800)
}

async function loadClients() {
  const list = document.getElementById('clients-list')
  list.innerHTML = '<p class="muted">Ładowanie...</p>'
  const { data } = await supabase.from('profiles').select('id, full_name, price_per_training').eq('role','client')
  clientsCache = data || []
  if (!data?.length) { list.innerHTML = '<p class="muted">Brak klientów</p>'; return }
  // Check debts
  const { data: unpaid } = await supabase.from('training_participants').select('client_id').eq('paid', false)
  const debtIds = new Set((unpaid || []).map(u => u.client_id).filter(Boolean))
  console.log('Clients with debt:', [...debtIds])
  list.innerHTML = data.map(c => `
    <div class="client-card ${debtIds.has(c.id)?'has-debt':''}" onclick="openClient('${c.id}')">
      <strong>${c.full_name}</strong>
      <p class="muted" style="margin-top:4px;">${c.price_per_training||0} zł / trening</p>
    </div>
  `).join('')
}

async function openClient(id) {
  currentClientId = id
  showView('view-klient')
  const { data: c } = await supabase.from('profiles').select('*').eq('id',id).single()
  document.getElementById('detail-name').textContent = c.full_name
  document.getElementById('detail-price').textContent = (c.price_per_training||0) + ' zł / trening'
  await renderClientTrainings(id)
}

async function renderClientTrainings(id, groupPaid = false) {
  const { data: trainings } = await supabase.from('training_participants')
    .select('*, trainings(training_date, type)')
    .eq('client_id', id)
    .order('trainings(training_date)', { ascending: false })

  const total = trainings?.length || 0
  const unpaid = (trainings||[]).filter(t => !t.paid)
  const toPay = unpaid.reduce((s,t) => s + (t.amount||0), 0)

  const { data: pkg } = await supabase.from('packages').select('*').eq('client_id',id).order('created_at',{ascending:false}).limit(1).maybeSingle()

  // Current month sum
  const now = new Date()
  const mStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString()
  const mEnd = new Date(now.getFullYear(), now.getMonth()+1, 0, 23, 59, 59).toISOString()
  const monthParts = (trainings||[]).filter(t => t.trainings.training_date >= mStart && t.trainings.training_date <= mEnd)
  const monthSum = monthParts.reduce((s,t) => s + (t.amount||0), 0)

  let stats = `<p>Wszystkie treningi: <strong>${total}</strong></p>
  <p>Ten miesiąc: <strong>${monthSum.toFixed(0)} zł</strong></p>`
  if (pkg && pkg.entries_left > 0) {
    stats += `<p style="color:#4ade80;margin-top:6px;">Karnet: ${pkg.entries_left} / ${pkg.entries_total}</p>`
  } else if (toPay > 0) {
    stats += `<p style="color:#f87171;margin-top:6px;">Do zapłaty: ${toPay.toFixed(2)} zł</p>`
  } else {
    stats += `<p style="color:#4ade80;margin-top:6px;">Rozliczony</p>`
  }
  document.getElementById('detail-stats').innerHTML = stats

  document.getElementById('detail-stats').innerHTML += `
    <button class="btn btn-secondary" style="margin-top:10px;" onclick="togglePaymentHistory('${id}')">Historia płatności</button>
    <div id="payment-history" style="display:none;margin-top:8px;"></div>
  `

  const tList = document.getElementById('client-trainings')
  if (!trainings?.length) {
    tList.innerHTML = '<p class="muted">Brak treningów</p>'
    return
  }

  let html = ''
  const paidOnes = trainings.filter(t => t.paid)
  const unpaidOnes = trainings.filter(t => !t.paid)

  if (groupPaid && paidOnes.length > 1) {
    html += `<div class="group-header" onclick="this.nextElementSibling.style.display = this.nextElementSibling.style.display==='none'?'block':'none'">
      Opłacone (${paidOnes.length}) – kliknij aby rozwinąć
    </div>
    <div style="display:none;margin-left:10px;">`
    html += paidOnes.map(t => formatTrainingLine(t)).join('')
    html += `</div>`
  } else {
    html += paidOnes.map(t => formatTrainingLine(t)).join('')
  }

  html += unpaidOnes.map(t => formatTrainingLine(t, true)).join('')
  tList.innerHTML = html
}

function formatTrainingLine(t, showPayBtn = false) {
  const d = new Date(t.trainings.training_date)
  const time = d.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })
  const date = d.toLocaleDateString('pl-PL')
  const typeColor = t.trainings.type === 'indywidualny' ? '#60a5fa' : t.trainings.type === 'grupa' ? '#fbbf24' : '#22c55e'
  return `<div class="training-card" style="cursor:default;display:flex;justify-content:space-between;align-items:center;">
    <span class="${t.paid ? 'paid' : 'unpaid'}">
      ${date} ${time} – ${t.paid ? 'Opłacony' : 'Do zapłaty'} 
      <span style="color:${typeColor};font-weight:600;">(${t.trainings.type})</span>
    </span>
    ${showPayBtn && !t.paid ? `<button class="btn btn-secondary" style="padding:4px 8px;font-size:12px;background:#22c55e;color:#000;" onclick="markPaid('${t.id}')">Opłać</button>` : ''}
  </div>`
}

async function markPaid(participantId) {
  await supabase.from('training_participants').update({ paid: true }).eq('id', participantId)
  if (currentClientId) await renderClientTrainings(currentClientId)
}

function setType(type) {
  trainingType = type
  document.getElementById('btn-ind').className = type==='indywidualny' ? 'btn btn-primary' : 'btn btn-secondary'
  document.getElementById('btn-group').className = type==='grupa' ? 'btn btn-primary' : 'btn btn-secondary'
  const priceInput = document.getElementById('training-price')
  if (type === 'grupa') {
    priceInput.style.display = 'block'
    priceInput.value = 130
  } else {
    priceInput.style.display = 'none'
    priceInput.value = ''
  }
  selectedClients.clear()
  renderClientTiles()
}

function renderClientTiles() {
  const box = document.getElementById('clients-tiles')
  box.innerHTML = clientsCache.map(c => `
    <div class="client-tile ${selectedClients.has(c.id)?'selected':''}" onclick="toggleClient('${c.id}')">
      ${c.full_name}
    </div>
  `).join('')
}

function toggleClient(id) {
  if (trainingType === 'indywidualny') {
    selectedClients.clear()
    selectedClients.add(id)
  } else {
    if (selectedClients.has(id)) selectedClients.delete(id)
    else selectedClients.add(id)
  }
  renderClientTiles()
}

async function openAddTraining() {
  const { data } = await supabase.from('profiles').select('id, full_name, price_per_training').eq('role','client')
  clientsCache = data || []
  selectedClients.clear()
  const now = new Date()
  now.setMinutes(Math.ceil(now.getMinutes() / 5) * 5)
  document.getElementById('training-date').value = now.toISOString().slice(0,16)
  setType('indywidualny')
  openModal('modal-training')
}

function openAddFH() {
  const now = new Date()
  now.setMinutes(Math.ceil(now.getMinutes() / 5) * 5)
  document.getElementById('fh-date').value = now.toISOString().slice(0,16)
  openModal('modal-fh')
}

async function saveFH() {
  const date = document.getElementById('fh-date').value
  if (!date) return
  await supabase.from('trainings').insert({
    training_date: date,
    type: 'fh',
    total_price: 100
  })
  closeModal('modal-fh')
  loadTrainings()
}

async function saveTraining() {
  const date = document.getElementById('training-date').value
  const selected = [...selectedClients]
  if (!selected.length || !date) { alert('Wybierz osoby i datę'); return }

  let price = 0
  if (trainingType === 'grupa') {
    price = parseFloat(document.getElementById('training-price').value) || 130
  } else {
    const client = clientsCache.find(c => c.id === selected[0])
    price = client?.price_per_training || 0
  }

  const amountPerPerson = price / selected.length

  const { data: tr } = await supabase.from('trainings').insert({
    training_date: date,
    type: trainingType,
    total_price: price
  }).select().single()

  for (const cid of selected) {
    const { data: pkg } = await supabase.from('packages').select('*').eq('client_id',cid).order('created_at',{ascending:false}).limit(1).maybeSingle()
    let paid = false
    if (pkg && pkg.entries_left > 0) {
      await supabase.from('packages').update({ entries_left: pkg.entries_left - 1 }).eq('id', pkg.id)
      paid = true
    }
    await supabase.from('training_participants').insert({
      training_id: tr.id,
      client_id: cid,
      amount: amountPerPerson,
      paid
    })
  }
  closeModal('modal-training')
  loadTrainings()
}

function toggleDeleteMode() {
  deleteMode = !deleteMode
  loadTrainings()
}

async function deleteTraining(id) {
  if (!confirm('Usunąć ten trening?')) return
  await supabase.from('trainings').delete().eq('id', id)
  loadTrainings()
}

function clearSort() {
  filters = { from: null, to: null, clients: new Set(), types: new Set() }
  document.querySelectorAll('.sort-type.active').forEach(b => b.classList.remove('active'))
  loadTrainings()
}

async function loadTrainings() {
  const list = document.getElementById('trainings-list')
  const header = document.querySelector('#view-treningi .btn-secondary[onclick="openSortModal()"]')
  
  if (header) {
    let clearBtn = document.getElementById('clear-sort-btn')
    const hasFilter = filters.from || filters.to || filters.clients.size || filters.types.size
    if (hasFilter && !clearBtn) {
      clearBtn = document.createElement('button')
      clearBtn.id = 'clear-sort-btn'
      clearBtn.className = 'btn btn-secondary'
      clearBtn.style.background = '#ef4444'
      clearBtn.textContent = '×'
      clearBtn.onclick = clearSort
      header.parentNode.insertBefore(clearBtn, header.nextSibling)
    } else if (!hasFilter && clearBtn) {
      clearBtn.remove()
    }
  }

  let query = supabase.from('trainings')
    .select('*, training_participants(client_id, amount, paid, profiles(full_name))')
    .order('training_date', { ascending: false })

  // Default to current month if no custom date filter
  if (!filters.from && !filters.to) {
    const now = new Date()
    const from = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0,10)
    const to = new Date(now.getFullYear(), now.getMonth()+1, 0).toISOString().slice(0,10)
    query = query.gte('training_date', from).lte('training_date', to + 'T23:59:59')
  } else {
    if (filters.from) query = query.gte('training_date', filters.from)
    if (filters.to) query = query.lte('training_date', filters.to + 'T23:59:59')
  }
  if (filters.types.size) query = query.in('type', [...filters.types])

  const { data } = await query
  let filtered = data || []

  if (filters.clients.size) {
    filtered = filtered.filter(t => 
      t.training_participants?.some(p => filters.clients.has(p.client_id))
    )
  }

  // Summary for current month
  const now = new Date()
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString()
  const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59).toISOString()
  const monthTrainings = (data || []).filter(t => t.training_date >= monthStart && t.training_date <= monthEnd)
  const monthCount = monthTrainings.length
  const monthMoney = monthTrainings.reduce((s, t) => s + (t.total_price || 0), 0)
  let summary = document.getElementById('month-summary')
  if (!summary) {
    summary = document.createElement('div')
    summary.id = 'month-summary'
    summary.className = 'muted'
    summary.style.marginBottom = '12px'
    document.querySelector('#view-treningi h2').after(summary)
  }
  summary.textContent = `Ten miesiąc: ${monthCount} treningów • ${monthMoney.toFixed(0)} zł`

  if (!filtered.length) { list.innerHTML = '<p class="muted">Brak treningów dla wybranych filtrów</p>'; return }
  list.innerHTML = filtered.map(t => {
    const names = t.training_participants?.map(p => p.profiles?.full_name).join(', ') || 'FH'
    const d = new Date(t.training_date)
    const time = d.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })
    const typeColor = t.type === 'indywidualny' ? '#60a5fa' : t.type === 'grupa' ? '#fbbf24' : '#22c55e'
    return `<div class="training-card" style="cursor:default;display:flex;justify-content:space-between;align-items:center;">
      <div>
        <strong>${d.toLocaleDateString('pl-PL')} ${time}</strong> – <span style="color:${typeColor};font-weight:600;">${t.type}</span><br>
        <span class="muted">${names} (${t.total_price} zł)</span>
      </div>
      ${deleteMode ? `<button class="btn btn-secondary" style="padding:6px 10px;background:#ef4444;" onclick="deleteTraining('${t.id}')">×</button>` : ''}
    </div>`
  }).join('')
}

async function openSortModal() {
  showAllClientsInSort = false
  const { data } = await supabase.from('trainings').select('training_date')
  const months = new Set()
  ;(data||[]).forEach(t => {
    const d = new Date(t.training_date)
    months.add(d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0'))
  })
  const tiles = document.getElementById('month-tiles')
  tiles.innerHTML = [...months].sort().map(m => {
    const [y, mon] = m.split('-')
    const name = new Date(y, mon-1).toLocaleDateString('pl-PL', { month: 'short', year: 'numeric' })
    return `<div class="month-tile" onclick="selectMonth('${m}')">${name}</div>`
  }).join('')

  renderSortClients()
  openModal('modal-sort')
}

function renderSortClients() {
  const cBox = document.getElementById('sort-clients-tiles')
  if (clientsCache.length > 5 && !showAllClientsInSort) {
    cBox.innerHTML = `<div class="client-tile" onclick="showAllClientsInSort=true; renderSortClients()">Klienci (${clientsCache.length})</div>`
    return
  }
  cBox.innerHTML = clientsCache.map(c => `
    <div class="client-tile ${filters.clients.has(c.id)?'selected':''}" onclick="toggleSortClient('${c.id}')">
      ${c.full_name}
    </div>
  `).join('')
}

function selectMonth(ym) {
  const [y, m] = ym.split('-').map(Number)
  const fromDate = new Date(y, m - 1, 1)
  const toDate = new Date(y, m, 0)
  const pad = n => String(n).padStart(2, '0')
  const from = `${fromDate.getFullYear()}-${pad(fromDate.getMonth()+1)}-${pad(fromDate.getDate())}`
  const to = `${toDate.getFullYear()}-${pad(toDate.getMonth()+1)}-${pad(toDate.getDate())}`
  document.getElementById('sort-from').value = from
  document.getElementById('sort-to').value = to
}

function toggleSortClient(id) {
  if (filters.clients.has(id)) filters.clients.delete(id)
  else filters.clients.add(id)
  renderSortClients()
}

function applySort() {
  filters.from = document.getElementById('sort-from').value || null
  filters.to = document.getElementById('sort-to').value || null
  filters.types = new Set([...document.querySelectorAll('.sort-type.active')].map(b => b.dataset.type))
  closeModal('modal-sort')
  loadTrainings()
}

document.addEventListener('click', e => {
  if (e.target.classList.contains('sort-type')) {
    e.target.classList.toggle('active')
  }
})

function openBuyPackage() {
  document.getElementById('pkg-entries').value = ''
  document.getElementById('pkg-price').value = ''
  openModal('modal-package')
}

async function savePackage() {
  const entries = parseInt(document.getElementById('pkg-entries').value)
  const price = parseFloat(document.getElementById('pkg-price').value) || 0
  if (!entries || !currentClientId) return
  await supabase.from('packages').insert({
    client_id: currentClientId,
    entries_total: entries,
    entries_left: entries,
    price
  })
  closeModal('modal-package')
  openClient(currentClientId)
}

function openEditClient() {
  const name = document.getElementById('detail-name').textContent
  const priceText = document.getElementById('detail-price').textContent
  const price = parseFloat(priceText) || 0
  document.getElementById('edit-name').value = name
  document.getElementById('edit-price').value = price
  openModal('modal-edit')
}

async function saveEditClient() {
  const name = document.getElementById('edit-name').value.trim()
  const price = parseFloat(document.getElementById('edit-price').value) || 0
  if (!name || !currentClientId) return
  const { error } = await supabase.from('profiles').update({
    full_name: name,
    price_per_training: price
  }).eq('id', currentClientId)
  if (error) { alert('Błąd: ' + error.message); return }
  closeModal('modal-edit')
  openClient(currentClientId)
}

async function deleteClient() {
  if (!currentClientId) return
  if (!confirm('Na pewno usunąć tego klienta? Wszystkie jego treningi też znikną.')) return
  await supabase.from('profiles').delete().eq('id', currentClientId)
  closeModal('modal-edit')
  showView('view-klienci')
}

async function openPayDebt() {
  const { data: trainings } = await supabase.from('training_participants').select('amount').eq('client_id', currentClientId).eq('paid', false)
  const toPay = (trainings||[]).reduce((s,t) => s + (t.amount||0), 0)
  document.getElementById('pay-info').textContent = `Do zapłaty: ${toPay.toFixed(2)} zł`
  document.getElementById('pay-amount').value = toPay || ''
  document.getElementById('pay-group').checked = false
  openModal('modal-pay')
}

async function savePayment() {
  const amount = parseFloat(document.getElementById('pay-amount').value) || 0
  const group = document.getElementById('pay-group').checked
  if (!amount || !currentClientId) return

  const { data: unpaid } = await supabase.from('training_participants').select('id, amount').eq('client_id', currentClientId).eq('paid', false).order('id')
  let remaining = amount
  for (const t of unpaid || []) {
    if (remaining <= 0) break
    if (remaining >= t.amount) {
      await supabase.from('training_participants').update({ paid: true }).eq('id', t.id)
      remaining -= t.amount
    }
  }
  closeModal('modal-pay')
  await renderClientTrainings(currentClientId, group)
}

async function undoLastPayment() {
  if (!currentClientId) return
  if (!confirm('Cofnąć ostatnią płatność?')) return

  const { data: paid } = await supabase
    .from('training_participants')
    .select('id')
    .eq('client_id', currentClientId)
    .eq('paid', true)
    .order('id', { ascending: false })
    .limit(5)

  if (!paid || !paid.length) {
    alert('Brak opłaconych treningów do cofnięcia')
    return
  }

  for (const t of paid) {
    await supabase.from('training_participants').update({ paid: false }).eq('id', t.id)
  }

  openClient(currentClientId)
}

async function loadStats() {
  const now = new Date()
  const currentYear = now.getFullYear()
  const currentMonth = now.getMonth()
  window.statsYear = window.statsYear || currentYear

  const year = window.statsYear
  const { data: trainings } = await supabase.from('trainings')
    .select('id, type, total_price, training_date, training_participants(client_id, amount, paid, profiles(full_name))')
    .gte('training_date', year + '-01-01')
    .lte('training_date', year + '-12-31T23:59:59')

  const all = trainings || []
  const byMonth = Array.from({length:12}, () => ({ind:0,grp:0,fh:0,money:0, clients: {}, weeks: {}}))

  all.forEach(t => {
    const d = new Date(t.training_date)
    const m = d.getMonth()
    byMonth[m].money += t.total_price || 0
    if (t.type === 'indywidualny') byMonth[m].ind++
    else if (t.type === 'grupa') byMonth[m].grp++
    else if (t.type === 'fh') byMonth[m].fh++

    const wn = getWeekNumber(d)
    if (!byMonth[m].weeks[wn]) byMonth[m].weeks[wn] = {ind:0,grp:0,fh:0,money:0}
    byMonth[m].weeks[wn].money += t.total_price || 0
    if (t.type === 'indywidualny') byMonth[m].weeks[wn].ind++
    else if (t.type === 'grupa') byMonth[m].weeks[wn].grp++
    else if (t.type === 'fh') byMonth[m].weeks[wn].fh++

    ;(t.training_participants || []).forEach(p => {
      if (!p.client_id) return
      if (!byMonth[m].clients[p.client_id]) {
        byMonth[m].clients[p.client_id] = { name: p.profiles?.full_name || '?', count: 0, paid: 0 }
      }
      byMonth[m].clients[p.client_id].count++
      if (p.paid) byMonth[m].clients[p.client_id].paid += p.amount || 0
    })
  })

  const totalCount = all.length
  const totalMoney = all.reduce((s,t) => s + (t.total_price||0), 0)
  const indTotal = all.filter(t => t.type==='indywidualny').length
  const grpTotal = all.filter(t => t.type==='grupa').length
  const fhTotal = all.filter(t => t.type==='fh').length
  const clubFee = (indTotal + grpTotal) * 30
  const net = totalMoney - clubFee

  // Year tabs
  let yearTabs = ''
  const years = [currentYear, currentYear + 1].filter(y => y >= 2026)
  years.forEach(y => {
    yearTabs += `<button class="btn ${y===year?'btn-primary':'btn-secondary'}" style="padding:6px 12px;margin-right:6px;" onclick="setStatsYear(${y})">${y}</button>`
  })

  let html = `
    <div style="margin-bottom:12px;">${yearTabs}</div>
    <div class="stats-box stats-year">
      <strong>Rok ${year} – podsumowanie</strong>
      <p>Wszystkie treningi: ${totalCount}</p>
      <p>Indywidualne: ${indTotal} &nbsp;|&nbsp; Grupowe: ${grpTotal} &nbsp;|&nbsp; FH: ${fhTotal}</p>
      <p>Całkowity zarobek: <strong>${totalMoney.toFixed(0)} zł</strong></p>
      <p>Składka klubowa: ${clubFee} zł</p>
      <p>Zarobek netto: <strong>${net.toFixed(0)} zł</strong></p>
    </div>
  `

  const months = ['Styczeń','Luty','Marzec','Kwiecień','Maj','Czerwiec','Lipiec','Sierpień','Wrzesień','Październik','Listopad','Grudzień']
  window.monthViews = window.monthViews || {}

  // Show only up to current month (if viewing current year), newest first
  let maxMonth = 11
  let minMonth = 0
  if (year === currentYear) {
    maxMonth = currentMonth
  } else if (year > currentYear) {
    maxMonth = -1 // hide all future months
  }
  if (year === 2026) minMonth = 10 // only Nov + Dec
  for (let i = maxMonth; i >= minMonth; i--) {
    const m = byMonth[i]
    const view = window.monthViews[i] || 'month'
    const mNet = m.money - ((m.ind + m.grp) * 30)
    let topCount = { name: '-', count: 0 }
    let topPaid = { name: '-', paid: 0 }
    Object.values(m.clients).forEach(c => {
      if (c.count > topCount.count) topCount = c
      if (c.paid > topPaid.paid) topPaid = c
    })

    html += `<div class="stats-box" id="month-box-${i}">`
    if (view === 'month') {
      html += `
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <strong style="font-size:17px;">${months[i]}</strong>
          <div style="display:flex;flex-direction:column;gap:4px;">
            <button class="btn btn-secondary" style="padding:6px 10px;font-size:12px;" onclick="toggleMonthView(${i})">Tygodnie</button>
            <button class="btn btn-secondary" style="padding:4px 8px;font-size:11px;" onclick="showCalculations(${i})">Obliczenia</button>
          </div>
        </div>
        <div style="display:flex;gap:12px;margin:8px 0;flex-wrap:wrap;">
          <span style="color:#60a5fa;">Ind: <strong>${m.ind}</strong></span>
          <span style="color:#fbbf24;">Grupa: <strong>${m.grp}</strong></span>
          <span style="color:#22c55e;">FH: <strong>${m.fh}</strong></span>
        </div>
        <p>Zarobek: <strong>${m.money.toFixed(0)} zł</strong> &nbsp;|&nbsp; Netto: <strong style="color:#4ade80;">${mNet.toFixed(0)} zł</strong></p>
        <p class="muted" style="margin-top:6px;">Najwięcej treningów: <strong>${topCount.name}</strong> (${topCount.count})</p>
        <p class="muted">Najwięcej zapłacił: <strong>${topPaid.name}</strong> (${topPaid.paid.toFixed(0)} zł)</p>
      `
    } else {
      html += `
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <button class="btn btn-secondary" style="padding:6px 10px;font-size:12px;" onclick="toggleMonthView(${i})">${months[i]}</button>
          <strong>Tygodnie</strong>
        </div>
      `
      const first = new Date(year, i, 1)
      const last = new Date(year, i + 1, 0)
      const weeks = new Set()
      for (let d = new Date(first); d <= last; d.setDate(d.getDate()+1)) {
        weeks.add(getWeekNumber(d))
      }
      ;[...weeks].sort((a,b)=>a-b).forEach(wn => {
        const w = m.weeks[wn] || {ind:0,grp:0,fh:0,money:0}
        html += `
          <div style="border-top:1px solid var(--border);margin-top:8px;padding-top:8px;">
            <strong>Tydzień ${wn}</strong>
            <div style="display:flex;gap:10px;margin:4px 0;font-size:13px;">
              <span style="color:#60a5fa;">Ind: ${w.ind}</span>
              <span style="color:#fbbf24;">Grupa: ${w.grp}</span>
              <span style="color:#22c55e;">FH: ${w.fh}</span>
              <span>${w.money.toFixed(0)} zł</span>
            </div>
          </div>
        `
      })
    }
    html += `</div>`
  }

  document.getElementById('stats-content').innerHTML = html
}

function setStatsYear(y) {
  window.statsYear = y
  loadStats()
}

function toggleMonthView(i) {
  window.monthViews = window.monthViews || {}
  window.monthViews[i] = window.monthViews[i] === 'weeks' ? 'month' : 'weeks'
  loadStats()
}

async function logout() {
  await supabase.auth.signOut()
  window.location.href = 'index.html'
}

async function init() {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) { window.location.href = 'index.html'; return }
  const { data: p } = await supabase.from('profiles').select('full_name, role').eq('id', user.id).single()
  if (p?.role !== 'admin') { window.location.href = 'index.html'; return }
  document.getElementById('admin-name').textContent = p.full_name || user.email
  const { data: cl } = await supabase.from('profiles').select('id, full_name').eq('role','client')
  clientsCache = cl || []
  loadTrainings()
}

init()
function applyTheme() {
  const theme = localStorage.getItem('theme') || 'dark'
  if (theme === 'light') {
    document.body.classList.add('light')
  } else {
    document.body.classList.remove('light')
  }
}
function toggleTheme() {
  const isLight = !document.body.classList.contains('light')
  if (isLight) {
    document.body.classList.add('light')
    localStorage.setItem('theme', 'light')
  } else {
    document.body.classList.remove('light')
    localStorage.setItem('theme', 'dark')
  }
}
applyTheme()

function getWeekNumber(d) {
  const date = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()))
  const dayNum = date.getUTCDay() || 7
  date.setUTCDate(date.getUTCDate() + 4 - dayNum)
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(),0,1))
  return Math.ceil((((date - yearStart) / 86400000) + 1)/7)
}

async function togglePaymentHistory(clientId) {
  const box = document.getElementById('payment-history')
  if (box.style.display === 'block') { box.style.display = 'none'; return }
  const { data } = await supabase.from('training_participants')
    .select('amount, trainings(training_date)')
    .eq('client_id', clientId)
    .eq('paid', true)
    .order('trainings(training_date)', { ascending: false })
    .limit(15)
  if (!data?.length) { box.innerHTML = '<p class="muted">Brak płatności</p>'; }
  else {
    box.innerHTML = data.map(p => {
      const d = new Date(p.trainings.training_date)
      return `<div class="muted" style="font-size:13px;padding:3px 0;">${d.toLocaleDateString('pl-PL')} – ${p.amount} zł</div>`
    }).join('')
  }
  box.style.display = 'block'
}

async function showCalculations(monthIndex) {
  const year = window.statsYear || new Date().getFullYear()
  const start = new Date(year, monthIndex, 1).toISOString()
  const end = new Date(year, monthIndex + 1, 0, 23, 59, 59).toISOString()

  const { data: trainings } = await supabase.from('trainings')
    .select('id, training_date, type, total_price, training_participants(amount, client_id, profiles(full_name))')
    .gte('training_date', start)
    .lte('training_date', end)
    .order('training_date')

  const months = ['Styczeń','Luty','Marzec','Kwiecień','Maj','Czerwiec','Lipiec','Sierpień','Wrzesień','Październik','Listopad','Grudzień']
  let html = `<div class="stats-box"><strong>Obliczenia – ${months[monthIndex]}</strong>`

  // Normal trainings table
  let totalNet = 0, totalHall = 0, totalAmount = 0
  html += `<table style="width:100%;font-size:13px;margin-top:10px;border-collapse:collapse;">
    <tr style="border-bottom:1px solid var(--border);"><th>Klient</th><th>Data</th><th>Kwota</th><th>Sala</th><th>Netto</th></tr>`

  const fhRows = []
  ;(trainings || []).forEach(t => {
    const participants = t.training_participants || []
    const isFH = t.type === 'fh'
    const isGroup = t.type === 'grupa'
    const hallPerPerson = isFH ? 0 : (isGroup ? 30 / Math.max(participants.length, 1) : 30)

    if (isFH) {
      fhRows.push(t)
      return
    }

    participants.forEach(p => {
      const amount = p.amount || 0
      const hall = hallPerPerson
      const net = amount - hall
      totalAmount += amount
      totalHall += hall
      totalNet += net
      const d = new Date(t.training_date)
      html += `<tr style="border-bottom:1px solid #333;">
        <td>${p.profiles?.full_name||''}</td>
        <td>${d.toLocaleDateString('pl-PL')}</td>
        <td>${amount.toFixed(0)}</td>
        <td>${hall.toFixed(0)}</td>
        <td>${net.toFixed(0)}</td>
      </tr>`
    })
  })

  html += `<tr style="font-weight:bold;"><td colspan="2">SUMA</td><td>${totalAmount.toFixed(0)}</td><td>${totalHall.toFixed(0)}</td><td>${totalNet.toFixed(0)}</td></tr>
    </table>`

  // FH table
  if (fhRows.length) {
    let fhSum = 0
    html += `<h4 style="margin-top:16px;">FH</h4>
      <table style="width:100%;font-size:13px;border-collapse:collapse;">
      <tr style="border-bottom:1px solid var(--border);"><th>Data</th><th>Kwota</th></tr>`
    fhRows.forEach(t => {
      fhSum += t.total_price || 0
      const d = new Date(t.training_date)
      html += `<tr><td>${d.toLocaleDateString('pl-PL')}</td><td>${(t.total_price||0).toFixed(0)}</td></tr>`
    })
    html += `<tr style="font-weight:bold;"><td>SUMA FH</td><td>${fhSum.toFixed(0)}</td></tr></table>`
  }

  html += `<button class="btn btn-secondary" style="margin-top:8px;" onclick="sortCalcByClient(${monthIndex})">Sortuj po kliencie</button>
    <div id="calc-sorted"></div></div>`

  document.getElementById('stats-content').innerHTML = html
}

async function sortCalcByClient(monthIndex) {
  const year = window.statsYear || new Date().getFullYear()
  const start = new Date(year, monthIndex, 1).toISOString()
  const end = new Date(year, monthIndex + 1, 0, 23, 59, 59).toISOString()
  const { data } = await supabase.from('training_participants')
    .select('amount, trainings(type), profiles(full_name)')
    .gte('trainings.training_date', start)
    .lte('trainings.training_date', end)

  const byClient = {}
  ;(data||[]).forEach(r => {
    const name = r.profiles?.full_name || '?'
    if (!byClient[name]) byClient[name] = { count:0, amount:0, hall:0 }
    byClient[name].count++
    byClient[name].amount += r.amount || 0
    if (r.trainings?.type !== 'fh') byClient[name].hall += 30
  })
  let html = `<table style="width:100%;font-size:13px;margin-top:10px;border-collapse:collapse;">
    <tr style="border-bottom:1px solid var(--border);"><th>Klient</th><th>Ilość</th><th>Kwota</th><th>Sala</th><th>Netto</th></tr>`
  Object.entries(byClient).forEach(([name, v]) => {
    const net = v.amount - v.hall
    html += `<tr><td>${name}</td><td>${v.count}</td><td>${v.amount}</td><td>${v.hall}</td><td>${net}</td></tr>`
  })
  html += '</table>'
  document.getElementById('calc-sorted').innerHTML = html
}
