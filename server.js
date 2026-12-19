require('dotenv').config();

const express = require('express');
const cookieParser = require('cookie-parser');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const app = express();
app.set('trust proxy', 1);
const PORT = Number(process.env.PORT) || 3001;
const TOKEN_COOKIE = 'nari_token';
const WORK_DATA_PATH = path.join(__dirname, 'data', 'work-gallery.json');
const UPLOADS_DIR = path.join(__dirname, 'public', 'uploads');
const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
const ALLOWED_UPLOAD_MIMES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

app.use(express.json({ limit: '100kb' }));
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

function sortWorkGallery(items) {
  return [...items].sort((a, b) => {
    const orderDiff = (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0);
    if (orderDiff !== 0) return orderDiff;
    return (Number(a.id) || 0) - (Number(b.id) || 0);
  });
}

function writeWorkGallery(items) {
  fs.mkdirSync(path.dirname(WORK_DATA_PATH), { recursive: true });
  fs.writeFileSync(WORK_DATA_PATH, JSON.stringify(items, null, 2) + '\n', 'utf8');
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

function cleanupLocalUpload(imageUrl, remainingItems) {
  if (typeof imageUrl !== 'string' || !imageUrl.startsWith('/uploads/')) return;
  const filename = imageUrl.slice('/uploads/'.length);
  if (!/^[a-f0-9-]+\.(jpg|png|webp|gif)$/i.test(filename)) return;
  const stillReferenced = remainingItems.some((item) => item && item.image === imageUrl);
  if (stillReferenced) return;
  const targetPath = path.join(UPLOADS_DIR, filename);
  try {
    if (fs.existsSync(targetPath)) fs.unlinkSync(targetPath);
  } catch {
    // Non-fatal cleanup error
  }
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
   OUR WORK GALLERY & UPLOADS API (ADMIN PROTECTED)
──────────────────────────────────────── */
app.use(
  '/uploads',
  express.static(UPLOADS_DIR, {
    setHeaders: (res) => {
      res.setHeader('X-Content-Type-Options', 'nosniff');
    },
  })
);

app.post(
  '/api/upload',
  requireAdmin,
  express.raw({ type: ALLOWED_UPLOAD_MIMES, limit: MAX_UPLOAD_BYTES }),
  (req, res) => {
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
      return res.status(400).json({ error: 'Please upload a valid JPG, PNG, WebP, or GIF image.' });
    }
    if (req.body.length > MAX_UPLOAD_BYTES) {
      return res.status(413).json({ error: 'Image is too large (max 8 MB).' });
    }

    const detected = detectImageExtension(req.body);
    if (!detected) {
      return res.status(400).json({ error: 'File content is not a supported image (JPG, PNG, WebP, GIF).' });
    }

    try {
      fs.mkdirSync(UPLOADS_DIR, { recursive: true });
      const filename = `${crypto.randomUUID()}.${detected.ext}`;
      const targetPath = path.join(UPLOADS_DIR, filename);
      fs.writeFileSync(targetPath, req.body);
      return res.status(201).json({
        url: `/uploads/${filename}`,
        filename,
        size: req.body.length,
        mime: detected.mime,
      });
    } catch (err) {
      console.error('Upload error:', err.message);
      return res.status(500).json({ error: 'Failed to save uploaded image on server.' });
    }
  }
);

app.get('/api/work', (_req, res) => {
  res.json({
    items: sortWorkGallery(readWorkGallery()),
    storage: 'local-file',
  });
});

app.post('/api/work', requireAdmin, (req, res) => {
  const { title, image, description = '', sort_order: rawSortOrder } = req.body || {};
  const cleanTitle = String(title || '').trim();
  const cleanImage = String(image || '').trim();
  const cleanDesc = String(description || '').trim();

  if (!cleanTitle || cleanTitle.length > 120) {
    return res.status(400).json({ error: 'Title is required (max 120 characters).' });
  }
  if (!isSafeImageUrl(cleanImage)) {
    return res.status(400).json({ error: 'A valid uploaded image or http(s) URL is required.' });
  }
  if (cleanDesc.length > 500) {
    return res.status(400).json({ error: 'Description must be 500 characters or fewer.' });
  }

  const items = readWorkGallery();
  const nextId = items.reduce((max, item) => Math.max(max, Number(item.id) || 0), 0) + 1;
  const maxSort = items.reduce((max, item) => Math.max(max, Number(item.sort_order) || 0), -1);
  const parsedSort = Number(rawSortOrder);
  const sortOrder =
    rawSortOrder !== undefined && rawSortOrder !== null && rawSortOrder !== '' && Number.isInteger(parsedSort)
      ? parsedSort
      : maxSort + 1;

  const newItem = {
    id: nextId,
    title: cleanTitle,
    image: cleanImage,
    description: cleanDesc,
    sort_order: sortOrder,
  };

  items.push(newItem);
  const sorted = sortWorkGallery(items);
  writeWorkGallery(sorted);
  return res.status(201).json({ item: newItem, items: sorted });
});

app.put('/api/work/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'Invalid design ID.' });
  }

  const items = readWorkGallery();
  const index = items.findIndex((item) => Number(item.id) === id);
  if (index === -1) {
    return res.status(404).json({ error: 'Design not found.' });
  }

  const { title, image, description, sort_order: rawSortOrder } = req.body || {};
  const oldImage = items[index].image;
  const updated = { ...items[index] };

  if (title !== undefined) {
    const cleanTitle = String(title).trim();
    if (!cleanTitle || cleanTitle.length > 120) {
      return res.status(400).json({ error: 'Title is required (max 120 characters).' });
    }
    updated.title = cleanTitle;
  }
  if (image !== undefined) {
    const cleanImage = String(image).trim();
    if (!isSafeImageUrl(cleanImage)) {
      return res.status(400).json({ error: 'A valid uploaded image or http(s) URL is required.' });
    }
    updated.image = cleanImage;
  }
  if (description !== undefined) {
    const cleanDesc = String(description).trim();
    if (cleanDesc.length > 500) {
      return res.status(400).json({ error: 'Description must be 500 characters or fewer.' });
    }
    updated.description = cleanDesc;
  }
  if (rawSortOrder !== undefined) {
    const parsedSort = Number(rawSortOrder);
    if (!Number.isInteger(parsedSort)) {
      return res.status(400).json({ error: 'sort_order must be an integer.' });
    }
    updated.sort_order = parsedSort;
  }

  items[index] = updated;
  const sorted = sortWorkGallery(items);
  writeWorkGallery(sorted);

  if (oldImage !== updated.image) {
    cleanupLocalUpload(oldImage, sorted);
  }
  return res.json({ item: updated, items: sorted });
});

app.delete('/api/work/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'Invalid design ID.' });
  }

  const items = readWorkGallery();
  const target = items.find((item) => Number(item.id) === id);
  if (!target) {
    return res.status(404).json({ error: 'Design not found.' });
  }

  const filtered = sortWorkGallery(items.filter((item) => Number(item.id) !== id));
  writeWorkGallery(filtered);
  cleanupLocalUpload(target.image, filtered);
  return res.json({ success: true, items: filtered });
});

/* ────────────────────────────────────────
   SERVE PRODUCTION BUILD (IF PRESENT)
──────────────────────────────────────── */
const distDir = path.join(__dirname, 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
}

app.use((err, _req, res, next) => {
  if (!err) return next();
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Image is too large (max 8 MB).' });
  }
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid JSON request body.' });
  }
  console.error('Server error:', err.message);
  return res.status(500).json({ error: 'Unexpected server error.' });
});

app.listen(PORT, () => {
  console.log(`Nari Designs backend running on http://localhost:${PORT}`);
});
