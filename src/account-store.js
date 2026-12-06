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
    await supabase.auth.signOut();
  }
  localStorage.removeItem(PROFILE_STORAGE_KEY);
  localStorage.removeItem(MEASUREMENTS_STORAGE_KEY);
}

/**
 * Loads user profile from Supabase `profiles` (for authenticated user) or localStorage.
 */
export async function loadProfile() {
  let saved = { ...DEFAULT_PROFILE };
  try {
    const raw = localStorage.getItem(PROFILE_STORAGE_KEY);
    if (raw) saved = { ...saved, ...JSON.parse(raw) };
  } catch {
    // ignore storage errors
  }

  const user = await getAuthenticatedUser();
  if (!user) {
    return { ...saved, id: null, authenticated: false };
  }

  saved = {
    ...saved,
    id: user.id,
    email: user.email || '',
    full_name: user.user_metadata?.full_name || saved.full_name,
    phone: user.phone || user.user_metadata?.phone || saved.phone,
    authenticated: true,
  };

  const { data, error } = await supabase
    .from('profiles')
    .select('id, full_name, phone, role')
    .eq('id', user.id)
    .maybeSingle();

  if (!error && data) {
    saved = {
      ...saved,
      id: data.id,
      full_name: data.full_name || saved.full_name,
      phone: data.phone || saved.phone,
      role: data.role || 'customer',
    };
    localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(saved));
  }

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
