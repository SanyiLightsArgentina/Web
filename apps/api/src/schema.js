// D1 schema (#103): the nine Supabase tables ported to SQLite, mirroring
// supabase/migrations. Postgres arrays/jsonb become JSON text; booleans
// become 0/1 integers; timestamps stay ISO strings. Panel accounts live in
// `users` with PBKDF2 password hashes (see auth.js) — Supabase Auth users
// cannot migrate hashes, so #104/#105 re-issue panel passwords at cutover.
import { index, integer, primaryKey, real, sqliteTable, text } from 'drizzle-orm/sqlite-core'

const booleanInt = (name) => integer(name, { mode: 'boolean' })
const jsonText = (name) => text(name, { mode: 'json' })

export const users = sqliteTable(
  'users',
  {
    id: text('id').primaryKey(),
    username: text('username').notNull().unique(),
    passwordHash: text('password_hash').notNull(),
    role: text('role').notNull(),
    disabled: booleanInt('disabled').notNull().default(false),
    createdAt: text('created_at').notNull(),
    lastSignInAt: text('last_sign_in_at'),
  },
  (table) => [index('idx_users_role').on(table.role)],
)

export const categories = sqliteTable('categories', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull().unique(),
  createdAt: text('created_at').notNull(),
})

export const products = sqliteTable(
  'products',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    model: text('model').notNull().unique(),
    description: text('description').notNull(),
    images: jsonText('images').notNull().default([]),
    contents: jsonText('contents').notNull().default([]),
    videos: jsonText('videos').notNull().default([]),
    isNew: booleanInt('new').notNull().default(false),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    technicalDescription: text('technical_description'),
    categoryId: integer('category_id'),
  },
  (table) => [
    index('idx_products_category_id').on(table.categoryId),
    index('idx_products_created_at').on(table.createdAt),
    index('idx_products_new').on(table.isNew),
  ],
)

export const siteSettings = sqliteTable('site_settings', {
  key: text('key').primaryKey(),
  value: jsonText('value').notNull(),
  updatedAt: text('updated_at').notNull(),
})

export const priceListItems = sqliteTable(
  'price_list_items',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    sort: integer('sort').notNull().default(0),
    sector: text('sector').notNull(),
    family: text('family').notNull(),
    name: text('name').notNull(),
    model: text('model').notNull().default(''),
    price: real('price'),
    isNew: booleanInt('is_new').notNull().default(false),
    image: text('image').notNull().default(''),
    updatedAt: text('updated_at').notNull(),
    pricePer: text('price_per').notNull().default(''),
    packType: text('pack_type').notNull().default(''),
    packQty: integer('pack_qty'),
    packArea: real('pack_area'),
  },
  (table) => [index('idx_price_list_items_sort_id').on(table.sort, table.id)],
)

export const priceListLinks = sqliteTable(
  'price_list_links',
  {
    id: text('id').primaryKey(),
    token: text('token').notNull().unique(),
    label: text('label').notNull(),
    createdAt: text('created_at').notNull(),
    revokedAt: text('revoked_at'),
    expiresAt: text('expires_at'),
    invalidated: booleanInt('invalidated').notNull().default(false),
    createdBy: text('created_by'),
    seller: text('seller'),
  },
  (table) => [
    index('price_list_links_created_by').on(table.createdBy),
    index('price_list_links_created_at').on(table.createdAt),
  ],
)

export const priceListSettings = sqliteTable('price_list_settings', {
  id: integer('id').primaryKey(),
  updatedOn: text('updated_on').notNull(),
  sectors: jsonText('sectors').notNull().default([]),
})

export const siteEvents = sqliteTable(
  'site_events',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    createdAt: text('created_at').notNull(),
    kind: text('kind').notNull(),
    source: text('source').notNull().default('site'),
    productId: integer('product_id'),
    itemId: integer('item_id'),
    query: text('query'),
    results: integer('results'),
    linkId: text('link_id'),
    sessionId: text('session_id'),
    page: text('page'),
    channel: text('channel'),
    itemLabel: text('item_label'),
    fromPanel: booleanInt('from_panel').notNull().default(false),
  },
  (table) => [
    index('site_events_created_at').on(table.createdAt),
    index('site_events_link_id').on(table.linkId),
  ],
)

export const webVitalsDaily = sqliteTable(
  'web_vitals_daily',
  {
    day: text('day').notNull(),
    route: text('route').notNull(),
    release: text('release').notNull(),
    renderer: text('renderer').notNull(),
    metric: text('metric').notNull(),
    attribution: text('attribution').notNull().default(''),
    samples: integer('samples').notNull(),
    buckets: jsonText('buckets').notNull(),
  },
  (table) => [
    primaryKey({
      columns: [
        table.day,
        table.route,
        table.release,
        table.renderer,
        table.metric,
        table.attribution,
      ],
    }),
  ],
)
