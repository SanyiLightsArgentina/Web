import { AdminNavigation } from '@/components/admin/AdminNavigation'
import { adminSections } from '@/components/admin/admin-sections'
import { ClientsTab } from '@/components/admin/ClientsTab'
import { SiteContentTab } from '@/components/admin/SiteContentTab'
import { useState, useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { Tabs, TabsContent } from '@/components/ui/tabs'
import { CategoryManager } from '@/components/ui/category-manager'
import { AdminStats } from '@/components/ui/admin-stats'
import { useSEO } from '@/hooks/useSEO'
import { ProductAdminProvider } from '@/hooks/use-product-admin'
import { AdminWriteProvider } from '@/hooks/use-admin-write'
import { useAdminSession } from '@/hooks/use-admin-session'
import { LoginForm } from '@/components/admin/LoginForm'
import { AdminHeader } from '@/components/admin/AdminHeader'
import { ProductsTab } from '@/components/admin/ProductsTab'
import { PriceListTab } from '@/components/admin/PriceListTab'
import { MetricsTab } from '@/components/admin/MetricsTab'
import { SellerWorkspace } from '@/components/admin/SellerWorkspace'
import { SellersTab } from '@/components/admin/SellersTab'
import { setTrackingOptOut } from '@/lib/site-metrics'
import { queryKeys } from '@/lib/queries'

const PANEL_QUERIES = [
  queryKeys.priceListLinks,
  queryKeys.priceListItems,
  queryKeys.priceListSettings,
  queryKeys.sellers,
  ['link-metrics'],
  ['site-metrics'],
]

export default function AdminRoute() {
  useSEO({ title: 'Administración', description: 'Panel de administración', noIndex: true })
  const session = useAdminSession()
  const queryClient = useQueryClient()
  // Panel reads depend on who is signed in (a seller only sees their own links): never let
  // one account's cached data show up for the next one on the same browser.
  useEffect(() => {
    if (session.status === 'signed-out') {
      for (const queryKey of PANEL_QUERIES) {
        queryClient.removeQueries({ queryKey })
      }
    }
  }, [session.status, queryClient])
  // Visits from an admin's or seller's browser are not customer traffic.
  useEffect(() => {
    if (session.status === 'signed-in') {
      setTrackingOptOut(true)
    }
  }, [session.status])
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
  if (session.user.role === 'seller') {
    return (
      <AdminWriteProvider>
        <SellerWorkspace username={session.user.username} onLogout={session.logout} />
      </AdminWriteProvider>
    )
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
  const [searchParams, setSearchParams] = useSearchParams()
  const initialTab = adminSections.some((s) => s.value === searchParams.get('tab'))
    ? searchParams.get('tab')
    : 'products'
  const [activeTab, setActiveTab] = useState(initialTab)
  const handleTabChange = (next: string) => {
    setActiveTab(next)
    const updated = new URLSearchParams(searchParams)
    updated.set('tab', next)
    setSearchParams(updated, { replace: true })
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
        <AdminNavigation />
        <div className="min-w-0">
          <AdminHeader onLogout={onLogout} section={activeSection.label} />
          <main className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
            <div className="mb-7">
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight mb-2">
                {activeSection.label}
              </h1>
              <p className="text-sm text-muted-foreground">{activeSection.description}</p>
            </div>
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
          </main>
        </div>
      </Tabs>
    </div>
  )
}
