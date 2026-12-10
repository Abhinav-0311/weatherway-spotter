from bisect import bisect_left
from dataclasses import dataclass
from datetime import timedelta
from math import asin, cos, radians, sin, sqrt

METER_PER_MILE = 1609.344
LEVELS = ("Low", "Moderate", "High", "Severe", "No Travel")


@dataclass(frozen=True)
class TrackPoint:
    position: tuple[float, float]
    meters: float
    seconds: float


@dataclass(frozen=True)
class Route:
    name: str
    track: list[TrackPoint]


def distance(a, b):
    lon1, lat1, lon2, lat2 = map(radians, (*a, *b))
    haversine = sin((lat2 - lat1) / 2) ** 2 + cos(lat1) * cos(lat2) * sin((lon2 - lon1) / 2) ** 2
    return 12_742_000 * asin(sqrt(min(1, haversine)))


def point_at(route, offsets, meters):
    right_index = bisect_left(offsets, meters)
    left, right = route.track[right_index - 1], route.track[right_index]
    fraction = (meters - left.meters) / (right.meters - left.meters)
    longitude_gap = (right.position[0] - left.position[0] + 180) % 360 - 180
    lon = (left.position[0] + fraction * longitude_gap + 180) % 360 - 180
    lat = left.position[1] + fraction * (right.position[1] - left.position[1])
    return TrackPoint((lon, lat), meters, left.seconds + fraction * (right.seconds - left.seconds))


def checkpoints(route, miles):
    offsets = [point.meters for point in route.track]
    step = miles * METER_PER_MILE
    interior = [point_at(route, offsets, index * step)
                for index in range(1, int(offsets[-1] // step) + 1) if index * step < offsets[-1] - 1e-6]
    return [route.track[0], *interior, route.track[-1]]


def classify(weather, load):
    if weather is None or any(value is None for value in weather):
        return None, "Forecast unavailable"
    wind, rain, snow = weather
    wind_level = sum(wind >= limit for limit in (25, 35, 45, 55))
    wind_reason = "Wind"
    if wind_level == 3 and load > 30_000:
        wind_level, wind_reason = 4, "Wind and load"
    elif wind_level == 2 and load > 40_000:
        wind_level, wind_reason = 3, "Wind and load"
    rain_level = sum((rain >= 0.10, rain >= 0.25, rain >= 0.50, rain > 1.00))
    snow_level = sum((snow >= 0.5, snow >= 1.0, snow >= 2.0, snow > 3.0))
    level, reason = max(((wind_level, wind_reason), (rain_level, "Rain"), (snow_level, "Snow")), key=lambda pair: pair[0])
    return level, reason if level else "Within low-risk thresholds"


def score_route(route, route_id, samples, departure, load, weather_at):
    counts = [0.0] * 5
    unknown = 0.0
    details = []
    last = route.track[-1]
    for index, sample in enumerate(samples):
        eta = departure + timedelta(seconds=sample.seconds)
        weather = weather_at(sample.position, eta)
        level, reason = classify(weather, load)
        start = (samples[index - 1].meters + sample.meters) / 2 if index else 0
        end = (samples[index + 1].meters + sample.meters) / 2 if index + 1 < len(samples) else last.meters
        miles = (end - start) / METER_PER_MILE
        if level is None:
            unknown += miles
        else:
            counts[level] += miles
        details.append({
            "position": sample.position, "eta": eta.isoformat(), "mile": round(sample.meters / METER_PER_MILE, 1),
            "risk": level, "reason": reason, "weather": weather,
        })
    distance_miles = last.meters / METER_PER_MILE
    average = sum(level * miles for level, miles in enumerate(counts)) / distance_miles if not unknown else None
    return {
        "id": route_id, "name": route.name, "line": [point.position for point in route.track],
        "miles": distance_miles, "seconds": last.seconds, "eta": details[-1]["eta"],
        "riskMiles": counts, "unknownMiles": unknown, "averageRisk": average,
        "checkpoints": details,
    }


def recommend(routes):
    eligible = [route for route in routes if not route["riskMiles"][4] and not route["unknownMiles"]]
    if not eligible:
        return {"id": None, "reason": "Every option has a No Travel checkpoint or incomplete weather coverage."}

    def ranking(route):
        return route["riskMiles"][3], route["riskMiles"][2], route["averageRisk"], route["seconds"]

    eligible.sort(key=ranking)
    best = eligible[0]
    if len(eligible) == 1:
        reason = "The only option with complete weather coverage and no No Travel checkpoints."
    else:
        labels = ("fewest Severe miles", "fewest High miles", "lowest average risk", "shortest travel time")
        reason = "Tied on weather risk and travel time."
        for index, (first, second) in enumerate(zip(ranking(best), ranking(eligible[1]))):
            if first < second:
                reason = f"Ranked first by {labels[index]}."
                break
    return {"id": best["id"], "reason": reason}
