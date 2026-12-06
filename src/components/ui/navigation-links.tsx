import type { MouseEvent } from 'react'
import { useLocation } from '@tanstack/react-router'
import { Link } from '@/components/ui/app-link'
import { ChevronDown } from 'lucide-react'
import { Button } from './button'
import { useCategories } from '@/hooks/use-catalog'
import { catalogHref } from '@/lib/catalog-location'
import { prefetchRoute } from '@/lib/route-prefetch'

const entries = [
  { path: '/', label: 'Inicio' },
  { path: '/productos', label: 'Productos' },
  { path: '/about', label: 'Sobre Nosotros' },
  { path: '/videos', label: 'Videos' },
  { path: '/soporte', label: 'Soporte' },
  { path: '#contacto', label: 'Contacto' },
]

export function NavigationLinks({
  layout,
  onNavigate,
  onContact,
}: {
  layout: 'desktop' | 'mobile'
  onNavigate?: () => void
  onContact: (event: MouseEvent) => void
}) {
  const { pathname } = useLocation()
  const { categories } = useCategories()
  const mobile = layout === 'mobile'
  const active = (path: string) => (path === '/' ? pathname === '/' : pathname.startsWith(path))
  const categoryLinks = [
    { key: 'all', label: 'Todos', to: catalogHref() },
    ...categories.map((c) => ({ key: String(c.id), label: c.name, to: catalogHref(c.name) })),
  ]
  return (
    <div className={mobile ? 'flex flex-col gap-4' : 'hidden xl:flex items-center gap-8'}>
      {entries.map((entry, index) => {
        const selected = active(entry.path)
        const staggerStyle = mobile ? { animationDelay: `${index * 40}ms` } : undefined
        const mobileLinkClass = `animate-fade-up flex items-center px-3 py-2 text-lg font-medium rounded-md transition-colors ${selected ? 'bg-primary text-white' : 'hover:bg-muted'}`
        const desktopLinkClass = `group relative px-4 py-2 rounded-md transition-colors duration-200 ${selected ? 'bg-primary text-white' : 'text-white hover:bg-white/20'}`
        const underline =
          !mobile && !selected ? (
            <span
              aria-hidden="true"
              className="absolute left-4 right-4 bottom-0.5 h-0.5 origin-left scale-x-0 bg-primary transition-transform duration-200 ease-out group-hover:scale-x-100 group-focus-visible:scale-x-100"
            />
          ) : null
        if (entry.path === '#contacto') {
          return (
            <a
              key={entry.path}
              href={entry.path}
              className={mobile ? mobileLinkClass : desktopLinkClass}
              style={staggerStyle}
              onClick={(event) => {
                onContact(event)
                onNavigate?.()
              }}
            >
              {entry.label}
              {underline}
            </a>
          )
        }
        if (entry.path !== '/productos') {
          return (
            <Link
              key={entry.path}
              to={entry.path}
              className={mobile ? mobileLinkClass : desktopLinkClass}
              style={staggerStyle}
              onMouseEnter={() => prefetchRoute(entry.path)}
              onFocus={() => prefetchRoute(entry.path)}
              onClick={onNavigate}
            >
              {entry.label}
              {underline}
            </Link>
          )
        }
        return (
          <div
            key={entry.path}
            className={mobile ? 'animate-fade-up flex flex-col gap-2' : 'group relative'}
            style={staggerStyle}
          >
            {mobile ? (
              <div
                className={`px-3 py-2 text-lg font-medium ${selected ? 'text-primary' : 'text-muted-foreground'}`}
              >
                {entry.label}
              </div>
            ) : (
              <Button
                variant="ghost"
                className={`flex items-center gap-1 px-4 py-2 rounded-md transition-colors duration-200 ${selected ? 'bg-primary text-white' : 'text-white hover:bg-white/20'}`}
              >
                {entry.label}
                <ChevronDown data-icon="inline-end" />
              </Button>
            )}
            <div
              className={
                mobile
                  ? 'flex flex-col gap-1'
                  : 'absolute top-full left-0 mt-1 w-48 bg-white rounded-md shadow-lg border border-gray-200 opacity-0 invisible group-hover:opacity-100 group-hover:visible group-focus-within:opacity-100 group-focus-within:visible transition-all duration-200'
              }
            >
              {categoryLinks.map((category) => (
                <Link
                  key={category.key}
                  to={category.to}
                  onClick={onNavigate}
                  onMouseEnter={() => prefetchRoute(category.to)}
                  onFocus={() => prefetchRoute(category.to)}
                  className={
                    mobile
                      ? 'flex items-center px-6 py-2 text-base hover:bg-muted rounded-md transition-colors w-full text-left'
                      : 'block w-full text-left px-4 py-2 text-sm text-gray-700 hover:bg-gray-100 transition-colors first:rounded-t-md last:rounded-b-md'
                  }
                >
                  {category.label}
                </Link>
              ))}
            </div>
          </div>
        )
      })}
    </div>
  )
}
