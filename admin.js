const SUPABASE_URL = 'https://zqyqvxonrlccfufqcugt.supabase.co'
const SUPABASE_KEY = 'sb_publishable_u6Qr290l2D-1Mv_ZQSXnCg_uoFM3sRl'
const supabase = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY)

function showView(id, el) {
  document.querySelectorAll('.view-section').forEach(v => v.classList.remove('active'))
  document.getElementById(id).classList.add('active')
  document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'))
  if (el) el.classList.add('active')

  if (id === 'view-klienci') loadClients()
}

async function loadClients() {
  const list = document.getElementById('clients-list')
  list.innerHTML = '<p class="muted">Ładowanie...</p>'
  const { data, error } = await supabase.from('profiles').select('full_name, email').eq('role', 'client')
  if (error || !data || data.length === 0) {
    list.innerHTML = '<p class="muted">Brak klientów</p>'
    return
  }
  list.innerHTML = data.map(c => `
    <div style="background:#161616;border:1px solid #2a2a2a;border-radius:12px;padding:12px;margin-bottom:8px;">
      <strong>${c.full_name || 'Bez imienia'}</strong>
      <p style="color:#888;font-size:13px;margin-top:4px;">${c.email}</p>
    </div>
  `).join('')
}

async function addUser() {
  const fullName = document.getElementById('new-fullname').value.trim()
  const email = document.getElementById('new-email').value.trim()
  const password = document.getElementById('new-password').value
  const role = document.getElementById('new-role').value
  const msg = document.getElementById('add-user-msg')
  msg.textContent = ''

  if (!fullName || !email || !password) {
    msg.textContent = 'Wypełnij wszystkie pola'
    return
  }

  const { error } = await supabase.auth.signUp({
    email,
    password,
    options: { data: { full_name: fullName } }
  })

  if (error) {
    msg.textContent = 'Błąd: ' + error.message
    return
  }

  setTimeout(async () => {
    await supabase.from('profiles').update({ role, full_name: fullName }).eq('email', email)
    msg.style.color = '#4ade80'
    msg.textContent = 'Użytkownik dodany!'
    document.getElementById('new-fullname').value = ''
    document.getElementById('new-email').value = ''
    document.getElementById('new-password').value = ''
  }, 800)
}

async function logout() {
  await supabase.auth.signOut()
  window.location.href = 'index.html'
}

async function init() {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    window.location.href = 'index.html'
    return
  }
  const { data: profile } = await supabase.from('profiles').select('full_name, role').eq('id', user.id).single()
  if (!profile || profile.role !== 'admin') {
    window.location.href = 'index.html'
    return
  }
  document.getElementById('admin-name').textContent = profile.full_name || user.email
}

init()
