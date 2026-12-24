import { Navigate } from '@tanstack/react-router'
import { LoginForm } from '@/components/admin/LoginForm'
import { SellerWorkspace } from '@/components/admin/SellerWorkspace'
import { AdminWriteProvider } from '@/hooks/use-admin-write'
import { useAdminSession } from '@/hooks/use-admin-session'
import { useSEO } from '@/hooks/useSEO'
import { ADMIN_PATH } from '@/lib/auth'

/** Sellers' own entry, apart from /admin: their login and, once in, their links. */
export default function SellersRoute() {
  useSEO({ title: 'Vendedores', description: 'Acceso de vendedores', noIndex: true })
  const session = useAdminSession()
  if (session.status === 'loading') {
    return (
      <div role="status" className="min-h-screen grid place-items-center">
        Cargando sesión...
      </div>
    )
  }
  if (session.status === 'signed-out' || !session.user) {
    return (
      <LoginForm audience="seller" onAuthenticate={session.login} loading={session.isLoggingIn} />
    )
  }
  if (session.user.role === 'admin') {
    return <Navigate to={ADMIN_PATH} replace />
  }
  return (
    <AdminWriteProvider>
      <SellerWorkspace username={session.user.username} onLogout={session.logout} />
    </AdminWriteProvider>
  )
}
