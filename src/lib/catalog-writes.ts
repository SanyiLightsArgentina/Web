import type { Product } from '@/data/products'
import type { Category } from '@/lib/catalog'

export interface ProductDraft extends Omit<Product, 'created_at' | 'updated_at'> {
  id?: number
}

export interface CatalogWriteStore {
  insertProduct(input: ProductDraft): Promise<Product>
  updateProduct(id: number, updates: Partial<Product>): Promise<Product>
  deleteProduct(id: number): Promise<void>
  insertCategory(name: string): Promise<Category>
  updateCategory(id: number, name: string): Promise<Category>
  deleteCategory(id: number): Promise<void>
}

export class CatalogWriteError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'CatalogWriteError'
  }
}

/** The row body never carries identity or server-managed timestamps. */
export function productWritePayload(
  input: ProductDraft,
): Omit<Product, 'id' | 'created_at' | 'updated_at'> {
  const { id: _id, ...payload } = input as ProductDraft & {
    created_at?: string
    updated_at?: string
  }
  const { created_at: _createdAt, updated_at: _updatedAt, ...row } = payload
  return row
}
