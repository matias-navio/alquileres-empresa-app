const { execFileSync } = require('child_process');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');
const files = [
  'server.js',
  'lib/config.js',
  'lib/db.js',
  'lib/auth.js',
  'lib/cloudinary.js',
  'public/app.js',
  'scripts/bootstrap-user.js',
  'scripts/migrate-sqlite-to-postgres.js',
];

files.forEach((relativeFile) => {
  execFileSync(process.execPath, ['--check', path.join(rootDir, relativeFile)], {
    stdio: 'inherit',
  });
});

console.log(`Sintaxis verificada en ${files.length} archivos.`);
