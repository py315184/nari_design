const jwt = require('jsonwebtoken');
const {
  normalizeDigits,
  getAdminPhoneSet,
  isValidPhoneEmailUrl,
  buildCookieHeader,
} = require('../_lib/auth');

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const secret = process.env.JWT_SECRET;
    if (!secret) {
      return res.status(500).json({ error: 'Server JWT_SECRET is not configured.' });
    }

    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const userJsonUrl = body.user_json_url;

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
    const isAdmin =
      adminSet.has(normalizeDigits(fullPhone)) || adminSet.has(normalizeDigits(phoneNumber));

    const userPayload = {
      countryCode,
      phoneNumber,
      fullPhone,
      firstName: String(data.user_first_name || '').trim(),
      lastName: String(data.user_last_name || '').trim(),
      role: isAdmin ? 'admin' : 'customer',
    };

    const token = jwt.sign(userPayload, secret, { expiresIn: '7d' });
    res.setHeader('Set-Cookie', buildCookieHeader(token, 7 * 24 * 60 * 60, req));

    return res.status(200).json({
      success: true,
      user: userPayload,
      token,
    });
  } catch (err) {
    console.error('Phone login error:', err.message);
    return res.status(500).json({ error: 'Server error during phone verification.' });
  }
};
