import React from 'react'
import {
  Content as TabsPrimitive_Content,
  List as TabsPrimitive_List,
  Root as TabsPrimitive_Root,
  Trigger as TabsPrimitive_Trigger,
} from '@radix-ui/react-tabs'

import { cn } from '@/lib/utils'

const Tabs = TabsPrimitive_Root

const TabsList = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive_List>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive_List>
>(({ className, ...props }, ref) => (
  <TabsPrimitive_List
    ref={ref}
    className={cn(
      'inline-flex h-10 items-center justify-center rounded-md bg-muted p-1 text-muted-foreground',
      className,
    )}
    {...props}
  />
))
TabsList.displayName = TabsPrimitive_List.displayName

const TabsTrigger = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive_Trigger>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive_Trigger>
>(({ className, ...props }, ref) => (
  <TabsPrimitive_Trigger
    ref={ref}
    className={cn(
      'inline-flex items-center justify-center whitespace-nowrap rounded-sm px-3 py-1.5 text-sm font-medium ring-offset-background transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow-sm',
      className,
    )}
    {...props}
  />
))
TabsTrigger.displayName = TabsPrimitive_Trigger.displayName

const TabsContent = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive_Content>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive_Content>
>(({ className, ...props }, ref) => (
  <TabsPrimitive_Content
    ref={ref}
    className={cn(
      'mt-2 ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
      className,
    )}
    {...props}
  />
))
TabsContent.displayName = TabsPrimitive_Content.displayName

export { Tabs, TabsList, TabsTrigger, TabsContent }
