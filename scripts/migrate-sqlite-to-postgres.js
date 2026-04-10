const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const { initDatabase, query, withTransaction, pool } = require('../lib/db');
const { uploadBuffer } = require('../lib/cloudinary');

const rootDir = path.resolve(__dirname, '..');
const sqlitePath = process.argv[2] || path.join(rootDir, 'data', 'alquileres-empresa.db');

const readFileToMulterLikeObject = (absolutePath, originalName) => ({
  buffer: fs.readFileSync(absolutePath),
  originalname: originalName,
  mimetype: 'application/octet-stream',
  size: fs.statSync(absolutePath).size,
});

(async () => {
  const uploadedAssets = [];

  try {
    if (!fs.existsSync(sqlitePath)) {
      throw new Error(`No existe la base SQLite en ${sqlitePath}`);
    }

    await initDatabase();
    const sqlite = new DatabaseSync(sqlitePath);

    const settings = sqlite.prepare('SELECT budget_min, budget_max FROM settings WHERE id = 1').get();
    const options = sqlite.prepare('SELECT * FROM office_options ORDER BY id ASC').all();
    const attachments = sqlite.prepare('SELECT * FROM attachments ORDER BY id ASC').all();

    await withTransaction(async (client) => {
      await client.query('TRUNCATE TABLE attachments, office_options RESTART IDENTITY CASCADE');
      await client.query('UPDATE settings SET budget_min = $1, budget_max = $2, updated_at = NOW() WHERE id = 1', [
        Number(settings?.budget_min || 0),
        Number(settings?.budget_max || 0),
      ]);

      const optionMap = new Map();

      for (const option of options) {
        const result = await client.query(
          `INSERT INTO office_options (
            barrio, calle, numero, zona, precio, metros_cuadrados, contacto, observaciones,
            expensas, impuestos, otros_costos, ubicacion_rating, created_at, updated_at
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
          RETURNING id`,
          [
            option.barrio,
            option.calle,
            option.numero,
            option.zona,
            Number(option.precio || 0),
            Number(option.metros_cuadrados || 0),
            option.contacto,
            option.observaciones,
            Number(option.expensas || 0),
            Number(option.impuestos || 0),
            Number(option.otros_costos || 0),
            Number(option.ubicacion_rating || 3),
            option.created_at,
            option.updated_at,
          ],
        );

        optionMap.set(option.id, result.rows[0].id);
      }

      for (const attachment of attachments) {
        const absolutePath = path.join(rootDir, attachment.relative_path);
        if (!fs.existsSync(absolutePath)) continue;

        const uploaded = await uploadBuffer(
          readFileToMulterLikeObject(absolutePath, attachment.original_name || path.basename(absolutePath)),
        );
        uploadedAssets.push({
          cloudinary_public_id: uploaded.cloudinaryPublicId,
          cloudinary_resource_type: uploaded.cloudinaryResourceType,
        });

        await client.query(
          `INSERT INTO attachments (
            option_id, original_name, cloudinary_public_id, cloudinary_resource_type, file_url, mime_type, size, created_at
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [
            optionMap.get(attachment.option_id),
            uploaded.originalName,
            uploaded.cloudinaryPublicId,
            uploaded.cloudinaryResourceType,
            uploaded.fileUrl,
            attachment.mime_type || uploaded.mimeType,
            Number(attachment.size || uploaded.size || 0),
            attachment.created_at,
          ],
        );
      }
    });

    console.log(`Migración completa: ${options.length} opciones y ${attachments.length} adjuntos procesados.`);
  } catch (error) {
    console.error('Falló la migración SQLite -> PostgreSQL.', error);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
})();
