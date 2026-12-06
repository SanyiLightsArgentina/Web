import { Link } from '@/components/ui/app-link'
import { Button } from '@/components/ui/button'
import { ArrowUpRight, ChevronRight, LogOut } from 'lucide-react'

interface AdminHeaderProps {
  onLogout: () => Promise<void>
  section: string
}

export function AdminHeader({ onLogout, section }: AdminHeaderProps) {
  return (
    <header className="sticky top-0 z-20 hidden h-20 items-center justify-between gap-3 border-b border-border/60 bg-white/80 px-4 backdrop-blur-md supports-[backdrop-filter]:bg-white/70 sm:px-6 lg:flex lg:px-8">
      <div className="flex min-w-0 items-center gap-2 text-sm">
        <span className="hidden text-muted-foreground sm:inline">Administración</span>
        <ChevronRight className="hidden h-3.5 w-3.5 text-muted-foreground/60 sm:block" />
        <span className="truncate font-medium">{section}</span>
      </div>
      <div className="flex shrink-0 items-center gap-1.5 sm:gap-3">
        <Button
          asChild
          variant="outline"
          size="sm"
          className="pressable rounded-lg border-border bg-white"
        >
          <Link to="/" target="_blank" rel="noopener noreferrer">
            Ver sitio
            <ArrowUpRight className="ml-1.5 h-3.5 w-3.5" />
          </Link>
        </Button>
        <span className="mx-1 hidden h-5 w-px bg-border sm:block" aria-hidden="true" />
        <Button
          onClick={onLogout}
          variant="ghost"
          size="sm"
          className="pressable rounded-lg text-muted-foreground"
          aria-label="Cerrar Sesión"
        >
          <LogOut className="h-4 w-4 sm:mr-2" />
          <span className="hidden sm:inline">Cerrar Sesión</span>
        </Button>
      </div>
    </header>
  )
}
