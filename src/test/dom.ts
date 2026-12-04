import { GlobalRegistrator } from '@happy-dom/global-registrator'

GlobalRegistrator.register()

// Supabase throws at import time when these are missing; tests never hit the network.
process.env.VITE_PUBLIC_SUPABASE_URL ||= 'http://localhost:54321'
process.env.VITE_PUBLIC_SUPABASE_ANON_KEY ||= 'test-anon-key'
