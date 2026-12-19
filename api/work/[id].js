const fs = require('fs');
const path = require('path');
const { verifyRequestAuth } = require('../_lib/auth');

const WORK_DATA_PATH = path.join(process.cwd(), 'data', 'work-gallery.json');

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

module.exports = function handler(req, res) {
  if (req.method !== 'PUT' && req.method !== 'DELETE') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const auth = verifyRequestAuth(req);
  if (auth.error) return res.status(auth.status).json({ error: auth.error });
  if (auth.user.role !== 'admin') return res.status(403).json({ error: 'Admin access required.' });

  const id = Number(req.query.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'Invalid design ID.' });
  }
  const items = readWorkGallery();

  if (req.method === 'PUT') {
    const index = items.findIndex((item) => Number(item.id) === id);
    if (index === -1) return res.status(404).json({ error: 'Design not found.' });

    let body;
    try {
      body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    } catch {
      return res.status(400).json({ error: 'Invalid JSON body.' });
    }

    const updated = { ...items[index] };
    if (body.title !== undefined) {
      const title = String(body.title).trim();
      if (!title || title.length > 120) {
        return res.status(400).json({ error: 'Title is required (max 120 characters).' });
      }
      updated.title = title;
    }
    if (body.image !== undefined) {
      const image = String(body.image).trim();
      if (!isSafeImageUrl(image)) {
        return res.status(400).json({ error: 'A valid http(s) or relative image URL is required.' });
      }
      updated.image = image;
    }
    if (body.description !== undefined) {
      const description = String(body.description).trim();
      if (description.length > 500) {
        return res.status(400).json({ error: 'Description must be 500 characters or fewer.' });
      }
      updated.description = description;
    }
    if (body.sort_order !== undefined) {
      const sortOrder = Number(body.sort_order);
      if (!Number.isInteger(sortOrder)) {
        return res.status(400).json({ error: 'sort_order must be an integer.' });
      }
      updated.sort_order = sortOrder;
    }

    items[index] = updated;

    try {
      const sorted = sortWorkGallery(items);
      fs.writeFileSync(WORK_DATA_PATH, JSON.stringify(sorted, null, 2) + '\n', 'utf8');
      return res.status(200).json({ item: updated, items: sorted });
    } catch {
      return res.status(501).json({
        error: 'File storage is read-only on serverless hosting. Connect Supabase for live Admin edits.',
      });
    }
  }

  const filtered = items.filter((item) => Number(item.id) !== id);
  if (filtered.length === items.length) {
    return res.status(404).json({ error: 'Design not found.' });
  }

  try {
    const sorted = sortWorkGallery(filtered);
    fs.writeFileSync(WORK_DATA_PATH, JSON.stringify(sorted, null, 2) + '\n', 'utf8');
    return res.status(200).json({ success: true, items: sorted });
  } catch {
    return res.status(501).json({
      error: 'File storage is read-only on serverless hosting. Connect Supabase for live Admin edits.',
    });
  }
};
