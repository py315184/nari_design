const fs = require('fs');
const path = require('path');
const { verifyRequestAuth } = require('./_lib/auth');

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
  if (req.method === 'GET') {
    return res.status(200).json({
      items: sortWorkGallery(readWorkGallery()),
      storage: 'readonly-json',
    });
  }

  if (req.method === 'POST') {
    const auth = verifyRequestAuth(req);
    if (auth.error) return res.status(auth.status).json({ error: auth.error });
    if (auth.user.role !== 'admin') return res.status(403).json({ error: 'Admin access required.' });

    let body;
    try {
      body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    } catch {
      return res.status(400).json({ error: 'Invalid JSON body.' });
    }

    const title = String(body.title || '').trim();
    const image = String(body.image || '').trim();
    const description = String(body.description || '').trim();

    if (!title || title.length > 120) {
      return res.status(400).json({ error: 'Title is required (max 120 characters).' });
    }
    if (!isSafeImageUrl(image)) {
      return res.status(400).json({ error: 'A valid http(s) or relative image URL is required.' });
    }
    if (description.length > 500) {
      return res.status(400).json({ error: 'Description must be 500 characters or fewer.' });
    }

    try {
      const items = readWorkGallery();
      const nextId = items.reduce((max, item) => Math.max(max, Number(item.id) || 0), 0) + 1;
      const maxSort = items.reduce((max, item) => Math.max(max, Number(item.sort_order) || 0), -1);
      const sortOrder = Number.isInteger(Number(body.sort_order)) && body.sort_order !== undefined && body.sort_order !== ''
        ? Number(body.sort_order)
        : maxSort + 1;
      const newItem = {
        id: nextId,
        title,
        image,
        description,
        sort_order: sortOrder,
      };
      items.push(newItem);
      const sorted = sortWorkGallery(items);
      fs.writeFileSync(WORK_DATA_PATH, JSON.stringify(sorted, null, 2) + '\n', 'utf8');
      return res.status(201).json({ item: newItem, items: sorted });
    } catch {
      return res.status(501).json({
        error: 'File storage is read-only on serverless hosting. Connect Supabase (work_gallery + work-gallery bucket) for live Admin edits.',
      });
    }
  }

  return res.status(405).json({ error: 'Method not allowed' });
};
