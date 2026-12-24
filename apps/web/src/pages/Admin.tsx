import { AdminNavigation } from '@/components/admin/AdminNavigation'
import { adminSections, adminTabLoaders } from '@/components/admin/admin-sections'
import { useState, useEffect, lazy, Suspense } from 'react'
import { Navigate, useNavigate, useSearch } from '@tanstack/react-router'
import { Tabs, TabsContent } from '@/components/ui/tabs'
import { useSEO } from '@/hooks/useSEO'
import { ProductAdminProvider } from '@/hooks/use-product-admin'
import { AdminWriteProvider } from '@/hooks/use-admin-write'
import { useAdminSession } from '@/hooks/use-admin-session'
import { LoginForm } from '@/components/admin/LoginForm'
import { AdminHeader } from '@/components/admin/AdminHeader'
import { SELLER_PATH } from '@/lib/auth'

// Admin tabs are tools, not part of signing in: each one loads when its tab opens.
const ProductsTab = lazy(() =>
  adminTabLoaders.products().then((module) => ({ default: module.ProductsTab })),
)
const CategoryManager = lazy(() =>
  adminTabLoaders.categories().then((module) => ({ default: module.CategoryManager })),
)
const PriceListTab = lazy(() =>
  adminTabLoaders.prices().then((module) => ({ default: module.PriceListTab })),
)
const SellersTab = lazy(() =>
  adminTabLoaders.sellers().then((module) => ({ default: module.SellersTab })),
)
const SiteContentTab = lazy(() =>
  adminTabLoaders.hero().then((module) => ({ default: module.SiteContentTab })),
)
const ClientsTab = lazy(() =>
  adminTabLoaders.clients().then((module) => ({ default: module.ClientsTab })),
)
const MetricsTab = lazy(() =>
  adminTabLoaders.metrics().then((module) => ({ default: module.MetricsTab })),
)
const AdminStats = lazy(() =>
  adminTabLoaders.overview().then((module) => ({ default: module.AdminStats })),
)

function AdminTabLoading() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex items-center gap-3 rounded-xl border bg-white p-5 text-sm text-muted-foreground"
    >
      <span
        className="h-5 w-5 animate-spin rounded-full border-2 border-primary border-t-transparent"
        aria-hidden="true"
      />
      Cargando sección...
    </div>
  )
}

export default function AdminRoute() {
  useSEO({ title: 'Administración', description: 'Panel de administración', noIndex: true })
  const session = useAdminSession()
  if (session.status === 'loading') {
    return (
      <div role="status" className="min-h-screen grid place-items-center">
        Cargando sesión...
      </div>
    )
  }
  if (session.status === 'signed-out' || !session.user) {
    return <LoginForm onAuthenticate={session.login} loading={session.isLoggingIn} />
  }
  // Sellers have their own login; one who signs in here lands on it, already signed in.
  if (session.user.role === 'seller') {
    return <Navigate to={SELLER_PATH} replace />
  }
  return (
    <AdminWriteProvider>
      <ProductAdminProvider>
        <AdminWorkspace onLogout={session.logout} />
      </ProductAdminProvider>
    </AdminWriteProvider>
  )
}

function AdminWorkspace({ onLogout }: { onLogout: () => Promise<void> }) {
  const [desktopNavigation, setDesktopNavigation] = useState(
    () => window.matchMedia('(min-width: 1024px)').matches,
  )
  useEffect(() => {
    const query = window.matchMedia('(min-width: 1024px)')
    const update = () => setDesktopNavigation(query.matches)
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])
  const search = useSearch({ from: '/admin' })
  const navigate = useNavigate()
  const initialTab = adminSections.find((s) => s.value === search.tab)?.value ?? 'products'
  const [activeTab, setActiveTab] = useState<string>(initialTab)
  const handleTabChange = (next: string) => {
    setActiveTab(next)
    void navigate({
      to: '/admin',
      search: { ...search, tab: next },
      replace: true,
      resetScroll: false,
    })
  }
  const activeSection =
    adminSections.find((section) => section.value === activeTab) || adminSections[0]
  return (
    <div className="min-h-screen bg-muted/30">
      <Tabs
        orientation={desktopNavigation ? 'vertical' : 'horizontal'}
        value={activeTab}
        onValueChange={handleTabChange}
        className="min-h-svh lg:grid lg:grid-cols-[232px_minmax(0,1fr)]"
      >
        <AdminNavigation activeValue={activeTab} onSelect={handleTabChange} onLogout={onLogout} />
        <div className="min-w-0">
          <AdminHeader onLogout={onLogout} section={activeSection.label} />
          <main className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-8">
            <div className="mb-5 sm:mb-7">
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight mb-1.5 sm:mb-2">
                {activeSection.label}
              </h1>
              <p className="text-sm text-muted-foreground">{activeSection.description}</p>
            </div>
            <Suspense fallback={<AdminTabLoading />}>
              <TabsContent value="products">
                <ProductsTab />
              </TabsContent>
              <TabsContent value="categories" className="space-y-6">
                <CategoryManager />
              </TabsContent>
              <TabsContent value="prices">
                <PriceListTab />
              </TabsContent>
              <TabsContent value="sellers">
                <SellersTab />
              </TabsContent>
              <TabsContent value="metrics">
                <MetricsTab />
              </TabsContent>
              {(['hero', 'videos', 'contact'] as const).map((section) => (
                <TabsContent key={section} value={section}>
                  <SiteContentTab section={section} />
                </TabsContent>
              ))}
              <TabsContent value="clients">
                <ClientsTab />
              </TabsContent>
              <TabsContent value="overview" className="space-y-6">
                <AdminStats />
              </TabsContent>
            </Suspense>
          </main>
        </div>
      </Tabs>
    </div>
  )
}
