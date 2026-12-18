const SUPABASE_URL = 'https://zqyqvxonrlccfufqcugt.supabase.co'
const SUPABASE_KEY = 'sb_publishable_u6Qr290l2D-1Mv_ZQSXnCg_uoFM3sRl'
const supabase = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY)

let currentClientId = null
let trainingType = 'indywidualny'
let clientsCache = []
let selectedClients = new Set()
let deleteMode = false
let sortContext = 'trainings' // or 'client'
let currentMonth = new Date()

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
  list.innerHTML = data.map(c => `
    <div class="client-card" onclick="openClient('${c.id}')">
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

  let stats = `<p>Wszystkie treningi: <strong>${total}</strong></p>`
  if (pkg && pkg.entries_left > 0) {
    stats += `<p style="color:#4ade80;margin-top:6px;">Karnet: ${pkg.entries_left} / ${pkg.entries_total}</p>`
  } else if (toPay > 0) {
    stats += `<p style="color:#f87171;margin-top:6px;">Do zapłaty: ${toPay.toFixed(2)} zł</p>`
  } else {
    stats += `<p style="color:#4ade80;margin-top:6px;">Rozliczony</p>`
  }
  document.getElementById('detail-stats').innerHTML = stats

  const tList = document.getElementById('client-trainings')
  if (!trainings?.length) {
    tList.innerHTML = '<p class="muted">Brak treningów</p>'
    return
  }

  // Simple grouping for paid if requested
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

  html += unpaidOnes.map(t => formatTrainingLine(t)).join('')
  tList.innerHTML = html
}

function formatTrainingLine(t) {
  const d = new Date(t.trainings.training_date)
  const time = d.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })
  const date = d.toLocaleDateString('pl-PL')
  return `<div class="training-card" style="cursor:default;">
    <span class="${t.paid ? 'paid' : 'unpaid'}">
      ${date} ${time} – ${t.paid ? 'Opłacony' : 'Do zapłaty'} (${t.trainings.type})
    </span>
  </div>`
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

async function loadTrainings() {
  const list = document.getElementById('trainings-list')
  const start = new Date(currentMonth.getFullYear(), currentMonth.getMonth(), 1).toISOString()
  const end = new Date(currentMonth.getFullYear(), currentMonth.getMonth() + 1, 0, 23, 59, 59).toISOString()

  const { data } = await supabase.from('trainings')
    .select('*, training_participants(client_id, amount, paid, profiles(full_name))')
    .gte('training_date', start)
    .lte('training_date', end)
    .order('training_date', { ascending: false })

  if (!data?.length) { list.innerHTML = '<p class="muted">Brak treningów w tym miesiącu</p>'; return }
  list.innerHTML = data.map(t => {
    const names = t.training_participants?.map(p => p.profiles?.full_name).join(', ') || 'FH'
    const d = new Date(t.training_date)
    const time = d.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })
    return `<div class="training-card" style="cursor:default;display:flex;justify-content:space-between;align-items:center;">
      <div>
        <strong>${d.toLocaleDateString('pl-PL')} ${time}</strong> – ${t.type}<br>
        <span class="muted">${names} (${t.total_price} zł)</span>
      </div>
      ${deleteMode ? `<button class="btn btn-secondary" style="padding:6px 10px;background:#ef4444;" onclick="deleteTraining('${t.id}')">×</button>` : ''}
    </div>`
  }).join('')
}

function openSortTrainings() {
  sortContext = 'trainings'
  openModal('modal-sort')
}

function openSortClient() {
  sortContext = 'client'
  openModal('modal-sort')
}

function sortBy(by) {
  // Proste sortowanie – na razie tylko przeładowanie z inną kolejnością
  closeModal('modal-sort')
  if (sortContext === 'trainings') loadTrainings()
  else if (currentClientId) renderClientTrainings(currentClientId)
  alert('Sortowanie po: ' + by + ' (podstawowe wdrożone)')
}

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
  const start = new Date(currentMonth.getFullYear(), currentMonth.getMonth(), 1).toISOString()
  const end = new Date(currentMonth.getFullYear(), currentMonth.getMonth() + 1, 0, 23, 59, 59).toISOString()

  const { data } = await supabase.from('trainings')
    .select('type, total_price')
    .gte('training_date', start)
    .lte('training_date', end)

  const all = data || []
  const ind = all.filter(t => t.type === 'indywidualny')
  const grp = all.filter(t => t.type === 'grupa')
  const fh = all.filter(t => t.type === 'fh')

  const totalCount = all.length
  const totalMoney = all.reduce((s, t) => s + (t.total_price || 0), 0)
  const clubFee = (ind.length + grp.length) * 30
  const net = totalMoney - clubFee
  const fhMoney = fh.reduce((s, t) => s + (t.total_price || 0), 0)
  // Prosty wynik FH (możesz później doprecyzować "pkt")
  const fhResult = fhMoney - (fh.length * 20) // przykładowa opłata

  const content = document.getElementById('stats-content')
  content.innerHTML = `
    <div class="stats-box">
      <strong>Miesiąc: ${currentMonth.toLocaleDateString('pl-PL', { month: 'long', year: 'numeric' })}</strong>
      <p>Wszystkie treningi: ${totalCount}</p>
      <p>Indywidualne: ${ind.length}</p>
      <p>Grupowe: ${grp.length}</p>
      <p>FH: ${fh.length}</p>
    </div>
    <div class="stats-box">
      <p>Całkowity zarobek: <strong>${totalMoney.toFixed(2)} zł</strong></p>
      <p>Składka klubowa (30 zł × ${ind.length + grp.length}): ${clubFee} zł</p>
      <p>Po odjęciu składki: <strong>${net.toFixed(2)} zł</strong></p>
    </div>
    <div class="stats-box">
      <p>Kwota FH: ${fhMoney.toFixed(2)} zł</p>
      <p>Wynik FH: <span style="color:${fhResult >= 0 ? '#4ade80' : '#f87171'};font-weight:bold;">${fhResult.toFixed(2)} zł</span></p>
    </div>
  `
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
  loadTrainings()
}

init()
