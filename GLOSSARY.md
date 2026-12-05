# Sanyi Lights

Catálogo de equipos de iluminación profesional y su contenido público.

## Language

**Product**: Un modelo de equipo de iluminación ofrecido por Sanyi Lights.

**Product media**: Imágenes, documentos y videos de un Product. Durante la edición forman parte del borrador. El material queda publicado cuando el Product guardado lo referencia.

**Category**: Una agrupación de Products por tipo de equipo.

**Site section**: Un conjunto de contenido administrable del sitio: Hero, videos, contacto, clientes u orden de categorías.

**Price list**: Lista privada de precios y embalajes por sector y familia, accesible solo mediante un enlace activo por cliente.

**Price-list link**: Enlace con token único por cliente que habilita la lectura de la Price list, permite medir su actividad y puede revocarse individualmente. Vence a los 7 días por defecto (7, 15 o 30 al crearlo); solo un admin puede crear uno que no vence. Publicar una lista nueva invalida todos los links anteriores. Cada vendedor genera uno nuevo con los precios actuales.

**Seller**: Cuenta del panel con rol `seller`. Entra por su propio login en `/vendedores`, no por `/admin`. Crea Price-list links para sus clientes, los desactiva y ve las métricas de esos links; no ve ni edita nada más.

**Site metrics**: Eventos agregados de tráfico del sitio y actividad por Price-list link consultados desde el panel.
