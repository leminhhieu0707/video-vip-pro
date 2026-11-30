"""fx_check.py — the variety log + the "boring" check for a VIP plan.

    python fx_check.py edited/plan_vip.json [--record] [--history PATH|off]

What it reports (in Vietnamese, one line each):
  * gaps: stretches longer than 6 s with no visual event (effect, person layer, transition);
  * same family back to back (two price cards, two big-word titles... in a row) and any effect used 3+ times;
  * repeats from the last videos in the variety log (fx_history.json), so a new video never replays the last one.
--record writes this plan's effects into the log (fx_brain.py records its draft automatically; run --record again on
the final plan after you edited build_vip.py so the log holds what really shipped).

The log lives in ~/.video-vip-pro/fx_history.json (outside the skill repo). One entry per video folder: re-running the
brain or the check on the same video replaces its entry instead of adding a new one.
"""
from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

HIST_DEFAULT = Path.home() / ".video-vip-pro" / "fx_history.json"
KEEP = 40
# not "effects": captions, the room blur under the captions, studio props / relight, the loop ending
NOT_FX_COMPS = {"BlueText", "WordStack", "ReelCaption", "TopLine", "WeightPulse"}
NOT_FX_TYPES = {"prop", "relight", "loopback", "image", "video", "sky", "daynight"}
FAMILY = {
    "price": {"Odometer", "CountUp", "PriceSlash", "Receipt", "StatTitle", "BarChart", "VsCards", "PriceCompare"},
    "bigword": {"MetalText", "PunchWord", "GlassText", "NeonText", "DecodeText", "SliceText", "Text3D", "GiantCaption", "RansomText",
                "InkText", "SpacedCaps", "DustText", "RaysTitle", "SplitFlap", "FocusText", "WriteOn", "Highlighter"},
    "list": {"Checklist", "NumberList", "CubeFlip", "IconSlam", "NumberTitle", "ExplainCanvas", "HudChapter"},
    "person": {"spotlight", "popout", "dolly", "clone", "neon", "outline", "freeze", "bg", "WeaveText", "OrbitRing", "Portal"},
    "impact": {"Cracks", "Shockwave", "impact", "dramatic", "Stamp", "SealBadge"},
    "ui": {"CommentsDrop", "NotifyStack", "IncomingCall", "TypeBar", "ChatBubbles", "AIChat"},  # FollowCard / MapPin = the CTA, own kind
    "scene": {"frost", "BlueBig", "colorize", "TearAway", "NeonTunnel", "Intertitle", "TitleCard"},
}


SCENE = {"HudChapter", "NeonTunnel", "ExplainCanvas", "frost", "FocusText", "colorize", "Intertitle", "TitleCard", "clone", "popout"}
SPAN: dict = {}  # (start, name) -> time the event stops keeping the picture busy (filled by events())


def family(name: str) -> str:
    return next((f for f, s in FAMILY.items() if name in s), name)


# ------------------------------------------------------------------ variety log
def hist_path(spec: str | None) -> Path | None:
    if spec == "off":
        return None
    return Path(spec) if spec else HIST_DEFAULT


def hist_load(path: Path | None) -> list[dict]:
    if not path or not path.exists():
        return []
    try:
        return json.loads(path.read_text(encoding="utf-8")).get("videos", [])
    except Exception:
        return []


def hist_others(hist: list[dict], key: str) -> list[dict]:
    """The other videos, newest first."""
    return [h for h in reversed(hist) if h.get("key") != key]


def hist_score(hist: list[dict], key: str, name: str) -> float:
    """Score change for using `name` again: -4/-2.5/-1.2 if it was in the last 1/2/3 videos, +1 if unseen in the last 10."""
    prev = hist_others(hist, key)
    pen = sum(w for h, w in zip(prev[:3], (4.0, 2.5, 1.2)) if name in h.get("effects", []))
    if prev and not any(name in h.get("effects", []) for h in prev[:10]):
        pen -= 1.0
    return -pen


def hist_save(path: Path | None, entry: dict) -> None:
    if not path:
        return
    hist = [h for h in hist_load(path) if h.get("key") != entry["key"]]
    hist.append({**entry, "date": time.strftime("%Y-%m-%d %H:%M")})
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps({"videos": hist[-KEEP:]}, ensure_ascii=False, indent=1), encoding="utf-8")


# ------------------------------------------------------------------ plan reading
def events(plan: dict) -> tuple[list[tuple[float, str]], float]:
    """(start time, effect name) of every visual event in the plan, and the timeline length."""
    clips = plan.get("clips", [])
    starts, t = [], 0.0
    for c in clips:
        starts.append(t)
        t += float(c.get("out", 0)) - float(c.get("in", 0))
    total = t
    ev = []
    for o in plan.get("overlays", []):
        typ = o.get("type")
        if typ in NOT_FX_TYPES:
            continue
        name = o.get("comp") if typ == "motion" else typ
        if not name or name in NOT_FX_COMPS:
            continue
        if typ == "bg" and float(o.get("start", 0)) <= 0.05 and float(o.get("end", total)) >= total - 0.5:
            continue  # the room blur under WordStack captions
        st = o.get("start", 0)
        try:
            st = float(st) + (starts[int(o["clip"])] if "clip" in o else 0.0)
        except (TypeError, ValueError):
            continue
        try:
            en = float(o.get("end", st + 1.5)) + (starts[int(o["clip"])] if "clip" in o else 0.0)
        except (TypeError, ValueError):
            en = st + 1.5
        SPAN[(round(st, 2), name)] = max(SPAN.get((round(st, 2), name), 0.0), en if name in SCENE else min(en, st + 4.0))
        ev.append((round(st, 2), name))
    for i, c in enumerate(clips):
        tr = c.get("transition")
        if tr and i > 0:
            ev.append((round(starts[i], 2), "tr:" + (tr if isinstance(tr, str) else tr.get("type", "?"))))
            SPAN[ev[-1]] = starts[i] + 0.5
    ev.sort()
    # a combo (outline + DoodleStickers, frost + BlueBig) starting together counts once
    out = []
    for st, n in ev:
        if out and abs(out[-1][0] - st) < 0.05 and family(out[-1][1]) in ("person", "scene", "bigword"):
            continue
        out.append((st, n))
    return out, total


def check(plan: dict, key: str, hist: list[dict]) -> list[str]:
    ev, total = events(plan)
    names = [n for _, n in ev]
    lines = []
    fx_names = sorted({n for n in names})
    lines.append(f"[check] {total:.1f}s | {len(ev)} sự kiện hình | {len(fx_names)} hiệu ứng khác nhau"
                 f" | trung bình {total / max(1, len(ev)):.1f}s/sự kiện")
    # gaps: time between the end of what is on screen (an effect counts ≤ 4 s, a full-screen scene till its end) and the next one
    gaps, busy = [], 0.0
    for st, n in ev:
        if st - busy > 6.0:
            gaps.append((busy, st))
        busy = max(busy, SPAN.get((st, n), st + 1.5))
    if total - busy > 6.0:
        gaps.append((busy, total))
    for a, b in gaps:
        lines.append(f"  ⚠ khoảng trống {b - a:.1f}s ({a:.1f}–{b:.1f}s) không có hiệu ứng/chuyển cảnh nào")
    # same family back to back
    for (t1, n1), (t2, n2) in zip(ev, ev[1:]):
        f1, f2 = family(n1.removeprefix("tr:")), family(n2.removeprefix("tr:"))
        if f1 == f2 and not n1.startswith("tr:") and f1 in FAMILY and t2 - t1 < 8:
            lines.append(f"  ⚠ cùng nhóm '{f1}' liền nhau: {n1} ({t1:.1f}s) → {n2} ({t2:.1f}s)")
    for n in fx_names:
        c = names.count(n)
        if c >= 3 and not n.startswith("tr:"):
            lines.append(f"  ⚠ {n} dùng {c} lần")
    # vs the last videos
    prev = hist_others(hist, key)
    if prev:
        last = set(prev[0].get("effects", []))
        rep = [n for n in fx_names if n in last]
        pct = round(100 * len(rep) / max(1, len(fx_names)))
        lines.append(f"[check] trùng với video trước ({Path(prev[0].get('key', '?')).name}): {pct}%"
                     f"{' → ' + ', '.join(rep) if rep else ''}")
        seen3 = set().union(*(set(h.get("effects", [])) for h in prev[:3]))
        fresh = [n for n in fx_names if n not in seen3]
        lines.append(f"[check] mới so với 3 video gần nhất: {len(fresh)}/{len(fx_names)}{' → ' + ', '.join(fresh) if fresh else ''}")
        if pct >= 60:
            lines.append("  ⚠ quá giống video trước: đổi --seed, hoặc thay 2–3 hiệu ứng trùng bằng cái chưa dùng")
    if not any("⚠" in ln for ln in lines):
        lines.append("[check] ổn: không có khoảng trống dài, không lặp nhóm liền nhau, không quá giống video trước")
    return lines


def plan_key(plan_path: Path) -> str:
    """One log entry per video: the folder that holds edited/ (or the plan's folder)."""
    p = plan_path.resolve().parent
    return str(p.parent if p.name.lower() == "edited" else p)


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("plan")
    ap.add_argument("--record", action="store_true", help="write this plan's effects into the variety log")
    ap.add_argument("--history", default=None, help="log file (default ~/.video-vip-pro/fx_history.json) or 'off'")
    opt = ap.parse_args()
    pp = Path(opt.plan)
    plan = json.loads(pp.read_text(encoding="utf-8"))
    hp = hist_path(opt.history)
    key = plan_key(pp)
    hist = hist_load(hp)
    for ln in check(plan, key, hist):
        print(ln)
    if opt.record and hp:
        ev, _ = events(plan)
        hist_save(hp, {"key": key, "effects": sorted({n for _, n in ev}), "hook": ev[0][1] if ev else "",
                       "captions": "wordpop" if any(o.get("comp") == "WordStack" for o in plan.get("overlays", [])) else "blue"})
        print(f"[check] đã ghi vào sổ đa dạng: {hp}")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
