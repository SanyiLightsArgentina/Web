import { createFileRoute } from '@tanstack/react-router'
import SellersRoute from '@/pages/Sellers'

export const Route = createFileRoute('/vendedores')({ component: SellersRoute })
