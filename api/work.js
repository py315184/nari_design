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

module.exports = function handler(req, res) {
  if (req.method === 'GET') {
    return res.status(200).json({ items: readWorkGallery() });
  }

  if (req.method === 'POST') {
    const auth = verifyRequestAuth(req);
    if (auth.error) return res.status(auth.status).json({ error: auth.error });
    if (auth.user.role !== 'admin') return res.status(403).json({ error: 'Admin access required.' });

    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const { title, image, description = '' } = body;
    if (!title || !image) {
      return res.status(400).json({ error: 'Title and image URL are required.' });
    }

    try {
      const items = readWorkGallery();
      const nextId = items.reduce((max, item) => Math.max(max, Number(item.id) || 0), 0) + 1;
      const newItem = {
        id: nextId,
        title: String(title).trim(),
        image: String(image).trim(),
        description: String(description).trim(),
      };
      items.push(newItem);
      fs.writeFileSync(WORK_DATA_PATH, JSON.stringify(items, null, 2) + '\n', 'utf8');
      return res.status(201).json({ item: newItem, items });
    } catch {
      return res.status(501).json({
        error: 'File storage is read-only on serverless hosting. Connect a database (e.g. Firestore/Supabase) for live Admin edits.',
      });
    }
  }

  return res.status(405).json({ error: 'Method not allowed' });
};
