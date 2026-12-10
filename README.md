# Weatherway

Weatherway compares truck routes by the weather forecast at estimated arrival. React and MapLibre show the map, route alternatives and checkpoints. Django calls the providers and owns the recommendation rules.

## Run locally

Requirements are Python 3.12+ and Node.js 22+. Install Python dependencies in a virtual environment and run these commands from this folder.

```sh
python -m pip install -r requirements.txt
npm ci
npm run build
python manage.py test tripplanner
python manage.py runserver
```

Open http://127.0.0.1:8000. For frontend development, start Django on port 8000, then run `npm run dev` in another terminal.

The first visit loads a **simulated Denver → Grand Junction** trip. It works with no API credentials. The labeled example uses simplified route geometry and simulated weather in the same scoring code as live trips.

## Live routing and hosting

Set `TOMTOM_API_KEY` in the Django process environment. The key needs access to TomTom Geocoding and Routing. In the UI, choose **Use live data** or edit either location, then compare. TomTom can return fewer than three distinct routes. The UI displays the number it received. The cargo input affects the assessment's weather adjustments. It does not represent gross vehicle weight for legal truck restrictions.

Django serves the Vite build and JSON from one origin on a container host. The Vercel configuration serves the same client and exposes Django as Python functions. On either host, set `DJANGO_SECRET_KEY` to a random secret and `TOMTOM_API_KEY` for live mode. Keep secrets on the server. On a container host, also set `DJANGO_DEBUG=0` and `DJANGO_ALLOWED_HOSTS` to the deployment hostname. The container binds to the host's `PORT` or port 8000. Health endpoint is `/api/health`.

Basemap © OpenStreetMap contributors and CARTO. Live forecasts use Open-Meteo. The live weather adapter uses the non-commercial endpoint for assessment evaluation. Check provider terms and quotas before using the app beyond evaluation.

## Forecast and ranking decisions

- Checkpoints use 10, 25 or 50-mile spacing and include both endpoints. The live adapter interpolates the routing provider's cumulative distance and time from road geometry. All API timestamps use UTC.
- Live wind uses 10 m wind speed interpolated between adjacent hourly values. Rain adds rain and showers, and snowfall is snow depth accumulated during the hour. For an ETA within an hour, use the precipitation total for the hourly interval containing the ETA.
- Use the worst of wind, rain and snow, including the load escalation. Shared precipitation breakpoints go to the higher severity. Exactly 1 in/hr rain and 3 in/hr snow remain Severe. Fractional wind values use half-open bands starting at 25, 35, 45 and 55 mph.
- Each checkpoint represents the road distance halfway to its neighbors. This covers the entire route, including the final partial interval. Average risk weights each checkpoint's ordinal severity (0–4) by its represented miles.
- Exclude routes with No Travel or missing forecast coverage from recommendation. Rank eligible routes by Severe miles, High miles, average risk, and travel time, in that order.
- The corridor overlay is a smoothed forecast preview anchored to departure. Scrubbing the hour updates the overlay from already loaded data. ETA-based checkpoint risks and rankings stay fixed.
- The UI accepts departure in the device time zone, shown as local in the form. The example's map and checkpoint clocks use Mountain Time. Live departures can be up to five days ahead. Trip distance is capped at 3,000 miles to bound provider work.

## Walkthrough outline

1. Open the hosted app and explain the trip form and example data label.
2. Compare the three route cards. Open the checkpoint list and inspect an ETA and its conditions on the map.
3. Scrub the forecast and explain why the ETA-based ranking stays fixed.
4. Lower the example load from 34,000 to 30,000 lb and recalculate. The high-wind I-70 checkpoints shift from No Travel to Severe.
5. Run a live trip and show the pipeline from TomTom progress, through weather batches, to the recommendation. Finish with the boundary and ranking tests.
