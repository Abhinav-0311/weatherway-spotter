import { useEffect, useRef, useState } from 'react'
import maplibregl, { LngLatBounds, type GeoJSONSource, type Map as MapInstance } from 'maplibre-gl'
import { LocateFixed, Minus, Plus } from 'lucide-react'
import { riskColors, routeColors, type TripPlan } from './types'
import 'maplibre-gl/dist/maplibre-gl.css'

type Props = {
  plan: TripPlan | null
  selected: string | null
  hour: number
  showHeat: boolean
  pointIndex: number | null
  onRoute: (id: string) => void
  onPoint: (index: number) => void
}

const empty = { type: 'FeatureCollection', features: [] } as const
const baseStyle = 'https://basemaps.cartocdn.com/gl/positron-gl-style/style.json'
const sources = ['forecast', 'routes', 'points', 'focus'] as const

function fit(map: MapInstance, plan: TripPlan | null) {
  if (!plan) return
  const bounds = new LngLatBounds()
  for (const route of plan.routes) {
    for (const point of route.line) bounds.extend(point)
  }
  if (!bounds.isEmpty()) map.fitBounds(bounds, {
    padding: { top: 82, bottom: 151, left: 41, right: 56 },
    maxZoom: 11,
    duration: 0,
  })
}

export default function RouteMap(props: Props) {
  const { plan, selected, hour, showHeat, pointIndex } = props
  const surface = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MapInstance | null>(null)
  const handlers = useRef(props)
  const [ready, setReady] = useState(false)
  const [mapError, setMapError] = useState('')
  handlers.current = props

  useEffect(() => {
    if (!surface.current) return
    let map: MapInstance
    try {
      map = new maplibregl.Map({
        container: surface.current,
        style: baseStyle,
        center: [-106.72, 39.73],
        zoom: 6.2,
        maxZoom: 17,
        minZoom: 2,
        attributionControl: { compact: true },
        dragRotate: false,
        pitchWithRotate: false,
      })
    } catch {
      setMapError('The interactive map needs a browser with WebGL support.')
      return
    }
    mapRef.current = map
    const observer = new ResizeObserver(() => map.resize())
    observer.observe(surface.current)
    let fallback = false
    let initialized = false
    function useFallback() {
      if (initialized || fallback) return
      fallback = true
      setMapError('Basemap unavailable. Route and weather layers are still available.')
      map.setStyle({
        version: 8, sources: {}, layers: [{
          id: 'background', type: 'background', paint: { 'background-color': '#e9eee7' },
        }],
      })
    }
    const styleTimeout = window.setTimeout(useFallback, 9000)
    map.on('error', useFallback)
    map.on('style.load', () => {
      initialized = true
      window.clearTimeout(styleTimeout)
      for (const id of sources) map.addSource(id, { type: 'geojson', data: { ...empty, features: [] } })
      map.addLayer({
        id: 'forecast', type: 'heatmap', source: 'forecast', paint: {
          'heatmap-weight': ['get', 'weight'],
          'heatmap-intensity': 1.55,
          'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 4, 17, 7, 30, 10, 49, 14, 68],
          'heatmap-opacity': 0.68,
          'heatmap-color': ['interpolate', ['linear'], ['heatmap-density'],
            0, 'rgba(16,129,100,0)', .15, 'rgba(80,163,125,0.37)', .35, '#dfce71',
            .56, '#e6a258', .76, '#ce635a', 1, '#862e50'],
        },
      })
      map.addLayer({
        id: 'route-halo', type: 'line', source: 'routes', layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#fff', 'line-width': ['case', ['get', 'active'], 8, 5], 'line-opacity': .84 },
      })
      map.addLayer({
        id: 'route-lines', type: 'line', source: 'routes', layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': ['get', 'color'], 'line-width': ['case', ['get', 'active'], 4.6, 2.4],
          'line-opacity': ['case', ['get', 'active'], 1, .72],
        },
      })
      map.addLayer({
        id: 'points', type: 'circle', source: 'points', paint: {
          'circle-color': ['get', 'color'], 'circle-radius': ['case', ['get', 'active'], 5.1, 3],
          'circle-stroke-color': '#fff', 'circle-stroke-width': 1.5,
          'circle-opacity': ['case', ['get', 'active'], 1, .8],
        },
      })
      map.addLayer({
        id: 'focus', type: 'circle', source: 'focus', paint: {
          'circle-color': 'rgba(255,255,255,0)',
          'circle-stroke-width': 2.6, 'circle-radius': 10, 'circle-stroke-color': '#183e33',
        },
      })
      setReady(true)
    })
    map.on('click', (event) => {
      if (!initialized) return
      const feature = map.queryRenderedFeatures(event.point, { layers: ['points', 'route-lines'] })[0]
      if (!feature?.properties) return
      const { route, index } = feature.properties
      handlers.current.onRoute(String(route))
      if (feature.layer.id === 'points') handlers.current.onPoint(Number(index))
    })
    return () => {
      observer.disconnect()
      window.clearTimeout(styleTimeout)
      map.remove()
      mapRef.current = null
    }
  }, [])

  useEffect(() => {
    const map = mapRef.current
    if (ready && map) fit(map, plan)
  }, [plan, ready])

  useEffect(() => {
    if (!ready || !mapRef.current) return
    const map = mapRef.current
    const routes = (plan?.routes ?? []).slice().sort((a, b) => Number(a.id === selected) - Number(b.id === selected))
    ;(map.getSource('routes') as GeoJSONSource).setData({
      type: 'FeatureCollection',
      features: routes.map((route) => ({
        type: 'Feature', geometry: { type: 'LineString', coordinates: route.line },
        properties: { route: route.id, active: route.id === selected, color: routeColors[Number(route.id)] },
      })),
    })
    ;(map.getSource('points') as GeoJSONSource).setData({
      type: 'FeatureCollection',
      features: routes.flatMap((route) => route.checkpoints.map((point, index) => ({
        type: 'Feature' as const, geometry: { type: 'Point' as const, coordinates: point.position },
        properties: { route: route.id, index, active: route.id === selected, color: point.risk === null ? '#657875' : riskColors[point.risk] },
      }))),
    })
  }, [plan, selected, ready])

  useEffect(() => {
    if (!ready || !mapRef.current) return
    const selectedPoint = pointIndex === null ? null : plan?.routes.find((route) => route.id === selected)?.checkpoints[pointIndex]
    const source = mapRef.current.getSource('focus') as GeoJSONSource
    source.setData({
      type: 'FeatureCollection',
      features: selectedPoint ? [{ type: 'Feature', geometry: { type: 'Point', coordinates: selectedPoint.position }, properties: {} }] : [],
    })
  }, [plan, selected, pointIndex, ready])

  useEffect(() => {
    if (!ready || !mapRef.current) return
    const map = mapRef.current
    map.setLayoutProperty('forecast', 'visibility', showHeat ? 'visible' : 'none')
    if (!showHeat) return
    const frame = requestAnimationFrame(() => {
      const source = map.getSource('forecast') as GeoJSONSource
      source.setData({
        type: 'FeatureCollection',
        features: (plan?.forecast ?? []).flatMap(({ position, risks }) => risks[hour] === null ? [] : [{
          type: 'Feature', geometry: { type: 'Point', coordinates: position },
          properties: { weight: [.07, .25, .48, .74, 1][risks[hour]] },
        }]),
      })
    })
    return () => cancelAnimationFrame(frame)
  }, [plan, hour, ready, showHeat])

  return (
    <>
      <div className="map-surface" ref={surface} role="region" aria-label="Map displaying truck routes and weather checkpoints" />
      {mapError && <p className="map-notice" role="status">{mapError}</p>}
      <div className="map-tools" aria-label="Map controls">
        <button type="button" aria-label="Zoom in" disabled={!ready} onClick={() => mapRef.current?.zoomIn({ duration: 0 })}><Plus size={17} /></button>
        <button type="button" aria-label="Zoom out" disabled={!ready} onClick={() => mapRef.current?.zoomOut({ duration: 0 })}><Minus size={17} /></button>
        <button type="button" aria-label="Fit routes to map" disabled={!ready || !plan} onClick={() => { if (mapRef.current) fit(mapRef.current, plan) }}><LocateFixed size={16} /></button>
      </div>
    </>
  )
}
