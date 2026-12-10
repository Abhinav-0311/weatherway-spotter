import os
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from hashlib import sha256
from urllib.parse import quote

import requests
from django.core.cache import cache

from .scoring import Route, TrackPoint, distance


class ProviderError(Exception):
    def __init__(self, message, status=502):
        super().__init__(message)
        self.status = status


def get_json(url, params, provider):
    try:
        response = requests.get(url, params=params, timeout=(4, 12))
        response.raise_for_status()
        return response.json()
    except (requests.RequestException, ValueError):
        raise ProviderError(f"{provider} is temporarily unavailable. Try again shortly.") from None


def geocode(query, key):
    cache_key = "place:" + sha256(query.casefold().encode()).hexdigest()
    cached = cache.get(cache_key)
    if cached is not None:
        return cached
    data = get_json(
        f"https://api.tomtom.com/search/2/geocode/{quote(query, safe='')}.json",
        {"key": key, "limit": 1}, "Place search",
    )
    if not data.get("results"):
        raise ProviderError(f'No place found for "{query}". Try adding a state or postal code.', 422)
    result = data["results"][0]
    point = result["position"]
    match = ((point["lat"], point["lon"]), result.get("address", {}).get("freeformAddress", query))
    cache.set(cache_key, match, 3600)
    return match


def parse_route(raw, name):
    points = [(p["longitude"], p["latitude"]) for leg in raw["legs"] for p in leg["points"]]
    progress = raw["progress"]
    output = []
    for left, right in zip(progress, progress[1:]):
        start, end = left["pointIndex"], right["pointIndex"]
        offsets = [0.0]
        for index in range(start + 1, end + 1):
            offsets.append(offsets[-1] + distance(points[index - 1], points[index]))
        for index in range(start, end):
            fraction = offsets[index - start] / offsets[-1] if offsets[-1] else 0.0
            meters = left["distanceInMeters"] + fraction * (right["distanceInMeters"] - left["distanceInMeters"])
            seconds = left["travelTimeInSeconds"] + fraction * (right["travelTimeInSeconds"] - left["travelTimeInSeconds"])
            if not output or meters > output[-1].meters:
                output.append(TrackPoint(points[index], meters, seconds))
    final = progress[-1]
    if not output or final["distanceInMeters"] <= output[-1].meters:
        raise ValueError("Route has insufficient distance")
    output.append(TrackPoint(points[-1], final["distanceInMeters"], final["travelTimeInSeconds"]))
    return Route(name, output)


def live_routes(origin, destination, departure):
    key = os.environ.get("TOMTOM_API_KEY")
    if not key:
        raise ProviderError("Live routing is not configured. Load the example trip to explore the planner.", 503)
    with ThreadPoolExecutor(max_workers=2) as executor:
        start_task = executor.submit(geocode, origin, key)
        end_task = executor.submit(geocode, destination, key)
        (start, start_label), (end, end_label) = start_task.result(), end_task.result()
    if start == end:
        raise ProviderError("Choose two different locations.", 422)
    points = f"{start[0]},{start[1]}:{end[0]},{end[1]}"
    data = get_json(
        f"https://api.tomtom.com/routing/1/calculateRoute/{points}/json",
        {"key": key, "travelMode": "truck", "maxAlternatives": 2, "routeType": "fastest",
         "departAt": departure.isoformat(timespec="seconds"), "routeRepresentation": "polyline",
         "extendedRouteRepresentation": ["distance", "travelTime"]}, "Truck routing",
    )
    raw_routes = data.get("routes", [])
    if not raw_routes:
        raise ProviderError("No truck routes were found for this trip.", 422)
    try:
        unique = {}
        for raw in raw_routes[:3]:
            key = tuple((p["latitude"], p["longitude"]) for leg in raw["legs"] for p in leg["points"])
            if key not in unique:
                unique[key] = parse_route(raw, f"Route {chr(65 + len(unique))}")
    except (KeyError, IndexError, TypeError, ValueError):
        raise ProviderError("The truck routing provider returned incomplete route timing.") from None
    return list(unique.values()), start_label, end_label


def grid_point(position):
    return tuple(round(value, 2) for value in position)


def fetch_weather_batch(points, start_date, end_date):
    data = get_json(
        "https://api.open-meteo.com/v1/forecast",
        {"longitude": ",".join(str(lon) for lon, _ in points), "latitude": ",".join(str(lat) for _, lat in points),
         "timezone": "GMT", "start_date": start_date, "end_date": end_date,
         "hourly": "wind_speed_10m,rain,showers,snowfall", "wind_speed_unit": "mph",
         "precipitation_unit": "inch"}, "Weather forecast",
    )
    locations = data if isinstance(data, list) else [data]
    if len(locations) != len(points):
        raise ProviderError("Weather response did not match the trip locations.")
    result = {}
    try:
        for point, location in zip(points, locations):
            hourly = location["hourly"]
            units = location["hourly_units"]
            snow_factor = 1 / 2.54 if units["snowfall"] == "cm" else 1
            if units["snowfall"] not in ("cm", "inch") or units["rain"] != "inch" or units["showers"] != "inch":
                raise ValueError("Unexpected precipitation units")
            result[point] = {
                key: (wind, rain + showers if rain is not None and showers is not None else None,
                      snow * snow_factor if snow is not None else None)
                for key, wind, rain, showers, snow in zip(
                    hourly["time"], hourly["wind_speed_10m"], hourly["rain"], hourly["showers"], hourly["snowfall"],
                    strict=True,
                )
            }
    except (KeyError, TypeError, ValueError):
        raise ProviderError("The weather provider returned incomplete forecast data.") from None
    return result


def live_weather(positions, departure, last_eta):
    points = sorted({grid_point(position) for position in positions})
    start_date = departure.date().isoformat()
    end_date = (max(departure + timedelta(hours=48), last_eta) + timedelta(hours=1)).date().isoformat()

    def key(point):
        longitude, latitude = point
        return f"forecast:{start_date}:{end_date}:{longitude:.2f}:{latitude:.2f}"

    existing = cache.get_many([key(point) for point in points])
    series = {point: existing[key(point)] for point in points if key(point) in existing}
    missing = [point for point in points if point not in series]
    batches = [missing[index:index + 35] for index in range(0, len(missing), 35)]
    with ThreadPoolExecutor(max_workers=4) as executor:
        futures = [executor.submit(fetch_weather_batch, batch, start_date, end_date) for batch in batches]
        for future in futures:
            batch = future.result()
            series.update(batch)
            cache.set_many({key(point): values for point, values in batch.items()}, timeout=900)

    def at(position, timestamp):
        values = series[grid_point(position)]
        hour = timestamp.replace(minute=0, second=0, microsecond=0)
        next_hour = hour + timedelta(hours=1)
        now = values.get(hour.strftime("%Y-%m-%dT%H:%M"))
        following = values.get(next_hour.strftime("%Y-%m-%dT%H:%M"))
        elapsed = (timestamp - hour).total_seconds() / 3600
        if not elapsed:
            return now
        if not now or not following:
            return None
        wind = now[0] + elapsed * (following[0] - now[0]) if now[0] is not None and following[0] is not None else None
        return wind, following[1], following[2]

    return at
