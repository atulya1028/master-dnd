const User = require('../models/User');
const Otp = require('../models/Otp');
const DndProfile = require('../models/DndProfile');
const DndRule = require('../models/DndRule');
const { generateOtp } = require('../utils/otpHelper');
const { sendOtpEmail } = require('../utils/mailer');
const { generateToken } = require('../utils/token');
const { getIsConnected } = require('../config/db');
const devStore = require('../utils/devStore');
const {
  DEFAULT_DURATIONS,
  DEFAULT_CONTACT_CATEGORIES,
  DEFAULT_WHITELIST_OPTIONS,
  serializeUser,
} = require('../utils/serializers');

/**
 * Validates email format
 */
const isValidEmail = (email) => {
  return typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
};

/**
 * POST /api/auth/send-otp
 * Dedicated Email OTP handler
 */
const sendOtpHandler = async (req, res) => {
  try {
    const rawTarget = req.body.email || req.body.identifier || req.body.phone;

    if (!rawTarget || typeof rawTarget !== 'string' || !isValidEmail(rawTarget)) {
      return res.status(400).json({
        success: false,
        message: 'Please provide a valid email address (e.g. name@example.com).',
      });
    }

    const identifier = rawTarget.trim().toLowerCase();

    // Optional email whitelist enforcement
    if (process.env.ALLOWED_EMAILS && process.env.ALLOWED_EMAILS.trim().length > 0) {
      const allowedList = process.env.ALLOWED_EMAILS
        .split(',')
        .map((e) => e.trim().toLowerCase())
        .filter((e) => e.length > 0);
      if (allowedList.length > 0 && !allowedList.includes(identifier)) {
        return res.status(403).json({
          success: false,
          message: 'Access restricted: This email is not authorized to sign in.',
        });
      }
    }

    const isProduction = process.env.NODE_ENV === 'production';
    const reviewerEmail = (process.env.REVIEWER_EMAIL || '').trim().toLowerCase();
    const reviewerOtp = (process.env.REVIEWER_OTP || '').trim();
    const isReviewerAccount = Boolean(reviewerEmail && reviewerOtp && identifier === reviewerEmail);

    // In production, ALWAYS enforce real OTP unless an explicit REVIEWER_EMAIL + REVIEWER_OTP
    // pair is configured in environment variables for Play Store review.
    const useRealOtp = isProduction || process.env.REAL_OTP === 'true' || !process.env.FIXED_DEV_OTP;
    const otpCode = isReviewerAccount
      ? reviewerOtp
      : (useRealOtp ? generateOtp() : process.env.FIXED_DEV_OTP);
    const expiresAt = new Date(Date.now() + (isReviewerAccount ? 30 * 24 * 60 : 5) * 60 * 1000);

    let persisted = null;

    if (getIsConnected()) {
      try {
        const issuedAt = new Date();
        const cutoff = new Date(
          issuedAt.getTime() - 60000
        );

        persisted = await Otp.findOneAndUpdate(
          {
            identifier,
            $or: [
              { issuedAt: { $lte: cutoff } },
              { issuedAt: { $exists: false } }
            ]
          },
          {
            $set: {
              email: identifier,
              otp: otpCode,
              issuedAt,
              expiresAt,
              verified: false,
              attempts: 0
            }
          },
          {
            upsert: true,
            returnDocument: 'after',
            runValidators: true
          }
        );

      } catch (dbErr) {
        if (dbErr.code === 11000) {
          return res.status(429).json({
            success: false,
            message: 'Please wait before requesting another OTP.',
            retryAfterSeconds: 60
          });
        }

        console.warn(
          '[sendOtpHandler] OTP persistence failed:',
          dbErr.name
        );

        return res.status(503).json({
          success: false,
          message: 'Verification service temporarily unavailable.'
        });
      }

    } else if (isProduction) {
      return res.status(503).json({
        success: false,
        message: 'Verification service temporarily unavailable.'
      });
    }

    if (!isProduction) {
      devStore.otps.set(identifier, {
        identifier,
        email: identifier,
        otp: otpCode,
        expiresAt,
        verified: false,
        attempts: 0
      });
    }

    const delivery = await sendOtpEmail(
      identifier,
      otpCode
    ).catch(() => ({
      success: false,
      delivered: false
    }));

    const accepted = Boolean(
      delivery?.success && delivery?.delivered
    );

    const simulated = Boolean(
      !isProduction && delivery?.simulated
    );

    if (!accepted && !simulated) {
      if (persisted) {
        try {
          await Otp.deleteOne({
            _id: persisted._id,
            issuedAt: persisted.issuedAt
          });
        } catch (error) {
          console.warn(
            '[sendOtpHandler] OTP cleanup failed:',
            error.name
          );
        }
      }

      devStore.otps.delete(identifier);

      return res.status(502).json({
        success: false,
        message: 'Unable to send verification email. Please try again.'
      });
    }

    return res.status(200).json({
      success: true,
      message: accepted
        ? 'Verification email submitted successfully.'
        : 'Development OTP generated.',
      identifier,
      email: identifier,
      channel: 'email',
      expiresInSeconds: 300,
      delivered: accepted
    });

  } catch (error) {
    console.error('[sendOtpHandler] Error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to send verification code. Please try again.',
      error: error.message,
    });
  }
};

/**
 * POST /api/auth/verify-otp
 * Dedicated Email OTP verification
 */
const verifyOtpHandler = async (req, res) => {
  try {
    const rawTarget = req.body.email || req.body.identifier || req.body.phone;
    const { otp } = req.body;

    if (!isValidEmail(rawTarget) || !otp) {
      return res.status(400).json({
        success: false,
        message: 'A valid email address and 6-digit OTP code are required.',
      });
    }

    const identifier = rawTarget.trim().toLowerCase();

    // Optional email whitelist enforcement
    if (process.env.ALLOWED_EMAILS && process.env.ALLOWED_EMAILS.trim().length > 0) {
      const allowedList = process.env.ALLOWED_EMAILS
        .split(',')
        .map((e) => e.trim().toLowerCase())
        .filter((e) => e.length > 0);
      if (allowedList.length > 0 && !allowedList.includes(identifier)) {
        return res.status(403).json({
          success: false,
          message: 'Access restricted: This email is not authorized to sign in.',
        });
      }
    }
    const trimmedOtp = otp.toString().trim();
    const reviewerEmail = (process.env.REVIEWER_EMAIL || '').trim().toLowerCase();
    const reviewerOtp = (process.env.REVIEWER_OTP || '').trim();
    const isReviewerMatch = Boolean(
      reviewerEmail && reviewerOtp && identifier === reviewerEmail && trimmedOtp === reviewerOtp
    );

    if (!isReviewerMatch) {
      if (!/^\d{6}$/.test(trimmedOtp)) {
        return res.status(400).json({
          success: false,
          message: 'Enter a valid 6-digit OTP.'
        });
      }

      if (getIsConnected()) {
        const record = await Otp.findOne({
          $or: [{ identifier }, { email: identifier }]
        }).sort({ createdAt: -1 });

        if (!record || record.verified ||
            new Date() >= new Date(record.expiresAt)) {
          return res.status(400).json({
            success: false,
            message: 'OTP expired, already used or unavailable. Request a new code.'
          });
        }

        if (record.attempts >= 5) {
          return res.status(429).json({
            success: false,
            message: 'Too many incorrect attempts. Request a new code.'
          });
        }

        const filter = {
          _id: record._id,
          issuedAt: record.issuedAt || { $exists: false },
          verified: false,
          expiresAt: { $gt: new Date() },
          attempts: { $lt: 5 }
        };

        if (record.otp !== trimmedOtp) {
          const failed = await Otp.findOneAndUpdate(
            { ...filter, otp: { $ne: trimmedOtp } },
            { $inc: { attempts: 1 } },
            { returnDocument: 'after' }
          );

          if (!failed) {
            return res.status(400).json({
              success: false,
              message: 'OTP unavailable. Request a new code.'
            });
          }

          return res.status(400).json({
            success: false,
            message: 'Invalid verification code.',
            attemptsLeft: Math.max(0, 5 - failed.attempts)
          });
        }

        const consumed = await Otp.findOneAndUpdate(
          { ...filter, otp: trimmedOtp },
          { $set: { verified: true } },
          { returnDocument: 'after' }
        );

        if (!consumed) {
          return res.status(400).json({
            success: false,
            message: 'OTP already used or unavailable.'
          });
        }

        devStore.otps.delete(identifier);

      } else {
        if (process.env.NODE_ENV === 'production') {
          return res.status(503).json({
            success: false,
            message: 'Authentication temporarily unavailable.'
          });
        }

        const record = devStore.otps.get(identifier);

        if (!record || record.verified ||
            new Date() >= new Date(record.expiresAt)) {
          return res.status(400).json({
            success: false,
            message: 'OTP expired or unavailable.'
          });
        }

        if (record.attempts >= 5) {
          return res.status(429).json({
            success: false,
            message: 'Too many incorrect attempts.'
          });
        }

        if (record.otp !== trimmedOtp) {
          record.attempts = (record.attempts || 0) + 1;

          return res.status(400).json({
            success: false,
            message: 'Invalid verification code.',
            attemptsLeft: Math.max(0, 5 - record.attempts)
          });
        }

        record.verified = true;
        devStore.otps.delete(identifier);
      }
    }

    // Find or create User by email
    let user = null;
    let isNewUser = false;

    if (getIsConnected()) {
      try {
        user = await User.findOne({ email: identifier });

        if (!user) {
          try {
            const result = await User.db.transaction(async (session) => {
              const existing = await User.findOne({
                email: identifier
              }).session(session);

              if (existing) {
                return { user: existing, isNewUser: false };
              }

              const created = new User({
                phone: '',
                email: identifier,
                name: '',
                avatar: identifier.charAt(0).toUpperCase() || 'A',
                isProfileComplete: false,
                dndEnabled: false,
                hasSeededDefaults: true,
                customDurations: DEFAULT_DURATIONS,
                customContactCategories: DEFAULT_CONTACT_CATEGORIES,
                customWhitelistOptions: DEFAULT_WHITELIST_OPTIONS,
              });

              await created.save({ session });

              const profiles = devStore
                .getDefaultProfiles(created._id)
                .map(({ _id, ...rest }) => rest);

              await DndProfile.insertMany(profiles, {
                session,
                ordered: true
              });

              const rules = devStore
                .getDefaultRules(created._id)
                .map(({ _id, ...rest }) => rest);

              await DndRule.insertMany(rules, {
                session,
                ordered: true
              });

              return { user: created, isNewUser: true };
            });

            user = result.user;
            isNewUser = result.isNewUser;
            user.$session(null);

          } catch (error) {
            if (error.code !== 11000) throw error;

            user = await User.findOne({ email: identifier });

            if (!user) throw error;

            isNewUser = false;
          }
        }

      } catch (dbErr) {
        console.warn(
          '[verifyOtpHandler] Account initialization failed:',
          dbErr.name
        );

        if (process.env.NODE_ENV === 'production') {
          throw dbErr;
        }

        user = null;
      }
    }

    if (!user && process.env.NODE_ENV === 'production') {
      return res.status(503).json({
        success: false,
        message: 'Account database unavailable. Please try again.'
      });
    }

    if (!user) {
      // In-memory fallback
      for (const u of devStore.users.values()) {
        if (u.email === identifier) {
          user = u;
          break;
        }
      }

      if (!user) {
        const id = devStore.genId();
        user = {
          id,
          _id: id,
          phone: '',
          email: identifier,
          name: '',
          avatar: identifier.charAt(0).toUpperCase() || 'A',
          isProfileComplete: false,
          dndEnabled: false,
          hasSeededDefaults: true,
          customDurations: [...DEFAULT_DURATIONS],
          customContactCategories: [...DEFAULT_CONTACT_CATEGORIES],
          customWhitelistOptions: [...DEFAULT_WHITELIST_OPTIONS],
          totalAppUsageMinutes: 0,
          emergencyContacts: [],
        };
        isNewUser = true;

        const defP = devStore.getDefaultProfiles(id);
        for (const p of defP) {
          devStore.profiles.set(p._id, p);
        }
        const defR = devStore.getDefaultRules(id);
        for (const r of defR) {
          devStore.rules.set(r._id, r);
        }
      }
    }

    // Mirror user in memory store for zero-latency subsequent operations
    const strUserId = (user._id || user.id).toString();
    devStore.users.set(strUserId, user);
    devStore.users.set(identifier, user);

    const token = generateToken({
      userId: user._id.toString(),
      email: user.email,
    });

    return res.status(200).json({
      success: true,
      message: isNewUser ? 'Account created successfully' : 'Login successful',
      token,
      isNewUser,
      isProfileComplete: Boolean(user.isProfileComplete),
      user: serializeUser(user),
    });
  } catch (error) {
    console.error('[verifyOtpHandler] Error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to verify OTP code.',
      error: error.message,
    });
  }
};

module.exports = {
  sendOtpHandler,
  verifyOtpHandler,
};
