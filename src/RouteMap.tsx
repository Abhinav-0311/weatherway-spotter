import { useEffect, useRef, useState } from 'react'
import maplibregl, { LngLatBounds, type GeoJSONSource, type Map as MapInstance } from 'maplibre-gl'
import { LocateFixed, Minus, Plus } from 'lucide-react'
import { forecastColors, mapPalettes, type Theme } from './appearance'
import { basemapUrl, recolorBasemap, themedStyle } from './basemap'
import type { TripPlan } from './types'
import 'maplibre-gl/dist/maplibre-gl.css'

type Props = {
  plan: TripPlan | null
  selected: string | null
  hour: number
  showHeat: boolean
  pointIndex: number | null
  theme: Theme
  onRoute: (id: string) => void
  onPoint: (index: number) => void
}

const empty = { type: 'FeatureCollection', features: [] } as const
const sources = ['forecast', 'routes', 'points', 'focus'] as const
const routePatterns = [[1, 0], [2.8, 1.5], [.15, 1.65]]
const routeLayers = routePatterns.map((_, index) => `route-line-${index}`)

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
  const { plan, selected, hour, showHeat, pointIndex, theme } = props
  const surface = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MapInstance | null>(null)
  const handlers = useRef(props)
  const basemapLayers = useRef<string[]>([])
  const [ready, setReady] = useState(false)
  const [mapError, setMapError] = useState('')
  handlers.current = props

  useEffect(() => {
    if (!surface.current) return
    let map: MapInstance
    try {
      map = new maplibregl.Map({
        container: surface.current,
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
          id: 'background', type: 'background', paint: { 'background-color': mapPalettes[handlers.current.theme].ground },
        }],
      })
    }
    const styleTimeout = window.setTimeout(useFallback, 9000)
    map.on('error', useFallback)
    map.on('style.load', () => {
      if (initialized) return
      initialized = true
      basemapLayers.current = map.getStyle().layers.map((layer) => layer.id)
      const palette = mapPalettes[handlers.current.theme]
      window.clearTimeout(styleTimeout)
      for (const id of sources) map.addSource(id, { type: 'geojson', data: { ...empty, features: [] } })
      map.addLayer({
        id: 'forecast', type: 'heatmap', source: 'forecast', paint: {
          'heatmap-weight': ['get', 'weight'],
          'heatmap-intensity': 1.55,
          'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 4, 17, 7, 30, 10, 49, 14, 68],
          'heatmap-opacity': 0.68,
          'heatmap-color': ['interpolate', ['linear'], ['heatmap-density'],
            0, 'rgba(233,188,114,0)', .14, 'rgba(233,188,114,0.25)', .35, forecastColors[0],
            .56, forecastColors[1], .76, forecastColors[2], 1, forecastColors[3]],
        },
      })
      map.addLayer({
        id: 'route-halo', type: 'line', source: 'routes', layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': palette.halo, 'line-width': ['case', ['get', 'active'], 7.5, 4.5], 'line-opacity': .84 },
      })
      for (const [index, pattern] of routePatterns.entries()) {
        map.addLayer({
          id: routeLayers[index], type: 'line', source: 'routes',
          filter: ['==', ['get', 'route'], String(index)],
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': ['get', 'color'], 'line-width': ['case', ['get', 'active'], 4.5, 2.7],
            'line-dasharray': pattern,
          },
        })
      }
      if (map.getStyle().glyphs) map.addLayer({
        id: 'route-labels', type: 'symbol', source: 'routes',
        layout: { 'symbol-placement': 'line-center', 'text-field': ['get', 'letter'], 'text-font': ['Open Sans Bold'], 'text-size': 13, 'text-offset': [0, -1], 'text-rotation-alignment': 'viewport' },
        paint: { 'text-color': ['get', 'color'], 'text-halo-color': palette.halo, 'text-halo-width': 2.5 },
      })
      map.addLayer({
        id: 'points', type: 'circle', source: 'points', paint: {
          'circle-color': ['get', 'color'], 'circle-radius': ['case', ['get', 'stop'], 6, ['get', 'active'], 5.1, 3],
          'circle-stroke-color': palette.halo, 'circle-stroke-width': ['case', ['get', 'stop'], 2.5, 1.5],
          'circle-opacity': ['case', ['get', 'active'], 1, .8],
        },
      })
      map.addLayer({
        id: 'focus', type: 'circle', source: 'focus', paint: {
          'circle-color': 'rgba(255,255,255,0)',
          'circle-stroke-width': 2.6, 'circle-radius': 10, 'circle-stroke-color': palette.selected,
        },
      })
      setReady(true)
    })
    map.on('click', (event) => {
      if (!initialized) return
      const feature = map.queryRenderedFeatures(event.point, { layers: ['points', ...routeLayers] })[0]
      if (!feature?.properties) return
      const { route, index } = feature.properties
      handlers.current.onRoute(String(route))
      if (feature.layer.id === 'points') handlers.current.onPoint(Number(index))
    })
    map.setStyle(basemapUrl, {
      transformStyle: (_, nextStyle) => themedStyle(nextStyle, handlers.current.theme),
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
    const map = mapRef.current
    if (!ready || !map) return
    const palette = mapPalettes[theme]
    recolorBasemap(map, basemapLayers.current, theme)
    map.setPaintProperty('route-halo', 'line-color', palette.halo)
    map.setPaintProperty('points', 'circle-stroke-color', palette.halo)
    map.setPaintProperty('focus', 'circle-stroke-color', palette.selected)
    if (map.getLayer('route-labels')) map.setPaintProperty('route-labels', 'text-halo-color', palette.halo)
  }, [ready, theme])

  useEffect(() => {
    if (!ready || !mapRef.current) return
    const map = mapRef.current
    const palette = mapPalettes[theme]
    const routes = (plan?.routes ?? []).slice().sort((a, b) => Number(a.id === selected) - Number(b.id === selected))
    ;(map.getSource('routes') as GeoJSONSource).setData({
      type: 'FeatureCollection',
      features: routes.map((route) => ({
        type: 'Feature', geometry: { type: 'LineString', coordinates: route.line },
        properties: { route: route.id, letter: String.fromCharCode(65 + Number(route.id)), active: route.id === selected, color: route.id === selected ? palette.selected : palette.alternate },
      })),
    })
    ;(map.getSource('points') as GeoJSONSource).setData({
      type: 'FeatureCollection',
      features: routes.flatMap((route) => route.checkpoints.map((point, index) => ({
        type: 'Feature' as const, geometry: { type: 'Point' as const, coordinates: point.position },
        properties: { route: route.id, index, active: route.id === selected, stop: point.risk === 4, color: point.risk === null ? palette.unknown : palette.risk[point.risk] },
      }))),
    })
  }, [plan, selected, ready, theme])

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
