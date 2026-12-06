const DB_KEY = 'gusti_grafis_pos_v5';
const PAGE_SIZE = 7;
const DEFAULT_SUPABASE_CONFIG = {
  url: 'https://vztuuwygefhnywdpkwzu.supabase.co',
  anonKey: 'sb_publishable_IqzRlDWAy6HO7_dcnnttrA_CWdPUN5V'
};

let supabaseClientInstance = null;
let supabaseClientSignature = '';
let supabaseSyncTimer = null;
let supabaseRealtimeChannel = null;
let supabasePollTimer = null;
let lastKnownRemoteUpdatedAt = '';
let pendingCloudSync = false;
let isPullingFromCloud = false;
const CLIENT_SYNC_ID = 'dev-' + Math.random().toString(36).slice(2, 10) + '-' + Date.now().toString(36);

let ordersPage = 1;
let productsPage = 1;
let customersPage = 1;
let kulakanPage = 1;
let suppliersPage = 1;
let salesReportPage = 1;
let finPage = 1;
let activeReceiptOrderId = null;
let activeReceiptFormat = 'thermal';
let customerSubtab = 'reg';
let lastNotaCalcSummary = null;

const THEME_PRESETS = {
  lavender: { primary: '#7C3AED', secondary: '#6366F1', accent: '#D97706' },
  purple:   { primary: '#9333EA', secondary: '#7E22CE', accent: '#EAB308' },
  blue:     { primary: '#2563EB', secondary: '#0284C7', accent: '#F59E0B' },
  green:    { primary: '#059669', secondary: '#0D9488', accent: '#D97706' },
  navy:     { primary: '#1E3A8A', secondary: '#1D4ED8', accent: '#F59E0B' },
  gold:     { primary: '#B45309', secondary: '#D97706', accent: '#7C3AED' },
  gray:     { primary: '#475569', secondary: '#334155', accent: '#7C3AED' }
};

// SHA-256 Hash Helper (Client-side hash for password verification & storage)
async function sha256Hex(text) {
  const enc = new TextEncoder().encode(String(text));
  const buf = await crypto.subtle.digest('SHA-256', enc);
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
}

const DEFAULT_SUPERADMIN_PASSWORD_HASH = '240be518fabd2724ddb6f04eeb1da5967448d7e831c08c8fa822809f74c720a9'; // SHA-256('admin123')

function getDefaultSuperadminUser() {
  return {
    id: 'usr-superadmin',
    fullname: 'Superadmin',
    username: 'admin',
    role: 'Superadmin',
    passwordHash: DEFAULT_SUPERADMIN_PASSWORD_HASH,
    active: true,
    createdAt: new Date().toISOString()
  };
}

function ensureDefaultSuperadmin(targetDb = db) {
  if (!targetDb) return;
  if (!Array.isArray(targetDb.users)) targetDb.users = [];
  const existing = targetDb.users.find(u => (u.username || '').toLowerCase() === 'admin');
  if (!existing) {
    targetDb.users.unshift(getDefaultSuperadminUser());
  } else {
    if (!existing.passwordHash) existing.passwordHash = DEFAULT_SUPERADMIN_PASSWORD_HASH;
    if (existing.id === 'usr-superadmin' || existing.role !== 'Superadmin') {
      if (!targetDb.users.some(u => u.role === 'Superadmin')) {
        existing.role = 'Superadmin';
      }
    }
    if (existing.active === false && existing.id === 'usr-superadmin') existing.active = true;
  }
}

function todayIsoDate() {
  return new Date().toISOString().split('T')[0];
}

function getDefaultDatabase() {
  return {
    darkMode: false,
    loggedInUserId: null,
    dailyCapital: 0,
    dailyWithdraw: 0,
    lastSyncedAt: new Date().toISOString(),
    supabaseConfig: { ...DEFAULT_SUPABASE_CONFIG },
    theme: { primary: '#7C3AED', secondary: '#6366F1', accent: '#D97706', preset: 'lavender' },
    store: {
      name: 'Gusti Grafis',
      wa: '081227225545',
      address: 'Jl. Pasundan Komplek Yuka I Blok E No. 3 RT. 28 RW. 6, Kalidoni, Palembang',
      bankInfo: 'BCA / DANA / QRIS Gusti Grafis',
      bankAccounts: [],
      footerNote: 'Terima kasih telah mempercayakan pekerjaan cetak Anda di Gusti Grafis.',
      logoUrl: ''
    },
    users: [getDefaultSuperadminUser()],
    paymentMethods: [
      { id: 'pm1', name: 'Tunai', type: 'Tunai', active: true },
      { id: 'pm2', name: 'E-Wallet (DANA / OVO / GoPay)', type: 'E-Wallet', active: true },
      { id: 'pm3', name: 'QRIS Gusti Grafis', type: 'QRIS', active: true },
      { id: 'pm4', name: 'Transfer Bank', type: 'Transfer', active: true }
    ],
    categories: ['Spanduk & Banner', 'Nota & Buku NCR', 'Stiker & Label', 'Undangan & Kartu', 'Brosur & Kertas', 'Jasa Desain'],
    paperPresets: [
      { id: 'pp1', name: 'Plano (65 x 100 cm)', w: 65, h: 100 },
      { id: 'pp2', name: 'Folio / F4 (21.5 x 33 cm)', w: 21.5, h: 33 },
      { id: 'pp3', name: 'A3+ (32 x 48 cm)', w: 32, h: 48 },
      { id: 'pp4', name: 'A4 (21 x 29.7 cm)', w: 21, h: 29.7 }
    ],
    ncrMaterials: [
      { id: 'folio', label: 'Folio', name: 'Folio HVS', pricePerRim: 55000, active: true },
      { id: 'ncr_top', label: 'NCR TOP', name: 'NCR TOP', pricePerRim: 23000, active: true },
      { id: 'ncr_mid', label: 'NCR MID', name: 'NCR MID', pricePerRim: 22000, active: true },
      { id: 'ncr_bot', label: 'NCR BOT', name: 'NCR BOT', pricePerRim: 20000, active: true },
      { id: 'custom_1', label: 'Custom 1', name: 'NCR KUNING', pricePerRim: 21500, active: true },
      { id: 'custom_2', label: 'Custom 2', name: 'NCR HIJAU', pricePerRim: 21500, active: false },
      { id: 'custom_3', label: 'Custom 3', name: 'NCR PINK', pricePerRim: 21500, active: false },
      { id: 'custom_4', label: 'Custom 4', name: 'NCR BIRU', pricePerRim: 21500, active: false }
    ],
    ncrPlySelections: ['ncr_top', 'ncr_bot', 'ncr_mid', 'custom_1', 'custom_2'],
    hppComponents: [
      { id: 'hpp-1', name: 'Bahan Kertas / Media', category: 'Bahan utama', qty: 1, unit: 'Rim', unitPrice: 65000 },
      { id: 'hpp-2', name: 'Tinta & Jasa Cetak', category: 'Jasa cetak', qty: 1, unit: 'Paket', unitPrice: 35000 },
      { id: 'hpp-3', name: 'Finishing & Lem', category: 'Finishing', qty: 1, unit: 'Paket', unitPrice: 15000 }
    ],
    calcHistory: [],
    aiTopics: [
      { id: 'ait-1', order: 1, active: true, icon: 'fa-calculator', title: 'Kalkulator Modal Percetakan', desc: 'Hitung HPP, kertas, tinta, dan margin cetak.', prompt: 'Bantu saya menghitung HPP dan harga jual yang tepat untuk pesanan percetakan di Gusti Grafis.' },
      { id: 'ait-2', order: 2, active: true, icon: 'fa-file-lines', title: 'Perhitungan Kertas', desc: 'Susunan plano, folio, dan efisiensi potong.', prompt: 'Bantu hitung kebutuhan kertas dan susunan potongan terbaik untuk pekerjaan cetak berikut:' },
      { id: 'ait-3', order: 3, active: true, icon: 'fa-bullhorn', title: 'Pembuatan Kata Promosi', desc: 'Copywriting WA, brosur, dan spanduk.', prompt: 'Buatkan kata promosi percetakan Gusti Grafis yang menarik untuk WhatsApp dan media sosial.' },
      { id: 'ait-4', order: 4, active: true, icon: 'fa-chart-pie', title: 'Analisis Penjualan', desc: 'Evaluasi produk terlaris & strategi omzet.', prompt: 'Bantu analisis strategi peningkatan penjualan dan repeat order pelanggan percetakan.' }
    ],
    products: [],
    stockMovements: [],
    inventoryLayers: [],
    supplierProducts: [],
    promos: [],
    customers: [],
    suppliers: [],
    orders: [],
    paymentHistory: [],
    kulakan: [],
    finance: [],
    activityLogs: [],
    posDrafts: [
      {
        id: 'draft-1',
        label: 'Draft #1',
        customerName: '',
        customerWa: '',
        deadline: '',
        note: '',
        prodStatus: 'Cetak',
        promoId: '',
        paymentMethod: 'Tunai',
        paidAmount: 0,
        items: []
      }
    ],
    activeDraftId: 'draft-1'
  };
}

function loadDatabase() {
  try {
    const raw = localStorage.getItem(DB_KEY);
    if (!raw) {
      const def = getDefaultDatabase();
      localStorage.setItem(DB_KEY, JSON.stringify(def));
      return def;
    }
    const parsed = JSON.parse(raw);
    const def = getDefaultDatabase();
    const merged = {
      ...def,
      ...parsed,
      inventoryLayers: Array.isArray(parsed.inventoryLayers) ? parsed.inventoryLayers : [],
      supplierProducts: Array.isArray(parsed.supplierProducts) ? parsed.supplierProducts : [],
      store: {
        ...def.store,
        ...(parsed.store || {}),
        bankAccounts: Array.isArray(parsed.store?.bankAccounts) ? parsed.store.bankAccounts : []
      },
      theme: { ...def.theme, ...(parsed.theme || {}) },
      supabaseConfig: {
        url: parsed.supabaseConfig?.url || def.supabaseConfig.url,
        anonKey: parsed.supabaseConfig?.anonKey || def.supabaseConfig.anonKey
      }
    };
    ensureDefaultSuperadmin(merged);
    if (!Array.isArray(merged.ncrMaterials)) merged.ncrMaterials = [...def.ncrMaterials];
    if (!merged.ncrMaterials.some(m => m.id === 'custom_4')) {
      merged.ncrMaterials.push({ id: 'custom_4', label: 'Custom 4', name: 'NCR BIRU', pricePerRim: 21500, active: false });
    }
    return merged;
  } catch (e) {
    return getDefaultDatabase();
  }
}

let db = loadDatabase();

function saveDatabase(skipCloudSync = false) {
  try {
    db.lastSyncedAt = new Date().toISOString();
    localStorage.setItem(DB_KEY, JSON.stringify(db));
    updateCartBadge();
    updateUnpaidBadge();
    updateSyncIndicator('Tersimpan');
    if (!skipCloudSync) scheduleSupabaseSync();
  } catch (e) {
    updateSyncIndicator('Gagal Menyimpan');
  }
}

function updateSyncIndicator(label) {
  const el = document.getElementById('sync-status-text');
  if (el) el.textContent = label;
}

function logActivity(action, detail) {
  const u = getCurrentUser();
  db.activityLogs.unshift({
    id: 'log-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
    time: new Date().toLocaleString('id-ID'),
    actor: u ? `${u.fullname} (${u.role})` : 'Sistem',
    action,
    detail
  });
  if (db.activityLogs.length > 150) db.activityLogs.length = 150;
}

// =========================================================================
// ROLE-BASED ACCESS CONTROL & HAK AKSES PER AKUN
// =========================================================================
const ALL_APP_TABS = [
  { key: 'dashboard', label: 'Dashboard', icon: 'fa-gauge-high' },
  { key: 'penjualan', label: 'Kasir / Penjualan', icon: 'fa-cash-register' },
  { key: 'pesanan', label: 'Pesanan & Tagihan', icon: 'fa-receipt' },
  { key: 'penjualan_lap', label: 'Laporan Penjualan', icon: 'fa-chart-line' },
  { key: 'produk', label: 'Produk & Barcode', icon: 'fa-boxes-stacked' },
  { key: 'customer', label: 'Customer / Pembeli', icon: 'fa-users' },
  { key: 'supplier', label: 'Supplier', icon: 'fa-building-user' },
  { key: 'promo', label: 'Promo & Diskon', icon: 'fa-ticket' },
  { key: 'laporan', label: 'Laporan Keuangan', icon: 'fa-file-invoice-dollar' },
  { key: 'data', label: 'Data & Kalkulator Cetak', icon: 'fa-calculator' },
  { key: 'ai', label: 'Asisten AI', icon: 'fa-wand-magic-sparkles' },
  { key: 'pengaturan', label: 'Pengaturan', icon: 'fa-sliders' }
];

const ALL_ACTION_PERMS = [
  { key: 'cancelOrder', label: 'Batalkan Pesanan & Reversal Stok', icon: 'fa-ban' },
  { key: 'deleteData', label: 'Hapus Data (Pelanggan, Produk, Keuangan)', icon: 'fa-trash' },
  { key: 'editPaymentDown', label: 'Ubah / Kurangi Pembayaran Tersimpan', icon: 'fa-money-bill-transfer' }
];

const KASIR_ALLOWED_TABS = ['dashboard', 'penjualan', 'pesanan', 'customer'];

function getDefaultAllowedTabs(role) {
  if (role === 'Superadmin' || role === 'Admin') return ALL_APP_TABS.map(t => t.key);
  return [...KASIR_ALLOWED_TABS];
}

function getDefaultActionPerms(role) {
  const full = role === 'Superadmin' || role === 'Admin';
  return { cancelOrder: full, deleteData: full, editPaymentDown: full };
}

function getCurrentUser() {
  return db.users.find(u => u.id === db.loggedInUserId) || null;
}

function isAdminUser() {
  const u = getCurrentUser();
  return Boolean(u && (u.role === 'Admin' || u.role === 'Superadmin'));
}

function getUserAllowedTabs(user = getCurrentUser()) {
  if (!user) return [];
  if (user.role === 'Superadmin') return ALL_APP_TABS.map(t => t.key);
  if (Array.isArray(user.allowedTabs)) return user.allowedTabs;
  return getDefaultAllowedTabs(user.role);
}

function hasActionPermission(permKey, user = getCurrentUser()) {
  if (!user) return false;
  if (user.role === 'Superadmin') return true;
  if (user.actionPerms && typeof user.actionPerms[permKey] === 'boolean') {
    return user.actionPerms[permKey];
  }
  return Boolean(getDefaultActionPerms(user.role)[permKey]);
}

function getDefaultModulePermissions(role) {
  const isFull = role === 'Superadmin' || role === 'Admin';
  const perms = {};
  ALL_APP_TABS.forEach(t => {
    const allowed = isFull || KASIR_ALLOWED_TABS.includes(t.key);
    perms[t.key] = {
      view: allowed,
      create: isFull || (allowed && ['penjualan', 'pesanan', 'customer'].includes(t.key)),
      edit: isFull || (allowed && ['penjualan', 'pesanan', 'customer'].includes(t.key)),
      delete: isFull
    };
  });
  return perms;
}

function getUserModulePermissions(user = getCurrentUser()) {
  if (!user) return {};
  if (user.role === 'Superadmin') return getDefaultModulePermissions('Superadmin');
  const base = getDefaultModulePermissions(user.role);
  const custom = user.permissions || {};
  const merged = {};
  ALL_APP_TABS.forEach(t => {
    const legacyAllowed = Array.isArray(user.allowedTabs) ? user.allowedTabs.includes(t.key) : base[t.key].view;
    merged[t.key] = {
      view: typeof custom[t.key]?.view === 'boolean' ? custom[t.key].view : legacyAllowed,
      create: typeof custom[t.key]?.create === 'boolean' ? custom[t.key].create : (legacyAllowed && base[t.key].create),
      edit: typeof custom[t.key]?.edit === 'boolean' ? custom[t.key].edit : (legacyAllowed && base[t.key].edit),
      delete: typeof custom[t.key]?.delete === 'boolean' ? custom[t.key].delete : (legacyAllowed && base[t.key].delete)
    };
  });
  return merged;
}

function hasModulePermission(tabKey, action = 'view', user = getCurrentUser()) {
  if (!user) return false;
  if (user.role === 'Superadmin') return true;
  const perms = getUserModulePermissions(user);
  return Boolean(perms[tabKey]?.[action]);
}

function canAccessTab(tabName) {
  return hasModulePermission(tabName, 'view');
}

function canManageAccounts() {
  const u = getCurrentUser();
  if (!u) return false;
  if (u.role === 'Superadmin') return true;
  if (u.role === 'Admin') return Boolean(u.canManagePermissions);
  return false;
}

function enforceRbacMenuVisibility() {
  const u = getCurrentUser();
  if (!u) return;
  document.querySelectorAll('#sidebar-nav-list [data-tab]').forEach(el => {
    const tab = el.dataset.tab;
    if (canAccessTab(tab)) el.classList.remove('hidden');
    else el.classList.add('hidden');
  });
}

// =========================================================================
// TEMA GLOBAL (CSS VARIABLES + PRESETS + LIGHT/DARK MODE)
// =========================================================================
function applyGlobalTheme() {
  const html = document.documentElement;
  const icon = document.getElementById('theme-icon');
  if (db.darkMode) {
    html.classList.add('dark');
    if (icon) icon.className = 'fa-solid fa-sun';
  } else {
    html.classList.remove('dark');
    if (icon) icon.className = 'fa-solid fa-moon';
  }

  const t = db.theme || THEME_PRESETS.lavender;
  const primary = t.primary || '#7C3AED';
  const secondary = t.secondary || '#6366F1';
  const accent = t.accent || '#D97706';
  const root = document.documentElement.style;
  root.setProperty('--color-primary', primary);
  root.setProperty('--color-secondary', secondary);
  root.setProperty('--color-accent', accent);
  root.setProperty('--color-border', db.darkMode ? `color-mix(in srgb, ${primary} 35%, transparent)` : `color-mix(in srgb, ${primary} 24%, #E2E8F0)`);
  root.setProperty('--color-background', db.darkMode ? '#0F0D1D' : `color-mix(in srgb, ${primary} 6%, #F8FAFC)`);

  const pPicker = document.getElementById('theme-primary-picker');
  const pHex = document.getElementById('theme-primary-hex');
  const sPicker = document.getElementById('theme-secondary-picker');
  const sHex = document.getElementById('theme-secondary-hex');
  const aPicker = document.getElementById('theme-accent-picker');
  const aHex = document.getElementById('theme-accent-hex');
  if (pPicker) pPicker.value = t.primary || '#7C3AED';
  if (pHex) pHex.value = t.primary || '#7C3AED';
  if (sPicker) sPicker.value = t.secondary || '#6366F1';
  if (sHex) sHex.value = t.secondary || '#6366F1';
  if (aPicker) aPicker.value = t.accent || '#D97706';
  if (aHex) aHex.value = t.accent || '#D97706';
}

function applyThemePreset(presetKey) {
  const preset = THEME_PRESETS[presetKey] || THEME_PRESETS.lavender;
  db.theme = { ...db.theme, ...preset, preset: presetKey };
  applyGlobalTheme();
  if (getCurrentUser()) manualRefreshAll(null, true);
}

function syncColorHex(key, val) {
  db.theme[key] = val;
  const hexInp = document.getElementById(`theme-${key}-hex`);
  if (hexInp) hexInp.value = val;
  applyGlobalTheme();
  if (getCurrentActiveTabName() === 'dashboard') renderDashboard();
}

function syncColorPicker(key, val) {
  if (/^#[0-9A-Fa-f]{6}$/.test(val)) {
    db.theme[key] = val;
    const pk = document.getElementById(`theme-${key}-picker`);
    if (pk) pk.value = val;
    applyGlobalTheme();
    if (getCurrentActiveTabName() === 'dashboard') renderDashboard();
  }
}

function saveGlobalThemeSettings() {
  logActivity('Tema Global', `Memperbarui warna tema (${db.theme.primary}, ${db.theme.secondary}, ${db.theme.accent})`);
  saveDatabase();
  showPopup('Tema Global Disimpan', 'Warna tema diterapkan secara konsisten ke seluruh halaman dan perangkat.', 'success');
}

function toggleDarkMode() {
  db.darkMode = !db.darkMode;
  saveDatabase();
  applyGlobalTheme();
  if (getCurrentActiveTabName() === 'dashboard') renderDashboard();
  if (getCurrentActiveTabName() === 'data') calculatePaperImposition();
}

// =========================================================================
// HELPER FORMAT RUPIAH, POPUP & MODAL
// =========================================================================
function formatRupiah(num) {
  const n = Math.round(Number(num) || 0);
  return 'Rp ' + n.toLocaleString('id-ID');
}

function showPopup(title, message, type = 'success') {
  const container = document.getElementById('toast-container');
  const colors = {
    success: 'bg-emerald-600 text-white border-emerald-400',
    error: 'bg-rose-600 text-white border-rose-400',
    warning: 'bg-amber-500 text-slate-950 border-amber-300',
    info: 'theme-primary-btn text-white border-white/30'
  };
  const icons = {
    success: 'fa-circle-check',
    error: 'fa-circle-xmark',
    warning: 'fa-triangle-exclamation',
    info: 'fa-circle-info'
  };
  const el = document.createElement('div');
  el.className = `pointer-events-auto p-3.5 rounded-2xl border shadow-xl flex items-start gap-3 transition-all duration-300 ${colors[type] || colors.info}`;
  el.innerHTML = `
    <i class="fa-solid ${icons[type] || icons.info} text-base mt-0.5"></i>
    <div class="flex-1 min-w-0">
      <div class="font-extrabold text-xs">${title}</div>
      <div class="text-[11px] opacity-95 mt-0.5 leading-snug">${message}</div>
    </div>
  `;
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transform = 'translateX(20px)';
    setTimeout(() => el.remove(), 300);
  }, 3400);
}

function openModal(id) {
  const m = document.getElementById(id);
  if (m) {
    m.classList.remove('hidden');
    m.classList.add('flex');
  }
}

function closeModal(id) {
  const m = document.getElementById(id);
  if (m) {
    m.classList.add('hidden');
    m.classList.remove('flex');
  }
}

function toggleMobileSidebar(show) {
  const sb = document.getElementById('sidebar');
  const bd = document.getElementById('sidebar-backdrop');
  if (!sb || !bd) return;
  if (show) {
    sb.classList.remove('-translate-x-full');
    bd.classList.remove('hidden');
  } else {
    sb.classList.add('-translate-x-full');
    bd.classList.add('hidden');
  }
}

// =========================================================================
// JAM DIGITAL REALTIME
// =========================================================================
function startLiveClock() {
  const days = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
  const months = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  function tick() {
    const now = new Date();
    const dateStr = `${days[now.getDay()]}, ${now.getDate()} ${months[now.getMonth()]} ${now.getFullYear()}`;
    const timeStr = now.toTimeString().split(' ')[0];
    const hd = document.getElementById('header-date');
    const dc = document.getElementById('digital-clock');
    const pd = document.getElementById('pos-order-date');
    if (hd) hd.textContent = dateStr;
    if (dc) dc.textContent = timeStr;
    if (pd) pd.textContent = `${dateStr} • ${timeStr.slice(0, 5)}`;
  }
  tick();
  setInterval(tick, 1000);
}

// =========================================================================
// AUTENTIKASI LOGIN & SETUP ADMIN PERTAMA (TANPA DEMO / QUICK LOGIN)
// =========================================================================
function bindPasswordTypingReveal(inputId, btnId) {
  const inp = document.getElementById(inputId);
  const btn = document.getElementById(btnId);
  if (!inp || !btn) return;
  inp.addEventListener('input', () => {
    if (inp.value.length > 0) btn.classList.remove('hidden');
    else {
      btn.classList.add('hidden');
      inp.type = 'password';
    }
  });
}

function toggleTypedPasswordVisibility(inputId, iconId) {
  const inp = document.getElementById(inputId);
  const ic = document.getElementById(iconId);
  if (!inp || inp.value.length === 0) return;
  if (inp.type === 'password') {
    inp.type = 'text';
    if (ic) ic.className = 'fa-solid fa-eye-slash';
  } else {
    inp.type = 'password';
    if (ic) ic.className = 'fa-solid fa-eye';
  }
}

function switchAuthMode(mode) {
  const loginForm = document.getElementById('login-form');
  const setupForm = document.getElementById('setup-form');
  const tLogin = document.getElementById('auth-tab-login');
  const tSetup = document.getElementById('auth-tab-setup');

  if (mode === 'setup') {
    loginForm.classList.add('hidden');
    setupForm.classList.remove('hidden');
    tSetup.className = 'py-2.5 rounded-xl bg-emerald-600 text-white shadow transition';
    tLogin.className = 'py-2.5 rounded-xl opacity-80 hover:opacity-100 transition';
  } else {
    loginForm.classList.remove('hidden');
    setupForm.classList.add('hidden');
    tLogin.className = 'py-2.5 rounded-xl theme-primary-btn shadow transition';
    tSetup.className = 'py-2.5 rounded-xl opacity-80 hover:opacity-100 transition';
  }
}

async function completeCloudSessionLogin(sbUser, preferredName = '') {
  if (!sbUser?.id) return false;
  const pullRes = await pullFromSupabase({ silent: true });
  ensureDefaultSuperadmin();
  const emailLower = (sbUser.email || '').toLowerCase();
  const emailName = preferredName || sbUser.user_metadata?.fullname || (sbUser.email || 'admin').split('@')[0];

  let activeUser = db.users.find(u => u.active !== false && u.username?.toLowerCase() === emailLower)
    || db.users.find(u => u.active !== false && u.id === 'usr-' + sbUser.id.slice(0, 8));
  if (!activeUser) {
    activeUser = {
      id: 'usr-' + sbUser.id.slice(0, 8),
      fullname: emailName,
      username: emailLower || emailName.toLowerCase(),
      role: 'Admin',
      passwordHash: '',
      active: true,
      createdAt: new Date().toISOString()
    };
    db.users.push(activeUser);
  }

  db.loggedInUserId = activeUser.id;
  saveDatabase(true);
  enterApplication();
  subscribeSupabaseRealtime(sbUser.id);

  if (!pullRes?.hasData) {
    await syncToSupabase(false);
  }
  updateSyncIndicator('Online');
  return true;
}

async function handleLogin(e) {
  e.preventDefault();
  ensureDefaultSuperadmin();
  const btn = document.getElementById('login-submit-btn');
  btn.disabled = true;
  try {
    const identifier = document.getElementById('login-username').value.trim();
    const pass = document.getElementById('login-password').value;
    const identifierLower = identifier.toLowerCase();

    const matchedUser = db.users.find(u => u.active !== false && (u.username || '').toLowerCase() === identifierLower);
    if (matchedUser && matchedUser.passwordHash) {
      const hash = await sha256Hex(pass);
      if (matchedUser.passwordHash === hash) {
        document.getElementById('login-password').value = '';
        db.loggedInUserId = matchedUser.id;
        saveDatabase(true);
        enterApplication();
        logActivity('Login', `Masuk sebagai ${matchedUser.fullname} (${matchedUser.username})`);
        showPopup('Berhasil Masuk', `Selamat datang, ${matchedUser.fullname}.`, 'success');
        const client = getSupabaseClient();
        if (client && navigator.onLine) {
          client.auth.getSession().then(({ data }) => {
            if (data?.session?.user?.id) {
              subscribeSupabaseRealtime(data.session.user.id);
            }
          }).catch(() => {});
        }
        return;
      }
      if (!identifier.includes('@')) {
        showPopup('Login Gagal', 'Username atau password salah.', 'error');
        return;
      }
    }

    if (!identifier.includes('@')) {
      showPopup('Login Gagal', 'Username atau password salah.', 'error');
      return;
    }

    const client = getSupabaseClient();
    if (!client) return showPopup('Koneksi Belum Siap', 'Layanan koneksi belum tersedia.', 'error');
    const { data, error } = await client.auth.signInWithPassword({ email: identifier, password: pass });
    if (error) {
      showPopup('Login Gagal', error.message, 'error');
      return;
    }

    document.getElementById('login-password').value = '';
    await completeCloudSessionLogin(data.user);
    logActivity('Login', `Masuk ke sistem (${identifier})`);
    showPopup('Berhasil Masuk', `Selamat datang, ${identifier}.`, 'success');
  } finally {
    btn.disabled = false;
  }
}

async function handleSetupAdmin(e) {
  e.preventDefault();
  ensureDefaultSuperadmin();
  const btn = document.getElementById('setup-submit-btn');
  if (btn) btn.disabled = true;
  try {
    const fullname = document.getElementById('setup-fullname').value.trim();
    const identifier = document.getElementById('setup-username').value.trim();
    const password = document.getElementById('setup-password').value;

    if (password.length < 6) {
      showPopup('Password Terlalu Pendek', 'Gunakan minimal 6 karakter.', 'error');
      return;
    }

    if (!identifier.includes('@')) {
      const uname = identifier.toLowerCase();
      if (!uname) {
        showPopup('Username Wajib Diisi', 'Masukkan username yang valid.', 'error');
        return;
      }
      if (db.users.some(u => (u.username || '').toLowerCase() === uname)) {
        showPopup('Username Sudah Dipakai', 'Silakan pilih username lain.', 'error');
        return;
      }
      const passwordHash = await sha256Hex(password);
      const newUser = {
        id: 'usr-' + Date.now(),
        fullname,
        username: uname,
        role: 'Kasir',
        passwordHash,
        active: true,
        createdAt: new Date().toISOString()
      };
      db.users.push(newUser);
      db.loggedInUserId = newUser.id;
      document.getElementById('setup-password').value = '';
      saveDatabase();
      enterApplication();
      logActivity('Registrasi Akun', `Akun ${fullname} (@${uname}) dibuat`);
      showPopup('Akun Berhasil Dibuat', `Selamat datang, ${fullname}.`, 'success');
      return;
    }

    const client = getSupabaseClient();
    if (!client) return showPopup('Koneksi Belum Siap', 'Layanan koneksi belum tersedia.', 'error');
    const { data, error } = await client.auth.signUp({
      email: identifier,
      password,
      options: { data: { fullname } }
    });
    if (error) {
      showPopup('Pendaftaran Gagal', error.message, 'error');
      return;
    }

    document.getElementById('setup-password').value = '';
    if (data.session?.user) {
      await completeCloudSessionLogin(data.session.user, fullname);
      logActivity('Registrasi Akun', `Akun ${fullname} (${identifier}) dibuat`);
      showPopup('Akun Berhasil Dibuat', `Selamat datang, ${fullname}.`, 'success');
    } else {
      switchAuthMode('login');
      showPopup('Verifikasi Email', 'Akun berhasil dibuat. Silakan cek email Anda untuk konfirmasi lalu masuk.', 'info');
    }
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function logoutUser() {
  const u = getCurrentUser();
  if (u) logActivity('Logout', `${u.fullname} keluar dari aplikasi`);
  db.loggedInUserId = null;
  saveDatabase(true);
  try {
    const client = getSupabaseClient();
    if (client) {
      if (supabaseRealtimeChannel) client.removeChannel(supabaseRealtimeChannel);
      await client.auth.signOut();
    }
  } catch (e) {}
  document.getElementById('app-shell').classList.add('hidden');
  document.getElementById('auth-screen').classList.remove('hidden');
  switchAuthMode('login');
  showPopup('Keluar Berhasil', 'Sesi Anda telah diakhiri.', 'info');
}

function enterApplication() {
  const user = getCurrentUser();
  if (!user) return;
  document.getElementById('auth-screen').classList.add('hidden');
  document.getElementById('app-shell').classList.remove('hidden');

  document.getElementById('logged-user-name').textContent = user.fullname;
  document.getElementById('logged-user-role').textContent = user.role;
  const posCashier = document.getElementById('pos-cashier-name');
  if (posCashier) posCashier.textContent = user.fullname;

  applyBrandingIdentity();
  enforceRbacMenuVisibility();
  updateCartBadge();
  updateUnpaidBadge();
  switchTab('dashboard');
}

function applyBrandingIdentity() {
  const s = db.store;
  ['brand-name-sidebar', 'dash-store-name', 'auth-brand-title'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.textContent = s.name;
  });
  const sub = document.getElementById('header-store-sub');
  if (sub) sub.textContent = `${s.name} • WA: ${s.wa}`;
  const addr = document.getElementById('dash-store-address');
  if (addr) addr.textContent = s.address;
  const authSub = document.getElementById('auth-brand-sub');
  if (authSub) authSub.textContent = s.address;

  const u = getCurrentUser();
  const wa = document.getElementById('dash-store-wa');
  if (wa) wa.innerHTML = `<i class="fa-brands fa-whatsapp mr-1"></i> ${s.wa} • <span id="dash-user-greeting">${u ? u.fullname : ''}</span>`;
  const rolePill = document.getElementById('dash-user-role-pill');
  if (rolePill && u) rolePill.textContent = u.role;

  if (s.logoUrl) {
    ['auth-brand-logo', 'sidebar-logo-box', 'dash-logo-box'].forEach(boxId => {
      const box = document.getElementById(boxId);
      if (box) {
        box.innerHTML = `<img src="${s.logoUrl}" alt="Logo" class="w-full h-full object-cover" />`;
      }
    });
  }
}

// =========================================================================
// NAVIGASI TAB & REFRESH + AUTO-REFRESH
// =========================================================================
function getCurrentActiveTabName() {
  const vis = Array.from(document.querySelectorAll('.tab-section')).find(el => !el.classList.contains('hidden'));
  return vis ? vis.id.replace('tab-', '') : 'dashboard';
}

function switchTab(tabName) {
  if (!canAccessTab(tabName)) {
    logActivity('Akses Ditolak (RBAC)', `Upaya akses menu terlarang: ${tabName}`);
    saveDatabase();
    showPopup('Akses Dibatasi', 'Menu ini hanya dapat diakses oleh Admin.', 'error');
    tabName = 'dashboard';
  }

  document.querySelectorAll('.tab-section').forEach(sec => sec.classList.add('hidden'));
  const target = document.getElementById('tab-' + tabName);
  if (target) target.classList.remove('hidden');

  document.querySelectorAll('.nav-btn').forEach(btn => {
    btn.classList.remove('active');
    if (btn.dataset.tab === tabName) btn.classList.add('active');
  });

  toggleMobileSidebar(false);
  manualRefreshAll(tabName, true);
}

function manualRefreshAll(activeTabName = null, silent = false) {
  db = loadDatabase();
  applyGlobalTheme();
  applyBrandingIdentity();
  enforceRbacMenuVisibility();
  updateCartBadge();
  updateUnpaidBadge();

  const icon = document.getElementById('global-refresh-icon');
  if (icon && !silent) {
    icon.classList.add('fa-spin');
    setTimeout(() => icon.classList.remove('fa-spin'), 600);
  }

  const requested = activeTabName || getCurrentActiveTabName();
  const current = canAccessTab(requested) ? requested : 'dashboard';

  if (current === 'dashboard') renderDashboard();
  else if (current === 'penjualan') renderPosView();
  else if (current === 'pesanan') {
    renderOrdersTable();
    renderOrderedItemsHistoryTable();
    populateDebtCustomersDropdown();
  } else if (current === 'penjualan_lap') renderSalesReportTable();
  else if (current === 'produk') {
    renderProductsTable();
    renderStockMovementsTable();
  } else if (current === 'customer') renderCustomerSubViews();
  else if (current === 'kulakan') renderKulakanView();
  else if (current === 'supplier') renderSuppliersTable();
  else if (current === 'promo') renderPromoTable();
  else if (current === 'laporan') renderReportsView();
  else if (current === 'data') renderDataToolsView();
  else if (current === 'ai') renderAiTopicsView();
  else if (current === 'akun') renderAccountsPage();
  else if (current === 'pengaturan') renderSettingsPage();

  if (!silent) {
    showPopup('Data Disegarkan', 'Seluruh data dan kalkulasi telah diperbarui.', 'success');
  }
}

function startAutoRefreshSystem() {
  setInterval(() => {
    if (!db.loggedInUserId) return;
    const active = getCurrentActiveTabName();
    applyBrandingIdentity();
    updateCartBadge();
    updateUnpaidBadge();
    if (active === 'dashboard') renderDashboard();
    else if (active === 'pesanan') {
      renderOrdersTable();
      renderOrderedItemsHistoryTable();
    } else if (active === 'penjualan_lap' && canAccessTab('penjualan_lap')) renderSalesReportTable();
    else if (active === 'laporan' && canAccessTab('laporan')) renderReportsView();
  }, 25000);
}

function updateCartBadge() {
  const draft = getActivePosDraft();
  const totalItems = draft ? draft.items.reduce((s, i) => s + Number(i.qty || 0), 0) : 0;
  const b = document.getElementById('cart-badge-nav');
  if (b) b.textContent = totalItems;
}

function updateUnpaidBadge() {
  const unpaidCount = db.orders.filter(o => o.status !== 'Dibatalkan' && Number(o.remaining || 0) > 0).length;
  const b = document.getElementById('unpaid-badge-nav');
  if (b) {
    b.textContent = unpaidCount;
    if (unpaidCount > 0) b.classList.remove('hidden');
    else b.classList.add('hidden');
  }
}

// =========================================================================
// 1. DASHBOARD + GRAFIK CANVAS (HARIAN, BULANAN, KAS, PRODUK TERLARIS)
// =========================================================================
function renderDashboard() {
  const today = todayIsoDate();
  const monthPrefix = today.slice(0, 7);
  const validOrders = db.orders.filter(o => o.status !== 'Dibatalkan');

  const todayOrders = validOrders.filter(o => o.date === today);
  const monthOrders = validOrders.filter(o => String(o.date || '').startsWith(monthPrefix));

  const salesToday = todayOrders.reduce((s, o) => s + Number(o.total || 0), 0);
  const salesMonth = monthOrders.reduce((s, o) => s + Number(o.total || 0), 0);
  const unpaidOrders = validOrders.filter(o => Number(o.remaining || 0) > 0);
  const unpaidTotal = unpaidOrders.reduce((s, o) => s + Number(o.remaining || 0), 0);

  const processCount = validOrders.filter(o => o.prodStatus !== 'Selesai').length;
  const doneCount = validOrders.filter(o => o.prodStatus === 'Selesai').length;

  document.getElementById('kpi-sales-today').textContent = formatRupiah(salesToday);
  document.getElementById('kpi-orders-today').textContent = `${todayOrders.length} transaksi hari ini`;
  document.getElementById('kpi-sales-month').textContent = formatRupiah(salesMonth);
  document.getElementById('kpi-customers').textContent = db.customers.length;
  document.getElementById('kpi-products').textContent = db.products.length;
  document.getElementById('kpi-unpaid-total').textContent = formatRupiah(unpaidTotal);
  document.getElementById('kpi-unpaid-count').textContent = unpaidOrders.length;
  document.getElementById('kpi-prod-process').textContent = `${processCount} Pesanan`;
  document.getElementById('kpi-prod-done').textContent = `${doneCount} Pesanan`;

  // Grafik 1: Penjualan Harian (7 hari terakhir)
  const last7Days = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const iso = d.toISOString().split('T')[0];
    const sum = validOrders.filter(o => o.date === iso).reduce((s, o) => s + Number(o.total || 0), 0);
    last7Days.push({ label: iso.slice(5), value: sum });
  }
  drawBarChartCanvas('chart-daily-sales', last7Days, db.theme.primary || '#7C3AED');

  // Grafik 2: Pemasukan vs Pengeluaran
  const totalIn = db.finance.filter(f => f.flow === 'Masuk').reduce((s, f) => s + Number(f.amount || 0), 0);
  const totalOut = db.finance.filter(f => f.flow === 'Keluar').reduce((s, f) => s + Number(f.amount || 0), 0);
  drawBarChartCanvas('chart-cashflow-compare', [
    { label: 'Kas Masuk', value: totalIn },
    { label: 'Kas Keluar', value: totalOut }
  ], db.theme.secondary || '#6366F1');

  // Grafik 3: Penjualan Bulanan (6 bulan terakhir)
  const monthsArr = [];
  for (let m = 5; m >= 0; m--) {
    const d = new Date();
    d.setMonth(d.getMonth() - m);
    const ym = d.toISOString().slice(0, 7);
    const sum = validOrders.filter(o => String(o.date || '').startsWith(ym)).reduce((s, o) => s + Number(o.total || 0), 0);
    monthsArr.push({ label: ym, value: sum });
  }
  drawBarChartCanvas('chart-monthly-sales', monthsArr, db.theme.accent || '#D97706');

  // Produk Terlaris Vertikal
  const soldMap = {};
  validOrders.forEach(o => {
    (o.items || []).forEach(it => {
      soldMap[it.name] = (soldMap[it.name] || 0) + Number(it.qty || 0);
    });
  });
  const sortedBest = Object.entries(soldMap).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const maxQty = sortedBest.length > 0 ? sortedBest[0][1] : 1;
  const bestEl = document.getElementById('chart-bestseller');
  if (sortedBest.length === 0) {
    bestEl.innerHTML = `<p class="text-xs opacity-60">Belum ada data penjualan produk.</p>`;
  } else {
    bestEl.innerHTML = sortedBest.map(([name, qty]) => {
      const pct = Math.max(10, Math.round((qty / maxQty) * 100));
      return `
        <div class="space-y-1">
          <div class="flex justify-between text-xs font-bold">
            <span>${name}</span>
            <span style="color: var(--color-primary);">${qty} Terjual</span>
          </div>
          <div class="w-full h-2.5 rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
            <div class="h-full rounded-full theme-primary-btn" style="width:${pct}%"></div>
          </div>
        </div>
      `;
    }).join('');
  }

  // Peringatan Stok Menipis
  const lowStock = db.products.filter(p => !p.isService && Number(p.stock || 0) <= Number(p.minStock ?? 15));
  document.getElementById('warning-stock-list').innerHTML = lowStock.length === 0
    ? `<p class="text-emerald-600 font-bold">Semua stok produk aman.</p>`
    : lowStock.map(p => `
      <div class="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 flex items-center justify-between">
        <span class="font-bold truncate">${p.name}</span>
        <span class="px-2 py-0.5 rounded-lg bg-rose-600 text-white font-extrabold shrink-0 ml-2">Sisa ${p.stock} ${p.unit}</span>
      </div>
    `).join('');

  // Deadline Mendekati & Terlambat
  const nowMs = Date.now();
  const activeDeadlines = validOrders.filter(o => o.prodStatus !== 'Selesai' && o.deadline);
  document.getElementById('deadline-alerts-list').innerHTML = activeDeadlines.length === 0
    ? `<p class="opacity-60">Tidak ada jadwal deadline aktif.</p>`
    : activeDeadlines.slice(0, 6).map(o => {
      const dlMs = new Date(o.deadline).getTime();
      const isLate = !Number.isNaN(dlMs) && dlMs < nowMs;
      return `
        <div class="p-2.5 rounded-xl border ${isLate ? 'bg-rose-500/10 border-rose-500/30' : 'bg-amber-500/10 border-amber-500/30'}">
          <div class="flex justify-between font-bold">
            <span>${o.orderNo} • ${o.customerName}</span>
            <span class="${isLate ? 'text-rose-600' : 'text-amber-600'}">${isLate ? 'TERLAMBAT' : 'PROSES'}</span>
          </div>
          <div class="text-[11px] opacity-80 mt-0.5">Deadline: ${o.deadline.replace('T', ' ')} (${o.prodStatus})</div>
        </div>
      `;
    }).join('');

  // Aktivitas Terbaru
  document.getElementById('recent-activity-list').innerHTML = db.activityLogs.length === 0
    ? `<p class="opacity-60">Belum ada aktivitas tercatat.</p>`
    : db.activityLogs.slice(0, 6).map(a => `
      <div class="p-2 rounded-xl border" style="border-color: var(--color-border);">
        <div class="font-bold">${a.action}</div>
        <div class="text-[11px] opacity-75">${a.detail}</div>
        <div class="text-[10px] opacity-60">${a.time} • ${a.actor}</div>
      </div>
    `).join('');
}

function drawBarChartCanvas(canvasId, series, barColor) {
  const canvas = document.getElementById(canvasId);
  if (!canvas) return;
  const rect = canvas.getBoundingClientRect();
  canvas.width = Math.max(260, Math.floor(rect.width || 360));
  canvas.height = 176;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  const maxVal = Math.max(1, ...series.map(s => Number(s.value || 0)));
  const padBottom = 26;
  const padTop = 18;
  const chartH = canvas.height - padBottom - padTop;
  const stepW = canvas.width / Math.max(1, series.length);
  const barW = Math.min(36, stepW * 0.55);

  ctx.font = 'bold 10px Inter, sans-serif';
  ctx.textAlign = 'center';

  series.forEach((item, idx) => {
    const val = Number(item.value || 0);
    const h = Math.round((val / maxVal) * chartH);
    const x = idx * stepW + (stepW - barW) / 2;
    const y = padTop + (chartH - h);

    ctx.fillStyle = barColor;
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(x, y, barW, Math.max(2, h), 6) : ctx.fillRect(x, y, barW, Math.max(2, h));
    ctx.fill();

    ctx.fillStyle = db.darkMode ? '#E2E8F0' : '#1E293B';
    ctx.fillText(item.label, x + barW / 2, canvas.height - 8);
  });
}

// =========================================================================
// 2. KASIR / PENJUALAN (DRAFT, HARGA MANUAL, DISKON ITEM, KAS HARIAN)
// =========================================================================
function getActivePosDraft() {
  if (!db.posDrafts || db.posDrafts.length === 0) {
    db.posDrafts = [{
      id: 'draft-' + Date.now(),
      label: 'Draft #1',
      customerName: '',
      customerWa: '',
      deadline: '',
      note: '',
      prodStatus: 'Cetak',
      promoId: '',
      paymentMethod: db.paymentMethods[0]?.name || 'Tunai',
      paidAmount: 0,
      items: []
    }];
    db.activeDraftId = db.posDrafts[0].id;
  }
  let d = db.posDrafts.find(x => x.id === db.activeDraftId);
  if (!d) {
    d = db.posDrafts[0];
    db.activeDraftId = d.id;
  }
  return d;
}

function createNewPosDraftTab() {
  const idx = db.posDrafts.length + 1;
  const newDraft = {
    id: 'draft-' + Date.now(),
    label: `Draft #${idx}`,
    customerName: '',
    customerWa: '',
    deadline: '',
    note: '',
    prodStatus: 'Cetak',
    promoId: '',
    paymentMethod: db.paymentMethods.find(m => m.active !== false)?.name || 'Tunai',
    paidAmount: 0,
    items: []
  };
  db.posDrafts.push(newDraft);
  db.activeDraftId = newDraft.id;
  saveDatabase();
  renderPosView();
  showPopup('Draft Baru Dibuat', `${newDraft.label} siap diisi tanpa menghapus draft lain.`, 'info');
}

function saveCurrentDraftExplicitly() {
  syncPosDraftFromInputs();
  saveDatabase();
  showPopup('Draft Tersimpan', 'Draft pesanan aktif telah disimpan secara permanen.', 'success');
}

function switchPosDraftTab(draftId) {
  syncPosDraftFromInputs();
  db.activeDraftId = draftId;
  saveDatabase();
  renderPosView();
}

function closePosDraftTab(draftId) {
  if (db.posDrafts.length <= 1) {
    clearCurrentPosDraft();
    return;
  }
  db.posDrafts = db.posDrafts.filter(d => d.id !== draftId);
  if (db.activeDraftId === draftId) db.activeDraftId = db.posDrafts[0].id;
  saveDatabase();
  renderPosView();
}

function openDailyCashModal() {
  const today = todayIsoDate();
  const validOrders = db.orders.filter(o => o.status !== 'Dibatalkan' && o.date === today);
  const cashSales = validOrders.filter(o => String(o.paymentMethod || '').toLowerCase().includes('tunai') || String(o.paymentMethod || '').toLowerCase().includes('cash')).reduce((s, o) => s + Number(o.paid || 0), 0);
  const nonCashSales = validOrders.reduce((s, o) => s + Number(o.paid || 0), 0) - cashSales;
  const expensesToday = db.finance.filter(f => f.flow === 'Keluar' && f.date === today).reduce((s, f) => s + Number(f.amount || 0), 0);

  const modalAwal = Number(db.dailyCapital || 0);
  const tarik = Number(db.dailyWithdraw || 0);
  const saldoAkhir = modalAwal + cashSales - expensesToday - tarik;

  document.getElementById('cash-modal-input').value = modalAwal;
  document.getElementById('cash-withdraw-input').value = tarik;

  document.getElementById('daily-cash-summary-box').innerHTML = `
    <div class="flex justify-between"><span>Modal Awal Kas:</span><strong>${formatRupiah(modalAwal)}</strong></div>
    <div class="flex justify-between text-emerald-600"><span>Penjualan Tunai Hari Ini:</span><strong>${formatRupiah(cashSales)}</strong></div>
    <div class="flex justify-between"><span>Penjualan Non-Tunai Hari Ini:</span><strong>${formatRupiah(nonCashSales)}</strong></div>
    <div class="flex justify-between text-rose-600"><span>Pengeluaran Hari Ini:</span><strong>${formatRupiah(expensesToday)}</strong></div>
    <div class="flex justify-between"><span>Pengambilan Uang:</span><strong>${formatRupiah(tarik)}</strong></div>
    <div class="flex justify-between text-sm font-black border-t pt-2" style="border-color: var(--color-border);"><span>SALDO KAS AKHIR:</span><span>${formatRupiah(saldoAkhir)}</span></div>
  `;
  openModal('daily-cash-modal');
}

function saveDailyCashModal() {
  db.dailyCapital = Math.max(0, Number(document.getElementById('cash-modal-input').value) || 0);
  db.dailyWithdraw = Math.max(0, Number(document.getElementById('cash-withdraw-input').value) || 0);
  logActivity('Kas Harian', `Update modal awal ${formatRupiah(db.dailyCapital)}, tarik ${formatRupiah(db.dailyWithdraw)}`);
  saveDatabase();
  closeModal('daily-cash-modal');
  showPopup('Kas Harian Disimpan', 'Data modal awal dan kas harian diperbarui.', 'success');
}

function renderPosView() {
  const catSel = document.getElementById('pos-category-filter');
  const prevCat = catSel.value;
  catSel.innerHTML = `<option value="ALL">Semua Kategori</option>` + db.categories.map(c => `<option value="${c}">${c}</option>`).join('');
  if (prevCat) catSel.value = prevCat;

  const custList = document.getElementById('pos-customer-datalist');
  custList.innerHTML = db.customers.map(c => `<option value="${c.name}">${c.wa}</option>`).join('');

  const draft = getActivePosDraft();
  const promoSel = document.getElementById('pos-promo-select');
  const activePromos = db.promos.filter(pr => pr.active !== false);
  promoSel.innerHTML = `<option value="">-- Tanpa Promo / Diskon Pesanan --</option>` + activePromos.map(pr => {
    const lbl = pr.type === 'percent' ? `${pr.name} (-${pr.value}%)` : `${pr.name} (-${formatRupiah(pr.value)})`;
    return `<option value="${pr.id}">${lbl}</option>`;
  }).join('');
  promoSel.value = draft.promoId || '';

  const pmSel = document.getElementById('pos-payment-method');
  const activePms = db.paymentMethods.filter(m => m.active !== false);
  pmSel.innerHTML = activePms.map(m => `<option value="${m.name}">${m.name}</option>`).join('');
  if (draft.paymentMethod) pmSel.value = draft.paymentMethod;

  document.getElementById('pos-customer-name').value = draft.customerName || '';
  document.getElementById('pos-customer-wa').value = draft.customerWa || '';
  document.getElementById('pos-deadline').value = draft.deadline || '';
  document.getElementById('pos-order-note').value = draft.note || '';
  document.getElementById('pos-prod-status').value = draft.prodStatus || 'Cetak';
  document.getElementById('pos-paid-amount').value = draft.paidAmount || '';

  const tabsBar = document.getElementById('pos-tabs-bar');
  tabsBar.innerHTML = db.posDrafts.map(d => {
    const active = d.id === db.activeDraftId;
    const title = d.customerName ? `${d.label}: ${d.customerName}` : d.label;
    return `
      <div onclick="switchPosDraftTab('${d.id}')" class="cursor-pointer px-3 py-1.5 rounded-xl text-xs font-extrabold flex items-center gap-2 transition ${active ? 'theme-primary-btn shadow' : 'border hover:opacity-80'}" style="${active ? '' : 'border-color: var(--color-border);'}">
        <span>${title}</span>
        <span class="px-1.5 py-0.5 rounded-md text-[10px] bg-black/15">${d.items.length}</span>
        ${db.posDrafts.length > 1 ? `<button type="button" onclick="event.stopPropagation(); closePosDraftTab('${d.id}')" class="hover:text-rose-300"><i class="fa-solid fa-xmark"></i></button>` : ''}
      </div>
    `;
  }).join('');

  renderPosCatalog();
  renderPosCartItems();
  renderPosTotals();
}

function renderPosCatalog() {
  const q = (document.getElementById('pos-product-search')?.value || '').trim().toLowerCase();
  const cat = document.getElementById('pos-category-filter')?.value || 'ALL';
  const filtered = db.products.filter(p => {
    const matchQ = !q || p.name.toLowerCase().includes(q) || p.code.toLowerCase().includes(q) || p.category.toLowerCase().includes(q);
    const matchC = cat === 'ALL' || p.category === cat;
    return matchQ && matchC;
  });

  const grid = document.getElementById('pos-catalog-grid');
  if (filtered.length === 0) {
    grid.innerHTML = `<div class="col-span-full text-center py-8 text-xs opacity-60">Belum ada produk atau tidak cocok dengan pencarian.</div>`;
    return;
  }

  grid.innerHTML = filtered.map(p => `
    <div class="p-3 rounded-2xl border flex flex-col justify-between gap-2 transition hover:shadow" style="border-color: var(--color-border);">
      <div>
        <div class="flex items-center gap-2">
          <img src="${p.image || 'https://placehold.co/60x60/7C3AED/FFFFFF?text=GG'}" onerror="this.src='https://placehold.co/60x60/7C3AED/FFFFFF?text=GG'" class="w-11 h-11 rounded-xl object-cover shrink-0" />
          <div class="min-w-0">
            <span class="text-[10px] font-bold px-2 py-0.5 rounded-full theme-accent-badge truncate inline-block">${p.isService ? 'Jasa' : 'Stok: ' + p.stock}</span>
            <div class="text-[10px] font-mono opacity-65 truncate">${p.code}</div>
          </div>
        </div>
        <h5 class="font-extrabold text-xs mt-1.5 line-clamp-2">${p.name}</h5>
        <p class="text-xs font-black mt-1" style="color: var(--color-primary);">${formatRupiah(p.price)} <span class="text-[10px] font-normal opacity-70">/ ${p.unit}</span></p>
      </div>
      <button type="button" onclick="addProductToPos('${p.id}')" class="w-full py-2 rounded-xl theme-primary-btn text-xs font-extrabold flex items-center justify-center gap-1.5">
        <i class="fa-solid fa-plus"></i> Tambah
      </button>
    </div>
  `).join('');
}

function addProductToPos(productId) {
  const prod = db.products.find(p => p.id === productId);
  if (!prod) return;
  const minQty = Math.max(1, Number(prod.minOrderQty || 1));
  const draft = getActivePosDraft();
  const existing = draft.items.find(it => it.productId === productId);
  if (existing) {
    existing.qty = Number(existing.qty || 0) + 1;
    existing.minOrderQty = minQty;
  } else {
    draft.items.push({
      productId: prod.id,
      code: prod.code,
      name: prod.name,
      price: Number(prod.price || 0), // Harga transaksi bisa diedit manual tanpa mengubah harga dasar produk
      discountItem: 0,
      qty: minQty,
      minOrderQty: minQty,
      unit: prod.unit,
      note: '',
      isService: Boolean(prod.isService)
    });
  }
  saveDatabase();
  renderPosCartItems();
  renderPosTotals();
}

function addCustomManualItemToPos() {
  const draft = getActivePosDraft();
  draft.items.push({
    productId: null,
    code: 'CUSTOM',
    name: 'Item Cetak / Jasa Custom',
    price: 15000,
    discountItem: 0,
    qty: 1,
    unit: 'Pcs',
    note: '',
    isService: true
  });
  saveDatabase();
  renderPosCartItems();
  renderPosTotals();
}

function getItemMinOrderQty(item) {
  if (!item) return 1;
  if (item.productId) {
    const prod = db.products.find(p => p.id === item.productId);
    if (prod) return Math.max(1, Number(prod.minOrderQty || 1));
  }
  return Math.max(1, Number(item.minOrderQty || 1));
}

function updatePosCartItem(idx, field, value) {
  const draft = getActivePosDraft();
  const item = draft.items[idx];
  if (!item) return;
  if (field === 'qty') {
    const nextQty = Math.max(0.1, Number(value) || 0);
    item.qty = nextQty;
    const minQty = getItemMinOrderQty(item);
    if (nextQty < minQty) {
      showPopup('Belum Memenuhi Minimal Pembelian', `Minimal pembelian untuk ${item.name} adalah ${minQty} ${item.unit || 'Pcs'}.`, 'warning');
    }
  } else if (field === 'price') item.price = Math.max(0, Number(value) || 0);
  else if (field === 'discountItem') item.discountItem = Math.max(0, Number(value) || 0);
  else item[field] = value;
  saveDatabase();
  renderPosCartItems();
  renderPosTotals();
}

function changePosItemQty(idx, delta) {
  const draft = getActivePosDraft();
  const item = draft.items[idx];
  if (!item) return;
  const next = Number(item.qty || 0) + delta;
  if (next <= 0) {
    draft.items.splice(idx, 1);
  } else {
    item.qty = next;
    const minQty = getItemMinOrderQty(item);
    if (next < minQty) {
      showPopup('Belum Memenuhi Minimal Pembelian', `Minimal pembelian untuk ${item.name} adalah ${minQty} ${item.unit || 'Pcs'}.`, 'warning');
    }
  }
  saveDatabase();
  renderPosCartItems();
  renderPosTotals();
}

function removePosItem(idx) {
  const draft = getActivePosDraft();
  draft.items.splice(idx, 1);
  saveDatabase();
  renderPosCartItems();
  renderPosTotals();
}

function renderPosCartItems() {
  const draft = getActivePosDraft();
  const container = document.getElementById('pos-cart-items');
  if (!draft.items || draft.items.length === 0) {
    container.innerHTML = `<div class="p-4 rounded-xl border border-dashed text-center text-xs opacity-65" style="border-color: var(--color-border);">Belum ada item. Pilih produk di katalog atau klik + Item / Jasa Baru.</div>`;
    return;
  }
  container.innerHTML = draft.items.map((it, idx) => {
    const minQty = getItemMinOrderQty(it);
    const belowMin = Number(it.qty || 0) < minQty;
    return `
    <div class="p-2.5 rounded-xl border space-y-2 text-xs ${belowMin ? 'border-rose-500 bg-rose-500/5' : ''}" style="${belowMin ? '' : 'border-color: var(--color-border);'}">
      <div class="flex items-center justify-between gap-2">
        <input type="text" value="${it.name}" onchange="updatePosCartItem(${idx}, 'name', this.value)" class="flex-1 font-bold bg-transparent border-b border-transparent focus:border-current outline-none" />
        <button type="button" onclick="removePosItem(${idx})" title="Hapus Item" class="text-rose-500 hover:text-rose-700 p-1"><i class="fa-solid fa-trash-can"></i></button>
      </div>
      ${belowMin ? `<div class="text-[11px] font-bold text-rose-600"><i class="fa-solid fa-triangle-exclamation mr-1"></i>Minimal pembelian ${minQty} ${it.unit || 'Pcs'}</div>` : (minQty > 1 ? `<div class="text-[10px] opacity-65">Min. pembelian: ${minQty} ${it.unit || 'Pcs'}</div>` : '')}
      <div class="grid grid-cols-2 sm:grid-cols-3 gap-2 items-center">
        <div>
          <span class="text-[10px] opacity-70 block">Harga Manual</span>
          <input type="number" value="${it.price}" min="0" oninput="updatePosCartItem(${idx}, 'price', this.value)" class="w-full px-2 py-1 rounded-lg bg-white/80 dark:bg-slate-900/80 border font-bold outline-none" style="border-color: var(--color-border);" />
        </div>
        <div>
          <span class="text-[10px] opacity-70 block">Diskon Item</span>
          <input type="number" value="${it.discountItem || 0}" min="0" oninput="updatePosCartItem(${idx}, 'discountItem', this.value)" class="w-full px-2 py-1 rounded-lg bg-white/80 dark:bg-slate-900/80 border outline-none" style="border-color: var(--color-border);" />
        </div>
        <div class="flex items-center justify-end gap-1 col-span-2 sm:col-span-1">
          <button type="button" onclick="changePosItemQty(${idx}, -1)" class="w-6 h-6 rounded-lg border font-black" style="border-color: var(--color-border);">-</button>
          <input type="number" step="any" value="${it.qty}" onchange="updatePosCartItem(${idx}, 'qty', this.value)" class="w-12 text-center py-1 rounded-lg bg-white/80 dark:bg-slate-900/80 border font-black outline-none" style="border-color: var(--color-border);" />
          <button type="button" onclick="changePosItemQty(${idx}, 1)" class="w-6 h-6 rounded-lg border font-black" style="border-color: var(--color-border);">+</button>
        </div>
      </div>
      <input type="text" value="${it.note || ''}" oninput="updatePosCartItem(${idx}, 'note', this.value)" placeholder="Catatan item (opsional)..." class="w-full px-2 py-1 rounded-lg bg-white/60 dark:bg-slate-900/60 border text-[11px] outline-none" style="border-color: var(--color-border);" />
    </div>
  `;
  }).join('');
}

function syncPosDraftFromInputs() {
  const draft = getActivePosDraft();
  const custName = document.getElementById('pos-customer-name').value;
  draft.customerName = custName;

  const matched = db.customers.find(c => c.name.toLowerCase() === custName.trim().toLowerCase());
  if (matched && !document.getElementById('pos-customer-wa').value) {
    document.getElementById('pos-customer-wa').value = matched.wa;
  }

  draft.customerWa = document.getElementById('pos-customer-wa').value;
  draft.deadline = document.getElementById('pos-deadline').value;
  draft.note = document.getElementById('pos-order-note').value;
  draft.prodStatus = document.getElementById('pos-prod-status').value;
  draft.promoId = document.getElementById('pos-promo-select').value;
  draft.paymentMethod = document.getElementById('pos-payment-method').value;
  draft.paidAmount = Math.max(0, Number(document.getElementById('pos-paid-amount').value) || 0);
  saveDatabase();
}

function calculatePosGrandTotal() {
  const draft = getActivePosDraft();
  const subtotal = draft.items.reduce((s, it) => s + (Number(it.price || 0) * Number(it.qty || 0)), 0);
  const itemDiscTotal = draft.items.reduce((s, it) => s + Number(it.discountItem || 0), 0);

  let promoDisc = 0;
  if (draft.promoId) {
    const promo = db.promos.find(p => p.id === draft.promoId && p.active !== false);
    if (promo && subtotal >= Number(promo.minOrder || 0)) {
      promoDisc = promo.type === 'percent' ? Math.round(subtotal * (Number(promo.value || 0) / 100)) : Number(promo.value || 0);
    }
  }

  const discount = Math.min(subtotal, itemDiscTotal + promoDisc);
  const grandTotal = Math.max(0, subtotal - discount);
  return { subtotal, discount, grandTotal };
}

function applyQuickPay(mode) {
  const { grandTotal } = calculatePosGrandTotal();
  const paidInp = document.getElementById('pos-paid-amount');
  let val = 0;
  if (mode === '10000') val = 10000;
  else if (mode === '20000') val = 20000;
  else if (mode === '25000') val = 25000;
  else if (mode === '50%') val = Math.round(grandTotal * 0.5);
  else if (mode === 'exact') val = grandTotal;
  else if (mode === 'reset') val = 0;

  paidInp.value = val;
  syncPosDraftFromInputs();
  renderPosTotals();
}

function renderPosTotals() {
  const draft = getActivePosDraft();
  const { subtotal, discount, grandTotal } = calculatePosGrandTotal();
  const paid = Math.max(0, Number(draft.paidAmount || 0));
  const remaining = Math.max(0, grandTotal - paid);
  const change = Math.max(0, paid - grandTotal);

  document.getElementById('pos-subtotal').textContent = formatRupiah(subtotal);
  document.getElementById('pos-discount').textContent = `- ${formatRupiah(discount)}`;
  document.getElementById('pos-grand-total').textContent = formatRupiah(grandTotal);
  document.getElementById('pos-remaining').textContent = formatRupiah(remaining);
  document.getElementById('pos-change').textContent = formatRupiah(change);
}

function clearCurrentPosDraft() {
  const draft = getActivePosDraft();
  draft.customerName = '';
  draft.customerWa = '';
  draft.deadline = '';
  draft.note = '';
  draft.promoId = '';
  draft.paidAmount = 0;
  draft.items = [];
  saveDatabase();
  renderPosView();
}

function computePayStatusLabel(total, paid, remaining) {
  if (Number(remaining || 0) <= 0) return 'Lunas';
  if (Number(paid || 0) <= 0) return 'Belum Bayar';
  const ratio = Number(paid || 0) / Math.max(1, Number(total || 1));
  return ratio < 0.5 ? 'DP' : 'Cicilan';
}

function submitPosOrder() {
  const btn = document.getElementById('pos-submit-btn');
  if (btn.disabled) return;
  btn.disabled = true;

  try {
    syncPosDraftFromInputs();
    const draft = getActivePosDraft();
    const customerName = (draft.customerName || '').trim();
    if (!customerName) {
      showPopup('Pelanggan Wajib Diisi', 'Silakan pilih atau ketik nama pelanggan terlebih dahulu.', 'error');
      document.getElementById('pos-customer-name').focus();
      return;
    }
    if (!draft.items || draft.items.length === 0) {
      showPopup('Item Kosong', 'Tambahkan minimal satu item ke pesanan.', 'error');
      return;
    }

    const { subtotal, discount, grandTotal } = calculatePosGrandTotal();
    const rawPaid = Math.max(0, Number(draft.paidAmount || 0));
    const effectivePaid = Math.min(rawPaid, grandTotal);
    const remaining = Math.max(0, grandTotal - effectivePaid);
    const payStatus = computePayStatusLabel(grandTotal, effectivePaid, remaining);
    const user = getCurrentUser();
    const today = todayIsoDate();

    // Sinkronkan pelanggan baru ke database Customer
    let cust = db.customers.find(c => c.name.toLowerCase() === customerName.toLowerCase());
    if (!cust) {
      cust = {
        id: 'cust-' + Date.now(),
        name: customerName,
        wa: (draft.customerWa || '-').trim(),
        address: '',
        note: '',
        registeredDate: today
      };
      db.customers.unshift(cust);
    } else if (draft.customerWa && draft.customerWa.trim()) {
      cust.wa = draft.customerWa.trim();
    }

    if (!hasModulePermission('penjualan', 'create')) {
      showPopup('Akses Ditolak', 'Anda tidak memiliki izin membuat transaksi penjualan.', 'error');
      return;
    }
    // Validasi minimum pembelian produk sebelum checkout
    for (const it of draft.items) {
      const minQty = getItemMinOrderQty(it);
      if (Number(it.qty || 0) < minQty) {
        showPopup('Minimal Pembelian Belum Terpenuhi', `Minimal pembelian untuk ${it.name} adalah ${minQty} ${it.unit || 'Pcs'} (saat ini ${it.qty}).`, 'error');
        return;
      }
    }
    // Validasi stok terlebih dahulu agar stok tidak menjadi negatif tanpa izin
    for (const it of draft.items) {
      if (it.productId && !it.isService) {
        const prod = db.products.find(p => p.id === it.productId);
        if (prod && !prod.isService) {
          const qtyNum = Number(it.qty || 0);
          const avail = Number(prod.stock || 0);
          if (qtyNum > avail) {
            showPopup('Stok Tidak Mencukupi', `Stok ${prod.name} tersisa ${avail} ${prod.unit}, tidak cukup untuk ${qtyNum} ${prod.unit}.`, 'error');
            return;
          }
        }
      }
    }

    // Kurangi stok & hitung HPP FIFO untuk produk fisik non-jasa
    let orderTotalCost = 0;
    const processedItems = JSON.parse(JSON.stringify(draft.items)).map(it => {
      const qtyNum = Number(it.qty || 0);
      let itemCost = 0;
      let allocations = [];
      if (it.productId && !it.isService) {
        const prod = db.products.find(p => p.id === it.productId);
        if (prod && !prod.isService) {
          const fifo = consumeInventoryFifo(prod.id, qtyNum, Number(prod.cost || 0));
          itemCost = fifo.totalCost;
          allocations = fifo.allocations;
          prod.stock = Math.max(0, Number(prod.stock || 0) - qtyNum);
          db.stockMovements.unshift({
            id: 'sm-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
            date: today,
            productName: prod.name,
            type: 'Penjualan',
            delta: -qtyNum,
            unit: prod.unit,
            note: `Penjualan ${prod.name} (HPP ${formatRupiah(itemCost)})`
          });
        }
      }
      it.unitCost = qtyNum > 0 ? Math.round(itemCost / qtyNum) : 0;
      it.totalCost = Math.round(itemCost);
      it.costAllocations = allocations;
      orderTotalCost += it.totalCost;
      return it;
    });

    const orderNo = 'GG-' + new Date().toISOString().slice(2, 10).replace(/-/g, '') + '-' + String(Math.floor(100 + Math.random() * 900));
    const newOrder = {
      id: 'ord-' + Date.now(),
      orderNo,
      date: today,
      time: new Date().toTimeString().slice(0, 5),
      deadline: draft.deadline || '',
      note: draft.note || '',
      cashierName: user ? user.fullname : 'Kasir',
      customerName,
      customerWa: (draft.customerWa || '-').trim(),
      items: processedItems,
      subtotal,
      discount,
      total: grandTotal,
      totalCost: Math.round(orderTotalCost),
      grossProfit: Math.round(grandTotal - orderTotalCost),
      paid: effectivePaid,
      remaining,
      paymentMethod: draft.paymentMethod || 'Tunai',
      prodStatus: draft.prodStatus || 'Cetak',
      payStatus,
      status: 'Aktif',
      history: [`${new Date().toLocaleString('id-ID')}: Pesanan dibuat oleh ${user ? user.fullname : 'Kasir'}`]
    };

    db.orders.unshift(newOrder);

    // Catat ke Laporan Keuangan (Pengakuan Penjualan)
    db.finance.unshift({
      id: 'fin-' + Date.now(),
      refNo: orderNo,
      date: today,
      type: 'Penjualan',
      flow: 'Masuk',
      method: newOrder.paymentMethod,
      desc: `Penjualan ${orderNo} (${customerName})`,
      amount: grandTotal
    });

    // Catat HPP Barang Terjual (kategori terpisah, tidak dihitung sebagai Kas Keluar)
    if (orderTotalCost > 0) {
      db.finance.unshift({
        id: 'fin-hpp-' + Date.now(),
        refNo: orderNo,
        date: today,
        type: 'HPP Barang Terjual',
        flow: 'HPP',
        method: 'FIFO',
        affectsProfit: true,
        desc: `HPP ${orderNo} (${customerName})`,
        amount: Math.round(orderTotalCost)
      });
    }

    if (effectivePaid > 0) {
      db.paymentHistory.unshift({
        id: 'pay-' + Date.now(),
        date: new Date().toLocaleString('id-ID'),
        orderNo,
        customerName,
        amount: effectivePaid,
        method: newOrder.paymentMethod,
        note: 'Pembayaran saat transaksi kasir'
      });
    }

    logActivity('Transaksi Kasir', `Pesanan ${orderNo} (${customerName}) senilai ${formatRupiah(grandTotal)}`);

    // Bersihkan draft aktif (atau hapus jika ada >1 draft)
    if (db.posDrafts.length > 1) {
      db.posDrafts = db.posDrafts.filter(d => d.id !== draft.id);
      db.activeDraftId = db.posDrafts[0].id;
    } else {
      clearCurrentPosDraft();
    }

    saveDatabase();
    renderPosView();
    openReceiptModal(newOrder.id);
    showPopup('Pesanan Tersimpan', `No. Pesanan ${orderNo} berhasil dicatat.`, 'success');
  } finally {
    btn.disabled = false;
  }
}

// =========================================================================
// 3. PESANAN & TAGIHAN + REVERSAL STOK + PEMBAYARAN GABUNGAN FIFO/MANUAL
// =========================================================================
function renderOrdersTable() {
  const q = (document.getElementById('order-search-input')?.value || '').trim().toLowerCase();
  const statusFilter = document.getElementById('order-status-filter')?.value || 'ALL';
  const canCancelOrder = hasActionPermission('cancelOrder');

  const filtered = db.orders.filter(o => {
    const matchQ = !q ||
      String(o.orderNo || '').toLowerCase().includes(q) ||
      String(o.customerName || '').toLowerCase().includes(q) ||
      String(o.cashierName || '').toLowerCase().includes(q);
    let matchS = true;
    if (statusFilter === 'UNPAID') matchS = o.status !== 'Dibatalkan' && Number(o.remaining || 0) > 0;
    else if (statusFilter === 'PAID') matchS = o.status !== 'Dibatalkan' && Number(o.remaining || 0) <= 0;
    else if (statusFilter === 'CANCELLED') matchS = o.status === 'Dibatalkan';
    return matchQ && matchS;
  });

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  if (ordersPage > totalPages) ordersPage = totalPages;
  const startIdx = (ordersPage - 1) * PAGE_SIZE;
  const pageItems = filtered.slice(startIdx, startIdx + PAGE_SIZE);

  const tbody = document.getElementById('orders-table-body');
  if (pageItems.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" class="p-6 text-center opacity-60">Belum ada data pesanan.</td></tr>`;
  } else {
    tbody.innerHTML = pageItems.map(o => {
      const isCancelled = o.status === 'Dibatalkan';
      const rem = Number(o.remaining || 0);
      const payBadge = isCancelled
        ? `<span class="px-2 py-0.5 rounded-full bg-slate-500/20 text-slate-600 dark:text-slate-300 font-bold text-[10px]">Dibatalkan</span>`
        : rem <= 0
          ? `<span class="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-bold text-[10px]">Lunas</span>`
          : `<span class="px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-700 dark:text-rose-300 font-bold text-[10px]">${o.payStatus || 'Belum Lunas'}</span>`;

      return `
        <tr class="${isCancelled ? 'opacity-55' : ''}">
          <td class="p-2.5 font-mono font-bold">${o.orderNo}</td>
          <td class="p-2.5">
            <div>${o.date} ${o.time || ''}</div>
            ${o.deadline ? `<div class="text-[10px] text-amber-600 font-bold">DL: ${o.deadline.replace('T', ' ')}</div>` : ''}
          </td>
          <td class="p-2.5">
            <div class="font-bold">${o.customerName}</div>
            <div class="text-[10px] opacity-70">Kasir: ${o.cashierName || '-'}</div>
          </td>
          <td class="p-2.5">
            <div class="font-black">${formatRupiah(o.total)}</div>
            <div class="text-[10px] text-emerald-600">Bayar: ${formatRupiah(o.paid)}</div>
            <div class="text-[10px] text-rose-600 font-bold">Sisa: ${formatRupiah(rem)}</div>
          </td>
          <td class="p-2.5 space-y-1">
            <div>${payBadge}</div>
            <select ${isCancelled ? 'disabled' : ''} onchange="updateOrderProdStatus('${o.id}', this.value)" class="px-2 py-1 rounded-lg bg-white/80 dark:bg-slate-900/80 border text-[10px] font-bold outline-none" style="border-color: var(--color-border);">
              ${['Menunggu', 'Cetak', 'Finishing', 'Siap diambil', 'Pengiriman', 'Selesai'].map(st => `<option value="${st}" ${o.prodStatus === st ? 'selected' : ''}>${st}</option>`).join('')}
            </select>
          </td>
          <td class="p-2.5 text-center">
            <div class="inline-flex items-center gap-1">
              <button type="button" onclick="openReceiptModal('${o.id}')" title="Cetak Nota" class="p-1.5 rounded-lg theme-primary-btn"><i class="fa-solid fa-receipt"></i></button>
              <button type="button" onclick="openEditOrderModal('${o.id}')" title="Edit Pesanan" class="p-1.5 rounded-lg border" style="border-color: var(--color-border);"><i class="fa-solid fa-pen"></i></button>
              ${!isCancelled && canCancelOrder ? `<button type="button" onclick="cancelOrderWithReversal('${o.id}')" title="Batalkan & Reversal Stok" class="p-1.5 rounded-lg bg-rose-600/15 text-rose-600 hover:bg-rose-600/25"><i class="fa-solid fa-ban"></i></button>` : ''}
            </div>
          </td>
        </tr>
      `;
    }).join('');
  }

  renderPaginationControls('orders-pagination', ordersPage, totalPages, filtered.length, p => { ordersPage = p; renderOrdersTable(); });
}

function updateOrderProdStatus(orderId, newStatus) {
  const ord = db.orders.find(o => o.id === orderId);
  if (!ord) return;
  ord.prodStatus = newStatus;
  ord.history = ord.history || [];
  ord.history.push(`${new Date().toLocaleString('id-ID')}: Status produksi -> ${newStatus}`);
  logActivity('Status Produksi', `${ord.orderNo} diubah ke ${newStatus}`);
  saveDatabase();
  showPopup('Status Diperbarui', `${ord.orderNo}: ${newStatus}`, 'info');
}

function openEditOrderModal(orderId) {
  const ord = db.orders.find(o => o.id === orderId);
  if (!ord) return;
  document.getElementById('edit-ord-id').value = ord.id;
  document.getElementById('edit-ord-customer').value = ord.customerName;
  document.getElementById('edit-ord-wa').value = ord.customerWa || '';
  document.getElementById('edit-ord-prodstatus').value = ord.prodStatus || 'Cetak';
  document.getElementById('edit-ord-deadline').value = ord.deadline || '';
  document.getElementById('edit-ord-total').value = ord.total;
  document.getElementById('edit-ord-paid').value = ord.paid;
  document.getElementById('edit-ord-history-box').innerHTML = (ord.history || ['Belum ada histori']).map(h => `<div>• ${h}</div>`).join('');
  openModal('edit-order-modal');
}

function saveEditedOrder(e) {
  e.preventDefault();
  const id = document.getElementById('edit-ord-id').value;
  const ord = db.orders.find(o => o.id === id);
  if (!ord) return;
  const user = getCurrentUser();
  const canEditPayDown = hasActionPermission('editPaymentDown');

  ord.customerName = document.getElementById('edit-ord-customer').value.trim();
  ord.customerWa = document.getElementById('edit-ord-wa').value.trim();
  ord.prodStatus = document.getElementById('edit-ord-prodstatus').value;
  ord.deadline = document.getElementById('edit-ord-deadline').value;

  const newTotal = Math.max(0, Number(document.getElementById('edit-ord-total').value) || 0);
  const newPaid = Math.max(0, Number(document.getElementById('edit-ord-paid').value) || 0);

  if (!canEditPayDown && newPaid < Number(ord.paid || 0)) {
    showPopup('Akses Dibatasi', 'Akun ini tidak memiliki izin mengurangi nominal pembayaran tersimpan.', 'error');
    return;
  }

  ord.total = newTotal;
  ord.paid = Math.min(newPaid, newTotal);
  ord.remaining = Math.max(0, ord.total - ord.paid);
  ord.payStatus = computePayStatusLabel(ord.total, ord.paid, ord.remaining);

  ord.history = ord.history || [];
  ord.history.push(`${new Date().toLocaleString('id-ID')}: Diedit oleh ${user ? user.fullname : 'User'}`);
  logActivity('Edit Pesanan', `Pesanan ${ord.orderNo} diperbarui`);
  saveDatabase();
  closeModal('edit-order-modal');
  renderOrdersTable();
  showPopup('Pesanan Diperbarui', `${ord.orderNo} berhasil disimpan.`, 'success');
}

function cancelOrderWithReversal(orderId) {
  if (!hasActionPermission('cancelOrder')) {
    showPopup('Akses Ditolak', 'Akun Anda tidak memiliki akses untuk membatalkan pesanan & reversal stok.', 'error');
    return;
  }
  const ord = db.orders.find(o => o.id === orderId);
  if (!ord || ord.status === 'Dibatalkan') return;

  ord.status = 'Dibatalkan';
  const today = todayIsoDate();

  // Reversal stok produk fisik non-jasa & kembalikan layer FIFO HPP
  (ord.items || []).forEach(it => {
    if (it.productId && !it.isService) {
      const prod = db.products.find(p => p.id === it.productId);
      if (prod && !prod.isService) {
        const qtyNum = Number(it.qty || 0);
        prod.stock = Number(prod.stock || 0) + qtyNum;
        restoreInventoryFifo(it.costAllocations);
        db.stockMovements.unshift({
          id: 'sm-rev-' + Date.now() + '-' + Math.random().toString(36).slice(2, 5),
          date: today,
          productName: prod.name,
          type: 'Reversal Batal',
          delta: qtyNum,
          unit: prod.unit,
          note: `Pembatalan ${ord.orderNo}`
        });
      }
    }
  });

  // Hapus/balikkan entri Penjualan & HPP Barang Terjual terkait pesanan yang dibatalkan
  db.finance = db.finance.filter(f => !(f.refNo === ord.orderNo && (f.type === 'Penjualan' || f.type === 'HPP Barang Terjual')));

  ord.history = ord.history || [];
  ord.history.push(`${new Date().toLocaleString('id-ID')}: Dibatalkan & reversal stok oleh Admin`);
  logActivity('Pembatalan Pesanan', `Pesanan ${ord.orderNo} dibatalkan dengan reversal stok`);
  saveDatabase();
  renderOrdersTable();
  renderProductsTable();
  renderStockMovementsTable();
  showPopup('Pesanan Dibatalkan', `Stok untuk ${ord.orderNo} telah dikembalikan (reversal).`, 'warning');
}

function renderOrderedItemsHistoryTable() {
  const q = (document.getElementById('history-item-search')?.value || '').trim().toLowerCase();
  const rows = [];
  db.orders.filter(o => o.status !== 'Dibatalkan').forEach(o => {
    (o.items || []).forEach(it => {
      const match = !q ||
        String(o.customerName || '').toLowerCase().includes(q) ||
        String(it.name || '').toLowerCase().includes(q) ||
        String(o.orderNo || '').toLowerCase().includes(q);
      if (match) {
        rows.push({
          date: o.date,
          orderNo: o.orderNo,
          customerName: o.customerName,
          itemName: it.name,
          qty: it.qty,
          unit: it.unit || 'Pcs',
          price: it.price
        });
      }
    });
  });

  const tbody = document.getElementById('ordered-items-history-body');
  if (rows.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" class="p-4 text-center opacity-60">Belum ada histori item transaksi.</td></tr>`;
    return;
  }
  tbody.innerHTML = rows.slice(0, 40).map(r => `
    <tr>
      <td class="p-2"><span class="font-mono font-bold">${r.orderNo}</span> <span class="opacity-65">(${r.date})</span></td>
      <td class="p-2 font-semibold">${r.customerName}</td>
      <td class="p-2">${r.itemName}</td>
      <td class="p-2">${r.qty} ${r.unit}</td>
      <td class="p-2 text-right font-bold">${formatRupiah(r.price)}</td>
    </tr>
  `).join('');
}

// --- PEMBAYARAN GABUNGAN PELANGGAN (FIFO, SINGLE, FULL, MANUAL) ---
function populateDebtCustomersDropdown() {
  const sel = document.getElementById('debt-customer-select');
  const pmSel = document.getElementById('debt-pay-method');
  if (!sel || !pmSel) return;

  const activePms = db.paymentMethods.filter(m => m.active !== false);
  pmSel.innerHTML = activePms.map(m => `<option value="${m.name}">${m.name}</option>`).join('');

  const namesSet = new Set();
  db.customers.forEach(c => namesSet.add(c.name));
  db.orders.filter(o => o.status !== 'Dibatalkan').forEach(o => namesSet.add(o.customerName));
  const names = Array.from(namesSet).sort((a, b) => a.localeCompare(b, 'id'));

  const prev = sel.value;
  sel.innerHTML = `<option value="">-- Pilih Pelanggan --</option>` + names.map(n => {
    const rem = db.orders.filter(o => o.status !== 'Dibatalkan' && o.customerName === n).reduce((s, o) => s + Number(o.remaining || 0), 0);
    return `<option value="${n}">${n} ${rem > 0 ? `(Tagihan: ${formatRupiah(rem)})` : '(Lunas)'}</option>`;
  }).join('');
  if (prev && names.includes(prev)) sel.value = prev;
  else {
    const firstUnpaid = names.find(n => db.orders.some(o => o.status !== 'Dibatalkan' && o.customerName === n && Number(o.remaining || 0) > 0));
    if (firstUnpaid) sel.value = firstUnpaid;
  }

  renderCustomerDebtBreakdown();
}

function getCustomerUnpaidOrdersFifo(customerName) {
  return db.orders
    .filter(o => o.status !== 'Dibatalkan' && o.customerName === customerName && Number(o.remaining || 0) > 0)
    .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
}

function renderCustomerDebtBreakdown() {
  const custName = document.getElementById('debt-customer-select')?.value || '';
  const unpaidOrders = custName ? getCustomerUnpaidOrdersFifo(custName) : [];
  const totalRem = unpaidOrders.reduce((s, o) => s + Number(o.remaining || 0), 0);

  document.getElementById('debt-customer-total-rem').textContent = formatRupiah(totalRem);
  const listEl = document.getElementById('debt-customer-orders-list');
  const singleSel = document.getElementById('debt-single-order-select');
  const manualBox = document.getElementById('debt-manual-alloc-inputs');

  if (!custName || unpaidOrders.length === 0) {
    listEl.innerHTML = `<div class="opacity-70">Tidak ada sisa tagihan untuk pelanggan ini.</div>`;
    singleSel.innerHTML = `<option value="">-- Tidak ada tagihan --</option>`;
    manualBox.innerHTML = `<div class="opacity-70">Tidak ada pesanan ber-tagihan.</div>`;
    previewDebtAllocationCalc();
    return;
  }

  listEl.innerHTML = unpaidOrders.map((o, i) => `
    <div class="flex justify-between">
      <span>#${i + 1} <strong>${o.orderNo}</strong> (${o.date})</span>
      <span class="font-bold text-rose-600 dark:text-rose-400">Sisa: ${formatRupiah(o.remaining)}</span>
    </div>
  `).join('');

  singleSel.innerHTML = unpaidOrders.map(o => `<option value="${o.id}">${o.orderNo} (${o.date}) - Sisa ${formatRupiah(o.remaining)}</option>`).join('');

  manualBox.innerHTML = unpaidOrders.map(o => `
    <div class="flex items-center justify-between gap-2">
      <span class="truncate">${o.orderNo} (Sisa ${formatRupiah(o.remaining)})</span>
      <input type="number" data-manual-order-id="${o.id}" min="0" max="${o.remaining}" value="0" oninput="syncManualSumToPayAmount()" class="w-28 px-2 py-1 rounded-lg bg-white dark:bg-slate-800 border font-bold text-right outline-none" style="border-color: var(--color-border);" />
    </div>
  `).join('');

  previewDebtAllocationCalc();
}

function onDebtModeChanged() {
  const mode = document.getElementById('debt-pay-mode').value;
  document.getElementById('debt-single-order-wrapper').classList.toggle('hidden', mode !== 'single');
  document.getElementById('debt-manual-alloc-wrapper').classList.toggle('hidden', mode !== 'manual_priority');
  if (mode === 'full_all') fillFullCustomerDebt();
  else previewDebtAllocationCalc();
}

function fillFullCustomerDebt() {
  const custName = document.getElementById('debt-customer-select')?.value || '';
  const totalRem = getCustomerUnpaidOrdersFifo(custName).reduce((s, o) => s + Number(o.remaining || 0), 0);
  document.getElementById('debt-pay-mode').value = 'full_all';
  document.getElementById('debt-pay-amount').value = totalRem;
  previewDebtAllocationCalc();
}

function syncManualSumToPayAmount() {
  let sum = 0;
  document.querySelectorAll('#debt-manual-alloc-inputs [data-manual-order-id]').forEach(inp => {
    const maxVal = Number(inp.max || 0);
    let v = Math.max(0, Number(inp.value) || 0);
    if (v > maxVal) { v = maxVal; inp.value = v; }
    sum += v;
  });
  document.getElementById('debt-pay-amount').value = sum;
  previewDebtAllocationCalc();
}

function computeDebtAllocations() {
  const custName = document.getElementById('debt-customer-select')?.value || '';
  const mode = document.getElementById('debt-pay-mode')?.value || 'fifo_all';
  const payAmt = Math.max(0, Number(document.getElementById('debt-pay-amount')?.value) || 0);
  const unpaidOrders = custName ? getCustomerUnpaidOrdersFifo(custName) : [];
  const allocations = [];

  if (mode === 'single') {
    const targetId = document.getElementById('debt-single-order-select')?.value;
    const target = unpaidOrders.find(o => o.id === targetId);
    if (target && payAmt > 0) {
      const take = Math.min(Number(target.remaining || 0), payAmt);
      allocations.push({ orderId: target.id, orderNo: target.orderNo, beforeRem: Number(target.remaining || 0), alloc: take, afterRem: Number(target.remaining || 0) - take });
    }
  } else if (mode === 'manual_priority') {
    document.querySelectorAll('#debt-manual-alloc-inputs [data-manual-order-id]').forEach(inp => {
      const oid = inp.dataset.manualOrderId;
      const ord = unpaidOrders.find(o => o.id === oid);
      const take = Math.min(Number(ord?.remaining || 0), Math.max(0, Number(inp.value) || 0));
      if (ord && take > 0) {
        allocations.push({ orderId: ord.id, orderNo: ord.orderNo, beforeRem: Number(ord.remaining || 0), alloc: take, afterRem: Number(ord.remaining || 0) - take });
      }
    });
  } else {
    // fifo_all, partial_all, full_all -> Alokasi FIFO dari pesanan tertua
    let remCash = payAmt;
    for (const ord of unpaidOrders) {
      if (remCash <= 0) break;
      const remOrd = Number(ord.remaining || 0);
      const take = Math.min(remOrd, remCash);
      if (take > 0) {
        allocations.push({ orderId: ord.id, orderNo: ord.orderNo, beforeRem: remOrd, alloc: take, afterRem: remOrd - take });
        remCash -= take;
      }
    }
  }

  const totalAllocated = allocations.reduce((s, a) => s + a.alloc, 0);
  const totalBefore = unpaidOrders.reduce((s, o) => s + Number(o.remaining || 0), 0);
  const totalAfter = Math.max(0, totalBefore - totalAllocated);
  return { custName, mode, payAmt, allocations, totalAllocated, totalBefore, totalAfter };
}

function previewDebtAllocationCalc() {
  const simEl = document.getElementById('debt-sim-lines');
  if (!simEl) return;
  const { custName, allocations, totalAllocated, totalAfter } = computeDebtAllocations();
  if (!custName) {
    simEl.innerHTML = `Pilih pelanggan terlebih dahulu.`;
    return;
  }
  if (allocations.length === 0) {
    simEl.innerHTML = `Belum ada nominal alokasi. Sisa tagihan pelanggan saat ini: <strong>${formatRupiah(totalAfter)}</strong>.`;
    return;
  }
  simEl.innerHTML =
    allocations.map(a => `<div>• <strong>${a.orderNo}</strong>: Terbayar <strong>${formatRupiah(a.alloc)}</strong> → Sisa <strong>${formatRupiah(a.afterRem)}</strong></div>`).join('') +
    `<div class="pt-1 border-t font-extrabold" style="border-color: var(--color-border);">Total Teralokasi: ${formatRupiah(totalAllocated)} | Sisa Tagihan Pelanggan: ${formatRupiah(totalAfter)}</div>`;
}

function processAutoDebtPayment(e) {
  e.preventDefault();
  const btn = document.getElementById('debt-pay-submit-btn');
  if (btn.disabled) return;
  btn.disabled = true;

  try {
    const { custName, mode, allocations, totalAllocated } = computeDebtAllocations();
    if (!custName) {
      showPopup('Pilih Pelanggan', 'Silakan pilih pelanggan terlebih dahulu.', 'error');
      return;
    }
    if (totalAllocated <= 0) {
      showPopup('Nominal Kosong', 'Masukkan nominal pembayaran lebih dari Rp 0.', 'error');
      return;
    }

    const method = document.getElementById('debt-pay-method').value || 'Tunai';
    const today = todayIsoDate();

    allocations.forEach(a => {
      const ord = db.orders.find(o => o.id === a.orderId);
      if (!ord) return;
      ord.paid = Number(ord.paid || 0) + a.alloc;
      ord.remaining = Math.max(0, Number(ord.total || 0) - ord.paid);
      ord.payStatus = computePayStatusLabel(ord.total, ord.paid, ord.remaining);
      ord.history = ord.history || [];
      ord.history.push(`${new Date().toLocaleString('id-ID')}: Pembayaran ${formatRupiah(a.alloc)} (${method}, mode: ${mode})`);

      db.paymentHistory.unshift({
        id: 'pay-' + Date.now() + '-' + Math.random().toString(36).slice(2, 5),
        date: new Date().toLocaleString('id-ID'),
        orderNo: ord.orderNo,
        customerName: custName,
        amount: a.alloc,
        method,
        note: `Alokasi tagihan (${mode})`
      });
    });

    // Dicatat sebagai Pembayaran piutang (arus kas masuk), bukan penjualan baru
    db.finance.unshift({
      id: 'fin-piutang-' + Date.now(),
      refNo: 'PIUTANG-' + Date.now().toString().slice(-6),
      date: today,
      type: 'Pembayaran piutang',
      flow: 'Masuk',
      method,
      desc: `Pembayaran piutang ${custName} (${allocations.map(x => x.orderNo).join(', ')})`,
      amount: totalAllocated
    });

    logActivity('Pembayaran Tagihan', `Pelanggan ${custName} membayar ${formatRupiah(totalAllocated)} (${mode})`);
    saveDatabase();
    renderOrdersTable();
    populateDebtCustomersDropdown();
    document.getElementById('debt-pay-amount').value = '';
    openCombinedInvoiceModal(custName);
    showPopup('Pembayaran Berhasil', `Pembayaran ${formatRupiah(totalAllocated)} telah dialokasikan.`, 'success');
  } finally {
    btn.disabled = false;
  }
}

// --- INVOICE GABUNGAN PELANGGAN ---
function openCombinedInvoiceModal(overrideCustomerName = null) {
  const custName = overrideCustomerName || document.getElementById('debt-customer-select')?.value || '';
  if (!custName) {
    showPopup('Pilih Pelanggan', 'Pilih pelanggan untuk menampilkan Invoice Gabungan.', 'warning');
    return;
  }
  const orders = db.orders.filter(o => o.status !== 'Dibatalkan' && o.customerName === custName);
  const custObj = db.customers.find(c => c.name === custName);
  const totalAll = orders.reduce((s, o) => s + Number(o.total || 0), 0);
  const paidAll = orders.reduce((s, o) => s + Number(o.paid || 0), 0);
  const remAll = orders.reduce((s, o) => s + Number(o.remaining || 0), 0);
  const isLunas = remAll <= 0 && orders.length > 0;

  document.getElementById('cinv-store-name').textContent = db.store.name;
  document.getElementById('cinv-store-address').textContent = db.store.address;
  document.getElementById('cinv-store-wa').textContent = `WA: ${db.store.wa}`;
  document.getElementById('cinv-date').textContent = `Dicetak: ${new Date().toLocaleString('id-ID')}`;

  document.getElementById('cinv-customer-info').innerHTML = `
    <div><strong>Pelanggan:</strong> ${custName}</div>
    <div><strong>WhatsApp:</strong> ${custObj?.wa || orders[0]?.customerWa || '-'}</div>
    <div><strong>Jumlah Pesanan:</strong> ${orders.length} Pesanan</div>
  `;

  document.getElementById('cinv-orders-tbody').innerHTML = orders.length === 0
    ? `<tr><td colspan="6" class="p-3 text-center text-slate-500">Belum ada pesanan untuk pelanggan ini.</td></tr>`
    : orders.map(o => {
      const itemDesc = (o.items || []).map(i => `${i.name} (${i.qty} ${i.unit || 'Pcs'})`).join(', ');
      return `
        <tr>
          <td class="p-2 font-mono font-bold">${o.orderNo}</td>
          <td class="p-2">${o.date}</td>
          <td class="p-2">${itemDesc}</td>
          <td class="p-2 text-right font-bold">${formatRupiah(o.total)}</td>
          <td class="p-2 text-right text-emerald-700 font-bold">${formatRupiah(o.paid)}</td>
          <td class="p-2 text-right text-rose-700 font-bold">${formatRupiah(o.remaining)}</td>
        </tr>
      `;
    }).join('');

  document.getElementById('cinv-summary-footer').innerHTML = `
    <div class="space-y-0.5">
      <div>Total Seluruh Tagihan: <strong>${formatRupiah(totalAll)}</strong></div>
      <div>Total Sudah Dibayar: <strong class="text-emerald-700">${formatRupiah(paidAll)}</strong></div>
      <div class="text-sm font-black">SISA TAGIHAN: <span class="${isLunas ? 'text-emerald-700' : 'text-rose-700'}">${formatRupiah(remAll)}</span></div>
    </div>
    <div class="px-4 py-2 rounded-xl font-black text-sm border-2 ${isLunas ? 'border-emerald-600 text-emerald-700 bg-emerald-50' : 'border-rose-600 text-rose-700 bg-rose-50'}">
      STATUS: ${isLunas ? 'LUNAS' : 'BELUM LUNAS'}
    </div>
  `;

  openModal('combined-invoice-modal');
}

function printCombinedInvoice() {
  const box = document.getElementById('combined-invoice-capture');
  const pa = document.getElementById('print-area');
  pa.innerHTML = box.outerHTML;
  pa.classList.remove('hidden');
  window.print();
  setTimeout(() => { pa.classList.add('hidden'); pa.innerHTML = ''; }, 500);
}

async function downloadCombinedInvoiceWa() {
  const custName = document.getElementById('debt-customer-select')?.value || 'Pelanggan';
  const custObj = db.customers.find(c => c.name === custName);
  const box = document.getElementById('combined-invoice-capture');
  try {
    const canvas = await html2canvas(box, { scale: 2, backgroundColor: '#ffffff' });
    const link = document.createElement('a');
    link.download = `Invoice-Gabungan-${custName.replace(/\s+/g, '-')}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
  } catch (e) {}

  const cleanWa = String(custObj?.wa || '').replace(/[^0-9]/g, '');
  const waTarget = cleanWa.startsWith('0') ? '62' + cleanWa.slice(1) : cleanWa;
  const msg = encodeURIComponent(`Halo ${custName}, berikut Invoice Gabungan dari *${db.store.name}*.`);
  if (waTarget) window.open(`https://wa.me/${waTarget}?text=${msg}`, '_blank');
  showPopup('Invoice Gabungan Disiapkan', 'Gambar PNG diunduh; konfirmasi pengiriman dilakukan di WhatsApp.', 'info');
}

// --- NOTA / STRUK SATUAN ---
function openReceiptModal(orderId) {
  const ord = db.orders.find(o => o.id === orderId);
  if (!ord) return;
  activeReceiptOrderId = orderId;
  setReceiptFormat(activeReceiptFormat);
  openModal('receipt-modal');
}

function setReceiptFormat(fmt) {
  activeReceiptFormat = fmt;
  const btnT = document.getElementById('rec-fmt-thermal');
  const btnA = document.getElementById('rec-fmt-a4');
  const box = document.getElementById('receipt-capture-box');
  if (fmt === 'thermal') {
    btnT.className = 'px-3 py-1.5 rounded-xl theme-primary-btn';
    btnA.className = 'px-3 py-1.5 rounded-xl border';
    box.classList.remove('max-w-full');
  } else {
    btnA.className = 'px-3 py-1.5 rounded-xl theme-primary-btn';
    btnT.className = 'px-3 py-1.5 rounded-xl border';
  }

  const ord = db.orders.find(o => o.id === activeReceiptOrderId);
  if (!ord) return;

  const logoImg = document.getElementById('rec-logo-img');
  if (db.store.logoUrl) {
    logoImg.src = db.store.logoUrl;
    logoImg.classList.remove('hidden');
  } else {
    logoImg.classList.add('hidden');
  }

  document.getElementById('rec-store-name').textContent = db.store.name;
  document.getElementById('rec-store-address').textContent = db.store.address;
  document.getElementById('rec-store-wa').textContent = `WA: ${db.store.wa}`;

  document.getElementById('rec-meta').innerHTML = `
    <div>No. Order : <strong>${ord.orderNo}</strong></div>
    <div>Tanggal   : ${ord.date} ${ord.time || ''}</div>
    <div>Kasir     : ${ord.cashierName || '-'}</div>
    <div>Pelanggan : <strong>${ord.customerName}</strong> (${ord.customerWa || '-'})</div>
    ${ord.deadline ? `<div>Deadline  : ${ord.deadline.replace('T', ' ')}</div>` : ''}
  `;

  document.getElementById('rec-items').innerHTML = (ord.items || []).map(it => {
    const lineSub = Math.max(0, (Number(it.price || 0) * Number(it.qty || 0)) - Number(it.discountItem || 0));
    return `
      <div>
        <div class="font-bold">${it.name}</div>
        <div class="flex justify-between text-[10px] text-slate-600">
          <span>${it.qty} ${it.unit || 'Pcs'} x ${formatRupiah(it.price)}</span>
          <span class="font-bold text-slate-900">${formatRupiah(lineSub)}</span>
        </div>
        ${it.note ? `<div class="text-[10px] italic text-slate-500">Catatan: ${it.note}</div>` : ''}
      </div>
    `;
  }).join('');

  const rem = Number(ord.remaining || 0);
  const isLunas = rem <= 0 && ord.status !== 'Dibatalkan';
  document.getElementById('rec-totals').innerHTML = `
    <div class="flex justify-between"><span>Subtotal</span><span>${formatRupiah(ord.subtotal ?? ord.total)}</span></div>
    <div class="flex justify-between"><span>Diskon</span><span>- ${formatRupiah(ord.discount || 0)}</span></div>
    <div class="flex justify-between font-black text-xs border-t border-slate-300 pt-1"><span>TOTAL</span><span>${formatRupiah(ord.total)}</span></div>
    <div class="flex justify-between"><span>Dibayar (${ord.paymentMethod || 'Tunai'})</span><span>${formatRupiah(ord.paid)}</span></div>
    <div class="flex justify-between font-bold"><span>Sisa Tagihan</span><span>${formatRupiah(rem)}</span></div>
    ${ord.note ? `<div class="pt-1 text-[10px] text-slate-600">Catatan: ${ord.note}</div>` : ''}
    <div class="pt-1 text-[10px] text-center text-slate-600">${db.store.footerNote || ''}</div>
  `;

  const bankBox = document.getElementById('rec-bank-accounts');
  if (bankBox) {
    const activeBanks = (db.store.bankAccounts || []).filter(b => b.active !== false);
    if (activeBanks.length > 0) {
      bankBox.classList.remove('hidden');
      bankBox.innerHTML = `<div class="font-bold text-slate-700">Rekening Pembayaran:</div>` + activeBanks.map(b =>
        `<div>${b.bankName}: <strong>${b.accountNumber}</strong> a.n ${b.accountHolder}</div>`
      ).join('');
    } else if (db.store.bankInfo) {
      bankBox.classList.remove('hidden');
      bankBox.innerHTML = `<div class="font-bold text-slate-700">Info Bayar: ${db.store.bankInfo}</div>`;
    } else {
      bankBox.classList.add('hidden');
      bankBox.innerHTML = '';
    }
  }

  document.getElementById('rec-stamp-box').innerHTML = `
    <span class="inline-block px-3 py-1 rounded border-2 font-black text-xs ${isLunas ? 'border-emerald-700 text-emerald-700' : 'border-rose-700 text-rose-700'}">
      ${ord.status === 'Dibatalkan' ? 'DIBATALKAN' : (isLunas ? 'LUNAS' : 'BELUM LUNAS')}
    </span>
  `;
}

function saveAndPrintSingleReceipt() {
  const ord = db.orders.find(o => o.id === activeReceiptOrderId);
  if (ord) {
    ord.history = ord.history || [];
    ord.history.push(`${new Date().toLocaleString('id-ID')}: Invoice disimpan/dicetak`);
    saveDatabase();
  }
  const box = document.getElementById('receipt-capture-box');
  const pa = document.getElementById('print-area');
  pa.innerHTML = box.outerHTML;
  pa.classList.remove('hidden');
  window.print();
  setTimeout(() => { pa.classList.add('hidden'); pa.innerHTML = ''; }, 500);
}

function toggleWaSharePanel(forceState) {
  const panel = document.getElementById('wa-share-panel');
  if (!panel) return;
  const show = typeof forceState === 'boolean' ? forceState : panel.classList.contains('hidden');
  panel.classList.toggle('hidden', !show);
  const copyBtn = document.getElementById('wa-copy-pdf-btn');
  if (copyBtn) {
    const canCopyClipboard = Boolean(navigator.clipboard && window.ClipboardItem);
    copyBtn.classList.toggle('hidden', !canCopyClipboard);
  }
}

async function generateReceiptPdfBlob() {
  const ord = db.orders.find(o => o.id === activeReceiptOrderId);
  const box = document.getElementById('receipt-capture-box');
  if (!ord || !box) return null;
  const canvas = await html2canvas(box, { scale: 2, backgroundColor: '#ffffff' });
  const imgData = canvas.toDataURL('image/png');
  const jsPDFClass = window.jspdf?.jsPDF;
  if (!jsPDFClass) return null;
  const pdfWidth = 80;
  const pdfHeight = Math.max(100, (canvas.height * pdfWidth) / canvas.width);
  const pdf = new jsPDFClass({ orientation: 'p', unit: 'mm', format: [pdfWidth, pdfHeight] });
  pdf.addImage(imgData, 'PNG', 0, 0, pdfWidth, pdfHeight);
  return { blob: pdf.output('blob'), filename: `Invoice-${ord.orderNo}.pdf`, ord };
}

async function copyReceiptPdfToClipboard() {
  try {
    const res = await generateReceiptPdfBlob();
    if (!res) return showPopup('Gagal Membuat PDF', 'Library PDF belum siap.', 'error');
    if (navigator.clipboard && window.ClipboardItem) {
      try {
        await navigator.clipboard.write([new ClipboardItem({ 'application/pdf': res.blob })]);
        showPopup('PDF Disalin ke Clipboard', 'Silakan tempel (Ctrl+V) di WhatsApp. Tidak ada transaksi baru yang dibuat.', 'success');
        return;
      } catch (pdfClipErr) {
        // Fallback: browser tidak mendukung MIME application/pdf di ClipboardItem, unduh PDF otomatis
        const url = URL.createObjectURL(res.blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = res.filename;
        a.click();
        URL.revokeObjectURL(url);
        showPopup('Browser Tidak Mendukung Copy PDF', 'File PDF otomatis diunduh agar bisa dilampirkan manual di WhatsApp.', 'info');
        return;
      }
    }
    downloadReceiptPdf();
  } catch (e) {
    showPopup('Gagal Memproses PDF', e.message || 'Terjadi kesalahan.', 'error');
  }
}

async function downloadReceiptPdf() {
  try {
    const res = await generateReceiptPdfBlob();
    if (!res) return showPopup('Gagal Membuat PDF', 'Library PDF belum siap.', 'error');
    const url = URL.createObjectURL(res.blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = res.filename;
    a.click();
    URL.revokeObjectURL(url);
    showPopup('PDF Diunduh', `${res.filename} siap dilampirkan ke WhatsApp (tanpa mengubah transaksi).`, 'success');
  } catch (e) {
    showPopup('Gagal Unduh PDF', e.message || 'Terjadi kesalahan.', 'error');
  }
}

function buildReceiptWaText(ord) {
  const activeBanks = (db.store.bankAccounts || []).filter(b => b.active !== false);
  const bankLines = activeBanks.length
    ? '\n\nRekening Pembayaran:\n' + activeBanks.map(b => `- ${b.bankName}: ${b.accountNumber} a.n ${b.accountHolder}`).join('\n')
    : '';
  return `Halo ${ord.customerName},\nBerikut informasi invoice pesanan *${ord.orderNo}* dari *${db.store.name}*:\nTotal: ${formatRupiah(ord.total)}\nDibayar: ${formatRupiah(ord.paid)}\nSisa Tagihan: ${formatRupiah(ord.remaining)}\nStatus: ${Number(ord.remaining || 0) <= 0 ? 'LUNAS' : 'BELUM LUNAS'}${bankLines}`;
}

async function copyReceiptTextInfo() {
  const ord = db.orders.find(o => o.id === activeReceiptOrderId);
  if (!ord) return;
  const text = buildReceiptWaText(ord);
  try {
    await navigator.clipboard.writeText(text);
  } catch (e) {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); } catch (err) {}
    ta.remove();
  }
  showPopup('Teks Invoice Disalin', 'Informasi invoice disalin ke clipboard.', 'success');
}

function openWhatsAppForReceipt() {
  const ord = db.orders.find(o => o.id === activeReceiptOrderId);
  if (!ord) return;
  const cleanWa = String(ord.customerWa || '').replace(/[^0-9]/g, '');
  const waTarget = cleanWa.startsWith('0') ? '62' + cleanWa.slice(1) : cleanWa;
  const text = encodeURIComponent(buildReceiptWaText(ord));
  const url = waTarget ? `https://wa.me/${waTarget}?text=${text}` : `https://wa.me/?text=${text}`;
  window.open(url, '_blank');
}

// =========================================================================
// 4. LAPORAN PENJUALAN (ADMIN ONLY)
// =========================================================================
function getFilteredSalesReportOrders() {
  const buyer = (document.getElementById('sales-search-buyer')?.value || '').trim().toLowerCase();
  const itemQ = (document.getElementById('sales-search-item')?.value || '').trim().toLowerCase();
  const cashier = (document.getElementById('sales-search-cashier')?.value || '').trim().toLowerCase();
  const qtyQ = (document.getElementById('sales-search-qty')?.value || '').trim();
  const dFrom = document.getElementById('sales-search-date-from')?.value || '';
  const dTo = document.getElementById('sales-search-date-to')?.value || '';
  const paySt = document.getElementById('sales-search-paystatus')?.value || 'ALL';
  const prodSt = document.getElementById('sales-search-prodstatus')?.value || 'ALL';

  return db.orders.filter(o => {
    if (o.status === 'Dibatalkan') return false;
    const matchBuyer = !buyer || String(o.customerName || '').toLowerCase().includes(buyer) || String(o.orderNo || '').toLowerCase().includes(buyer);
    const matchCashier = !cashier || String(o.cashierName || '').toLowerCase().includes(cashier);
    const matchFrom = !dFrom || String(o.date || '') >= dFrom;
    const matchTo = !dTo || String(o.date || '') <= dTo;
    const matchPay = paySt === 'ALL' || (o.payStatus || (Number(o.remaining || 0) <= 0 ? 'Lunas' : 'Belum Bayar')) === paySt;
    const matchProd = prodSt === 'ALL' || o.prodStatus === prodSt;

    const items = o.items || [];
    const matchItem = !itemQ || items.some(it => String(it.name || '').toLowerCase().includes(itemQ) || String(it.code || '').toLowerCase().includes(itemQ));
    const matchQty = !qtyQ || items.some(it => String(it.qty) === qtyQ || String(it.qty).includes(qtyQ));

    return matchBuyer && matchCashier && matchFrom && matchTo && matchPay && matchProd && matchItem && matchQty;
  });
}

function resetSalesReportFilters() {
  ['sales-search-buyer', 'sales-search-item', 'sales-search-cashier', 'sales-search-qty', 'sales-search-date-from', 'sales-search-date-to'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });
  document.getElementById('sales-search-paystatus').value = 'ALL';
  document.getElementById('sales-search-prodstatus').value = 'ALL';
  salesReportPage = 1;
  renderSalesReportTable();
}

function renderSalesReportTable() {
  if (!canAccessTab('penjualan_lap')) return;
  const filtered = getFilteredSalesReportOrders();

  const totalOmzet = filtered.reduce((s, o) => s + Number(o.total || 0), 0);
  const totalPaid = filtered.reduce((s, o) => s + Number(o.paid || 0), 0);
  const totalRem = filtered.reduce((s, o) => s + Number(o.remaining || 0), 0);

  const soldMap = {};
  filtered.forEach(o => (o.items || []).forEach(it => { soldMap[it.name] = (soldMap[it.name] || 0) + Number(it.qty || 0); }));
  const topEntry = Object.entries(soldMap).sort((a, b) => b[1] - a[1])[0];

  document.getElementById('srep-kpi-count').textContent = filtered.length;
  document.getElementById('srep-kpi-omzet').textContent = formatRupiah(totalOmzet);
  document.getElementById('srep-kpi-paid').textContent = formatRupiah(totalPaid);
  document.getElementById('srep-kpi-rem').textContent = formatRupiah(totalRem);
  document.getElementById('srep-kpi-top').textContent = topEntry ? `${topEntry[0]} (${topEntry[1]})` : '-';

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  if (salesReportPage > totalPages) salesReportPage = totalPages;
  const pageItems = filtered.slice((salesReportPage - 1) * PAGE_SIZE, salesReportPage * PAGE_SIZE);

  const tbody = document.getElementById('sales-report-table-body');
  if (pageItems.length === 0) {
    tbody.innerHTML = `<tr><td colspan="11" class="p-6 text-center opacity-60">Tidak ada data penjualan sesuai filter.</td></tr>`;
  } else {
    tbody.innerHTML = pageItems.map(o => {
      const items = o.items || [];
      const itemStr = items.map(it => `${it.name} (${it.qty} ${it.unit || 'Pcs'})`).join('<br/>');
      const modalLines = items.map(it => {
        const qty = Math.max(1, Number(it.qty || 1));
        const unitCost = typeof it.unitCost === 'number'
          ? it.unitCost
          : (typeof it.totalCost === 'number' ? Math.round(it.totalCost / qty) : Number(db.products.find(p => p.id === it.productId)?.cost || 0));
        return formatRupiah(unitCost);
      }).join('<br/>');
      const jualLines = items.map(it => {
        const qty = Math.max(1, Number(it.qty || 1));
        const unitSell = Math.max(0, Number(it.price || 0) - Math.round(Number(it.discountItem || 0) / qty));
        return formatRupiah(unitSell);
      }).join('<br/>');
      const profitLines = items.map(it => {
        const qty = Math.max(1, Number(it.qty || 1));
        const unitCost = typeof it.unitCost === 'number'
          ? it.unitCost
          : (typeof it.totalCost === 'number' ? Math.round(it.totalCost / qty) : Number(db.products.find(p => p.id === it.productId)?.cost || 0));
        const unitSell = Math.max(0, Number(it.price || 0) - Math.round(Number(it.discountItem || 0) / qty));
        const unitProfit = unitSell - unitCost;
        const totalItemProfit = Math.round(unitProfit * Number(it.qty || 1));
        return qty > 1
          ? `<span>${formatRupiah(unitProfit)}</span> <span class="text-[10px] opacity-75">(Tot: ${formatRupiah(totalItemProfit)})</span>`
          : formatRupiah(totalItemProfit);
      }).join('<br/>');

      return `
        <tr>
          <td class="p-2.5"><div class="font-mono font-bold">${o.orderNo}</div><div class="text-[10px] opacity-70">${o.date} ${o.time || ''}</div></td>
          <td class="p-2.5"><div class="font-bold">${o.customerName}</div><div class="text-[10px] opacity-70">Kasir: ${o.cashierName || '-'}</div></td>
          <td class="p-2.5 max-w-xs">${itemStr}</td>
          <td class="p-2.5 text-right font-semibold text-amber-700 dark:text-amber-300">${modalLines}</td>
          <td class="p-2.5 text-right font-semibold">${jualLines}</td>
          <td class="p-2.5 text-right font-black text-emerald-600 dark:text-emerald-400">${profitLines}</td>
          <td class="p-2.5 text-right font-black">${formatRupiah(o.total)}</td>
          <td class="p-2.5 text-right text-emerald-600 font-bold">${formatRupiah(o.paid)}</td>
          <td class="p-2.5 text-right text-rose-600 font-bold">${formatRupiah(o.remaining)}</td>
          <td class="p-2.5"><span class="px-2 py-0.5 rounded-full theme-accent-badge text-[10px] font-bold">${o.prodStatus}</span></td>
          <td class="p-2.5 text-center"><button type="button" onclick="openReceiptModal('${o.id}')" class="p-1.5 rounded-lg theme-primary-btn"><i class="fa-solid fa-receipt"></i></button></td>
        </tr>
      `;
    }).join('');
  }
  renderPaginationControls('sales-report-pagination', salesReportPage, totalPages, filtered.length, p => { salesReportPage = p; renderSalesReportTable(); });
}

function printSalesReportPdf() {
  const filtered = getFilteredSalesReportOrders();
  const totalOmzet = filtered.reduce((s, o) => s + Number(o.total || 0), 0);
  const pa = document.getElementById('print-area');
  pa.innerHTML = `
    <div style="font-family: Inter, sans-serif; color:#000;">
      <h2 style="margin:0; font-weight:900;">LAPORAN PENJUALAN - ${db.store.name.toUpperCase()}</h2>
      <p style="font-size:12px; margin:4px 0 12px;">${db.store.address} • WA: ${db.store.wa}</p>
      <p style="font-size:12px; font-weight:700;">Total Transaksi: ${filtered.length} | Total Penjualan: ${formatRupiah(totalOmzet)}</p>
      <table border="1" cellspacing="0" cellpadding="6" style="width:100%; border-collapse:collapse; font-size:11px; margin-top:8px;">
        <thead><tr><th>No. Order</th><th>Tanggal</th><th>Pelanggan</th><th>Kasir</th><th>Total</th><th>Dibayar</th><th>Sisa</th></tr></thead>
        <tbody>
          ${filtered.map(o => `<tr><td>${o.orderNo}</td><td>${o.date}</td><td>${o.customerName}</td><td>${o.cashierName || '-'}</td><td>${formatRupiah(o.total)}</td><td>${formatRupiah(o.paid)}</td><td>${formatRupiah(o.remaining)}</td></tr>`).join('')}
        </tbody>
      </table>
    </div>
  `;
  pa.classList.remove('hidden');
  window.print();
  setTimeout(() => { pa.classList.add('hidden'); pa.innerHTML = ''; }, 500);
}

// =========================================================================
// 5. PRODUK & BARCODE (ADMIN ONLY + UPLOAD FOTO + PERGERAKAN STOK)
// =========================================================================
function toggleProductForm(show = null) {
  if (!canAccessTab('produk')) return;
  const card = document.getElementById('product-form-card');
  const willShow = show === null ? card.classList.contains('hidden') : show;
  if (willShow) {
    card.classList.remove('hidden');
    populateProductCategoriesDropdown();
    if (!document.getElementById('prod-edit-id').value) generateRandomProductCode();
  } else {
    card.classList.add('hidden');
    resetProductForm();
  }
}

function populateProductCategoriesDropdown() {
  const sel = document.getElementById('prod-category');
  if (!sel) return;
  sel.innerHTML = db.categories.map(c => `<option value="${c}">${c}</option>`).join('');
}

function quickAddProductCategory() {
  const name = prompt('Nama kategori produk baru:');
  if (!name || !name.trim()) return;
  const clean = name.trim();
  if (!db.categories.includes(clean)) {
    db.categories.push(clean);
    saveDatabase();
  }
  populateProductCategoriesDropdown();
  document.getElementById('prod-category').value = clean;
  showPopup('Kategori Ditambahkan', clean, 'success');
}

function toggleCustomUnitInput() {
  const uSel = document.getElementById('prod-unit');
  const cInp = document.getElementById('prod-unit-custom');
  cInp.classList.toggle('hidden', uSel.value !== 'Custom');
}

function generateRandomProductCode() {
  document.getElementById('prod-code').value = 'GG-' + Math.floor(100000 + Math.random() * 900000);
}

function handleProductImageFileChange(event) {
  const file = event.target.files?.[0];
  if (!file) return;
  const validTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
  if (!validTypes.includes(file.type)) {
    showPopup('Format Tidak Didukung', 'Gunakan file JPG, JPEG, PNG, atau WEBP.', 'error');
    event.target.value = '';
    return;
  }
  if (file.size > 2 * 1024 * 1024) {
    showPopup('Ukuran Terlalu Besar', 'Maksimal ukuran gambar 2 MB.', 'error');
    event.target.value = '';
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    document.getElementById('prod-image-data').value = reader.result;
    document.getElementById('prod-image-preview').src = reader.result;
    document.getElementById('prod-upload-status').textContent = `File siap: ${file.name} (${Math.round(file.size / 1024)} KB)`;
  };
  reader.readAsDataURL(file);
}

function clearProductImageSelection() {
  document.getElementById('prod-image-data').value = '';
  document.getElementById('prod-image-preview').src = 'https://placehold.co/110x110/7C3AED/FFFFFF?text=Produk';
  document.getElementById('prod-file-input').value = '';
  document.getElementById('prod-upload-status').textContent = 'Gambar dihapus / belum dipilih.';
}

function resetProductForm() {
  document.getElementById('product-form').reset();
  document.getElementById('prod-edit-id').value = '';
  document.getElementById('product-form-title').textContent = 'Tambah Produk Baru';
  document.getElementById('prod-unit-custom').classList.add('hidden');
  if (document.getElementById('prod-cost-note')) document.getElementById('prod-cost-note').value = '';
  renderProductCostBreakdownRows([]);
  clearProductImageSelection();
}

function renderProductCostBreakdownRows(rows = []) {
  const wrap = document.getElementById('prod-cost-breakdown-list');
  if (!wrap) return;
  if (!rows.length) {
    wrap.innerHTML = `<div class="text-[11px] opacity-60">Belum ada rincian. Anda bisa isi Harga Modal langsung atau klik "+ Tambah Rincian".</div>`;
    return;
  }
  wrap.innerHTML = rows.map((r, idx) => `
    <div class="grid grid-cols-12 gap-2 items-center prod-cost-row">
      <input type="text" value="${String(r.name || '').replace(/"/g, '&quot;')}" placeholder="Komponen biaya (mis. Bahan, Tinta, Ongkos)" class="col-span-7 px-2.5 py-1.5 rounded-lg bg-white/80 dark:bg-slate-900/80 border text-xs outline-none prod-cb-name" style="border-color: var(--color-border);" />
      <input type="number" min="0" value="${Number(r.amount || 0)}" oninput="recalcProductCostFromBreakdown()" placeholder="0" class="col-span-4 px-2.5 py-1.5 rounded-lg bg-white/80 dark:bg-slate-900/80 border text-xs font-bold outline-none prod-cb-amt" style="border-color: var(--color-border);" />
      <button type="button" onclick="removeProductCostBreakdownRow(${idx})" class="col-span-1 p-1.5 rounded-lg bg-rose-600/15 text-rose-600 text-xs"><i class="fa-solid fa-trash"></i></button>
    </div>
  `).join('');
}

function getProductCostBreakdownFromDom() {
  const rows = [];
  document.querySelectorAll('#prod-cost-breakdown-list .prod-cost-row').forEach(el => {
    const name = (el.querySelector('.prod-cb-name')?.value || '').trim();
    const amount = Math.max(0, Number(el.querySelector('.prod-cb-amt')?.value) || 0);
    if (name || amount > 0) rows.push({ name: name || 'Komponen Modal', amount });
  });
  return rows;
}

function addProductCostBreakdownRow() {
  const rows = getProductCostBreakdownFromDom();
  rows.push({ name: '', amount: 0 });
  renderProductCostBreakdownRows(rows);
}

function removeProductCostBreakdownRow(idx) {
  const rows = getProductCostBreakdownFromDom();
  rows.splice(idx, 1);
  renderProductCostBreakdownRows(rows);
  if (rows.length > 0) recalcProductCostFromBreakdown();
}

function recalcProductCostFromBreakdown() {
  const rows = getProductCostBreakdownFromDom();
  const sum = rows.reduce((s, r) => s + Number(r.amount || 0), 0);
  const costEl = document.getElementById('prod-cost');
  if (costEl && rows.length > 0) costEl.value = Math.round(sum);
}

function showProductCostHistory(productId) {
  const p = db.products.find(x => x.id === productId);
  if (!p) return;
  const hist = Array.isArray(p.costHistory) ? p.costHistory : [];
  if (!hist.length) {
    showPopup(`Riwayat Modal: ${p.name}`, `Harga modal saat ini: ${formatRupiah(p.cost || 0)}\nBelum ada riwayat perubahan tercatat.`, 'info');
    return;
  }
  const text = hist.map(h => {
    const bd = Array.isArray(h.breakdown) && h.breakdown.length
      ? ' [' + h.breakdown.map(b => `${b.name}: ${formatRupiah(b.amount)}`).join(', ') + ']'
      : '';
    return `• ${new Date(h.date).toLocaleString('id-ID')}: ${formatRupiah(h.oldCost)} → ${formatRupiah(h.newCost)} (${h.note || '-'})${bd}`;
  }).join('\n');
  showPopup(`Riwayat Harga Modal: ${p.name}`, text, 'info');
}

function saveProductForm(e) {
  e.preventDefault();
  if (!canAccessTab('produk')) {
    showPopup('Akses Ditolak', 'Akun Anda tidak memiliki akses untuk mengelola produk.', 'error');
    return;
  }
  const editId = document.getElementById('prod-edit-id').value;
  const name = document.getElementById('prod-name').value.trim();
  const code = document.getElementById('prod-code').value.trim();
  const isService = document.getElementById('prod-is-service').value === '1';
  const price = Math.max(0, Number(document.getElementById('prod-price').value) || 0);
  const cost = Math.max(0, Number(document.getElementById('prod-cost').value) || 0);
  const unitSel = document.getElementById('prod-unit').value;
  const unitCustom = document.getElementById('prod-unit-custom').value.trim();
  const unit = unitSel === 'Custom' ? (unitCustom || 'Pcs') : unitSel;
  const category = document.getElementById('prod-category').value;
  const stock = isService ? 0 : Math.max(0, Number(document.getElementById('prod-stock').value) || 0);
  const minStock = Math.max(0, Number(document.getElementById('prod-min-stock').value) || 15);
  const minOrderQty = Math.max(1, Number(document.getElementById('prod-min-order')?.value) || 1);
  const desc = document.getElementById('prod-desc').value.trim();
  const image = document.getElementById('prod-image-data').value || 'https://placehold.co/120x120/7C3AED/FFFFFF?text=GG';
  const today = todayIsoDate();

  const costBreakdown = getProductCostBreakdownFromDom();
  const costNote = (document.getElementById('prod-cost-note')?.value || '').trim();
  const nowIso = new Date().toISOString();

  if (editId) {
    if (!hasModulePermission('produk', 'edit')) {
      showPopup('Akses Ditolak', 'Anda tidak memiliki izin mengubah produk.', 'error');
      return;
    }
    const prod = db.products.find(p => p.id === editId);
    if (prod) {
      const prevStock = Number(prod.stock || 0);
      const prevCost = Number(prod.cost || 0);
      prod.name = name;
      prod.code = code;
      prod.isService = isService;
      prod.price = price;
      prod.cost = cost;
      prod.costBreakdown = costBreakdown;
      prod.costHistory = Array.isArray(prod.costHistory) ? prod.costHistory : [];
      if (prevCost !== cost || costNote) {
        prod.costHistory.unshift({
          date: nowIso,
          oldCost: prevCost,
          newCost: cost,
          breakdown: costBreakdown,
          note: costNote || 'Pembaruan harga modal manual'
        });
      }
      prod.unit = unit;
      prod.category = category;
      prod.stock = stock;
      prod.minStock = minStock;
      prod.minOrderQty = minOrderQty;
      prod.desc = desc;
      prod.image = image;

      if (!isService && stock !== prevStock) {
        db.stockMovements.unshift({
          id: 'sm-adj-' + Date.now(),
          date: today,
          productName: name,
          type: 'Penyesuaian',
          delta: stock - prevStock,
          unit,
          note: 'Edit stok produk oleh Admin'
        });
      }
      logActivity('Edit Produk', `Produk ${name} (${code}) diperbarui`);
    }
  } else {
    if (!hasModulePermission('produk', 'create')) {
      showPopup('Akses Ditolak', 'Anda tidak memiliki izin menambah produk.', 'error');
      return;
    }
    const newProdId = 'prod-' + Date.now();
    db.products.unshift({
      id: newProdId,
      name,
      code,
      isService,
      price,
      cost,
      costBreakdown,
      costHistory: [{
        date: nowIso,
        oldCost: 0,
        newCost: cost,
        breakdown: costBreakdown,
        note: costNote || 'Harga modal awal'
      }],
      unit,
      category,
      stock,
      minStock,
      minOrderQty,
      desc,
      image
    });
    if (!isService && stock > 0) {
      db.inventoryLayers = db.inventoryLayers || [];
      db.inventoryLayers.push({
        id: 'layer-init-' + Date.now(),
        productId: newProdId,
        kulakanId: null,
        refNo: 'STOK-AWAL',
        date: today,
        supplierName: 'Stok Awal',
        unitCost: cost,
        initialQty: stock,
        remainingQty: stock,
        createdAt: new Date().toISOString()
      });
      db.stockMovements.unshift({
        id: 'sm-init-' + Date.now(),
        date: today,
        productName: name,
        type: 'Stok Awal',
        delta: stock,
        unit,
        note: 'Produk baru ditambahkan'
      });
    }
    logActivity('Tambah Produk', `Produk ${name} (${code}) ditambahkan`);
  }

  saveDatabase();
  toggleProductForm(false);
  renderProductsTable();
  renderStockMovementsTable();
  showPopup('Produk Tersimpan', `${name} berhasil disimpan.`, 'success');
}

function editProduct(id) {
  if (!canAccessTab('produk')) return;
  const p = db.products.find(x => x.id === id);
  if (!p) return;
  toggleProductForm(true);
  document.getElementById('product-form-title').textContent = 'Edit Produk';
  document.getElementById('prod-edit-id').value = p.id;
  document.getElementById('prod-name').value = p.name;
  document.getElementById('prod-code').value = p.code;
  document.getElementById('prod-is-service').value = p.isService ? '1' : '0';
  document.getElementById('prod-price').value = p.price;
  document.getElementById('prod-cost').value = p.cost || 0;
  if (document.getElementById('prod-cost-note')) document.getElementById('prod-cost-note').value = '';
  renderProductCostBreakdownRows(Array.isArray(p.costBreakdown) ? p.costBreakdown : []);
  document.getElementById('prod-category').value = p.category;
  document.getElementById('prod-stock').value = p.stock;
  document.getElementById('prod-min-stock').value = p.minStock ?? 15;
  if (document.getElementById('prod-min-order')) document.getElementById('prod-min-order').value = p.minOrderQty ?? 1;
  document.getElementById('prod-desc').value = p.desc || '';
  document.getElementById('prod-image-data').value = p.image || '';
  document.getElementById('prod-image-preview').src = p.image || 'https://placehold.co/110x110/7C3AED/FFFFFF?text=Produk';

  const stdUnits = ['Pcs', 'Rim', 'Dus', 'Lusin', 'Meter', 'Lembar', 'Paket', 'Centimeter', 'Buku'];
  if (stdUnits.includes(p.unit)) {
    document.getElementById('prod-unit').value = p.unit;
    document.getElementById('prod-unit-custom').classList.add('hidden');
  } else {
    document.getElementById('prod-unit').value = 'Custom';
    document.getElementById('prod-unit-custom').classList.remove('hidden');
    document.getElementById('prod-unit-custom').value = p.unit;
  }
}

function deleteProduct(id) {
  if (!canAccessTab('produk') || !hasModulePermission('produk', 'delete')) {
    showPopup('Akses Ditolak', 'Akun Anda tidak memiliki izin untuk menghapus produk.', 'error');
    return;
  }
  const p = db.products.find(x => x.id === id);
  if (!p) return;
  db.products = db.products.filter(x => x.id !== id);
  logActivity('Hapus Produk', `Produk ${p.name} dihapus`);
  saveDatabase();
  renderProductsTable();
  showPopup('Produk Dihapus', `${p.name} telah dihapus.`, 'warning');
}

function openProductDetailModal(id) {
  const p = db.products.find(x => x.id === id);
  if (!p) return;
  document.getElementById('prod-detail-content').innerHTML = `
    <img src="${p.image || 'https://placehold.co/140x140/7C3AED/FFFFFF?text=GG'}" onerror="this.src='https://placehold.co/140x140/7C3AED/FFFFFF?text=GG'" class="w-28 h-28 mx-auto rounded-2xl object-cover border" style="border-color: var(--color-border);" />
    <div class="font-black text-sm">${p.name}</div>
    <div class="opacity-75">${p.category} • ${p.isService ? 'Jasa' : 'Stok: ' + p.stock + ' ' + p.unit}</div>
    <div class="font-extrabold text-sm" style="color: var(--color-primary);">Jual: ${formatRupiah(p.price)} / ${p.unit}</div>
    <div class="bg-white p-3 rounded-xl border flex justify-center">
      <svg id="barcode-svg-render"></svg>
    </div>
  `;
  openModal('product-detail-modal');
  setTimeout(() => {
    try {
      JsBarcode('#barcode-svg-render', p.code || 'GG000000', { format: 'CODE128', width: 1.8, height: 48, displayValue: true });
    } catch (e) {}
  }, 60);
}

function printBarcodeModal() {
  const box = document.getElementById('prod-detail-content');
  const pa = document.getElementById('print-area');
  pa.innerHTML = `<div style="text-align:center; padding:16px;">${box.innerHTML}</div>`;
  pa.classList.remove('hidden');
  window.print();
  setTimeout(() => { pa.classList.add('hidden'); pa.innerHTML = ''; }, 500);
}

function renderProductsTable() {
  const q = (document.getElementById('prod-search-input')?.value || '').trim().toLowerCase();
  const filtered = db.products.filter(p =>
    !q || p.name.toLowerCase().includes(q) || p.code.toLowerCase().includes(q) || p.category.toLowerCase().includes(q)
  );
  document.getElementById('prod-count-label').textContent = `${filtered.length} Produk`;

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  if (productsPage > totalPages) productsPage = totalPages;
  const pageItems = filtered.slice((productsPage - 1) * PAGE_SIZE, productsPage * PAGE_SIZE);

  const tbody = document.getElementById('products-table-body');
  if (pageItems.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" class="p-6 text-center opacity-60">Belum ada produk terdaftar.</td></tr>`;
  } else {
    tbody.innerHTML = pageItems.map(p => {
      const isLow = !p.isService && Number(p.stock || 0) <= Number(p.minStock ?? 15);
      return `
        <tr>
          <td class="p-2.5">
            <div class="flex items-center gap-2.5">
              <img src="${p.image || 'https://placehold.co/50x50/7C3AED/FFFFFF?text=GG'}" onerror="this.src='https://placehold.co/50x50/7C3AED/FFFFFF?text=GG'" class="w-10 h-10 rounded-xl object-cover shrink-0" />
              <div>
                <div class="font-extrabold">${p.name}</div>
                <div class="text-[10px] opacity-65">${p.desc || (p.isService ? 'Layanan Jasa' : 'Produk Fisik')}</div>
              </div>
            </div>
          </td>
          <td class="p-2.5 font-mono font-bold">${p.code}</td>
          <td class="p-2.5"><span class="px-2 py-0.5 rounded-full theme-accent-badge text-[10px] font-bold">${p.category}</span></td>
          <td class="p-2.5">
            ${p.isService
              ? `<span class="text-[11px] font-bold opacity-70">Jasa</span>`
              : `<span class="font-black ${isLow ? 'text-rose-600' : ''}">${p.stock} ${p.unit}</span> <span class="text-[10px] opacity-60">(Min ${p.minStock ?? 15})</span>`}
          </td>
          <td class="p-2.5">
            <div class="font-black" style="color: var(--color-primary);">Jual: ${formatRupiah(p.price)}</div>
            <div class="text-[10px] opacity-70">Modal: ${formatRupiah(p.cost || 0)}${p.costBreakdown?.length ? ` (${p.costBreakdown.length} rincian)` : ''}</div>
          </td>
          <td class="p-2.5 text-center">
            <div class="inline-flex items-center gap-1">
              <button type="button" onclick="showProductCostHistory('${p.id}')" title="Riwayat Harga Modal" class="p-1.5 rounded-lg theme-accent-badge"><i class="fa-solid fa-clock-rotate-left"></i></button>
              <button type="button" onclick="openProductDetailModal('${p.id}')" title="Barcode & Preview" class="p-1.5 rounded-lg border" style="border-color: var(--color-border);"><i class="fa-solid fa-barcode"></i></button>
              <button type="button" onclick="editProduct('${p.id}')" title="Edit" class="p-1.5 rounded-lg theme-primary-btn"><i class="fa-solid fa-pen"></i></button>
              <button type="button" onclick="deleteProduct('${p.id}')" title="Hapus" class="p-1.5 rounded-lg bg-rose-600/15 text-rose-600"><i class="fa-solid fa-trash"></i></button>
            </div>
          </td>
        </tr>
      `;
    }).join('');
  }
  renderPaginationControls('products-pagination', productsPage, totalPages, filtered.length, p => { productsPage = p; renderProductsTable(); });
}

function renderStockMovementsTable() {
  const tbody = document.getElementById('stock-movements-body');
  if (!tbody) return;
  if (db.stockMovements.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" class="p-4 text-center opacity-60">Belum ada histori pergerakan stok.</td></tr>`;
    return;
  }
  tbody.innerHTML = db.stockMovements.slice(0, 30).map(m => {
    const d = Number(m.delta || 0);
    return `
      <tr>
        <td class="p-2">${m.date}</td>
        <td class="p-2 font-bold">${m.productName}</td>
        <td class="p-2">${m.type}</td>
        <td class="p-2 font-black ${d >= 0 ? 'text-emerald-600' : 'text-rose-600'}">${d >= 0 ? '+' : ''}${d} ${m.unit || ''}</td>
        <td class="p-2 opacity-80">${m.note || '-'}</td>
      </tr>
    `;
  }).join('');
}

// =========================================================================
// 6. CUSTOMER / PEMBELI (FILTER TANGGAL + REGISTRASI & HISTORI TRANSAKSI)
// =========================================================================
function switchCustomerSubtab(sub) {
  customerSubtab = sub;
  const bReg = document.getElementById('cust-subtab-reg');
  const bTrx = document.getElementById('cust-subtab-trx');
  const pReg = document.getElementById('cust-panel-reg');
  const pTrx = document.getElementById('cust-panel-trx');
  if (sub === 'reg') {
    bReg.className = 'px-4 py-2 rounded-xl theme-primary-btn font-extrabold';
    bTrx.className = 'px-4 py-2 rounded-xl border font-extrabold';
    pReg.classList.remove('hidden');
    pTrx.classList.add('hidden');
  } else {
    bTrx.className = 'px-4 py-2 rounded-xl theme-primary-btn font-extrabold';
    bReg.className = 'px-4 py-2 rounded-xl border font-extrabold';
    pTrx.classList.remove('hidden');
    pReg.classList.add('hidden');
  }
  renderCustomerSubViews();
}

function applyCustomerQuickDate(preset) {
  const now = new Date();
  const end = todayIsoDate();
  let start = '';
  if (preset === 'today') start = end;
  else if (preset === 'yesterday') {
    const y = new Date(now); y.setDate(y.getDate() - 1);
    start = y.toISOString().split('T')[0];
    document.getElementById('cust-date-end').value = start;
    document.getElementById('cust-date-start').value = start;
    renderCustomerSubViews();
    return;
  } else if (preset === '7d') {
    const d = new Date(now); d.setDate(d.getDate() - 6);
    start = d.toISOString().split('T')[0];
  } else if (preset === 'month') start = end.slice(0, 7) + '-01';
  else if (preset === 'last_month') {
    const lm = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const lmEnd = new Date(now.getFullYear(), now.getMonth(), 0);
    start = lm.toISOString().split('T')[0];
    document.getElementById('cust-date-start').value = start;
    document.getElementById('cust-date-end').value = lmEnd.toISOString().split('T')[0];
    renderCustomerSubViews();
    return;
  } else if (preset === 'year') start = end.slice(0, 4) + '-01-01';

  document.getElementById('cust-date-start').value = start;
  document.getElementById('cust-date-end').value = end;
  renderCustomerSubViews();
}

function resetCustomerDateFilter() {
  document.getElementById('cust-date-start').value = '';
  document.getElementById('cust-date-end').value = '';
  renderCustomerSubViews();
}

function saveCustomerForm(e) {
  e.preventDefault();
  const id = document.getElementById('cust-edit-id').value;
  const name = document.getElementById('cust-name').value.trim();
  const wa = document.getElementById('cust-wa').value.trim();
  const address = document.getElementById('cust-address').value.trim();
  const note = document.getElementById('cust-note').value.trim();

  if (id) {
    const c = db.customers.find(x => x.id === id);
    if (c) {
      c.name = name;
      c.wa = wa;
      c.address = address;
      c.note = note;
      logActivity('Edit Pelanggan', `Pelanggan ${name} diperbarui`);
    }
  } else {
    db.customers.unshift({
      id: 'cust-' + Date.now(),
      name,
      wa,
      address,
      note,
      registeredDate: todayIsoDate()
    });
    logActivity('Tambah Pelanggan', `Pelanggan baru ${name} ditambahkan`);
  }

  saveDatabase();
  resetCustomerForm();
  renderCustomerSubViews();
  showPopup('Pelanggan Tersimpan', `${name} berhasil disimpan.`, 'success');
}

function editCustomer(id) {
  const c = db.customers.find(x => x.id === id);
  if (!c) return;
  document.getElementById('cust-edit-id').value = c.id;
  document.getElementById('cust-name').value = c.name;
  document.getElementById('cust-wa').value = c.wa;
  document.getElementById('cust-address').value = c.address || '';
  document.getElementById('cust-note').value = c.note || '';
  document.getElementById('cust-form-title').textContent = 'Edit Pelanggan';
}

function deleteCustomer(id) {
  if (!hasActionPermission('deleteData')) {
    showPopup('Akses Ditolak', 'Akun Anda tidak memiliki akses untuk menghapus data pelanggan.', 'error');
    return;
  }
  const c = db.customers.find(x => x.id === id);
  if (!c) return;
  db.customers = db.customers.filter(x => x.id !== id);
  logActivity('Hapus Pelanggan', `Pelanggan ${c.name} dihapus`);
  saveDatabase();
  renderCustomerSubViews();
  showPopup('Pelanggan Dihapus', `${c.name} telah dihapus.`, 'warning');
}

function resetCustomerForm() {
  document.getElementById('cust-edit-id').value = '';
  document.getElementById('cust-name').value = '';
  document.getElementById('cust-wa').value = '';
  document.getElementById('cust-address').value = '';
  document.getElementById('cust-note').value = '';
  document.getElementById('cust-form-title').textContent = 'Tambah / Edit Pelanggan';
}

function renderCustomerSubViews() {
  const q = (document.getElementById('cust-search-input')?.value || '').trim().toLowerCase();
  const dStart = document.getElementById('cust-date-start')?.value || '';
  const dEnd = document.getElementById('cust-date-end')?.value || '';

  if (customerSubtab === 'reg') {
    const filtered = db.customers.filter(c => {
      const matchQ = !q || c.name.toLowerCase().includes(q) || String(c.wa || '').toLowerCase().includes(q) || String(c.address || '').toLowerCase().includes(q);
      const regD = c.registeredDate || todayIsoDate();
      const matchFrom = !dStart || regD >= dStart;
      const matchTo = !dEnd || regD <= dEnd;
      return matchQ && matchFrom && matchTo;
    });

    const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    if (customersPage > totalPages) customersPage = totalPages;
    const pageItems = filtered.slice((customersPage - 1) * PAGE_SIZE, customersPage * PAGE_SIZE);

    const tbody = document.getElementById('customers-table-body');
    if (pageItems.length === 0) {
      tbody.innerHTML = `<tr><td colspan="4" class="p-6 text-center opacity-60">Belum ada data pelanggan sesuai filter.</td></tr>`;
    } else {
      tbody.innerHTML = pageItems.map(c => {
        const cOrders = db.orders.filter(o => o.status !== 'Dibatalkan' && o.customerName === c.name);
        const totalTrx = cOrders.reduce((s, o) => s + Number(o.total || 0), 0);
        const totalRem = cOrders.reduce((s, o) => s + Number(o.remaining || 0), 0);
        return `
          <tr>
            <td class="p-2.5"><div class="font-extrabold">${c.name}</div><div class="text-[10px] opacity-65">Daftar: ${c.registeredDate || '-'}</div></td>
            <td class="p-2.5"><div class="font-bold"><i class="fa-brands fa-whatsapp text-emerald-600 mr-1"></i>${c.wa || '-'}</div><div class="text-[10px] opacity-70">${c.address || '-'}</div></td>
            <td class="p-2.5"><div class="font-bold">${cOrders.length} Order (${formatRupiah(totalTrx)})</div><div class="text-[10px] font-bold ${totalRem > 0 ? 'text-rose-600' : 'text-emerald-600'}">Sisa: ${formatRupiah(totalRem)}</div></td>
            <td class="p-2.5 text-center">
              <div class="inline-flex items-center gap-1">
                <button type="button" onclick="openCombinedInvoiceModal('${c.name.replace(/'/g, "\\'")}')" title="Invoice Gabungan" class="p-1.5 rounded-lg theme-accent-badge"><i class="fa-solid fa-file-invoice"></i></button>
                <button type="button" onclick="editCustomer('${c.id}')" title="Edit" class="p-1.5 rounded-lg theme-primary-btn"><i class="fa-solid fa-pen"></i></button>
                ${hasActionPermission('deleteData') ? `<button type="button" onclick="deleteCustomer('${c.id}')" title="Hapus" class="p-1.5 rounded-lg bg-rose-600/15 text-rose-600"><i class="fa-solid fa-trash"></i></button>` : ''}
              </div>
            </td>
          </tr>
        `;
      }).join('');
    }
    renderPaginationControls('customers-pagination', customersPage, totalPages, filtered.length, p => { customersPage = p; renderCustomerSubViews(); });
  } else {
    const filteredOrders = db.orders.filter(o => {
      if (o.status === 'Dibatalkan') return false;
      const matchQ = !q || String(o.customerName || '').toLowerCase().includes(q) || String(o.orderNo || '').toLowerCase().includes(q);
      const matchFrom = !dStart || String(o.date || '') >= dStart;
      const matchTo = !dEnd || String(o.date || '') <= dEnd;
      return matchQ && matchFrom && matchTo;
    });

    const tbody = document.getElementById('customer-trx-history-body');
    if (filteredOrders.length === 0) {
      tbody.innerHTML = `<tr><td colspan="5" class="p-6 text-center opacity-60">Belum ada histori transaksi pelanggan pada periode ini.</td></tr>`;
    } else {
      tbody.innerHTML = filteredOrders.map(o => {
        const itemsDesc = (o.items || []).map(i => `${i.name} (${i.qty})`).join(', ');
        return `
          <tr>
            <td class="p-2.5"><div class="font-mono font-bold">${o.orderNo}</div><div class="text-[10px] opacity-65">${o.date}</div></td>
            <td class="p-2.5 font-bold">${o.customerName}</td>
            <td class="p-2.5">${itemsDesc}</td>
            <td class="p-2.5 text-right"><div class="font-black">${formatRupiah(o.total)}</div><div class="text-[10px] text-rose-600">Sisa: ${formatRupiah(o.remaining)}</div></td>
            <td class="p-2.5 text-center"><button type="button" onclick="openReceiptModal('${o.id}')" class="p-1.5 rounded-lg theme-primary-btn"><i class="fa-solid fa-receipt"></i></button></td>
          </tr>
        `;
      }).join('');
    }
  }
}

// =========================================================================
// 7 & 8. FIFO HPP, PEMBELIAN BARANG & SUPPLIER + HARGA MODAL
// =========================================================================
function consumeInventoryFifo(productId, qtyNeeded, fallbackUnitCost = 0) {
  db.inventoryLayers = db.inventoryLayers || [];
  let remaining = Math.max(0, Number(qtyNeeded || 0));
  let totalCost = 0;
  const allocations = [];

  const layers = db.inventoryLayers
    .filter(l => l.productId === productId && Number(l.remainingQty || 0) > 0)
    .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')) || String(a.createdAt || '').localeCompare(String(b.createdAt || '')));

  for (const layer of layers) {
    if (remaining <= 0) break;
    const avail = Number(layer.remainingQty || 0);
    const take = Math.min(avail, remaining);
    const unitCost = Number(layer.unitCost || 0);
    layer.remainingQty = avail - take;
    remaining -= take;
    totalCost += take * unitCost;
    allocations.push({ layerId: layer.id, qty: take, unitCost });
  }

  if (remaining > 0) {
    const fbCost = Math.max(0, Number(fallbackUnitCost || 0));
    totalCost += remaining * fbCost;
    allocations.push({ layerId: null, qty: remaining, unitCost: fbCost });
  }

  return { totalCost: Math.round(totalCost), allocations };
}

function restoreInventoryFifo(allocations) {
  if (!Array.isArray(allocations) || !db.inventoryLayers) return;
  allocations.forEach(a => {
    if (!a.layerId) return;
    const layer = db.inventoryLayers.find(l => l.id === a.layerId);
    if (layer) {
      layer.remainingQty = Number(layer.remainingQty || 0) + Number(a.qty || 0);
    }
  });
}

function getInventoryValueTotal() {
  db.inventoryLayers = db.inventoryLayers || [];
  let totalVal = 0;
  (db.products || []).forEach(p => {
    if (p.isService) return;
    const stock = Math.max(0, Number(p.stock || 0));
    if (stock <= 0) return;
    const layers = db.inventoryLayers.filter(l => l.productId === p.id && Number(l.remainingQty || 0) > 0);
    const trackedQty = layers.reduce((s, l) => s + Number(l.remainingQty || 0), 0);
    const trackedVal = layers.reduce((s, l) => s + Number(l.remainingQty || 0) * Number(l.unitCost || 0), 0);
    const untrackedQty = Math.max(0, stock - trackedQty);
    totalVal += trackedVal + untrackedQty * Number(p.cost || 0);
  });
  return Math.round(totalVal);
}

function getKulakanRemainingDebt(k) {
  if (!k || k.status === 'Dibatalkan') return 0;
  if (typeof k.remainingDebt === 'number') return Math.max(0, k.remainingDebt);
  const isUnpaid = k.payType === 'Kredit' || k.payType === 'Belum Lunas';
  return isUnpaid ? Math.max(0, Number(k.total || 0)) : 0;
}

function renderKulakanView() {
  if (!canAccessTab('kulakan')) return;
  const dateInput = document.getElementById('kulakan-date');
  if (dateInput && !dateInput.value) dateInput.value = todayIsoDate();

  const pSel = document.getElementById('kulakan-product-select');
  const sSel = document.getElementById('kulakan-supplier-select');
  const prevP = pSel.value;
  const prevS = sSel.value;
  pSel.innerHTML = `<option value="MANUAL">-- Input Produk Manual --</option>` + db.products.map(p => `<option value="${p.id}">${p.name} (Stok: ${p.stock} ${p.unit})</option>`).join('');
  sSel.innerHTML = `<option value="Tanpa Supplier">-- Tanpa Supplier --</option>` + db.suppliers.map(s => `<option value="${s.name}">${s.name}</option>`).join('');
  if (prevP) pSel.value = prevP;
  if (prevS) sSel.value = prevS;

  const q = (document.getElementById('kulakan-search-input')?.value || '').trim().toLowerCase();
  const filtered = db.kulakan.filter(k =>
    !q || String(k.refNo || '').toLowerCase().includes(q) || String(k.productName || '').toLowerCase().includes(q) || String(k.supplierName || '').toLowerCase().includes(q)
  );

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  if (kulakanPage > totalPages) kulakanPage = totalPages;
  const pageItems = filtered.slice((kulakanPage - 1) * PAGE_SIZE, kulakanPage * PAGE_SIZE);

  const tbody = document.getElementById('kulakan-table-body');
  if (pageItems.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" class="p-6 text-center opacity-60">Belum ada data pembelian barang.</td></tr>`;
  } else {
    tbody.innerHTML = pageItems.map(k => {
      const isCanc = k.status === 'Dibatalkan';
      const debt = getKulakanRemainingDebt(k);
      const isPaid = debt <= 0;
      const statusLabel = isCanc ? 'Dibatalkan' : (isPaid ? `Lunas (${k.payMethod || k.payType || 'Tunai'})` : `Belum Lunas (Utang ${formatRupiah(debt)})`);
      const unitCostDisp = Number(k.unitCost || (Number(k.qty || 1) > 0 ? Math.round(Number(k.total || 0) / Number(k.qty || 1)) : 0));
      return `
        <tr class="${isCanc ? 'opacity-50' : ''}">
          <td class="p-2.5"><div class="font-mono font-bold">${k.refNo}</div><div class="text-[10px] opacity-65">${k.date}</div></td>
          <td class="p-2.5"><div class="font-bold">${k.productName}</div><div class="text-[10px] opacity-70">Supplier: ${k.supplierName} • @${formatRupiah(unitCostDisp)}</div></td>
          <td class="p-2.5 font-extrabold">${k.qty}</td>
          <td class="p-2.5"><div class="font-black">${formatRupiah(k.total)}</div><div class="text-[10px] font-bold ${isCanc ? 'text-rose-600' : (isPaid ? 'text-emerald-600' : 'text-amber-600')}">${statusLabel}</div></td>
          <td class="p-2.5 text-center">
            ${!isCanc ? `
              <div class="inline-flex gap-1">
                ${!isPaid ? `<button type="button" onclick="paySupplierDebt('${k.id}')" title="Lunasi Utang Supplier" class="px-2 py-1 rounded-lg bg-emerald-600 text-white text-[10px] font-bold">Bayar</button>` : ''}
                <button type="button" onclick="editKulakan('${k.id}')" title="Edit" class="p-1.5 rounded-lg theme-primary-btn"><i class="fa-solid fa-pen"></i></button>
                <button type="button" onclick="cancelKulakanReversal('${k.id}')" title="Batalkan & Reversal Stok" class="p-1.5 rounded-lg bg-rose-600/15 text-rose-600"><i class="fa-solid fa-ban"></i></button>
              </div>
            ` : `<span class="text-[10px]">-</span>`}
          </td>
        </tr>
      `;
    }).join('');
  }
  renderPaginationControls('kulakan-pagination', kulakanPage, totalPages, filtered.length, p => { kulakanPage = p; renderKulakanView(); });
}

function recalcKulakanTotal() {
  const qty = Math.max(0, Number(document.getElementById('kulakan-qty')?.value) || 0);
  const unitCost = Math.max(0, Number(document.getElementById('kulakan-unit-cost')?.value) || 0);
  const totalEl = document.getElementById('kulakan-total');
  if (totalEl) totalEl.value = Math.round(qty * unitCost);
}

function onKulakanSupplierOrProductChange() {
  const prodVal = document.getElementById('kulakan-product-select')?.value;
  const supVal = document.getElementById('kulakan-supplier-select')?.value;
  if (!prodVal || prodVal === 'MANUAL') return;
  const sp = (db.supplierProducts || []).find(x => x.productId === prodVal && x.supplierName === supVal);
  const prod = db.products.find(p => p.id === prodVal);
  const unitCostEl = document.getElementById('kulakan-unit-cost');
  if (unitCostEl) {
    unitCostEl.value = sp ? Number(sp.costPrice || 0) : Number(prod?.cost || 0);
    recalcKulakanTotal();
  }
}

function onKulakanProductChange() {
  const val = document.getElementById('kulakan-product-select').value;
  document.getElementById('kulakan-manual-name-wrap').classList.toggle('hidden', val !== 'MANUAL');
  onKulakanSupplierOrProductChange();
}

function saveKulakanForm(e) {
  e.preventDefault();
  if (!canAccessTab('kulakan')) return;
  const editId = document.getElementById('kulakan-edit-id').value;
  const date = document.getElementById('kulakan-date')?.value || todayIsoDate();
  const prodSelVal = document.getElementById('kulakan-product-select').value;
  const manualName = document.getElementById('kulakan-manual-name').value.trim();
  const supplierName = document.getElementById('kulakan-supplier-select').value;
  const qty = Math.max(0.1, Number(document.getElementById('kulakan-qty').value) || 1);
  const unitCost = Math.max(0, Number(document.getElementById('kulakan-unit-cost').value) || 0);
  const total = Math.max(0, Number(document.getElementById('kulakan-total').value) || Math.round(qty * unitCost));
  const payType = document.getElementById('kulakan-pay-type').value;
  const payMethod = document.getElementById('kulakan-pay-method')?.value || 'Tunai';
  const note = document.getElementById('kulakan-note').value.trim();

  const prodObj = prodSelVal !== 'MANUAL' ? db.products.find(p => p.id === prodSelVal) : null;
  const productName = prodObj ? prodObj.name : (manualName || 'Bahan Cetak');
  const isPaid = payType === 'Lunas' || payType === 'Tunai';

  if (editId) {
    const old = db.kulakan.find(k => k.id === editId);
    if (!old) return;
    const oldQty = Number(old.qty || 0);
    const diffQty = qty - oldQty;

    if (old.productId && diffQty !== 0) {
      const pOld = db.products.find(p => p.id === old.productId);
      if (pOld && !pOld.isService) {
        pOld.stock = Math.max(0, Number(pOld.stock || 0) + diffQty);
        db.stockMovements.unshift({
          id: 'sm-kdiff-' + Date.now(),
          date,
          productName: pOld.name,
          type: 'Edit Pembelian',
          delta: diffQty,
          unit: pOld.unit,
          note: `Selisih edit ${old.refNo}`
        });
      }
    }

    const layer = (db.inventoryLayers || []).find(l => l.kulakanId === old.id);
    if (layer) {
      layer.unitCost = unitCost;
      layer.initialQty = qty;
      layer.remainingQty = Math.max(0, Number(layer.remainingQty || 0) + diffQty);
    }

    old.date = date;
    old.productId = prodObj ? prodObj.id : null;
    old.productName = productName;
    old.supplierName = supplierName;
    old.qty = qty;
    old.unitCost = unitCost;
    old.total = total;
    old.payType = isPaid ? 'Lunas' : 'Belum Lunas';
    old.payMethod = payMethod;
    old.paidAmount = isPaid ? total : Number(old.paidAmount || 0);
    old.remainingDebt = isPaid ? 0 : Math.max(0, total - Number(old.paidAmount || 0));
    old.note = note;

    const finRow = db.finance.find(f => f.refNo === old.refNo && (f.type === 'Pembelian Persediaan' || f.type === 'Pembelian'));
    if (finRow) {
      finRow.date = date;
      finRow.amount = total;
      finRow.method = payMethod;
      finRow.desc = `Pembelian Persediaan ${productName} (${supplierName})`;
    }
    logActivity('Edit Pembelian', `${old.refNo} diperbarui`);
  } else {
    const refNo = 'KUL-' + Date.now().toString().slice(-6);
    const kulId = 'kul-' + Date.now();
    db.kulakan.unshift({
      id: kulId,
      refNo,
      date,
      productId: prodObj ? prodObj.id : null,
      productName,
      supplierName,
      qty,
      unitCost,
      total,
      payType: isPaid ? 'Lunas' : 'Belum Lunas',
      payMethod,
      paidAmount: isPaid ? total : 0,
      remainingDebt: isPaid ? 0 : total,
      note,
      status: 'Aktif'
    });

    if (prodObj && !prodObj.isService) {
      prodObj.stock = Number(prodObj.stock || 0) + qty;
      db.inventoryLayers = db.inventoryLayers || [];
      db.inventoryLayers.push({
        id: 'layer-' + Date.now() + '-' + Math.random().toString(36).slice(2, 5),
        productId: prodObj.id,
        kulakanId: kulId,
        refNo,
        date,
        supplierName,
        unitCost,
        initialQty: qty,
        remainingQty: qty,
        createdAt: new Date().toISOString()
      });
      db.stockMovements.unshift({
        id: 'sm-kadd-' + Date.now(),
        date,
        productName: prodObj.name,
        type: 'Pembelian',
        delta: qty,
        unit: prodObj.unit,
        note: `Pembelian ${refNo} (@${formatRupiah(unitCost)})`
      });
    }

    if (isPaid && total > 0) {
      db.finance.unshift({
        id: 'fin-kul-' + Date.now(),
        refNo,
        date,
        type: 'Pembelian Persediaan',
        flow: 'Keluar',
        method: payMethod,
        affectsProfit: false,
        desc: `Pembelian Persediaan ${productName} (${supplierName})`,
        amount: total
      });
    }
    logActivity('Pembelian Barang', `${refNo} (${productName} x${qty} @${formatRupiah(unitCost)})`);
  }

  saveDatabase();
  resetKulakanForm();
  renderKulakanView();
  renderProductsTable();
  renderSuppliersTable();
  showPopup('Pembelian Tersimpan', 'Stok, layer HPP FIFO, dan persediaan berhasil diperbarui.', 'success');
}

function paySupplierDebt(kulakanId) {
  if (!canAccessTab('kulakan') && !canAccessTab('supplier')) return;
  const k = db.kulakan.find(x => x.id === kulakanId);
  if (!k || k.status === 'Dibatalkan') return;
  const debt = getKulakanRemainingDebt(k);
  if (debt <= 0) return;

  k.paidAmount = Number(k.total || 0);
  k.remainingDebt = 0;
  k.payType = 'Lunas';

  db.finance.unshift({
    id: 'fin-debt-' + Date.now(),
    refNo: k.refNo,
    date: todayIsoDate(),
    type: 'Pembayaran Utang Supplier',
    flow: 'Keluar',
    method: k.payMethod || 'Transfer Bank',
    affectsProfit: false,
    desc: `Pelunasan Utang ${k.refNo} (${k.supplierName})`,
    amount: debt
  });

  logActivity('Bayar Utang Supplier', `Pelunasan ${k.refNo} ke ${k.supplierName} sebesar ${formatRupiah(debt)}`);
  saveDatabase();
  renderKulakanView();
  renderSuppliersTable();
  renderReportsView();
  showPopup('Utang Lunas', `Utang ${k.refNo} sebesar ${formatRupiah(debt)} berhasil dilunasi (tidak mengurangi laba dua kali).`, 'success');
}

function editKulakan(id) {
  const k = db.kulakan.find(x => x.id === id);
  if (!k) return;
  document.getElementById('kulakan-edit-id').value = k.id;
  if (document.getElementById('kulakan-date')) document.getElementById('kulakan-date').value = k.date || todayIsoDate();
  document.getElementById('kulakan-product-select').value = k.productId || 'MANUAL';
  onKulakanProductChange();
  document.getElementById('kulakan-manual-name').value = k.productId ? '' : k.productName;
  document.getElementById('kulakan-supplier-select').value = k.supplierName || 'Tanpa Supplier';
  document.getElementById('kulakan-qty').value = k.qty;
  document.getElementById('kulakan-unit-cost').value = k.unitCost || (Number(k.qty || 1) > 0 ? Math.round(Number(k.total || 0) / Number(k.qty || 1)) : 0);
  document.getElementById('kulakan-total').value = k.total;
  document.getElementById('kulakan-pay-type').value = (k.payType === 'Kredit' || k.payType === 'Belum Lunas') ? 'Belum Lunas' : 'Lunas';
  if (document.getElementById('kulakan-pay-method')) document.getElementById('kulakan-pay-method').value = k.payMethod || 'Tunai';
  document.getElementById('kulakan-note').value = k.note || '';
  document.getElementById('kulakan-form-title').textContent = `Edit Pembelian (${k.refNo})`;
}

function cancelKulakanReversal(id) {
  if (!canAccessTab('kulakan')) return;
  const k = db.kulakan.find(x => x.id === id);
  if (!k || k.status === 'Dibatalkan') return;
  k.status = 'Dibatalkan';
  k.remainingDebt = 0;
  const today = todayIsoDate();

  if (k.productId) {
    const p = db.products.find(x => x.id === k.productId);
    if (p && !p.isService) {
      const qtyNum = Number(k.qty || 0);
      p.stock = Math.max(0, Number(p.stock || 0) - qtyNum);
      db.inventoryLayers = (db.inventoryLayers || []).filter(l => l.kulakanId !== k.id);
      db.stockMovements.unshift({
        id: 'sm-krev-' + Date.now(),
        date: today,
        productName: p.name,
        type: 'Reversal Batal Pembelian',
        delta: -qtyNum,
        unit: p.unit,
        note: `Batal ${k.refNo}`
      });
    }
  }
  db.finance = db.finance.filter(f => !(f.refNo === k.refNo && (f.type === 'Pembelian Persediaan' || f.type === 'Pembelian' || f.type === 'Pembayaran Utang Supplier')));
  logActivity('Batal Pembelian', `${k.refNo} dibatalkan, stok & keuangan disesuaikan`);
  saveDatabase();
  renderKulakanView();
  renderProductsTable();
  renderSuppliersTable();
  renderReportsView();
  showPopup('Pembelian Dibatalkan', `Stok dan catatan keuangan untuk ${k.refNo} telah disesuaikan.`, 'warning');
}

function resetKulakanForm() {
  document.getElementById('kulakan-edit-id').value = '';
  if (document.getElementById('kulakan-date')) document.getElementById('kulakan-date').value = todayIsoDate();
  document.getElementById('kulakan-manual-name').value = '';
  document.getElementById('kulakan-qty').value = '1';
  document.getElementById('kulakan-unit-cost').value = '0';
  document.getElementById('kulakan-total').value = '';
  document.getElementById('kulakan-pay-type').value = 'Lunas';
  if (document.getElementById('kulakan-pay-method')) document.getElementById('kulakan-pay-method').value = 'Tunai';
  document.getElementById('kulakan-note').value = '';
  document.getElementById('kulakan-form-title').textContent = 'Input / Edit Pembelian Barang';
  onKulakanProductChange();
}

function saveSupplierForm(e) {
  e.preventDefault();
  const isEdit = Boolean(id);
  if (!canAccessTab('supplier') || !hasModulePermission('supplier', isEdit ? 'edit' : 'create')) {
    showPopup('Akses Ditolak', 'Anda tidak memiliki izin mengelola supplier.', 'error');
    return;
  }
  const id = document.getElementById('sup-edit-id').value;
  const name = document.getElementById('sup-name').value.trim();
  const wa = document.getElementById('sup-wa').value.trim();
  const address = document.getElementById('sup-address').value.trim();
  const note = document.getElementById('sup-note').value.trim();

  if (id) {
    const s = db.suppliers.find(x => x.id === id);
    if (s) { s.name = name; s.wa = wa; s.address = address; s.note = note; }
  } else {
    db.suppliers.unshift({ id: 'sup-' + Date.now(), name, wa, address, note });
  }
  logActivity('Supplier', `Data supplier ${name} disimpan`);
  saveDatabase();
  resetSupplierForm();
  renderSuppliersTable();
  showPopup('Supplier Tersimpan', name, 'success');
}

function editSupplier(id) {
  const s = db.suppliers.find(x => x.id === id);
  if (!s) return;
  document.getElementById('sup-edit-id').value = s.id;
  document.getElementById('sup-name').value = s.name;
  document.getElementById('sup-wa').value = s.wa;
  document.getElementById('sup-address').value = s.address || '';
  document.getElementById('sup-note').value = s.note || '';
}

function deleteSupplier(id) {
  if (!canAccessTab('supplier') || !hasModulePermission('supplier', 'delete')) {
    showPopup('Akses Ditolak', 'Akun Anda tidak memiliki izin menghapus supplier.', 'error');
    return;
  }
  db.suppliers = db.suppliers.filter(x => x.id !== id);
  saveDatabase();
  renderSuppliersTable();
}

function resetSupplierForm() {
  document.getElementById('sup-edit-id').value = '';
  document.getElementById('sup-name').value = '';
  document.getElementById('sup-wa').value = '';
  document.getElementById('sup-address').value = '';
  document.getElementById('sup-note').value = '';
}

function payAllDebtForSupplier(supplierName) {
  const unpaidList = db.kulakan.filter(k => k.status !== 'Dibatalkan' && k.supplierName === supplierName && getKulakanRemainingDebt(k) > 0);
  if (!unpaidList.length) return;
  let totalPaid = 0;
  unpaidList.forEach(k => {
    const debt = getKulakanRemainingDebt(k);
    k.paidAmount = Number(k.total || 0);
    k.remainingDebt = 0;
    k.payType = 'Lunas';
    totalPaid += debt;
    db.finance.unshift({
      id: 'fin-debt-' + Date.now() + '-' + Math.random().toString(36).slice(2, 5),
      refNo: k.refNo,
      date: todayIsoDate(),
      type: 'Pembayaran Utang Supplier',
      flow: 'Keluar',
      method: k.payMethod || 'Transfer Bank',
      affectsProfit: false,
      desc: `Pelunasan Utang ${k.refNo} (${supplierName})`,
      amount: debt
    });
  });
  logActivity('Bayar Utang Supplier', `Pelunasan semua utang ke ${supplierName} sebesar ${formatRupiah(totalPaid)}`);
  saveDatabase();
  renderSuppliersTable();
  renderKulakanView();
  renderReportsView();
  showPopup('Utang Supplier Lunas', `Total ${formatRupiah(totalPaid)} ke ${supplierName} telah dilunasi.`, 'success');
}

function renderSuppliersTable() {
  const isEdit = Boolean(id);
  if (!canAccessTab('supplier') || !hasModulePermission('supplier', isEdit ? 'edit' : 'create')) {
    showPopup('Akses Ditolak', 'Anda tidak memiliki izin mengelola supplier.', 'error');
    return;
  }
  const q = (document.getElementById('sup-search-input')?.value || '').trim().toLowerCase();
  const filtered = db.suppliers.filter(s => !q || s.name.toLowerCase().includes(q) || String(s.note || '').toLowerCase().includes(q));
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  if (suppliersPage > totalPages) suppliersPage = totalPages;
  const pageItems = filtered.slice((suppliersPage - 1) * PAGE_SIZE, suppliersPage * PAGE_SIZE);

  const tbody = document.getElementById('suppliers-table-body');
  if (pageItems.length === 0) {
    tbody.innerHTML = `<tr><td colspan="3" class="p-6 text-center opacity-60">Belum ada data supplier.</td></tr>`;
  } else {
    tbody.innerHTML = pageItems.map(s => {
      return `
        <tr>
          <td class="p-2.5"><div class="font-extrabold">${s.name}</div><div class="text-[10px] opacity-70">${s.wa}</div></td>
          <td class="p-2.5"><div class="text-[11px]">${s.address || '-'}</div><div class="text-[10px] opacity-65">${s.note || '-'}</div></td>
          <td class="p-2.5 text-center">
            <button type="button" onclick="editSupplier('${s.id}')" class="p-1.5 rounded-lg theme-primary-btn mr-1"><i class="fa-solid fa-pen"></i></button>
            <button type="button" onclick="deleteSupplier('${s.id}')" class="p-1.5 rounded-lg bg-rose-600/15 text-rose-600"><i class="fa-solid fa-trash"></i></button>
          </td>
        </tr>
      `;
    }).join('');
  }
  renderPaginationControls('suppliers-pagination', suppliersPage, totalPages, filtered.length, p => { suppliersPage = p; renderSuppliersTable(); });

  const spSupSel = document.getElementById('sp-supplier-select');
  const spProdSel = document.getElementById('sp-product-select');
  if (spSupSel) {
    const prev = spSupSel.value;
    spSupSel.innerHTML = db.suppliers.length
      ? db.suppliers.map(s => `<option value="${s.id}">${s.name}</option>`).join('')
      : `<option value="">-- Tambah Supplier Dulu --</option>`;
    if (prev && db.suppliers.some(s => s.id === prev)) spSupSel.value = prev;
  }
  if (spProdSel) {
    const prevP = spProdSel.value;
    spProdSel.innerHTML = db.products.length
      ? db.products.map(p => `<option value="${p.id}">${p.name} (${p.code})</option>`).join('')
      : `<option value="">-- Tambah Produk Dulu --</option>`;
    if (prevP && db.products.some(p => p.id === prevP)) spProdSel.value = prevP;
  }
  renderSupplierProductsTable();
}

function saveSupplierProductForm(e) {
  e.preventDefault();
  const isEdit = Boolean(id);
  if (!canAccessTab('supplier') || !hasModulePermission('supplier', isEdit ? 'edit' : 'create')) {
    showPopup('Akses Ditolak', 'Anda tidak memiliki izin mengelola supplier.', 'error');
    return;
  }
  const editId = document.getElementById('sp-edit-id').value;
  const supplierId = document.getElementById('sp-supplier-select').value;
  const productId = document.getElementById('sp-product-select').value;
  const costPrice = Math.max(0, Number(document.getElementById('sp-cost-price').value) || 0);
  const note = document.getElementById('sp-note').value.trim();

  const sup = db.suppliers.find(s => s.id === supplierId);
  const prod = db.products.find(p => p.id === productId);
  if (!sup || !prod) {
    showPopup('Data Belum Lengkap', 'Pastikan supplier dan produk sudah tersedia.', 'warning');
    return;
  }

  db.supplierProducts = db.supplierProducts || [];
  let existing = editId
    ? db.supplierProducts.find(x => x.id === editId)
    : db.supplierProducts.find(x => x.supplierId === sup.id && x.productId === prod.id);

  const nowIso = new Date().toISOString();
  if (existing) {
    const oldPrice = Number(existing.costPrice || 0);
    existing.supplierId = sup.id;
    existing.supplierName = sup.name;
    existing.productId = prod.id;
    existing.productName = prod.name;
    existing.costPrice = costPrice;
    existing.updatedAt = nowIso;
    existing.history = existing.history || [];
    if (oldPrice !== costPrice || note) {
      existing.history.unshift({
        date: nowIso,
        oldPrice,
        newPrice: costPrice,
        note: note || 'Pembaruan harga modal supplier'
      });
    }
  } else {
    db.supplierProducts.unshift({
      id: 'sp-' + Date.now(),
      supplierId: sup.id,
      supplierName: sup.name,
      productId: prod.id,
      productName: prod.name,
      costPrice,
      updatedAt: nowIso,
      history: [{ date: nowIso, oldPrice: 0, newPrice: costPrice, note: note || 'Harga modal awal' }]
    });
  }

  logActivity('Harga Modal Supplier', `${prod.name} - ${sup.name}: ${formatRupiah(costPrice)}`);
  saveDatabase();
  resetSupplierProductForm();
  renderSupplierProductsTable();
  showPopup('Harga Modal Disimpan', `Harga modal ${prod.name} dari ${sup.name} kini ${formatRupiah(costPrice)} (transaksi lama tidak berubah).`, 'success');
}

function editSupplierProduct(id) {
  const sp = (db.supplierProducts || []).find(x => x.id === id);
  if (!sp) return;
  document.getElementById('sp-edit-id').value = sp.id;
  document.getElementById('sp-supplier-select').value = sp.supplierId;
  document.getElementById('sp-product-select').value = sp.productId;
  document.getElementById('sp-cost-price').value = sp.costPrice;
  document.getElementById('sp-note').value = '';
}

function deleteSupplierProduct(id) {
  if (!canAccessTab('supplier') || !hasActionPermission('deleteData')) return;
  db.supplierProducts = (db.supplierProducts || []).filter(x => x.id !== id);
  saveDatabase();
  renderSupplierProductsTable();
}

function showSupplierPriceHistory(id) {
  const sp = (db.supplierProducts || []).find(x => x.id === id);
  if (!sp) return;
  const lines = (sp.history || []).map(h =>
    `• ${new Date(h.date).toLocaleString('id-ID')}: ${formatRupiah(h.oldPrice)} → ${formatRupiah(h.newPrice)} (${h.note || '-'})`
  ).join('\n');
  showPopup(`Riwayat Harga: ${sp.productName} (${sp.supplierName})`, lines || 'Belum ada riwayat.', 'info');
}

function resetSupplierProductForm() {
  document.getElementById('sp-edit-id').value = '';
  document.getElementById('sp-cost-price').value = '';
  document.getElementById('sp-note').value = '';
}

function renderSupplierProductsTable() {
  const tbody = document.getElementById('supplier-products-table-body');
  if (!tbody) return;
  const q = (document.getElementById('sp-search-input')?.value || '').trim().toLowerCase();
  const list = (db.supplierProducts || []).filter(sp =>
    !q || String(sp.productName || '').toLowerCase().includes(q) || String(sp.supplierName || '').toLowerCase().includes(q)
  );
  if (list.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" class="p-5 text-center opacity-60">Belum ada harga modal produk per supplier.</td></tr>`;
    return;
  }
  tbody.innerHTML = list.map(sp => `
    <tr>
      <td class="p-2.5 font-bold">${sp.productName}</td>
      <td class="p-2.5">${sp.supplierName}</td>
      <td class="p-2.5 text-right font-black">${formatRupiah(sp.costPrice)}</td>
      <td class="p-2.5 text-[10px] opacity-70">${sp.updatedAt ? new Date(sp.updatedAt).toLocaleDateString('id-ID') : '-'}</td>
      <td class="p-2.5 text-center">
        <div class="inline-flex gap-1">
          <button type="button" onclick="showSupplierPriceHistory('${sp.id}')" title="Riwayat Harga" class="p-1.5 rounded-lg theme-accent-badge"><i class="fa-solid fa-clock-rotate-left"></i></button>
          <button type="button" onclick="editSupplierProduct('${sp.id}')" title="Edit Harga" class="p-1.5 rounded-lg theme-primary-btn"><i class="fa-solid fa-pen"></i></button>
          <button type="button" onclick="deleteSupplierProduct('${sp.id}')" title="Hapus" class="p-1.5 rounded-lg bg-rose-600/15 text-rose-600"><i class="fa-solid fa-trash"></i></button>
        </div>
      </td>
    </tr>
  `).join('');
}

// =========================================================================
// 9. PROMO & DISKON (ADMIN ONLY)
// =========================================================================
function savePromoForm(e) {
  e.preventDefault();
  if (!canAccessTab('promo')) return;
  const id = document.getElementById('promo-edit-id').value;
  const name = document.getElementById('promo-name').value.trim();
  const type = document.getElementById('promo-type').value;
  const value = Math.max(1, Number(document.getElementById('promo-value').value) || 0);
  const minOrder = Math.max(0, Number(document.getElementById('promo-min-order').value) || 0);
  const active = document.getElementById('promo-active').value === '1';

  if (id) {
    const pr = db.promos.find(x => x.id === id);
    if (pr) { pr.name = name; pr.type = type; pr.value = value; pr.minOrder = minOrder; pr.active = active; }
  } else {
    db.promos.unshift({ id: 'promo-' + Date.now(), name, type, value, minOrder, active });
  }
  logActivity('Promo & Diskon', `Promo ${name} disimpan`);
  saveDatabase();
  document.getElementById('promo-edit-id').value = '';
  e.target.reset();
  renderPromoTable();
  showPopup('Promo Tersimpan', name, 'success');
}

function editPromo(id) {
  const pr = db.promos.find(x => x.id === id);
  if (!pr) return;
  document.getElementById('promo-edit-id').value = pr.id;
  document.getElementById('promo-name').value = pr.name;
  document.getElementById('promo-type').value = pr.type;
  document.getElementById('promo-value').value = pr.value;
  document.getElementById('promo-min-order').value = pr.minOrder || 0;
  document.getElementById('promo-active').value = pr.active !== false ? '1' : '0';
}

function deletePromo(id) {
  if (!canAccessTab('promo') || !hasActionPermission('deleteData')) return;
  db.promos = db.promos.filter(x => x.id !== id);
  saveDatabase();
  renderPromoTable();
}

function renderPromoTable() {
  if (!canAccessTab('promo')) return;
  const tbody = document.getElementById('promo-table-body');
  if (db.promos.length === 0) {
    tbody.innerHTML = `<tr><td colspan="4" class="p-6 text-center opacity-60">Belum ada promo dibuat.</td></tr>`;
    return;
  }
  tbody.innerHTML = db.promos.map(pr => `
    <tr>
      <td class="p-2.5 font-extrabold">${pr.name}</td>
      <td class="p-2.5">${pr.type === 'percent' ? pr.value + '%' : formatRupiah(pr.value)} • Min: ${formatRupiah(pr.minOrder || 0)}</td>
      <td class="p-2.5"><span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${pr.active !== false ? 'bg-emerald-500/15 text-emerald-700' : 'bg-slate-500/20'}">${pr.active !== false ? 'Aktif' : 'Nonaktif'}</span></td>
      <td class="p-2.5 text-center">
        <button type="button" onclick="editPromo('${pr.id}')" class="p-1.5 rounded-lg theme-primary-btn mr-1"><i class="fa-solid fa-pen"></i></button>
        <button type="button" onclick="deletePromo('${pr.id}')" class="p-1.5 rounded-lg bg-rose-600/15 text-rose-600"><i class="fa-solid fa-trash"></i></button>
      </td>
    </tr>
  `).join('');
}

// =========================================================================
// 10. LAPORAN KEUANGAN (ADMIN ONLY - TANPA PENGHITUNGAN GANDA)
// =========================================================================
function syncExpenseFlowByType() {
  const t = document.getElementById('exp-type').value;
  const supWrap = document.getElementById('exp-supplier-fields');
  const isSupplierPurchase = t === 'Pembelian Supplier (Modal)';
  if (supWrap) supWrap.classList.toggle('hidden', !isSupplierPurchase);
  const supNameEl = document.getElementById('exp-sup-name');
  const itemNameEl = document.getElementById('exp-item-name');
  if (supNameEl) supNameEl.required = isSupplierPurchase;
  if (itemNameEl) itemNameEl.required = isSupplierPurchase;
  return ['Pemasukan manual', 'Modal awal', 'Penyesuaian kas'].includes(t) ? 'Masuk' : 'Keluar';
}

function recalcExpenseSupplierTotal() {
  const t = document.getElementById('exp-type')?.value;
  if (t !== 'Pembelian Supplier (Modal)') return;
  const qty = Math.max(0, Number(document.getElementById('exp-item-qty')?.value) || 0);
  const unitCost = Math.max(0, Number(document.getElementById('exp-unit-cost')?.value) || 0);
  const amtEl = document.getElementById('exp-amount');
  if (amtEl) amtEl.value = Math.round(qty * unitCost);
  const descEl = document.getElementById('exp-desc');
  const supName = (document.getElementById('exp-sup-name')?.value || '').trim();
  const itemName = (document.getElementById('exp-item-name')?.value || '').trim();
  if (descEl && !document.getElementById('exp-edit-id')?.value && itemName) {
    descEl.value = `Pembelian ${itemName} x${qty}${supName ? ` (${supName})` : ''}`;
  }
}

function onExpenseItemNameChange() {
  const itemName = (document.getElementById('exp-item-name')?.value || '').trim().toLowerCase();
  const supName = (document.getElementById('exp-sup-name')?.value || '').trim();
  if (!itemName) return;
  const prod = db.products.find(p => p.name.toLowerCase() === itemName || p.code.toLowerCase() === itemName);
  if (!prod) return;
  const sp = (db.supplierProducts || []).find(x => x.productId === prod.id && x.supplierName.toLowerCase() === supName.toLowerCase());
  const unitEl = document.getElementById('exp-unit-cost');
  if (unitEl) {
    unitEl.value = sp ? Number(sp.costPrice || 0) : Number(prod.cost || 0);
    recalcExpenseSupplierTotal();
  }
}

function applyFinanceQuickDate(preset) {
  const now = new Date();
  const end = todayIsoDate();
  let start = '';
  if (preset === 'today') start = end;
  else if (preset === 'yesterday') {
    const y = new Date(now); y.setDate(y.getDate() - 1);
    start = y.toISOString().split('T')[0];
    document.getElementById('fin-date-start').value = start;
    document.getElementById('fin-date-end').value = start;
    renderReportsView();
    return;
  } else if (preset === '7d') {
    const d = new Date(now); d.setDate(d.getDate() - 6);
    start = d.toISOString().split('T')[0];
  } else if (preset === 'month') start = end.slice(0, 7) + '-01';
  else if (preset === 'year') start = end.slice(0, 4) + '-01-01';

  document.getElementById('fin-date-start').value = start;
  document.getElementById('fin-date-end').value = end;
  renderReportsView();
}

function resetFinanceDateFilter() {
  document.getElementById('fin-date-start').value = '';
  document.getElementById('fin-date-end').value = '';
  renderReportsView();
}

function saveExpenseForm(e) {
  e.preventDefault();
  const editId = document.getElementById('exp-edit-id').value;
  if (!canAccessTab('laporan') || !hasModulePermission('laporan', editId ? 'edit' : 'create')) {
    showPopup('Akses Ditolak', 'Anda tidak memiliki izin mencatat/mengubah transaksi kas.', 'error');
    return;
  }
  const type = document.getElementById('exp-type').value;
  const flow = syncExpenseFlowByType();
  const date = document.getElementById('exp-date').value || todayIsoDate();
  const method = document.getElementById('exp-method').value.trim() || 'Tunai';
  let desc = document.getElementById('exp-desc').value.trim();
  const amount = Math.max(1, Number(document.getElementById('exp-amount').value) || 0);

  const isSupplierPurchase = type === 'Pembelian Supplier (Modal)';
  const supplierName = isSupplierPurchase ? (document.getElementById('exp-sup-name')?.value || '').trim() : '';
  const itemName = isSupplierPurchase ? (document.getElementById('exp-item-name')?.value || '').trim() : '';
  const qty = isSupplierPurchase ? Math.max(0.1, Number(document.getElementById('exp-item-qty')?.value) || 1) : 1;
  const unitCost = isSupplierPurchase ? Math.max(0, Number(document.getElementById('exp-unit-cost')?.value) || 0) : amount;

  if (isSupplierPurchase && (!supplierName || !itemName)) {
    showPopup('Data Belum Lengkap', 'Masukkan Nama Supplier dan Nama Barang/Jasa.', 'warning');
    return;
  }

  // Simpan supplier baru secara otomatis agar bisa digunakan kembali
  if (isSupplierPurchase && supplierName && !db.suppliers.some(s => s.name.toLowerCase() === supplierName.toLowerCase())) {
    db.suppliers.unshift({
      id: 'sup-' + Date.now(),
      name: supplierName,
      wa: '-',
      address: '',
      note: 'Ditambahkan otomatis dari Transaksi Kas'
    });
  }

  const matchedProd = isSupplierPurchase
    ? db.products.find(p => p.name.toLowerCase() === itemName.toLowerCase() || p.code.toLowerCase() === itemName.toLowerCase())
    : null;

  if (isSupplierPurchase && !desc) {
    desc = `Pembelian ${itemName} x${qty} (${supplierName})`;
  }

  if (editId) {
    const item = db.finance.find(f => f.id === editId);
    if (item) {
      // Sesuaikan stok & layer jika sebelumnya atau sekarang merupakan Pembelian Supplier
      if (item.kulakanId) {
        const k = db.kulakan.find(x => x.id === item.kulakanId);
        if (k) {
          const oldQty = Number(k.qty || 0);
          const newQty = isSupplierPurchase ? qty : 0;
          const diffQty = newQty - oldQty;
          if (k.productId && diffQty !== 0) {
            const pOld = db.products.find(p => p.id === k.productId);
            if (pOld && !pOld.isService) {
              pOld.stock = Math.max(0, Number(pOld.stock || 0) + diffQty);
              db.stockMovements.unshift({
                id: 'sm-fdiff-' + Date.now(),
                date,
                productName: pOld.name,
                type: 'Edit Pembelian Supplier',
                delta: diffQty,
                unit: pOld.unit,
                note: `Edit ${k.refNo}`
              });
            }
          }
          const layer = (db.inventoryLayers || []).find(l => l.kulakanId === k.id);
          if (layer) {
            if (isSupplierPurchase) {
              layer.unitCost = unitCost;
              layer.initialQty = qty;
              layer.remainingQty = Math.max(0, Number(layer.remainingQty || 0) + diffQty);
            } else {
              db.inventoryLayers = (db.inventoryLayers || []).filter(l => l.kulakanId !== k.id);
            }
          }
          k.date = date;
          k.supplierName = supplierName;
          k.productName = itemName;
          k.qty = newQty;
          k.unitCost = unitCost;
          k.total = amount;
          k.payMethod = method;
          k.note = desc;
          if (!isSupplierPurchase) k.status = 'Dibatalkan';
        }
      }

      item.type = type;
      item.flow = flow;
      item.date = date;
      item.method = method;
      item.desc = desc;
      item.amount = amount;
      item.affectsProfit = type === 'Biaya operasional';
      item.supplierName = supplierName;
      item.itemName = itemName;
      item.qty = isSupplierPurchase ? qty : null;
      item.unitCost = isSupplierPurchase ? unitCost : null;
      logActivity('Edit Kas', `${type}: ${desc} (${formatRupiah(amount)})`);
    }
  } else {
    const refNo = (isSupplierPurchase ? 'SUP-' : 'KAS-') + Date.now().toString().slice(-6);
    let kulakanId = null;

    if (isSupplierPurchase) {
      kulakanId = 'kul-' + Date.now();
      db.kulakan.unshift({
        id: kulakanId,
        refNo,
        date,
        productId: matchedProd ? matchedProd.id : null,
        productName: itemName,
        supplierName,
        qty,
        unitCost,
        total: amount,
        payType: 'Lunas',
        payMethod: method,
        paidAmount: amount,
        remainingDebt: 0,
        note: desc,
        status: 'Aktif'
      });

      if (matchedProd && !matchedProd.isService) {
        matchedProd.stock = Number(matchedProd.stock || 0) + qty;
        db.inventoryLayers = db.inventoryLayers || [];
        db.inventoryLayers.push({
          id: 'layer-' + Date.now() + '-' + Math.random().toString(36).slice(2, 5),
          productId: matchedProd.id,
          kulakanId,
          refNo,
          date,
          supplierName,
          unitCost,
          initialQty: qty,
          remainingQty: qty,
          createdAt: new Date().toISOString()
        });
        db.stockMovements.unshift({
          id: 'sm-sup-' + Date.now(),
          date,
          productName: matchedProd.name,
          type: 'Pembelian Supplier',
          delta: qty,
          unit: matchedProd.unit,
          note: `${refNo} (${supplierName})`
        });
      }
    }

    db.finance.unshift({
      id: 'fin-' + Date.now(),
      refNo,
      date,
      type,
      flow,
      method,
      affectsProfit: type === 'Biaya operasional',
      kulakanId,
      supplierName: isSupplierPurchase ? supplierName : '',
      itemName: isSupplierPurchase ? itemName : '',
      qty: isSupplierPurchase ? qty : null,
      unitCost: isSupplierPurchase ? unitCost : null,
      desc,
      amount
    });
    logActivity('Input Kas', `${type}: ${desc} (${formatRupiah(amount)})`);
  }

  saveDatabase();
  resetExpenseForm();
  renderReportsView();
  renderProductsTable();
  renderSuppliersTable();
  showPopup('Transaksi Kas Tersimpan', `${type} sebesar ${formatRupiah(amount)} dicatat.`, 'success');
}

function editFinanceRow(id) {
  const f = db.finance.find(x => x.id === id);
  if (!f || ['Penjualan', 'Pembayaran piutang', 'HPP Barang Terjual'].includes(f.type)) return;
  document.getElementById('exp-edit-id').value = f.id;
  document.getElementById('exp-type').value = f.type === 'Pembelian Persediaan' || f.type === 'Pembelian' ? 'Pembelian Supplier (Modal)' : f.type;
  syncExpenseFlowByType();
  document.getElementById('exp-date').value = f.date;
  document.getElementById('exp-method').value = f.method || 'Tunai';
  document.getElementById('exp-desc').value = f.desc;
  document.getElementById('exp-amount').value = f.amount;
  if (document.getElementById('exp-sup-name')) document.getElementById('exp-sup-name').value = f.supplierName || '';
  if (document.getElementById('exp-item-name')) document.getElementById('exp-item-name').value = f.itemName || '';
  if (document.getElementById('exp-item-qty')) document.getElementById('exp-item-qty').value = f.qty || 1;
  if (document.getElementById('exp-unit-cost')) document.getElementById('exp-unit-cost').value = f.unitCost || f.amount || 0;
  document.getElementById('exp-form-title').textContent = 'Edit Transaksi Kas';
}

function deleteFinanceRow(id) {
  if (!canAccessTab('laporan') || !hasModulePermission('laporan', 'delete')) {
    showPopup('Akses Ditolak', 'Anda tidak memiliki izin menghapus transaksi keuangan.', 'error');
    return;
  }
  const f = db.finance.find(x => x.id === id);
  if (!f) return;

  if (f.kulakanId) {
    const k = db.kulakan.find(x => x.id === f.kulakanId);
    if (k && k.status !== 'Dibatalkan') {
      k.status = 'Dibatalkan';
      k.remainingDebt = 0;
      if (k.productId) {
        const p = db.products.find(x => x.id === k.productId);
        if (p && !p.isService) {
          const qtyNum = Number(k.qty || 0);
          p.stock = Math.max(0, Number(p.stock || 0) - qtyNum);
          db.inventoryLayers = (db.inventoryLayers || []).filter(l => l.kulakanId !== k.id);
          db.stockMovements.unshift({
            id: 'sm-fdel-' + Date.now(),
            date: todayIsoDate(),
            productName: p.name,
            type: 'Batal Pembelian Supplier',
            delta: -qtyNum,
            unit: p.unit,
            note: `Hapus transaksi ${f.refNo || k.refNo}`
          });
        }
      }
    }
  }

  db.finance = db.finance.filter(x => x.id !== id);
  logActivity('Hapus Transaksi Kas', `${f.type}: ${f.desc}`);
  saveDatabase();
  renderReportsView();
  renderProductsTable();
}

function resetExpenseForm() {
  document.getElementById('exp-edit-id').value = '';
  document.getElementById('exp-date').value = todayIsoDate();
  document.getElementById('exp-desc').value = '';
  document.getElementById('exp-amount').value = '';
  if (document.getElementById('exp-sup-name')) document.getElementById('exp-sup-name').value = '';
  if (document.getElementById('exp-item-name')) document.getElementById('exp-item-name').value = '';
  if (document.getElementById('exp-item-qty')) document.getElementById('exp-item-qty').value = '1';
  if (document.getElementById('exp-unit-cost')) document.getElementById('exp-unit-cost').value = '0';
  document.getElementById('exp-form-title').textContent = 'Input / Edit Transaksi Kas';
  syncExpenseFlowByType();
}

function renderReportsView() {
  if (!canAccessTab('laporan')) return;
  if (!document.getElementById('exp-date').value) document.getElementById('exp-date').value = todayIsoDate();
  syncExpenseFlowByType();

  const supList = document.getElementById('exp-supplier-list');
  if (supList) supList.innerHTML = (db.suppliers || []).map(s => `<option value="${s.name}">`).join('');
  const prodList = document.getElementById('exp-product-list');
  if (prodList) prodList.innerHTML = (db.products || []).map(p => `<option value="${p.name}">`).join('');

  const dStart = document.getElementById('fin-date-start')?.value || '';
  const dEnd = document.getElementById('fin-date-end')?.value || '';
  const tFilter = document.getElementById('fin-type-filter')?.value || 'ALL';
  const q = (document.getElementById('fin-search-input')?.value || '').trim().toLowerCase();

  const inDateRange = dateStr => (!dStart || String(dateStr || '') >= dStart) && (!dEnd || String(dateStr || '') <= dEnd);

  const filtered = db.finance.filter(f => {
    const matchT = tFilter === 'ALL' || f.type === tFilter;
    const matchQ = !q || String(f.desc || '').toLowerCase().includes(q) || String(f.refNo || '').toLowerCase().includes(q);
    return inDateRange(f.date) && matchT && matchQ;
  });

  // Laba Rugi & Kategori Pengeluaran Terpadu (tanpa pencatatan ganda)
  const activeOrdersInRange = db.orders.filter(o => o.status !== 'Dibatalkan' && inDateRange(o.date));
  const omzet = activeOrdersInRange.reduce((s, o) => s + Number(o.total || 0), 0);
  const totalHpp = activeOrdersInRange.reduce((s, o) => {
    if (typeof o.totalCost === 'number') return s + o.totalCost;
    const itemSum = (o.items || []).reduce((acc, it) => {
      if (typeof it.totalCost === 'number') return acc + it.totalCost;
      const p = it.productId ? db.products.find(x => x.id === it.productId) : null;
      return acc + Number(it.qty || 0) * Number(p?.cost || 0);
    }, 0);
    return s + itemSum;
  }, 0);
  const opEx = db.finance
    .filter(f => inDateRange(f.date) && f.type === 'Biaya operasional')
    .reduce((s, f) => s + Number(f.amount || 0), 0);
  const netProfit = omzet - totalHpp - opEx;
  const totalPurchases = db.finance
    .filter(f => inDateRange(f.date) && ['Pembelian Supplier (Modal)', 'Pembelian Persediaan', 'Pembelian'].includes(f.type))
    .reduce((s, f) => s + Number(f.amount || 0), 0);

  if (document.getElementById('fin-omzet')) document.getElementById('fin-omzet').textContent = formatRupiah(omzet);
  if (document.getElementById('fin-hpp')) document.getElementById('fin-hpp').textContent = formatRupiah(totalHpp);
  if (document.getElementById('fin-opex')) document.getElementById('fin-opex').textContent = formatRupiah(opEx);
  if (document.getElementById('fin-net-profit')) {
    const npEl = document.getElementById('fin-net-profit');
    npEl.textContent = formatRupiah(netProfit);
    npEl.className = `text-base sm:text-lg font-black mt-1 ${netProfit >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`;
  }
  if (document.getElementById('fin-total-purchases')) document.getElementById('fin-total-purchases').textContent = formatRupiah(totalPurchases);

  // Arus Kas
  const totalIn = filtered.filter(f => f.flow === 'Masuk').reduce((s, f) => s + Number(f.amount || 0), 0);
  const totalOut = filtered.filter(f => f.flow === 'Keluar').reduce((s, f) => s + Number(f.amount || 0), 0);
  const piutang = db.orders.filter(o => o.status !== 'Dibatalkan').reduce((s, o) => s + Number(o.remaining || 0), 0);

  document.getElementById('fin-total-in').textContent = formatRupiah(totalIn);
  document.getElementById('fin-total-out').textContent = formatRupiah(totalOut);
  document.getElementById('fin-piutang-balance').textContent = formatRupiah(piutang);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  if (finPage > totalPages) finPage = totalPages;
  const pageItems = filtered.slice((finPage - 1) * PAGE_SIZE, finPage * PAGE_SIZE);

  const tbody = document.getElementById('finance-table-body');
  if (pageItems.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" class="p-6 text-center opacity-60">Belum ada transaksi keuangan sesuai filter.</td></tr>`;
  } else {
    tbody.innerHTML = pageItems.map(f => {
      const isAuto = ['Penjualan', 'Pembayaran piutang', 'HPP Barang Terjual'].includes(f.type);
      const flowLabel = f.flow === 'Masuk' ? 'Kas Masuk' : (f.flow === 'HPP' ? 'HPP (Modal Terjual)' : 'Kas Keluar');
      const flowClass = f.flow === 'Masuk' ? 'text-emerald-600' : (f.flow === 'HPP' ? 'text-amber-600' : 'text-rose-600');
      const sign = f.flow === 'Masuk' ? '+' : '-';
      return `
        <tr>
          <td class="p-2.5"><div class="font-mono font-bold">${f.refNo || '-'}</div><div class="text-[10px] opacity-65">${f.date}</div></td>
          <td class="p-2.5"><span class="px-2 py-0.5 rounded-full theme-accent-badge text-[10px] font-bold">${f.type}</span><div class="font-semibold mt-0.5">${f.desc}</div></td>
          <td class="p-2.5"><span class="font-bold ${flowClass}">${flowLabel}</span> <span class="text-[10px] opacity-65">(${f.method || '-'})</span></td>
          <td class="p-2.5 text-right font-black ${flowClass}">${sign}${formatRupiah(f.amount)}</td>
          <td class="p-2.5 text-center">
            ${!isAuto ? `
              <button type="button" onclick="editFinanceRow('${f.id}')" class="p-1.5 rounded-lg theme-primary-btn mr-1"><i class="fa-solid fa-pen"></i></button>
              <button type="button" onclick="deleteFinanceRow('${f.id}')" class="p-1.5 rounded-lg bg-rose-600/15 text-rose-600"><i class="fa-solid fa-trash"></i></button>
            ` : `<span class="text-[10px] opacity-50">Otomatis</span>`}
          </td>
        </tr>
      `;
    }).join('');
  }
  renderPaginationControls('finance-pagination', finPage, totalPages, filtered.length, p => { finPage = p; renderReportsView(); });
}

function printFinancePdf() {
  const omzet = document.getElementById('fin-omzet')?.textContent || 'Rp 0';
  const totalIn = document.getElementById('fin-total-in')?.textContent || 'Rp 0';
  const totalOut = document.getElementById('fin-total-out')?.textContent || 'Rp 0';
  const netProfit = document.getElementById('fin-net-profit')?.textContent || 'Rp 0';
  const pa = document.getElementById('print-area');
  pa.innerHTML = `
    <div style="font-family: Inter, sans-serif; color:#000;">
      <h2 style="margin:0; font-weight:900;">LAPORAN KEUANGAN - ${db.store.name.toUpperCase()}</h2>
      <p style="font-size:12px;">Omzet: <strong>${omzet}</strong> | Kas Masuk: <strong>${totalIn}</strong> | Kas Keluar: <strong>${totalOut}</strong> | Keuntungan Bersih: <strong>${netProfit}</strong></p>
      <p style="font-size:11px; color:#555;">Dicetak: ${new Date().toLocaleString('id-ID')}</p>
    </div>
  `;
  pa.classList.remove('hidden');
  window.print();
  setTimeout(() => { pa.classList.add('hidden'); pa.innerHTML = ''; }, 500);
}

// =========================================================================
// 11. DATA & KALKULATOR CETAK (NCR INDEPENDEN, SUSUN KERTAS, HPP DINAMIS)
// =========================================================================
function switchCalcSubtab(sub) {
  document.querySelectorAll('.calc-panel').forEach(el => el.classList.add('hidden'));
  document.getElementById(`calc-panel-${sub}`)?.classList.remove('hidden');
  document.querySelectorAll('.calc-sub-btn').forEach(b => {
    b.className = 'calc-sub-btn px-4 py-2 rounded-xl glass-card border text-xs font-extrabold';
  });
  const activeBtn = document.getElementById(`calc-tab-${sub}`);
  if (activeBtn) activeBtn.className = 'calc-sub-btn px-4 py-2 rounded-xl theme-primary-btn text-xs font-extrabold shadow';

  if (sub === 'nota') calculateNotaPrint();
  else if (sub === 'paper') { populatePaperPresetsDropdown(); calculatePaperImposition(); }
  else if (sub === 'hpp') { renderHppComponents(); calculateDynamicHpp(); }
  else if (sub === 'history') renderCalcHistory();
}

function renderDataToolsView() {
  if (!canAccessTab('data')) return;
  renderNcrMaterialsConfigurator();
  renderNcrPlySelectors();
  calculateNotaPrint();
  populatePaperPresetsDropdown();
  calculatePaperImposition();
  renderHppComponents();
  calculateDynamicHpp();
  renderCalcHistory();
}

// --- 11B. KALKULATOR NOTA NCR (INDEPENDEN PER MATERIAL) ---
function renderNcrMaterialsConfigurator() {
  const grid = document.getElementById('ncr-materials-grid');
  if (!grid) return;
  grid.innerHTML = db.ncrMaterials.map((m, idx) => `
    <div class="p-2.5 rounded-xl border space-y-1.5" style="border-color: var(--color-border);">
      <div class="flex items-center justify-between gap-2">
        <label class="flex items-center gap-1.5 font-extrabold cursor-pointer">
          <input type="checkbox" ${m.active ? 'checked' : ''} onchange="updateNcrMaterial(${idx}, 'active', this.checked)" />
          <span>${m.label}</span>
        </label>
        <input type="text" value="${m.name}" onchange="updateNcrMaterial(${idx}, 'name', this.value)" class="w-32 px-2 py-0.5 rounded-lg bg-white/80 dark:bg-slate-900/80 border font-bold text-[11px]" style="border-color: var(--color-border);" />
      </div>
      <div class="flex items-center justify-between gap-2">
        <span class="text-[10px] opacity-70">Harga / Rim (Rp):</span>
        <input type="number" min="0" value="${m.pricePerRim}" oninput="updateNcrMaterial(${idx}, 'pricePerRim', this.value)" class="w-28 px-2 py-1 rounded-lg bg-white/80 dark:bg-slate-900/80 border font-black text-right" style="border-color: var(--color-border);" />
      </div>
    </div>
  `).join('');
}

function updateNcrMaterial(idx, field, val) {
  const mat = db.ncrMaterials[idx];
  if (!mat) return;
  if (field === 'active') mat.active = Boolean(val);
  else if (field === 'pricePerRim') mat.pricePerRim = Math.max(0, Number(val) || 0);
  else if (field === 'name') mat.name = String(val || mat.label);
  saveDatabase();
  renderNcrPlySelectors();
  calculateNotaPrint();
}

function renderNcrPlySelectors() {
  const plyCount = Math.max(1, Math.min(5, Number(document.getElementById('nota-ply')?.value) || 2));
  const wrap = document.getElementById('ncr-ply-selectors');
  if (!wrap) return;
  const activeMats = db.ncrMaterials.filter(m => m.active);

  let html = '';
  for (let i = 0; i < plyCount; i++) {
    const currentMatId = db.ncrPlySelections[i] || (activeMats[i]?.id || activeMats[0]?.id || 'ncr_top');
    html += `
      <div class="p-2 rounded-xl border" style="border-color: var(--color-border);">
        <label class="block text-[10px] font-bold mb-1">Lapisan Ply #${i + 1}</label>
        <select onchange="updateNcrPlySelection(${i}, this.value)" class="w-full px-2 py-1 rounded-lg bg-white/80 dark:bg-slate-900/80 border font-bold text-[11px]" style="border-color: var(--color-border);">
          ${activeMats.length === 0
            ? `<option value="">-- Aktifkan Material NCR --</option>`
            : activeMats.map(m => `<option value="${m.id}" ${m.id === currentMatId ? 'selected' : ''}>${m.name} (${formatRupiah(m.pricePerRim)}/rim)</option>`).join('')}
        </select>
      </div>
    `;
  }
  wrap.innerHTML = html;
}

function updateNcrPlySelection(plyIdx, matId) {
  db.ncrPlySelections[plyIdx] = matId;
  saveDatabase();
  calculateNotaPrint();
}

function toggleNotaCustomDivider() {
  const sz = document.getElementById('nota-size').value;
  document.getElementById('nota-custom-div-wrap').classList.toggle('hidden', sz !== 'custom');
}

function calculateNotaPrint() {
  const notaName = document.getElementById('nota-name')?.value || 'Nota NCR';
  const sz = document.getElementById('nota-size')?.value || '2';
  const divider = sz === 'custom' ? Math.max(1, Number(document.getElementById('nota-custom-div')?.value) || 2) : Math.max(1, Number(sz) || 2);
  const books = Math.max(1, Number(document.getElementById('nota-order-qty')?.value) || 1);
  const setsPerBook = Math.max(1, Number(document.getElementById('nota-sets-per-book')?.value) || 50);
  const plyCount = Math.max(1, Math.min(5, Number(document.getElementById('nota-ply')?.value) || 2));
  const sheetsPerRim = Math.max(100, Number(document.getElementById('nota-sheets-per-rim')?.value) || 500);
  const wastePct = Math.max(0, Number(document.getElementById('nota-waste-pct')?.value) || 0);

  const wPrint = Math.max(0, Number(document.getElementById('nota-wage-print')?.value) || 0);
  const wFinish = Math.max(0, Number(document.getElementById('nota-wage-finish')?.value) || 0);
  const wCacah = Math.max(0, Number(document.getElementById('nota-wage-cacah')?.value) || 0);
  const wNom = Math.max(0, Number(document.getElementById('nota-wage-nomorator')?.value) || 0);
  const wExtra = Math.max(0, Number(document.getElementById('nota-wage-extra')?.value) || 0);
  const marginPct = Math.max(0, Number(document.getElementById('nota-margin-pct')?.value) || 0);

  const rawSheetsPerLayer = (books * setsPerBook) / divider;
  const sheetsPerLayer = Math.ceil(rawSheetsPerLayer * (1 + wastePct / 100));

  const activeMats = db.ncrMaterials.filter(m => m.active);
  let paperCostTotal = 0;
  const layerBreakdownHtml = [];

  for (let i = 0; i < plyCount; i++) {
    const chosenId = db.ncrPlySelections[i];
    const mat = activeMats.find(m => m.id === chosenId) || activeMats[0] || null;
    if (!mat) {
      layerBreakdownHtml.push(`<div class="text-rose-600">Ply #${i + 1}: Material nonaktif / tidak dipilih</div>`);
      continue;
    }
    const rimNeeded = sheetsPerLayer / sheetsPerRim;
    const layerCost = Math.round(rimNeeded * Number(mat.pricePerRim || 0));
    paperCostTotal += layerCost;
    layerBreakdownHtml.push(`
      <div class="flex justify-between">
        <span>Ply #${i + 1} (${mat.name} • ${rimNeeded.toFixed(2)} rim / ${sheetsPerLayer} lbr):</span>
        <strong>${formatRupiah(layerCost)}</strong>
      </div>
    `);
  }

  const wagesTotal = wPrint + wFinish + wCacah + wNom + wExtra;
  const totalModal = paperCostTotal + wagesTotal;
  const modalPerBook = Math.round(totalModal / books);
  const profitNominal = Math.round(totalModal * (marginPct / 100));
  const recSellTotal = totalModal + profitNominal;
  const recSellPerBook = Math.round(recSellTotal / books);

  lastNotaCalcSummary = {
    notaName, books, plyCount, totalModal, modalPerBook, recSellTotal, recSellPerBook
  };

  document.getElementById('nota-calc-result').innerHTML = `
    <div class="p-3 rounded-xl border space-y-1" style="border-color: var(--color-border);">
      <div class="font-extrabold mb-1">Rincian Kertas per Lapisan (${divider} potong/folio, waste ${wastePct}%):</div>
      ${layerBreakdownHtml.join('')}
      <div class="flex justify-between border-t pt-1 font-bold" style="border-color: var(--color-border);">
        <span>Total Biaya Kertas:</span>
        <span>${formatRupiah(paperCostTotal)}</span>
      </div>
    </div>
    <div class="p-3 rounded-xl border space-y-1" style="border-color: var(--color-border);">
      <div class="flex justify-between"><span>Total Ongkos Cetak, Finishing, Cacah, Nomorator &amp; Ekstra:</span><strong>${formatRupiah(wagesTotal)}</strong></div>
      <div class="flex justify-between text-sm font-black pt-1 border-t" style="border-color: var(--color-border);"><span>TOTAL MODAL (${books} Buku):</span><span>${formatRupiah(totalModal)}</span></div>
      <div class="flex justify-between"><span>Modal per Buku:</span><strong>${formatRupiah(modalPerBook)}</strong></div>
    </div>
    <div class="p-3.5 rounded-2xl theme-primary-btn space-y-1 shadow">
      <div class="flex justify-between text-xs"><span>Estimasi Keuntungan (${marginPct}%):</span><strong>${formatRupiah(profitNominal)}</strong></div>
      <div class="flex justify-between text-base font-black"><span>REKOMENDASI JUAL:</span><span>${formatRupiah(recSellTotal)}</span></div>
      <div class="text-[11px] opacity-90">≈ ${formatRupiah(recSellPerBook)} / buku</div>
    </div>
  `;
}

function saveNotaCalculationHistory() {
  if (!lastNotaCalcSummary) return;
  db.calcHistory.unshift({
    id: 'ch-' + Date.now(),
    date: new Date().toLocaleString('id-ID'),
    type: 'Nota NCR',
    title: `${lastNotaCalcSummary.notaName} (${lastNotaCalcSummary.books} buku, ${lastNotaCalcSummary.plyCount} ply)`,
    summary: `Modal: ${formatRupiah(lastNotaCalcSummary.totalModal)} | Rekomendasi Jual: ${formatRupiah(lastNotaCalcSummary.recSellTotal)}`
  });
  logActivity('Kalkulator NCR', `Simpan perhitungan ${lastNotaCalcSummary.notaName}`);
  saveDatabase();
  showPopup('Histori Tersimpan', 'Hasil perhitungan Nota NCR masuk ke Histori Perhitungan.', 'success');
}

function sendNotaCalcToPos() {
  if (!lastNotaCalcSummary) return;
  const draft = getActivePosDraft();
  draft.items.push({
    productId: null,
    code: 'NCR-CALC',
    name: `Nota NCR: ${lastNotaCalcSummary.notaName} (${lastNotaCalcSummary.plyCount} Ply)`,
    price: lastNotaCalcSummary.recSellPerBook,
    discountItem: 0,
    qty: lastNotaCalcSummary.books,
    unit: 'Buku',
    note: `Hasil kalkulator NCR`,
    isService: false
  });
  saveDatabase();
  switchTab('penjualan');
  showPopup('Dikirim ke Kasir', `${lastNotaCalcSummary.books} buku nota ditambahkan ke keranjang.`, 'success');
}

// --- 11A. KALKULATOR SUSUNAN KERTAS ---
function populatePaperPresetsDropdown() {
  const sel = document.getElementById('paper-preset-select');
  if (!sel) return;
  sel.innerHTML = db.paperPresets.map(p => `<option value="${p.id}" data-w="${p.w}" data-h="${p.h}">${p.name}</option>`).join('');
}

function applyPaperPreset() {
  const sel = document.getElementById('paper-preset-select');
  const opt = sel.options[sel.selectedIndex];
  if (!opt) return;
  document.getElementById('paper-parent-w').value = opt.dataset.w;
  document.getElementById('paper-parent-h').value = opt.dataset.h;
  calculatePaperImposition();
}

function saveCustomPaperPreset() {
  const name = prompt('Nama preset ukuran kertas:');
  if (!name || !name.trim()) return;
  const w = Number(document.getElementById('paper-parent-w').value) || 65;
  const h = Number(document.getElementById('paper-parent-h').value) || 100;
  const newP = { id: 'pp-' + Date.now(), name: `${name.trim()} (${w} x ${h} cm)`, w, h };
  db.paperPresets.push(newP);
  saveDatabase();
  populatePaperPresetsDropdown();
  document.getElementById('paper-preset-select').value = newP.id;
  showPopup('Preset Disimpan', newP.name, 'success');
}

function calculatePaperImposition() {
  const pw = Math.max(1, Number(document.getElementById('paper-parent-w')?.value) || 65);
  const ph = Math.max(1, Number(document.getElementById('paper-parent-h')?.value) || 100);
  const cw = Math.max(0.5, Number(document.getElementById('paper-cut-w')?.value) || 21);
  const ch = Math.max(0.5, Number(document.getElementById('paper-cut-h')?.value) || 29.7);
  const gap = Math.max(0, Number(document.getElementById('paper-gap-cm')?.value) || 0);
  const targetQty = Math.max(1, Number(document.getElementById('paper-target-qty')?.value) || 100);

  const colsA = Math.floor((pw + gap) / (cw + gap));
  const rowsA = Math.floor((ph + gap) / (ch + gap));
  const totalA = Math.max(0, colsA * rowsA);

  const colsB = Math.floor((pw + gap) / (ch + gap));
  const rowsB = Math.floor((ph + gap) / (cw + gap));
  const totalB = Math.max(0, colsB * rowsB);

  let bestCols = colsA, bestRows = rowsA, bestPerSheet = totalA, bestW = cw, bestH = ch, orientLabel = 'Normal';
  if (totalB > totalA) {
    bestCols = colsB; bestRows = rowsB; bestPerSheet = totalB; bestW = ch; bestH = cw; orientLabel = 'Rotasi 90°';
  }

  const sheetsNeeded = bestPerSheet > 0 ? Math.ceil(targetQty / bestPerSheet) : 0;
  const parentArea = pw * ph;
  const usedArea = bestPerSheet * (cw * ch);
  const effPct = parentArea > 0 ? Math.min(100, Math.round((usedArea / parentArea) * 100)) : 0;

  document.getElementById('paper-imposition-summary').innerHTML = `
    <div>Hasil / Lembar Induk: <strong>${bestPerSheet} pcs</strong> (${bestCols} x ${bestRows}, ${orientLabel})</div>
    <div>Total Lembar Induk Dibutuhkan: <strong>${sheetsNeeded} lembar</strong></div>
    <div>Efisiensi Luas Kertas: <strong>${effPct}%</strong></div>
  `;

  const canvas = document.getElementById('paper-layout-canvas');
  if (!canvas) return;
  const maxCanvasW = 420;
  const scale = Math.min(maxCanvasW / pw, 250 / ph);
  canvas.width = Math.max(120, Math.floor(pw * scale));
  canvas.height = Math.max(140, Math.floor(ph * scale));
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = db.darkMode ? '#1E1B4B' : '#EDE9FE';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = db.theme.primary || '#7C3AED';
  ctx.lineWidth = 2;
  ctx.strokeRect(0, 0, canvas.width, canvas.height);

  const cellW = (bestW + gap) * scale;
  const cellH = (bestH + gap) * scale;
  const drawW = bestW * scale;
  const drawH = bestH * scale;

  for (let r = 0; r < bestRows; r++) {
    for (let c = 0; c < bestCols; c++) {
      const x = c * cellW;
      const y = r * cellH;
      ctx.fillStyle = 'rgba(124, 58, 237, 0.25)';
      ctx.fillRect(x + 1, y + 1, Math.max(2, drawW - 2), Math.max(2, drawH - 2));
      ctx.strokeStyle = '#6D28D9';
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 1, y + 1, Math.max(2, drawW - 2), Math.max(2, drawH - 2));
    }
  }
}

// --- 11C. KALKULATOR HPP DINAMIS ---
function renderHppComponents() {
  const box = document.getElementById('hpp-components-list');
  if (!box) return;
  const cats = ['Bahan utama', 'Bahan tambahan', 'Jasa cetak', 'Finishing', 'Tenaga kerja', 'Operasional', 'Transportasi', 'Lain-lain'];
  box.innerHTML = db.hppComponents.map((c, idx) => `
    <div class="p-2.5 rounded-xl border grid grid-cols-1 sm:grid-cols-12 gap-2 items-center" style="border-color: var(--color-border);">
      <input type="text" value="${c.name}" oninput="updateHppComp(${idx}, 'name', this.value)" placeholder="Nama biaya" class="sm:col-span-4 px-2 py-1.5 rounded-lg bg-white/80 dark:bg-slate-900/80 border font-bold" style="border-color: var(--color-border);" />
      <select onchange="updateHppComp(${idx}, 'category', this.value)" class="sm:col-span-3 px-2 py-1.5 rounded-lg bg-white/80 dark:bg-slate-900/80 border font-bold" style="border-color: var(--color-border);">
        ${cats.map(cat => `<option value="${cat}" ${c.category === cat ? 'selected' : ''}>${cat}</option>`).join('')}
      </select>
      <input type="number" min="0" value="${c.qty}" oninput="updateHppComp(${idx}, 'qty', this.value)" placeholder="Qty" class="sm:col-span-2 px-2 py-1.5 rounded-lg bg-white/80 dark:bg-slate-900/80 border font-bold" style="border-color: var(--color-border);" />
      <div class="sm:col-span-2 flex items-center gap-1">
        <input type="number" min="0" value="${c.unitPrice}" oninput="updateHppComp(${idx}, 'unitPrice', this.value)" placeholder="Harga" class="w-full px-2 py-1.5 rounded-lg bg-white/80 dark:bg-slate-900/80 border font-bold" style="border-color: var(--color-border);" />
      </div>
      <button type="button" onclick="removeHppComp(${idx})" class="sm:col-span-1 text-rose-600 hover:text-rose-800 text-center p-1"><i class="fa-solid fa-trash"></i></button>
    </div>
  `).join('');
}

function addHppComponentRow() {
  db.hppComponents.push({ id: 'hpp-' + Date.now(), name: 'Komponen Biaya Baru', category: 'Bahan tambahan', qty: 1, unit: 'Pcs', unitPrice: 10000 });
  saveDatabase();
  renderHppComponents();
  calculateDynamicHpp();
}

function updateHppComp(idx, field, val) {
  const item = db.hppComponents[idx];
  if (!item) return;
  if (field === 'qty' || field === 'unitPrice') item[field] = Math.max(0, Number(val) || 0);
  else item[field] = val;
  saveDatabase();
  calculateDynamicHpp();
}

function removeHppComp(idx) {
  db.hppComponents.splice(idx, 1);
  saveDatabase();
  renderHppComponents();
  calculateDynamicHpp();
}

function calculateDynamicHpp() {
  const prodQty = Math.max(1, Number(document.getElementById('hpp-product-qty')?.value) || 1);
  const profitPct = Math.max(0, Number(document.getElementById('hpp-profit-pct')?.value) || 0);
  const totalModal = db.hppComponents.reduce((s, c) => s + (Number(c.qty || 0) * Number(c.unitPrice || 0)), 0);
  const hppPerUnit = Math.round(totalModal / prodQty);
  const sellPerUnit = Math.round(hppPerUnit * (1 + profitPct / 100));
  const estProfitTotal = (sellPerUnit - hppPerUnit) * prodQty;

  document.getElementById('hpp-dynamic-summary').innerHTML = `
    <div class="flex justify-between"><span>Total Biaya / Modal:</span><strong>${formatRupiah(totalModal)}</strong></div>
    <div class="flex justify-between"><span>HPP per Produk:</span><strong>${formatRupiah(hppPerUnit)}</strong></div>
    <div class="flex justify-between text-sm font-black pt-1 border-t" style="border-color: var(--color-border);"><span>Harga Jual Rekomendasi / Unit:</span><span>${formatRupiah(sellPerUnit)}</span></div>
    <div class="flex justify-between text-emerald-600 font-bold"><span>Estimasi Untung (${prodQty} unit):</span><span>${formatRupiah(estProfitTotal)}</span></div>
  `;
}

function renderCalcHistory() {
  const box = document.getElementById('calc-history-list');
  if (!box) return;
  if (db.calcHistory.length === 0) {
    box.innerHTML = `<p class="opacity-60">Belum ada histori perhitungan tersimpan.</p>`;
    return;
  }
  box.innerHTML = db.calcHistory.map(h => `
    <div class="p-3 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2" style="border-color: var(--color-border);">
      <div>
        <span class="px-2 py-0.5 rounded-full theme-accent-badge text-[10px] font-bold mr-1.5">${h.type}</span>
        <strong class="text-xs">${h.title}</strong>
        <div class="text-[11px] opacity-75 mt-0.5">${h.summary}</div>
      </div>
      <span class="text-[10px] opacity-60">${h.date}</span>
    </div>
  `).join('');
}

// =========================================================================
// 12. ASISTEN AI (ADMIN ONLY - KELOLA TOPIK + CHATGPT & GEMINI)
// =========================================================================
function saveAiTopicForm(e) {
  e.preventDefault();
  if (!canAccessTab('ai')) return;
  const id = document.getElementById('ai-topic-edit-id').value;
  const title = document.getElementById('ai-topic-title').value.trim();
  const order = Math.max(1, Number(document.getElementById('ai-topic-order').value) || 1);
  const active = document.getElementById('ai-topic-active').value === '1';
  const icon = document.getElementById('ai-topic-icon').value.trim() || 'fa-wand-magic-sparkles';
  const desc = document.getElementById('ai-topic-desc').value.trim();
  const prompt = document.getElementById('ai-topic-prompt').value.trim();

  if (id) {
    const t = db.aiTopics.find(x => x.id === id);
    if (t) { t.title = title; t.order = order; t.active = active; t.icon = icon; t.desc = desc; t.prompt = prompt; }
  } else {
    db.aiTopics.push({ id: 'ait-' + Date.now(), title, order, active, icon, desc, prompt });
  }
  logActivity('Topik AI', `Topik ${title} disimpan`);
  saveDatabase();
  resetAiTopicForm();
  renderAiTopicsView();
  showPopup('Topik AI Disimpan', title, 'success');
}

function editAiTopic(id) {
  const t = db.aiTopics.find(x => x.id === id);
  if (!t) return;
  document.getElementById('ai-topic-edit-id').value = t.id;
  document.getElementById('ai-topic-title').value = t.title;
  document.getElementById('ai-topic-order').value = t.order || 1;
  document.getElementById('ai-topic-active').value = t.active !== false ? '1' : '0';
  document.getElementById('ai-topic-icon').value = t.icon || 'fa-wand-magic-sparkles';
  document.getElementById('ai-topic-desc').value = t.desc || '';
  document.getElementById('ai-topic-prompt').value = t.prompt || '';
}

function deleteAiTopic(id) {
  if (!canAccessTab('ai') || !hasActionPermission('deleteData')) return;
  db.aiTopics = db.aiTopics.filter(x => x.id !== id);
  saveDatabase();
  renderAiTopicsView();
}

function resetAiTopicForm() {
  document.getElementById('ai-topic-edit-id').value = '';
  document.getElementById('ai-topic-title').value = '';
  document.getElementById('ai-topic-desc').value = '';
  document.getElementById('ai-topic-prompt').value = '';
}

function copyAiPrompt(promptText) {
  const ta = document.createElement('textarea');
  ta.value = promptText;
  document.body.appendChild(ta);
  ta.select();
  try { document.execCommand('copy'); } catch (e) {}
  ta.remove();
  showPopup('Prompt Disalin', 'Instruksi topik telah disalin ke clipboard.', 'info');
}

function renderAiTopicsView() {
  if (!canAccessTab('ai')) return;
  const box = document.getElementById('ai-topics-list');
  const sorted = [...db.aiTopics].sort((a, b) => Number(a.order || 99) - Number(b.order || 99));
  box.innerHTML = sorted.length === 0
    ? `<p class="opacity-60">Belum ada topik AI.</p>`
    : sorted.map(t => `
      <div class="p-3 rounded-2xl border space-y-1.5 ${t.active === false ? 'opacity-55' : ''}" style="border-color: var(--color-border);">
        <div class="flex items-center justify-between gap-2">
          <div class="font-extrabold"><i class="fa-solid ${t.icon || 'fa-wand-magic-sparkles'} mr-1.5" style="color: var(--color-primary);"></i>#${t.order || 1} ${t.title}</div>
          <div class="flex gap-1">
            <button type="button" onclick="copyAiPrompt(\`${String(t.prompt || '').replace(/`/g, '')}\`)" class="px-2.5 py-1 rounded-lg theme-accent-badge font-bold text-[10px]">Salin Prompt</button>
            <button type="button" onclick="editAiTopic('${t.id}')" class="p-1.5 rounded-lg theme-primary-btn text-[10px]"><i class="fa-solid fa-pen"></i></button>
            <button type="button" onclick="deleteAiTopic('${t.id}')" class="p-1.5 rounded-lg bg-rose-600/15 text-rose-600 text-[10px]"><i class="fa-solid fa-trash"></i></button>
          </div>
        </div>
        <div class="text-[11px] opacity-75">${t.desc || ''}</div>
        <div class="text-[11px] font-mono p-2 rounded-xl bg-black/5 dark:bg-white/5">${t.prompt || ''}</div>
      </div>
    `).join('');
}

// =========================================================================
// 13 & 14. MANAJEMEN AKUN, HAK AKSES (TOMBOL AKSES) & PENGATURAN
// =========================================================================
let aclDraftState = { userId: null, tabs: [], actions: {}, permissions: {}, canManagePermissions: false };

function renderUserRowHtml(u, prefix = 'acc') {
  const isSelf = u.id === db.loggedInUserId;
  const isRootSuperadmin = u.id === 'usr-superadmin';
  const isActive = u.active !== false;
  const allowedCount = getUserAllowedTabs(u).length;
  const accessBadge = u.role === 'Superadmin'
    ? 'Akses Penuh'
    : `${allowedCount}/${ALL_APP_TABS.length} Menu`;

  return `
    <div class="p-3 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${isActive ? '' : 'opacity-65'}" style="border-color: var(--color-border);">
      <div class="min-w-0">
        <div class="flex flex-wrap items-center gap-1.5">
          <span class="font-extrabold">${u.fullname}</span>
          <span class="text-[10px] font-mono opacity-70">@${u.username}</span>
          ${isSelf ? `<span class="px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-700 dark:text-sky-300 text-[10px] font-bold">Sedang Login</span>` : ''}
        </div>
        <div class="flex flex-wrap items-center gap-1.5 mt-1 text-[10px] font-bold">
          <span class="px-2 py-0.5 rounded-full theme-accent-badge">${u.role}</span>
          <span class="px-2 py-0.5 rounded-full ${isActive ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' : 'bg-rose-500/15 text-rose-700 dark:text-rose-300'}">${isActive ? 'Aktif' : 'Nonaktif'}</span>
          <span class="px-2 py-0.5 rounded-full bg-black/5 dark:bg-white/10 opacity-80">${accessBadge}</span>
        </div>
      </div>
      <div class="flex flex-wrap items-center gap-1.5 shrink-0">
        <button type="button" onclick="openAccessControlModal('${u.id}')" title="Atur Tombol Akses Menu & Fitur" class="px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold flex items-center gap-1">
          <i class="fa-solid fa-shield-halved"></i> Hak Akses
        </button>
        ${!isSelf && !isRootSuperadmin ? `
          <button type="button" onclick="toggleUserActive('${u.id}')" title="${isActive ? 'Nonaktifkan Akun' : 'Aktifkan Akun'}" class="px-2.5 py-1.5 rounded-lg text-[11px] font-bold ${isActive ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300' : 'bg-emerald-600 text-white'}">
            ${isActive ? 'Nonaktifkan' : 'Aktifkan'}
          </button>
        ` : ''}
        <button type="button" onclick="prepareEditUserAccount('${u.id}', '${prefix}')" title="Edit Akun / Reset Password" class="p-1.5 rounded-lg theme-primary-btn"><i class="fa-solid fa-key"></i></button>
        ${!isSelf && !isRootSuperadmin ? `<button type="button" onclick="deleteUserAccount('${u.id}')" title="Hapus Akun" class="p-1.5 rounded-lg bg-rose-600/15 text-rose-600"><i class="fa-solid fa-trash"></i></button>` : ''}
      </div>
    </div>
  `;
}

function renderAccountsPage() {
  if (!canManageAccounts()) return;
  const users = db.users || [];
  const totalEl = document.getElementById('acc-kpi-total');
  const activeEl = document.getElementById('acc-kpi-active');
  const adminEl = document.getElementById('acc-kpi-admin');
  const kasirEl = document.getElementById('acc-kpi-kasir');
  if (totalEl) totalEl.textContent = users.length;
  if (activeEl) activeEl.textContent = users.filter(u => u.active !== false).length;
  if (adminEl) adminEl.textContent = users.filter(u => u.role === 'Superadmin' || u.role === 'Admin').length;
  if (kasirEl) kasirEl.textContent = users.filter(u => u.role === 'Kasir').length;

  const listEl = document.getElementById('accounts-users-list');
  if (!listEl) return;
  const q = (document.getElementById('acc-search-input')?.value || '').trim().toLowerCase();
  const filtered = users.filter(u =>
    !q ||
    String(u.fullname || '').toLowerCase().includes(q) ||
    String(u.username || '').toLowerCase().includes(q) ||
    String(u.role || '').toLowerCase().includes(q)
  );
  listEl.innerHTML = filtered.length === 0
    ? `<p class="opacity-60 p-4 text-center">Tidak ada akun yang sesuai pencarian.</p>`
    : filtered.map(u => renderUserRowHtml(u, 'acc')).join('');
}

function openAccessControlModal(userId) {
  if (!canManageAccounts()) {
    showPopup('Akses Ditolak', 'Hanya Superadmin atau Admin yang diberi izin yang dapat mengatur hak akses.', 'error');
    return;
  }
  const u = db.users.find(x => x.id === userId);
  if (!u) return;

  aclDraftState = {
    userId: u.id,
    tabs: [...getUserAllowedTabs(u)],
    permissions: JSON.parse(JSON.stringify(getUserModulePermissions(u))),
    canManagePermissions: Boolean(u.canManagePermissions),
    actions: {
      cancelOrder: hasActionPermission('cancelOrder', u),
      deleteData: hasActionPermission('deleteData', u),
      editPaymentDown: hasActionPermission('editPaymentDown', u)
    }
  };

  document.getElementById('acl-user-id').value = u.id;
  document.getElementById('acl-user-title').textContent = `Hak Akses: ${u.fullname} (@${u.username})`;
  document.getElementById('acl-user-subtitle').textContent = u.role === 'Superadmin'
    ? 'Akun Superadmin selalu memiliki akses penuh ke seluruh menu dan aksi.'
    : `Role: ${u.role} • Atur izin Lihat, Tambah, Ubah, Hapus per menu.`;

  const saveBtn = document.getElementById('acl-save-btn');
  if (saveBtn) saveBtn.disabled = u.role === 'Superadmin';

  renderAccessControlGrid();
  openModal('access-control-modal');
}

function renderAccessControlGrid() {
  const u = db.users.find(x => x.id === aclDraftState.userId);
  const lockedFull = u?.role === 'Superadmin';
  const currentActor = getCurrentUser();
  const actorIsSuper = currentActor?.role === 'Superadmin';

  const matrixBody = document.getElementById('acl-matrix-body');
  if (matrixBody) {
    matrixBody.innerHTML = ALL_APP_TABS.map(t => {
      const p = lockedFull
        ? { view: true, create: true, edit: true, delete: true }
        : (aclDraftState.permissions[t.key] || { view: false, create: false, edit: false, delete: false });
      return `
        <tr>
          <td class="p-2 font-bold"><i class="fa-solid ${t.icon} w-4 text-center mr-1" style="color: var(--color-primary);"></i>${t.label}</td>
          ${['view', 'create', 'edit', 'delete'].map(act => `
            <td class="p-2 text-center">
              <input type="checkbox" ${p[act] ? 'checked' : ''} ${lockedFull ? 'disabled' : ''} onchange="toggleAclMatrixPerm('${t.key}', '${act}', this.checked)" class="w-4 h-4 accent-violet-600 cursor-pointer" />
            </td>
          `).join('')}
        </tr>
      `;
    }).join('');
  }

  const manageWrap = document.getElementById('acl-can-manage-perms-wrap');
  const manageChk = document.getElementById('acl-can-manage-perms');
  if (manageWrap && manageChk) {
    const showManageToggle = u?.role === 'Admin' && actorIsSuper;
    manageWrap.classList.toggle('hidden', !showManageToggle);
    manageChk.checked = Boolean(aclDraftState.canManagePermissions);
  }

  const actionsGrid = document.getElementById('acl-actions-grid');
  if (actionsGrid) {
    actionsGrid.innerHTML = ALL_ACTION_PERMS.map(a => {
      const enabled = lockedFull || Boolean(aclDraftState.actions[a.key]);
      return `
        <button type="button" ${lockedFull ? 'disabled' : ''} onclick="toggleAclAction('${a.key}')" class="p-2.5 rounded-xl border text-left flex items-center justify-between gap-2 transition ${enabled ? 'bg-emerald-600 text-white border-emerald-500 shadow-xs' : 'bg-white/60 dark:bg-slate-900/60 opacity-70 hover:opacity-100'}" style="${enabled ? '' : 'border-color: var(--color-border);'}">
          <span class="flex items-center gap-2 font-bold"><i class="fa-solid ${a.icon} w-4 text-center"></i><span>${a.label}</span></span>
          <i class="fa-solid ${enabled ? 'fa-toggle-on' : 'fa-toggle-off'} text-sm shrink-0"></i>
        </button>
      `;
    }).join('');
  }
}

function toggleAclMatrixPerm(tabKey, action, checked) {
  const u = db.users.find(x => x.id === aclDraftState.userId);
  if (!u || u.role === 'Superadmin') return;
  aclDraftState.permissions[tabKey] = aclDraftState.permissions[tabKey] || { view: false, create: false, edit: false, delete: false };
  aclDraftState.permissions[tabKey][action] = Boolean(checked);
  if (action !== 'view' && checked) {
    aclDraftState.permissions[tabKey].view = true;
  }
  if (action === 'view' && !checked) {
    aclDraftState.permissions[tabKey].create = false;
    aclDraftState.permissions[tabKey].edit = false;
    aclDraftState.permissions[tabKey].delete = false;
  }
  aclDraftState.tabs = ALL_APP_TABS.filter(t => aclDraftState.permissions[t.key]?.view).map(t => t.key);
  renderAccessControlGrid();
}

function toggleAclCanManagePerms(checked) {
  if (getCurrentUser()?.role !== 'Superadmin') return;
  aclDraftState.canManagePermissions = Boolean(checked);
}

function toggleAclAction(actionKey) {
  const u = db.users.find(x => x.id === aclDraftState.userId);
  if (!u || u.role === 'Superadmin') return;
  aclDraftState.actions[actionKey] = !aclDraftState.actions[actionKey];
  renderAccessControlGrid();
}

function applyAccessPreset(preset) {
  const u = db.users.find(x => x.id === aclDraftState.userId);
  if (!u || u.role === 'Superadmin') return;
  if (preset === 'all' || preset === 'admin') {
    aclDraftState.permissions = getDefaultModulePermissions('Admin');
    aclDraftState.tabs = getDefaultAllowedTabs('Admin');
    aclDraftState.actions = getDefaultActionPerms('Admin');
  } else {
    aclDraftState.permissions = getDefaultModulePermissions('Kasir');
    aclDraftState.tabs = getDefaultAllowedTabs('Kasir');
    aclDraftState.actions = getDefaultActionPerms('Kasir');
  }
  renderAccessControlGrid();
}

function saveAccessControlModal() {
  if (!canManageAccounts()) return;
  const u = db.users.find(x => x.id === aclDraftState.userId);
  if (!u || u.role === 'Superadmin') return closeModal('access-control-modal');

  u.permissions = JSON.parse(JSON.stringify(aclDraftState.permissions));
  u.allowedTabs = ALL_APP_TABS.filter(t => u.permissions[t.key]?.view).map(t => t.key);
  if (u.allowedTabs.length === 0) {
    u.allowedTabs = ['dashboard'];
    u.permissions.dashboard = { ...(u.permissions.dashboard || {}), view: true };
  }
  if (getCurrentUser()?.role === 'Superadmin' && u.role === 'Admin') {
    u.canManagePermissions = Boolean(aclDraftState.canManagePermissions);
  }
  u.actionPerms = { ...aclDraftState.actions };

  logActivity('Hak Akses', `Hak akses ${u.fullname} (@${u.username}) diperbarui (${u.allowedTabs.length} menu)`);
  saveDatabase();
  enforceRbacMenuVisibility();
  renderSettingsPage();
  closeModal('access-control-modal');
  showPopup('Hak Akses Disimpan', `Akses untuk ${u.fullname} berhasil diperbarui.`, 'success');
}

function renderSettingsPage() {
  if (!canAccessTab('pengaturan')) return;
  document.getElementById('set-store-name').value = db.store.name;
  document.getElementById('set-store-wa').value = db.store.wa;
  document.getElementById('set-store-address').value = db.store.address;
  document.getElementById('set-store-bank').value = db.store.bankInfo || '';
  document.getElementById('set-store-footer').value = db.store.footerNote || '';
  document.getElementById('set-logo-preview').src = db.store.logoUrl || 'https://placehold.co/80x80/7C3AED/FFFFFF?text=GG';

  const sbUrlEl = document.getElementById('sb-url');
  const sbKeyEl = document.getElementById('sb-anon-key');
  if (sbUrlEl) sbUrlEl.value = db.supabaseConfig?.url || '';
  if (sbKeyEl) sbKeyEl.value = db.supabaseConfig?.anonKey || '';
  refreshSupabaseAuthStatus();
  renderStoreBankAccountsList();

  // Metode Pembayaran
  const pmList = document.getElementById('settings-payment-methods-list');
  pmList.innerHTML = db.paymentMethods.map(m => `
    <div class="p-2.5 rounded-xl border flex items-center justify-between gap-2" style="border-color: var(--color-border);">
      <div>
        <span class="font-extrabold">${m.name}</span>
        <span class="ml-1.5 text-[10px] px-2 py-0.5 rounded-full theme-accent-badge font-bold">${m.type}</span>
      </div>
      <div class="flex items-center gap-1.5">
        <button type="button" onclick="togglePaymentMethodActive('${m.id}')" class="px-2.5 py-1 rounded-lg text-[10px] font-bold ${m.active !== false ? 'bg-emerald-600 text-white' : 'bg-slate-500/20'}">${m.active !== false ? 'Aktif' : 'Nonaktif'}</button>
        <button type="button" onclick="deletePaymentMethod('${m.id}')" class="p-1.5 rounded-lg bg-rose-600/15 text-rose-600"><i class="fa-solid fa-trash"></i></button>
      </div>
    </div>
  `).join('');

  // Manajemen Akun (Password tidak pernah ditampilkan)
  const usrList = document.getElementById('settings-users-list');
  if (usrList) {
    usrList.innerHTML = db.users.map(u => renderUserRowHtml(u, 'usr')).join('');
  }

  // Activity Log
  const logBox = document.getElementById('activity-log-list');
  logBox.innerHTML = db.activityLogs.length === 0
    ? `<p class="opacity-60">Belum ada log aktivitas.</p>`
    : db.activityLogs.slice(0, 25).map(l => `
      <div class="p-2 rounded-lg border flex flex-wrap justify-between gap-2" style="border-color: var(--color-border);">
        <span><strong>${l.action}</strong>: ${l.detail} <span class="opacity-65">(${l.actor})</span></span>
        <span class="text-[10px] opacity-60">${l.time}</span>
      </div>
    `).join('');
}

function handleLogoUploadChange(e) {
  const file = e.target.files?.[0];
  if (!file) return;
  if (file.size > 1.5 * 1024 * 1024) {
    showPopup('Logo Terlalu Besar', 'Maksimal ukuran logo 1.5 MB.', 'error');
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    db.store.logoUrl = reader.result;
    document.getElementById('set-logo-preview').src = reader.result;
    saveDatabase();
    applyBrandingIdentity();
    showPopup('Logo Diperbarui', 'Logo tersimpan dan diterapkan ke aplikasi.', 'success');
  };
  reader.readAsDataURL(file);
}

function removeStoreLogo() {
  db.store.logoUrl = '';
  document.getElementById('set-logo-preview').src = 'https://placehold.co/80x80/7C3AED/FFFFFF?text=GG';
  saveDatabase();
  location.reload();
}

function saveStoreProfile(e) {
  e.preventDefault();
  if (!canAccessTab('pengaturan')) return;
  db.store.name = document.getElementById('set-store-name').value.trim();
  db.store.wa = document.getElementById('set-store-wa').value.trim();
  db.store.address = document.getElementById('set-store-address').value.trim();
  db.store.bankInfo = document.getElementById('set-store-bank').value.trim();
  db.store.footerNote = document.getElementById('set-store-footer').value.trim();
  logActivity('Identitas Usaha', `Identitas ${db.store.name} diperbarui`);
  saveDatabase();
  applyBrandingIdentity();
  showPopup('Identitas Disimpan', 'Identitas usaha diperbarui di seluruh aplikasi & nota.', 'success');
}

function renderStoreBankAccountsList() {
  const listEl = document.getElementById('settings-bank-accounts-list');
  if (!listEl) return;
  const accounts = db.store.bankAccounts || [];
  if (accounts.length === 0) {
    listEl.innerHTML = `<div class="p-3 rounded-xl border border-dashed text-center opacity-65">Belum ada rekening pembayaran terdaftar.</div>`;
    return;
  }
  listEl.innerHTML = accounts.map(b => `
    <div class="p-2.5 rounded-xl border flex items-center justify-between gap-2" style="border-color: var(--color-border);">
      <div class="min-w-0">
        <div class="font-extrabold">${b.bankName} <span class="font-mono font-bold">${b.accountNumber}</span></div>
        <div class="text-[10px] opacity-70">a.n ${b.accountHolder}</div>
      </div>
      <div class="flex items-center gap-1 shrink-0">
        <button type="button" onclick="toggleStoreBankAccount('${b.id}')" class="px-2 py-1 rounded-lg text-[10px] font-bold ${b.active !== false ? 'bg-emerald-600 text-white' : 'bg-slate-500/20'}">${b.active !== false ? 'Aktif' : 'Nonaktif'}</button>
        <button type="button" onclick="editStoreBankAccount('${b.id}')" class="p-1.5 rounded-lg theme-primary-btn"><i class="fa-solid fa-pen"></i></button>
        <button type="button" onclick="deleteStoreBankAccount('${b.id}')" class="p-1.5 rounded-lg bg-rose-600/15 text-rose-600"><i class="fa-solid fa-trash"></i></button>
      </div>
    </div>
  `).join('');
}

function saveStoreBankAccount(e) {
  e.preventDefault();
  if (!canAccessTab('pengaturan') || !hasModulePermission('pengaturan', 'edit')) return;
  const editId = document.getElementById('bank-acc-edit-id').value;
  const bankName = document.getElementById('bank-acc-name').value.trim();
  const accountNumber = document.getElementById('bank-acc-number').value.trim();
  const accountHolder = document.getElementById('bank-acc-holder').value.trim();
  const active = document.getElementById('bank-acc-active').value === '1';

  db.store.bankAccounts = db.store.bankAccounts || [];
  if (editId) {
    const b = db.store.bankAccounts.find(x => x.id === editId);
    if (b) {
      b.bankName = bankName;
      b.accountNumber = accountNumber;
      b.accountHolder = accountHolder;
      b.active = active;
    }
  } else {
    db.store.bankAccounts.push({
      id: 'bank-' + Date.now(),
      bankName,
      accountNumber,
      accountHolder,
      active
    });
  }
  logActivity('Rekening Pembayaran', `${bankName} (${accountNumber}) disimpan`);
  saveDatabase();
  resetStoreBankAccountForm();
  renderStoreBankAccountsList();
  showPopup('Rekening Disimpan', `${bankName} - ${accountNumber} berhasil disimpan.`, 'success');
}

function editStoreBankAccount(id) {
  const b = (db.store.bankAccounts || []).find(x => x.id === id);
  if (!b) return;
  document.getElementById('bank-acc-edit-id').value = b.id;
  document.getElementById('bank-acc-name').value = b.bankName;
  document.getElementById('bank-acc-number').value = b.accountNumber;
  document.getElementById('bank-acc-holder').value = b.accountHolder;
  document.getElementById('bank-acc-active').value = b.active !== false ? '1' : '0';
}

function toggleStoreBankAccount(id) {
  if (!canAccessTab('pengaturan') || !hasModulePermission('pengaturan', 'edit')) return;
  const b = (db.store.bankAccounts || []).find(x => x.id === id);
  if (!b) return;
  b.active = b.active === false;
  saveDatabase();
  renderStoreBankAccountsList();
}

function deleteStoreBankAccount(id) {
  if (!canAccessTab('pengaturan') || !hasModulePermission('pengaturan', 'delete')) return;
  db.store.bankAccounts = (db.store.bankAccounts || []).filter(x => x.id !== id);
  saveDatabase();
  renderStoreBankAccountsList();
}

function resetStoreBankAccountForm() {
  document.getElementById('bank-acc-edit-id').value = '';
  document.getElementById('bank-acc-name').value = '';
  document.getElementById('bank-acc-number').value = '';
  document.getElementById('bank-acc-holder').value = '';
  document.getElementById('bank-acc-active').value = '1';
}

function savePaymentMethodForm(e) {
  e.preventDefault();
  if (!canAccessTab('pengaturan')) return;
  const name = document.getElementById('pm-name').value.trim();
  const type = document.getElementById('pm-type').value;
  db.paymentMethods.push({ id: 'pm-' + Date.now(), name, type, active: true });
  logActivity('Metode Pembayaran', `Menambah metode ${name}`);
  saveDatabase();
  document.getElementById('pm-name').value = '';
  renderSettingsPage();
  showPopup('Metode Ditambahkan', name, 'success');
}

function togglePaymentMethodActive(id) {
  const m = db.paymentMethods.find(x => x.id === id);
  if (m) { m.active = m.active === false ? true : false; saveDatabase(); renderSettingsPage(); }
}

function deletePaymentMethod(id) {
  if (!canAccessTab('pengaturan') || !hasActionPermission('deleteData')) return;
  db.paymentMethods = db.paymentMethods.filter(x => x.id !== id);
  saveDatabase();
  renderSettingsPage();
}

async function saveUserAccountForm(e, prefix = 'usr') {
  e.preventDefault();
  if (!canManageAccounts()) return;
  const editId = document.getElementById(`${prefix}-edit-id`).value;
  const fullname = document.getElementById(`${prefix}-fullname`).value.trim();
  const username = document.getElementById(`${prefix}-username`).value.trim().toLowerCase();
  const role = document.getElementById(`${prefix}-role`).value;
  const pass = document.getElementById(`${prefix}-password`).value;

  if (!editId && pass.length < 6) {
    showPopup('Password Minimal 6 Karakter', 'Masukkan password minimal 6 karakter.', 'error');
    return;
  }
  if (editId && pass.length > 0 && pass.length < 6) {
    showPopup('Password Minimal 6 Karakter', 'Jika mengubah password, gunakan minimal 6 karakter.', 'error');
    return;
  }
  const passwordHash = pass.length >= 6 ? await sha256Hex(pass) : '';

  if (editId) {
    const u = db.users.find(x => x.id === editId);
    if (u) {
      if (u.role === 'Superadmin' && getCurrentUser()?.role !== 'Superadmin') {
        showPopup('Akses Ditolak', 'Hanya Superadmin yang dapat mengubah akun Superadmin.', 'error');
        return;
      }
      if (db.users.some(x => x.id !== editId && (x.username || '').toLowerCase() === username)) {
        showPopup('Username Duplikat', 'Username sudah digunakan akun lain.', 'error');
        return;
      }
      const roleChanged = u.role !== role;
      u.fullname = fullname;
      u.username = username;
      u.role = role;
      if (passwordHash) u.passwordHash = passwordHash;
      if (roleChanged) {
        u.allowedTabs = getDefaultAllowedTabs(role);
        u.actionPerms = getDefaultActionPerms(role);
      }
      logActivity('Edit Akun', `Akun ${fullname} (${role}) diperbarui`);
    }
  } else {
    if (role === 'Superadmin' && getCurrentUser()?.role !== 'Superadmin') {
      showPopup('Akses Ditolak', 'Hanya Superadmin yang dapat membuat akun Superadmin.', 'error');
      return;
    }
    if (db.users.some(x => x.username.toLowerCase() === username)) {
      showPopup('Username Duplikat', 'Username sudah digunakan.', 'error');
      return;
    }
    db.users.push({
      id: 'usr-' + Date.now(),
      fullname,
      username,
      role,
      passwordHash,
      allowedTabs: getDefaultAllowedTabs(role),
      actionPerms: getDefaultActionPerms(role),
      active: true,
      createdAt: new Date().toISOString()
    });
    logActivity('Buat Akun', `Akun baru ${fullname} (${role}) dibuat`);
  }

  saveDatabase();
  resetUserAccountForm(prefix);
  renderAccountsPage();
  renderSettingsPage();
  showPopup('Akun Tersimpan', `Akun ${fullname} berhasil disimpan.`, 'success');
}

function prepareEditUserAccount(id, prefix = 'acc') {
  const u = db.users.find(x => x.id === id);
  if (!u) return;
  const targets = prefix ? [prefix] : ['acc', 'usr'];
  targets.forEach(p => {
    const idEl = document.getElementById(`${p}-edit-id`);
    if (!idEl) return;
    idEl.value = u.id;
    document.getElementById(`${p}-fullname`).value = u.fullname;
    document.getElementById(`${p}-username`).value = u.username;
    document.getElementById(`${p}-role`).value = u.role;
    document.getElementById(`${p}-password`).value = '';
  });
  const titleEl = document.getElementById('acc-form-title');
  if (titleEl && prefix === 'acc') {
    titleEl.innerHTML = `<i class="fa-solid fa-user-pen mr-2" style="color: var(--color-primary);"></i>Edit Akun (@${u.username})`;
  }
}

function toggleUserActive(id) {
  if (!canManageAccounts() || id === db.loggedInUserId) return;
  const target = db.users.find(x => x.id === id);
  if (!target) return;
  if (target.id === 'usr-superadmin' || (target.role === 'Superadmin' && getCurrentUser()?.role !== 'Superadmin')) {
    showPopup('Tidak Diizinkan', 'Status akun Superadmin ini tidak dapat dinonaktifkan.', 'warning');
    return;
  }
  target.active = target.active === false ? true : false;
  logActivity('Status Akun', `Akun ${target.fullname} (@${target.username}) diubah menjadi ${target.active ? 'Aktif' : 'Nonaktif'}`);
  saveDatabase();
  renderAccountsPage();
  renderSettingsPage();
  showPopup('Status Diperbarui', `${target.fullname} sekarang ${target.active ? 'Aktif' : 'Nonaktif'}.`, 'info');
}

function deleteUserAccount(id) {
  if (!canManageAccounts() || id === db.loggedInUserId) return;
  const target = db.users.find(x => x.id === id);
  if (target?.role === 'Superadmin' && getCurrentUser()?.role !== 'Superadmin') {
    showPopup('Akses Ditolak', 'Akun Superadmin hanya dapat dihapus oleh Superadmin.', 'error');
    return;
  }
  if (target?.id === 'usr-superadmin') {
    showPopup('Tidak Diizinkan', 'Akun Superadmin utama tidak dapat dihapus.', 'warning');
    return;
  }
  db.users = db.users.filter(x => x.id !== id);
  logActivity('Hapus Akun', `Akun ${target?.fullname || id} dihapus`);
  saveDatabase();
  renderAccountsPage();
  renderSettingsPage();
}

function resetUserAccountForm(prefix = 'usr') {
  const targets = prefix ? [prefix] : ['acc', 'usr'];
  targets.forEach(p => {
    const idEl = document.getElementById(`${p}-edit-id`);
    if (!idEl) return;
    idEl.value = '';
    document.getElementById(`${p}-fullname`).value = '';
    document.getElementById(`${p}-username`).value = '';
    document.getElementById(`${p}-role`).value = 'Kasir';
    document.getElementById(`${p}-password`).value = '';
  });
  const titleEl = document.getElementById('acc-form-title');
  if (titleEl && prefix === 'acc') {
    titleEl.innerHTML = `<i class="fa-solid fa-user-plus mr-2" style="color: var(--color-primary);"></i>Tambah / Edit Akun`;
  }
}

function getSupabaseClient() {
  const url = (db.supabaseConfig?.url || '').trim();
  const key = (db.supabaseConfig?.anonKey || '').trim();
  if (!url || !key || !window.supabase?.createClient) return null;
  const sig = `${url}|${key}`;
  if (!supabaseClientInstance || supabaseClientSignature !== sig) {
    supabaseClientInstance = window.supabase.createClient(url, key);
    supabaseClientSignature = sig;
  }
  return supabaseClientInstance;
}

async function refreshSupabaseAuthStatus() {
  const badge = document.getElementById('sb-auth-status');
  if (!badge) return;
  const client = getSupabaseClient();
  if (!client) {
    badge.textContent = 'Belum Terhubung';
    return;
  }
  try {
    const { data } = await client.auth.getSession();
    const email = data?.session?.user?.email;
    if (email) {
      badge.textContent = `Terhubung: ${email}`;
      badge.className = 'px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300';
    } else {
      badge.textContent = 'Belum Masuk';
      badge.className = 'px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-200 dark:bg-slate-800';
    }
  } catch (e) {
    badge.textContent = 'Gagal Cek Sesi';
  }
}

async function supabaseSignIn() {
  if (!canAccessTab('pengaturan')) return;
  const client = getSupabaseClient();
  if (!client) return showPopup('Koneksi Belum Siap', 'Layanan koneksi belum tersedia.', 'warning');
  const email = document.getElementById('sb-auth-email').value.trim();
  const password = document.getElementById('sb-auth-password').value;
  if (!email || !password) return showPopup('Data Belum Lengkap', 'Masukkan email dan password akun.', 'warning');

  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error) return showPopup('Login Gagal', error.message, 'error');
  await refreshSupabaseAuthStatus();
  logActivity('Login Akun', `Masuk sebagai ${data.user?.email || email}`);
  showPopup('Berhasil Masuk', 'Akun terhubung. Anda dapat menyimpan atau memuat data sekarang.', 'success');
}

async function supabaseSignUp() {
  if (!canAccessTab('pengaturan')) return;
  const client = getSupabaseClient();
  if (!client) return showPopup('Koneksi Belum Siap', 'Layanan koneksi belum tersedia.', 'warning');
  const email = document.getElementById('sb-auth-email').value.trim();
  const password = document.getElementById('sb-auth-password').value;
  if (!email || password.length < 6) return showPopup('Data Tidak Valid', 'Masukkan email valid dan password minimal 6 karakter.', 'warning');

  const { data, error } = await client.auth.signUp({ email, password });
  if (error) return showPopup('Pendaftaran Gagal', error.message, 'error');
  await refreshSupabaseAuthStatus();
  const msg = data.session
    ? 'Akun berhasil dibuat dan langsung terhubung.'
    : 'Pendaftaran berhasil. Silakan cek email untuk verifikasi lalu klik Masuk.';
  showPopup('Akun Dibuat', msg, 'success');
}

async function supabaseSignOut() {
  const client = getSupabaseClient();
  if (!client) return;
  await client.auth.signOut();
  await refreshSupabaseAuthStatus();
  showPopup('Keluar Akun', 'Sesi akun telah diakhiri.', 'info');
}

async function syncRelationalTablesToSupabase(client, userId) {
  try {
    if (db.users?.length) {
      await client.from('users_profiles').upsert(
        db.users.map(u => ({
          owner_id: userId,
          local_id: u.id,
          fullname: u.fullname || u.username,
          username: u.username,
          role: u.role === 'Kasir' ? 'Kasir' : 'Admin',
          active: u.active !== false
        })),
        { onConflict: 'owner_id,username' }
      );
    }

    if (db.products?.length) {
      await client.from('products').upsert(
        db.products.map(p => ({
          owner_id: userId,
          local_id: p.id,
          code: p.code || p.id,
          name: p.name,
          category: p.category || null,
          unit: p.unit || 'Pcs',
          price: Math.round(Number(p.price) || 0),
          cost: Math.round(Number(p.cost) || 0),
          stock: Number(p.stock) || 0,
          min_stock: Number(p.minStock) || 15,
          is_service: Boolean(p.isService),
          image_url: p.imageUrl || null
        })),
        { onConflict: 'owner_id,code' }
      );
    }

    if (db.orders?.length) {
      await client.from('orders').upsert(
        db.orders.map(o => ({
          owner_id: userId,
          local_id: o.id,
          order_no: o.orderNo || o.id,
          customer_name: o.customerName || 'Umum',
          customer_wa: o.customerWa || null,
          cashier_name: o.cashierName || null,
          order_date: o.date || todayIsoDate(),
          deadline: o.deadline || null,
          subtotal: Math.round(Number(o.subtotal) || 0),
          discount: Math.round(Number(o.discount) || 0),
          total: Math.round(Number(o.total) || 0),
          paid: Math.round(Number(o.paid) || 0),
          remaining: Math.round(Number(o.remaining) || 0),
          payment_method: o.paymentMethod || null,
          prod_status: o.prodStatus || 'Cetak',
          pay_status: o.payStatus || 'Belum Bayar',
          status: o.status || 'Aktif',
          items: Array.isArray(o.items) ? o.items : []
        })),
        { onConflict: 'owner_id,order_no' }
      );
    }

    const replaceTable = async (table, rows) => {
      await client.from(table).delete().eq('owner_id', userId);
      if (rows.length) await client.from(table).insert(rows);
    };

    await replaceTable('customers', (db.customers || []).map(c => ({
      owner_id: userId,
      local_id: c.id,
      name: c.name,
      wa: c.wa || null,
      address: c.address || null,
      note: c.note || null,
      registered_date: c.registeredDate || todayIsoDate()
    })));

    await replaceTable('suppliers', (db.suppliers || []).map(s => ({
      owner_id: userId,
      local_id: s.id,
      name: s.name,
      phone: s.phone || null,
      address: s.address || null,
      note: s.note || null
    })));

    await replaceTable('kulakan', (db.kulakan || []).map(k => ({
      owner_id: userId,
      local_id: k.id,
      date: k.date || todayIsoDate(),
      supplier_name: k.supplierName || null,
      item_name: k.itemName || 'Belanja Bahan',
      qty: Number(k.qty) || 1,
      total_cost: Math.round(Number(k.totalCost) || 0),
      note: k.note || null
    })));

    await replaceTable('finance_entries', (db.finance || []).map(f => ({
      owner_id: userId,
      local_id: f.id,
      date: f.date || todayIsoDate(),
      type: f.type || 'Pengeluaran',
      category: f.category || null,
      amount: Math.round(Number(f.amount) || 0),
      note: f.note || null
    })));
  } catch (err) {
    console.warn('Relational sync warning:', err);
  }
}

function subscribeSupabaseRealtime(userId) {
  const client = getSupabaseClient();
  if (!client || !userId) return;
  if (supabaseRealtimeChannel) {
    try { client.removeChannel(supabaseRealtimeChannel); } catch (e) {}
  }
  supabaseRealtimeChannel = client
    .channel(`gusti-grafis-sync-${userId}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'app_snapshots', filter: `owner_id=eq.${userId}` },
      async payload => {
        const remoteOrigin = payload?.new?.payload?._syncOrigin;
        const remoteUpdatedAt = payload?.new?.updated_at || '';
        if (remoteOrigin && remoteOrigin === CLIENT_SYNC_ID) return;
        if (remoteUpdatedAt && remoteUpdatedAt === lastKnownRemoteUpdatedAt) return;
        await pullFromSupabase({ silent: true });
        updateSyncIndicator('Realtime Sync • Supabase');
      }
    )
    .subscribe(status => {
      if (status === 'SUBSCRIBED') {
        updateSyncIndicator('Online • Realtime Aktif');
      }
    });

  if (supabasePollTimer) clearInterval(supabasePollTimer);
  supabasePollTimer = setInterval(() => {
    if (document.visibilityState === 'visible') {
      checkRemoteSnapshotUpdate();
    }
  }, 8000);
}

async function checkRemoteSnapshotUpdate() {
  if (isPullingFromCloud || !navigator.onLine) return;
  const client = getSupabaseClient();
  if (!client) return;
  try {
    const { data: sessionData } = await client.auth.getSession();
    const userId = sessionData?.session?.user?.id;
    if (!userId) return;

    const { data, error } = await client
      .from('app_snapshots')
      .select('updated_at')
      .eq('owner_id', userId)
      .maybeSingle();

    if (error || !data?.updated_at) return;
    if (data.updated_at !== lastKnownRemoteUpdatedAt) {
      await pullFromSupabase({ silent: true });
      updateSyncIndicator('Online • Tersinkron Otomatis');
    }
  } catch (e) {}
}

function scheduleSupabaseSync() {
  if (!navigator.onLine) {
    pendingCloudSync = true;
    updateSyncIndicator('Offline');
    return;
  }
  if (supabaseSyncTimer) clearTimeout(supabaseSyncTimer);
  supabaseSyncTimer = setTimeout(() => {
    syncToSupabase(false);
  }, 800);
}

async function syncToSupabase(manual = false) {
  const client = getSupabaseClient();
  if (!client) {
    if (manual) showPopup('Koneksi Belum Siap', 'Layanan koneksi belum tersedia.', 'warning');
    return;
  }
  if (!navigator.onLine) {
    pendingCloudSync = true;
    updateSyncIndicator('Offline');
    if (manual) showPopup('Sedang Offline', 'Perubahan disimpan sementara dan akan otomatis dikirim saat online.', 'warning');
    return;
  }
  try {
    const { data: sessionData } = await client.auth.getSession();
    const userId = sessionData?.session?.user?.id;
    if (!userId) {
      if (manual) showPopup('Belum Masuk', 'Silakan masuk dengan akun Anda terlebih dahulu.', 'warning');
      return;
    }

    const nowIso = new Date().toISOString();
    const { loggedInUserId, supabaseConfig, ...restDb } = db;
    const cleanPayload = { ...restDb, _syncOrigin: CLIENT_SYNC_ID };
    const { error } = await client
      .from('app_snapshots')
      .upsert({
        owner_id: userId,
        payload: cleanPayload,
        updated_at: nowIso
      }, { onConflict: 'owner_id' });

    if (error) {
      if (manual) showPopup('Gagal Sinkronisasi', error.message, 'error');
      return;
    }
    lastKnownRemoteUpdatedAt = nowIso;
    pendingCloudSync = false;
    await syncRelationalTablesToSupabase(client, userId);
    updateSyncIndicator('Online');
    if (manual) {
      logActivity('Sinkronisasi Data', 'Seluruh data operasional berhasil disimpan');
      showPopup('Sinkronisasi Berhasil', 'Seluruh data operasional berhasil disimpan.', 'success');
    }
  } catch (err) {
    if (manual) showPopup('Gagal Sinkronisasi', err.message || 'Terjadi kesalahan jaringan.', 'error');
  }
}

async function pullFromSupabase(options = {}) {
  const silent = Boolean(options?.silent);
  if (!silent && !canAccessTab('pengaturan')) return { hasData: false };
  if (isPullingFromCloud) return { hasData: false };
  const client = getSupabaseClient();
  if (!client) {
    if (!silent) showPopup('Koneksi Belum Siap', 'Layanan koneksi belum tersedia.', 'warning');
    return { hasData: false };
  }
  isPullingFromCloud = true;
  try {
    const { data: sessionData } = await client.auth.getSession();
    const userId = sessionData?.session?.user?.id;
    if (!userId) {
      if (!silent) showPopup('Belum Masuk', 'Silakan masuk dengan akun Anda terlebih dahulu.', 'warning');
      return { hasData: false };
    }

    const { data, error } = await client
      .from('app_snapshots')
      .select('payload, updated_at')
      .eq('owner_id', userId)
      .maybeSingle();

    if (error) {
      if (!silent) showPopup('Gagal Memuat Data', error.message, 'error');
      return { hasData: false, error };
    }
    if (!data?.payload) {
      if (!silent) showPopup('Data Kosong', 'Belum ada data tersimpan untuk akun ini.', 'info');
      return { hasData: false };
    }

    lastKnownRemoteUpdatedAt = data.updated_at || '';
    const def = getDefaultDatabase();
    const currentSessionUser = db.loggedInUserId;
    const currentSbConfig = db.supabaseConfig;
    const { _syncOrigin, ...remotePayload } = data.payload;
    db = {
      ...def,
      ...remotePayload,
      store: { ...def.store, ...(remotePayload.store || {}) },
      theme: { ...def.theme, ...(remotePayload.theme || {}) },
      loggedInUserId: currentSessionUser,
      supabaseConfig: currentSbConfig
    };
    ensureDefaultSuperadmin(db);
    if (db.loggedInUserId && !db.users.some(u => u.id === db.loggedInUserId && u.active !== false)) {
      const fallbackUser = db.users.find(u => u.active !== false && u.role === 'Admin') || db.users.find(u => u.active !== false);
      if (fallbackUser) db.loggedInUserId = fallbackUser.id;
    }
    saveDatabase(true);
    if (getCurrentUser()) {
      manualRefreshAll(null, true);
    } else {
      applyGlobalTheme();
      applyBrandingIdentity();
    }
    if (!silent) {
      showPopup('Data Dimuat', `Data berhasil dimuat (${new Date(data.updated_at).toLocaleString('id-ID')}).`, 'success');
    }
    return { hasData: true, updatedAt: data.updated_at };
  } finally {
    isPullingFromCloud = false;
  }
}

function saveSupabaseConfig() {
  if (!canAccessTab('pengaturan')) return;
  const url = document.getElementById('sb-url')?.value.trim() || '';
  const anonKey = document.getElementById('sb-anon-key')?.value.trim() || '';
  db.supabaseConfig = { url, anonKey };
  supabaseClientInstance = null;
  saveDatabase(true);
  applyBrandingIdentity();
  refreshSupabaseAuthStatus();
  showPopup('Pengaturan Disimpan', 'Pengaturan koneksi berhasil disimpan.', 'success');
}

function showSupabaseSqlSchemaModal() {
  const sql = `-- Skrip SQL PostgreSQL & Row Level Security (Gusti Grafis)
create table if not exists public.app_snapshots (
  owner_id uuid primary key references auth.users(id) on delete cascade default auth.uid(),
  payload jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.users_profiles (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  local_id text,
  fullname text not null,
  username text not null,
  role text not null check (role in ('Admin', 'Kasir')),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (owner_id, username)
);

create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  local_id text,
  name text not null,
  wa text,
  address text,
  note text,
  registered_date date default current_date,
  created_at timestamptz not null default now()
);

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  local_id text,
  code text not null,
  name text not null,
  category text,
  unit text default 'Pcs',
  price bigint not null default 0,
  cost bigint not null default 0,
  stock numeric not null default 0,
  min_stock numeric not null default 15,
  is_service boolean not null default false,
  image_url text,
  created_at timestamptz not null default now(),
  unique (owner_id, code)
);

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  local_id text,
  order_no text not null,
  customer_name text not null,
  customer_wa text,
  cashier_name text,
  order_date date default current_date,
  deadline text,
  subtotal bigint not null default 0,
  discount bigint not null default 0,
  total bigint not null default 0,
  paid bigint not null default 0,
  remaining bigint not null default 0,
  payment_method text,
  prod_status text default 'Cetak',
  pay_status text default 'Belum Bayar',
  status text default 'Aktif',
  items jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  unique (owner_id, order_no)
);

-- Lengkapnya tersedia di supabase/migrations/20261205000000_init_gusti_grafis_schema.sql`;
  document.getElementById('supabase-sql-textarea').value = sql;
  openModal('sql-schema-modal');
}

function copySupabaseSql() {
  const ta = document.getElementById('supabase-sql-textarea');
  ta.select();
  try { document.execCommand('copy'); } catch (e) {}
  showPopup('SQL Disalin', 'Skrip SQL PostgreSQL & RLS berhasil disalin.', 'success');
}

function downloadBackupJson() {
  if (!canAccessTab('pengaturan')) return;
  const blob = new Blob([JSON.stringify(db, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `gusti-grafis-backup-${todayIsoDate()}.json`;
  a.click();
  URL.revokeObjectURL(url);
  showPopup('Cadangan Diunduh', 'File cadangan data berhasil diunduh.', 'success');
}

function restoreBackupJson(event) {
  if (!canAccessTab('pengaturan')) return;
  const file = event.target.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const parsed = JSON.parse(reader.result);
      const def = getDefaultDatabase();
      db = { ...def, ...parsed, loggedInUserId: db.loggedInUserId };
      ensureDefaultSuperadmin(db);
      saveDatabase();
      applyGlobalTheme();
      applyBrandingIdentity();
      renderSettingsPage();
      showPopup('Pemulihan Berhasil', 'Data berhasil dipulihkan dari file cadangan.', 'success');
    } catch (err) {
      showPopup('File Cadangan Tidak Valid', 'Pastikan file cadangan yang dipilih valid.', 'error');
    }
  };
  reader.readAsText(file);
}

// =========================================================================
// EKSPOR EXCEL (.XLSX) & PAGINATION HELPER
// =========================================================================
function exportSheetToXlsx(rows, sheetName, fileName) {
  try {
    if (typeof XLSX === 'undefined') {
      showPopup('Gagal Ekspor Excel', 'Periksa koneksi internet Anda lalu coba lagi.', 'error');
      return;
    }
    const ws = XLSX.utils.json_to_sheet(rows.length > 0 ? rows : [{ Info: 'Tidak ada data' }]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
    XLSX.writeFile(wb, `${fileName}-${todayIsoDate()}.xlsx`);
    showPopup('Ekspor Excel Berhasil', `File ${fileName} berhasil diunduh.`, 'success');
  } catch (e) {
    showPopup('Gagal Ekspor Excel', e.message || 'Terjadi kesalahan saat ekspor.', 'error');
  }
}

function exportOrdersExcel() {
  const rows = db.orders.map(o => ({
    No_Pesanan: o.orderNo,
    Tanggal: o.date,
    Jam: o.time || '',
    Pelanggan: o.customerName,
    WA: o.customerWa || '',
    Kasir: o.cashierName || '',
    Total: Number(o.total || 0),
    Dibayar: Number(o.paid || 0),
    Sisa: Number(o.remaining || 0),
    Status_Bayar: o.payStatus || '',
    Status_Produksi: o.prodStatus || '',
    Status_Order: o.status || ''
  }));
  exportSheetToXlsx(rows, 'Pesanan', 'Gusti-Grafis-Pesanan');
}

function exportSalesReportExcel() {
  const filtered = getFilteredSalesReportOrders();
  const rows = filtered.map(o => ({
    No_Pesanan: o.orderNo,
    Tanggal: o.date,
    Pelanggan: o.customerName,
    Kasir: o.cashierName || '',
    Items: (o.items || []).map(i => `${i.name} (${i.qty})`).join('; '),
    Total: Number(o.total || 0),
    Dibayar: Number(o.paid || 0),
    Sisa: Number(o.remaining || 0),
    Status_Produksi: o.prodStatus || ''
  }));
  exportSheetToXlsx(rows, 'LaporanPenjualan', 'Gusti-Grafis-Laporan-Penjualan');
}

function exportProductsExcel() {
  const rows = db.products.map(p => ({
    Kode: p.code,
    Nama_Produk: p.name,
    Kategori: p.category,
    Tipe: p.isService ? 'Jasa' : 'Fisik',
    Stok: Number(p.stock || 0),
    Min_Stok: Number(p.minStock ?? 15),
    Satuan: p.unit,
    Harga_Modal: Number(p.cost || 0),
    Harga_Jual: Number(p.price || 0)
  }));
  exportSheetToXlsx(rows, 'Produk', 'Gusti-Grafis-Produk');
}

function exportKulakanExcel() {
  const rows = db.kulakan.map(k => ({
    No_Pembelian: k.refNo,
    Tanggal: k.date,
    Produk: k.productName,
    Supplier: k.supplierName,
    Jumlah: Number(k.qty || 0),
    Total: Number(k.total || 0),
    Pembayaran: k.payType,
    Status: k.status
  }));
  exportSheetToXlsx(rows, 'Kulakan', 'Gusti-Grafis-Kulakan');
}

function exportFinanceExcel() {
  const rows = db.finance.map(f => ({
    No_Ref: f.refNo || '',
    Tanggal: f.date,
    Jenis: f.type,
    Arus_Kas: f.flow,
    Metode: f.method || '',
    Keterangan: f.desc,
    Nominal: Number(f.amount || 0)
  }));
  exportSheetToXlsx(rows, 'Keuangan', 'Gusti-Grafis-Keuangan');
}

function renderPaginationControls(containerId, page, totalPages, totalItems, onPageChange) {
  const el = document.getElementById(containerId);
  if (!el) return;
  el.innerHTML = `
    <span class="opacity-70">Halaman ${page} dari ${totalPages} (${totalItems} data)</span>
    <div class="flex gap-1.5">
      <button type="button" ${page <= 1 ? 'disabled' : ''} onclick="(${onPageChange.toString()})(${page - 1})" class="px-2.5 py-1 rounded-lg border font-bold disabled:opacity-40" style="border-color: var(--color-border);">Prev</button>
      <button type="button" ${page >= totalPages ? 'disabled' : ''} onclick="(${onPageChange.toString()})(${page + 1})" class="px-2.5 py-1 rounded-lg border font-bold disabled:opacity-40" style="border-color: var(--color-border);">Next</button>
    </div>
  `;
}

// =========================================================================
// INISIALISASI APLIKASI
// =========================================================================
window.addEventListener('online', () => {
  if (pendingCloudSync) syncToSupabase(false);
  else checkRemoteSnapshotUpdate();
});

window.addEventListener('focus', () => {
  checkRemoteSnapshotUpdate();
});

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    checkRemoteSnapshotUpdate();
  }
});

window.addEventListener('offline', () => {
  updateSyncIndicator('Offline');
});

window.addEventListener('DOMContentLoaded', async () => {
  applyGlobalTheme();
  startLiveClock();
  bindPasswordTypingReveal('login-password', 'toggle-login-pass-btn');
  bindPasswordTypingReveal('setup-password', 'toggle-setup-pass-btn');
  bindPasswordTypingReveal('usr-password', 'toggle-usr-pass-btn');
  bindPasswordTypingReveal('acc-password', 'toggle-acc-pass-btn');
  startAutoRefreshSystem();

  const client = getSupabaseClient();
  if (client && navigator.onLine) {
    try {
      const { data } = await client.auth.getSession();
      if (data?.session?.user) {
        await completeCloudSessionLogin(data.session.user);
        return;
      }
    } catch (e) {}
  }

  const activeUser = getCurrentUser();
  if (activeUser && activeUser.active !== false) {
    enterApplication();
  } else {
    document.getElementById('auth-screen').classList.remove('hidden');
    document.getElementById('app-shell').classList.add('hidden');
    switchAuthMode('login');
  }
});
