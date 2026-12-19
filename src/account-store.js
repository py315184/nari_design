// ═══════════════════════════════════════════════════════════
//   नारी DESIGNS — Account & Measurements Store
//   Uses Supabase Auth (auth.uid()) + RLS-protected profiles
//   & measurements tables, with localStorage draft/cache.
// ═══════════════════════════════════════════════════════════

import { supabase, isSupabaseConfigured } from './supabase.js';

const PROFILE_STORAGE_KEY = 'nari_user_profile_v1';
const MEASUREMENTS_STORAGE_KEY = 'nari_user_measurements_v1';

export const DEFAULT_PROFILE = {
  id: null,
  email: '',
  full_name: '',
  phone: '',
  role: 'customer',
  authenticated: false,
  authProvider: null,
};

export const DEFAULT_MEASUREMENTS = {
  bust_chest: '',
  natural_waist: '',
  full_hip: '',
  shoulder_width: '',
  armhole: '',
  sleeve_length: '',
  sleeve_opening: '',
  bottom_length: '',
  waist_belt: '',
  ankle_opening: '',
  extra_measurements: [],
  notes: '',
  updated_at: null,
};

export async function getBackendAuthUser() {
  try {
    const res = await fetch('/api/auth/me');
    if (!res.ok) return null;
    const data = await res.json();
    if (data.authenticated && data.user) {
      return data.user;
    }
    return null;
  } catch {
    return null;
  }
}

export async function getPhoneEmailClientId() {
  let clientId = (import.meta.env.VITE_PHONE_EMAIL_CLIENT_ID || '').trim();
  try {
    const res = await fetch('/api/config');
    if (res.ok) {
      const cfg = await res.json();
      if (cfg.phoneEmailClientId) {
        clientId = cfg.phoneEmailClientId;
      }
    }
  } catch {
    // Backend may be offline
  }
  return clientId;
}

export async function verifyPhoneEmailLogin(userJsonUrl) {
  const res = await fetch('/api/auth/phone-login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ user_json_url: userJsonUrl }),
  });
  const data = await res.json();
  if (!res.ok || !data.success) {
    throw new Error(data.error || 'WhatsApp verification failed.');
  }
  return data;
}

export async function getAuthenticatedUser() {
  if (!isSupabaseConfigured) return null;
  try {
    const { data, error } = await supabase.auth.getUser();
    if (error || !data?.user) return null;
    return data.user;
  } catch {
    return null;
  }
}

export async function signInWithEmail(email, password) {
  if (!isSupabaseConfigured) {
    throw new Error('Supabase is not configured in .env.');
  }
  const { data, error } = await supabase.auth.signInWithPassword({
    email: String(email || '').trim(),
    password: String(password || ''),
  });
  if (error) throw error;
  return data.user;
}

export async function signUpWithEmail(email, password, fullName = '', phone = '') {
  if (!isSupabaseConfigured) {
    throw new Error('Supabase is not configured in .env.');
  }
  const { data, error } = await supabase.auth.signUp({
    email: String(email || '').trim(),
    password: String(password || ''),
    options: {
      data: {
        full_name: String(fullName || '').trim(),
        phone: String(phone || '').trim(),
      },
    },
  });
  if (error) throw error;
  return data;
}

export async function signOutUser() {
  if (isSupabaseConfigured) {
    try {
      await supabase.auth.signOut();
    } catch {
      // ignore Supabase signOut errors
    }
  }
  try {
    await fetch('/api/auth/logout', { method: 'POST' });
  } catch {
    // ignore backend offline errors
  }
  localStorage.removeItem(PROFILE_STORAGE_KEY);
  localStorage.removeItem(MEASUREMENTS_STORAGE_KEY);
}

/**
 * Loads user profile from Phone.Email backend session, Supabase `profiles`, and localStorage.
 */
export async function loadProfile() {
  let saved = { ...DEFAULT_PROFILE };
  try {
    const raw = localStorage.getItem(PROFILE_STORAGE_KEY);
    if (raw) saved = { ...saved, ...JSON.parse(raw) };
  } catch {
    // ignore storage errors
  }

  const [backendUser, supabaseUser] = await Promise.all([
    getBackendAuthUser(),
    getAuthenticatedUser(),
  ]);

  if (!backendUser && !supabaseUser) {
    return { ...saved, id: null, role: 'customer', authenticated: false, authProvider: null };
  }

  let supabaseRole = 'customer';

  if (backendUser) {
    const backendName = [backendUser.firstName, backendUser.lastName].filter(Boolean).join(' ').trim();
    saved = {
      ...saved,
      full_name: saved.full_name || backendName,
      phone: saved.phone || backendUser.fullPhone || '',
      role: backendUser.role === 'admin' ? 'admin' : 'customer',
      authenticated: true,
      authProvider: supabaseUser ? 'both' : 'phone',
    };
  }

  if (supabaseUser) {
    saved = {
      ...saved,
      id: supabaseUser.id,
      email: supabaseUser.email || saved.email,
      full_name: supabaseUser.user_metadata?.full_name || saved.full_name,
      phone: supabaseUser.phone || supabaseUser.user_metadata?.phone || saved.phone,
      role: backendUser?.role === 'admin' ? 'admin' : 'customer',
      authenticated: true,
      authProvider: backendUser ? 'both' : 'supabase',
    };

    const { data, error } = await supabase
      .from('profiles')
      .select('id, full_name, phone, role')
      .eq('id', supabaseUser.id)
      .maybeSingle();

    if (!error && data) {
      supabaseRole = data.role === 'admin' ? 'admin' : 'customer';
      saved = {
        ...saved,
        id: data.id,
        full_name: data.full_name || saved.full_name,
        phone: data.phone || saved.phone,
        role: (supabaseRole === 'admin' || backendUser?.role === 'admin') ? 'admin' : 'customer',
      };
    }
  }

  saved.supabaseRole = supabaseRole;

  localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(saved));
  return saved;
}

/**
 * Updates the authenticated user's own profile (never writes `role`).
 */
export async function saveProfile(profile) {
  const clean = {
    ...DEFAULT_PROFILE,
    ...profile,
    full_name: String(profile.full_name || '').trim(),
    phone: String(profile.phone || '').trim(),
  };
  localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(clean));

  const user = await getAuthenticatedUser();
  if (isSupabaseConfigured && user) {
    const { error } = await supabase
      .from('profiles')
      .update({
        full_name: clean.full_name,
        phone: clean.phone,
        updated_at: new Date().toISOString(),
      })
      .eq('id', user.id);

    if (error) {
      throw new Error(error.message);
    }
    clean.id = user.id;
    clean.authenticated = true;
  }

  return clean;
}

/**
 * Loads saved measurements for the authenticated user (or localStorage draft).
 */
export async function loadMeasurements() {
  let local = { ...DEFAULT_MEASUREMENTS };
  try {
    const raw = localStorage.getItem(MEASUREMENTS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      local = {
        ...DEFAULT_MEASUREMENTS,
        ...parsed,
        extra_measurements: Array.isArray(parsed.extra_measurements)
          ? parsed.extra_measurements
          : [],
      };
    }
  } catch {
    // ignore storage errors
  }

  const user = await getAuthenticatedUser();
  if (isSupabaseConfigured && user) {
    const { data, error } = await supabase
      .from('measurements')
      .select('*')
      .eq('user_id', user.id)
      .maybeSingle();

    if (!error && data) {
      const merged = {
        ...DEFAULT_MEASUREMENTS,
        ...data,
        extra_measurements: Array.isArray(data.extra_measurements)
          ? data.extra_measurements
          : [],
      };
      localStorage.setItem(MEASUREMENTS_STORAGE_KEY, JSON.stringify(merged));
      return merged;
    }
  }

  return local;
}

/**
 * Saves measurements for the authenticated user (`user_id = auth.uid()`).
 */
export async function saveMeasurements(measurements) {
  const payload = {
    ...DEFAULT_MEASUREMENTS,
    ...measurements,
    extra_measurements: (measurements.extra_measurements || [])
      .map((item) => ({
        label: String(item.label || '').trim(),
        value: String(item.value || '').trim(),
        unit: 'in',
      }))
      .filter((item) => item.label || item.value),
    notes: String(measurements.notes || '').trim(),
    updated_at: new Date().toISOString(),
  };

  localStorage.setItem(MEASUREMENTS_STORAGE_KEY, JSON.stringify(payload));

  const user = await getAuthenticatedUser();
  if (isSupabaseConfigured && user) {
    const { error } = await supabase.from('measurements').upsert(
      {
        user_id: user.id,
        bust_chest: payload.bust_chest,
        natural_waist: payload.natural_waist,
        full_hip: payload.full_hip,
        shoulder_width: payload.shoulder_width,
        armhole: payload.armhole,
        sleeve_length: payload.sleeve_length,
        sleeve_opening: payload.sleeve_opening,
        bottom_length: payload.bottom_length,
        waist_belt: payload.waist_belt,
        ankle_opening: payload.ankle_opening,
        extra_measurements: payload.extra_measurements,
        notes: payload.notes,
        updated_at: payload.updated_at,
      },
      { onConflict: 'user_id' }
    );

    if (error) {
      throw new Error(error.message);
    }
  }

  return payload;
}

/**
 * Computes profile completion percentage across name + 10 core measurements.
 */
export function computeProfileCompletion(profile, measurements) {
  const coreFields = [
    profile?.full_name,
    measurements?.bust_chest,
    measurements?.natural_waist,
    measurements?.full_hip,
    measurements?.shoulder_width,
    measurements?.armhole,
    measurements?.sleeve_length,
    measurements?.sleeve_opening,
    measurements?.bottom_length,
    measurements?.waist_belt,
    measurements?.ankle_opening,
  ];
  const filled = coreFields.filter((v) => String(v || '').trim() !== '').length;
  return Math.round((filled / coreFields.length) * 100);
}

export function getInitials(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/**
 * Syncs sidebar and mobile topbar account label, initials avatar, and admin link.
 */
export function syncNavUI(profile) {
  const avatar = document.getElementById('sidebarAvatar');
  const label = document.getElementById('sidebarAccountLabel');
  const mobAvatar = document.getElementById('mobileAvatar');
  const mobLabel = document.getElementById('mobileAccountLabel');
  const navAdmin = document.getElementById('nav-admin');
  const mobNavAdmin = document.getElementById('m-nav-admin');

  const name = (profile?.full_name || '').trim();
  const initials = getInitials(name);

  if (initials) {
    const firstName = name.split(/\s+/)[0];
    if (avatar) avatar.textContent = initials;
    if (label) label.textContent = firstName;
    if (mobAvatar) mobAvatar.textContent = initials;
    if (mobLabel) mobLabel.textContent = firstName;
  } else {
    const fallbackLabel = profile?.authenticated
      ? (profile.role === 'admin' ? 'Admin' : 'Account')
      : 'Account';
    if (label) label.textContent = fallbackLabel;
    if (mobLabel) mobLabel.textContent = fallbackLabel;
  }

  const isAdmin = Boolean(profile?.authenticated && profile?.role === 'admin');
  if (navAdmin) navAdmin.classList.toggle('hidden', !isAdmin);
  if (mobNavAdmin) mobNavAdmin.classList.toggle('hidden', !isAdmin);
}
