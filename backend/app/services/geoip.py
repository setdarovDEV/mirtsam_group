"""Panel geolokatsiyasi: GPS (aniq) + IP (taxminiy zaxira).

Qurilma o'zi yuborgan GPS koordinata ustuvor — IP-lookup hech qachon
gps-manbali ma'lumotni bosib yozmaydi. IP uchun ip-api.com (45 req/min),
manzil matni uchun Nominatim reverse-geocoding ishlatiladi; ikkalasi ham
Redis'da keshlanadi. Xususiy (LAN/docker) IP'lar uchun serverning tashqi
(egress) IP joylashuvi olinadi: qurilma odatda server bilan bitta tarmoqda.
"""

import ipaddress
import json
import logging
import uuid

import httpx

logger = logging.getLogger(__name__)

GEO_CACHE_TTL = 24 * 3600
GEO_NEGATIVE_TTL = 600  # muvaffaqiyatsiz lookup'ni qayta-qayta urmaslik uchun
REVGEO_CACHE_TTL = 7 * 24 * 3600
_API_URL = "http://ip-api.com/json/{ip}?fields=status,lat,lon,city,country"
_NOMINATIM_URL = "https://nominatim.openstreetmap.org/reverse"


def client_ip(conn) -> str | None:
    """Request/WebSocket'dan haqiqiy klient IP'sini oladi (nginx ortida)."""
    fwd = conn.headers.get("x-forwarded-for")
    if fwd:
        return fwd.split(",")[0].strip()
    real = conn.headers.get("x-real-ip")
    if real:
        return real
    return conn.client.host if conn.client else None


def _is_public(ip: str) -> bool:
    try:
        return ipaddress.ip_address(ip).is_global
    except ValueError:
        return False


async def _fetch_geo(ip_for_query: str) -> dict | None:
    try:
        async with httpx.AsyncClient(timeout=8) as client:
            resp = await client.get(_API_URL.format(ip=ip_for_query))
            data = resp.json()
    except Exception:
        logger.warning("geoip: '%s' uchun so'rov muvaffaqiyatsiz", ip_for_query or "self")
        return None
    if data.get("status") != "success":
        return None
    return {
        "lat": data["lat"],
        "lng": data["lon"],
        "city": data.get("city"),
        "country": data.get("country"),
    }


async def resolve_ip(ip: str | None) -> dict | None:
    """IP -> {lat, lng, city, country} yoki None. Redis kesh bilan."""
    from app.services.ws_manager import manager

    public = bool(ip) and _is_public(ip)
    cache_key = f"geoip:{ip}" if public else "geoip:self"
    query = ip if public else ""

    cached = await manager.redis.get(cache_key)
    if cached is not None:
        try:
            return json.loads(cached)
        except (TypeError, ValueError):
            pass

    geo = await _fetch_geo(query)
    ttl = GEO_CACHE_TTL if geo else GEO_NEGATIVE_TTL
    await manager.redis.set(cache_key, json.dumps(geo), ex=ttl)
    return geo


async def reverse_geocode(lat: float, lng: float) -> dict | None:
    """Koordinata -> {address, city, country}. Nominatim + Redis kesh."""
    from app.services.ws_manager import manager

    cache_key = f"revgeo:{lat:.4f},{lng:.4f}"
    cached = await manager.redis.get(cache_key)
    if cached is not None:
        try:
            return json.loads(cached)
        except (TypeError, ValueError):
            pass

    result = None
    try:
        async with httpx.AsyncClient(timeout=10) as client:
            resp = await client.get(
                _NOMINATIM_URL,
                params={"format": "jsonv2", "lat": lat, "lon": lng, "zoom": 18, "accept-language": "uz,ru,en"},
                headers={"User-Agent": "signage-panel/1.0"},
            )
            data = resp.json()
        addr = data.get("address") or {}
        if data.get("display_name"):
            result = {
                "address": data["display_name"],
                "city": addr.get("city") or addr.get("town") or addr.get("village") or addr.get("county"),
                "country": addr.get("country"),
            }
    except Exception:
        logger.warning("geoip: reverse geocode (%s,%s) muvaffaqiyatsiz", lat, lng)

    ttl = REVGEO_CACHE_TTL if result else GEO_NEGATIVE_TTL
    await manager.redis.set(cache_key, json.dumps(result), ex=ttl)
    return result


async def update_panel_geo(panel_id: uuid.UUID, ip: str | None) -> None:
    """Fon vazifa: panelning geo maydonlarini IP bo'yicha yangilaydi.

    GPS'dan kelgan aniq joylashuvni hech qachon bosib yozmaydi."""
    from app.db.session import async_session_factory
    from app.models import Panel

    try:
        geo = await resolve_ip(ip)
        if geo is None:
            return
        async with async_session_factory() as db:
            panel = await db.get(Panel, panel_id)
            if panel is None or panel.geo_source == "gps":
                return
            panel.geo_lat = geo["lat"]
            panel.geo_lng = geo["lng"]
            panel.geo_city = geo["city"]
            panel.geo_country = geo["country"]
            panel.geo_source = "ip"
            panel.geo_accuracy = None
            panel.geo_address = None
            await db.commit()
    except Exception:
        logger.exception("geoip: panel %s geo yangilashda xato", panel_id)


async def update_panel_gps(panel_id: uuid.UUID, lat: float, lng: float, accuracy: float | None) -> None:
    """Fon vazifa: qurilma yuborgan GPS koordinatani saqlaydi (ustuvor manba)."""
    from app.db.session import async_session_factory
    from app.models import Panel

    try:
        rev = await reverse_geocode(lat, lng)
        async with async_session_factory() as db:
            panel = await db.get(Panel, panel_id)
            if panel is None:
                return
            panel.geo_lat = lat
            panel.geo_lng = lng
            panel.geo_source = "gps"
            panel.geo_accuracy = accuracy
            if rev:
                panel.geo_address = rev["address"]
                panel.geo_city = rev["city"] or panel.geo_city
                panel.geo_country = rev["country"] or panel.geo_country
            await db.commit()
    except Exception:
        logger.exception("geoip: panel %s GPS yangilashda xato", panel_id)
