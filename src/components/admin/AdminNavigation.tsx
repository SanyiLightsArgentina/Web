import { Fragment, useEffect, useState } from 'react'
import { Link } from '@/components/ui/app-link'
import { ArrowUpRight, LogOut, Menu } from 'lucide-react'
import { adminSections, warmAdminTab } from './admin-sections'
import { TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Button } from '@/components/ui/button'
import { toast } from '@/hooks/use-toast'
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet'
import logo from '@/assets/logo.png'

interface AdminNavigationProps {
  activeValue: string
  onSelect: (value: string) => void
  onLogout: () => Promise<void>
}

export function AdminNavigation({ activeValue, onSelect, onLogout }: AdminNavigationProps) {
  const [menuOpen, setMenuOpen] = useState(false)
  const activeSection =
    adminSections.find((section) => section.value === activeValue) ?? adminSections[0]

  useEffect(() => {
    if (!menuOpen) {
      return
    }
    const query = window.matchMedia('(min-width: 1024px)')
    const close = () => {
      if (query.matches) {
        setMenuOpen(false)
      }
    }
    close()
    query.addEventListener('change', close)
    return () => query.removeEventListener('change', close)
  }, [menuOpen])

  return (
    <aside className="sticky top-0 z-30 min-w-0 border-b bg-white lg:border-b-0 lg:border-r lg:h-svh lg:flex lg:flex-col">
      <div className="border-b border-border/70 bg-white/95 backdrop-blur lg:hidden">
        <div className="flex h-16 items-center gap-2 px-4">
          <Link to="/" className="flex min-w-0 items-center gap-2.5">
            <img src={logo} alt="Sanyi Lights" className="h-9 w-12 shrink-0 object-contain" />
            <span className="min-w-0">
              <span className="block truncate text-sm font-bold tracking-tight">Sanyi Lights</span>
              <span className="block truncate text-[11px] text-muted-foreground">
                {activeSection.label}
              </span>
            </span>
          </Link>
          <div className="ml-auto flex items-center gap-1">
            <Button
              asChild
              variant="ghost"
              size="icon"
              className="h-9 w-9 rounded-lg text-muted-foreground"
            >
              <a
                href="/"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Ver sitio"
                title="Ver sitio"
              >
                <ArrowUpRight className="h-4 w-4" />
              </a>
            </Button>
            <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
              <SheetTrigger asChild>
                <Button variant="outline" size="sm" className="h-9 gap-1.5 rounded-xl px-3">
                  <Menu className="h-4 w-4" aria-hidden="true" />
                  Menú
                </Button>
              </SheetTrigger>
              <SheetContent
                side="right"
                className="flex w-[86%] max-w-xs flex-col gap-0 p-0 lg:hidden"
              >
                <SheetHeader className="border-b px-5 py-5 text-left">
                  <SheetTitle className="flex items-center gap-3">
                    <img src={logo} alt="" className="h-9 w-12 object-contain" />
                    <span>
                      <span className="block text-sm font-bold tracking-tight">Sanyi Lights</span>
                      <span className="block text-xs font-normal text-muted-foreground">
                        Administración
                      </span>
                    </span>
                  </SheetTitle>
                </SheetHeader>
                <nav aria-label="Secciones del panel" className="flex-1 overflow-y-auto p-3">
                  {adminSections.map((section, index) => (
                    <Fragment key={section.value}>
                      {(index === 0 || section.group !== adminSections[index - 1].group) && (
                        <p className="px-3 pb-1.5 pt-4 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground first:pt-1">
                          {section.group}
                        </p>
                      )}
                      <button
                        type="button"
                        aria-current={section.value === activeSection.value ? 'page' : undefined}
                        onMouseEnter={() => warmAdminTab(section.value)}
                        onFocus={() => warmAdminTab(section.value)}
                        onPointerDown={() => warmAdminTab(section.value)}
                        onClick={() => {
                          onSelect(section.value)
                          setMenuOpen(false)
                        }}
                        style={{ animationDelay: `${Math.min(index * 20, 160)}ms` }}
                        className={`animate-slide-in-right flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium transition-colors ${
                          section.value === activeSection.value
                            ? 'bg-primary/[0.07] text-primary'
                            : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground'
                        }`}
                      >
                        <section.icon className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
                        {section.label}
                      </button>
                    </Fragment>
                  ))}
                </nav>
                <div className="grid gap-2 border-t bg-muted/30 p-4">
                  <Button asChild variant="outline" className="justify-start">
                    <a href="/" target="_blank" rel="noopener noreferrer">
                      <ArrowUpRight className="mr-2 h-4 w-4" />
                      Ver sitio
                    </a>
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    className="justify-start text-muted-foreground"
                    onClick={() => {
                      setMenuOpen(false)
                      void onLogout().catch((error: unknown) =>
                        toast({
                          variant: 'destructive',
                          title: 'No se pudo cerrar la sesión',
                          description: error instanceof Error ? error.message : 'Volvé a intentar.',
                        }),
                      )
                    }}
                  >
                    <LogOut className="mr-2 h-4 w-4" />
                    Cerrar Sesión
                  </Button>
                </div>
              </SheetContent>
            </Sheet>
          </div>
        </div>
      </div>

      <Link
        to="/"
        className="hidden items-center gap-3 border-b border-border/60 px-5 h-20 shrink-0 lg:flex"
      >
        <img src={logo} alt="Sanyi Lights" className="w-14 h-11 object-contain" />
        <div>
          <span className="block text-sm font-bold tracking-tight">Sanyi Lights</span>
          <span className="block text-xs text-muted-foreground mt-0.5">Administración</span>
        </div>
      </Link>
      <nav aria-label="Administración" className="hidden p-3 min-w-0 lg:block lg:p-4">
        <TabsList
          aria-label="Secciones del panel"
          className="flex w-full h-auto justify-start items-stretch gap-1 rounded-none bg-transparent p-0 lg:flex-col"
        >
          {adminSections.map((section, index) => (
            <Fragment key={section.value}>
              {(index === 0 || section.group !== adminSections[index - 1].group) && (
                <span
                  className={`block px-3 pb-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground ${index ? 'pt-6' : 'pt-3'}`}
                >
                  {section.group}
                </span>
              )}
              <TabsTrigger
                value={section.value}
                onMouseEnter={() => warmAdminTab(section.value)}
                onFocus={() => warmAdminTab(section.value)}
                onPointerDown={() => warmAdminTab(section.value)}
                className="relative justify-start gap-2.5 shrink-0 rounded-xl px-3 py-3 text-sm font-medium text-muted-foreground transition-[color,background-color,transform] duration-200 before:absolute before:left-0 before:top-1/2 before:h-5 before:w-[3px] before:-translate-y-1/2 before:rounded-full before:bg-primary before:opacity-0 before:transition-opacity before:duration-200 before:content-[''] hover:translate-x-0.5 hover:bg-muted/60 hover:text-foreground data-[state=active]:bg-primary/[0.07] data-[state=active]:text-primary data-[state=active]:shadow-none data-[state=active]:before:opacity-100"
              >
                <section.icon className="h-[18px] w-[18px]" aria-hidden="true" />
                {section.label}
              </TabsTrigger>
            </Fragment>
          ))}
        </TabsList>
      </nav>
      <p className="hidden lg:block mt-auto p-7 text-[11px] text-muted-foreground">
        Sanyi Lights Argentina
      </p>
    </aside>
  )
}
