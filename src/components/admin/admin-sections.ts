import {
  BarChart3,
  Building2,
  Contact,
  FolderOpen,
  ImagePlay,
  Package,
  ReceiptText,
  TrendingUp,
  UserRoundCheck,
  Video,
} from 'lucide-react'

export const adminSections = [
  {
    value: 'products',
    label: 'Productos',
    group: 'Catálogo',
    icon: Package,
    description: 'Organizá tus equipos y mantené el catálogo actualizado.',
  },
  {
    value: 'categories',
    label: 'Categorías',
    group: 'Catálogo',
    icon: FolderOpen,
    description: 'Organizá las categorías y elegí el orden en que aparecen en el sitio.',
  },
  {
    value: 'prices',
    label: 'Lista de precios',
    group: 'Catálogo',
    icon: ReceiptText,
    description: 'Subí precios y compartí links con tus clientes.',
  },
  {
    value: 'sellers',
    label: 'Vendedores',
    group: 'Catálogo',
    icon: UserRoundCheck,
    description: 'Cuentas para que tus vendedores manden la lista de precios a sus clientes.',
  },
  {
    value: 'hero',
    label: 'Hero',
    group: 'Contenido del sitio',
    icon: ImagePlay,
    description: 'Elegí las imágenes y los videos que dan la bienvenida a tu sitio.',
  },
  {
    value: 'videos',
    label: 'Videos',
    group: 'Contenido del sitio',
    icon: Video,
    description: 'Mostrá tus equipos en acción y administrá los videos de la web.',
  },
  {
    value: 'contact',
    label: 'Contacto',
    group: 'Contenido del sitio',
    icon: Contact,
    description: 'Mantené al día los datos con los que tus clientes se comunican.',
  },
  {
    value: 'clients',
    label: 'Clientes',
    group: 'Contenido del sitio',
    icon: Building2,
    description: 'Dale un lugar a las empresas que trabajan con Sanyi Lights.',
  },
  {
    value: 'metrics',
    label: 'Métricas',
    group: 'General',
    icon: TrendingUp,
    description: 'Visitas, qué miran y qué buscan en toda la web.',
  },
  {
    value: 'overview',
    label: 'Resumen',
    group: 'General',
    icon: BarChart3,
    description: 'Una mirada al contenido y los equipos de tu catálogo.',
  },
] as const

export type AdminSectionValue = (typeof adminSections)[number]['value']

// One import() per tab, shared by the lazy component and the intent preload so a
// hovered tab is already in the module cache when it opens.
const loadProductsTab = () => import('./ProductsTab')
const loadCategoryManager = () => import('@/components/ui/category-manager')
const loadPriceListTab = () => import('./PriceListTab')
const loadSellersTab = () => import('./SellersTab')
const loadSiteContentTab = () => import('./SiteContentTab')
const loadClientsTab = () => import('./ClientsTab')
const loadMetricsTab = () => import('./MetricsTab')
const loadAdminStats = () => import('@/components/ui/admin-stats')

export const adminTabLoaders = {
  products: loadProductsTab,
  categories: loadCategoryManager,
  prices: loadPriceListTab,
  sellers: loadSellersTab,
  hero: loadSiteContentTab,
  videos: loadSiteContentTab,
  contact: loadSiteContentTab,
  clients: loadClientsTab,
  metrics: loadMetricsTab,
  overview: loadAdminStats,
} satisfies Record<AdminSectionValue, () => Promise<object>>

const isAdminSection = (value: string): value is AdminSectionValue =>
  Object.hasOwn(adminTabLoaders, value)

/** Start downloading a tab without opening it. A failed preload must not surface. */
export function warmAdminTab(value: string) {
  if (isAdminSection(value)) {
    void adminTabLoaders[value]().catch(() => {})
  }
}
