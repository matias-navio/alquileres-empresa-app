const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { config } = require('./config');

const sanitizeUser = (user) => ({
  id: Number(user.id),
  email: user.email,
  fullName: user.full_name,
  role: user.role,
  createdAt: user.created_at,
});

const hashPassword = (password) => bcrypt.hash(password, config.bcryptRounds);
const verifyPassword = (password, passwordHash) => bcrypt.compare(password, passwordHash);

const signAuthToken = (user) =>
  jwt.sign(
    {
      sub: String(user.id),
      email: user.email,
      role: user.role,
      fullName: user.full_name,
    },
    config.jwtSecret,
    { expiresIn: Math.floor(config.authCookieMaxAgeMs / 1000) },
  );

const readAuthToken = (req) => {
  const token = req.cookies?.[config.authCookieName];
  if (!token) return null;

  try {
    return jwt.verify(token, config.jwtSecret);
  } catch (_error) {
    return null;
  }
};

const setAuthCookie = (res, token) => {
  res.cookie(config.authCookieName, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.isProduction,
    maxAge: config.authCookieMaxAgeMs,
    path: '/',
  });
};

const clearAuthCookie = (res) => {
  res.clearCookie(config.authCookieName, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.isProduction,
    path: '/',
  });
};

module.exports = {
  sanitizeUser,
  hashPassword,
  verifyPassword,
  signAuthToken,
  readAuthToken,
  setAuthCookie,
  clearAuthCookie,
};
