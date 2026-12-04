import React from "react"
import { Content as SelectPrimitive_Content, Group as SelectPrimitive_Group, Icon as SelectPrimitive_Icon, Item as SelectPrimitive_Item, ItemIndicator as SelectPrimitive_ItemIndicator, ItemText as SelectPrimitive_ItemText, Label as SelectPrimitive_Label, Portal as SelectPrimitive_Portal, Root as SelectPrimitive_Root, ScrollDownButton as SelectPrimitive_ScrollDownButton, ScrollUpButton as SelectPrimitive_ScrollUpButton, Separator as SelectPrimitive_Separator, Trigger as SelectPrimitive_Trigger, Value as SelectPrimitive_Value, Viewport as SelectPrimitive_Viewport } from "@radix-ui/react-select"
import { Check, ChevronDown, ChevronUp } from "lucide-react"

import { cn } from "@/lib/utils"

const Select = SelectPrimitive_Root

const SelectGroup = SelectPrimitive_Group

const SelectValue = SelectPrimitive_Value

const SelectTrigger = React.forwardRef<
  React.ElementRef<typeof SelectPrimitive_Trigger>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive_Trigger>
>(({ className, children, ...props }, ref) => (
  <SelectPrimitive_Trigger
    ref={ref}
    className={cn(
      "flex h-10 w-full items-center justify-between rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 [&>span]:line-clamp-1",
      className
    )}
    {...props}
  >
    {children}
    <SelectPrimitive_Icon asChild>
      <ChevronDown className="h-4 w-4 opacity-50" />
    </SelectPrimitive_Icon>
  </SelectPrimitive_Trigger>
))
SelectTrigger.displayName = SelectPrimitive_Trigger.displayName

const SelectScrollUpButton = React.forwardRef<
  React.ElementRef<typeof SelectPrimitive_ScrollUpButton>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive_ScrollUpButton>
>(({ className, ...props }, ref) => (
  <SelectPrimitive_ScrollUpButton
    ref={ref}
    className={cn(
      "flex cursor-default items-center justify-center py-1",
      className
    )}
    {...props}
  >
    <ChevronUp className="h-4 w-4" />
  </SelectPrimitive_ScrollUpButton>
))
SelectScrollUpButton.displayName = SelectPrimitive_ScrollUpButton.displayName

const SelectScrollDownButton = React.forwardRef<
  React.ElementRef<typeof SelectPrimitive_ScrollDownButton>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive_ScrollDownButton>
>(({ className, ...props }, ref) => (
  <SelectPrimitive_ScrollDownButton
    ref={ref}
    className={cn(
      "flex cursor-default items-center justify-center py-1",
      className
    )}
    {...props}
  >
    <ChevronDown className="h-4 w-4" />
  </SelectPrimitive_ScrollDownButton>
))
SelectScrollDownButton.displayName =
  SelectPrimitive_ScrollDownButton.displayName

const SelectContent = React.forwardRef<
  React.ElementRef<typeof SelectPrimitive_Content>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive_Content>
>(({ className, children, position = "popper", ...props }, ref) => (
  <SelectPrimitive_Portal>
    <SelectPrimitive_Content
      ref={ref}
      className={cn(
        "relative z-50 max-h-96 min-w-[8rem] overflow-hidden rounded-md border bg-popover text-popover-foreground shadow-md data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2",
        position === "popper" &&
          "data-[side=bottom]:translate-y-1 data-[side=left]:-translate-x-1 data-[side=right]:translate-x-1 data-[side=top]:-translate-y-1",
        className
      )}
      position={position}
      {...props}
    >
      <SelectScrollUpButton />
      <SelectPrimitive_Viewport
        className={cn(
          "p-1",
          position === "popper" &&
            "h-[var(--radix-select-trigger-height)] w-full min-w-[var(--radix-select-trigger-width)]"
        )}
      >
        {children}
      </SelectPrimitive_Viewport>
      <SelectScrollDownButton />
    </SelectPrimitive_Content>
  </SelectPrimitive_Portal>
))
SelectContent.displayName = SelectPrimitive_Content.displayName

const SelectLabel = React.forwardRef<
  React.ElementRef<typeof SelectPrimitive_Label>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive_Label>
>(({ className, ...props }, ref) => (
  <SelectPrimitive_Label
    ref={ref}
    className={cn("py-1.5 pl-8 pr-2 text-sm font-semibold", className)}
    {...props}
  />
))
SelectLabel.displayName = SelectPrimitive_Label.displayName

const SelectItem = React.forwardRef<
  React.ElementRef<typeof SelectPrimitive_Item>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive_Item>
>(({ className, children, ...props }, ref) => (
  <SelectPrimitive_Item
    ref={ref}
    className={cn(
      "relative flex w-full cursor-default select-none items-center rounded-sm py-1.5 pl-8 pr-2 text-sm outline-none focus:bg-accent focus:text-accent-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50",
      className
    )}
    {...props}
  >
    <span className="absolute left-2 flex h-3.5 w-3.5 items-center justify-center">
      <SelectPrimitive_ItemIndicator>
        <Check className="h-4 w-4" />
      </SelectPrimitive_ItemIndicator>
    </span>

    <SelectPrimitive_ItemText>{children}</SelectPrimitive_ItemText>
  </SelectPrimitive_Item>
))
SelectItem.displayName = SelectPrimitive_Item.displayName

const SelectSeparator = React.forwardRef<
  React.ElementRef<typeof SelectPrimitive_Separator>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive_Separator>
>(({ className, ...props }, ref) => (
  <SelectPrimitive_Separator
    ref={ref}
    className={cn("-mx-1 my-1 h-px bg-muted", className)}
    {...props}
  />
))
SelectSeparator.displayName = SelectPrimitive_Separator.displayName

export {
  Select,
  SelectGroup,
  SelectValue,
  SelectTrigger,
  SelectContent,
  SelectLabel,
  SelectItem,
  SelectSeparator,
  SelectScrollUpButton,
  SelectScrollDownButton,
}
