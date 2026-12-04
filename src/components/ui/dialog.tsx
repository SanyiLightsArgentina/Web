import React from "react"
import { Close as DialogPrimitive_Close, Content as DialogPrimitive_Content, Description as DialogPrimitive_Description, Overlay as DialogPrimitive_Overlay, Portal as DialogPrimitive_Portal, Root as DialogPrimitive_Root, Title as DialogPrimitive_Title, Trigger as DialogPrimitive_Trigger } from "@radix-ui/react-dialog"
import { X } from "lucide-react"

import { cn } from "@/lib/utils"

const Dialog = DialogPrimitive_Root

const DialogTrigger = DialogPrimitive_Trigger

const DialogPortal = DialogPrimitive_Portal

const DialogClose = DialogPrimitive_Close

const DialogOverlay = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive_Overlay>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive_Overlay>
>(({ className, ...props }, ref) => (
  <DialogPrimitive_Overlay
    ref={ref}
    className={cn(
      "fixed inset-0 z-50 bg-black/80  data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0",
      className
    )}
    {...props}
  />
))
DialogOverlay.displayName = DialogPrimitive_Overlay.displayName

const DialogContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive_Content>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive_Content>
>(({ className, children, ...props }, ref) => (
  <DialogPortal>
    <DialogOverlay />
    <DialogPrimitive_Content
      ref={ref}
      className={cn(
        "fixed left-[50%] top-[50%] z-50 grid w-full max-w-lg translate-x-[-50%] translate-y-[-50%] gap-4 border bg-background p-6 shadow-lg duration-200 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[state=closed]:slide-out-to-left-1/2 data-[state=closed]:slide-out-to-top-[48%] data-[state=open]:slide-in-from-left-1/2 data-[state=open]:slide-in-from-top-[48%] sm:rounded-lg",
        className
      )}
      {...props}
    >
      {children}
      <DialogPrimitive_Close className="absolute right-4 top-4 rounded-sm opacity-70 ring-offset-background transition-opacity hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:pointer-events-none data-[state=open]:bg-accent data-[state=open]:text-muted-foreground">
        <X className="h-4 w-4" />
        <span className="sr-only">Close</span>
      </DialogPrimitive_Close>
    </DialogPrimitive_Content>
  </DialogPortal>
))
DialogContent.displayName = DialogPrimitive_Content.displayName

const DialogHeader = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn(
      "flex flex-col space-y-1.5 text-center sm:text-left",
      className
    )}
    {...props}
  />
)
DialogHeader.displayName = "DialogHeader"

const DialogFooter = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn(
      "flex flex-col-reverse sm:flex-row sm:justify-end sm:space-x-2",
      className
    )}
    {...props}
  />
)
DialogFooter.displayName = "DialogFooter"

const DialogTitle = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive_Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive_Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive_Title
    ref={ref}
    className={cn(
      "text-lg font-semibold leading-none tracking-tight",
      className
    )}
    {...props}
  />
))
DialogTitle.displayName = DialogPrimitive_Title.displayName

const DialogDescription = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive_Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive_Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive_Description
    ref={ref}
    className={cn("text-sm text-muted-foreground", className)}
    {...props}
  />
))
DialogDescription.displayName = DialogPrimitive_Description.displayName

export {
  Dialog,
  DialogPortal,
  DialogOverlay,
  DialogClose,
  DialogTrigger,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
}
