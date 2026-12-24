/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Cloudflare Worker origin for the API and media, e.g. https://sanyi-api.<subdomain>.workers.dev. */
  readonly VITE_MEDIA_ORIGIN?: string
  /** Commit SHA stamped at build time by `bun run build`; 'dev' elsewhere. */
  readonly VITE_RELEASE?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
