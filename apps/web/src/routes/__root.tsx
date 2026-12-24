import { createRootRouteWithContext } from '@tanstack/react-router'
import type { QueryClient } from '@tanstack/react-query'
import type { Backend } from '@/lib/backend'
import App from '@/App'

export interface RouterContext {
  backend: Backend
  queryClient: QueryClient
}

export const Route = createRootRouteWithContext<RouterContext>()({ component: App })
