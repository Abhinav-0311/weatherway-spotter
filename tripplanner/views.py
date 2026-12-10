import json
import math
import os
from datetime import UTC, datetime, timedelta

from django.conf import settings
from django.core.cache import cache
from django.core.exceptions import RequestDataTooBig
from django.http import FileResponse, JsonResponse
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_GET, require_POST

from . import demo
from .providers import ProviderError, grid_point, live_routes, live_weather
from .scoring import METER_PER_MILE, checkpoints, classify, recommend, score_route


@require_GET
def index(request):
    entry = settings.BASE_DIR / "dist" / "index.html"
    if not entry.exists():
        return JsonResponse({"error": "Build the React client with npm run build, or use the Vite dev server."}, status=503)
    return FileResponse(entry.open("rb"), content_type="text/html")


@require_GET
def health(request):
    return JsonResponse({"status": "ok", "liveRouting": bool(os.environ.get("TOMTOM_API_KEY"))})


def parse_trip(payload):
    if not isinstance(payload, dict) or type(payload.get("demo", False)) is not bool:
        raise ValueError("Send a trip object.")
    example = payload.get("demo", False)
    origin = demo.ORIGIN if example else payload.get("origin")
    destination = demo.DESTINATION if example else payload.get("destination")
    if any(not isinstance(place, str) or not 2 <= len(place.strip()) <= 150 for place in (origin, destination)):
        raise ValueError("Enter a valid origin and destination.")
    if origin.strip().casefold() == destination.strip().casefold():
        raise ValueError("Choose two different locations.")
    try:
        if type(payload.get("load")) not in (int, float):
            raise ValueError
        load = float(payload["load"])
        if not math.isfinite(load) or not 0 <= load <= 250_000:
            raise ValueError
    except (ValueError, OverflowError):
        raise ValueError("Enter a load from 0 to 250,000 lb.") from None
    spacing = payload.get("spacing", 25)
    if type(spacing) is not int or spacing not in (10, 25, 50):
        raise ValueError("Choose a checkpoint spacing of 10, 25, or 50 miles.")
    try:
        raw_departure = payload["departure"]
        if not isinstance(raw_departure, str):
            raise ValueError
        departure = datetime.fromisoformat(raw_departure)
        if departure.tzinfo is None:
            raise ValueError
        departure = departure.astimezone(UTC)
    except (KeyError, ValueError, OverflowError):
        raise ValueError("Enter a departure date and time with a UTC offset.") from None
    now = datetime.now(UTC)
    if not example and not now - timedelta(minutes=2) <= departure <= now + timedelta(days=5):
        raise ValueError("Choose a live departure within the next five days.")
    if example and not 2000 <= departure.year <= 2100:
        raise ValueError("Choose a valid example departure date.")
    return example, origin.strip(), destination.strip(), departure, load, spacing


def build_plan(example, origin, destination, departure, load, spacing):
    if example:
        routes = list(demo.routes())
    else:
        routes, origin, destination = live_routes(origin, destination, departure)
    if any(route.track[-1].meters > 3000 * METER_PER_MILE for route in routes):
        raise ProviderError("This planner supports trips up to 3,000 miles. Try one leg of this trip.", 422)

    samples = [checkpoints(route, spacing) for route in routes]
    corridor_spacing = max(10, max(route.track[-1].meters for route in routes) / METER_PER_MILE / 85)
    corridor = list(dict.fromkeys(grid_point(point.position)
                                  for route in routes for point in checkpoints(route, corridor_spacing)))
    if example:
        def weather_at(position, timestamp):
            return demo.weather(position, (timestamp - departure).total_seconds() / 3600)
    else:
        positions = [point.position for track in samples for point in track] + corridor
        last_eta = departure + timedelta(seconds=max(route.track[-1].seconds for route in routes))
        weather_at = live_weather(positions, departure, last_eta)

    results = [score_route(route, str(index), track, departure, load, weather_at)
               for index, (route, track) in enumerate(zip(routes, samples))]
    hours = [departure + timedelta(hours=hour) for hour in range(49)]
    forecast = [
        {"position": position, "risks": [classify(weather_at(position, hour), load)[0] for hour in hours]}
        for position in corridor
    ]
    return {
        "demo": example, "origin": origin, "destination": destination, "departure": departure.isoformat(),
        "load": load, "spacing": spacing, "recommendation": recommend(results), "routes": results, "forecast": forecast,
    }


@csrf_exempt
@require_POST
def plan(request):
    # Stateless JSON endpoint. No session credentials, cookies, or permissive cross-origin headers.
    if request.content_type != "application/json":
        return JsonResponse({"error": "Use application/json."}, status=415)
    try:
        trip = parse_trip(json.loads(request.body))
        if not trip[0] and os.environ.get("TOMTOM_API_KEY"):
            client = request.META.get("REMOTE_ADDR", "unknown")
            if not cache.add(f"live-trip:{client}", True, timeout=2):
                return JsonResponse({"error": "Wait a moment before requesting another live trip."}, status=429)
        return JsonResponse(build_plan(*trip))
    except RequestDataTooBig:
        return JsonResponse({"error": "Trip request is too large."}, status=413)
    except (ValueError, UnicodeDecodeError) as error:
        message = "Send a valid JSON trip." if isinstance(error, (json.JSONDecodeError, UnicodeDecodeError)) else str(error)
        return JsonResponse({"error": message}, status=400)
    except ProviderError as error:
        return JsonResponse({"error": str(error)}, status=error.status)
