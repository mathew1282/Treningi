const SUPABASE_URL = 'https://zqyqvxonrlccfufqcugt.supabase.co'
const SUPABASE_KEY = 'sb_publishable_u6Qr290l2D-1Mv_ZQSXnCg_uoFM3sRl'
const supabase = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY)

let currentClientId = null

function showView(id, el) {
  document.querySelectorAll('.view-section').forEach(v => v.classList.remove('active'))
  document.getElementById(id).classList.add('active')
  document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'))
  if (el) el.classList.add('active')

  if (id === 'view-klienci') loadClients()
  if (id === 'view-treningi') loadTrainings()
}

function openModal(id) { document.getElementById(id).classList.add('open') }
function closeModal(id) { document.getElementById(id).classList.remove('open') }

async function addClient() {
  const name = document.getElementById('client-name').value.trim()
  const price = parseFloat(document.getElementById('client-price').value) || 0
  const msg = document.getElementById('add-client-msg')
  if (!name) { msg.textContent = 'Podaj imię i nazwisko'; return }

  // Tworzymy użytkownika z losowym emailem (albo możesz dodać pole email)
  const email = name.toLowerCase().replace(/\s+/g, '.') + '@sok.local'
  const password = Math.random().toString(36).slice(-8)

  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { data: { full_name: name } }
  })
  if (error) { msg.textContent = error.message; return }

  setTimeout(async () => {
    await supabase.from('profiles').update({
      role: 'client',
      full_name: name,
      price_per_training: price
    }).eq('email', email)
    msg.style.color = '#4ade80'
    msg.textContent = 'Klient dodany!'
    document.getElementById('client-name').value = ''
    document.getElementById('client-price').value = ''
  }, 600)
}

async function loadClients() {
  const list = document.getElementById('clients-list')
  list.innerHTML = '<p class="muted">Ładowanie...</p>'
  const { data } = await supabase.from('profiles').select('id, full_name, price_per_training').eq('role', 'client')
  if (!data || !data.length) {
    list.innerHTML = '<p class="muted">Brak klientów</p>'
    return
  }
  list.innerHTML = data.map(c => `
    <div class="client-card" onclick="openClient('${c.id}')">
      <strong>${c.full_name}</strong>
      <p class="muted" style="margin-top:4px;">${c.price_per_training || 0} zł / trening</p>
    </div>
  `).join('')
}

async function openClient(id) {
  currentClientId = id
  showView('view-klient-szczegoly')
  const { data: client } = await supabase.from('profiles').select('*').eq('id', id).single()
  document.getElementById('detail-name').textContent = client.full_name
  document.getElementById('detail-price').textContent = (client.price_per_training || 0) + ' zł / trening'

  // Karnet
  const { data: pkg } = await supabase.from('packages').select('*').eq('client_id', id).order('created_at', { ascending: false }).limit(1).single()
  const pkgDiv = document.getElementById('detail-package')
  if (pkg && pkg.entries_left > 0) {
    pkgDiv.innerHTML = `<p style="color:#4ade80;margin:8px 0;">Karnet: ${pkg.entries_left} / ${pkg.entries_total} wejść</p>`
  } else {
    pkgDiv.innerHTML = `<p class="muted" style="margin:8px 0;">Brak aktywnego karnetu</p>`
  }

  // Bilans
  const { data: trainings } = await supabase.from('trainings').select('*').eq('client_id', id)
  const unpaid = (trainings || []).filter(t => !t.paid)
  const toPay = unpaid.length * (client.price_per_training || 0)
  document.getElementById('detail-balance').innerHTML = toPay > 0
    ? `<p style="color:#f87171;margin:8px 0;">Do zapłaty: ${toPay} zł (${unpaid.length} treningów)</p>`
    : `<p style="color:#4ade80;margin:8px 0;">Rozliczony</p>`

  // Lista treningów
  const tList = document.getElementById('client-trainings')
  if (!trainings || !trainings.length) {
    tList.innerHTML = '<p class="muted">Brak treningów</p>'
  } else {
    tList.innerHTML = trainings.map(t => `
      <div style="background:#111;padding:10px;border-radius:8px;margin-bottom:6px;font-size:14px;">
        ${new Date(t.training_date).toLocaleString('pl-PL')} – ${t.paid ? 'Opłacony' : 'Do zapłaty'}
      </div>
    `).join('')
  }
}

async function openAddTraining() {
  const { data } = await supabase.from('profiles').select('id, full_name').eq('role', 'client')
  const sel = document.getElementById('training-client')
  sel.innerHTML = (data || []).map(c => `<option value="${c.id}">${c.full_name}</option>`).join('')
  document.getElementById('training-date').value = new Date().toISOString().slice(0, 16)
  openModal('modal-training')
}

async function saveTraining() {
  const clientId = document.getElementById('training-client').value
  const date = document.getElementById('training-date').value
  if (!clientId || !date) return

  const { data: client } = await supabase.from('profiles').select('price_per_training').eq('id', clientId).single()
  const { data: pkg } = await supabase.from('packages').select('*').eq('client_id', clientId).order('created_at', { ascending: false }).limit(1).single()

  let paid = false
  if (pkg && pkg.entries_left > 0) {
    await supabase.from('packages').update({ entries_left: pkg.entries_left - 1 }).eq('id', pkg.id)
    paid = true
  }

  await supabase.from('trainings').insert({
    client_id: clientId,
    training_date: date,
    price: client.price_per_training || 0,
    paid
  })
  closeModal('modal-training')
  loadTrainings()
}

async function loadTrainings() {
  const list = document.getElementById('trainings-list')
  const { data } = await supabase.from('trainings').select('*, profiles(full_name)').order('training_date', { ascending: false })
  if (!data || !data.length) {
    list.innerHTML = '<p class="muted">Brak treningów</p>'
    return
  }
  list.innerHTML = data.map(t => `
    <div style="background:#161616;border:1px solid #2a2a2a;border-radius:12px;padding:12px;margin-bottom:8px;">
      <strong>${t.profiles?.full_name || 'Klient'}</strong>
      <p class="muted" style="margin-top:4px;">${new Date(t.training_date).toLocaleString('pl-PL')}</p>
    </div>
  `).join('')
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

async function logout() {
  await supabase.auth.signOut()
  window.location.href = 'index.html'
}

async function init() {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) { window.location.href = 'index.html'; return }
  const { data: profile } = await supabase.from('profiles').select('full_name, role').eq('id', user.id).single()
  if (!profile || profile.role !== 'admin') { window.location.href = 'index.html'; return }
  document.getElementById('admin-name').textContent = profile.full_name || user.email
}

init()
