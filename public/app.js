// Server-owned settings. Pages read these instead of hard-coding price/limits.
let appConfig = { demo: false, price: 999, subscription_days: 90, reveal_limit: 75, max_photos: 3 };

async function loadConfig() {
  try {
    appConfig = { ...appConfig, ...(await api('/api/config')) };
  } catch {
    // Keep the defaults if the config call fails.
  }
  return appConfig;
}

async function api(path, options = {}) {
  const config = { credentials: 'same-origin', ...options };
  if (config.body && typeof config.body !== 'string') {
    config.headers = { 'Content-Type': 'application/json', ...(config.headers || {}) };
    config.body = JSON.stringify(config.body);
  }
  const res = await fetch(path, config);
  let json;
  try {
    json = await res.json();
  } catch {
    throw new Error(`Server returned an invalid response (${res.status}).`);
  }
  if (!res.ok || json.success === false) {
    const err = new Error(json.error || `Request failed (${res.status}).`);
    err.code = json.code;
    err.status = res.status;
    throw err;
  }
  return json;
}

function escapeHtml(value) {
  return String(value == null ? '' : value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function initials(name) {
  return String(name || '?')
    .split(/\s+/)
    .slice(0, 2)
    .map((x) => x[0] || '')
    .join('')
    .toUpperCase();
}

function niceDate(value) {
  if (!value) return '—';
  return new Date(value).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

async function requireMe() {
  try {
    const data = await api('/api/auth/me');
    return data.user;
  } catch (err) {
    if (err.status === 401) {
      window.location.replace('/login.html');
      return null;
    }
    throw err;
  }
}

function renderNav(user, active) {
  const mount = document.getElementById('nav');
  if (!mount || !user) return;
  const links = [
    ['dashboard.html', 'Dashboard', 'dashboard'],
    ['search.html', 'Search', 'search'],
    ['profile.html', 'My Profile', 'profile'],
    ['payment.html', 'Subscription', 'payment'],
    ['recent.html', 'Recent Reveals', 'recent']
  ];
  if (user.role === 'admin') links.push(['admin.html', 'Admin', 'admin']);

  mount.innerHTML = `
    <div class="brand"><span class="brand-mark">M</span> Matrimony</div>
    <div class="nav-links">
      ${links.map(([href, label, id]) => `<a href="/${href}" class="${active === id ? 'active' : ''}">${label}</a>`).join('')}
      <button id="logoutBtn" type="button">Log out</button>
    </div>`;

  document.getElementById('logoutBtn').addEventListener('click', async () => {
    await api('/api/auth/logout', { method: 'POST' });
    window.location.replace('/login.html');
  });
}

function toast(message, kind = '') {
  const old = document.getElementById('toast');
  if (old) old.remove();
  const el = document.createElement('div');
  el.id = 'toast';
  el.className = `toast ${kind}`;
  el.textContent = message;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 4200);
}

function showError(message) {
  toast(message, 'error');
}

function entitlementBadge(ent) {
  if (!ent || !ent.active) return `<span class="badge expired">No active plan</span>`;
  return `<span class="badge active">${ent.remaining}/${ent.limit} reveals · ${ent.days_remaining}d left</span>`;
}
