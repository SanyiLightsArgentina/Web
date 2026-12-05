/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_PUBLIC_SUPABASE_URL: string
  readonly VITE_PUBLIC_SUPABASE_ANON_KEY: string
  /** Commit SHA stamped at build time by `bun run build`; 'dev' elsewhere. */
  readonly VITE_RELEASE?: string
  /** 'react-dom' (default) or 'redact' when the Redact build script is used. */
  readonly VITE_RENDERER?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
