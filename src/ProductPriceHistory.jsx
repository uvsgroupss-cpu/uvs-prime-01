import { useMemo, useState } from 'react'
import { buildPriceChartPoints, filterPriceHistory, normalizePriceHistory, summarizePriceHistory } from './data/priceHistory'
import { formatPrice } from './data/storeUtils'
import './ProductPriceHistory.css'

const FILTERS = [
  { id: '7d', label: '7 Days' },
  { id: '30d', label: '30 Days' },
  { id: '3m', label: '3 Months' },
  { id: 'all', label: 'All Time' },
]
const CHART_WIDTH = 720
const CHART_HEIGHT = 260

function formatDate(value, options = { day: 'numeric', month: 'short', year: 'numeric' }) {
  return new Intl.DateTimeFormat('en-IN', options).format(new Date(value))
}

export default function ProductPriceHistory({ history, currentPrice }) {
  const [isOpen, setIsOpen] = useState(false)
  const [period, setPeriod] = useState('30d')
  const [activePointId, setActivePointId] = useState(null)
  const allHistory = useMemo(() => normalizePriceHistory(history), [history])
  const filteredHistory = useMemo(() => filterPriceHistory(allHistory, period), [allHistory, period])
  const points = useMemo(() => buildPriceChartPoints(filteredHistory, CHART_WIDTH, CHART_HEIGHT), [filteredHistory])
  const summary = useMemo(() => summarizePriceHistory(filteredHistory), [filteredHistory])
  const latestOverall = allHistory[allHistory.length - 1] || null
  const activePoint = points.find((point) => point.id === activePointId) || points[points.length - 1] || null
  const line = points.map((point) => `${point.x},${point.y}`).join(' ')
  const minPrice = points.length ? Math.min(...points.map((point) => point.price)) : 0
  const maxPrice = points.length ? Math.max(...points.map((point) => point.price)) : 0
  const middlePoint = points[Math.floor((points.length - 1) / 2)] || null

  return (
    <div className="product-price-history-control">
      <button
        className="product-price-history-toggle"
        type="button"
        aria-expanded={isOpen}
        aria-controls="product-price-history-panel"
        onClick={() => setIsOpen((open) => !open)}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path d="M2.5 2.5v11h11" />
          <path d="m4.5 10 2.4-2.5 2 1.5 3.6-4" />
        </svg>
        <span>Price History</span>
      </button>
      {isOpen && <section className="product-price-history" id="product-price-history-panel" aria-labelledby="product-price-history-title">
      <div className="product-price-history-heading">
        <div><span className="eyebrow">PRICE TRANSPARENCY</span><h2 id="product-price-history-title">Price history</h2></div>
        <span className="product-price-history-current">Current <strong>{formatPrice(currentPrice)}</strong></span>
      </div>

      <dl className="product-price-history-summary">
        <div><dt>Lowest in period</dt><dd>{summary.lowestPrice === null ? '—' : formatPrice(summary.lowestPrice)}</dd></div>
        <div><dt>Latest price update</dt><dd>{latestOverall ? formatDate(latestOverall.recordedAt) : 'Not available'}</dd></div>
      </dl>

      <div className="product-price-history-filters" role="group" aria-label="Filter price history">
        {FILTERS.map((filter) => (
          <button
            type="button"
            key={filter.id}
            aria-pressed={period === filter.id}
            className={period === filter.id ? 'is-active' : ''}
            onClick={() => { setPeriod(filter.id); setActivePointId(null) }}
          >{filter.label}</button>
        ))}
      </div>

      {filteredHistory.length < 2 ? (
        <p className="product-price-history-empty" role="status">
          {allHistory.length
            ? 'Price history will appear as more data becomes available.'
            : 'Price history is not available yet. It will appear as more data becomes available.'}
        </p>
      ) : (
        <div className="product-price-chart-wrap">
          <svg
            className="product-price-chart"
            viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
            role="img"
            aria-label={`Price history chart filtered to ${FILTERS.find((filter) => filter.id === period)?.label}. Lowest price ${formatPrice(minPrice)}, highest price ${formatPrice(maxPrice)}.`}
            preserveAspectRatio="xMidYMid meet"
          >
            {[0, 0.5, 1].map((ratio) => {
              const y = 24 + ratio * 198
              const value = maxPrice - ratio * (maxPrice - minPrice)
              return <g key={ratio}><line className="product-price-chart-grid" x1="58" x2="702" y1={y} y2={y} /><text className="product-price-chart-axis" x="50" y={y + 4} textAnchor="end">{formatPrice(value)}</text></g>
            })}
            <polyline className="product-price-chart-line" points={line} />
            {points.map((point) => (
              <circle
                className={`product-price-chart-point${activePoint?.id === point.id ? ' is-active' : ''}`}
                key={point.id}
                cx={point.x}
                cy={point.y}
                r={activePoint?.id === point.id ? 6 : 4}
                tabIndex="0"
                role="button"
                aria-label={`${formatDate(point.recordedAt)}, ${formatPrice(point.price)}`}
                onMouseEnter={() => setActivePointId(point.id)}
                onFocus={() => setActivePointId(point.id)}
                onClick={() => setActivePointId(point.id)}
              />
            ))}
            {activePoint && <g className="product-price-chart-tooltip" pointerEvents="none">
              <rect x={Math.min(Math.max(activePoint.x - 76, 58), 570)} y={Math.max(activePoint.y - 47, 5)} width="152" height="34" rx="6" />
              <text x={Math.min(Math.max(activePoint.x, 134), 646)} y={Math.max(activePoint.y - 26, 26)} textAnchor="middle">{formatPrice(activePoint.price)} · {formatDate(activePoint.recordedAt, { day: 'numeric', month: 'short' })}</text>
            </g>}
            {points[0] && <text className="product-price-chart-date" x="58" y="250">{formatDate(points[0].recordedAt, { day: 'numeric', month: 'short' })}</text>}
            {middlePoint && points.length > 2 && <text className="product-price-chart-date" x={middlePoint.x} y="250" textAnchor="middle">{formatDate(middlePoint.recordedAt, { day: 'numeric', month: 'short' })}</text>}
            {points.length > 1 && <text className="product-price-chart-date" x="702" y="250" textAnchor="end">{formatDate(points[points.length - 1].recordedAt, { day: 'numeric', month: 'short' })}</text>}
          </svg>
        </div>
      )}
      </section>}
    </div>
  )
}
