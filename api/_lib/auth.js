const jwt = require('jsonwebtoken');

const TOKEN_COOKIE = 'nari_token';

function normalizeDigits(phone) {
  return String(phone || '').replace(/\D/g, '');
}

function getAdminPhoneSet() {
  const raw = process.env.ADMIN_PHONE_NUMBERS || '';
  return new Set(
    raw
      .split(',')
      .map((item) => normalizeDigits(item))
      .filter(Boolean)
  );
}

function isValidPhoneEmailUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return false;
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' && parsed.hostname === 'user.phone.email';
  } catch {
    return false;
  }
}

function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader) return out;
  cookieHeader.split(';').forEach((part) => {
    const idx = part.indexOf('=');
    if (idx === -1) return;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) out[key] = decodeURIComponent(val);
  });
  return out;
}

function extractToken(req) {
  const cookies = req.cookies || parseCookies(req.headers.cookie);
  if (cookies[TOKEN_COOKIE]) return cookies[TOKEN_COOKIE];
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer ')) return auth.slice(7).trim();
  return null;
}

function verifyRequestAuth(req) {
  const secret = process.env.JWT_SECRET;
  if (!secret) return { error: 'Server JWT_SECRET is not configured.', status: 500 };

  const token = extractToken(req);
  if (!token) return { error: 'Authentication required.', status: 401 };

  try {
    const user = jwt.verify(token, secret);
    return { user };
  } catch {
    return { error: 'Invalid or expired session.', status: 401 };
  }
}

function buildCookieHeader(value, maxAgeSeconds, req) {
  const isHttps = req.headers['x-forwarded-proto'] === 'https' || process.env.NODE_ENV === 'production';
  const parts = [
    `${TOKEN_COOKIE}=${encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (isHttps) parts.push('Secure');
  return parts.join('; ');
}

module.exports = {
  TOKEN_COOKIE,
  normalizeDigits,
  getAdminPhoneSet,
  isValidPhoneEmailUrl,
  extractToken,
  verifyRequestAuth,
  buildCookieHeader,
};
