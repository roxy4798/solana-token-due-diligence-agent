// 30-day price chart rendered with Lightweight Charts (TradingView).
// Data comes straight from CoinGecko /coins/{id}/market_chart — no mock.

import { AreaSeries, ColorType, createChart, type IChartApi } from 'lightweight-charts'
import { useEffect, useRef } from 'react'

interface Props {
  points: { t: number; price: number }[]
  height?: number
}

export default function PriceChart({ points, height = 220 }: Props) {
  const containerRef = useRef<HTMLDivElement>(null)
  const chartRef = useRef<IChartApi | null>(null)

  useEffect(() => {
    if (!containerRef.current || points.length === 0) return
    const chart = createChart(containerRef.current, {
      width: containerRef.current.clientWidth,
      height,
      layout: {
        background: { type: ColorType.Solid, color: 'transparent' },
        textColor: '#71717a',
        fontSize: 11,
      },
      grid: { vertLines: { color: 'rgba(0,0,0,0.06)' }, horzLines: { color: 'rgba(0,0,0,0.06)' } },
      rightPriceScale: { borderVisible: false },
      timeScale: { borderVisible: false, timeVisible: false },
    })
    chartRef.current = chart
    const series = chart.addSeries(AreaSeries, {
      lineColor: '#16a34a',
      topColor: 'rgba(22,163,74,0.35)',
      bottomColor: 'rgba(22,163,74,0.02)',
      lineWidth: 2,
      priceFormat: { type: 'price', precision: 4, minMove: 0.0001 },
    })
    series.setData(points.map((p) => ({ time: Math.floor(p.t / 1000) as never, value: p.price })))
    chart.timeScale().fitContent()
    const onResize = () => {
      if (containerRef.current) chart.applyOptions({ width: containerRef.current.clientWidth })
    }
    window.addEventListener('resize', onResize)
    return () => {
      window.removeEventListener('resize', onResize)
      chart.remove()
      chartRef.current = null
    }
  }, [points, height])

  if (points.length === 0) {
    return <p className="text-sm text-muted-foreground">No price history available.</p>
  }
  return <div ref={containerRef} className="w-full" data-testid="price-chart" />
}
