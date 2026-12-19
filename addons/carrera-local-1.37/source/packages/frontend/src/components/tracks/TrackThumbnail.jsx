import { memo, useMemo } from 'react'
import { Route } from 'lucide-react'
import { readTrackPlan, traceTrackPlan, pitRoadPolygons, softyExtraGeometry } from '@racehubos/shared'
import { getImgUrl } from '@/utils/image'

// At 28–80 pixels the rail hardware is smaller than a pixel. Draw the route
// and pit in a fixed number of SVG nodes, keeping disconnected pieces separate.
function miniature(layout) {
  const plan = readTrackPlan(layout)
  if (!plan?.pieces.length) return null
  const { segments } = traceTrackPlan(plan)
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity
  function path(points) {
    return points
      .map(([x, y], i) => {
        left = Math.min(left, x)
        top = Math.min(top, y)
        right = Math.max(right, x)
        bottom = Math.max(bottom, y)
        return (i ? 'L' : 'M') + Math.round(x) + ' ' + Math.round(y)
      })
      .join('')
  }
  const route = segments
    .map((s) => path(s.points[0].filter((_, i, pts) => i % 4 === 0 || i === pts.length - 1)))
    .join('')
  const pits = pitRoadPolygons(plan, segments)
  for (const extra of plan.pit.native ? [] : plan.trackExtras || []) {
    if (extra.hidden) continue
    const geometry = softyExtraGeometry(extra, segments)
    if (!geometry.border) pits.push(geometry.polygon)
  }
  const pit = pits.map((points) => path(points) + 'Z').join('')
  const width = Math.max(198, Math.max(right - left, bottom - top) / 26)
  const [x, y] = segments[0].points[0][0]
  return {
    route,
    pit,
    x,
    y,
    width,
    box: [left - width, top - width, right - left + 2 * width, bottom - top + 2 * width].join(' '),
  }
}

export const TrackThumbnail = memo(function TrackThumbnail({ track, className = '' }) {
  const preview = useMemo(() => miniature(track.layout), [track.layout])
  return (
    <span
      data-testid={`track-thumbnail-${track.id}`}
      className={`inline-flex h-12 w-20 shrink-0 items-center justify-center overflow-hidden rounded-md border bg-slate-100 ${className}`}
      aria-hidden="true"
    >
      {preview ? (
        <svg className="size-full" viewBox={preview.box}>
          {preview.pit && <path d={preview.pit} fill="#0284c7" />}
          <path
            d={preview.route}
            fill="none"
            stroke="#1e293b"
            strokeWidth={preview.width}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
          <circle cx={preview.x} cy={preview.y} r={preview.width * 0.7} fill="#16a34a" />
        </svg>
      ) : track.img ? (
        <img src={getImgUrl(track.img)} alt="" loading="lazy" decoding="async" className="size-full object-contain" />
      ) : (
        <Route className="size-6 text-slate-400" />
      )}
    </span>
  )
})
