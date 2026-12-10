import type { LayerSpecification, Map, StyleSpecification } from 'maplibre-gl'
import { mapPalettes, type Theme } from './appearance'

export const basemapUrl = 'https://basemaps.cartocdn.com/gl/positron-gl-style/style.json'

function layerColors(layer: LayerSpecification, theme: Theme): Record<string, string | number> {
  const palette = mapPalettes[theme]
  const id = layer.id
  switch (layer.type) {
    case 'background':
      return { 'background-color': palette.ground }
    case 'fill': {
      let color = palette.land
      if (id.startsWith('park')) color = palette.park
      else if (id.startsWith('water')) color = palette.water
      else if (id.startsWith('building')) color = palette.building
      else if (id.includes('residential')) color = palette.residential
      return { 'fill-color': color, 'fill-outline-color': color }
    }
    case 'line': {
      let color = palette.roadCase
      if (id.startsWith('water')) color = palette.water
      else if (id.startsWith('boundary')) color = palette.boundary
      else if (id.includes('fill')) color = palette.road
      return { 'line-color': color }
    }
    case 'symbol': {
      const major = id.startsWith('place_city') || id.startsWith('place_capital') || id === 'place_state'
      return { 'text-color': major ? palette.majorLabel : palette.label, 'text-halo-color': palette.halo, 'icon-opacity': 0 }
    }
    default:
      return {}
  }
}

export function themedStyle(style: StyleSpecification, theme: Theme): StyleSpecification {
  return {
    ...style,
    layers: style.layers.map((layer) => ({
      ...layer,
      paint: { ...('paint' in layer ? layer.paint : {}), ...layerColors(layer, theme) },
    } as LayerSpecification)),
  }
}

export function recolorBasemap(map: Map, layerIds: readonly string[], theme: Theme) {
  for (const layer of map.getStyle().layers) {
    if (!layerIds.includes(layer.id)) continue
    for (const [key, value] of Object.entries(layerColors(layer, theme))) map.setPaintProperty(layer.id, key, value)
  }
}
