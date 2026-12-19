import './style.css';
import {
  getBackendAuthUser,
  getPhoneEmailClientId,
  loadProfile,
  signOutUser,
  syncNavUI,
  verifyPhoneEmailLogin,
} from './account-store.js';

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

  userPhoneDisplay.textContent = user.fullPhone || user.phone || user.email || 'Verified User';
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
    const data = await verifyPhoneEmailLogin(userJsonUrl);
    const profile = await loadProfile();
    syncNavUI(profile);
    renderLoggedIn(data.user);
  } catch (err) {
    showStatus(err.message || 'Could not reach the backend server. Make sure `npm run server` is running.', 'error');
  }
};

/* ────────────────────────────────────────
   INIT AUTH & WIDGET
──────────────────────────────────────── */
async function initLoginPage() {
  const [backendUser, profile] = await Promise.all([
    getBackendAuthUser(),
    loadProfile(),
  ]);
  syncNavUI(profile);

  if (backendUser) {
    renderLoggedIn(backendUser);
    return;
  }
  if (profile.authenticated) {
    renderLoggedIn(profile);
    return;
  }

  const clientId = await getPhoneEmailClientId();
  if (clientId) {
    peSigninBtn.setAttribute('data-client-id', clientId);
    const script = document.createElement('script');
    script.src = 'https://www.phone.email/sign_in_button_v1.js';
    script.async = true;
    document.body.appendChild(script);
  } else {
    showStatus('Backend server is not running or PHONE_EMAIL_CLIENT_ID is missing. Start it with `npm run server`.', 'warn');
    fallbackPhoneBtn.classList.remove('hidden');
    fallbackPhoneBtn.classList.add('inline-flex');
    fallbackPhoneBtn.addEventListener('click', () => {
      showStatus(
        'Phone.Email Client ID is not configured yet. Add PHONE_EMAIL_CLIENT_ID to your .env file and start the server.',
        'warn'
      );
    });
  }
}

logoutBtn?.addEventListener('click', async () => {
  await signOutUser();
  window.location.reload();
});

initLoginPage();
