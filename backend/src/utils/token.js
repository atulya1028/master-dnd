const jwt = require('jsonwebtoken');
const { createHash } = require('node:crypto');

const JWT_SECRET = process.env.JWT_SECRET;
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '30d';

const rejectedSecretHash = 'ec12f1a0071d3c03f9abf0a1d36237d67ac49c021da62ed856e88101b3bb3e7e';

if (
  !JWT_SECRET ||
  Buffer.byteLength(JWT_SECRET) < 32 ||
  createHash('sha256')
    .update(JWT_SECRET)
    .digest('hex') === rejectedSecretHash
) {
  throw new Error('Secure JWT_SECRET configuration required');
}

const generateToken = (payload) => {
  return jwt.sign(payload, JWT_SECRET, {
    algorithm: 'HS256',
    expiresIn: JWT_EXPIRES_IN,
  });
};

const verifyToken = (token) => {
  try {
    const decoded = jwt.verify(token, JWT_SECRET, {
      algorithms: ['HS256'],
    });

    if (
      typeof decoded !== 'object' ||
      decoded === null ||
      !Number.isFinite(decoded.exp)
    ) {
      return null;
    }

    return decoded;
  } catch (_) {
    return null;
  }
};

module.exports = {
  generateToken,
  verifyToken,
  JWT_SECRET,
};
