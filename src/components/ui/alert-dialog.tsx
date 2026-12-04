import React from "react"
import { Action as AlertDialogPrimitive_Action, Cancel as AlertDialogPrimitive_Cancel, Content as AlertDialogPrimitive_Content, Description as AlertDialogPrimitive_Description, Overlay as AlertDialogPrimitive_Overlay, Portal as AlertDialogPrimitive_Portal, Root as AlertDialogPrimitive_Root, Title as AlertDialogPrimitive_Title, Trigger as AlertDialogPrimitive_Trigger } from "@radix-ui/react-alert-dialog"

import { cn } from "@/lib/utils"
import { buttonVariants } from "@/components/ui/button"

const AlertDialog = AlertDialogPrimitive_Root

const AlertDialogTrigger = AlertDialogPrimitive_Trigger

const AlertDialogPortal = AlertDialogPrimitive_Portal

const AlertDialogOverlay = React.forwardRef<
  React.ElementRef<typeof AlertDialogPrimitive_Overlay>,
  React.ComponentPropsWithoutRef<typeof AlertDialogPrimitive_Overlay>
>(({ className, ...props }, ref) => (
  <AlertDialogPrimitive_Overlay
    className={cn(
      "fixed inset-0 z-50 bg-black/80 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0",
      className
    )}
    {...props}
    ref={ref}
  />
))
AlertDialogOverlay.displayName = AlertDialogPrimitive_Overlay.displayName

const AlertDialogContent = React.forwardRef<
  React.ElementRef<typeof AlertDialogPrimitive_Content>,
  React.ComponentPropsWithoutRef<typeof AlertDialogPrimitive_Content>
>(({ className, ...props }, ref) => (
  <AlertDialogPortal>
    <AlertDialogOverlay />
    <AlertDialogPrimitive_Content
      ref={ref}
      className={cn(
        "fixed left-[50%] top-[50%] z-50 grid w-[calc(100vw-2rem)] max-w-lg translate-x-[-50%] translate-y-[-50%] gap-4 border bg-background p-4 shadow-lg duration-200 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[state=closed]:slide-out-to-left-1/2 data-[state=closed]:slide-out-to-top-[48%] data-[state=open]:slide-in-from-left-1/2 data-[state=open]:slide-in-from-top-[48%] sm:w-full sm:max-w-lg sm:p-6 sm:rounded-lg touch-manipulation",
        className
      )}
      {...props}
    />
  </AlertDialogPortal>
))
AlertDialogContent.displayName = AlertDialogPrimitive_Content.displayName

const AlertDialogHeader = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn(
      "flex flex-col space-y-2 text-center sm:text-left",
      className
    )}
    {...props}
  />
)
AlertDialogHeader.displayName = "AlertDialogHeader"

const AlertDialogFooter = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn(
      "flex flex-col-reverse gap-2 sm:flex-row sm:justify-end sm:space-x-2 sm:gap-0",
      className
    )}
    {...props}
  />
)
AlertDialogFooter.displayName = "AlertDialogFooter"

const AlertDialogTitle = React.forwardRef<
  React.ElementRef<typeof AlertDialogPrimitive_Title>,
  React.ComponentPropsWithoutRef<typeof AlertDialogPrimitive_Title>
>(({ className, ...props }, ref) => (
  <AlertDialogPrimitive_Title
    ref={ref}
    className={cn("text-lg font-semibold sm:text-xl", className)}
    {...props}
  />
))
AlertDialogTitle.displayName = AlertDialogPrimitive_Title.displayName

const AlertDialogDescription = React.forwardRef<
  React.ElementRef<typeof AlertDialogPrimitive_Description>,
  React.ComponentPropsWithoutRef<typeof AlertDialogPrimitive_Description>
>(({ className, ...props }, ref) => (
  <AlertDialogPrimitive_Description
    ref={ref}
    className={cn("text-sm text-muted-foreground sm:text-base", className)}
    {...props}
  />
))
AlertDialogDescription.displayName =
  AlertDialogPrimitive_Description.displayName

const AlertDialogAction = React.forwardRef<
  React.ElementRef<typeof AlertDialogPrimitive_Action>,
  React.ComponentPropsWithoutRef<typeof AlertDialogPrimitive_Action>
>(({ className, ...props }, ref) => (
  <AlertDialogPrimitive_Action
    ref={ref}
    className={cn(
      buttonVariants(), 
      "w-full sm:w-auto h-12 sm:h-10 text-base sm:text-sm",
      className
    )}
    {...props}
  />
))
AlertDialogAction.displayName = AlertDialogPrimitive_Action.displayName

const AlertDialogCancel = React.forwardRef<
  React.ElementRef<typeof AlertDialogPrimitive_Cancel>,
  React.ComponentPropsWithoutRef<typeof AlertDialogPrimitive_Cancel>
>(({ className, ...props }, ref) => (
  <AlertDialogPrimitive_Cancel
    ref={ref}
    className={cn(
      buttonVariants({ variant: "outline" }),
      "w-full sm:w-auto h-12 sm:h-10 text-base sm:text-sm mt-0 sm:mt-0",
      className
    )}
    {...props}
  />
))
AlertDialogCancel.displayName = AlertDialogPrimitive_Cancel.displayName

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
