import './style.css';
import {
  loadProfile,
  saveProfile,
  loadMeasurements,
  saveMeasurements,
  signInWithEmail,
  signUpWithEmail,
  signOutUser,
  computeProfileCompletion,
  getInitials,
  getPhoneEmailClientId,
  verifyPhoneEmailLogin,
  syncNavUI,
} from './account-store.js';

const profileAvatarIcon = document.getElementById('profileAvatarIcon');
const profileAvatarInitials = document.getElementById('profileAvatarInitials');
const authVerifiedDot = document.getElementById('authVerifiedDot');
const profileHeadingName = document.getElementById('profileHeadingName');
const authStatusBadge = document.getElementById('authStatusBadge');
const profilePhoneSub = document.getElementById('profilePhoneSub');
const completionPercent = document.getElementById('completionPercent');
const completionBar = document.getElementById('completionBar');
const adminQuickBar = document.getElementById('adminQuickBar');

const profileFullName = document.getElementById('profileFullName');
const profilePhone = document.getElementById('profilePhone');

const measurementsForm = document.getElementById('measurementsForm');
const addExtraBtn = document.getElementById('addExtraBtn');
const extraMeasurementsList = document.getElementById('extraMeasurementsList');
const saveStatusText = document.getElementById('saveStatusText');

const authCard = document.getElementById('authCard');
const peSigninBtn = document.getElementById('peSigninBtn');
const fallbackPhoneBtn = document.getElementById('fallbackPhoneBtn');
const phoneAuthFeedback = document.getElementById('phoneAuthFeedback');
const tabSignIn = document.getElementById('tabSignIn');
const tabSignUp = document.getElementById('tabSignUp');
const signUpNameWrap = document.getElementById('signUpNameWrap');
const signUpPhoneWrap = document.getElementById('signUpPhoneWrap');
const authForm = document.getElementById('authForm');
const authSubmitBtn = document.getElementById('authSubmitBtn');
const authFeedback = document.getElementById('authFeedback');
const signOutBtn = document.getElementById('signOutBtn');

let authMode = 'signin';
let phoneWidgetLoaded = false;

const CORE_MEASUREMENT_KEYS = [
  'bust_chest',
  'natural_waist',
  'full_hip',
  'shoulder_width',
  'armhole',
  'sleeve_length',
  'sleeve_opening',
  'bottom_length',
  'waist_belt',
  'ankle_opening',
];

let currentProfile = null;
let currentMeasurements = null;

/* ────────────────────────────────────────
   UI RENDERING
──────────────────────────────────────── */
function updateAvatarAndHeader(profile, measurements) {
  const name = (profile.full_name || '').trim();
  const initials = getInitials(name);

  if (initials) {
    profileAvatarIcon.classList.add('hidden');
    profileAvatarInitials.textContent = initials;
    profileAvatarInitials.classList.remove('hidden');
    profileHeadingName.textContent = name;
  } else {
    profileAvatarIcon.classList.remove('hidden');
    profileAvatarInitials.classList.add('hidden');
    profileHeadingName.textContent = profile.authenticated
      ? (profile.role === 'admin' ? 'Admin Account' : 'Verified Member')
      : 'Complete Your Profile';
  }

  syncNavUI(profile);

  const isAdmin = Boolean(profile.authenticated && profile.role === 'admin');
  adminQuickBar?.classList.toggle('hidden', !isAdmin);

  if (profile.authenticated) {
    authCard?.classList.add('hidden');
    signOutBtn?.classList.remove('hidden');
    authVerifiedDot.classList.remove('hidden');
    authStatusBadge.textContent = isAdmin ? 'Verified Admin' : 'Verified Member';
    authStatusBadge.classList.remove('bg-gold/20', 'text-crimson');
    authStatusBadge.classList.add('bg-leaf-green/15', 'text-leaf-green');
  } else {
    authCard?.classList.remove('hidden');
    signOutBtn?.classList.add('hidden');
    authVerifiedDot.classList.add('hidden');
    authStatusBadge.textContent = 'Profile Setup';
    authStatusBadge.classList.add('bg-gold/20', 'text-crimson');
    authStatusBadge.classList.remove('bg-leaf-green/15', 'text-leaf-green');
  }

  if (profile.phone) {
    profilePhoneSub.textContent = `WhatsApp: ${profile.phone}`;
  } else if (profile.email) {
    profilePhoneSub.textContent = `Signed in as ${profile.email}`;
  } else {
    profilePhoneSub.textContent = 'Add your name and tailoring measurements for a perfect fit.';
  }

  const pct = computeProfileCompletion(profile, measurements);
  completionPercent.textContent = `${pct}%`;
  completionBar.style.width = `${pct}%`;
}

function escAttr(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function createExtraRow(item = { label: '', value: '' }) {
  const row = document.createElement('div');
  row.className = 'extra-row grid grid-cols-1 sm:grid-cols-[1fr_140px_auto] gap-2.5 items-center bg-off-white/70 p-3 rounded-xl border border-crimson/15';
  row.innerHTML = `
    <input type="text" class="extra-label px-3.5 py-2 rounded-lg border border-gray-300 bg-white text-sm focus:outline-none focus:border-crimson"
           placeholder="Measurement name (e.g. Kurta Length)" value="${escAttr(item.label)}">
    <div class="relative">
      <input type="number" step="0.25" min="0" class="extra-value w-full px-3.5 py-2 pr-10 rounded-lg border border-gray-300 bg-white text-sm focus:outline-none focus:border-crimson"
             placeholder="Value" value="${escAttr(item.value)}">
      <span class="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-gray-400">in</span>
    </div>
    <button type="button" class="remove-extra px-3 py-2 rounded-lg text-xs font-semibold text-red-600 hover:bg-red-50 border border-red-200 cursor-pointer bg-white">
      Remove
    </button>
  `;

  row.querySelector('.remove-extra').addEventListener('click', () => {
    row.remove();
  });

  return row;
}

function collectFormValues() {
  const profile = {
    ...currentProfile,
    full_name: profileFullName.value.trim(),
    phone: profilePhone.value.trim(),
  };

  const measurements = { ...currentMeasurements };
  CORE_MEASUREMENT_KEYS.forEach((key) => {
    const input = document.getElementById(`m_${key}`);
    measurements[key] = input ? input.value.trim() : '';
  });

  measurements.notes = document.getElementById('m_notes').value.trim();
  measurements.extra_measurements = Array.from(
    extraMeasurementsList.querySelectorAll('.extra-row')
  ).map((row) => ({
    label: row.querySelector('.extra-label').value.trim(),
    value: row.querySelector('.extra-value').value.trim(),
    unit: 'in',
  }));

  return { profile, measurements };
}

/* ────────────────────────────────────────
   INIT & EVENTS
──────────────────────────────────────── */
function showPhoneStatus(message, isError = false) {
  if (!phoneAuthFeedback) return;
  phoneAuthFeedback.textContent = message;
  phoneAuthFeedback.classList.remove('hidden', 'text-red-600', 'text-leaf-green', 'text-gray-600');
  phoneAuthFeedback.classList.add(isError ? 'text-red-600' : 'text-leaf-green', 'font-semibold');
}

window.phoneEmailListener = async function (userObj) {
  const userJsonUrl = userObj?.user_json_url;
  if (!userJsonUrl) {
    showPhoneStatus('Verification did not return a valid token. Please try again.', true);
    return;
  }

  showPhoneStatus('Verifying your WhatsApp number securely...');
  try {
    await verifyPhoneEmailLogin(userJsonUrl);
    await initAccountPage();
  } catch (err) {
    showPhoneStatus(err.message || 'Could not reach backend server (`npm run server`).', true);
  }
};

async function initPhoneEmailWidget() {
  if (phoneWidgetLoaded || !peSigninBtn) return;
  const clientId = await getPhoneEmailClientId();
  if (clientId) {
    phoneWidgetLoaded = true;
    peSigninBtn.setAttribute('data-client-id', clientId);
    const script = document.createElement('script');
    script.src = 'https://www.phone.email/sign_in_button_v1.js';
    script.async = true;
    document.body.appendChild(script);
  } else if (fallbackPhoneBtn) {
    fallbackPhoneBtn.classList.remove('hidden');
    fallbackPhoneBtn.classList.add('inline-flex');
    fallbackPhoneBtn.addEventListener('click', () => {
      showPhoneStatus('Start the backend server (`npm run server`) with PHONE_EMAIL_CLIENT_ID set in .env.', true);
    });
  }
}

async function initAccountPage() {
  currentProfile = await loadProfile();
  currentMeasurements = await loadMeasurements(currentProfile.phone);

  profileFullName.value = currentProfile.full_name || '';
  profilePhone.value = currentProfile.phone || '';

  CORE_MEASUREMENT_KEYS.forEach((key) => {
    const input = document.getElementById(`m_${key}`);
    if (input) input.value = currentMeasurements[key] || '';
  });

  document.getElementById('m_notes').value = currentMeasurements.notes || '';

  extraMeasurementsList.innerHTML = '';
  (currentMeasurements.extra_measurements || []).forEach((item) => {
    extraMeasurementsList.appendChild(createExtraRow(item));
  });

  if (currentMeasurements.updated_at) {
    const date = new Date(currentMeasurements.updated_at);
    saveStatusText.textContent = `Last saved: ${date.toLocaleString()}`;
  }

  updateAvatarAndHeader(currentProfile, currentMeasurements);

  if (!currentProfile.authenticated) {
    await initPhoneEmailWidget();
  }
}

profileFullName.addEventListener('input', () => {
  const { profile, measurements } = collectFormValues();
  updateAvatarAndHeader(profile, measurements);
});

profilePhone.addEventListener('input', () => {
  const { profile, measurements } = collectFormValues();
  updateAvatarAndHeader(profile, measurements);
});

addExtraBtn.addEventListener('click', () => {
  const row = createExtraRow();
  extraMeasurementsList.appendChild(row);
  row.querySelector('.extra-label').focus();
});

measurementsForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const { profile, measurements } = collectFormValues();

  saveStatusText.textContent = 'Saving...';
  try {
    currentProfile = await saveProfile(profile);
    currentMeasurements = await saveMeasurements(measurements, currentProfile.phone);
    updateAvatarAndHeader(currentProfile, currentMeasurements);

    saveStatusText.textContent = 'Saved! Your profile & measurements are updated.';
    saveStatusText.classList.remove('text-red-600');
    saveStatusText.classList.add('text-leaf-green', 'font-semibold');
    setTimeout(() => {
      saveStatusText.classList.remove('text-leaf-green', 'font-semibold');
    }, 2500);
  } catch (err) {
    saveStatusText.textContent = `Saved locally, but Supabase sync failed: ${err.message}`;
    saveStatusText.classList.add('text-red-600');
  }
});

function setAuthMode(mode) {
  authMode = mode;
  const isSignUp = mode === 'signup';
  signUpNameWrap?.classList.toggle('hidden', !isSignUp);
  signUpPhoneWrap?.classList.toggle('hidden', !isSignUp);
  authSubmitBtn.textContent = isSignUp ? 'Create Account' : 'Sign In';

  tabSignIn.classList.toggle('bg-crimson', !isSignUp);
  tabSignIn.classList.toggle('text-white', !isSignUp);
  tabSignIn.classList.toggle('bg-transparent', isSignUp);
  tabSignIn.classList.toggle('text-crimson', isSignUp);

  tabSignUp.classList.toggle('bg-crimson', isSignUp);
  tabSignUp.classList.toggle('text-white', isSignUp);
  tabSignUp.classList.toggle('bg-transparent', !isSignUp);
  tabSignUp.classList.toggle('text-crimson', !isSignUp);

  authFeedback.textContent = '';
}

tabSignIn?.addEventListener('click', () => setAuthMode('signin'));
tabSignUp?.addEventListener('click', () => setAuthMode('signup'));

authForm?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = document.getElementById('authEmail').value.trim();
  const password = document.getElementById('authPassword').value;
  const fullName = document.getElementById('authFullName').value.trim();
  const phone = document.getElementById('authPhone').value.trim();

  authFeedback.textContent = authMode === 'signup' ? 'Creating account...' : 'Signing in...';
  authFeedback.className = 'text-xs text-gray-500';

  try {
    if (authMode === 'signup') {
      const res = await signUpWithEmail(email, password, fullName, phone);
      if (res?.session) {
        await initAccountPage();
      } else {
        authFeedback.textContent = 'Account created! Check your email to confirm, then sign in.';
        authFeedback.className = 'text-xs text-leaf-green font-semibold';
      }
    } else {
      await signInWithEmail(email, password);
      await initAccountPage();
    }
  } catch (err) {
    authFeedback.textContent = err.message || 'Authentication failed.';
    authFeedback.className = 'text-xs text-red-600';
  }
});

signOutBtn?.addEventListener('click', async () => {
  await signOutUser();
  window.location.reload();
});

initAccountPage();
