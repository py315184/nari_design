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

module.exports = function handler(req, res) {
  if (req.method !== 'PUT' && req.method !== 'DELETE') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const auth = verifyRequestAuth(req);
  if (auth.error) return res.status(auth.status).json({ error: auth.error });
  if (auth.user.role !== 'admin') return res.status(403).json({ error: 'Admin access required.' });

  const id = Number(req.query.id);
  const items = readWorkGallery();

  if (req.method === 'PUT') {
    const index = items.findIndex((item) => Number(item.id) === id);
    if (index === -1) return res.status(404).json({ error: 'Design not found.' });

    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const { title, image, description } = body;
    items[index] = {
      ...items[index],
      title: title !== undefined ? String(title).trim() : items[index].title,
      image: image !== undefined ? String(image).trim() : items[index].image,
      description: description !== undefined ? String(description).trim() : items[index].description || '',
    };

    try {
      fs.writeFileSync(WORK_DATA_PATH, JSON.stringify(items, null, 2) + '\n', 'utf8');
      return res.status(200).json({ item: items[index], items });
    } catch {
      return res.status(501).json({
        error: 'File storage is read-only on serverless hosting. Connect a database for live Admin edits.',
      });
    }
  }

  const filtered = items.filter((item) => Number(item.id) !== id);
  if (filtered.length === items.length) {
    return res.status(404).json({ error: 'Design not found.' });
  }

  try {
    fs.writeFileSync(WORK_DATA_PATH, JSON.stringify(filtered, null, 2) + '\n', 'utf8');
    return res.status(200).json({ success: true, items: filtered });
  } catch {
    return res.status(501).json({
      error: 'File storage is read-only on serverless hosting. Connect a database for live Admin edits.',
    });
  }
};
