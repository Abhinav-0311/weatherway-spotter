import { useEffect, useLayoutEffect, useState } from 'react'

export type Theme = 'light' | 'dark'
export type Appearance = Theme | 'system'

const preferenceKey = 'weatherway-appearance'
const systemQuery = '(prefers-color-scheme: dark)'

function readPreference(): Appearance {
  try {
    const saved = localStorage.getItem(preferenceKey)
    if (saved === 'light' || saved === 'dark') return saved
  } catch {
    // Use the system preference if storage is unavailable.
  }
  return 'system'
}

export function useAppearance() {
  const [appearance, setAppearance] = useState<Appearance>(readPreference)
  const [systemDark, setSystemDark] = useState(() => window.matchMedia(systemQuery).matches)
  const theme: Theme = appearance === 'system' ? (systemDark ? 'dark' : 'light') : appearance

  useEffect(() => {
    const media = window.matchMedia(systemQuery)
    const update = () => setSystemDark(media.matches)
    media.addEventListener('change', update)
    update()
    return () => media.removeEventListener('change', update)
  }, [])

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#191B15' : '#F1EFE7')
  }, [theme])

  function selectAppearance(value: Appearance) {
    setAppearance(value)
    try {
      localStorage.setItem(preferenceKey, value)
    } catch {
      // The appearance still applies for this visit.
    }
  }

  return { appearance, theme, selectAppearance }
}

export const forecastColors = ['#E9BC72', '#DD874A', '#C14D3D', '#922C39'] as const

export const mapPalettes = {
  light: {
    ground: '#EDEADF', residential: '#E8E3D8', land: '#E1E4D4', park: '#D7E0CA', water: '#D1D8CC',
    building: '#DDD7C9', road: '#F9F6EE', roadCase: '#D0CABD', boundary: '#B2AB9B',
    label: '#645F54', majorLabel: '#4B4A3E', halo: '#F3F0E6',
    selected: '#245540', alternate: '#6C6053', unknown: '#625D50',
    risk: ['#216448', '#795910', '#A34416', '#AC283A', '#76182D'],
  },
  dark: {
    ground: '#24271F', residential: '#2B2D23', land: '#293023', park: '#313B2A', water: '#343B32',
    building: '#383A2C', road: '#45473A', roadCase: '#303228', boundary: '#676858',
    label: '#B3AE9B', majorLabel: '#D1CBB5', halo: '#21241C',
    selected: '#C4DDA2', alternate: '#C4B59D', unknown: '#C2B9A3',
    risk: ['#9BD3A0', '#F1C376', '#FFA274', '#F9928E', '#F5ADBC'],
  },
}
