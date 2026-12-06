import { clsx } from 'clsx'
import type { ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: Array<ClassValue>) {
  return twMerge(clsx(inputs))
}

export function errorMessage(error: unknown, fallback = 'Volvé a intentar.'): string {
  return error instanceof Error ? error.message : fallback
}
