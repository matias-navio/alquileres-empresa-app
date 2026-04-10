# Alquileres Empresa App

Versión preparada para **deploy en Render** con:

- **PostgreSQL** en lugar de SQLite
- **Cloudinary** en lugar de adjuntos locales
- **login básico con email + contraseña** usando **JWT en cookie HttpOnly**
- misma UX/UI principal de comparación, filtros, ranking y modal de detalle

---

## Stack actual

- **Node.js + Express**
- **PostgreSQL** con `pg`
- **Cloudinary** para adjuntos
- **JWT + cookie HttpOnly** para autenticación simple y pragmática
- **Frontend HTML/CSS/JS vanilla** sin build final

---

## Variables de entorno requeridas

Estas son las variables exactas que necesita la app:

```env
PORT=3000
NODE_ENV=development
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/alquileres_empresa_app
DATABASE_SSL=false
JWT_SECRET=cambiar-por-un-secreto-largo
AUTH_COOKIE_NAME=alquileres_empresa_session
AUTH_COOKIE_MAX_AGE_MS=604800000
BOOTSTRAP_TOKEN=defini-un-token-unico-para-el-primer-admin
CLOUDINARY_CLOUD_NAME=tu-cloud-name
CLOUDINARY_API_KEY=tu-api-key
CLOUDINARY_API_SECRET=tu-api-secret
CLOUDINARY_FOLDER=alquileres-empresa-app
BCRYPT_ROUNDS=12
```

Podés copiar `.env.example` a `.env` y completar los valores.

---

## Instalación local

Desde `C:\Users\navio\OneDrive\Escritorio\alquileres-empresa-app`:

```powershell
npm install
Copy-Item .env.example .env
```

Después completá `.env` con tu PostgreSQL y tus credenciales de Cloudinary.

---

## Scripts disponibles

- `npm run dev` → desarrollo con `nodemon`
- `npm start` → servidor normal
- `npm run check` → verificación liviana de sintaxis
- `npm run bootstrap:user -- --email=... --password=... --name="..." --role=admin` → crea/actualiza usuario desde CLI
- `npm run migrate:sqlite` → migra datos desde `data/alquileres-empresa.db` a PostgreSQL y sube adjuntos a Cloudinary

---

## Cómo levantar la app

```powershell
npm run dev
```

Abrí:

```text
http://localhost:3000
```

Si la base está vacía:

1. Vas a ver el formulario de bootstrap inicial.
2. Ingresás `BOOTSTRAP_TOKEN`, nombre, email y contraseña.
3. Se crea el primer usuario admin y queda logueado.

---

## Crear usuarios adicionales

La app no agrega una pantalla admin para usuarios porque la prioridad fue **salir hoy con una solución simple y segura**.

La forma pragmática de alta manual es:

```powershell
npm run bootstrap:user -- --email=persona1@empresa.com --password=una-clave-segura --name="Persona 1" --role=editor
```

Repetilo para las 4 personas.

> Todos los usuarios autenticados pueden editar.

---

## Migrar datos existentes desde SQLite

Si querés traer los datos actuales de la app local:

1. Asegurate de tener configurados `DATABASE_URL` y Cloudinary.
2. Ejecutá:

```powershell
npm run migrate:sqlite
```

Eso:

- copia `settings` y `office_options` a PostgreSQL
- sube los archivos de `uploads/` a Cloudinary
- recrea los registros de adjuntos en PostgreSQL

---

## Deploy en Render — pasos exactos

### Opción A: con `render.yaml`

1. Subí este proyecto a GitHub.
2. En Render elegí **New +** → **Blueprint**.
3. Conectá el repo.
4. Render va a leer `render.yaml`.
5. Completá manualmente estas variables marcadas como `sync: false`:
   - `CLOUDINARY_CLOUD_NAME`
   - `CLOUDINARY_API_KEY`
   - `CLOUDINARY_API_SECRET`
6. Deployá.
7. Cuando termine, abrí la app.
8. Si es una base vacía, usá el formulario de bootstrap inicial con `BOOTSTRAP_TOKEN`.
9. Después de crear el primer admin, recomendación fuerte: **rotá o quitá `BOOTSTRAP_TOKEN`**.

### Opción B: manual en Render

1. Creá una **PostgreSQL database** en Render.
2. Creá un **Web Service** para este repo.
3. Configurá:
   - **Build Command**: `npm install`
   - **Start Command**: `npm start`
4. Cargá estas variables:
   - `NODE_ENV=production`
   - `DATABASE_URL=<connectionString de Render Postgres>`
   - `DATABASE_SSL=true`
   - `JWT_SECRET=<secreto largo y único>`
   - `AUTH_COOKIE_NAME=alquileres_empresa_session`
   - `AUTH_COOKIE_MAX_AGE_MS=604800000`
   - `BOOTSTRAP_TOKEN=<token único>`
   - `CLOUDINARY_CLOUD_NAME=<tu valor>`
   - `CLOUDINARY_API_KEY=<tu valor>`
   - `CLOUDINARY_API_SECRET=<tu valor>`
   - `CLOUDINARY_FOLDER=alquileres-empresa-app`
   - `BCRYPT_ROUNDS=12`
5. Deployá.
6. Entrá a la URL pública.
7. Creá el primer usuario desde el formulario de bootstrap.
8. Cargá usuarios adicionales con `npm run bootstrap:user ...` desde shell/console o desde una corrida administrativa local apuntando al mismo `DATABASE_URL`.

---

## Qué cambió respecto de la app anterior

- se eliminó la dependencia operativa de SQLite
- se eliminó el storage local de `uploads/` para producción
- se protegieron todos los endpoints de negocio con autenticación
- se mantuvo el flujo principal de tabla, ranking, filtros, modal y edición
- se agregó bootstrap inicial para no depender de inserts manuales en DB

---

## Verificación sugerida

Sin build final:

```powershell
npm run check
```

Además conviene probar manualmente:

1. login
2. alta de opción
3. edición con adjuntos
4. eliminación de adjuntos
5. logout

---

## Notas importantes / gotchas

- Los adjuntos ya no viven en disco del servidor: **viven en Cloudinary**.
- La autenticación usa **cookie HttpOnly + JWT**, no localStorage.
- Si dejás `BOOTSTRAP_TOKEN` activo después del alta inicial y la base queda vacía, seguís teniendo bootstrap habilitado.
- En Render, para PostgreSQL normalmente necesitás `DATABASE_SSL=true`.
- Si migrás desde SQLite, los archivos deben seguir existiendo en `uploads/` al momento de correr `npm run migrate:sqlite`.
