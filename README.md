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

El proyecto fija `bun@1.4.5-canary.20261204.1` en `package.json` (`packageManager`). No existe una versión publicada llamada solo `1.4.5-canary`: el canary exacto es el build fechado. `oven-sh/setup-bun` no puede descargar canaries fechados (GitHub solo publica el tag móvil `canary`), así que CI lo instala desde npm con `scripts/ci/install-bun.sh`.

```bash
# Instala el canary fijado en ~/.bun-pinned y agrega el binario al PATH
eval "$(./scripts/ci/install-bun.sh)"
bun ci
```

El build de npm `1.4.5-canary.20261204.1` se identifica internamente como `1.4.6-canary.1` (revisión `97931a5cd`); el pin reproducible es la versión npm.

Vercel no puede usar canaries: el build image solo ofrece Bun estable `1.4.x`. Por eso `vercel.json` fija `bunVersion: "1.4.x"` y usa `bun ci` para instalar. Esa es la única diferencia deliberada entre CI/local y Vercel.

### Probar sin tocar producción

```bash
bun run dev:mock          # la app contra un Supabase falso local (scripts/dev-mock/)
bun run dev:mock --stop   # frena solo el mock de esta copia del repo
node scripts/screenshot.mjs '/admin?tab=clients' --as admin --out /tmp/clientes.png
```

- Usa los puertos 8080 (app) y 8081 (mock), u otros libres si están ocupados. Los URLs del que está corriendo quedan en `.dev-mock.json`.

- `/admin` entra con cualquier usuario y contraseña. Los vendedores entran por `/vendedores`: un usuario que empieza con `vendedor` entra como vendedor.
- La lista de precios, los links, las métricas y las fotos nuevas de la lista viven en memoria, con precios de ejemplo. La consola muestra el link de un cliente de prueba.
- El catálogo se lee del proyecto real con la clave anónima (de `.env.local`; en un worktree, el de la copia principal): cualquier escritura ahí la rechaza Supabase.

## 🧪 Tests y verificación

El proyecto usa [`bun test`](https://bun.sh/docs/cli/test) con React Testing Library y Happy DOM, además de `oxlint` y `oxfmt`.

```bash
bun test                  # corre toda la suite una vez
bun test --watch          # modo interactivo
bun check                 # tsc sobre src
bun lint                  # oxlint
bun fmt                   # oxfmt (formatea en disco)
bun fmt:check             # verifica formato sin modificar archivos
bun run verify            # check, lint, fmt:check, test y build de producción
bun run test:record-timings  # actualiza scripts/ci/test-timings.json para sharding en CI
bun run test:sql          # aplica supabase/migrations/ sobre Postgres (Docker) y corre scripts/sql-test/*.test.sql
```

Los tests de SQL viven en `scripts/sql-test/`: `stub.sql` imita lo mínimo de Supabase (roles, `auth.uid()`, `auth.jwt()`), `run.sh` aplica cada migración de `supabase/migrations/` en orden y después cada `*.test.sql`. CI los corre en el job `sql`.

### Cambiar el esquema

El repositorio es la fuente de verdad del esquema. Producción solo cambia al mergear a `main`.

```bash
supabase migration new <nombre>   # crea supabase/migrations/<timestamp>_<nombre>.sql
bun run test:sql                  # aplica todas las migraciones sobre Postgres y corre los tests
```

Nunca se edita una migración que ya está en `main` (el CI rechaza el PR): el arreglo va en una migración nueva. Tampoco se corre SQL de esquema a mano: la integración de GitHub de Supabase aplica las pendientes al mergear en `main`, y [.github/workflows/supabase-migrations.yml](.github/workflows/supabase-migrations.yml) muestra en cada PR lo que aplicaría (`db push --dry-run`) y revisa una vez por semana que producción no tenga cambios sin migración.

Los tests viven junto al código (`src/**/*.test.ts|tsx`). Los helpers puros del catálogo, medios, configuración y presentación se prueban directamente; los componentes se montan con React Testing Library.

## 🎨 Estilos: StyleX y Tailwind

La migración a StyleX es incremental: Tailwind sigue mandando en el resto del sitio y los dos conviven hasta #32. El build extrae el CSS de StyleX (`runtimeInjection: false`) y lo agrega al final del único archivo CSS que emite Vite, después de Tailwind. Por eso StyleX gana los empates de especificidad y el preflight de Tailwind no lo pisa. `bun run perf:bytes` informa por separado el tamaño de la porción de CSS de StyleX.

### Dónde viven los estilos

- `src/styles/tokens.stylex.ts`: colores, radios, tipografía, espaciado, sombras y breakpoints, portados de `src/index.css` y `tailwind.config.ts`.
- `src/styles/motion.stylex.ts`: nombres de las animaciones portadas de `tailwind.config.ts` y `tailwindcss-animate`. Los `@keyframes` están en `src/index.css` porque StyleX 0.19.2 exige declararlos en el mismo archivo que el estilo que los usa; los componentes los referencian por nombre (`animationName: motion.fadeIn`).
- Los estilos de cada componente se definen en su propio archivo con `stylex.create`, fuera del componente. No se crean archivos `.css` por componente.

Los imports de tokens son relativos (`../../styles/tokens.stylex`): el plugin de Babel de StyleX no resuelve el alias `@/`. Los breakpoints se usan como condición de una propiedad (`color: { default: '…', [breakpoints.md]: '…' }`), no como clave de primer nivel.

### Patrón de componente

`Badge` ([badge.tsx](src/components/ui/badge.tsx)) es la referencia:

```tsx
const styles = stylex.create({
  base: { display: 'inline-flex' /* … */ },
  default: { backgroundColor: colors.primary /* … */ },
  outline: { color: colors.foreground },
})

function Badge({ className, variant = 'default', ...props }: BadgeProps) {
  const { className: stylexClassName, ...stylexProps } = stylex.props(styles.base, styles[variant])
  return (
    <div
      {...props}
      {...stylexProps}
      className={[stylexClassName, className].filter(Boolean).join(' ')}
    />
  )
}
```

- Las variantes son objetos dentro de `stylex.create` y reemplazan a `cva`. El orden de `stylex.props` decide qué gana: la última variante pisa a la anterior.
- `className` se concatena para no romper a quien lo pasa, pero **el orden de las clases en el atributo no decide el CSS**. StyleX se emite después de Tailwind y además sube la especificidad (`:not(#\#)`), así que un utilitario de Tailwind que toque la misma propiedad pierde.
- Durante la convivencia, para pisar un estilo de StyleX desde `className` usá el modificador `!` de Tailwind (`!bg-green-500`, `hover:!bg-green-600`). Es lo que hacen los llamadores de `Badge` que cambian color o tamaño. En código nuevo, agregá una variante de StyleX.
- No pases utilidades de Tailwind que StyleX ya define sin `!`: pierden en desarrollo y en producción.
- El modo oscuro no está conectado (no hay clase `.dark` ni utilidades `dark:`), así que los tokens definen solo los valores claros. Si se activa, los valores oscuros de `src/index.css` tienen que pasar a un `stylex.createTheme`.

## 📁 Estructura del Proyecto

```
src/
├── data/products.ts     # Tipos de productos
├── assets/              # Logo, mapa e imágenes optimizadas
├── components/          # Componentes de React
├── hooks/               # Hooks de datos y UI
├── lib/                 # Catálogo, medios y Supabase
├── pages/               # Páginas del sitio
└── test/                # Setup de tests (Bun + Happy DOM)
```

### Mapa de tareas

| Si cambiás…                                                                          | Empezá por…                                                                                                                                                | Verificá con…                                                                                                                      |
| ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Filtros, URL o navegación de regreso en el catálogo                                  | [use-catalog.ts](src/hooks/use-catalog.ts), [catalog-location.ts](src/lib/catalog-location.ts)                                                             | [catalog-location.test.ts](src/lib/catalog-location.test.ts), [catalog-return.mjs](scripts/verification/catalog-return.mjs)        |
| Tarjetas, miniaturas o imágenes al compartir un producto                             | [product-presentation.ts](src/lib/product-presentation.ts), [product-images.ts](src/lib/product-images.ts)                                                 | [product-presentation.test.ts](src/lib/product-presentation.test.ts), [product-images.test.ts](src/lib/product-images.test.ts)     |
| Carga, publicación, reintentos o limpieza de archivos de productos                   | [product-media.ts](src/lib/product-media.ts), [media.ts](src/lib/media.ts), [media-publication.ts](src/lib/media-publication.ts)                           | [media-upload.test.ts](src/lib/media-upload.test.ts), [product-media.test.ts](src/lib/product-media.test.ts)                       |
| Edición y guardado de secciones del sitio                                            | [site-settings.ts](src/lib/site-settings.ts), [site-section-store.ts](src/lib/site-section-store.ts), [supabase/migrations/](supabase/migrations/)         | [site-section-rules.test.ts](src/lib/site-section-rules.test.ts), [site-section-store.test.ts](src/lib/site-section-store.test.ts) |
| Lista de precios privada (`/lista/:token`), enlaces por cliente o métricas del panel | [price-list.ts](src/lib/price-list.ts), [site-metrics.ts](src/lib/site-metrics.ts), [supabase/migrations/](supabase/migrations/)                           | [price-list.test.ts](src/lib/price-list.test.ts), [PriceList.test.tsx](src/pages/PriceList.test.tsx)                               |
| Cuentas de vendedor y su pantalla de links                                           | [SellerWorkspace.tsx](src/components/admin/SellerWorkspace.tsx), [PriceListLinks.tsx](src/components/admin/PriceListLinks.tsx), [auth.ts](src/lib/auth.ts) | [Sellers.test.tsx](src/pages/Sellers.test.tsx), `bun run test:sql`                                                                 |

Los precios viven solo en Supabase: este repositorio es público, así que nunca se suben precios al código. La lista se carga desde el panel (Lista de precios → Subir lista CSV). Las fotos de la lista están en Supabase Storage (`product-images/price-list/`) y se suben desde el modal de cada equipo.

Los adaptadores de Supabase se conectan en [backend.ts](src/lib/backend.ts).

### 📚 Recursos Adicionales

- **Documentación de React**: [react.dev](https://react.dev)
- **Manual de TypeScript**: [typescriptlang.org](https://www.typescriptlang.org/docs)
- **Tailwind CSS**: [tailwindcss.com](https://tailwindcss.com)

---

## 📄 Licencia

Este proyecto es software propietario. Todos los derechos reservados.

## Acceso al panel de administración

El formulario usa usuario y contraseña con Supabase Auth. El usuario `admin` conserva su contraseña original; el identificador interno de Auth es `admin@panel.sanyilights.invalid`. Ese identificador no recibe correo ni se muestra en el formulario. El proveedor de email/contraseña debe estar habilitado y el registro público deshabilitado.

Las cuentas se crean desde un entorno de confianza con la API de administración de Auth; `scripts/panel-user.mjs` lo hace por vos (ver [docs/supabase-ops.md](docs/supabase-ops.md#cuentas-del-panel)). Para una cuenta adicional se usa `<usuario>@panel.sanyilights.invalid`, email confirmado y `app_metadata: { role: "admin", username: "<usuario>" }`. El usuario debe contener solo letras minúsculas, números, guiones o guiones bajos. La recuperación de contraseña se hace manualmente con la API de administración, sin envío de correo. Las claves de servicio nunca deben agregarse al frontend.

### Vendedores

Una cuenta con `app_metadata: { role: "seller", username: "<usuario>" }` entra por su propio login en `/vendedores` y ve solo **Mis links** (si entra por `/admin`, lo manda a `/vendedores`; un admin que entra por `/vendedores` va a `/admin`): crea links de la lista de precios (vencen en 7, 15 o 30 días), los manda por WhatsApp, los desactiva y ve qué miró cada cliente. No ve los links de otros vendedores ni edita nada más: las políticas RLS de todas las tablas exigen `role = 'admin'`, y los links pasan por `create_price_list_link`, `set_price_list_link_revoked` y `price_list_link_metrics`. Un vendedor puede crear hasta 30 links por día. Al publicar una lista nueva (`replace_price_list`), se invalidan todos los links anteriores y la vista previa de la carga indica cuántos siguen activos antes de publicar. En el panel, el admin ve de qué vendedor es cada link. Lo que el admin o un vendedor hace desde un link de cliente cuenta para ese link (queda marcado `from_panel`), pero no entra en las métricas del sitio; sin un link, su navegación no se registra.

Las cuentas de vendedor se crean, se resetean y se desactivan desde **Vendedores** en el panel. Crear usuarios de Auth requiere la service-role key, así que el panel llama a la Edge Function `panel-users` ([supabase/functions/panel-users](supabase/functions/panel-users/index.ts)), que verifica que quien llama sea admin y solo toca cuentas de vendedor. Las cuentas de admin se siguen manejando con `scripts/panel-user.mjs`.

El catálogo se puede leer públicamente. Los cambios del catálogo, las categorías, los archivos y la configuración requieren una sesión con rol de administrador, validada mediante RLS. La tabla de usuarios del login anterior queda cerrada a la API pública y su contraseña original fue retirada.

La migración que agregó Auth y las políticas RLS está en `supabase/migrations/`. El frontend que usa Auth debe publicarse junto con este cambio: una versión anterior del panel no puede usar las escrituras protegidas con sesión.

La función `save_site_section`, la única vía de escritura de las secciones del sitio, tiene una sola definición: `supabase/migrations/`. Replica las reglas de `src/lib/site-settings.ts`; `src/lib/site-section-rules.test.ts` falla si se desalinean.

La sección de clientes del inicio queda oculta hasta que un admin la activa con **Mostrar en el inicio** (pestaña Clientes), que guarda la clave `clients_visible`.

## Videos del admin

Los archivos MP4 se suben al bucket `product-videos` y se guarda su URL pública, con un nombre único y tipo `video/mp4`. Si una subida falla, el formulario conserva los archivos y no guarda un producto incompleto. Las pestañas Hero y Videos también permiten subir archivos MP4/WebM; la página de videos los reproduce directamente. Los límites de tamaño de Supabase siguen aplicando y sus errores se muestran al usuario.
