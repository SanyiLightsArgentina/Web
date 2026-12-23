/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_PUBLIC_SUPABASE_URL: string
  readonly VITE_PUBLIC_SUPABASE_ANON_KEY: string
  /** Cloudflare Worker media origin (#102), e.g. https://sanyi-api.<subdomain>.workers.dev. */
  readonly VITE_MEDIA_ORIGIN?: string
  /** Which Backend the site runs on; the Cloudflare one needs VITE_MEDIA_ORIGIN (#104). */
  readonly VITE_BACKEND?: 'supabase' | 'cloudflare'
  /** Commit SHA stamped at build time by `bun run build`; 'dev' elsewhere. */
  readonly VITE_RELEASE?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
