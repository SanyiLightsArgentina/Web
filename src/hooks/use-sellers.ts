import { useQuery } from '@tanstack/react-query'
import { useBackend } from '@/hooks/use-backend'
import { useAdminWrite } from '@/hooks/use-admin-write'
import { sellerAccountsQueryOptions } from '@/lib/query-options'

/** Seller accounts for the admin Vendedores tab. */
export function useSellerAccounts() {
  const backend = useBackend()
  const { sellers: store } = backend
  const { tryRun, isSaving } = useAdminWrite()
  const sellers = useQuery(sellerAccountsQueryOptions(backend))
  return {
    sellers,
    isSaving,
    create: (username: string) =>
      tryRun('seller', 'Cuenta creada', () => store.create(username.trim().toLowerCase())),
    resetPassword: (username: string) =>
      tryRun('seller', 'Contraseña nueva creada', () => store.resetPassword(username)),
    setDisabled: (username: string, disabled: boolean) =>
      tryRun('seller', disabled ? 'Cuenta desactivada' : 'Cuenta reactivada', () =>
        store.setDisabled(username, disabled),
      ),
  }
}
