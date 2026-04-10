require('dotenv/config');

const express = require('express');
const path = require('path');
const multer = require('multer');
const cookieParser = require('cookie-parser');
const { config } = require('./lib/config');
const { query, initDatabase, withTransaction } = require('./lib/db');
const {
  sanitizeUser,
  hashPassword,
  verifyPassword,
  signAuthToken,
  readAuthToken,
  setAuthCookie,
  clearAuthCookie,
} = require('./lib/auth');
const { uploadBuffer, deleteAsset } = require('./lib/cloudinary');

const app = express();
const asyncHandler = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);

const ensureNumber = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

const clamp = (value, min, max) => Math.min(Math.max(value, min), max);
const normalizeEmail = (value) => String(value || '').trim().toLowerCase();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    files: 10,
    fileSize: 15 * 1024 * 1024,
  },
});

app.use(express.json());
app.use(cookieParser());
app.use(express.static(path.join(__dirname, 'public')));

const loadAuthenticatedUser = async (req) => {
  const tokenPayload = readAuthToken(req);
  if (!tokenPayload?.sub) {
    req.user = null;
    return;
  }

  const userId = Number(tokenPayload.sub);
  if (!Number.isInteger(userId) || userId <= 0) {
    req.user = null;
    return;
  }

  const result = await query(
    'SELECT id, email, full_name, role, created_at FROM users WHERE id = $1 LIMIT 1',
    [userId],
  );
  req.user = result.rows[0] || null;
};

const authOptional = asyncHandler(async (req, _res, next) => {
  await loadAuthenticatedUser(req);
  return next();
});

const requireAuth = asyncHandler(async (req, res, next) => {
  await loadAuthenticatedUser(req);

  if (!req.user) {
    clearAuthCookie(res);
    return res.status(401).json({ error: 'Necesitás iniciar sesión.' });
  }

  return next();
});

const getSettings = async () => {
  const result = await query('SELECT budget_min, budget_max, updated_at FROM settings WHERE id = 1');
  const row = result.rows[0];

  return {
    budgetMin: Number(row?.budget_min || 0),
    budgetMax: Number(row?.budget_max || 0),
    updatedAt: row?.updated_at || null,
  };
};

const getAllOptionsRaw = async () => {
  const result = await query(`
    SELECT
      office_options.*,
      COUNT(attachments.id) AS attachments_count
    FROM office_options
    LEFT JOIN attachments ON attachments.option_id = office_options.id
    GROUP BY office_options.id
    ORDER BY office_options.created_at DESC
  `);

  return result.rows;
};

const getAttachmentsByOptionId = async (optionId) => {
  const result = await query(
    `
      SELECT id, option_id, original_name, file_url, mime_type, size, created_at,
             cloudinary_public_id, cloudinary_resource_type
      FROM attachments
      WHERE option_id = $1
      ORDER BY created_at DESC
    `,
    [optionId],
  );

  return result.rows;
};

const budgetScore = (value, budgetMin, budgetMax) => {
  if (budgetMin <= 0 && budgetMax <= 0) return 50;
  const safeMax = budgetMax > 0 ? budgetMax : Math.max(budgetMin, value || 1);
  const safeMin = Math.min(Math.max(budgetMin, 0), safeMax);

  if (value <= safeMin) return 100;
  if (value <= safeMax) {
    const span = Math.max(safeMax - safeMin, 1);
    const progress = (value - safeMin) / span;
    return clamp(100 - progress * 20, 80, 100);
  }

  const over = (value - safeMax) / Math.max(safeMax, 1);
  return clamp(80 - over * 100, 0, 80);
};

const normalizeOptions = (options, settings) => {
  const maxMeters = options.reduce((acc, option) => Math.max(acc, Number(option.metros_cuadrados || 0)), 0) || 1;
  const budgetMin = Number(settings.budgetMin || 0);
  const budgetMax = Number(settings.budgetMax || 0);

  return options
    .map((option) => {
      const totalMensual =
        Number(option.precio || 0) +
        Number(option.expensas || 0) +
        Number(option.impuestos || 0) +
        Number(option.otros_costos || 0);

      const scorePrice = budgetScore(Number(option.precio || 0), budgetMin, budgetMax);
      const scoreRealCost = budgetScore(totalMensual, budgetMin, budgetMax);
      const scoreMeters = clamp((Number(option.metros_cuadrados || 0) / maxMeters) * 100, 0, 100);
      const scoreLocation = clamp((Number(option.ubicacion_rating || 0) / 5) * 100, 0, 100);
      const ranking = scorePrice * 0.4 + scoreLocation * 0.3 + scoreMeters * 0.2 + scoreRealCost * 0.1;

      return {
        id: Number(option.id),
        barrio: option.barrio,
        calle: option.calle,
        numero: option.numero,
        zona: option.zona,
        precio: Number(option.precio || 0),
        metrosCuadrados: Number(option.metros_cuadrados || 0),
        contacto: option.contacto,
        observaciones: option.observaciones,
        expensas: Number(option.expensas || 0),
        impuestos: Number(option.impuestos || 0),
        otrosCostos: Number(option.otros_costos || 0),
        ubicacionRating: Number(option.ubicacion_rating || 0),
        totalMensual,
        attachmentsCount: Number(option.attachments_count || 0),
        createdAt: option.created_at,
        updatedAt: option.updated_at,
        ranking: Number(ranking.toFixed(2)),
        rankingBreakdown: {
          price: Number(scorePrice.toFixed(2)),
          location: Number(scoreLocation.toFixed(2)),
          meters: Number(scoreMeters.toFixed(2)),
          realCost: Number(scoreRealCost.toFixed(2)),
        },
        rankingExplanation: [
          `Precio (40%): ${scorePrice.toFixed(1)} segun presupuesto inicial`,
          `Ubicacion (30%): ${scoreLocation.toFixed(1)} a partir de tu nota manual de 1 a 5`,
          `Metros cuadrados (20%): ${scoreMeters.toFixed(1)} comparado con la opcion mas grande cargada`,
          `Costo real (10%): ${scoreRealCost.toFixed(1)} usando precio + expensas + impuestos + otros costos`,
        ],
      };
    })
    .sort((a, b) => b.ranking - a.ranking || a.totalMensual - b.totalMensual);
};

const applyFilters = (options, filters) => {
  const barrio = String(filters.barrio || '').trim().toLowerCase();
  const zona = String(filters.zona || '').trim().toLowerCase();
  const priceMin = ensureNumber(filters.priceMin);
  const priceMax = ensureNumber(filters.priceMax);
  const totalMin = ensureNumber(filters.totalMin);
  const totalMax = ensureNumber(filters.totalMax);
  const metersMin = ensureNumber(filters.metersMin);
  const onlyWithAttachments = String(filters.onlyWithAttachments || '') === 'true';

  return options.filter((option) => {
    if (barrio && !option.barrio.toLowerCase().includes(barrio)) return false;
    if (zona && !option.zona.toLowerCase().includes(zona)) return false;
    if (priceMin > 0 && option.precio < priceMin) return false;
    if (priceMax > 0 && option.precio > priceMax) return false;
    if (totalMin > 0 && option.totalMensual < totalMin) return false;
    if (totalMax > 0 && option.totalMensual > totalMax) return false;
    if (metersMin > 0 && option.metrosCuadrados < metersMin) return false;
    if (onlyWithAttachments && option.attachmentsCount <= 0) return false;
    return true;
  });
};

const parseDeleteAttachmentIds = (rawValue) => {
  if (!rawValue) return [];
  if (Array.isArray(rawValue)) return rawValue.map((value) => Number(value)).filter(Boolean);

  try {
    const parsed = JSON.parse(rawValue);
    if (Array.isArray(parsed)) {
      return parsed.map((value) => Number(value)).filter(Boolean);
    }
  } catch (_error) {
    return String(rawValue)
      .split(',')
      .map((value) => Number(value))
      .filter(Boolean);
  }

  return [];
};

const uploadAttachments = async (files) => Promise.all((files || []).map((file) => uploadBuffer(file)));

const cleanupUploadedAttachments = async (attachments) => {
  await Promise.all(
    (attachments || []).map((attachment) =>
      deleteAsset({
        cloudinary_public_id: attachment.cloudinaryPublicId || attachment.cloudinary_public_id,
        cloudinary_resource_type: attachment.cloudinaryResourceType || attachment.cloudinary_resource_type,
      }).catch((error) => {
        console.error('No se pudo limpiar un adjunto subido.', error.message);
      }),
    ),
  );
};

const validateOptionPayload = (payload) => {
  const precio = ensureNumber(payload.precio);
  const metrosCuadrados = ensureNumber(payload.metrosCuadrados);
  const expensas = ensureNumber(payload.expensas);
  const impuestos = ensureNumber(payload.impuestos);
  const otrosCostos = ensureNumber(payload.otrosCostos);
  const ubicacionRating = clamp(ensureNumber(payload.ubicacionRating), 1, 5);
  const requiredFields = ['barrio', 'calle', 'numero', 'zona', 'contacto', 'observaciones'];
  const missing = requiredFields.some((field) => !String(payload[field] || '').trim());

  if (missing || precio <= 0 || metrosCuadrados <= 0) {
    return { error: 'Completá todos los campos obligatorios.' };
  }

  return {
    data: {
      barrio: String(payload.barrio).trim(),
      calle: String(payload.calle).trim(),
      numero: String(payload.numero).trim(),
      zona: String(payload.zona).trim(),
      precio,
      metrosCuadrados,
      contacto: String(payload.contacto).trim(),
      observaciones: String(payload.observaciones).trim(),
      expensas,
      impuestos,
      otrosCostos,
      ubicacionRating,
    },
  };
};

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

app.get('/api/auth/session', authOptional, asyncHandler(async (req, res) => {
  const usersCount = await query('SELECT COUNT(*)::int AS total FROM users');
  res.json({
    authenticated: Boolean(req.user),
    user: req.user ? sanitizeUser(req.user) : null,
    bootstrapRequired: Number(usersCount.rows[0]?.total || 0) === 0,
    bootstrapEnabled: Boolean(config.bootstrapToken),
  });
}));

app.post('/api/auth/login', asyncHandler(async (req, res) => {
  const email = normalizeEmail(req.body.email);
  const password = String(req.body.password || '');

  if (!email || !password) {
    return res.status(400).json({ error: 'Ingresá email y contraseña.' });
  }

  const result = await query('SELECT * FROM users WHERE email = $1 LIMIT 1', [email]);
  const user = result.rows[0];

  if (!user) {
    return res.status(401).json({ error: 'Credenciales inválidas.' });
  }

  const validPassword = await verifyPassword(password, user.password_hash);
  if (!validPassword) {
    return res.status(401).json({ error: 'Credenciales inválidas.' });
  }

  setAuthCookie(res, signAuthToken(user));
  return res.json({ user: sanitizeUser(user) });
}));

app.post('/api/auth/logout', (_req, res) => {
  clearAuthCookie(res);
  res.json({ ok: true });
});

app.post('/api/auth/bootstrap', asyncHandler(async (req, res) => {
  const usersCount = await query('SELECT COUNT(*)::int AS total FROM users');
  const totalUsers = Number(usersCount.rows[0]?.total || 0);

  if (totalUsers > 0) {
    return res.status(409).json({ error: 'El bootstrap inicial ya fue utilizado.' });
  }

  if (!config.bootstrapToken) {
    return res.status(400).json({ error: 'BOOTSTRAP_TOKEN no está configurado.' });
  }

  if (String(req.body.bootstrapToken || '') !== config.bootstrapToken) {
    return res.status(401).json({ error: 'Bootstrap token inválido.' });
  }

  const email = normalizeEmail(req.body.email);
  const fullName = String(req.body.fullName || '').trim() || 'Administrador';
  const password = String(req.body.password || '');

  if (!email || password.length < 8) {
    return res.status(400).json({ error: 'Usá un email válido y una contraseña de al menos 8 caracteres.' });
  }

  const passwordHash = await hashPassword(password);
  const result = await query(
    `INSERT INTO users (email, full_name, password_hash, role)
     VALUES ($1, $2, $3, 'admin')
     RETURNING id, email, full_name, role, created_at`,
    [email, fullName, passwordHash],
  );

  const user = result.rows[0];
  setAuthCookie(res, signAuthToken(user));
  return res.status(201).json({ user: sanitizeUser(user) });
}));

app.get('/api/settings', requireAuth, asyncHandler(async (_req, res) => {
  res.json(await getSettings());
}));

app.put('/api/settings', requireAuth, asyncHandler(async (req, res) => {
  const budgetMin = ensureNumber(req.body.budgetMin);
  const budgetMax = ensureNumber(req.body.budgetMax);

  if (budgetMax > 0 && budgetMin > budgetMax) {
    return res.status(400).json({ error: 'El presupuesto minimo no puede superar al maximo.' });
  }

  await query(
    `UPDATE settings SET budget_min = $1, budget_max = $2, updated_at = NOW() WHERE id = 1`,
    [budgetMin, budgetMax],
  );

  return res.json(await getSettings());
}));

app.get('/api/options', requireAuth, asyncHandler(async (req, res) => {
  const normalized = normalizeOptions(await getAllOptionsRaw(), await getSettings());
  const filtered = applyFilters(normalized, req.query);
  res.json({
    items: filtered,
    total: filtered.length,
    summary: {
      totalOptions: filtered.length,
      averageRanking:
        filtered.length > 0
          ? Number((filtered.reduce((acc, item) => acc + item.ranking, 0) / filtered.length).toFixed(2))
          : 0,
      averageTotalMensual:
        filtered.length > 0
          ? Number((filtered.reduce((acc, item) => acc + item.totalMensual, 0) / filtered.length).toFixed(2))
          : 0,
      topOptionId: filtered[0]?.id ?? null,
    },
  });
}));

app.get('/api/options/:id', requireAuth, asyncHandler(async (req, res) => {
  const optionId = Number(req.params.id);
  const normalized = normalizeOptions(await getAllOptionsRaw(), await getSettings());
  const option = normalized.find((item) => item.id === optionId);

  if (!option) {
    return res.status(404).json({ error: 'Opcion no encontrada.' });
  }

  const attachments = (await getAttachmentsByOptionId(optionId)).map((attachment) => ({
    id: Number(attachment.id),
    originalName: attachment.original_name,
    mimeType: attachment.mime_type,
    size: Number(attachment.size || 0),
    createdAt: attachment.created_at,
    url: attachment.file_url,
  }));

  return res.json({ ...option, attachments });
}));

app.post('/api/options', requireAuth, upload.array('attachments', 10), asyncHandler(async (req, res) => {
  const validation = validateOptionPayload(req.body);
  if (validation.error) {
    return res.status(400).json({ error: validation.error });
  }

  const uploadedAttachments = await uploadAttachments(req.files);

  try {
    const optionId = await withTransaction(async (client) => {
      const result = await client.query(
        `INSERT INTO office_options (
          barrio, calle, numero, zona, precio, metros_cuadrados, contacto, observaciones,
          expensas, impuestos, otros_costos, ubicacion_rating, updated_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, NOW())
        RETURNING id`,
        [
          validation.data.barrio,
          validation.data.calle,
          validation.data.numero,
          validation.data.zona,
          validation.data.precio,
          validation.data.metrosCuadrados,
          validation.data.contacto,
          validation.data.observaciones,
          validation.data.expensas,
          validation.data.impuestos,
          validation.data.otrosCostos,
          validation.data.ubicacionRating,
        ],
      );

      const createdOptionId = result.rows[0].id;

      for (const attachment of uploadedAttachments) {
        await client.query(
          `INSERT INTO attachments (
            option_id, original_name, cloudinary_public_id, cloudinary_resource_type, file_url, mime_type, size
          ) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [
            createdOptionId,
            attachment.originalName,
            attachment.cloudinaryPublicId,
            attachment.cloudinaryResourceType,
            attachment.fileUrl,
            attachment.mimeType,
            attachment.size,
          ],
        );
      }

      return createdOptionId;
    });

    return res.status(201).json({ id: Number(optionId) });
  } catch (error) {
    await cleanupUploadedAttachments(uploadedAttachments);
    throw error;
  }
}));

app.put('/api/options/:id', requireAuth, upload.array('attachments', 10), asyncHandler(async (req, res) => {
  const optionId = Number(req.params.id);
  const existing = await query('SELECT id FROM office_options WHERE id = $1', [optionId]);

  if (existing.rowCount === 0) {
    return res.status(404).json({ error: 'Opcion no encontrada.' });
  }

  const validation = validateOptionPayload(req.body);
  if (validation.error) {
    return res.status(400).json({ error: validation.error });
  }

  const deleteIds = parseDeleteAttachmentIds(req.body.deleteAttachmentIds);
  const attachmentsToDelete =
    deleteIds.length > 0
      ? (
          await query(
            `SELECT id, cloudinary_public_id, cloudinary_resource_type
             FROM attachments
             WHERE option_id = $1 AND id = ANY($2::int[])`,
            [optionId, deleteIds],
          )
        ).rows
      : [];

  const uploadedAttachments = await uploadAttachments(req.files);

  try {
    await withTransaction(async (client) => {
      await client.query(
        `UPDATE office_options
         SET barrio = $1, calle = $2, numero = $3, zona = $4, precio = $5, metros_cuadrados = $6,
             contacto = $7, observaciones = $8, expensas = $9, impuestos = $10, otros_costos = $11,
             ubicacion_rating = $12, updated_at = NOW()
         WHERE id = $13`,
        [
          validation.data.barrio,
          validation.data.calle,
          validation.data.numero,
          validation.data.zona,
          validation.data.precio,
          validation.data.metrosCuadrados,
          validation.data.contacto,
          validation.data.observaciones,
          validation.data.expensas,
          validation.data.impuestos,
          validation.data.otrosCostos,
          validation.data.ubicacionRating,
          optionId,
        ],
      );

      if (deleteIds.length > 0) {
        await client.query('DELETE FROM attachments WHERE option_id = $1 AND id = ANY($2::int[])', [optionId, deleteIds]);
      }

      for (const attachment of uploadedAttachments) {
        await client.query(
          `INSERT INTO attachments (
            option_id, original_name, cloudinary_public_id, cloudinary_resource_type, file_url, mime_type, size
          ) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [
            optionId,
            attachment.originalName,
            attachment.cloudinaryPublicId,
            attachment.cloudinaryResourceType,
            attachment.fileUrl,
            attachment.mimeType,
            attachment.size,
          ],
        );
      }
    });

    await Promise.all(
      attachmentsToDelete.map((attachment) =>
        deleteAsset(attachment).catch((error) => {
          console.error('No se pudo borrar un adjunto viejo en Cloudinary.', error.message);
        }),
      ),
    );

    return res.json({ ok: true });
  } catch (error) {
    await cleanupUploadedAttachments(uploadedAttachments);
    throw error;
  }
}));

app.delete('/api/options/:id', requireAuth, asyncHandler(async (req, res) => {
  const optionId = Number(req.params.id);
  const attachments = await getAttachmentsByOptionId(optionId);

  const result = await query('DELETE FROM office_options WHERE id = $1', [optionId]);
  if (result.rowCount === 0) {
    return res.status(404).json({ error: 'Opcion no encontrada.' });
  }

  await Promise.all(
    attachments.map((attachment) =>
      deleteAsset(attachment).catch((error) => {
        console.error('No se pudo borrar un adjunto en Cloudinary.', error.message);
      }),
    ),
  );

  return res.json({ ok: true });
}));

app.use((error, _req, res, _next) => {
  if (error instanceof multer.MulterError) {
    return res.status(400).json({ error: `Error de adjuntos: ${error.message}` });
  }

  console.error(error);
  return res.status(500).json({ error: 'Error interno del servidor.' });
});

initDatabase()
  .then(() => {
    app.listen(config.port, () => {
      console.log(`Alquileres Empresa App disponible en http://localhost:${config.port}`);
    });
  })
  .catch((error) => {
    console.error('No se pudo inicializar la base PostgreSQL.', error);
    process.exit(1);
  });
