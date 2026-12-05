import './style.css';

const sidebar = document.getElementById('sidebar');
const overlay = document.getElementById('overlay');
const hamburger = document.getElementById('hamburger');
const sidebarClose = document.getElementById('sidebarClose');

const loginView = document.getElementById('loginView');
const loggedInView = document.getElementById('loggedInView');
const userPhoneDisplay = document.getElementById('userPhoneDisplay');
const userRoleBadge = document.getElementById('userRoleBadge');
const goToAdminBtn = document.getElementById('goToAdminBtn');
const logoutBtn = document.getElementById('logoutBtn');

const peSigninBtn = document.getElementById('peSigninBtn');
const fallbackPhoneBtn = document.getElementById('fallbackPhoneBtn');
const authStatus = document.getElementById('authStatus');

/* ────────────────────────────────────────
   SIDEBAR TOGGLE (matches main.js)
──────────────────────────────────────── */
function openSidebar() {
  sidebar.classList.add('open', 'translate-x-0');
  sidebar.classList.remove('-translate-x-full');
  overlay.classList.remove('opacity-0', 'pointer-events-none');
  overlay.classList.add('opacity-100');
  hamburger.classList.add('open');
  hamburger.setAttribute('aria-expanded', 'true');
  document.body.style.overflow = 'hidden';
}

function closeSidebar() {
  sidebar.classList.remove('open', 'translate-x-0');
  sidebar.classList.add('-translate-x-full');
  overlay.classList.add('opacity-0', 'pointer-events-none');
  overlay.classList.remove('opacity-100');
  hamburger.classList.remove('open');
  hamburger.setAttribute('aria-expanded', 'false');
  document.body.style.overflow = '';
}

hamburger?.addEventListener('click', () =>
  sidebar.classList.contains('open') ? closeSidebar() : openSidebar()
);
sidebarClose?.addEventListener('click', closeSidebar);
overlay?.addEventListener('click', closeSidebar);

/* ────────────────────────────────────────
   STATUS HELPER
──────────────────────────────────────── */
function showStatus(message, type = 'info') {
  authStatus.textContent = message;
  authStatus.classList.remove('hidden', 'bg-red-50', 'text-red-700', 'border-red-200', 'bg-amber-50', 'text-amber-800', 'border-amber-200', 'bg-green-50', 'text-green-800', 'border-green-200', 'border');

  if (type === 'error') {
    authStatus.classList.add('bg-red-50', 'text-red-700', 'border', 'border-red-200');
  } else if (type === 'warn') {
    authStatus.classList.add('bg-amber-50', 'text-amber-800', 'border', 'border-amber-200');
  } else {
    authStatus.classList.add('bg-green-50', 'text-green-800', 'border', 'border-green-200');
  }
}

function renderLoggedIn(user) {
  loginView.classList.add('hidden');
  loggedInView.classList.remove('hidden');

  userPhoneDisplay.textContent = user.fullPhone || 'Verified User';
  userRoleBadge.classList.remove('bg-gold/20', 'text-crimson', 'bg-gray-100', 'text-gray-600');

  if (user.role === 'admin') {
    userRoleBadge.textContent = 'Admin Account';
    userRoleBadge.classList.add('bg-gold/20', 'text-crimson');
    goToAdminBtn.classList.remove('hidden');
    goToAdminBtn.classList.add('inline-block');
  } else {
    userRoleBadge.textContent = 'Customer Account';
    userRoleBadge.classList.add('bg-gray-100', 'text-gray-600');
    goToAdminBtn.classList.add('hidden');
  }
}

/* ────────────────────────────────────────
   PHONE.EMAIL CALLBACK LISTENER
──────────────────────────────────────── */
window.phoneEmailListener = async function (userObj) {
  const userJsonUrl = userObj?.user_json_url;
  if (!userJsonUrl) {
    showStatus('Verification did not return a valid token. Please try again.', 'error');
    return;
  }

  showStatus('Verifying your WhatsApp number securely...', 'info');

  try {
    const res = await fetch('/api/auth/phone-login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user_json_url: userJsonUrl }),
    });

    const data = await res.json();
    if (!res.ok || !data.success) {
      showStatus(data.error || 'Login failed. Please try again.', 'error');
      return;
    }

    renderLoggedIn(data.user);
  } catch {
    showStatus('Could not reach the backend server. Make sure `node server.js` is running.', 'error');
  }
};

/* ────────────────────────────────────────
   INIT AUTH & WIDGET
──────────────────────────────────────── */
async function initLoginPage() {
  // 1. Check existing session
  try {
    const meRes = await fetch('/api/auth/me');
    if (meRes.ok) {
      const meData = await meRes.json();
      if (meData.authenticated && meData.user) {
        renderLoggedIn(meData.user);
        return;
      }
    }
  } catch {
    // Backend may not be running yet; continue to config check
  }

  // 2. Load Phone.Email Client ID from backend /api/config
  let clientId = import.meta.env.VITE_PHONE_EMAIL_CLIENT_ID || '';
  try {
    const cfgRes = await fetch('/api/config');
    if (cfgRes.ok) {
      const cfg = await cfgRes.json();
      if (cfg.phoneEmailClientId) {
        clientId = cfg.phoneEmailClientId;
      }
    }
  } catch {
    showStatus('Backend server is not running. Start it with `npm run server` to enable login.', 'warn');
  }

  if (clientId) {
    peSigninBtn.setAttribute('data-client-id', clientId);
    const script = document.createElement('script');
    script.src = 'https://www.phone.email/sign_in_with_phone.js';
    script.async = true;
    document.body.appendChild(script);
  } else {
    fallbackPhoneBtn.classList.remove('hidden');
    fallbackPhoneBtn.classList.add('inline-flex');
    fallbackPhoneBtn.addEventListener('click', () => {
      showStatus(
        'Phone.Email Client ID is not configured yet. Add PHONE_EMAIL_CLIENT_ID to your .env file and restart the server.',
        'warn'
      );
    });
  }
}

logoutBtn?.addEventListener('click', async () => {
  await fetch('/api/auth/logout', { method: 'POST' });
  window.location.reload();
});

initLoginPage();
