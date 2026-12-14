import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { serveMedia } from './media.js'

const storefrontOrigin =
  /^https:\/\/(?:sanyilights\.com\.ar|sanyilights(?:-[a-z0-9]+)*-husseymarcos\.vercel\.app)$/
const mediaMethods = ['GET', 'HEAD', 'OPTIONS']
const app = new Hono({ getPath: (request) => new URL(request.url).pathname })

app.notFound(() => new Response(null, { status: 404 }))
app.get('/health', (c) => {
  if (c.req.raw.method !== 'GET') {
    return c.notFound()
  }
  return c.json({ ok: true }, 200, { 'Cache-Control': 'no-store' })
})

app.all('/media', (c) => c.notFound())
app.use('/media/*', async (c, next) => {
  await next()
  if (!c.res.headers.has('Cache-Control')) {
    c.header('Cache-Control', 'no-store')
  }
})
app.use(
  '/media/*',
  cors({
    origin: (origin) => (storefrontOrigin.test(origin) ? origin : undefined),
    allowMethods: mediaMethods,
    allowHeaders: ['Range', 'If-Range'],
    exposeHeaders: ['Accept-Ranges', 'Content-Range', 'ETag'],
  }),
)
app.get('/media/*', (c) => {
  let waitUntil
  try {
    waitUntil = (promise) => c.executionCtx.waitUntil(promise)
  } catch {
    waitUntil = undefined
  }
  return serveMedia(c.req.raw, c.env.MEDIA, { waitUntil })
})
app.all(
  '/media/*',
  () => new Response(null, { status: 405, headers: { Allow: mediaMethods.join(', ') } }),
)

export default app
