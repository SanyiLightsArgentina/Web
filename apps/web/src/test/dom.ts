import { GlobalRegistrator } from '@happy-dom/global-registrator'

GlobalRegistrator.register()

// Tests never hit the network; media URLs only need a stable origin.
process.env.VITE_MEDIA_ORIGIN ||= 'http://localhost:54321'
