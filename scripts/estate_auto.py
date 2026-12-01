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
  "badge": {"text": "Tên môi giới", "sub": "SĐT"},
  "voice": {"engine": "edge"} | {"engine": "vbee", "env": ".vbee.env", "code": "...", "speed": 1.05} | {"engine": "gemini", "voice": "Algieba"} | false,
                                                            # vbee fails -> gemini (KIE, needs "env") -> edge (free, flaky)
  "script": {"intro": "...", "routes": "...", "spec": "...", "roads": "...", "sun": "...", "reach": "...", "price": "..."},  # own words
  "facing": "Đông Nam",                                     # else guessed from the nearest road (the house faces it)
  "reach": "iso" | "none",                                  # 5/10/15-minute drive areas (OSRM), "iso_min": [5, 10, 15]
  "plans": [{"image": "qh.jpg", "points": [[px, py, lat, lon] x4]}],   # planning map laid on the satellite (geo.py)
  "parallax": true, "captions": true, "buildings_m": 320,
  "theme": "gold" | "orange",                               # brand colour of the whole reel
  "fps": 60,                                                # 60 = smooth map moves on phones (render ~2x longer); 30 = faster
  "type": "land"                                            # ĐẤT NỀN (01/12/2026): see LAND below
}

LAND ("type": "land", or a "lot" without a "photo") — the land-plot reel, no house to show:
  "lot": {"w": 12, "d": 20},                                # frontage × depth (m); else read from specs ("Ngang 12m", "12 x 20")
  "price": "4,2 tỷ", "tag": {"kicker": "Khu B3 · An Phú Thịnh · 4,2 Tỷ", "title": "LÔ ĐẤT 12 × 20m"}   # tag guessed if left out
  MAP A  clouds → city → ward slab → hexagon listing tag on the plot → routes to the landmarks → DIVE to the plot: hologram
         lot (ghost layers, NGANG / DÀI arrows, area count-up, frontage road painted + named), slow 70° orbit, the rest dimmed
  MAP B  main roads light up with plates → RADAR: amenities pop the moment the beam passes them, title pinned at the top →
         dive BACK to the plot (bookend) for the price + call to action, the tag riding the plot again.

What it does (all free data, cached): Nominatim (address, ward + city boundaries), Overpass (amenities, main roads,
rivers), OSRM (driving routes, km, minutes), Esri imagery (credit stays on screen), Wikimedia Commons photos of the
amenities (authors + licences written to credits.txt — paste them in the caption). Distances say "~"; the ward
boundary is OpenStreetMap's, not a legal plot.
v2 (30/11/2026): the voice-over is written from the data (one line per beat) and read by TTS; every beat lasts as long as
its line, the beat starts snap to the music's beats (Suno + beats.py), captions follow the voice, the music ducks under it.
Three shots only, each one continuous camera:
  MAP A  clouds → city lights up gold → dive to the ward (gold slab, name on it) → house photo pin → routes to the landmarks
         with photo cards → the camera flies along the airport road back to the house
  SPEC   spec sheet with the house photo in 2.5D (parallax.py) and the price plaque
  MAP B  main roads light up with name plates, amenity photo / icon pins with light lines → dive to the plot: its outline
         draws, the house rises floor by floor, OSM buildings around rise in 3D, compass + sun path + facing plate →
         pull out to the 5/10/15-minute drive areas, rivers glow → price compare + call to action.
"""
from __future__ import annotations

import argparse
import hashlib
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


def road_plates(vector: dict, su: float, sv: float, mpu: float, n: int = 4, clip_m: float = 1300, avoid: list | None = None) -> list[dict]:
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
        clear = lambda q: min([math.hypot(q[0] - a[0], q[1] - a[1]) * mpu for a in (avoid or [])] or [1e9])
        lab = min(far, key=lambda q: abs(dist(q) - 460) + max(0.0, 220 - clear(q)) * 4)  # plates keep ~220 m from the pins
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


def cam_lerp(keys: list[dict], t: float) -> dict:
    """the camera at time t (linear between keys — close enough to place labels)"""
    if t <= keys[0]["t"]:
        return keys[0]
    for a, b in zip(keys, keys[1:]):
        if t <= b["t"]:
            f = (t - a["t"]) / max(1e-6, b["t"] - a["t"])
            return {k: a[k] + (b[k] - a[k]) * f for k in ("u", "v", "z", "tilt", "rot")}
    return keys[-1]


def to_screen(q: list, c: dict) -> tuple[float, float, float]:
    """a map point -> screen px + its perspective scale, as GeoMap draws it:
    perspective(1.25 H) rotateX(tilt) rotateZ(rot) on a plane centred on the screen"""
    k = 256 * S * 2 ** c["z"]
    x, y = (q[0] - c["u"]) * k, (q[1] - c["v"]) * k
    r, tl = math.radians(c["rot"]), math.radians(c["tilt"])
    x1, y1 = x * math.cos(r) - y * math.sin(r), x * math.sin(r) + y * math.cos(r)
    z2, P = y1 * math.sin(tl), H * 1.25
    sc = P / max(1.0, P - z2)
    return W / 2 + x1 * sc, H / 2 + y1 * math.cos(tl) * sc, sc


def place_plates(plates: list[dict], keys: list[dict], t_of, su: float, sv: float, mpu: float, avoid: list, pin_scale: float = 0.95) -> list[dict]:
    """Pick each road's plate point so that no two plates (nor the house photo card) overlap on screen and all stay
    inside the frame above the captions. A road with no free spot keeps its glow but loses its plate."""
    boxes = [list(b) for b in avoid]
    hit = lambda a, b: not (a[2] + 16 < b[0] or b[2] + 16 < a[0] or a[3] + 12 < b[1] or b[3] + 12 < a[1])
    out = []
    for i, g in enumerate(plates):
        c = cam_lerp(keys, t_of(i))
        sx0, sy0, _ = to_screen([su, sv], c)
        best = None
        for sg in g["segs"]:
            for a, b in zip(sg, sg[1:]):
                n = max(1, int(math.hypot(b[0] - a[0], b[1] - a[1]) * mpu / 35))
                for j in range(n + 1):
                    q = [a[0] + (b[0] - a[0]) * j / n, a[1] + (b[1] - a[1]) * j / n]
                    dm = math.hypot(q[0] - su, q[1] - sv) * mpu
                    if not 40 <= dm <= 1400:
                        continue
                    x, y, sc = to_screen(q, c)
                    w, h = (25 * len(g["name"]) + 50) * sc * pin_scale, 66 * sc * pin_scale
                    bx = (x - w / 2, y - h / 2, x + w / 2, y + h / 2)
                    if bx[0] < 40 or bx[2] > W - 40 or bx[1] < H * 0.14 or bx[3] > H * 0.62 or any(hit(bx, o) for o in boxes):
                        continue
                    score = abs(math.hypot(x - sx0, y - sy0) - 330)
                    if best is None or score < best[0]:
                        best = (score, q, bx)
        g = dict(g)
        if best:
            g["label_at"] = best[1]
            boxes.append(best[2])
        else:
            g["label_at"] = None
        out.append(g)
    return out


# ------------------------------------------------------------------ the house: lot, facing, sun
SUN_SUB = {"Đông": "sáng đón nắng nhẹ, chiều mát", "Đông Nam": "đón nắng sớm, gió mát quanh năm", "Đông Bắc": "nắng sáng dịu, mát mẻ",
           "Nam": "đón gió nam mát, ít nắng gắt", "Tây Nam": "thoáng gió, đón hoàng hôn", "Tây": "đón ánh hoàng hôn rực rỡ",
           "Tây Bắc": "chiều có nắng, nên có lam che", "Bắc": "mát mẻ quanh năm"}


def num_in(specs: list, words: tuple, pat: str, default: float) -> float:
    for r in specs or []:
        txt = f"{r.get('k', '')} {r.get('v', '')}".lower()
        if any(w in txt for w in words):
            m = re.search(pat, txt)
            if m:
                return float(m.group(1).replace(",", "."))
    return default


def lot_and_facing(vector: dict, su: float, sv: float, mpu: float, width: float, depth: float) -> dict | None:
    """The plot as a width × depth rectangle against the nearest road (OSM), and the direction it faces (towards that road).
    A street-address geocode sits on the road itself: then the lot goes on the left side of the road, ~5 m from its centre line."""
    to_m = lambda q: ((q[0] - su) * mpu, -(q[1] - sv) * mpu)  # local metres: x east, y north
    best = named = None
    for r in vector.get("roads", []):
        pts = [to_m(q) for q in r["pts"]]
        for (ax, ay), (bx, by) in zip(pts, pts[1:]):
            dx, dy = bx - ax, by - ay
            L2 = dx * dx + dy * dy or 1e-9
            tt = max(0.0, min(1.0, (-ax * dx - ay * dy) / L2))
            qx, qy = ax + dx * tt, ay + dy * tt
            d = math.hypot(qx, qy)
            if best is None or d < best[0]:
                best = (d, qx, qy, dx, dy, r.get("name", ""), pts)
            if r.get("name") and (named is None or d < named[0]):
                named = (d, qx, qy, dx, dy, r["name"], pts)
    if not best:
        return None
    if not best[5] and named and named[0] < best[0] + 25:  # an unnamed alley 10 m nearer loses to the named street
        best = named
    d, qx, qy, dx, dy, name, rpts = best
    L = math.hypot(dx, dy) or 1.0
    tx, ty = dx / L, dy / L
    if d < 7:
        nx, ny = -ty, tx
        off = 5.0
    else:
        nx, ny = -qx / d, -qy / d
        off = min(5.0, d * 0.5)
    fx, fy = qx + nx * off, qy + ny * off
    hw = width / 2
    ring_m = [(fx + tx * hw, fy + ty * hw), (fx - tx * hw, fy - ty * hw), (fx - tx * hw + nx * depth, fy - ty * hw + ny * depth),
              (fx + tx * hw + nx * depth, fy + ty * hw + ny * depth)]
    cx, cy = fx + nx * depth / 2, fy + ny * depth / 2
    bearing = math.degrees(math.atan2(-nx, -ny)) % 360
    dense = []  # the frontage road, densified every ~8 m and clipped to 130 m around the plot (painted in the land reel)
    for (ax, ay), (bx, by) in zip(rpts, rpts[1:]):
        n = max(1, int(math.hypot(bx - ax, by - ay) / 8))
        dense += [(ax + (bx - ax) * i / n, ay + (by - ay) * i / n) for i in range(n)]
    dense.append(rpts[-1])
    near = [q for q in dense if math.hypot(q[0] - qx, q[1] - qy) < 130]
    lab = (qx + tx * (hw + 16), qy + ty * (hw + 16))  # the road's name pill sits beside the plot, on the road
    return {"ring": [[su + x / mpu, sv - y / mpu] for x, y in ring_m], "center": [su + cx / mpu, sv - cy / mpu],
            "facing_deg": round(bearing, 1), "facing": geo.facing_name(bearing), "road": name,
            "road_pts": [[su + x / mpu, sv - y / mpu] for x, y in near], "road_label_at": [su + lab[0] / mpu, sv - lab[1] / mpu],
            "road_ang": round(math.degrees(math.atan2(-ty, tx)), 1)}


# ------------------------------------------------------------------ gather (data + map)
def gather(cfg: dict, out: Path) -> dict:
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
    ward_name = strip_admin(ward_full or ward.get("name", ""))
    city_name = strip_admin(city_full or city.get("name", ""))
    city_label = ("TP. " + city_name if city_full.startswith("Thành phố") else city_name).upper()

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

    su, sv = geo.merc(lat, lon)
    mpu = geo.meters_per_unit(lat)
    cb = bbox(city_ring) if city_ring else (su - 0.002, sv - 0.002, su + 0.002, sv + 0.002)
    wb = bbox(ward_ring) if ward_ring else (su - 0.00004, sv - 0.00004, su + 0.00004, sv + 0.00004)
    z_city = min(z_fit(cb[2] - cb[0], cb[3] - cb[1], 0.95, 0.55), 12)
    z_ward = min(z_fit(wb[2] - wb[0], wb[3] - wb[1], 0.75, 0.42), 16.2)
    lm_pts = [geo.merc(*p["at"]) for p in pois if p.get("route")] + [(su, sv)]
    lb = bbox([list(q) for q in lm_pts])
    z_routes = min(z_fit(lb[2] - lb[0], lb[3] - lb[1], 0.52, 0.36), 15)
    levels = sorted({max(6, int(z_city)), int(z_city) + 2, 13, 15, 17, 19} | ({11} if z_city < 10 else set()))
    reach = cfg.get("reach", "iso")
    spec = {"site": {"name": cfg.get("title", ward_name), "at": [lat, lon]}, "pois": [{k: v for k, v in p.items() if not k.startswith("_")} for p in pois],
            "levels": levels, "max_tiles": 230, "vector": {"radius_m": 1500, "buildings_m": float(cfg.get("buildings_m", 320))},
            "camera": [{"t": 0, "at": [lat, lon], "z": z_city, "tilt": 0}, {"t": 1, "at": [lat, lon], "z": z_ward, "tilt": 30},
                       {"t": 2, "at": [lat, lon], "z": 17, "tilt": 45}, {"t": 3, "at": [lat, lon], "z": 19.4, "tilt": 58}]}
    if reach == "iso":
        spec["isochrone_min"] = cfg.get("iso_min", [5, 10, 15])
    if cfg.get("plans"):
        spec["plans"] = cfg["plans"]
        spec["_root"] = str(root)
    # the follow flight along the first route needs mid-zoom imagery all along the road
    gm0 = None
    if pois and pois[0].get("route"):
        try:
            rt = geo.route((lat, lon), tuple(pois[0]["at"]))
            for i, q in enumerate(rt["line"][:: max(1, len(rt["line"]) // 6)]):
                spec["camera"].append({"t": 4 + i, "at": list(q), "z": 15.3, "tilt": 55})
        except Exception as e:  # noqa: BLE001
            print(f"[geo] không lấy được đường bay: {e}", file=sys.stderr)
    gm = geo.build(spec, out / "geo", W, H)
    for p, gp in zip(pois, gm["pois"]):
        gp.update({"kicker": p["_kicker"], "glyph": p["_icon"], "photo": p["_photo"], "label": p["_label"]})
    plates = road_plates(gm.get("vector", {}), su, sv, mpu, avoid=[[p["u"], p["v"]] for p in gm["pois"] if not p.get("line")])
    print(f"[đường] {', '.join(p['name'] for p in plates) or '(OSM không có tên đường lớn quanh đây)'}")
    width = num_in(cfg.get("specs"), ("mặt tiền", "ngang"), r"(\d+(?:[.,]\d+)?)\s*m", 5.0)
    depth = num_in(cfg.get("specs"), ("dài", "sâu", "diện tích"), r"x\s*(\d+(?:[.,]\d+)?)", 18.0)
    if cfg.get("lot"):
        width, depth = float(cfg["lot"].get("w", width)), float(cfg["lot"].get("d", depth))
    floors = int(num_in(cfg.get("specs"), ("tầng",), r"(\d+)\s*tầng", 4))
    lot = lot_and_facing(gm.get("vector", {}), su, sv, mpu, width, depth)
    if lot:
        lot.update({"w": width, "d": depth})
    if lot and cfg.get("facing"):
        lot["facing"] = cfg["facing"]
        lot["facing_deg"] = {"Bắc": 0, "Đông Bắc": 45, "Đông": 90, "Đông Nam": 135, "Nam": 180, "Tây Nam": 225, "Tây": 270, "Tây Bắc": 315}.get(cfg["facing"], lot["facing_deg"])
    if lot:
        print(f"[nhà] mặt tiền {width:g} m × {depth:g} m, {floors} tầng, hướng {lot['facing']} (ra đường {lot['road'] or '?'})")
        gm["site"]["u"], gm["site"]["v"] = lot["center"]
        gm["site"]["ring"] = lot["ring"]
    return {"cfg": cfg, "root": root, "out": out, "lat": lat, "lon": lon, "su": gm["site"]["u"], "sv": gm["site"]["v"], "mpu": mpu, "gm": gm,
            "ward_ring": ward_ring, "city_ring": city_ring, "ward_name": ward_name, "city_name": city_name, "city_label": city_label,
            "wb": wb, "lb": lb, "z_city": z_city, "z_ward": z_ward, "z_routes": z_routes, "plates": plates, "lot": lot, "floors": floors,
            "credits": credits, "reach": reach}


# ------------------------------------------------------------------ voice-over
def speak(s: str) -> str:
    """written → spoken Vietnamese for the TTS (captions keep the written form)"""
    s = re.sub(r"(\d+(?:,\d+)?)\s*\+", r"hơn \1", s)
    s = s.replace("m²", " mét vuông").replace("m2", " mét vuông")
    s = re.sub(r"(\d)\s*m\b", r"\1 mét", s)
    s = re.sub(r"(\d)\s*x\s*(\d)", r"\1 nhân \2", s)
    s = s.replace("/tháng", " một tháng").replace("(TL)", "còn thương lượng").replace("TL", "thương lượng")
    s = s.replace(" + ", " và ").replace("+", " và ").replace(" - ", ", ").replace("TP.", "thành phố").replace("TP ", "thành phố ")
    s = re.sub(r"\s+", " ", s).strip()
    return s


def join_vi(items: list[str]) -> str:
    items = [x for x in items if x]
    return items[0] if len(items) == 1 else ", ".join(items[:-1]) + " và " + items[-1] if items else ""


def voice_lines(ctx: dict) -> dict:
    cfg, gm = ctx["cfg"], ctx["gm"]
    title = cfg.get("title") or "Nhà phố"
    routes = [p for p in gm["pois"] if p.get("line")]
    near = [p for p in gm["pois"] if not p.get("line")]
    city_sp = ("Thành phố " + ctx["city_name"]) if ctx["city_label"].startswith("TP.") else ctx["city_name"]
    L = {"intro": f"{title} ngay phường {ctx['ward_name']}, {city_sp}."}
    if routes:
        L["routes"] = "Chỉ " + join_vi([f"khoảng {p['min']} phút tới {p['kicker'].lower()} {p['label']}" for p in routes]) + "."
    if cfg.get("specs"):
        low1 = lambda x: x[:1].lower() + x[1:] if len(x) > 1 and not x[1:2].isupper() else x
        sp = ", ".join(f"{r['k'].lower()} {low1(r['v'])}" for r in cfg["specs"])
        pr = cfg.get("price")
        if pr:
            pv = pr if isinstance(pr, str) else f"{(pr.get('kicker') or 'giá').lower()} {pr['value']}"
            sp += f". Đang có {pv}"
        L["spec"] = sp[0].upper() + sp[1:] + "."
    if ctx["plates"] or near:
        a = f"Nằm giữa các trục {join_vi([p['name'] for p in ctx['plates'][:3]])}" if ctx["plates"] else "Xung quanh"
        b = join_vi([f"{p['kicker'].lower()} {p['label']}" for p in near[:3]])
        L["roads"] = (f"{a}, gần {b}." if ctx["plates"] else f"Xung quanh có {b}.") if b else a + "."
    if ctx["lot"]:
        L["sun"] = f"Nhà hướng {ctx['lot']['facing']}, {SUN_SUB.get(ctx['lot']['facing'], 'thoáng mát')}."
    if ctx["reach"] == "iso" and ctx["gm"].get("iso"):
        L["reach"] = f"Trong {ctx['gm']['iso'][-1]['min']:g} phút lái xe, mọi tiện ích đều trong tầm tay."
    cmp_ = cfg.get("compare")
    if cmp_:
        note = cmp_["new"].get("note", "")
        L["price"] = f"Giá thị trường {cmp_['old']['v']}, nay chỉ còn {cmp_['new']['v']} {note}. Liên hệ ngay để xem nhà."
    else:
        L["price"] = "Liên hệ ngay để xem nhà."
    L.update(cfg.get("script") or {})  # the user's own words win
    return L


def tts_line(text: str, wav: Path, vcfg: dict, root: Path) -> float:
    if not wav.exists():
        eng = vcfg.get("engine", "edge")
        if eng == "vbee":
            import time
            import urllib.request
            envp = Path(vcfg.get("env", ""))
            envp = envp if envp.is_absolute() else root / envp
            env = dict(l.split("=", 1) for l in envp.read_text(encoding="utf-8").splitlines() if "=" in l)
            hd = {"Authorization": f"Bearer {env['VBEE_TOKEN'].strip()}", "App-Id": env["VBEE_APP_ID"].strip(), "Content-Type": "application/json",
                  "User-Agent": "Mozilla/5.0"}

            def call(url, body=None):
                req = urllib.request.Request(url, data=json.dumps(body).encode() if body is not None else None, headers=hd,
                                             method="POST" if body is not None else "GET")
                return json.load(urllib.request.urlopen(req, timeout=60))
            r = call("https://api.vbee.vn/v1/tts", {"text": text, "voiceCode": vcfg.get("code", "hn_male_manhdung_full_24k-st"), "mode": "async",
                                                    "outputFormat": "wav", "speed": float(vcfg.get("speed", 1.05)), "webhookUrl": "https://example.com/hook"})
            rid = (r.get("result") or r).get("requestId")
            for _ in range(90):
                time.sleep(1.5)
                st = call(f"https://api.vbee.vn/v1/tts/requests/{rid}")
                st = st.get("result") or st
                if st.get("status") == "COMPLETED":
                    urllib.request.urlretrieve(st["audioLink"], wav)
                    break
                if st.get("status") in ("FAILURE", "FAILED", "ERROR"):
                    raise RuntimeError(f"Vbee: {st}")
            else:
                raise TimeoutError("Vbee chậm quá")
        elif eng == "gemini":  # Gemini TTS on KIE.AI (KIE_API_KEY from "env"), a few credits per line
            import time
            import urllib.request
            import footage
            key = footage.kie_key(vcfg.get("kie_env"))
            hd = {"Authorization": f"Bearer {key}", "Content-Type": "application/json"}

            def kcall(url, body=None):
                req = urllib.request.Request(url, data=json.dumps(body).encode() if body else None, headers=hd, method="POST" if body else "GET")
                return json.load(urllib.request.urlopen(req, timeout=60))
            turn = {"speaker_id": "Speaker 1", "text": text, "style": vcfg.get("style", "Giọng nam quảng cáo bất động sản, rõ ràng, tự tin, nhịp nhanh vừa, hào hứng")}
            r = kcall("https://api.kie.ai/api/v1/jobs/createTask", {"model": vcfg.get("model", "google/gemini-3-8-flash-tts"), "input": {"temperature": 1.0,
                      "speakers": [{"speaker_id": "Speaker 1", "voice_name": vcfg.get("voice", "Algieba")}], "dialogue_turns": [turn]}})
            if r.get("code") != 200:
                raise RuntimeError(f"KIE TTS: {r}")
            tid = r["data"]["taskId"]
            for _ in range(120):
                time.sleep(3)
                rec = kcall(f"https://api.kie.ai/api/v1/jobs/recordInfo?taskId={tid}")["data"]
                if rec.get("state") == "success":
                    raw = wav.with_suffix(".src")
                    urllib.request.urlretrieve(json.loads(rec["resultJson"])["resultUrls"][0], raw)
                    subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", str(raw), str(wav)], check=True)
                    break
                if rec.get("state") == "fail":
                    raise RuntimeError(f"KIE TTS fail: {rec.get('failMsg')}")
            else:
                raise TimeoutError("KIE TTS chậm quá")
        else:
            import asyncio
            import tts as edge
            mp3 = wav.with_suffix(".mp3")
            for tr in range(5):  # the free Edge service drops requests now and then
                try:
                    asyncio.run(edge.synth_line(text, vcfg.get("voice", "vi-VN-NamMinhNeural"), vcfg.get("rate", "+12%"), "+0Hz", mp3))
                    break
                except Exception:  # noqa: BLE001
                    if tr == 4:
                        raise
                    import time
                    time.sleep(1.5 + tr)
            subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", str(mp3), str(wav)], check=True)
        # trim the silence the engines leave at both ends
        tmp = wav.with_name(wav.stem + "_t.wav")
        subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", str(wav), "-af",
                        "silenceremove=start_periods=1:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_threshold=-45dB,areverse",
                        str(tmp)], check=True)
        tmp.replace(wav)
    r = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(wav)], capture_output=True, text=True)
    return float(r.stdout.strip() or 0)


THEME_LINE = {"gold": ("#FFE08A", "rgba(255,201,60,0.25)"), "orange": ("#FF9A3D", "rgba(255,138,42,0.28)")}


def chunks_for(text: str, t0: float, dur: float, maxc: int = 30) -> list[dict]:
    """caption lines that follow the phrasing: split on , . ; first, then long clauses into balanced word groups"""
    clauses = [c.strip() for c in re.split(r"(?<=[,.;])\s+", text) if c.strip()]
    parts = []
    for c in clauses:
        words = c.split()
        if len(c) <= maxc:
            parts.append(c)
            continue
        n = math.ceil(len(c) / maxc)
        per = math.ceil(len(words) / n)
        for i in range(0, len(words), per):
            parts.append(" ".join(words[i:i + per]))
    merged = []  # a tiny tail ("máy") joins the previous line
    for q in parts:
        if merged and len(q) < 9 and len(merged[-1]) + len(q) < maxc + 8:
            merged[-1] += " " + q
        else:
            merged.append(q)
    tot = sum(len(q) for q in merged) or 1
    out, t = [], t0
    for q in merged:
        d = dur * len(q) / tot
        out.append({"t0": round(t, 3), "t1": round(t + d, 3), "text": q.rstrip(",.;- ").rstrip(" -")})
        t += d
    return out


# ------------------------------------------------------------------ layout (timeline from the voice lengths, snapped to beats)
def layout(ctx: dict, vo: dict, beats: list[float] | None = None) -> dict:
    cfg, gm, out = ctx["cfg"], ctx["gm"], ctx["out"]
    su, sv, mpu = ctx["su"], ctx["sv"], ctx["mpu"]
    root = ctx["root"]
    nb = (lambda x: next((b for b in beats if b >= x - 0.02), x) if beats and x - 0.5 < beats[-1] else x) if beats else (lambda x: x)
    dur = lambda k: vo.get(k, {}).get("dur", 0.0)
    credit = gm["credit"] + (" · Ảnh địa điểm: Wikimedia Commons" if ctx["credits"] else "")
    base = {k: gm[k] for k in ("levels", "site", "pois", "scale", "mpu") if k in gm}
    vec = gm.get("vector", {})
    line_c, fill_c = THEME_LINE.get(cfg.get("theme", "gold"), THEME_LINE["gold"])
    base.update({"credit": credit, "look": "agency", "clean": True, "clean_dim": 0.8, "compass": False, "pin_style": "photo", "pin_scale": 0.95,
                 "handheld": 0.3, "color": line_c, "fill": fill_c, "vector": {"roads": [], "water": [], "parks": [], "rivers": vec.get("rivers", []), "buildings": vec.get("buildings", [])}})
    house = str((root / cfg["photo"]).resolve()) if cfg.get("photo") else None
    cam = lambda t, z, tilt=0, rot=0, du=0.0, dv=0.0: {"t": round(t, 3), "u": su + du, "v": sv + dv, "z": z, "tilt": tilt, "rot": rot}
    routes = [p for p in gm["pois"] if p.get("line")]
    near = [p for p in gm["pois"] if not p.get("line")]
    near_photo = [p["name"] for p in near if p.get("photo")][:2]
    near_icon = [p["name"] for p in near if p["name"] not in near_photo]
    plates, lot = ctx["plates"], ctx["lot"]
    scenes, layers, sfx, lines_at = [], [], [], {}

    # ---------------- MAP A: clouds → city → ward → house → routes → fly along the road home (one camera)
    wb, lb = ctx["wb"], ctx["lb"]
    wu, wv = ((wb[0] + wb[2]) / 2 - su, (wb[1] + wb[3]) / 2 - sv) if ctx["ward_ring"] else (0.0, 0.0)
    zc, zw = ctx["z_city"], ctx["z_ward"]
    lines_at["intro"] = 2.7
    a1 = nb(max(6.6, 2.7 + dur("intro") + 0.35))
    keys = [cam(0, zc - 0.4, 0, 0, wu, wv), cam(1.9, zc + 0.25, 0, 0, wu, wv), cam(4.3, zw, 22, -6, wu, wv), cam(a1, zw + 0.45, 30, -10, wu * 0.25, wv * 0.25)]
    A = dict(base, clouds_until=1.7,
             areas=([{"ring": ctx["city_ring"], "name": ctx["city_label"], "at": 0.5, "until": 2.5, "lift": 0.025, "name_size": 0.11, "name_rot": -12}] if ctx["city_ring"] else [])
             + ([{"ring": ctx["ward_ring"], "name": ctx["ward_name"].upper(), "at": 2.9, "until": a1 - 2.0, "lift": 0.12, "keep": True, "name_size": 0.17}] if ctx["ward_ring"] else []))
    sfx += [(0.0, "whoosh_air", 0.5), (0.5, "sparkle", 0.35), (2.6, "whoosh", 0.45), (2.95, "boom", 0.4), (a1 - 1.3, "pop", 0.5)]
    ppin_at = a1 - 1.0
    a_end = a1
    if routes:
        mu, mv = (lb[0] + lb[2]) / 2 - su, (lb[1] + lb[3]) / 2 - sv
        lines_at["routes"] = a1 + 0.3
        step = max(1.7, (dur("routes") + 0.2) / len(routes))
        rts = [{"name": p["name"], "at": round(nb(a1 + 0.5 + i * step), 3), "dur": 1.4} for i, p in enumerate(routes)]
        f0 = nb(max(rts[-1]["at"] + 2.0, a1 + 0.3 + dur("routes") + 0.2))
        rlen = math.hypot(*[a - b for a, b in zip(routes[0]["line"][0], routes[0]["line"][-1])]) * mpu / 1000 if routes[0].get("line") else 4
        f1 = f0 + min(5.0, max(4.0, 3.2 + rlen * 0.2))
        keys += [cam(a1 + 1.1, ctx["z_routes"], 26, 4, mu, mv), cam(f0, ctx["z_routes"] + 0.2, 30, 8, mu, mv)]
        A.update(routes=rts, volna=True, follow={"name": routes[0]["name"], "from": f0, "to": f1, "z": 15.3, "tilt": 58, "blend": 1.2, "look": 0.1})
        sfx += [(a1, "whoosh", 0.4)] + [(r["at"], "data", 0.25) for r in rts] + [(r["at"] + 1.35, "pop", 0.5) for r in rts] + [(f0, "whoosh_air", 0.5), (f1 - 0.4, "boom", 0.3)]
        a_end = f1 + 0.4
    A["camera"] = keys
    if house:
        A["photo_pin"] = {"src": house, "at": ppin_at, "w": 250, "h": 180, "hide": [[A.get("follow", {}).get("from", 1e9) - 0.1, A.get("follow", {}).get("to", 1e9) - 0.6]]}
    else:
        A.update({"site_label": cfg.get("title", "Vị trí"), "site_sub": ctx["ward_name"]})
    scenes.append({"comp": "GeoMap", "at": 0.0, "dur": round(a_end, 3), "props": A})
    t0 = a_end

    # ---------------- SPEC sheet (2.5D house photo)
    if cfg.get("specs"):
        rows = [{"icon": r.get("icon") or spec_icon(r["k"]), "k": r["k"], "v": r["v"]} for r in cfg["specs"]]
        n = len(rows)
        lines_at["spec"] = t0 + 0.4
        stp = min(0.95, max(0.5, (dur("spec") * 0.8) / max(1, n + (1 if cfg.get("price") else 0))))
        d3 = max(1.4 + stp * n + (2.0 if cfg.get("price") else 0.8), 0.4 + dur("spec") + 0.6)
        photo = house
        if house and cfg.get("parallax", True):
            try:
                import parallax
                px = parallax.make(house, d3, 540, 1056, int(cfg.get("fps", 60)), out, {"amount": 1.0, "dir": "in"})
                photo = str(px) if px else house
            except Exception as e:  # noqa: BLE001
                print(f"[2.5D] bỏ qua: {e}", file=sys.stderr)
        scenes.append({"comp": "SpecSheet", "at": round(t0, 3), "dur": round(d3, 3), "props": {"photo": photo, "rows": rows, "price": cfg.get("price"),
                       "title": cfg.get("title"), "kicker": cfg.get("kicker"), "at": 0.15, "step": stp, "price_at": 0.5 + stp * n + 0.2}})
        sfx += [(t0, "swoosh", 0.5)] + [(t0 + 0.5 + i * stp, "click", 0.5) for i in range(n)]
        if cfg.get("price"):
            sfx.append((t0 + 0.7 + stp * n, "kaching", 0.5))
        t0 = nb(t0 + d3)

    # ---------------- MAP B: roads + amenities → house rises in 3D + sun → drive-time areas → price (one camera)
    b0 = t0
    gst = 1.0 + 0.5 * max(0, len(plates) - 1)
    rad_m = max([math.hypot(p["u"] - su, p["v"] - sv) * mpu for p in near] or [0]) * 1.08
    rad = rad_m / mpu
    fp = [[su, sv]] + [[p["u"], p["v"]] for p in near] + [g["label_at"] for g in plates]
    if rad_m > 150:
        fp += [[su - rad, sv - rad], [su + rad, sv + rad]]
    fb = bbox(fp)
    z4 = min(16.6, z_fit(fb[2] - fb[0], fb[3] - fb[1], 0.72, 0.42))
    fu, fv = (fb[0] + fb[2]) / 2 - su, (fb[1] + fb[3]) / 2 - sv
    lines_at["roads"] = b0 + 0.3
    d_b1 = max(1.0 + gst + 2.6, 0.3 + dur("roads") + 0.6)
    b1 = nb(b0 + d_b1) - b0  # local times inside MAP B from here
    B = dict(base, glow_roads=plates, glow_roads_at=0.4, glow_step=0.5, glow_labels_until=0.75 + gst,  # plates while the roads light, then the pins take over
             # amenities one at a time in the order the voice names them: the newest is a big card, the earlier ones shrink to name chips
             pin_groups=[{"names": [p["name"] for p in near], "at": 0.9 + gst, "until": b1 - 0.2, "photo": True, "focus": True,
                          "step": round(max(0.6, min(1.3, (b1 - 1.4 - gst) / max(1, len(near)))), 3)}],
             spokes_at=1.2 + gst, spokes_names=[p["name"] for p in near], spokes_until=b1 - 0.2)
    if rad_m > 150:
        rtxt = f"{round(rad_m / 50) * 50:.0f} M" if rad_m < 950 else f"{rad_m / 1000:.1f} KM".replace(".", ",").replace(",0 ", " ")
        B.update(radar_at=0.5 + gst, radar_r=rad, radar_label=f"BÁN KÍNH {rtxt}", radar_until=b1 - 0.2)
        sfx.append((b0 + 0.5 + gst, "scan", 0.45))
    keysB = [cam(0, z4 + 0.35, 50, -24, fu, fv), cam(b1 - 0.3, z4, 44, -8, fu, fv)]
    if plates:  # plates never overlap each other nor the house photo card standing on the site
        B["glow_roads"] = place_plates(plates, keysB, lambda i: 0.9 + i * 0.5, su, sv, mpu, [])
    pg = B["pin_groups"][0]  # an amenity whose name chip would sit on an earlier chip fades out instead of shrinking
    kept, pg["no_chip"] = [], []
    for i, nm in enumerate(pg["names"]):
        poi = next(q for q in near if q["name"] == nm)
        x, y, sc = to_screen([poi["u"], poi["v"]], cam_lerp(keysB, pg["at"] + (i + 1) * pg["step"]))
        w = (13 * len(poi.get("label") or nm) + 34) * sc
        bx = (x - w / 2, y - 78 * sc, x + w / 2, y + 6)
        if any(not (bx[2] + 4 < o[0] or o[2] + 4 < bx[0] or bx[3] + 6 < o[1] or o[3] + 6 < bx[1]) for o in kept):
            pg["no_chip"].append(nm)
        else:
            kept.append(bx)
    pstep = B["pin_groups"][0]["step"]
    sfx += [(b0, "whoosh", 0.4)] + [(b0 + 0.4 + i * 0.5, "data", 0.22) for i in range(len(plates))] + [(b0 + 0.9 + gst + i * pstep, "pop", 0.45) for i in range(len(near))]
    tcur = b1
    if lot:
        lines_at["sun"] = b0 + tcur + 0.6
        d_b2 = max(7.4, 0.6 + dur("sun") + 2.4)
        span = max(lot["d"], lot["w"], 3.6 * ctx["floors"])
        zh = min(20.5, z_fit(2.7 * span / mpu, 2.7 * span / mpu, 1.0, 0.62))  # the house fills ~40 % of the frame
        R = max(16.0, 1.1 * span) / mpu  # the compass rings the plot
        n_fl, h_at = ctx["floors"], tcur + 1.6
        h_done = h_at + (n_fl - 1) * 0.3 + 0.42
        sun_at = h_done + 0.3
        B.update(site_at=tcur + 1.1, site_draw=0.6,
                 houses=[{"ring": lot["ring"], "floors": n_fl, "fh": 3.6, "at": h_at, "inset": 0.06, "hero": True, "dims": [lot["w"], lot["d"]],
                          "chip_until": sun_at + 1.2, "dims_until": sun_at + 1.2, "pulse_m": max(10.0, 0.6 * span)}],
                 osm3d_at=tcur + 0.9, osm3d_color="#E9EDF3",
                 focus={"at": tcur + 0.8, "r": 3.2 * span / mpu, "dim": 0.6},
                 sun={"at": sun_at, "r": R, "facing": lot["facing_deg"], "label": f"HƯỚNG {lot['facing'].upper()}",
                      "sub": SUN_SUB.get(lot["facing"], ""), "lift_m": 3.6 * n_fl + 1.0}, glow_roads_until=tcur + 0.2)
        keysB += [cam(tcur + 1.7, zh - 0.25, 56, -40), cam(tcur + d_b2, zh, 62, 50)]  # a 90° orbit round the house
        b1_local = tcur
        sfx += [(b0 + tcur, "whoosh_air", 0.5), (b0 + tcur + 0.9, "sparkle", 0.3), (b0 + h_at - 0.1, "riser", 0.35)]             + [(b0 + h_at + j * 0.3 + 0.3, "click", 0.3) for j in range(n_fl)] + [(b0 + h_done, "boom", 0.35), (b0 + sun_at, "shimmer", 0.3)]
        tcur = nb(b0 + tcur + d_b2) - b0
        B["sun"]["until"] = tcur - 0.1  # the compass stays until the camera pulls out
        B["houses"][0]["fx_until"] = tcur - 0.2
        B["focus"]["until"] = tcur - 0.3
        keysB.append(cam(tcur, zh + 0.05, 62, 56))
    iso = gm.get("iso") or []
    if iso:
        lines_at["reach"] = b0 + tcur + 0.4
        d_b3 = max(5.2, 0.4 + dur("reach") + 1.2)
        ib = bbox([q for band in iso for poly in band["polys"] for q in poly])
        zi = z_fit(ib[2] - ib[0], ib[3] - ib[1], 0.9, 0.5)
        iu, iv = (ib[0] + ib[2]) / 2 - su, (ib[1] + ib[3]) / 2 - sv
        B.update(iso=iso, iso_at=tcur + 1.6, river_at=tcur + 1.2)
        keysB += [cam(tcur + 2.2, zi, 34, 20, iu, iv)]
        iso_t0 = tcur
        sfx += [(b0 + tcur, "whoosh", 0.45)] + [(b0 + tcur + 0.9 + j * 0.45, "pop", 0.35) for j in range(len(iso))]
        tcur = nb(b0 + tcur + d_b3) - b0
        zf, fu2, fv2 = zi, iu, iv
    else:
        B.update(river_at=tcur + 0.4)
        zf, fu2, fv2 = z4 - 0.6, fu, fv
        keysB += [cam(tcur + 1.0, zf, 38, 14, fu2, fv2)]
    lines_at["price"] = b0 + tcur + 0.5
    d_b4 = max(5.2, 0.5 + dur("price") + 1.6)
    keysB += [cam(tcur + d_b4, zf - 0.25, 36, 28, fu2, fv2)]
    if cfg.get("compare"):
        layers.append({"comp": "PriceCompare", "at": round(b0 + tcur + 0.2, 3), "dur": round(d_b4 - 0.2, 3),
                       "props": {"old": cfg["compare"]["old"], "new": cfg["compare"]["new"], "at": 0.2, "y": 0.84}})
        sfx += [(b0 + tcur + 0.4, "pop", 0.5), (b0 + tcur + 1.0, "slash", 0.5), (b0 + tcur + 1.6, "kaching", 0.55)]
    tcur += d_b4
    B["camera"] = keysB
    if house:
        # MAP B keeps the house card for the price beat only: the roads / amenities / 3D / drive-area beats mark the plot
        # with the radar centre, the light lines and the 3D house, and the card buried the plates and pins there
        B["photo_pin"] = {"src": house, "at": round(tcur - d_b4 + 0.3, 3), "w": 250, "h": 180}
    scenes.append({"comp": "GeoMap", "at": round(b0, 3), "dur": round(tcur, 3), "props": B})
    total = round(b0 + tcur, 2)

    caps = []
    for k, t in lines_at.items():
        if k in vo and vo[k].get("dur"):
            cs = chunks_for(vo[k]["text"], t, vo[k]["dur"])
            if k == "spec":  # under the price plaque on the spec sheet
                for c in cs:
                    c["y"] = 0.9
            caps += cs
            vo[k]["at"] = round(t, 3)
    if caps and cfg.get("captions", True):
        layers.append({"comp": "ReelCaption", "at": 0.0, "dur": total, "props": {"chunks": caps, "y": 0.68}})
    props = {"scenes": scenes, "layers": layers, "flashes": [], "xfade": 0.6, "reel_theme": cfg.get("theme", "gold")}
    if cfg.get("badge"):
        props["badge"] = cfg["badge"]
    (out / "reel_props.json").write_text(json.dumps(props, ensure_ascii=False, indent=1), encoding="utf-8")
    (out / "credits.txt").write_text("Ảnh vệ tinh: Esri, Maxar, Earthstar Geographics. Bản đồ, tiện ích: © OpenStreetMap. Đường đi, vùng phút: OSRM (ước tính).\n"
                                    + "\n".join(ctx["credits"]) + "\n", encoding="utf-8")
    print(f"[kịch bản] {len(scenes)} cảnh liền, {total:.1f} s -> {out / 'reel_props.json'}")
    return {"props": props, "duration": total, "sfx": sfx, "vo": vo}


def is_land(cfg: dict) -> bool:
    return cfg.get("type") == "land" or (bool(cfg.get("lot")) and not cfg.get("photo"))


def price_text(cfg: dict) -> str | None:
    pr = cfg.get("price")
    if not pr:
        return None
    return pr if isinstance(pr, str) else pr.get("value")


def land_tag(ctx: dict) -> dict:
    cfg, lot = ctx["cfg"], ctx["lot"] or {}
    tag = dict(cfg.get("tag") or {})
    if "title" not in tag:
        tag["title"] = f"LÔ ĐẤT {fmt_n(lot.get('w', 0))} × {fmt_n(lot.get('d', 0))}m" if lot else (cfg.get("title") or "LÔ ĐẤT")
    if "kicker" not in tag:
        bits = [cfg.get("kicker") or ("Phường " + ctx["ward_name"] if ctx["ward_name"] else None), price_text(cfg)]
        tag["kicker"] = " · ".join(b for b in bits if b)
    tag.setdefault("icon", "doc")
    return tag


def fmt_n(x: float) -> str:
    return (f"{x:.1f}".rstrip("0").rstrip(".")).replace(".", ",")


def voice_lines_land(ctx: dict) -> dict:
    cfg, gm, lot = ctx["cfg"], ctx["gm"], ctx["lot"]
    title = cfg.get("title") or "Lô đất"
    routes = [p for p in gm["pois"] if p.get("line")]
    near = [p for p in gm["pois"] if not p.get("line")]
    city_sp = ("thành phố " + ctx["city_name"]) if ctx["city_label"].startswith("TP.") else ctx["city_name"]
    L = {"intro": f"{title} nằm tại phường {ctx['ward_name']}, {city_sp}."}
    if routes:
        L["routes"] = "Chỉ " + join_vi([f"khoảng {p['min']} phút tới {p['kicker'].lower()} {p['label']}" for p in routes]) + "."
    sp = []
    if lot:
        sp.append(f"Kích thước {fmt_n(lot['w'])} nhân {fmt_n(lot['d'])} mét, tổng {fmt_n(lot['w'] * lot['d'])} mét vuông, hướng {lot['facing']}")
    low1 = lambda x: x[:1].lower() + x[1:] if len(x) > 1 and not x[1:2].isupper() else x
    sp += [f"{r['k'].lower()} {low1(r['v'])}" for r in (cfg.get("specs") or []) if not any(w in r["k"].lower() for w in ("ngang", "dài", "diện tích", "kích thước"))]
    if sp:
        L["spec"] = (", ".join(sp))[0].upper() + (", ".join(sp))[1:] + "."
    if ctx["plates"]:
        L["roads"] = f"Kết nối trực tiếp {join_vi([p['name'] for p in ctx['plates'][:3]])}."
    if near:
        kinds = []
        for p in near:
            kk = (p.get("kicker") or "").lower()
            if kk and kk not in kinds:
                kinds.append(kk)
        L["reach"] = f"Trong bán kính {ctx.get('radar_txt', 'vài cây số')}, có đủ {join_vi(kinds[:4] or ['tiện ích'])}."
    cmp_, pv = cfg.get("compare"), price_text(cfg)
    if cmp_:
        L["price"] = f"Giá thị trường {cmp_['old']['v']}, nay chỉ còn {cmp_['new']['v']} {cmp_['new'].get('note', '')}. Liên hệ ngay để xem đất trực tiếp."
    elif pv:
        L["price"] = f"Giá chỉ {pv}. Liên hệ ngay để xem đất trực tiếp."
    else:
        L["price"] = "Liên hệ ngay để xem đất trực tiếp."
    L.update(cfg.get("script") or {})
    return L


def radar_info(ctx: dict) -> tuple[float, str]:
    """radius (mercator units) that holds every nearby amenity, and its label text"""
    su, sv, mpu = ctx["su"], ctx["sv"], ctx["mpu"]
    near = [p for p in ctx["gm"]["pois"] if not p.get("line")]
    rad_m = max([math.hypot(p["u"] - su, p["v"] - sv) * mpu for p in near] or [0]) * 1.12
    rtxt = f"{round(rad_m / 50) * 50:.0f} M" if rad_m < 950 else f"{rad_m / 1000:.1f} KM".replace(".", ",").replace(",0 ", " ")
    return rad_m / mpu, rtxt


def layout_land(ctx: dict, vo: dict, beats: list[float] | None = None) -> dict:
    """ĐẤT NỀN: two continuous map shots (see LAND in the module doc). Same data, voice, music, SFX and captions as layout()."""
    cfg, gm, out = ctx["cfg"], ctx["gm"], ctx["out"]
    su, sv, mpu = ctx["su"], ctx["sv"], ctx["mpu"]
    nb = (lambda x: next((b for b in beats if b >= x - 0.02), x) if beats and x - 0.5 < beats[-1] else x) if beats else (lambda x: x)
    dur = lambda k: vo.get(k, {}).get("dur", 0.0)
    base = {k: gm[k] for k in ("levels", "site", "pois", "scale", "mpu") if k in gm}
    vec = gm.get("vector", {})
    line_c, fill_c = THEME_LINE.get(cfg.get("theme", "gold"), THEME_LINE["gold"])
    base.update({"credit": gm["credit"], "look": "agency", "clean": True, "clean_dim": 0.8, "compass": False, "pin_style": "photo", "pin_scale": 0.95,
                 "handheld": 0.3, "color": line_c, "fill": fill_c, "vector": {"roads": [], "water": [], "parks": [], "rivers": vec.get("rivers", []), "buildings": vec.get("buildings", [])}})
    cam = lambda t, z, tilt=0, rot=0, du=0.0, dv=0.0: {"t": round(t, 3), "u": su + du, "v": sv + dv, "z": z, "tilt": tilt, "rot": rot}
    routes = [p for p in gm["pois"] if p.get("line")]
    near = [p for p in gm["pois"] if not p.get("line")]
    plates, lot = ctx["plates"], ctx["lot"]
    tag = land_tag(ctx)
    for p in base["pois"]:
        lab = str(p.get("label") or p["name"]).split("(")[0].strip()
        while len(lab) > 24 and " " in lab:
            lab = lab.rsplit(" ", 1)[0]
        p["label"] = lab
    scenes, layers, sfx, lines_at = [], [], [], {}
    holo = None
    if lot:
        span = max(lot["w"], lot["d"])
        zl = min(21.3, z_fit(2.2 * span / mpu, 2.2 * span / mpu, 1.0, 0.62))
        holo = {"ring": lot["ring"], "w": lot["w"], "d": lot["d"], "height_m": max(2.4, 0.16 * span), "layers": 5, "color": "#5FE6FF",
                "road": {"pts": lot["road_pts"], "name": lot["road"], "label_at": lot["road_label_at"], "ang": lot["road_ang"], "width_m": 3.5} if len(lot.get("road_pts", [])) > 1 else None}

    def dive(keys: list, t_in: float, hold: float, rot0: float) -> tuple[float, float]:
        """camera dives onto the plot and orbits ~70° while the hologram plays; returns (beat start, beat end)"""
        dd = 1.2 + 0.14 * max(0.0, zl - keys[-1]["z"])  # a long dive (city -> plot) gets more time, ~2.3 s from z12
        keys += [cam(t_in + dd, zl - 0.35, 50, rot0), cam(t_in + dd + hold, zl, 60, rot0 + 70)]
        return t_in + dd - 0.4, t_in + dd + hold

    # ---------------- MAP A: clouds → city → ward → tag → routes → dive to the hologram lot
    wb, lb = ctx["wb"], ctx["lb"]
    wu, wv = ((wb[0] + wb[2]) / 2 - su, (wb[1] + wb[3]) / 2 - sv) if ctx["ward_ring"] else (0.0, 0.0)
    zc, zw = ctx["z_city"], ctx["z_ward"]
    lines_at["intro"] = 2.7
    a1 = nb(max(6.6, 2.7 + dur("intro") + 0.35))
    keys = [cam(0, zc - 0.4, 0, 0, wu, wv), cam(1.9, zc + 0.25, 0, 0, wu, wv), cam(4.3, zw, 22, -6, wu, wv), cam(a1, zw + 0.45, 30, -10, wu * 0.25, wv * 0.25)]
    A = dict(base, clouds_until=1.7,
             areas=([{"ring": ctx["city_ring"], "name": ctx["city_label"], "at": 0.5, "until": 2.5, "lift": 0.025, "name_size": 0.11, "name_rot": -12}] if ctx["city_ring"] else [])
             + ([{"ring": ctx["ward_ring"], "name": ctx["ward_name"].upper(), "at": 2.9, "until": a1 - 2.0, "lift": 0.12, "keep": True, "name_size": 0.17}] if ctx["ward_ring"] else []))
    sfx += [(0.0, "whoosh_air", 0.5), (0.5, "sparkle", 0.35), (2.6, "whoosh", 0.45), (2.95, "boom", 0.4), (a1 - 1.3, "pop", 0.5)]
    t = a1
    if routes:
        mu, mv = (lb[0] + lb[2]) / 2 - su, (lb[1] + lb[3]) / 2 - sv
        lines_at["routes"] = a1 + 0.3
        step = max(1.7, (dur("routes") + 0.2) / len(routes))
        rts = [{"name": p["name"], "at": round(nb(a1 + 0.5 + i * step), 3), "dur": 1.4} for i, p in enumerate(routes)]
        t = nb(max(rts[-1]["at"] + 2.0, a1 + 0.3 + dur("routes") + 0.2))
        keys += [cam(a1 + 1.1, ctx["z_routes"], 26, 4, mu, mv), cam(t, ctx["z_routes"] + 0.2, 30, 8, mu, mv)]
        A.update(routes=rts, volna=True)
        sfx += [(a1, "whoosh", 0.4)] + [(r["at"], "data", 0.25) for r in rts] + [(r["at"] + 1.35, "pop", 0.5) for r in rts]
    tag_hide = []
    if holo:
        lines_at["spec"] = t + 1.4
        hold = max(5.5, dur("spec") + 1.4)
        h0, h1 = dive(keys, t, hold, -20)
        A["lot_holo"] = dict(holo, beats=[[round(h0, 3), round(h1 - 0.2, 3)]], rot_ref=15)
        A["focus"] = {"at": h0, "r": 2.6 * max(lot["w"], lot["d"]) / mpu, "dim": 0.62, "until": h1 - 0.3}
        tag_hide.append([h0 - 0.3, h1 - 0.1])
        sfx += [(t, "whoosh_air", 0.5), (h0 + 0.1, "sparkle", 0.3), (h0 + 0.6, "riser", 0.3), (h0 + 0.95, "click", 0.4), (h0 + 1.25, "click", 0.4), (h0 + 1.9, "shimmer", 0.3)]
        t = nb(h1)
    A["site_tag"] = dict(tag, at=round(a1 - 1.0, 3), hide=tag_hide)
    A["camera"] = keys
    scenes.append({"comp": "GeoMap", "at": 0.0, "dur": round(t, 3), "props": A})
    b0 = t

    # ---------------- MAP B: roads → radar finds the amenities → back to the plot for the price
    rad, rtxt = radar_info(ctx)
    fp = [[su, sv]] + [[p["u"], p["v"]] for p in near] + [g["label_at"] for g in plates] + [[su - rad, sv - rad], [su + rad, sv + rad]]
    fb = bbox(fp)
    z4 = min(16.6, z_fit(fb[2] - fb[0], fb[3] - fb[1], 0.78, 0.44))
    keysB = [cam(0, z4 + 0.5, 48, -18), cam(1.6, z4 + 0.2, 44, -10)]
    B = dict(base)
    tc = 0.0
    if plates:
        lines_at["roads"] = b0 + 0.3
        gst = 1.0 + 0.5 * max(0, len(plates) - 1)
        d1 = max(1.0 + gst + 1.6, 0.3 + dur("roads") + 0.5)
        B.update(glow_roads=place_plates(plates, keysB, lambda i: 0.9 + i * 0.5, su, sv, mpu, []), glow_roads_at=0.4, glow_step=0.5)
        sfx += [(b0, "whoosh", 0.4)] + [(b0 + 0.4 + i * 0.5, "data", 0.22) for i in range(len(plates))]
        tc = nb(b0 + d1) - b0
        B["glow_labels_until"] = tc - 0.1
    if near:
        lines_at["reach"] = b0 + tc + 0.3
        ra = tc + 0.2
        d2 = max(4.8, 0.3 + dur("reach") + 1.0)
        B.update(radar_at=round(ra, 3), radar_r=rad, radar_label=f"RADAR TIỆN ÍCH · {rtxt}", radar_top=True, radar_pins=[p["name"] for p in near])
        sfx.append((b0 + ra, "scan", 0.45))
        for p in near:  # mirrors GeoMap: a pin pops when the beam's leading edge reaches its bearing
            a = (math.degrees(math.atan2(p["u"] - su, -(p["v"] - sv))) + 360) % 360
            sfx.append((b0 + ra + 0.8 + ((a - 120 + 360) % 360) / 150, "pop", 0.4))
        zr = z_fit(2.25 * rad, 2.25 * rad, 1.0, 0.8)  # the ring fills the width (tilted, so it is shorter than it is wide)
        keysB += [cam(ra + 0.7, zr, 40, 0), cam(ra + d2, zr - 0.08, 38, 14)]
        tc = nb(b0 + ra + d2) - b0
        B["radar_until"] = tc - 0.1
    lines_at["price"] = b0 + tc + 1.2
    d3 = max(5.0, 1.2 + dur("price") + 1.2)
    if holo:
        h0, h1 = dive(keysB, tc, d3 - 1.5, 30)
        B["lot_holo"] = dict(holo, beats=[[round(h0, 3), round(h1 + 1.0, 3)]], rot_ref=65)
        B["focus"] = {"at": h0, "r": 2.6 * max(lot["w"], lot["d"]) / mpu, "dim": 0.55}
        sfx += [(b0 + tc, "whoosh_air", 0.5), (b0 + h0 + 0.95, "click", 0.35), (b0 + h0 + 1.25, "click", 0.35)]
    else:
        keysB.append(cam(tc + d3, z4 - 0.3, 36, 24))
    if cfg.get("compare"):
        layers.append({"comp": "PriceCompare", "at": round(b0 + tc + 1.0, 3), "dur": round(d3 - 1.0, 3),
                       "props": {"old": cfg["compare"]["old"], "new": cfg["compare"]["new"], "at": 0.2, "y": 0.84}})
        sfx += [(b0 + tc + 1.2, "pop", 0.5), (b0 + tc + 1.8, "slash", 0.5), (b0 + tc + 2.4, "kaching", 0.55)]
    else:
        sfx.append((b0 + tc + 1.6, "kaching", 0.5))
    tc += d3
    B["site_tag"] = dict(tag, at=0.2)
    B["camera"] = keysB
    scenes.append({"comp": "GeoMap", "at": round(b0, 3), "dur": round(tc, 3), "props": B})
    total = round(b0 + tc, 2)

    caps = []
    for k, t0 in lines_at.items():
        if k in vo and vo[k].get("dur"):
            caps += chunks_for(vo[k]["text"], t0, vo[k]["dur"])
            vo[k]["at"] = round(t0, 3)
    if caps and cfg.get("captions", True):
        layers.append({"comp": "ReelCaption", "at": 0.0, "dur": total, "props": {"chunks": caps, "y": 0.74}})
    props = {"scenes": scenes, "layers": layers, "flashes": [], "xfade": 0.6, "reel_theme": cfg.get("theme", "gold")}
    if cfg.get("badge"):
        props["badge"] = cfg["badge"]
    (out / "reel_props.json").write_text(json.dumps(props, ensure_ascii=False, indent=1), encoding="utf-8")
    (out / "credits.txt").write_text("Ảnh vệ tinh: Esri, Maxar, Earthstar Geographics. Bản đồ, tiện ích: © OpenStreetMap. Đường đi: OSRM (ước tính).\n"
                                    + "\n".join(ctx["credits"]) + "\n", encoding="utf-8")
    print(f"[kịch bản đất nền] {len(scenes)} cảnh liền, {total:.1f} s -> {out / 'reel_props.json'}")
    return {"props": props, "duration": total, "sfx": sfx, "vo": vo}


# ------------------------------------------------------------------ audio
SFX_FILES = {  # name -> candidates in assets/sfx (first that exists)
    "whoosh": ["mine/whoosh_1_chrysalyn_fast_cinematic_whoosh_.mp3", "whoosh.wav"],
    "whoosh_air": ["pack/whoosh_2_cinematic_whoosh_fast_transi.mp3", "whoosh2.wav"],
    "swoosh": ["swoosh.wav"], "boom": ["pack/boom_2_futuristic_bass_hit.mp3", "mine/boom_3_universfield_cinematic_impact_bo.mp3", "impact.wav"],
    "sparkle": ["mine/sparkle_1_liecio_magic_sparkle_190030.mp3", "sparkle.wav"], "pop": ["viral_popup_2.wav", "pop.wav"],
    "data": ["mine/data_2_kave_msri_data_sfx_367521.mp3", "viral_data_1.wav"], "click": ["viral_click_2.wav", "click.wav"],
    "kaching": ["mine/kaching_1_dragon_studio_cash_register_kach.mp3", "cash.wav"], "scan": ["viral_charge_2.wav", "riser.wav"],
    "shimmer": ["mine/sparkle_2_shidenbeatsmusic_sound_effect_tw.mp3", "sparkle.wav"], "slash": ["viral_cutout_1.wav", "swipe.wav"],
    "riser": ["mine/riser_1_u_1pruylktlg_riser_7_130957.mp3", "riser.wav"],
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
        key = footage.kie_key(str((root / cfg["env"]).resolve()) if cfg.get("env") else None)
        return footage.suno(m["suno"], dur + 4, out / "music_suno.mp3", key, "Location")
    bed = out / "music_bed.wav"
    if not bed.exists():
        subprocess.run([sys.executable, str(HERE / "make_music.py"), "-o", str(bed), "--duration", f"{dur + 4:.0f}", "--mood", "upbeat", "--bpm", "112"], check=True)
    return bed


def beat_grid(music: Path, out: Path) -> list[float]:
    bj = out / "beats.json"
    if not bj.exists():
        subprocess.run([sys.executable, str(HERE / "beats.py"), str(music), "-o", str(bj)], capture_output=True)
    try:
        return json.loads(bj.read_text(encoding="utf-8")).get("beats", [])
    except Exception:  # noqa: BLE001
        return []


def mix(video: Path, music: Path, vo: dict, sfx: list, dur: float, out_mp4: Path):
    ins = ["-i", str(video), "-stream_loop", "-1", "-i", str(music)]
    flt = [f"[1:a]aresample=44100,atrim=0:{dur:.2f},afade=t=in:d=0.6,afade=t=out:st={dur - 2.0:.2f}:d=2.0,volume=0.6[m]"]
    n, vlab, slab = 2, [], []
    for k, v in vo.items():
        if not v.get("wav") or v.get("at") is None:
            continue
        ins += ["-i", str(v["wav"])]
        ms = int(v["at"] * 1000)
        flt.append(f"[{n}:a]aresample=44100,aformat=channel_layouts=stereo,volume=1.6,adelay={ms}|{ms}[v{n}]")
        vlab.append(f"[v{n}]")
        n += 1
    for t, name, vol in sfx:
        p = sfx_path(name)
        if not p or t < 0 or t > dur:
            continue
        ins += ["-i", str(p)]
        ms = int(t * 1000)
        flt.append(f"[{n}:a]aresample=44100,aformat=channel_layouts=stereo,volume={vol * (0.75 if vlab else 1)},adelay={ms}|{ms}[s{n}]")
        slab.append(f"[s{n}]")
        n += 1
    if vlab:
        flt.append(f"{''.join(vlab)}amix=inputs={len(vlab)}:normalize=0:duration=longest,apad=whole_dur={dur:.2f}[vo]")
        flt.append("[vo]asplit[vo1][vo2]")
        flt.append("[m][vo2]sidechaincompress=threshold=0.04:ratio=7:attack=25:release=450[md]")
        flt.append(f"[md][vo1]{''.join(slab)}amix=inputs={2 + len(slab)}:normalize=0:duration=first,alimiter=limit=0.95[a]")
    else:
        flt.append(f"[m]{''.join(slab)}amix=inputs={1 + len(slab)}:normalize=0:duration=first,alimiter=limit=0.95[a]")
    cmd = ["ffmpeg", "-y", "-v", "error", *ins, "-filter_complex", ";".join(flt), "-map", "0:v", "-map", "[a]", "-c:v", "copy",
           "-c:a", "aac", "-b:a", "192k", "-t", f"{dur:.2f}", "-movflags", "+faststart", str(out_mp4)]
    subprocess.run(cmd, check=True)
    print(f"[âm thanh] giọng {len(vlab)} câu + {len(slab)} tiếng hiệu ứng + nhạc (nén theo giọng) -> {out_mp4}")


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
    ctx = gather(cfg, out)
    land = is_land(cfg)
    if land:
        ctx["radar_txt"] = radar_info(ctx)[1].lower().replace(" km", " cây số").replace(" m", " mét")
    lines = voice_lines_land(ctx) if land else voice_lines(ctx)
    lay = layout_land if land else layout
    vcfg = cfg.get("voice", {"engine": "edge"})
    vo = {}
    if vcfg is not False:
        (out / "vo").mkdir(exist_ok=True)
        for k, text in lines.items():
            spoken = speak(text)
            wav = out / "vo" / f"{k}_{hashlib.md5((spoken + json.dumps(vcfg, sort_keys=True)).encode()).hexdigest()[:8]}.wav"
            try:
                d = tts_line(spoken, wav, vcfg, ctx["root"])
                for _ in range(3):  # an engine sometimes returns an empty clip: read it again
                    if d >= 0.25 * len(spoken.split()) * 0.3 + 0.4:
                        break
                    print(f"[giọng] {k}: file rỗng ({d:.2f}s), đọc lại", file=sys.stderr)
                    wav.unlink(missing_ok=True)
                    d = tts_line(spoken, wav, vcfg, ctx["root"])
                else:
                    raise RuntimeError(f"giọng {k} rỗng sau 3 lần")
            except Exception as e:  # noqa: BLE001  (Vbee out of package / down: the free Edge voice keeps the video going)
                if vcfg.get("engine") == "edge":
                    raise
                nxt = {"engine": "gemini", "kie_env": str((ctx["root"] / cfg["env"]).resolve())} if vcfg.get("engine") == "vbee" and cfg.get("env") else {"engine": "edge"}
                print(f"[giọng] {vcfg.get('engine')} lỗi ({e}) -> dùng {nxt['engine']}", file=sys.stderr)
                vcfg = nxt
                wav = out / "vo" / f"{k}_{hashlib.md5((spoken + json.dumps(vcfg, sort_keys=True)).encode()).hexdigest()[:8]}.wav"
                d = tts_line(spoken, wav, vcfg, ctx["root"])
            vo[k] = {"text": text, "spoken": spoken, "wav": str(wav), "dur": d}
            print(f"[giọng] {k} {d:.1f}s: {text}")
    (out / "loi_thoai.txt").write_text("\n".join(f"{k}: {t}" for k, t in lines.items()), encoding="utf-8")
    rough = lay(ctx, vo)  # timing without beats, to size the music
    music = music_for(cfg, out, rough["duration"])
    beats = beat_grid(music, out)
    res = lay(ctx, vo, beats) if beats else rough
    if beats:
        print(f"[nhịp] {len(beats)} phách, các mốc cảnh rơi đúng phách")
    if a.plan_only:
        return
    import render_motion as rm
    if a.stills:
        for s in [float(x) for x in a.stills.split(",")]:
            p = rm.render("LocationReel", res["props"], res["duration"], root=str(out), still=s, out=str(out / f"check_{s:05.1f}.png"), fps=int(cfg.get("fps", 60)))
            print(f"[khung] {p}")
        return
    silent = out / "reel_silent.mp4"
    print(f"[render] LocationReel {res['duration']} s ... (vài phút)")
    rm.render("LocationReel", res["props"], res["duration"], root=str(out), out=str(silent), codec="h264", fps=int(cfg.get("fps", 60)))
    final = out / "location_reel.mp4"
    mix(silent, music, res["vo"], res["sfx"], res["duration"], final)
    print(f"[xong] {final}")


if __name__ == "__main__":
    main()
