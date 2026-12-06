import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { useReducedMotion } from '@/hooks/use-reduced-motion'

/**
 * Fades a block up the first time it enters the viewport. The content stays in
 * the page (and visible) when motion is reduced or IntersectionObserver is absent.
 */
export function Reveal({
  children,
  className,
  delay = 0,
}: {
  children: ReactNode
  className?: string
  /** Stagger in milliseconds. Keep under ~400ms across a group. */
  delay?: number
}) {
  const ref = useRef<HTMLDivElement | null>(null)
  const reducedMotion = useReducedMotion()
  const canAnimate = !reducedMotion && typeof IntersectionObserver !== 'undefined'
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    if (!canAnimate) {
      return
    }
    const node = ref.current
    if (!node) {
      return
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) {
          return
        }
        setVisible(true)
        observer.disconnect()
      },
      { rootMargin: '0px 0px -10% 0px', threshold: 0.1 },
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [canAnimate])

  return (
    <div
      ref={ref}
      className={cn(
        'transition-[opacity,transform] duration-700 ease-out-expo motion-reduce:transition-none',
        visible || !canAnimate
          ? 'translate-y-0 opacity-100'
          : 'translate-y-4 opacity-0 focus-within:translate-y-0 focus-within:opacity-100 focus-within:transition-none',
        className,
      )}
      style={delay ? { transitionDelay: `${delay}ms` } : undefined}
    >
      {children}
    </div>
  )
}
