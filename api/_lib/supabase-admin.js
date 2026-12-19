const { createClient } = require('@supabase/supabase-js');

const GALLERY_BUCKET = 'work-gallery';
const PUBLIC_MARKER = `/storage/v1/object/public/${GALLERY_BUCKET}/`;

function getSupabaseAdminConfig() {
  const rawUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
  const url = rawUrl.replace(/\/rest\/v1\/?$/, '').replace(/\/+$/, '');
  const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  return { url, serviceRoleKey };
}

function isSupabaseAdminConfigured() {
  const { url, serviceRoleKey } = getSupabaseAdminConfig();
  return Boolean(url && serviceRoleKey);
}

let cachedClient = null;
let cachedSignature = '';

function getSupabaseAdmin() {
  const { url, serviceRoleKey } = getSupabaseAdminConfig();
  if (!url || !serviceRoleKey) return null;
  const sig = `${url}|${serviceRoleKey.length}|${serviceRoleKey.slice(-6)}`;
  if (!cachedClient || cachedSignature !== sig) {
    cachedClient = createClient(url, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    cachedSignature = sig;
  }
  return cachedClient;
}

function sortWorkGallery(items) {
  return [...items].sort((a, b) => {
    const orderDiff = (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0);
    if (orderDiff !== 0) return orderDiff;
    return (Number(a.id) || 0) - (Number(b.id) || 0);
  });
}

function isSafeImageUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 1000) return false;
  if (trimmed.startsWith('/')) {
    return !trimmed.startsWith('//') && !trimmed.includes('\\');
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function detectImageExtension(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: 'jpg', mime: 'image/jpeg' };
  }
  if (
    buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 &&
    buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a
  ) {
    return { ext: 'png', mime: 'image/png' };
  }
  const header6 = buf.subarray(0, 6).toString('ascii');
  if (header6 === 'GIF87a' || header6 === 'GIF89a') {
    return { ext: 'gif', mime: 'image/gif' };
  }
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { ext: 'webp', mime: 'image/webp' };
  }
  return null;
}

function getStoragePathFromUrl(publicUrl) {
  const value = String(publicUrl || '');
  const idx = value.indexOf(PUBLIC_MARKER);
  if (idx === -1) return null;
  const rawPath = value.slice(idx + PUBLIC_MARKER.length).split('?')[0];
  if (!rawPath || rawPath.includes('..')) return null;
  try {
    return decodeURIComponent(rawPath);
  } catch {
    return null;
  }
}

async function cleanupSupabaseObjectIfUnused(supabaseAdmin, oldUrl) {
  const objectPath = getStoragePathFromUrl(oldUrl);
  if (!objectPath) return;
  try {
    const { data, error } = await supabaseAdmin
      .from('work_gallery')
      .select('id')
      .eq('image', oldUrl)
      .limit(1);
    if (error || (Array.isArray(data) && data.length > 0)) return;
    await supabaseAdmin.storage.from(GALLERY_BUCKET).remove([objectPath]);
  } catch {
    // Non-fatal cleanup error
  }
}

module.exports = {
  GALLERY_BUCKET,
  isSupabaseAdminConfigured,
  getSupabaseAdmin,
  sortWorkGallery,
  isSafeImageUrl,
  detectImageExtension,
  getStoragePathFromUrl,
  cleanupSupabaseObjectIfUnused,
};
