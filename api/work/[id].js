const fs = require('fs');
const path = require('path');
const { verifyRequestAuth } = require('../_lib/auth');
const {
  getSupabaseAdmin,
  sortWorkGallery,
  isSafeImageUrl,
  cleanupSupabaseObjectIfUnused,
} = require('../_lib/supabase-admin');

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

  const supabaseAdmin = getSupabaseAdmin();

  if (req.method === 'PUT') {
    let body;
    try {
      body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    } catch {
      return res.status(400).json({ error: 'Invalid JSON body.' });
    }

    const patch = {};
    if (body.title !== undefined) {
      const title = String(body.title).trim();
      if (!title || title.length > 120) {
        return res.status(400).json({ error: 'Title is required (max 120 characters).' });
      }
      patch.title = title;
    }
    if (body.image !== undefined) {
      const image = String(body.image).trim();
      if (!isSafeImageUrl(image)) {
        return res.status(400).json({ error: 'A valid http(s) or relative image URL is required.' });
      }
      patch.image = image;
    }
    if (body.description !== undefined) {
      const description = String(body.description).trim();
      if (description.length > 500) {
        return res.status(400).json({ error: 'Description must be 500 characters or fewer.' });
      }
      patch.description = description;
    }
    if (body.sort_order !== undefined) {
      const sortOrder = Number(body.sort_order);
      if (!Number.isInteger(sortOrder)) {
        return res.status(400).json({ error: 'sort_order must be an integer.' });
      }
      patch.sort_order = sortOrder;
    }

    if (supabaseAdmin) {
      const { data: existing, error: findErr } = await supabaseAdmin
        .from('work_gallery')
        .select('id, image')
        .eq('id', id)
        .maybeSingle();

      if (findErr) {
        return res.status(500).json({ error: `Supabase query failed: ${findErr.message}` });
      }
      if (!existing) {
        return res.status(404).json({ error: 'Design not found.' });
      }

      if (Object.keys(patch).length === 0) {
        return res.status(400).json({ error: 'No fields provided to update.' });
      }

      const { data: updated, error: updateErr } = await supabaseAdmin
        .from('work_gallery')
        .update(patch)
        .eq('id', id)
        .select('id, title, image, description, sort_order')
        .single();

      if (updateErr) {
        return res.status(500).json({ error: `Supabase update failed: ${updateErr.message}` });
      }

      if (patch.image && existing.image !== patch.image) {
        await cleanupSupabaseObjectIfUnused(supabaseAdmin, existing.image);
      }

      return res.status(200).json({ item: updated, storage: 'supabase-api' });
    }

    const items = readWorkGallery();
    const index = items.findIndex((item) => Number(item.id) === id);
    if (index === -1) return res.status(404).json({ error: 'Design not found.' });

    const updated = { ...items[index], ...patch };
    items[index] = updated;

    try {
      const sorted = sortWorkGallery(items);
      fs.writeFileSync(WORK_DATA_PATH, JSON.stringify(sorted, null, 2) + '\n', 'utf8');
      return res.status(200).json({ item: updated, items: sorted });
    } catch {
      return res.status(501).json({
        error: 'File storage is read-only on serverless hosting. Set SUPABASE_SERVICE_ROLE_KEY in Vercel env vars for live Admin edits.',
      });
    }
  }

  // DELETE
  if (supabaseAdmin) {
    const { data: existing, error: findErr } = await supabaseAdmin
      .from('work_gallery')
      .select('id, image')
      .eq('id', id)
      .maybeSingle();

    if (findErr) {
      return res.status(500).json({ error: `Supabase query failed: ${findErr.message}` });
    }
    if (!existing) {
      return res.status(404).json({ error: 'Design not found.' });
    }

    const { error: delErr } = await supabaseAdmin
      .from('work_gallery')
      .delete()
      .eq('id', id);

    if (delErr) {
      return res.status(500).json({ error: `Supabase delete failed: ${delErr.message}` });
    }

    await cleanupSupabaseObjectIfUnused(supabaseAdmin, existing.image);
    return res.status(200).json({ success: true, storage: 'supabase-api' });
  }

  const items = readWorkGallery();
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
      error: 'File storage is read-only on serverless hosting. Set SUPABASE_SERVICE_ROLE_KEY in Vercel env vars for live Admin edits.',
    });
  }
};
