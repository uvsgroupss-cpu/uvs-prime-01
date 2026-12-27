import { useEffect, useRef, useState } from 'react'

export default function HorizontalScroller({ children, className = '', itemCount = 0, label }) {
  const trackRef = useRef(null)
  const [scrollState, setScrollState] = useState({ canPrevious: false, canNext: false, canScroll: false })

  useEffect(() => {
    const track = trackRef.current
    if (!track) return undefined

    const updateScrollState = () => {
      const canPrevious = track.scrollLeft > 2
      const canNext = track.scrollLeft + track.clientWidth < track.scrollWidth - 2
      const canScroll = track.scrollWidth > track.clientWidth + 2
      setScrollState((current) => current.canPrevious === canPrevious
        && current.canNext === canNext
        && current.canScroll === canScroll
        ? current
        : { canPrevious, canNext, canScroll })
    }

    updateScrollState()
    track.addEventListener('scroll', updateScrollState, { passive: true })
    window.addEventListener('resize', updateScrollState)
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(updateScrollState)
    observer?.observe(track)
    if (track.firstElementChild) observer?.observe(track.firstElementChild)

    return () => {
      track.removeEventListener('scroll', updateScrollState)
      window.removeEventListener('resize', updateScrollState)
      observer?.disconnect()
    }
  }, [itemCount])

  function scroll(direction) {
    const track = trackRef.current
    if (!track) return
    track.scrollBy({
      left: direction * Math.max(240, track.clientWidth * 0.8),
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    })
  }

  return (
    <div className={`horizontal-scroller ${className}`.trim()}>
      <button
        type="button"
        className="horizontal-scroller-arrow is-previous"
        aria-label={`Scroll ${label} left`}
        onClick={() => scroll(-1)}
        disabled={!scrollState.canPrevious}
        hidden={!scrollState.canScroll}
      >
        <span aria-hidden="true">←</span>
      </button>
      <div className="horizontal-scroller-track" ref={trackRef} role="region" aria-label={label} tabIndex={0}>
        {children}
      </div>
      <button
        type="button"
        className="horizontal-scroller-arrow is-next"
        aria-label={`Scroll ${label} right`}
        onClick={() => scroll(1)}
        disabled={!scrollState.canNext}
        hidden={!scrollState.canScroll}
      >
        <span aria-hidden="true">→</span>
      </button>
    </div>
  )
}
