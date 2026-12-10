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
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#191719' : '#F1F1F1')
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
    ground: '#EAEAEA', residential: '#E5E3E4', land: '#DFDFDF', park: '#D6D6D6', water: '#C8C6C7',
    building: '#D9D7D8', road: '#FAFAFA', roadCase: '#CECCCD', boundary: '#A7A3A5',
    label: '#5F5B5D', majorLabel: '#464244', halo: '#F4F4F4',
    selected: '#77365F', alternate: '#585456', unknown: '#6C6268',
    risk: ['#545053', '#7C5512', '#A34416', '#AA3025', '#741D29'],
  },
  dark: {
    ground: '#242224', residential: '#2C292B', land: '#2B292A', park: '#343133', water: '#161516',
    building: '#383537', road: '#454144', roadCase: '#302D2F', boundary: '#676265',
    label: '#B9B3B6', majorLabel: '#D9D3D7', halo: '#211F21',
    selected: '#EDB1D8', alternate: '#C2B9BE', unknown: '#AEA0A9',
    risk: ['#C4BEC1', '#F1C376', '#FFA274', '#FB8C7C', '#FFA3A6'],
  },
}
