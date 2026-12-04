import { useQuery } from '@tanstack/react-query'
import { useBackend } from '@/hooks/use-backend'
import { useAdminWrite } from '@/hooks/use-admin-write'
import { queryKeys } from '@/lib/queries'

/** Seller accounts for the admin Vendedores tab. */
export function useSellerAccounts() {
  const store = useBackend().sellers
  const { tryRun, isSaving } = useAdminWrite()
  const sellers = useQuery({ queryKey: queryKeys.sellers, queryFn: () => store.list() })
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
