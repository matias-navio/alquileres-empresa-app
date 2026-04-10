const { query, initDatabase, pool } = require('../lib/db');
const { hashPassword } = require('../lib/auth');

const getArgValue = (name) => {
  const arg = process.argv.find((item) => item.startsWith(`--${name}=`));
  return arg ? arg.slice(name.length + 3) : '';
};

const email = getArgValue('email').trim().toLowerCase();
const password = getArgValue('password');
const fullName = getArgValue('name').trim() || 'Administrador';
const role = getArgValue('role').trim() || 'admin';

if (!email || !password) {
  console.error('Uso: npm run bootstrap:user -- --email=admin@empresa.com --password=secret --name="Admin" --role=admin');
  process.exit(1);
}

if (password.length < 8) {
  console.error('La contraseña debe tener al menos 8 caracteres.');
  process.exit(1);
}

(async () => {
  try {
    await initDatabase();
    const passwordHash = await hashPassword(password);

    const existing = await query('SELECT id FROM users WHERE email = $1', [email]);
    if (existing.rowCount > 0) {
      await query(
        `UPDATE users SET full_name = $2, password_hash = $3, role = $4, updated_at = NOW() WHERE email = $1`,
        [email, fullName, passwordHash, role],
      );
      console.log(`Usuario actualizado: ${email}`);
    } else {
      await query(
        `INSERT INTO users (email, full_name, password_hash, role) VALUES ($1, $2, $3, $4)`,
        [email, fullName, passwordHash, role],
      );
      console.log(`Usuario creado: ${email}`);
    }
  } catch (error) {
    console.error('No se pudo crear/actualizar el usuario.', error);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
})();
