import { createContext, useContext, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import type { Product } from '@sanyi/core/catalog'
import { useCatalog } from './use-catalog'
import { useCatalogWrites } from './use-catalog-writes'
import { useAdminWrite } from './use-admin-write'
import { useBackend } from './use-backend'
import { toast } from './use-toast'
import { applyCatalogQuery } from '@/lib/catalog'
import { summarizeCatalog } from '@/lib/product-presentation'
import { createProductMediaPublishing, ProductMediaUploadError } from '@/lib/product-media'
import type { ProductDetailsDraft, ProductMedia } from '@/lib/product-media'

function useProductAdminState() {
  const catalog = useCatalog()
  const writes = useCatalogWrites()
  const { serialize, isLocked } = useAdminWrite()
  const { media } = useBackend()
  const publishing = useMemo(() => createProductMediaPublishing(media), [media])
  type Editor = { product?: Product; session: ReturnType<typeof publishing.start> }
  const [editor, setEditor] = useState<Editor | null>(null)
  const [searchTerm, onSearchChange] = useState('')
  const [selectedCategoryId, onCategoryChange] = useState<number | null>(null)
  const [deleteProductConfirmation, onDeleteProduct] = useState<Product | null>(null)

  const openEditor = (product?: Product) => {
    if (isLocked() || (editor && editor.product === product)) {
      return
    }
    void editor?.session.discard()
    setEditor({ product, session: publishing.start(product) })
  }
  const onCancelForm = () => {
    if (isLocked()) {
      return
    }
    setEditor(null)
    void editor?.session.discard()
  }
  const visibleProducts = useMemo(
    () => applyCatalogQuery(catalog.products, { text: searchTerm, categoryId: selectedCategoryId }),
    [catalog.products, searchTerm, selectedCategoryId],
  )
  const summary = useMemo(
    () => summarizeCatalog(catalog.products, catalog.categories),
    [catalog.products, catalog.categories],
  )

  return {
    categories: catalog.categories,
    summary,
    visibleProducts,
    loading: !catalog.isLoaded,
    error: catalog.error?.message ?? null,
    onRetry: catalog.refetch,
    isSaving: writes.isSaving,
    lastSaved: writes.lastSaved,
    editingProduct: editor?.product ?? null,
    isAddingProduct: editor !== null && !editor.product,
    searchTerm,
    selectedCategoryId,
    onSearchChange,
    onCategoryChange,
    onCancelForm,
    onDeleteProduct,
    deleteProductConfirmation,
    onAddProduct: () => openEditor(),
    onEditProduct: openEditor,
    onSaveProduct: async (details: ProductDetailsDraft, media: ProductMedia) => {
      if (!editor) {
        return
      }
      const editingId = editor.product?.id
      // One serialized action: uploads, write and media retirement share the busy state.
      const result = await serialize(() =>
        editor.session.publish(details, media, (draft) =>
          editingId
            ? writes.updateProduct(editingId, draft, draft.model)
            : writes.addProduct(draft),
        ),
      )
      if (result.ok) {
        setEditor(null)
      } else if (result.error instanceof ProductMediaUploadError) {
        toast({
          title: 'No se pudo subir el archivo',
          description: result.error.message,
          variant: 'destructive',
        })
      }
    },
    cancelDeleteProduct: () => {
      if (!isLocked()) {
        onDeleteProduct(null)
      }
    },
    confirmDeleteProduct: async () => {
      if (!deleteProductConfirmation) {
        return
      }
      const deleted = deleteProductConfirmation
      const id = deleted.id
      if (!id) {
        toast({
          title: 'Error',
          description: 'No se puede eliminar el producto: ID no encontrado',
          variant: 'destructive',
        })
        return
      }
      const result = await serialize(() =>
        publishing.remove(deleted, () => writes.deleteProduct(id, deleted.model)),
      )
      if (result.ok) {
        onDeleteProduct(null)
      }
    },
  }
}

const ProductAdminContext = createContext<ReturnType<typeof useProductAdminState> | null>(null)

export function ProductAdminProvider({ children }: { children: ReactNode }) {
  const value = useProductAdminState()
  return <ProductAdminContext.Provider value={value}>{children}</ProductAdminContext.Provider>
}

export function useProductAdmin() {
  const value = useContext(ProductAdminContext)
  if (!value) {
    throw new Error('ProductAdminProvider is required')
  }
  return value
}
