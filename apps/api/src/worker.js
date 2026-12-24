import { drizzle } from 'drizzle-orm/d1'
import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { api } from './api.js'
import { panelUserFromRequest } from './auth.js'
import { handleMediaWrite } from './media-write.js'
import { serveMedia } from './media.js'

const storefrontOrigin =
  /^https?:\/\/(?:sanyilights\.com\.ar|sanyilights(?:-[a-z0-9]+)*-husseymarcos\.vercel\.app|localhost:\d+)$/
const mediaMethods = ['GET', 'HEAD', 'OPTIONS', 'PUT', 'DELETE']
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
    allowHeaders: ['Range', 'If-Range', 'Authorization', 'Content-Type', 'X-Cache-Control'],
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
const writeMedia = (c) =>
  handleMediaWrite(c.req.raw, c.env.MEDIA, {
    authorize: async (request) => {
      const user = await panelUserFromRequest(request, c.env, drizzle(c.env.DB))
      return user?.role === 'admin' ? user : null
    },
  })
app.put('/media/*', writeMedia)
app.delete('/media/*', writeMedia)
app.all(
  '/media/*',
  () =>
    new Response(null, {
      status: 405,
      headers: { Allow: mediaMethods.join(', '), 'Cache-Control': 'no-store' },
    }),
)

// D1-backed API (#103): auth, catalog, price list, metrics, sellers. Mounted
// after the media routes: its CORS middleware matches every path, and would
// answer their preflights without the headers uploads send.
app.route('/', api)

export default app
