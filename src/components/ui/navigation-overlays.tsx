import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { ClipboardList, MessageCircle, Trash2, X } from 'lucide-react'
import type { MouseEvent } from 'react'
import { SearchDialog } from './search-dialog'
import { NavigationLinks } from './navigation-links'
import { useCatalog } from '@/hooks/use-catalog'
import { findProductByModel } from '@/lib/catalog'
import { primaryProductImage } from '@/lib/product-images'
import { useQuoteList } from '@/hooks/use-quote-list'
import { useWhatsAppContact } from '@/hooks/use-contact'

/** Overlays that are not needed to paint the navigation: loaded on hover or click. */
export function NavigationOverlays({
  searchOpen,
  onSearchOpenChange,
  quoteOpen,
  onQuoteOpenChange,
  menuOpen,
  onMenuOpenChange,
  onContact,
  onCloseAutoFocus,
}: {
  searchOpen: boolean
  onSearchOpenChange: (open: boolean) => void
  quoteOpen: boolean
  onQuoteOpenChange: (open: boolean) => void
  menuOpen: boolean
  onMenuOpenChange: (open: boolean) => void
  onContact: (event: MouseEvent) => void
  onCloseAutoFocus: (event: Event) => void
}) {
  const { items, remove, clear } = useQuoteList()
  const { openWhatsAppForModels } = useWhatsAppContact()
  const { products } = useCatalog()

  return (
    <>
      <SearchDialog
        open={searchOpen}
        onOpenChange={onSearchOpenChange}
        onCloseAutoFocus={onCloseAutoFocus}
      />
      <Sheet open={quoteOpen} onOpenChange={onQuoteOpenChange}>
        <SheetContent
          side="right"
          className="w-[360px] sm:w-[420px] flex flex-col"
          onCloseAutoFocus={onCloseAutoFocus}
        >
          <SheetHeader className="flex-shrink-0">
            <SheetTitle className="text-left">Lista de cotización</SheetTitle>
          </SheetHeader>
          <div className="flex-1 overflow-y-auto py-4 space-y-3">
            {items.map((model) => {
              const product = findProductByModel(products, model)
              return (
                <div
                  key={model}
                  className="animate-fade-up flex items-center gap-3 p-3 rounded-md border bg-background"
                >
                  <img
                    src={primaryProductImage(product, 'thumb')}
                    alt={product?.description || model}
                    className="w-16 h-16 rounded object-contain bg-muted"
                    onError={(event) => {
                      event.currentTarget.style.visibility = 'hidden'
                    }}
                  />
                  <div className="flex-1 min-w-0">
                    <div className="font-medium truncate">{product?.model || model}</div>
                    <div className="text-sm text-muted-foreground line-clamp-2">
                      {product?.description || 'Producto'}
                    </div>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => remove(model)}
                    aria-label={`Quitar ${model}`}
                  >
                    <X data-icon="inline-start" />
                  </Button>
                </div>
              )
            })}
            {items.length === 0 && (
              <div className="flex flex-col items-center justify-center gap-3 py-12 text-center">
                <div className="flex h-14 w-14 items-center justify-center rounded-full bg-muted text-muted-foreground">
                  <ClipboardList className="h-7 w-7" />
                </div>
                <div className="space-y-1">
                  <p className="font-medium">Tu lista está vacía</p>
                  <p className="text-sm text-muted-foreground">
                    Agregá productos para pedir una cotización.
                  </p>
                </div>
              </div>
            )}
          </div>
          <div className="flex-shrink-0 space-y-2 border-t pt-3">
            <Button
              className="w-full"
              onClick={() => {
                openWhatsAppForModels(items)
                onQuoteOpenChange(false)
              }}
              disabled={!items.length}
            >
              <MessageCircle data-icon="inline-start" />
              Enviar por WhatsApp
            </Button>
            <Button variant="secondary" className="w-full" onClick={clear} disabled={!items.length}>
              <Trash2 data-icon="inline-start" />
              Vaciar lista
            </Button>
          </div>
        </SheetContent>
      </Sheet>
      <Sheet open={menuOpen} onOpenChange={onMenuOpenChange}>
        <SheetContent
          side="right"
          className="w-[300px] sm:w-[400px] flex flex-col"
          onCloseAutoFocus={onCloseAutoFocus}
        >
          <SheetHeader className="flex-shrink-0">
            <SheetTitle className="text-left">Menú</SheetTitle>
          </SheetHeader>
          <div className="flex-1 overflow-y-auto py-6">
            <NavigationLinks
              layout="mobile"
              onContact={onContact}
              onNavigate={() => onMenuOpenChange(false)}
            />
          </div>
        </SheetContent>
      </Sheet>
    </>
  )
}
