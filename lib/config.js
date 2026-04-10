const path = require('path');

const rootDir = path.resolve(__dirname, '..');
const isProduction = process.env.NODE_ENV === 'production';

const parseBoolean = (value, fallback = false) => {
  if (value == null || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(value).trim().toLowerCase());
};

const getRequired = (name, fallback) => {
  const value = process.env[name] ?? fallback;
  if (value == null || value === '') {
    throw new Error(`Falta la variable de entorno requerida: ${name}`);
  }
  return value;
};

const config = {
  rootDir,
  port: Number(process.env.PORT || 3000),
  isProduction,
  databaseUrl: getRequired('DATABASE_URL', isProduction ? undefined : 'postgresql://postgres:postgres@localhost:5432/alquileres_empresa_app'),
  databaseSsl: parseBoolean(process.env.DATABASE_SSL, isProduction),
  jwtSecret: getRequired('JWT_SECRET', isProduction ? undefined : 'desarrollo-cambiar-antes-de-produccion'),
  authCookieName: process.env.AUTH_COOKIE_NAME || 'alquileres_empresa_session',
  authCookieMaxAgeMs: Number(process.env.AUTH_COOKIE_MAX_AGE_MS || 1000 * 60 * 60 * 24 * 7),
  bootstrapToken: process.env.BOOTSTRAP_TOKEN || '',
  cloudinaryCloudName: getRequired('CLOUDINARY_CLOUD_NAME'),
  cloudinaryApiKey: getRequired('CLOUDINARY_API_KEY'),
  cloudinaryApiSecret: getRequired('CLOUDINARY_API_SECRET'),
  cloudinaryFolder: process.env.CLOUDINARY_FOLDER || 'alquileres-empresa-app',
  bcryptRounds: Number(process.env.BCRYPT_ROUNDS || 12),
};

module.exports = {
  config,
  parseBoolean,
};
