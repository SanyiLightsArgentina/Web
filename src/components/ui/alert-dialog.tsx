import React from 'react'
import {
  Action as AlertDialogPrimitive_Action,
  Cancel as AlertDialogPrimitive_Cancel,
  Content as AlertDialogPrimitive_Content,
  Description as AlertDialogPrimitive_Description,
  Overlay as AlertDialogPrimitive_Overlay,
  Portal as AlertDialogPrimitive_Portal,
  Root as AlertDialogPrimitive_Root,
  Title as AlertDialogPrimitive_Title,
  Trigger as AlertDialogPrimitive_Trigger,
} from '@radix-ui/react-alert-dialog'

import { cn } from '@/lib/utils'
import { buttonVariants } from '@/components/ui/button'

const AlertDialog = AlertDialogPrimitive_Root

const AlertDialogTrigger = AlertDialogPrimitive_Trigger

const AlertDialogPortal = AlertDialogPrimitive_Portal

function AlertDialogOverlay({
  className,
  ...props
}: React.ComponentProps<typeof AlertDialogPrimitive_Overlay>) {
  return (
    <AlertDialogPrimitive_Overlay
      className={cn(
        'fixed inset-0 z-50 bg-black/80 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0',
        className,
      )}
      {...props}
    />
  )
}

function AlertDialogContent({
  className,
  ...props
}: React.ComponentProps<typeof AlertDialogPrimitive_Content>) {
  return (
    <AlertDialogPortal>
      <AlertDialogOverlay />
      <AlertDialogPrimitive_Content
        className={cn(
          'fixed left-[50%] top-[50%] z-50 grid w-[calc(100vw-2rem)] max-w-lg translate-x-[-50%] translate-y-[-50%] gap-4 border bg-background p-4 shadow-lg duration-200 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[state=closed]:slide-out-to-left-1/2 data-[state=closed]:slide-out-to-top-[48%] data-[state=open]:slide-in-from-left-1/2 data-[state=open]:slide-in-from-top-[48%] sm:w-full sm:max-w-lg sm:p-6 sm:rounded-lg touch-manipulation',
          className,
        )}
        {...props}
      />
    </AlertDialogPortal>
  )
}

function AlertDialogHeader({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div className={cn('flex flex-col space-y-2 text-center sm:text-left', className)} {...props} />
  )
}

function AlertDialogFooter({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      className={cn(
        'flex flex-col-reverse gap-2 sm:flex-row sm:justify-end sm:space-x-2 sm:gap-0',
        className,
      )}
      {...props}
    />
  )
}

function AlertDialogTitle({
  className,
  ...props
}: React.ComponentProps<typeof AlertDialogPrimitive_Title>) {
  return (
    <AlertDialogPrimitive_Title
      className={cn('text-lg font-semibold sm:text-xl', className)}
      {...props}
    />
  )
}

function AlertDialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof AlertDialogPrimitive_Description>) {
  return (
    <AlertDialogPrimitive_Description
      className={cn('text-sm text-muted-foreground sm:text-base', className)}
      {...props}
    />
  )
}

function AlertDialogAction({
  className,
  ...props
}: React.ComponentProps<typeof AlertDialogPrimitive_Action>) {
  return (
    <AlertDialogPrimitive_Action
      className={cn(
        buttonVariants(),
        'w-full sm:w-auto h-12 sm:h-10 text-base sm:text-sm',
        className,
      )}
      {...props}
    />
  )
}

function AlertDialogCancel({
  className,
  ...props
}: React.ComponentProps<typeof AlertDialogPrimitive_Cancel>) {
  return (
    <AlertDialogPrimitive_Cancel
      className={cn(
        buttonVariants({ variant: 'outline' }),
        'w-full sm:w-auto h-12 sm:h-10 text-base sm:text-sm mt-0 sm:mt-0',
        className,
      )}
      {...props}
    />
  )
}

export {
  AlertDialog,
  AlertDialogPortal,
  AlertDialogOverlay,
  AlertDialogTrigger,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogFooter,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogAction,
  AlertDialogCancel,
}
