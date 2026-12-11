const mongoose = require('mongoose');
const { verifyToken } = require('../utils/token');
const User = require('../models/User');
const { getIsConnected } = require('../config/db');
const devStore = require('../utils/devStore');

const unauthorized = (res) => res.status(401).json({
  success: false,
  message: 'Invalid or expired session. Please sign in again.',
});

const unavailable = (res) => res.status(503).json({
  success: false,
  message: 'Authentication service temporarily unavailable.',
});

const requireAuth = async (req, res, next) => {
  const authHeader = req.headers.authorization;

  if (typeof authHeader !== 'string') {
    return unauthorized(res);
  }

  const match = authHeader.match(/^Bearer ([^\s]+)$/i);

  if (!match) {
    return unauthorized(res);
  }

  const decoded = verifyToken(match[1]);

  if (!decoded ||
      typeof decoded.userId !== 'string' ||
      !decoded.userId) {
    return unauthorized(res);
  }

  const userId = decoded.userId;

  const allowDevStore =
    process.env.NODE_ENV === 'development' ||
    process.env.NODE_ENV === 'test';

  let user;

  if (getIsConnected()) {
    if (!mongoose.Types.ObjectId.isValid(userId)) {
      return unauthorized(res);
    }

    try {
      user = await User.findById(userId);
    } catch (error) {
      console.warn(
        '[AuthMiddleware] Database lookup failed:',
        error.name
      );

      return unavailable(res);
    }
  } else {
    if (!allowDevStore) {
      return unavailable(res);
    }

    user = devStore.users.get(userId);
  }

  if (!user ||
      String(user._id || user.id) !== userId) {
    return unauthorized(res);
  }

  req.user = user;

  return next();
};

module.exports = { requireAuth };
