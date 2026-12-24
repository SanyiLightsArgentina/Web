import type { SellerAccount } from '@sanyi/core/sellers'

/** Seller accounts. New and reset passwords are returned once and never stored. */
export interface SellerAccountsStore {
  list(): Promise<Array<SellerAccount>>
  create(username: string): Promise<{ seller: SellerAccount; password: string }>
  resetPassword(username: string): Promise<string>
  setDisabled(username: string, disabled: boolean): Promise<void>
}
