const fs = require('fs');
const path = require('path');
const { verifyRequestAuth } = require('./_lib/auth');
const {
  getSupabaseAdmin,
  sortWorkGallery,
  isSafeImageUrl,
} = require('./_lib/supabase-admin');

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

module.exports = async function handler(req, res) {
  const supabaseAdmin = getSupabaseAdmin();

  if (req.method === 'GET') {
    if (supabaseAdmin) {
      const { data, error } = await supabaseAdmin
        .from('work_gallery')
        .select('id, title, image, description, sort_order')
        .order('sort_order', { ascending: true })
        .order('id', { ascending: true });

      if (error) {
        return res.status(500).json({ error: `Supabase query failed: ${error.message}` });
      }
      return res.status(200).json({
        items: Array.isArray(data) ? data : [],
        storage: 'supabase-api',
      });
    }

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

    const hasExplicitSort =
      body.sort_order !== undefined &&
      body.sort_order !== null &&
      body.sort_order !== '' &&
      Number.isInteger(Number(body.sort_order));

    if (supabaseAdmin) {
      let sortOrder;
      if (hasExplicitSort) {
        sortOrder = Number(body.sort_order);
      } else {
        const { data: lastRows } = await supabaseAdmin
          .from('work_gallery')
          .select('sort_order')
          .order('sort_order', { ascending: false })
          .limit(1);
        sortOrder = Array.isArray(lastRows) && lastRows.length
          ? (Number(lastRows[0].sort_order) || 0) + 1
          : 0;
      }

      const { data: inserted, error } = await supabaseAdmin
        .from('work_gallery')
        .insert({ title, image, description, sort_order: sortOrder })
        .select('id, title, image, description, sort_order')
        .single();

      if (error) {
        return res.status(500).json({ error: `Supabase insert failed: ${error.message}` });
      }
      return res.status(201).json({ item: inserted, storage: 'supabase-api' });
    }

    try {
      const items = readWorkGallery();
      const nextId = items.reduce((max, item) => Math.max(max, Number(item.id) || 0), 0) + 1;
      const maxSort = items.reduce((max, item) => Math.max(max, Number(item.sort_order) || 0), -1);
      const sortOrder = hasExplicitSort ? Number(body.sort_order) : maxSort + 1;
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
        error: 'File storage is read-only on serverless hosting. Set SUPABASE_SERVICE_ROLE_KEY in Vercel env vars for live Admin edits.',
      });
    }
  }

  return res.status(405).json({ error: 'Method not allowed' });
};
