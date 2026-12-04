import React from 'react'
import {
  Content as TooltipPrimitive_Content,
  Provider as TooltipPrimitive_Provider,
  Root as TooltipPrimitive_Root,
  Trigger as TooltipPrimitive_Trigger,
} from '@radix-ui/react-tooltip'

import { cn } from '@/lib/utils'

const TooltipProvider = TooltipPrimitive_Provider

const Tooltip = TooltipPrimitive_Root

const TooltipTrigger = TooltipPrimitive_Trigger

const TooltipContent = React.forwardRef<
  React.ElementRef<typeof TooltipPrimitive_Content>,
  React.ComponentPropsWithoutRef<typeof TooltipPrimitive_Content>
>(({ className, sideOffset = 4, ...props }, ref) => (
  <TooltipPrimitive_Content
    ref={ref}
    sideOffset={sideOffset}
    className={cn(
      'z-50 overflow-hidden rounded-md border bg-popover px-3 py-1.5 text-sm text-popover-foreground shadow-md animate-in fade-in-0 zoom-in-95 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2',
      className,
    )}
    {...props}
  />
))
TooltipContent.displayName = TooltipPrimitive_Content.displayName

export { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider }
