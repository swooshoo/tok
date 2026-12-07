import { useLayoutEffect, useRef, useState } from 'react'

export interface FlowLink {
  /** `data-flow` values of the elements to join, right edge to left edge. */
  from: string
  to: string
  tone: 'won' | 'lost' | 'open'
  teamId?: string
}

/**
 * Curves between the cards of a bracket. Put it inside a `position: relative`
 * element that holds both ends; it redraws whenever that element is resized.
 * `links` must be a stable reference.
 */
export function FlowLines({ links, activeTeam }: { links: FlowLink[]; activeTeam?: string | null }) {
  const svg = useRef<SVGSVGElement>(null)
  const [paths, setPaths] = useState<{ link: FlowLink; d: string }[]>([])

  useLayoutEffect(() => {
    const board = svg.current?.parentElement
    if (!board) return

    const observer = new ResizeObserver(() => {
      const origin = board.getBoundingClientRect()
      const find = (key: string) =>
        board.querySelector(`[data-flow="${key}"]`)?.getBoundingClientRect()

      setPaths(
        links.flatMap((link) => {
          const from = find(link.from)
          const to = find(link.to)
          if (!from || !to) return []
          const x1 = from.right - origin.left
          const y1 = from.top + from.height / 2 - origin.top
          const x2 = to.left - origin.left
          const y2 = to.top + to.height / 2 - origin.top
          const mid = (x1 + x2) / 2
          return [{ link, d: `M${x1} ${y1}C${mid} ${y1} ${mid} ${y2} ${x2} ${y2}` }]
        }),
      )
    })
    observer.observe(board)
    return () => observer.disconnect()
  }, [links])

  return (
    <svg ref={svg} className={`flow${activeTeam ? ' has-active' : ''}`} aria-hidden>
      {paths.map(({ link, d }) => (
        <path
          key={`${link.from}>${link.to}`}
          d={d}
          className={`flow__${link.tone}${activeTeam && link.teamId === activeTeam ? ' is-active' : ''}`}
        />
      ))}
    </svg>
  )
}
