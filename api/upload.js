const crypto = require('crypto');
const { verifyRequestAuth } = require('./_lib/auth');
const {
  GALLERY_BUCKET,
  getSupabaseAdmin,
  detectImageExtension,
} = require('./_lib/supabase-admin');

const MAX_UPLOAD_BYTES = 4 * 1024 * 1024; // Safe under Vercel's 4.5 MB serverless body limit
const ALLOWED_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

function readRawBody(req, maxBytes) {
  if (Buffer.isBuffer(req.body)) {
    if (req.body.length > maxBytes) {
      const err = new Error('PAYLOAD_TOO_LARGE');
      err.status = 413;
      return Promise.reject(err);
    }
    return Promise.resolve(req.body);
  }

  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let settled = false;

    const fail = (status, message) => {
      if (settled) return;
      settled = true;
      const err = new Error(message);
      err.status = status;
      reject(err);
    };

    req.on('data', (chunk) => {
      if (settled) return;
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      total += buf.length;
      if (total > maxBytes) {
        req.destroy();
        fail(413, 'Image is too large for serverless upload (max 4 MB).');
        return;
      }
      chunks.push(buf);
    });

    req.on('end', () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks));
    });

    req.on('error', () => fail(400, 'Failed to read upload stream.'));
  });
}

async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const auth = verifyRequestAuth(req);
  if (auth.error) return res.status(auth.status).json({ error: auth.error });
  if (auth.user.role !== 'admin') return res.status(403).json({ error: 'Admin access required.' });

  const supabaseAdmin = getSupabaseAdmin();
  if (!supabaseAdmin) {
    return res.status(501).json({
      error: 'Missing SUPABASE_SERVICE_ROLE_KEY (or SUPABASE_URL / VITE_SUPABASE_URL) in server environment variables.',
    });
  }

  const contentType = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
  if (contentType && !ALLOWED_MIMES.has(contentType)) {
    return res.status(400).json({ error: 'Please upload a valid JPG, PNG, WebP, or GIF image.' });
  }

  let buffer;
  try {
    buffer = await readRawBody(req, MAX_UPLOAD_BYTES);
  } catch (err) {
    if (err.status === 413) {
      return res.status(413).json({ error: 'Image is too large for serverless upload (max 4 MB).' });
    }
    return res.status(400).json({ error: err.message || 'Invalid upload payload.' });
  }

  if (!buffer || buffer.length === 0) {
    return res.status(400).json({ error: 'No image data received.' });
  }

  const detected = detectImageExtension(buffer);
  if (!detected) {
    return res.status(400).json({ error: 'File content is not a supported image (JPG, PNG, WebP, GIF).' });
  }

  const filename = `${crypto.randomUUID()}.${detected.ext}`;
  const objectPath = `gallery/${filename}`;

  try {
    const { error: uploadError } = await supabaseAdmin.storage
      .from(GALLERY_BUCKET)
      .upload(objectPath, buffer, {
        contentType: detected.mime,
        cacheControl: '3600',
        upsert: false,
      });

    if (uploadError) {
      return res.status(500).json({ error: `Supabase upload failed: ${uploadError.message}` });
    }

    const { data } = supabaseAdmin.storage.from(GALLERY_BUCKET).getPublicUrl(objectPath);
    if (!data?.publicUrl) {
      return res.status(500).json({ error: 'Uploaded to Supabase, but public URL could not be generated.' });
    }

    return res.status(201).json({
      url: data.publicUrl,
      filename,
      size: buffer.length,
      mime: detected.mime,
      storage: 'supabase-api',
    });
  } catch (err) {
    console.error('Serverless upload error:', err.message);
    return res.status(500).json({ error: 'Unexpected error while uploading to Supabase Storage.' });
  }
}

handler.config = {
  api: {
    bodyParser: false,
  },
};

module.exports = handler;
