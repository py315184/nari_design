const { verifyRequestAuth } = require('./_lib/auth');

module.exports = function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const auth = verifyRequestAuth(req);
  if (auth.error) return res.status(auth.status).json({ error: auth.error });
  if (auth.user.role !== 'admin') return res.status(403).json({ error: 'Admin access required.' });

  return res.status(501).json({
    error: 'Direct disk upload is unavailable on serverless hosting. Sign in with a Supabase Admin account to upload to Supabase Storage (work-gallery bucket).',
  });
};
