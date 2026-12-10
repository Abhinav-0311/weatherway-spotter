import { useEffect, useRef, useState, type FormEvent } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowDownUp, ArrowRight, CalendarClock, ChevronDown, CloudSun, Compass, FlaskConical,
  Layers2, MapPin, Monitor, Moon, Navigation, OctagonMinus, RotateCcw, Sun, Wind, X,
} from 'lucide-react'
import RouteMap from './RouteMap'
import { forecastColors, mapPalettes, useAppearance, type Appearance } from './appearance'
import { duration, localInput, riskNames, timeLabel, type Route, type TripPlan } from './types'
import './styles.css'

const EXAMPLE = {
  origin: 'Denver, CO', destination: 'Grand Junction, CO', load: '34000', spacing: 25,
  departure: localInput(new Date(Date.now() + 3_600_000)),
}

function riskText(route: Route) {
  if (route.riskMiles[4]) return `${route.riskMiles[4].toFixed(1)} mi No Travel`
  if (route.unknownMiles) return `${route.unknownMiles.toFixed(1)} mi unknown forecast`
  if (route.riskMiles[3]) return `${route.riskMiles[3].toFixed(1)} mi Severe`
  if (route.riskMiles[2]) return `${route.riskMiles[2].toFixed(1)} mi High`
  if (route.riskMiles[1]) return `${route.riskMiles[1].toFixed(1)} mi Moderate`
  return 'Low risk throughout'
}

function App() {
  const { appearance, theme, selectAppearance } = useAppearance()
  const AppearanceIcon = appearance === 'system' ? Monitor : theme === 'dark' ? Moon : Sun
  const riskColors = mapPalettes[theme].risk
  const [form, setForm] = useState(EXAMPLE)
  const [plan, setPlan] = useState<TripPlan | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [pointIndex, setPointIndex] = useState<number | null>(null)
  const [hour, setHour] = useState(0)
  const [showHeat, setShowHeat] = useState(true)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [demoInput, setDemoInput] = useState(true)
  const activeRequest = useRef<AbortController | null>(null)
  const route = plan?.routes.find((option) => option.id === selected)
  const point = pointIndex === null ? null : route?.checkpoints[pointIndex]
  const zone = plan?.demo ? 'America/Denver' : undefined
  const forecastTime = plan ? new Date(new Date(plan.departure).getTime() + hour * 3_600_000) : null

  async function run(input: typeof EXAMPLE, example: boolean) {
    activeRequest.current?.abort()
    const controller = new AbortController()
    activeRequest.current = controller
    setLoading(true)
    setError('')
    try {
      const departure = new Date(input.departure)
      if (Number.isNaN(departure.getTime()) || input.load === '') throw new Error('Enter a departure and load weight.')
      const response = await fetch('/api/plan', {
        method: 'POST', signal: controller.signal, headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...input, departure: departure.toISOString(), load: Number(input.load), demo: example }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'The trip could not be planned.')
      if (controller.signal.aborted) return
      const result: TripPlan = data
      setPlan(result)
      setSelected(result.recommendation.id ?? result.routes[0]?.id ?? null)
      setHour(0)
      setPointIndex(null)
    } catch (caught) {
      if (!controller.signal.aborted) setError(caught instanceof Error ? caught.message : 'The trip could not be planned.')
    } finally {
      if (!controller.signal.aborted) setLoading(false)
    }
  }

  useEffect(() => {
    void run(EXAMPLE, true)
    return () => activeRequest.current?.abort()
  }, [])

  function loadExample() {
    setForm(EXAMPLE)
    setDemoInput(true)
    void run(EXAMPLE, true)
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void run(form, demoInput)
  }

  function selectRoute(id: string) {
    setSelected(id)
    setPointIndex(null)
  }

  return (
    <div className="app">
      <header className="masthead">
        <a className="brand" href="/" aria-label="Weatherway home">
          <span className="brand-mark"><Compass size={20} strokeWidth={1.8} /></span>
          <span>Weatherway</span>
        </a>
        <span className="header-product">Truck route planner</span>
        <div className="header-tools">
          {plan && <span className="data-source">
            <i aria-hidden="true" />
            <span className="source-full">{plan.demo ? 'Example data' : 'Live forecast'}</span>
            <span className="source-compact" aria-hidden="true">{plan.demo ? 'Example' : 'Live'}</span>
          </span>}
          <label className="appearance">
            <AppearanceIcon size={15} aria-hidden="true" />
            <select aria-label="Appearance" value={appearance} onChange={(event) => selectAppearance(event.target.value as Appearance)}>
              <option value="system">System</option>
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </select>
            <ChevronDown size={12} aria-hidden="true" />
          </label>
        </div>
      </header>

      <main className="workspace">
        <aside className="sidebar" aria-label="Trip inputs and route comparison">
          <section className="trip">
            <h1>Plan your trip</h1>
            <p className="intro">Compare road weather before you leave.</p>
            <form onSubmit={submit}>
              <div className="locations">
                <label>
                  <span>Origin</span>
                  <span className="control"><span className="origin-dot" /><input required maxLength={150} placeholder="City or address" value={form.origin} onChange={(event) => {
                    setDemoInput(false)
                    setForm({ ...form, origin: event.target.value })
                  }} /></span>
                </label>
                <label>
                  <span>Destination</span>
                  <span className="control"><MapPin size={15} /><input required maxLength={150} placeholder="City or address" value={form.destination} onChange={(event) => {
                    setDemoInput(false)
                    setForm({ ...form, destination: event.target.value })
                  }} /></span>
                </label>
                <button type="button" className="swap" aria-label="Swap origin and destination" onClick={() => {
                  setDemoInput(false)
                  setForm({ ...form, origin: form.destination, destination: form.origin })
                }}><ArrowDownUp size={15} /></button>
              </div>
              <div className="field-pair">
                <label><span>Departure <small>local</small></span><span className="control"><input type="datetime-local" required value={form.departure} onChange={(event) => setForm({ ...form, departure: event.target.value })} /></span></label>
                <label><span>Load</span><span className="control"><input type="number" min="0" max="250000" required value={form.load} onChange={(event) => setForm({ ...form, load: event.target.value })} /><span className="unit">lb</span></span></label>
              </div>
              <fieldset className="spacing">
                <legend>Checkpoint spacing</legend>
                <div className="segments">
                  {[10, 25, 50].map((spacing) => <label key={spacing}>
                    <input type="radio" name="spacing" value={spacing} checked={spacing === form.spacing} onChange={() => setForm({ ...form, spacing })} />
                    <span>{spacing} mi</span>
                  </label>)}
                </div>
              </fieldset>
              {error && <p className="error" role="alert">{error}</p>}
              <button className="primary" type="submit" disabled={loading}>
                {loading ? 'Analyzing routes…' : 'Compare routes'}<ArrowRight size={17} />
              </button>
              <div className="form-actions">
                <button type="button" onClick={loadExample} disabled={loading}><RotateCcw size={13} /> Load example</button>
                {demoInput && <button type="button" disabled={loading} onClick={() => {
                  setDemoInput(false)
                  setError('')
                }}><Navigation size={12} /> Use live data</button>}
              </div>
            </form>
          </section>

          <section className="results" aria-labelledby="results-heading" aria-busy={loading}>
            <div className="results-heading">
              <h2 id="results-heading">Route options</h2>
              {plan && <span>{plan.routes.length} found</span>}
            </div>
            {!plan && <p className="empty" role="status">{loading ? 'Loading the example…' : 'Compare a trip to see route options.'}</p>}
            {plan && (
              <>
                <div className={`recommendation ${plan.recommendation.id === null ? 'blocked' : ''}`} aria-live="polite">
                  {plan.recommendation.id === null ? <Wind size={17} /> : <Navigation size={16} />}
                  <div>
                    <strong>{plan.recommendation.id === null ? 'No route recommended' : `${plan.routes.find((option) => option.id === plan.recommendation.id)?.name} recommended`}</strong>
                    <p>{plan.recommendation.reason}</p>
                  </div>
                </div>
                {!plan.demo && plan.routes.length < 3 && <p className="empty">The routing provider found {plan.routes.length} distinct {plan.routes.length === 1 ? 'route' : 'routes'} for this trip.</p>}
                <ul className="route-list">
                  {plan.routes.map((option) => (
                    <li key={option.id}>
                      <button type="button" className="route-row" aria-pressed={option.id === selected} onClick={() => selectRoute(option.id)}>
                        <span className="route-chip" aria-hidden="true">{String.fromCharCode(65 + Number(option.id))}</span>
                        <span className="route-copy"><strong>{option.name}</strong><small className={option.riskMiles[4] ? 'no-travel' : undefined}>{Boolean(option.riskMiles[4]) && <OctagonMinus size={11} aria-hidden="true" />}{riskText(option)}</small></span>
                        <span className="route-time"><strong>{duration(option.seconds)}</strong><small>{Math.round(option.miles)} mi</small></span>
                      </button>
                    </li>
                  ))}
                </ul>
                {route && <details className="checkpoint-list" key={route.id}>
                  <summary><CalendarClock size={15} /> Checkpoint ETAs <ChevronDown size={15} /></summary>
                  <p>Arrival {timeLabel(route.eta, zone)} · {route.checkpoints.length} checkpoints</p>
                  <ol>{route.checkpoints.map((checkpoint, index) => (
                    <li key={index}><button type="button" onClick={() => setPointIndex(index)} aria-pressed={pointIndex === index}>
                      <span>Mi {checkpoint.mile}</span>
                      <span>{timeLabel(checkpoint.eta, zone)}</span>
                      <span style={{ color: checkpoint.risk === null ? undefined : riskColors[checkpoint.risk] }}>{checkpoint.risk === null ? 'Unknown' : riskNames[checkpoint.risk]}</span>
                    </button></li>
                  ))}</ol>
                </details>}
              </>
            )}
          </section>
        </aside>

        <section className="map-panel" aria-label="Trip map and hourly forecast">
          <RouteMap plan={plan} selected={selected} hour={hour} showHeat={showHeat} pointIndex={pointIndex} theme={theme} onRoute={selectRoute} onPoint={setPointIndex} />
          <div className="map-context">
            <div className="map-caption">
              <div className="map-caption-icon"><MapPin size={17} /></div>
              <div><span>Trip corridor</span><strong>{plan ? <>{plan.origin} <ArrowRight size={13} /> {plan.destination}</> : 'Choose a trip'}</strong></div>
            </div>
            {plan?.demo && <div className="example-note"><FlaskConical size={13} /> Simulated routes and weather</div>}
          </div>

          {point && route && <section className="point-card" aria-label="Selected checkpoint" aria-live="polite">
            <div className="point-heading"><div><span>{route.name} · Mile {point.mile}</span><h3>{timeLabel(point.eta, zone)}</h3></div>
              <button type="button" aria-label="Close checkpoint" onClick={() => setPointIndex(null)}><X size={17} /></button>
            </div>
            <div className="point-risk" style={{ color: point.risk === null ? undefined : riskColors[point.risk] }}>
              {point.risk === 4 && <OctagonMinus size={14} aria-hidden="true" />}
              <span><strong>{point.risk === null ? 'Unknown' : riskNames[point.risk]}</strong> · {point.reason}</span>
            </div>
            {point.weather && <dl className="weather-values">
              {['Wind', 'Rain', 'Snow'].map((label, index) => {
                const value = point.weather?.[index]
                return <div key={label}><dt>{label}</dt><dd>{value == null ? '–' : `${value.toFixed(index === 0 ? 1 : 2)} ${index === 0 ? 'mph' : 'in/hr'}`}</dd></div>
              })}
            </dl>}
          </section>}

          <section className="forecast" aria-label="Weather forecast controls">
            <div className="forecast-heading">
              <div className="forecast-icon"><CloudSun size={19} strokeWidth={1.8} /></div>
              <div><h2>Corridor forecast</h2><p>{forecastTime ? new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: zone }).format(forecastTime) + ' · ' + timeLabel(forecastTime, zone) : 'Select a trip to preview weather'}</p></div>
              <button type="button" aria-label="Show weather heatmap" title="Show weather heatmap" aria-pressed={showHeat} disabled={!plan} onClick={() => setShowHeat(!showHeat)}><Layers2 size={17} /></button>
            </div>
            <div className="timeline">
              <input type="range" min="0" max="48" step="1" value={hour} disabled={!plan || !showHeat} onChange={(event) => setHour(Number(event.target.value))} aria-label="Forecast hours after departure" aria-valuetext={`${hour} hours after departure`} style={{ '--progress': `${hour / 48 * 100}%` } as React.CSSProperties} />
              <div><span>Departure</span><output>{hour === 0 ? '0 h' : `+${hour} h`}</output><span>+48 h</span></div>
            </div>
            {showHeat && <div className="heat-scale" aria-label="Forecast intensity, lower to higher">
              <span>Lower</span><i style={{ '--heat-gradient': `linear-gradient(90deg, ${forecastColors.join(', ')})` } as React.CSSProperties} /><span>Higher</span>
            </div>}
            <ul className="legend" aria-label="Checkpoint risk scale">{riskNames.map((risk, index) => <li key={risk}>
              {index === 4 ? <OctagonMinus size={11} style={{ color: riskColors[index] }} aria-hidden="true" /> : <i style={{ background: riskColors[index] }} />}{risk}
            </li>)}</ul>
          </section>
        </section>
      </main>
      <footer>Weather risk is estimated from checkpoint forecasts.<span>{plan?.demo ? 'Example scenario' : plan ? 'Weather by Open-Meteo · Routing by TomTom' : ''}</span></footer>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
