const { verifyRequestAuth } = require('../_lib/auth');

module.exports = function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const result = verifyRequestAuth(req);
  if (result.error) {
    return res.status(result.status).json({ error: result.error });
  }

  return res.status(200).json({
    authenticated: true,
    user: {
      fullPhone: result.user.fullPhone,
      firstName: result.user.firstName,
      lastName: result.user.lastName,
      role: result.user.role,
    },
  });
};
