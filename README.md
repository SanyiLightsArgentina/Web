# Sitio Web de Sanyi Lights Argentina

Este es un sitio web de Sanyi Lights Argentina que muestra equipos de iluminación profesional, incluyendo cabezas móviles, luces de lavado, luces LED estroboscópicas, luces LED PAR, luces láser y luces de efectos.

## 🚀 Cómo Empezar

```bash
# Instalar dependencias con la versión exacta de Bun
eval "$(./scripts/ci/install-bun.sh)" && bun ci

# Iniciar servidor de desarrollo
bun run dev

# Construir para producción
bun run build
```

### Versión de Bun

El proyecto fija `bun@1.5.0` en `package.json` (`packageManager`). CI y Cloudflare Workers Builds usan esa versión.

```bash
# Instala la versión fijada en ~/.bun-pinned y agrega el binario al PATH
eval "$(./scripts/ci/install-bun.sh)"
bun ci
```

`bun test` corta con un error si lo corre otra versión: Bun 1.4.5 se cuelga en `PriceListTab.test.tsx`.

Vercel usa la versión de `bunVersion` en `apps/web/vercel.json` (`1.4.x`) para instalar y construir; no corre los tests.

### Probar sin tocar producción

```bash
bun run dev:mock          # la app contra el Worker real, corriendo local (scripts/dev-mock/)
bun run dev:mock --stop   # frena solo el mock de esta copia del repo
node scripts/screenshot.mjs '/admin?tab=clients' --as admin --out /tmp/clientes.png
```

- Usa los puertos 8080 (app) y 8081 (mock), u otros libres si están ocupados. Los URLs del que está corriendo quedan en `.dev-mock.json`.

- `/admin` entra con `admin` y `/vendedores` con `vendedor`; la contraseña de los dos es `mock`.
- Corre el Worker de `apps/api` con una base D1 y un R2 propios, que se borran al frenarlo: se puede editar, subir archivos y publicar listas sin riesgo.
- El catálogo y la configuración se copian al arrancar de las lecturas públicas de producción; los precios y los links son de ejemplo. La consola muestra el link de un cliente de prueba.

`bun run dev` y `bun run build` necesitan `VITE_MEDIA_ORIGIN`, el origen del Worker (la API y los archivos). Para usar staging, en `apps/web/.env.local`:

```bash
VITE_MEDIA_ORIGIN=https://sanyi-api-staging.husseymarcos.workers.dev
```

## 🧪 Tests y verificación

El proyecto usa [`bun test`](https://bun.sh/docs/cli/test) con React Testing Library y Happy DOM, además de `oxlint` y `oxfmt`.

```bash
bun test                  # corre toda la suite una vez
bun test --watch          # modo interactivo
bun check                 # tsc sobre apps/web y packages/core
bun lint                  # oxlint
bun fmt                   # oxfmt (formatea en disco)
bun fmt:check             # verifica formato sin modificar archivos
bun run verify            # check, lint, fmt:check, test y build de producción
bun run test:record-timings  # actualiza scripts/ci/test-timings.json para sharding en CI
bun run test:api          # el Worker real (apps/api) sobre D1 y R2 locales, con Miniflare
```

### Cambiar el esquema

La base es D1 y el esquema está en [apps/api/src/schema.js](apps/api/src/schema.js), con Drizzle:

```bash
cd apps/api && bunx drizzle-kit generate   # crea la migración en apps/api/migrations/
bun run test:api                           # la aplica sobre un D1 local y corre los tests
```

Nunca se edita una migración que ya está en `main`: el arreglo va en una migración nueva. Mergear no la aplica: se aplica y se despliega a mano, primero en staging ([apps/api/README.md](apps/api/README.md)).

Los tests viven junto al código (`*.test.ts|tsx|mjs`). Los helpers puros del catálogo, medios, configuración y presentación se prueban directamente; los componentes se montan con React Testing Library.

## 📁 Estructura del Proyecto

```
apps/api/                # Worker de Cloudflare: API sobre D1 y archivos en R2
packages/core/           # Tipos, reglas y contratos que comparten el sitio y el Worker (@sanyi/core)
scripts/                 # Mock local, CI, rendimiento y verificación en navegador
apps/web/src/            # El sitio y el panel (Vite + React), que Vercel publica
├── assets/              # Logo, mapa e imágenes optimizadas
├── components/          # Componentes de React
├── hooks/               # Hooks de datos y UI
├── lib/                 # Catálogo, medios y cliente de la API
├── pages/               # Páginas del sitio
└── test/                # Setup de tests (Bun + Happy DOM)
```

### Mapa de tareas

| Si cambiás…                                                                          | Empezá por…                                                                                                                                                                                                                                     | Verificá con…                                                                                                                                    |
| ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Filtros, URL o navegación de regreso en el catálogo                                  | [use-catalog.ts](apps/web/src/hooks/use-catalog.ts), [catalog.ts](apps/web/src/lib/catalog.ts)                                                                                                                                                  | [catalog.test.ts](apps/web/src/lib/catalog.test.ts), [catalog-return.mjs](scripts/verification/catalog-return.mjs)                               |
| Tarjetas, miniaturas o imágenes al compartir un producto                             | [product-presentation.ts](apps/web/src/lib/product-presentation.ts), [product-images.ts](apps/web/src/lib/product-images.ts)                                                                                                                    | [product-presentation.test.ts](apps/web/src/lib/product-presentation.test.ts), [product-images.test.ts](apps/web/src/lib/product-images.test.ts) |
| Carga, publicación, reintentos o limpieza de archivos de productos                   | [product-media.ts](apps/web/src/lib/product-media.ts), [media.ts](apps/web/src/lib/media.ts), [media-publication.ts](apps/web/src/lib/media-publication.ts)                                                                                     | [media-upload.test.ts](apps/web/src/lib/media-upload.test.ts), [product-media.test.ts](apps/web/src/lib/product-media.test.ts)                   |
| Edición y guardado de secciones del sitio                                            | [site-settings.ts](packages/core/src/site-settings.ts), [api.js](apps/api/src/api.js)                                                                                                                                                           | [site-section-rules.test.ts](packages/core/src/site-section-rules.test.ts), `bun run test:api`                                                   |
| Lista de precios privada (`/lista/:token`), enlaces por cliente o métricas del panel | [price-list.ts](packages/core/src/price-list.ts) (reglas), [price-list.ts](apps/web/src/lib/price-list.ts), [site-metrics.ts](apps/web/src/lib/site-metrics.ts), [web-vitals.ts](apps/web/src/lib/web-vitals.ts), [api.js](apps/api/src/api.js) | [price-list.test.ts](apps/web/src/lib/price-list.test.ts), [web-vitals.test.ts](apps/web/src/lib/web-vitals.test.ts)                             |
| Cuentas de vendedor y su pantalla de links                                           | [SellerWorkspace.tsx](apps/web/src/components/admin/SellerWorkspace.tsx), [PriceListLinks.tsx](apps/web/src/components/admin/PriceListLinks.tsx), [auth.ts](apps/web/src/lib/auth.ts)                                                           | [Sellers.test.tsx](apps/web/src/pages/Sellers.test.tsx), `bun run test:api`                                                                      |

Los precios viven solo en la base de datos: este repositorio es público, así que nunca se suben precios al código. La lista se carga desde el panel (Lista de precios → Subir lista CSV). Las fotos de la lista están en R2 (`product-images/price-list/`) y se suben desde el modal de cada equipo.

La interfaz que usa la app está en [backend.ts](apps/web/src/lib/backend.ts); [cloudflare-backend.ts](apps/web/src/lib/cloudflare-backend.ts) la implementa contra el Worker.

### 📚 Recursos Adicionales

- **Documentación de React**: [react.dev](https://react.dev)
- **Manual de TypeScript**: [typescriptlang.org](https://www.typescriptlang.org/docs)
- **Tailwind CSS**: [tailwindcss.com](https://tailwindcss.com)

---

## 📄 Licencia

Este proyecto es software propietario. Todos los derechos reservados.

## Acceso al panel de administración

El formulario usa usuario y contraseña. Las cuentas están en la tabla `users` de D1 con la contraseña hasheada; el Worker responde con una sesión firmada que dura 7 días. El usuario solo lleva letras minúsculas, números, guiones o guiones bajos.

Las cuentas de admin se crean y se resetean con `scripts/d1-panel-user.mjs` ([apps/api/README.md](apps/api/README.md#panel-accounts)). No hay recuperación por correo.

### Vendedores

Una cuenta con rol `seller` entra por su propio login en `/vendedores` y ve solo **Mis links** (si entra por `/admin`, lo manda a `/vendedores`; un admin que entra por `/vendedores` va a `/admin`): crea links de la lista de precios (vencen en 7, 15 o 30 días), los manda por WhatsApp, los desactiva y ve qué miró cada cliente. No ve los links de otros vendedores ni edita nada más: el Worker exige rol `admin` en todo lo demás. Un vendedor puede crear hasta 30 links por día. Al publicar una lista nueva, se invalidan todos los links anteriores y la vista previa de la carga indica cuántos siguen activos antes de publicar. En el panel, el admin ve de qué vendedor es cada link. Lo que el admin o un vendedor hace desde un link de cliente cuenta para ese link (queda marcado `from_panel`), pero no entra en las métricas del sitio; sin un link, su navegación no se registra.

Las cuentas de vendedor se crean, se resetean y se desactivan desde **Vendedores** en el panel.

El catálogo se puede leer públicamente. Los cambios del catálogo, las categorías, los archivos y la configuración requieren una sesión de admin, que el Worker verifica en cada pedido. Las reglas de `packages/core` se escriben una sola vez: el panel las usa antes de enviar y el Worker antes de guardar.

La sección de clientes del inicio queda oculta hasta que un admin la activa con **Mostrar en el inicio** (pestaña Clientes), que guarda la clave `clients_visible`.

## Videos del admin

Los archivos MP4 se suben a R2 (`product-videos/`) y se guarda su URL pública, con un nombre único y tipo `video/mp4`. Si una subida falla, el formulario conserva los archivos y no guarda un producto incompleto. Las pestañas Hero y Videos también permiten subir archivos MP4/WebM; la página de videos los reproduce directamente. Si el Worker rechaza un archivo, el error se muestra al usuario.
