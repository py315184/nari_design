require('dotenv').config();

const express = require('express');
const cookieParser = require('cookie-parser');
const jwt = require('jsonwebtoken');
const fs = require('fs');
const path = require('path');

const app = express();
app.set('trust proxy', 1);
const PORT = Number(process.env.PORT) || 3001;
const TOKEN_COOKIE = 'nari_token';
const WORK_DATA_PATH = path.join(__dirname, 'data', 'work-gallery.json');

app.use(express.json());
app.use(cookieParser());

/* ────────────────────────────────────────
   HELPERS
──────────────────────────────────────── */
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

function extractToken(req) {
  if (req.cookies && req.cookies[TOKEN_COOKIE]) {
    return req.cookies[TOKEN_COOKIE];
  }
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer ')) {
    return auth.slice(7).trim();
  }
  return null;
}

function readWorkGallery() {
  try {
    const raw = fs.readFileSync(WORK_DATA_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeWorkGallery(items) {
  fs.mkdirSync(path.dirname(WORK_DATA_PATH), { recursive: true });
  fs.writeFileSync(WORK_DATA_PATH, JSON.stringify(items, null, 2) + '\n', 'utf8');
}

/* ────────────────────────────────────────
   AUTH MIDDLEWARE
──────────────────────────────────────── */
function requireAuth(req, res, next) {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    return res.status(500).json({ error: 'Server JWT_SECRET is not configured.' });
  }

  const token = extractToken(req);
  if (!token) {
    return res.status(401).json({ error: 'Authentication required.' });
  }

  try {
    req.user = jwt.verify(token, secret);
    return next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired session.' });
  }
}

function requireAdmin(req, res, next) {
  return requireAuth(req, res, () => {
    if (req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Admin access required.' });
    }
    return next();
  });
}

/* ────────────────────────────────────────
   PUBLIC CONFIG & AUTH ROUTES
──────────────────────────────────────── */
app.get('/api/config', (_req, res) => {
  res.json({
    phoneEmailClientId: (process.env.PHONE_EMAIL_CLIENT_ID || '').trim(),
  });
});

app.post('/api/auth/phone-login', async (req, res) => {
  try {
    const secret = process.env.JWT_SECRET;
    if (!secret) {
      return res.status(500).json({ error: 'Server JWT_SECRET is not configured in .env.' });
    }

    const { user_json_url: userJsonUrl } = req.body || {};
    if (!isValidPhoneEmailUrl(userJsonUrl)) {
      return res.status(400).json({ error: 'Invalid user_json_url.' });
    }

    const response = await fetch(userJsonUrl, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
    });

    if (!response.ok) {
      return res.status(401).json({ error: 'Failed to verify phone token with Phone.Email.' });
    }

    const data = await response.json();
    const countryCode = String(data.user_country_code || '').trim();
    const phoneNumber = String(data.user_phone_number || '').trim();

    if (!phoneNumber) {
      return res.status(401).json({ error: 'Verified phone number missing in Phone.Email response.' });
    }

    const fullPhone = `${countryCode}${phoneNumber}`.startsWith('+')
      ? `${countryCode}${phoneNumber}`
      : `+${normalizeDigits(countryCode)}${normalizeDigits(phoneNumber)}`;

    const adminSet = getAdminPhoneSet();
    const normalizedFull = normalizeDigits(fullPhone);
    const normalizedLocal = normalizeDigits(phoneNumber);
    const isAdmin = adminSet.has(normalizedFull) || adminSet.has(normalizedLocal);

    const userPayload = {
      countryCode,
      phoneNumber,
      fullPhone,
      firstName: String(data.user_first_name || '').trim(),
      lastName: String(data.user_last_name || '').trim(),
      role: isAdmin ? 'admin' : 'customer',
    };

    const token = jwt.sign(userPayload, secret, { expiresIn: '7d' });

    res.cookie(TOKEN_COOKIE, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });

    return res.json({
      success: true,
      user: userPayload,
      token,
    });
  } catch (err) {
    console.error('Phone login error:', err.message);
    return res.status(500).json({ error: 'Server error during phone verification.' });
  }
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  res.json({
    authenticated: true,
    user: {
      fullPhone: req.user.fullPhone,
      firstName: req.user.firstName,
      lastName: req.user.lastName,
      role: req.user.role,
    },
  });
});

app.post('/api/auth/logout', (_req, res) => {
  res.clearCookie(TOKEN_COOKIE, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
  });
  res.json({ success: true });
});

/* ────────────────────────────────────────
   OUR WORK GALLERY API (ADMIN PROTECTED)
──────────────────────────────────────── */
app.get('/api/work', (_req, res) => {
  res.json({ items: readWorkGallery() });
});

app.post('/api/work', requireAdmin, (req, res) => {
  const { title, image, description = '' } = req.body || {};
  if (!title || !image) {
    return res.status(400).json({ error: 'Title and image URL are required.' });
  }

  const items = readWorkGallery();
  const nextId = items.reduce((max, item) => Math.max(max, Number(item.id) || 0), 0) + 1;
  const newItem = {
    id: nextId,
    title: String(title).trim(),
    image: String(image).trim(),
    description: String(description).trim(),
  };

  items.push(newItem);
  writeWorkGallery(items);
  return res.status(201).json({ item: newItem, items });
});

app.put('/api/work/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const items = readWorkGallery();
  const index = items.findIndex((item) => Number(item.id) === id);
  if (index === -1) {
    return res.status(404).json({ error: 'Design not found.' });
  }

  const { title, image, description } = req.body || {};
  items[index] = {
    ...items[index],
    title: title !== undefined ? String(title).trim() : items[index].title,
    image: image !== undefined ? String(image).trim() : items[index].image,
    description: description !== undefined ? String(description).trim() : items[index].description || '',
  };

  writeWorkGallery(items);
  return res.json({ item: items[index], items });
});

app.delete('/api/work/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const items = readWorkGallery();
  const filtered = items.filter((item) => Number(item.id) !== id);
  if (filtered.length === items.length) {
    return res.status(404).json({ error: 'Design not found.' });
  }

  writeWorkGallery(filtered);
  return res.json({ success: true, items: filtered });
});

/* ────────────────────────────────────────
   SERVE PRODUCTION BUILD (IF PRESENT)
──────────────────────────────────────── */
const distDir = path.join(__dirname, 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
}

app.listen(PORT, () => {
  console.log(`Nari Designs backend running on http://localhost:${PORT}`);
});
