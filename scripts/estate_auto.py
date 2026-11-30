"""LOCATION REEL — "nhập vị trí là ra video": one address in, a 9:16 real-estate location video out (~35 s, music, SFX).

    python -X utf8 estate_auto.py --address "52 Trần Quang Khải, Tân Định, TP.HCM" -o work/tan_dinh
    python -X utf8 estate_auto.py listing.json -o work/tan_dinh            # with photo, specs, price (below)
    python -X utf8 estate_auto.py listing.json -o work/tan_dinh --stills 3,9,15,21,27,33   # check frames first (fast)

listing.json (everything but the address is optional):
{
  "address": "Trần Quang Khải, Tân Định, Hồ Chí Minh",      # or "at": [lat, lon] (a pin from Google Maps is the most exact)
  "photo": "nha.jpg",                                        # the house photo: floats over the plot all video + spec scene
  "title": "Nhà phố Tân Định", "kicker": "Chính chủ bán",
  "specs": [{"k": "Mặt tiền", "v": "Ngang gần 5m"}, {"k": "Vỉa hè rộng", "v": "Ô tô 2 chiều"},
            {"k": "Kết cấu", "v": "5 tầng + thang máy"}, {"k": "Pháp lý", "v": "Hết lộ giới - sổ vuông"}],   # icon guessed from k
  "price": {"kicker": "Hợp đồng thuê ổn định", "value": "60 triệu/tháng"},
  "compare": {"old": {"k": "Giá thị trường", "v": "25+ tỷ"}, "new": {"k": "Giá chào bán", "v": "21,5 tỷ", "note": "(TL)"}},
  "radius_km": 1,
  "landmarks": ["Sân bay Tân Sơn Nhất", "Chợ Bến Thành"],   # route cards; default = nearest airport + a famous place 1–6 km away
  "music": "nhac.mp3" | {"suno": "modern luxury real estate, deep pulse, piano"} | null (soft generated bed),
  "env": "C:/path/.env",                                    # KIE_API_KEY for suno
  "badge": {"text": "Tên môi giới", "sub": "SĐT"}
}

What it does (all free data, cached): Nominatim (address, ward + city boundaries), Overpass (amenities, main roads,
rivers), OSRM (driving routes, km, minutes), Esri imagery (credit stays on screen), Wikimedia Commons photos of the
amenities (authors + licences written to credits.txt — paste them in the caption). Distances say "~"; the ward
boundary is OpenStreetMap's, not a legal plot.
Scenes: clouds → city lights up gold → dive to the ward (gold slab, name lying on it) → house photo pin → routes to the
landmarks with photo cards → spec sheet → main roads light up with name plates + amenity photos → scan ring + amenity
pins with light lines → rivers glow + price compare. Rendered in one Remotion pass (LocationReel), then music + SFX.
"""
from __future__ import annotations

import argparse
import json
import math
import re
import subprocess
import sys
import unicodedata
from pathlib import Path

HERE = Path(__file__).resolve().parent
SKILL = HERE.parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(SKILL / "motion"))
import geo  # noqa: E402

W, H, S = 1080, 1920, 1.5
NOMI = "https://nominatim.openstreetmap.org"


# ------------------------------------------------------------------ data
def reverse(lat: float, lon: float, zoom: int, polygon: float | None = None) -> dict:
    p = {"lat": lat, "lon": lon, "format": "json", "zoom": zoom, "addressdetails": 1}
    if polygon is not None:
        p.update({"polygon_geojson": 1, "polygon_threshold": polygon})
    return geo._get(f"{NOMI}/reverse", p, wait=1.1)


def ring_of(gj: dict) -> list[tuple[float, float]]:
    if gj.get("type") == "Polygon":
        return [(q[1], q[0]) for q in gj["coordinates"][0]]
    if gj.get("type") == "MultiPolygon":
        return [(q[1], q[0]) for q in max(gj["coordinates"], key=lambda c: len(c[0]))[0]]
    return []


def merc_ring(ring: list[tuple[float, float]], max_pts: int = 110) -> list[list[float]]:
    pts = [geo.merc(*q) for q in ring]
    if len(pts) > 3 and pts[0] == pts[-1]:
        pts = pts[:-1]
    span = max(max(p[0] for p in pts) - min(p[0] for p in pts), max(p[1] for p in pts) - min(p[1] for p in pts)) or 1e-9
    tol = span / 2000
    out = pts
    while len(out) > max_pts:
        out = geo.simplify(pts, tol)  # open path: equal end points make Douglas-Peucker drop everything
        tol *= 1.6
    return [[round(a, 10), round(b, 10)] for a, b in out]


def strip_admin(name: str) -> str:
    return re.sub(r"^(Phường|Xã|Thị trấn|Đặc khu|Quận|Huyện|Thành phố|Tỉnh)\s+", "", name or "").strip()


def overpass(q: str) -> dict:
    last = None
    for ep in geo.OVERPASS:
        try:
            return geo._post(ep, {"data": q}, timeout=90)
        except Exception as e:  # noqa: BLE001
            last = e
    raise SystemExit(f"Overpass không trả lời: {last}")


CATS = [  # (tag test, kicker, icon, priority)
    (lambda t: t.get("amenity") == "marketplace", "Chợ", "cart", 1),
    (lambda t: t.get("amenity") == "hospital", "Bệnh viện", "hospital", 2),
    (lambda t: t.get("leisure") == "park", "Công viên", "tree", 3),
    (lambda t: t.get("amenity") == "place_of_worship" and t.get("religion") == "christian", "Nhà thờ", "star", 4),
    (lambda t: t.get("amenity") == "place_of_worship" and t.get("religion") == "buddhist", "Chùa", "star", 5),
    (lambda t: t.get("amenity") in ("school", "university", "college"), "Trường học", "school", 6),
    (lambda t: t.get("shop") in ("mall", "department_store"), "TTTM", "cart", 7),
    (lambda t: t.get("shop") == "supermarket", "Siêu thị", "cart", 8),
    (lambda t: t.get("tourism") in ("attraction", "museum") or "historic" in t, "Địa danh", "flag", 9),
]


def classify(tags: dict):
    for test, kicker, icon, pr in CATS:
        if test(tags):
            return kicker, icon, pr
    return None


def split_name(name: str, kicker: str) -> tuple[str, str]:
    """'Chợ Tân Định' -> ('Chợ', 'Tân Định'); 'Bệnh viện Đa khoa Tân Định' -> ('Bệnh viện Đa khoa', 'Tân Định') when long."""
    low = name.lower()
    for pre in ("sân bay quốc tế", "sân bay", "bệnh viện đa khoa", "bệnh viện", "trường đại học", "trường thpt", "trường thcs", "trường tiểu học", "trường",
                "nhà thờ giáo xứ", "nhà thờ", "chùa", "chợ", "công viên", "siêu thị", "trung tâm thương mại"):
        if low.startswith(pre + " ") and len(name) > len(pre) + 2:
            return name[:len(pre)].strip().capitalize(), name[len(pre):].strip()
    return kicker, name


def amenities(lat: float, lon: float, radius: float) -> list[dict]:
    q = f"""[out:json][timeout:60];
(nwr["amenity"~"^(marketplace|hospital|school|university|college|place_of_worship)$"]["name"](around:{radius:.0f},{lat},{lon});
 nwr["leisure"="park"]["name"](around:{radius:.0f},{lat},{lon});
 nwr["shop"~"^(mall|department_store|supermarket)$"]["name"](around:{radius:.0f},{lat},{lon});
 nwr["tourism"~"^(attraction|museum)$"]["name"](around:{radius:.0f},{lat},{lon}););
out center tags;"""
    out = []
    for el in overpass(q).get("elements", []):
        tg = el.get("tags", {})
        c = classify(tg)
        la, lo = (el.get("lat"), el.get("lon")) if "lat" in el else ((el.get("center") or {}).get("lat"), (el.get("center") or {}).get("lon"))
        if not c or la is None:
            continue
        name = tg.get("name:vi") or tg.get("name")
        d = geo.haversine_km((lat, lon), (la, lo))
        if d < 0.08:
            continue
        out.append({"name": name, "kicker": c[0], "icon": c[1], "pr": c[2], "at": [la, lon] if False else [la, lo], "km": d, "tags": tg,
                    "fame": int(bool(tg.get("wikidata"))) + int(bool(tg.get("wikipedia"))) + int(bool(tg.get("wikimedia_commons") or tg.get("image")))})
    return out


def pick_amenities(items: list[dict], n: int = 5, min_m: float = 230) -> list[dict]:
    """one per category, famous + near first, at least min_m from each other and from the house (pins never pile up); at most n"""
    best: dict[str, dict] = {}
    for it in sorted(items, key=lambda x: (x["pr"], x["km"] - 0.35 * x["fame"])):  # categories in priority order: the market wins a clash
        k = it["kicker"]
        if it["km"] * 1000 < min_m * 0.7:
            continue
        if any(geo.haversine_km(tuple(it["at"]), tuple(b["at"])) * 1000 < min_m for b in best.values()):
            continue
        if k not in best and not any(it["name"] == b["name"] for b in best.values()):
            best[k] = it
    return sorted(best.values(), key=lambda x: (x["pr"], x["km"]))[:n]


def landmarks_auto(lat: float, lon: float) -> list[dict]:
    out = []
    q = f"""[out:json][timeout:60];nwr["aeroway"="aerodrome"]["iata"](around:45000,{lat},{lon});out center tags;"""
    ap = []
    for el in overpass(q).get("elements", []):
        tg = el.get("tags", {})
        la, lo = (el.get("lat"), el.get("lon")) if "lat" in el else (el["center"]["lat"], el["center"]["lon"])
        ap.append((geo.haversine_km((lat, lon), (la, lo)), tg, la, lo))
    if ap:
        d, tg, la, lo = min(ap, key=lambda x: x[0])
        nm = tg.get("name:vi") or tg.get("name")
        out.append({"name": nm, "kicker": "Sân bay", "icon": "plane", "at": [la, lo], "tags": tg})
    q = f"""[out:json][timeout:60];
(nwr["tourism"~"^(attraction|museum)$"]["wikipedia"](around:6000,{lat},{lon}); nwr["amenity"="marketplace"]["wikipedia"](around:6000,{lat},{lon});
 nwr["historic"]["wikipedia"](around:6000,{lat},{lon}););out center tags;"""
    cand = []
    for el in overpass(q).get("elements", []):
        tg = el.get("tags", {})
        la, lo = (el.get("lat"), el.get("lon")) if "lat" in el else ((el.get("center") or {}).get("lat"), (el.get("center") or {}).get("lon"))
        if la is None:
            continue
        d = geo.haversine_km((lat, lon), (la, lo))
        if 1.2 <= d <= 6:
            c = classify(tg) or ("Địa danh", "flag", 9)
            cand.append((d - 0.6 * bool(tg.get("wikimedia_commons") or tg.get("image")), tg, la, lo, c))
    if cand:
        _, tg, la, lo, c = min(cand, key=lambda x: x[0])
        out.append({"name": tg.get("name:vi") or tg.get("name"), "kicker": c[0], "icon": c[1], "at": [la, lo], "tags": tg})
    return out


def commons_file(tags: dict) -> str | None:
    wc = tags.get("wikimedia_commons", "")
    if wc.startswith("File:"):
        return wc[5:]
    img = tags.get("image", "")
    m = re.search(r"(?:File:|/wiki/File:|commons/[0-9a-f]/[0-9a-f]{2}/)([^/?#]+\.(?:jpe?g|png|webp))", img, re.I)
    if m:
        return m.group(1)
    qid = tags.get("wikidata")
    if qid:
        try:
            d = geo._get(f"https://www.wikidata.org/wiki/Special:EntityData/{qid}.json", wait=0.2)
            cl = d["entities"][qid]["claims"].get("P18")
            if cl:
                return cl[0]["mainsnak"]["datavalue"]["value"]
        except Exception:  # noqa: BLE001
            return None
    return None


def commons_photo(tags: dict, out_dir: Path, slug: str) -> tuple[str | None, str | None]:
    """download a 640 px thumbnail of the place's Commons photo; returns (path, credit line)"""
    f = commons_file(tags)
    if not f:
        return None, None
    try:
        info = geo._get("https://commons.wikimedia.org/w/api.php", {"action": "query", "titles": f"File:{f}", "prop": "imageinfo",
                                                                     "iiprop": "url|extmetadata", "iiurlwidth": 640, "format": "json"}, wait=0.2)
        page = next(iter(info["query"]["pages"].values()))
        ii = page["imageinfo"][0]
        data = geo._get(ii.get("thumburl") or ii["url"], binary=True, wait=0.2)
        ext = ".png" if (ii.get("thumburl") or ii["url"]).lower().endswith(".png") else ".jpg"
        out_dir.mkdir(parents=True, exist_ok=True)
        p = out_dir / f"{slug}{ext}"
        p.write_bytes(data)
        md = ii.get("extmetadata", {})
        artist = re.sub(r"<[^>]+>", "", md.get("Artist", {}).get("value", "")).strip() or "không rõ"
        lic = md.get("LicenseShortName", {}).get("value", "")
        return str(p), f"{f} — {artist} — {lic} (Wikimedia Commons)"
    except Exception as e:  # noqa: BLE001
        print(f"[ảnh] bỏ qua {f}: {e}", file=sys.stderr)
        return None, None


def slugify(s: str) -> str:
    s = unicodedata.normalize("NFD", s).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-zA-Z0-9]+", "_", s).strip("_").lower()[:40] or "x"


SPEC_ICON = [("mặt tiền", "plan"), ("ngang", "plan"), ("diện tích", "plan"), ("vỉa hè", "car"), ("ô tô", "car"), ("hẻm", "car"), ("đường", "car"),
             ("kết cấu", "home"), ("tầng", "home"), ("phòng", "key"), ("pháp lý", "doc"), ("sổ", "doc"), ("hướng", "sun"), ("giá", "money"),
             ("thuê", "money"), ("tiện ích", "star")]


def spec_icon(k: str) -> str:
    low = k.lower()
    return next((ic for w, ic in SPEC_ICON if w in low), "check")


# ------------------------------------------------------------------ camera helpers
def z_fit(du: float, dv: float, frac_w: float = 0.85, frac_h: float = 0.6) -> float:
    zu = math.log2(W * frac_w / (256 * S * max(du, 1e-12)))
    zv = math.log2(H * frac_h / (256 * S * max(dv, 1e-12)))
    return round(min(zu, zv), 2)


def bbox(pts: list[list[float]]):
    us, vs = [p[0] for p in pts], [p[1] for p in pts]
    return min(us), min(vs), max(us), max(vs)


def road_plates(vector: dict, su: float, sv: float, mpu: float, n: int = 4, clip_m: float = 1300) -> list[dict]:
    groups: dict[str, list] = {}
    for r in vector.get("roads", []):
        if not (r.get("major") and r.get("name")):
            continue
        groups.setdefault(r["name"], []).append(r["pts"])
    out = []
    for name, segs in groups.items():
        dist = lambda q: math.hypot(q[0] - su, q[1] - sv) * mpu
        kept = []
        for sg in segs:
            run = []
            for q in sg:
                if dist(q) <= clip_m:
                    run.append(q)
                elif run:
                    if len(run) > 1:
                        kept.append(run)
                    run = []
            if len(run) > 1:
                kept.append(run)
        if not kept:
            continue
        allp = [q for sg in kept for q in sg]
        dmin = min(dist(q) for q in allp)
        far = [q for q in allp if 220 <= dist(q) <= 750] or allp
        lab = min(far, key=lambda q: abs(dist(q) - 460))
        out.append({"name": name, "segs": kept, "label_at": lab, "d": dmin})
    out.sort(key=lambda x: x["d"])
    # spread the plates: skip a road whose plate sits within 160 m of an earlier one
    res = []
    for r in out:
        if all(math.hypot(r["label_at"][0] - q["label_at"][0], r["label_at"][1] - q["label_at"][1]) * mpu > 300 for q in res):
            res.append(r)
        if len(res) >= n:
            break
    return [{k: v for k, v in r.items() if k != "d"} for r in res]


# ------------------------------------------------------------------ main build
def build(cfg: dict, out: Path) -> dict:
    out.mkdir(parents=True, exist_ok=True)
    root = Path(cfg.get("_root", "."))
    if cfg.get("at"):
        lat, lon = map(float, cfg["at"])
    else:
        g = geo.geocode(cfg["address"])
        if not g:
            raise SystemExit(f"không tìm thấy địa chỉ trên OpenStreetMap: {cfg['address']} — gửi toạ độ \"at\": [lat, lon] từ Google Maps")
        lat, lon = g["lat"], g["lon"]
    adr = reverse(lat, lon, 18).get("address", {})
    ward_full = adr.get("suburb") or adr.get("quarter") or adr.get("city_district") or adr.get("town") or adr.get("village") or ""
    city_full = adr.get("city") or adr.get("state") or adr.get("province") or ""
    print(f"[vị trí] {lat:.6f}, {lon:.6f} | {ward_full} | {city_full}")
    ward = reverse(lat, lon, 10, polygon=0.00002)
    city = reverse(lat, lon, 5, polygon=0.002)
    ward_ring = merc_ring(ring_of(ward.get("geojson", {})), 120)
    city_ring = merc_ring(ring_of(city.get("geojson", {})), 140)
    ward_name = strip_admin(ward_full or ward.get("name", "")).upper()
    city_name = strip_admin(city_full or city.get("name", ""))
    city_label = ("TP. " + city_name if city_full.startswith("Thành phố") else city_name).upper()

    # amenities + landmarks + photos
    photos_dir = out / "photos"
    credits: list[str] = []
    amen = pick_amenities(amenities(lat, lon, float(cfg.get("amenity_m", 1500))), int(cfg.get("amenities", 5)))
    if cfg.get("landmarks"):
        lms = []
        for nm in cfg["landmarks"]:
            gg = geo.geocode(nm if "," in nm else f"{nm}, {city_name}")
            if gg:
                c = ("Sân bay", "plane") if "sân bay" in nm.lower() else ("Địa danh", "flag")
                lms.append({"name": nm, "kicker": c[0], "icon": c[1], "at": [gg["lat"], gg["lon"]], "tags": {}})
    else:
        lms = landmarks_auto(lat, lon)
    for it in lms + amen:
        ph, cr = commons_photo(it.get("tags", {}), photos_dir, slugify(it["name"]))
        it["photo"] = ph
        if cr:
            credits.append(f"{it['name']}: {cr}")
    pois = []
    for it in lms:
        kk, nm = split_name(it["name"], it["kicker"])
        pois.append({"name": it["name"], "at": it["at"], "route": True, "_kicker": kk, "_label": nm, "_icon": it["icon"], "_photo": it.get("photo")})
    for it in amen:
        kk, nm = split_name(it["name"], it["kicker"])
        pois.append({"name": it["name"], "at": it["at"], "_kicker": kk, "_label": nm, "_icon": it["icon"], "_photo": it.get("photo")})
    for p in pois:
        print(f"[tiện ích] {p['_kicker']} · {p['_label']}" + (" (có ảnh)" if p["_photo"] else ""))

    # zooms
    su, sv = geo.merc(lat, lon)
    mpu = geo.meters_per_unit(lat)
    cb = bbox(city_ring) if city_ring else (su - 0.002, sv - 0.002, su + 0.002, sv + 0.002)
    wb = bbox(ward_ring) if ward_ring else (su - 0.00004, sv - 0.00004, su + 0.00004, sv + 0.00004)
    z_city = min(z_fit(cb[2] - cb[0], cb[3] - cb[1], 0.95, 0.55), 12)
    z_ward = min(z_fit(wb[2] - wb[0], wb[3] - wb[1], 0.75, 0.42), 16.2)
    lm_pts = [geo.merc(*p["at"]) for p in pois if p.get("route")] + [(su, sv)]
    lb = bbox([list(q) for q in lm_pts])
    z_routes = min(z_fit(lb[2] - lb[0], lb[3] - lb[1], 0.52, 0.36), 15)
    R = float(cfg.get("radius_km", 1)) * 1000 / mpu
    z_radius = z_fit(2 * R, 2 * R, 0.86, 0.55)
    levels = sorted({max(6, int(z_city)), int(z_city) + 2, 13, 15, 17} | ({11} if z_city < 10 else set()))
    levels = [z for z in levels if z <= 17]
    spec = {"site": {"name": cfg.get("title", ward_name), "at": [lat, lon]}, "pois": [{k: v for k, v in p.items() if not k.startswith("_")} for p in pois],
            "levels": levels, "max_tiles": 220, "vector": {"radius_m": 1500, "buildings_m": 1},
            "camera": [{"t": 0, "at": [lat, lon], "z": z_city, "tilt": 0}, {"t": 1, "at": [lat, lon], "z": z_ward, "tilt": 30},
                       {"t": 2, "at": [lat, lon], "z": 17, "tilt": 45}]}
    gm = geo.build(spec, out / "geo", W, H)
    for p, gp in zip(pois, gm["pois"]):  # card fields
        gp.update({"kicker": p["_kicker"], "glyph": p["_icon"], "photo": p["_photo"]})
        gp["label"] = p["_label"]
    # cards show the short name ("Tân Định") under the kicker ("Chợ"); routes look pois up by name, so keep both in sync
    # gp["name"] stays the unique full name (routes / pins_only match on it); cards show gp["label"] under the kicker
    credit = gm["credit"] + (" · Ảnh địa điểm: Wikimedia Commons" if credits else "")
    plates = road_plates(gm.get("vector", {}), su, sv, mpu)
    print(f"[đường] {', '.join(p['name'] for p in plates) or '(OSM không có tên đường lớn quanh đây)'}")

    base = {k: gm[k] for k in ("levels", "site", "pois", "scale", "mpu") if k in gm}
    base.update({"credit": credit, "look": "agency", "clean": True, "clean_dim": 0.62, "compass": False, "pin_style": "photo", "pin_scale": 0.95,
                 "handheld": 0.5, "vector": {"roads": [], "water": [], "parks": [], "buildings": [], "rivers": gm.get("vector", {}).get("rivers", [])}})
    house = str((root / cfg["photo"]).resolve()) if cfg.get("photo") else None
    ppin = {"src": house, "at": 0.0, "w": 250, "h": 180} if house else None
    cam = lambda t, z, tilt=0, rot=0, du=0.0, dv=0.0: {"t": t, "u": su + du, "v": sv + dv, "z": z, "tilt": tilt, "rot": rot}
    routes = [p for p in gm["pois"] if p.get("line")]
    near = [p for p in gm["pois"] if not p.get("line")]
    near_photo = [p["name"] for p in near if p.get("photo")][:2]

    scenes, layers, sfx, t0 = [], [], [], 0.0
    # S1 intro: clouds -> city gold -> ward slab -> house pin
    d1 = 6.8
    wu, wv = ((wb[0] + wb[2]) / 2 - su, (wb[1] + wb[3]) / 2 - sv) if ward_ring else (0.0, 0.0)  # the dive frames the ward, then slides to the house
    s1 = dict(base, camera=[cam(0, z_city - 0.4, 0, 0, wu, wv), cam(1.9, z_city + 0.25, 0, 0, wu, wv), cam(4.3, z_ward, 22, -6, wu, wv),
                            cam(d1, z_ward + 0.45, 30, -10, wu * 0.25, wv * 0.25)],
              clouds_until=1.7, handheld=0.3,
              areas=([{"ring": city_ring, "name": city_label, "at": 0.5, "until": 2.5, "lift": 0.025, "name_size": 0.11, "name_rot": -12}] if city_ring else [])
              + ([{"ring": ward_ring, "name": ward_name, "at": 2.9, "until": 5.6, "lift": 0.12, "keep": True, "name_size": 0.17}] if ward_ring else []))
    if ppin:
        s1["photo_pin"] = dict(ppin, at=5.3)
    else:
        s1.update({"site_at": 5.3, "site_draw": 0.1, "site_label": cfg.get("title", "Vị trí"), "site_sub": ward_name.title()})
    scenes.append({"comp": "GeoMap", "at": t0, "dur": d1, "props": s1})
    sfx += [(t0 + 0.0, "whoosh_air", 0.5), (t0 + 0.5, "sparkle", 0.35), (t0 + 2.6, "whoosh", 0.45), (t0 + 2.95, "boom", 0.4), (t0 + 5.3, "pop", 0.5)]
    t0 += d1
    # S2 routes to landmarks with photo cards
    if routes:
        d2 = 1.4 + 2.0 * len(routes) + 0.8
        mu, mv = (lb[0] + lb[2]) / 2 - su, (lb[1] + lb[3]) / 2 - sv
        s2 = dict(base, camera=[cam(0, z_ward - 0.6, 30, -10, mu * 0.4, mv * 0.4), cam(d2, z_routes, 26, 4, mu, mv)],
                  routes=[{"name": p["name"], "at": 0.6 + i * 2.0, "dur": 1.5} for i, p in enumerate(routes)], photo_pin=ppin, volna=True,
                  color="#FFE08A")
        scenes.append({"comp": "GeoMap", "at": t0, "dur": d2, "props": s2})
        sfx += [(t0, "whoosh", 0.4)] + [(t0 + 0.6 + i * 2.0, "data", 0.25) for i in range(len(routes))] + [(t0 + 2.0 + i * 2.0, "pop", 0.5) for i in range(len(routes))]
        t0 += d2
    # S3 spec sheet
    if cfg.get("specs"):
        rows = [{"icon": r.get("icon") or spec_icon(r["k"]), "k": r["k"], "v": r["v"]} for r in cfg["specs"]]
        d3 = 1.6 + 0.55 * len(rows) + (2.2 if cfg.get("price") else 0.8)
        scenes.append({"comp": "SpecSheet", "at": t0, "dur": d3, "props": {"photo": house, "rows": rows, "price": cfg.get("price"),
                                                                            "title": cfg.get("title"), "kicker": cfg.get("kicker")}})
        sfx += [(t0, "swoosh", 0.5)] + [(t0 + 0.5 + i * 0.55, "click", 0.5) for i in range(len(rows))]
        if cfg.get("price"):
            sfx.append((t0 + 0.55 + len(rows) * 0.55, "kaching", 0.5))
        t0 += d3
    # S4 main roads light up + amenity photo cards
    d4 = 1.0 + glow_step_total(plates) + (2.2 if near_photo else 0.6)
    fp = [[su, sv]] + [[p["u"], p["v"]] for p in near if p["name"] in near_photo] + [g["label_at"] for g in plates]
    fb = bbox(fp)
    z4 = min(16.6, z_fit(fb[2] - fb[0], fb[3] - fb[1], 0.72, 0.42))
    fu, fv = (fb[0] + fb[2]) / 2 - su, (fb[1] + fb[3]) / 2 - sv
    s4 = dict(base, camera=[cam(0, z4 + 0.35, 50, -24, fu, fv), cam(d4, z4, 44, -8, fu, fv)], glow_roads=plates, glow_roads_at=0.4, glow_step=0.5,
              photo_pin=ppin, pins_at=0.9 + glow_step_total(plates), pins_only=near_photo, pin_photo=True)
    scenes.append({"comp": "GeoMap", "at": t0, "dur": d4, "props": s4})
    sfx += [(t0, "whoosh", 0.4)] + [(t0 + 0.4 + i * 0.5, "data", 0.22) for i in range(len(plates))] + [(t0 + 0.9 + glow_step_total(plates) + i * 0.2, "pop", 0.45) for i in range(len(near_photo))]
    t0 += d4
    # S5 scan ring + amenity pins + light lines
    d5 = 5.6
    rk = cfg.get("radius_km", 1)
    s5 = dict(base, camera=[cam(0, z_radius + 0.5, 38, -8), cam(d5, z_radius, 42, 6)], radar_at=0.3, radar_r=R,
              radar_label=f"BÁN KÍNH {str(rk).replace('.', ',')} KM", photo_pin=ppin, pins_at=1.4, pin_photo=False, spokes_at=1.2,
              glow_roads=plates, glow_roads_at=-5, glow_labels=False, pins_only=[p["name"] for p in near], pin_scale=0.78)
    scenes.append({"comp": "GeoMap", "at": t0, "dur": d5, "props": s5})
    sfx += [(t0 + 0.3, "scan", 0.45)] + [(t0 + 1.4 + i * 0.2, "pop", 0.4) for i in range(len(near))]
    t0 += d5
    # S6 rivers glow + price compare
    d6 = 5.8
    s6 = dict(base, camera=[cam(0, z_radius - 0.1, 42, 6), cam(d6, z_radius - 0.55, 36, 14)], river_at=0.2, photo_pin=ppin,
              glow_roads=plates, glow_roads_at=-5, glow_labels=False, pins_at=-5, pins_only=[p["name"] for p in near], pin_photo=False, pin_scale=0.72)
    scenes.append({"comp": "GeoMap", "at": t0, "dur": d6, "props": s6})
    sfx += [(t0 + 0.2, "shimmer", 0.35)]
    if cfg.get("compare"):
        layers.append({"comp": "PriceCompare", "at": t0 + 1.4, "dur": d6 - 1.4, "props": {"old": cfg["compare"]["old"], "new": cfg["compare"]["new"], "at": 0.2, "y": 0.8}})
        sfx += [(t0 + 1.6, "pop", 0.5), (t0 + 2.2, "slash", 0.5), (t0 + 2.8, "kaching", 0.55)]
    t0 += d6
    flashes = [s["at"] for s in scenes[1:] if s["comp"] == "SpecSheet" or scenes.index(s) == len(scenes) - 1]
    props = {"scenes": scenes, "layers": layers, "flashes": flashes}
    if cfg.get("badge"):
        props["badge"] = cfg["badge"]
    (out / "reel_props.json").write_text(json.dumps(props, ensure_ascii=False, indent=1), encoding="utf-8")
    (out / "sfx.json").write_text(json.dumps(sfx, ensure_ascii=False), encoding="utf-8")
    (out / "credits.txt").write_text("Ảnh vệ tinh: Esri, Maxar, Earthstar Geographics. Bản đồ, tiện ích: © OpenStreetMap. Đường đi: OSRM (ước tính).\n"
                                    + "\n".join(credits) + "\n", encoding="utf-8")
    print(f"[kịch bản] {len(scenes)} cảnh, {t0:.1f} s -> {out / 'reel_props.json'}")
    return {"props": props, "duration": round(t0, 2), "sfx": sfx}


def glow_step_total(plates: list) -> float:
    return 1.0 + 0.5 * max(0, len(plates) - 1)


# ------------------------------------------------------------------ audio
SFX_FILES = {  # name -> candidates in assets/sfx (first that exists)
    "whoosh": ["mine/whoosh_1_chrysalyn_fast_cinematic_whoosh_.mp3", "whoosh.wav"],
    "whoosh_air": ["pack/whoosh_2_cinematic_whoosh_fast_transi.mp3", "whoosh2.wav"],
    "swoosh": ["swoosh.wav"], "boom": ["pack/boom_2_futuristic_bass_hit.mp3", "mine/boom_3_universfield_cinematic_impact_bo.mp3", "impact.wav"],
    "sparkle": ["mine/sparkle_1_liecio_magic_sparkle_190030.mp3", "sparkle.wav"], "pop": ["viral_popup_2.wav", "pop.wav"],
    "data": ["mine/data_2_kave_msri_data_sfx_367521.mp3", "viral_data_1.wav"], "click": ["viral_click_2.wav", "click.wav"],
    "kaching": ["mine/kaching_1_dragon_studio_cash_register_kach.mp3", "cash.wav"], "scan": ["viral_charge_2.wav", "riser.wav"],
    "shimmer": ["mine/sparkle_2_shidenbeatsmusic_sound_effect_tw.mp3", "sparkle.wav"], "slash": ["viral_cutout_1.wav", "swipe.wav"],
}


def sfx_path(name: str) -> Path | None:
    for c in SFX_FILES.get(name, [name]):
        p = SKILL / "assets" / "sfx" / c
        if p.exists():
            return p
    return None


def music_for(cfg: dict, out: Path, dur: float) -> Path:
    m = cfg.get("music")
    root = Path(cfg.get("_root", "."))
    if isinstance(m, str) and m:
        return (root / m).resolve()
    if isinstance(m, dict) and m.get("suno"):
        import footage
        key = footage.kie_key(cfg.get("env"))
        return footage.suno(m["suno"], dur + 3, out / "music_suno.mp3", key, "Location")
    bed = out / "music_bed.wav"
    if not bed.exists():
        subprocess.run([sys.executable, str(HERE / "make_music.py"), "-o", str(bed), "--duration", f"{dur + 2:.0f}", "--mood", "upbeat", "--bpm", "112"], check=True)
    return bed


def mix(video: Path, music: Path, sfx: list, dur: float, out_mp4: Path):
    ins, flt, labels = ["-i", str(video), "-stream_loop", "-1", "-i", str(music)], [], []
    flt.append(f"[1:a]atrim=0:{dur:.2f},afade=t=in:d=0.6,afade=t=out:st={dur - 1.8:.2f}:d=1.8,volume=0.55[m]")
    n = 2
    for t, name, vol in sfx:
        p = sfx_path(name)
        if not p or t < 0 or t > dur:
            continue
        ins += ["-i", str(p)]
        ms = int(t * 1000)
        flt.append(f"[{n}:a]aresample=44100,volume={vol},adelay={ms}|{ms}[s{n}]")
        labels.append(f"[s{n}]")
        n += 1
    flt.append(f"[m]{''.join(labels)}amix=inputs={1 + len(labels)}:normalize=0:duration=first,alimiter=limit=0.95[a]")
    cmd = ["ffmpeg", "-y", "-v", "error", *ins, "-filter_complex", ";".join(flt), "-map", "0:v", "-map", "[a]", "-c:v", "copy",
           "-c:a", "aac", "-b:a", "192k", "-t", f"{dur:.2f}", "-movflags", "+faststart", str(out_mp4)]
    subprocess.run(cmd, check=True)
    print(f"[âm thanh] {len(labels)} tiếng hiệu ứng + nhạc -> {out_mp4}")


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("listing", nargs="?", help="listing.json")
    ap.add_argument("--address")
    ap.add_argument("-o", "--out", default="location_reel")
    ap.add_argument("--stills", help="comma list of seconds: render only these frames (PNG) to check")
    ap.add_argument("--plan-only", action="store_true")
    a = ap.parse_args()
    cfg = json.loads(Path(a.listing).read_text(encoding="utf-8")) if a.listing else {}
    if a.listing:
        cfg["_root"] = str(Path(a.listing).resolve().parent)
    if a.address:
        cfg["address"] = a.address
    if not cfg.get("address") and not cfg.get("at"):
        ap.error("cần --address hoặc listing.json có address / at")
    out = Path(a.out).resolve()
    res = build(cfg, out)
    if a.plan_only:
        return
    import render_motion as rm
    if a.stills:
        for s in [float(x) for x in a.stills.split(",")]:
            p = rm.render("LocationReel", res["props"], res["duration"], root=str(out), still=s, out=str(out / f"check_{s:05.1f}.png"))
            print(f"[khung] {p}")
        return
    silent = out / "reel_silent.mp4"
    print(f"[render] LocationReel {res['duration']} s ... (vài phút)")
    rm.render("LocationReel", res["props"], res["duration"], root=str(out), out=str(silent), codec="h264")
    final = out / "location_reel.mp4"
    mix(silent, music_for(cfg, out, res["duration"]), res["sfx"], res["duration"], final)
    print(f"[xong] {final}")


if __name__ == "__main__":
    main()
