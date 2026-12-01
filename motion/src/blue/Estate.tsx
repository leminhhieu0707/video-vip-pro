// ESTATE pack — real-estate graphics on real data.
//   GeoMap:     satellite fly-in (Google-Earth style tilt) on mosaics from scripts/geo.py; the site boundary draws with a
//               running light, road routes to amenities draw with distance / time cards, km rings, pins, compass, credit.
//   Building3D: a building extruded from its footprint (bản vẽ): outline draws, floors rise one by one, glass or white
//               finish, the camera orbits. Several blocks = a 3D masterplan.
//   FloorPlan2D: a floor plan draws in 2D (walls, rooms filled with name + m², dimension lines), then tilts into 3D and the
//               walls rise ("2D → 3D").
// All full-screen. Lengths are metres; the 3D comps use a small perspective projector (no WebGL), so they render fast.
import React from 'react';
import {AbsoluteFill, continueRender, delayRender, getInputProps, Img, interpolate, OffthreadVideo, Sequence, spring, staticFile} from 'remotion';
import {EASE_IN, EASE_OUT, exit, SANS, SERIF, T} from './theme';
import {CL, lerp, P, useT} from './Vip';

const url = (s: string) => (s.startsWith('http') ? s : staticFile(s));
const smooth = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const fmt = (n: number, d = 1) => n.toLocaleString('vi-VN', {maximumFractionDigits: d, minimumFractionDigits: 0});
const GOLD = '#FFC93C';
// LOCATION REEL palettes: the whole reel (cards, roads, slab, spec sheet, prices, captions) follows reel_theme (input prop)
const REEL_THEMES: Record<string, any> = {
  gold: {line: '#FFE08A', road: '#FFD77A', roadCore: '#FFF3CF', slab: ['#FACD60', '#E2A03A'], wall: '#D9752A', wallEdge: '#B4561A', nameShadow: '#8C4614',
    rib: ['#1D3A78', '#0F2150'], ribEdge: '#7FB2FF', ribGlow: 'rgba(110,170,255,0.45)', kick: 'rgba(220,232,255,0.92)', meta: '#FFD98A',
    pin: ['#FFB04A', '#E0691C'], pinEdge: '#FFE2B8', frame: ['#FFF8E2', '#E9CF95', '#B8893F'], frameGlow: 'rgba(255,214,140,0.35)', point: '#C99A4E', dot: '#FFE7A6', dotGlow: '#FFC24D',
    bg: ['#13306A', '#0A1A40', '#050B1E'], grid: 'rgba(110,160,255,0.07)', sweep: 'rgba(140,190,255,0.10)', kickTitle: '#9FC2FF',
    card: ['rgba(40,90,200,0.85)', 'rgba(16,38,96,0.92)'], cardEdge: 'rgba(130,180,255,0.85)', cardGlow: 'rgba(90,150,255,0.5)', cardText: 'rgba(225,236,255,0.82)',
    photoEdge: ['rgba(120,170,255,0.55)', 'rgba(40,80,170,0.35)'], photoGlow: 'rgba(90,150,255,0.45)',
    plaque: ['#B98552', '#8A5A32', '#6E4527'], plaqueEdge: '#F3CF98', plaqueKick: '#FFE9C8',
    old: ['#24407E', '#142A5C'], hot: ['#2B5BD6', '#12307E'], hotEdge: '#9CC3FF', hotGlow: 'rgba(110,170,255,0.6)', chev: '#9CC3FF', note: '#FFE08A',
    digit: '#FFD45A', sun: '#FFB43C', sunCore: '#FFF1B8', compass: '#FFE7A6', iso: ['#22C55E', '#FACC15', '#F97316', '#EF4444']},
  orange: {line: '#FF9A3D', road: '#FF8A2A', roadCore: '#FFE6CC', slab: ['#FFA24A', '#F0640F'], wall: '#B4410A', wallEdge: '#7E2C05', nameShadow: '#6E2604',
    rib: ['#2B1709', '#140A04'], ribEdge: '#FF8A2A', ribGlow: 'rgba(255,128,32,0.5)', kick: 'rgba(255,224,196,0.92)', meta: '#FFB066',
    pin: ['#FFA04A', '#E2500C'], pinEdge: '#FFD9B8', frame: ['#FFEEDD', '#FFB476', '#E0661A'], frameGlow: 'rgba(255,140,50,0.4)', point: '#E86A1C', dot: '#FFD0A0', dotGlow: '#FF8A2A',
    bg: ['#3A1C0A', '#1C0D05', '#0A0402'], grid: 'rgba(255,150,80,0.07)', sweep: 'rgba(255,170,100,0.10)', kickTitle: '#FFB27A',
    card: ['rgba(240,110,30,0.88)', 'rgba(110,38,8,0.94)'], cardEdge: 'rgba(255,180,120,0.9)', cardGlow: 'rgba(255,120,40,0.5)', cardText: 'rgba(255,232,214,0.86)',
    photoEdge: ['rgba(255,160,90,0.65)', 'rgba(170,60,10,0.4)'], photoGlow: 'rgba(255,120,40,0.45)',
    plaque: ['#FF9442', '#E0580E', '#A63A06'], plaqueEdge: '#FFD6AE', plaqueKick: '#FFF0E0',
    old: ['#3A2418', '#22140C'], hot: ['#FF8A2A', '#C2470A'], hotEdge: '#FFD0A8', hotGlow: 'rgba(255,130,40,0.6)', chev: '#FFB27A', note: '#FFF0E0',
    digit: '#FFA24A', sun: '#FF8A2A', sunCore: '#FFE6C8', compass: '#FFD0A0', iso: ['#FFE08A', '#FFA24A', '#F0640F', '#C23A06']},
};
const RT: any = (() => {
  try {
    return REEL_THEMES[(getInputProps() as any).reel_theme] || REEL_THEMES.gold;
  } catch {
    return REEL_THEMES.gold;
  }
})();

// ================================================================ GeoMap
type Cam = {t: number; u: number; v: number; z: number; tilt?: number; rot?: number};
/** camera at time t: monotone cubic (Fritsch–Carlson) through the keys on every channel — the move keeps flowing through
 * interior keys instead of stopping at each one, never overshoots, and eases in / out only at the first and last key. */
function camAt(keys: Cam[], t: number): Required<Cam> {
  const k = [...keys].sort((a, b) => a.t - b.t).map((c) => ({tilt: 0, rot: 0, ...c})) as Required<Cam>[];
  if (k.length === 1 || t <= k[0].t) return {...k[0]};
  const n = k.length - 1;
  if (t >= k[n].t) return {...k[n]};
  let i = 0;
  while (i < n - 1 && t > k[i + 1].t) i++;
  const out: any = {t};
  for (const ch of ['u', 'v', 'z', 'tilt', 'rot'] as const) {
    const slope = (j: number) => (k[j + 1][ch] - k[j][ch]) / Math.max(1e-6, k[j + 1].t - k[j].t);
    const tan = (j: number) => {
      if (j === 0 || j === n) return 0; // ease at both ends
      const a = slope(j - 1), b = slope(j);
      if (a * b <= 0) return 0;
      const w1 = 2 * (k[j + 1].t - k[j].t) + (k[j].t - k[j - 1].t), w2 = (k[j + 1].t - k[j].t) + 2 * (k[j].t - k[j - 1].t);
      return (w1 + w2) / (w1 / a + w2 / b);
    };
    const h = Math.max(1e-6, k[i + 1].t - k[i].t), s2 = (t - k[i].t) / h;
    const h00 = 2 * s2 ** 3 - 3 * s2 ** 2 + 1, h10 = s2 ** 3 - 2 * s2 ** 2 + s2, h01 = -2 * s2 ** 3 + 3 * s2 ** 2, h11 = s2 ** 3 - s2 ** 2;
    out[ch] = h00 * k[i][ch] + h10 * h * tan(i) + h01 * k[i + 1][ch] + h11 * h * tan(i + 1);
  }
  return out as Required<Cam>;
}
const pathLen = (pts: number[][]) => pts.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0), 0);
/** point + heading at fraction f (0..1) along a polyline */
function along(pts: number[][], f: number): [number, number, number] {
  const L = pathLen(pts);
  let d = Math.max(0, Math.min(1, f)) * L;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (d <= l || i === pts.length - 1) {
      const r = l ? Math.min(1, d / l) : 0;
      return [a[0] + (b[0] - a[0]) * r, a[1] + (b[1] - a[1]) * r, Math.atan2(b[1] - a[1], b[0] - a[0])];
    }
    d -= l;
  }
  return [pts[0][0], pts[0][1], 0];
}
/** CSS matrix3d that maps a w×h box onto the quad q (TL, TR, BR, BL) — projective, for warping a plan image onto the map */
function quadMatrix(w: number, h: number, q: number[][]): string {
  const [x0, y0] = q[0], [x1, y1] = q[1], [x2, y2] = q[2], [x3, y3] = q[3];
  const dx1 = x1 - x2, dx2 = x3 - x2, dy1 = y1 - y2, dy2 = y3 - y2;
  const sx = x0 - x1 + x2 - x3, sy = y0 - y1 + y2 - y3;
  const det = dx1 * dy2 - dx2 * dy1 || 1e-9;
  const g = (sx * dy2 - dx2 * sy) / det, hh = (dx1 * sy - sx * dy1) / det;
  const a = x1 - x0 + g * x1, b = x3 - x0 + hh * x3, c = x0;
  const d = y1 - y0 + g * y1, e = y3 - y0 + hh * y3, f = y0;
  // unit square -> quad, then scale the box to the unit square
  const m = [a / w, d / w, 0, g / w, b / h, e / h, 0, hh / h, 0, 0, 1, 0, c, f, 0, 1];
  return `matrix3d(${m.map((x) => +x.toFixed(10)).join(',')})`;
}
/** a CSS-3D prism standing on the plane (walls + roof), used for lifted plots and houses on lots */
function prism(ring: number[][], z0: number, h: number, wall: string, roof: React.ReactNode, key: string): React.ReactNode {
  return <React.Fragment key={key}>
    {ring.map((a, i) => {
      const b = ring[(i + 1) % ring.length];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]), ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
      return <div key={`${key}w${i}`} style={{position: 'absolute', left: a[0], top: a[1], width: len, height: h, transformOrigin: '0 0',
        transform: `translateZ(${z0}px) rotateZ(${ang}rad) rotateX(90deg)`, background: wall, borderTop: '1.5px solid rgba(255,255,255,0.85)'}} />;
    })}
    <div style={{position: 'absolute', inset: 0, transform: `translateZ(${z0 + h}px)`, clipPath: `polygon(${ring.map((q) => `${q[0]}px ${q[1]}px`).join(', ')})`}}>{roof}</div>
  </React.Fragment>;
}
// AGENCY look (measured on top VN real-estate reels): huge metallic numbers, bold white caps captions, copper pin cards.
// Type scale on a 1080-wide frame: number 190–230 px, unit 0.38×, caption 44 px, pin name 34 px + kicker 22 px.
const COPPER = 'linear-gradient(180deg, #FFF1DE 0%, #F6CDA4 30%, #D8996A 62%, #9A5E3C 100%)';
const GOLDG = 'linear-gradient(180deg, #FFF7D6 0%, #F7DC8A 35%, #D9A441 68%, #94661F 100%)';
const METAL: Record<string, string> = {copper: COPPER, gold: GOLDG, white: 'linear-gradient(180deg, #FFFFFF 0%, #E6ECF5 100%)',
  champagne: 'linear-gradient(180deg, #FFFBEF 0%, #F3E2B8 34%, #D2B072 66%, #8F7038 100%)',
  ivory: 'linear-gradient(180deg, #FFFFFF 0%, #FFFDF7 45%, #EFE4CB 100%)'};
const ACCENT: Record<string, string> = {ivory: '#E3C88F', champagne: '#E3C88F', copper: '#E9B48A', gold: '#E8C25E', navy: '#9FB6E8', brand: T('#8EB3FF'), white: '#FFFFFF'};
const CARD_BG: Record<string, string> = {copper: 'linear-gradient(180deg, #9C6A4A 0%, #7A4B31 100%)', gold: 'linear-gradient(180deg, #A9853C 0%, #7C5F22 100%)',
  navy: 'linear-gradient(180deg, #24344F 0%, #152238 100%)', champagne: 'linear-gradient(180deg, #24344F 0%, #152238 100%)',
  brand: T('linear-gradient(180deg, #2A3B7A 0%, #152238 100%)'), ivory: 'linear-gradient(160deg, rgba(30,40,62,0.92), rgba(10,15,26,0.94))'};
// marker colours per tone (pin teardrop + icon bubbles)
const MARK: Record<string, [string, string, string]> = {copper: ['#B07A55', '#6E4128', 'rgba(255,235,210,0.6)'], gold: ['#C9A24E', '#7C5F22', 'rgba(255,240,200,0.6)'],
  navy: ['#33486E', '#152238', 'rgba(220,230,255,0.5)'], champagne: ['#D9BF86', '#8F7038', 'rgba(255,248,230,0.7)'], brand: [T('#3E5BD0'), T('#152238'), 'rgba(220,230,255,0.5)']};
const metalText = (g: string): React.CSSProperties => ({backgroundImage: g, WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent',
  WebkitTextFillColor: 'transparent', filter: 'drop-shadow(0 4px 10px rgba(0,0,0,0.55)) drop-shadow(0 1px 1px rgba(0,0,0,0.6))'});
/** tiny line icons for pins / checklists (24×24, white) */
export const ICON: Record<string, string> = {
  pin: 'M12 3a6 6 0 016 6c0 4.5-6 11-6 11S6 13.5 6 9a6 6 0 016-6zm0 3.5A2.5 2.5 0 1012 11.5 2.5 2.5 0 0012 6.5z',
  cart: 'M4 5h2l2 10h9l2-7H7M10 19a1 1 0 100 .1M17 19a1 1 0 100 .1', star: 'M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.5 6.7 19.4l1.2-6L3.4 9.3l6-.7z',
  bridge: 'M3 16h18M5 16V10m14 6v-6M3 10c4 0 5-4 9-4s5 4 9 4M9 16v-3m6 3v-3', wave: 'M3 14c2 0 2-2 4.5-2S10 14 12 14s2-2 4.5-2S19 14 21 14M3 18c2 0 2-2 4.5-2S10 18 12 18s2-2 4.5-2S19 18 21 18',
  plane: 'M3 13l8-2 4-7 2 1-2 7 6 2v2l-7-1-3 5H9l1-5-6-1z', school: 'M3 9l9-5 9 5-9 5zm3 2v4c2 2 10 2 12 0v-4', hospital: 'M5 4h14v16H5zM12 8v6M9 11h6',
  tree: 'M12 3l5 7h-3l4 6H6l4-6H7zM12 16v5', train: 'M7 3h10a2 2 0 012 2v9a3 3 0 01-3 3H8a3 3 0 01-3-3V5a2 2 0 012-2zM5 10h14M8 20l-2 2M16 20l2 2',
  flag: 'M6 21V4m0 0h11l-2 4 2 4H6', tag: 'M3 12l9-9h8v8l-9 9zM16 8a1 1 0 100 .1', plan: 'M4 4h16v16H4zM4 12h8V4M12 16h8',
  calendar: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4', chat: 'M4 5h16v11H9l-5 4z', key: 'M8 14a4 4 0 114-4l8 0v3h-2v2h-3v-2h-3a4 4 0 01-4 1z',
  pool: 'M3 17c2 0 2-1.5 4.5-1.5S10 17 12 17s2-1.5 4.5-1.5S19 17 21 17M7 14V5a2 2 0 014 0M13 14V5a2 2 0 014 0M7 8h6M7 11h6',
  home: 'M3 11l9-7 9 7v9h-6v-6H9v6H3z', check: 'M5 12l4 4 10-10', search: 'M11 4a7 7 0 100 14 7 7 0 000-14zM21 21l-5-5',
  chart: 'M4 20V10M10 20V4M16 20v-7M22 20H2', money: 'M3 7h18v10H3zM12 9.5a2.5 2.5 0 100 5 2.5 2.5 0 000-5zM6 10v4M18 10v4',
  users: 'M9 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM2 20c0-3.5 3-6 7-6s7 2.5 7 6M16 4.5a3.5 3.5 0 010 6.5M18 14c2.5.7 4 2.8 4 6',
  bolt: 'M13 2L4 14h7l-1 8 9-12h-7z', shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z', heart: 'M12 20s-7-4.5-7-10a4 4 0 017-2.6A4 4 0 0119 10c0 5.5-7 10-7 10z',
  car: 'M5 16V11l2-5h10l2 5v5M5 16h14M7 16v2M17 16v2M7.5 12.5h.01M16.5 12.5h.01', clock: 'M12 3a9 9 0 100 18 9 9 0 000-18zM12 7v5l3 2',
  sun: 'M12 8a4 4 0 100 8 4 4 0 000-8zM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5L19 19M5 19l1.5-1.5M17.5 6.5L19 5',
  doc: 'M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h5', phone: 'M8 3h8v18H8zM11 18h2'};
const Icon24: React.FC<{name?: string; size?: number; color?: string}> = ({name = 'pin', size = 24, color = '#fff'}) =>
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
    <path d={ICON[name] || ICON.pin} /></svg>;
/**
 * GlassPin — the premium place card: frosted dark glass, a real photo of the place (or an icon), a gold category line,
 * the name, a meta line ("🚗 5 phút · 4,1 km"), and a hairline leader down to a glowing ground dot. No cartoon teardrop.
 */
const GlassPin: React.FC<{name: string; kicker?: string; meta?: string; photo?: string; icon?: string; tone?: string; p?: number; t?: number; leader?: number}> =
  ({name, kicker, meta, photo, icon, tone = 'ivory', p = 1, t = 0, leader = 70}) => {
    const acc = ACCENT[tone] || ACCENT.ivory;
    return <div style={{display: 'flex', flexDirection: 'column', alignItems: 'center', opacity: Math.min(1, p * 1.6), transform: `translateY(${(1 - p) * 26}px)`}}>
      <div style={{display: 'flex', alignItems: 'center', gap: 18, padding: 12, paddingRight: 30, borderRadius: 24, whiteSpace: 'nowrap',
        background: 'linear-gradient(160deg, rgba(22,30,46,0.78), rgba(8,12,22,0.82))', backdropFilter: 'blur(14px)', WebkitBackdropFilter: 'blur(14px)',
        border: '1px solid rgba(255,255,255,0.16)', boxShadow: `0 18px 40px rgba(0,0,0,0.5), inset 0 1px 0 rgba(255,255,255,0.12)`, position: 'relative'}}>
        <div style={{position: 'absolute', left: 0, top: 18, bottom: 18, width: 4, borderRadius: 4, background: acc}} />
        {photo ? <div style={{width: 150, height: 150, borderRadius: 18, overflow: 'hidden', flex: 'none', marginLeft: 6, boxShadow: '0 6px 14px rgba(0,0,0,0.4)'}}>
          <Img src={url(photo)} style={{width: '100%', height: '100%', objectFit: 'cover', transform: `scale(${1.12 - 0.06 * Math.min(1, t / 3)})`}} /></div>
          : <div style={{width: 76, height: 76, borderRadius: 99, flex: 'none', marginLeft: 10, display: 'grid', placeItems: 'center',
            background: 'rgba(255,255,255,0.08)', border: `1.5px solid ${acc}`}}><Icon24 name={icon} size={36} color={acc} /></div>}
        <div style={{display: 'flex', flexDirection: 'column', gap: 4}}>
          {kicker ? <div style={{fontFamily: SANS, fontWeight: 700, fontSize: 21, letterSpacing: '0.14em', textTransform: 'uppercase', color: acc}}>{kicker}</div> : null}
          <div style={{fontFamily: SANS, fontWeight: 800, fontSize: 44, lineHeight: 1.08, color: '#fff', letterSpacing: '-0.005em'}}>{name}</div>
          {meta ? <div style={{display: 'flex', alignItems: 'center', gap: 10, fontFamily: SANS, fontWeight: 600, fontSize: 28, color: 'rgba(255,255,255,0.88)'}}>
            <svg width={26} height={26} viewBox="0 0 24 24" fill="none" stroke={acc} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
              <path d="M5 16V11l2-5h10l2 5v5M5 16h14M7 16v2M17 16v2M7.5 12.5h.01M16.5 12.5h.01" /></svg>{meta}</div> : null}
        </div>
      </div>
      {leader ? <>
        <div style={{width: 2, height: leader * Math.min(1, p * 1.3), background: `linear-gradient(${acc}, rgba(255,255,255,0.25))`}} />
        <div style={{width: 18, height: 18, borderRadius: 99, background: '#fff', boxShadow: `0 0 0 ${6 + 4 * Math.abs(Math.sin(t * 3))}px ${acc}55, 0 0 18px ${acc}`}} />
      </> : null}
    </div>;
  };
/** the agency pin: copper card (kicker + NAME) above a teardrop marker with an icon */
const AgencyPin: React.FC<{name: string; kicker?: string; icon?: string; tone?: string; p?: number}> = ({name, kicker, icon, tone = 'copper', p = 1}) =>
  <div style={{display: 'flex', flexDirection: 'column', alignItems: 'center', opacity: Math.min(1, p * 1.5), transform: `scale(${0.7 + 0.3 * p})`, transformOrigin: '50% 100%'}}>
    <div style={{background: CARD_BG[tone] || CARD_BG.copper, borderRadius: 8, padding: kicker ? '10px 26px 12px' : '14px 26px', textAlign: 'center', whiteSpace: 'nowrap',
      boxShadow: '0 10px 24px rgba(0,0,0,0.45)', border: tone === 'champagne' ? '1.5px solid #D2B072' : '1px solid rgba(255,230,200,0.35)'}}>
      {kicker ? <div style={{fontFamily: SANS, fontWeight: 500, fontSize: 22, color: 'rgba(255,240,225,0.9)'}}>{kicker}</div> : null}
      <div style={{fontFamily: SANS, fontWeight: 800, fontSize: 34, color: '#fff', letterSpacing: '0.01em', textTransform: 'uppercase'}}>{name}</div>
    </div>
    <svg width={60} height={78} viewBox="0 0 60 78" style={{marginTop: 10, filter: 'drop-shadow(0 6px 8px rgba(0,0,0,0.5))'}}>
      <defs><linearGradient id={`pinG${tone}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={(MARK[tone] || MARK.copper)[0]} />
        <stop offset="1" stopColor={(MARK[tone] || MARK.copper)[1]} /></linearGradient></defs>
      <path d="M30 2C14.5 2 3 13.5 3 28c0 19 27 47 27 47s27-28 27-47C57 13.5 45.5 2 30 2z" fill={`url(#pinG${tone})`} stroke={(MARK[tone] || MARK.copper)[2]} strokeWidth={1.5} />
    </svg>
    <div style={{marginTop: -70, height: 52, display: 'flex', alignItems: 'center'}}><Icon24 name={icon} size={30} /></div>
    <div style={{marginTop: 14, width: 26, height: 8, borderRadius: 99, background: 'rgba(0,0,0,0.35)', filter: 'blur(2px)'}} />
  </div>;
/**
 * PhotoPin — the listing-reel place card (learnt 30/11/2026): a real photo in a champagne frame, a navy name ribbon
 * (kicker + NAME, optional meta), a gold pointer and a glowing ground dot. Without `name` it is the house card that
 * floats over the plot for the whole video.
 */
const PhotoPin: React.FC<{photo: string; name?: string; kicker?: string; meta?: string; p?: number; t?: number; w?: number; h?: number; leader?: number}> =
  ({photo, name, kicker, meta, p = 1, t = 0, w = 300, h = 210, leader = 46}) =>
    <div style={{display: 'flex', flexDirection: 'column', alignItems: 'center', opacity: Math.min(1, p * 1.6), transform: `translateY(${(1 - p) * 30}px) scale(${0.85 + 0.15 * p})`, transformOrigin: '50% 100%'}}>
      <div style={{padding: 7, borderRadius: 22, background: `linear-gradient(160deg, ${RT.frame[0]} 0%, ${RT.frame[1]} 45%, ${RT.frame[2]} 100%)`,
        boxShadow: `0 18px 40px rgba(0,0,0,0.55), 0 0 26px ${RT.frameGlow}`}}>
        <div style={{width: w, height: h, borderRadius: 16, overflow: 'hidden', position: 'relative'}}>
          <Img src={url(photo)} style={{width: '100%', height: '100%', objectFit: 'cover', transform: `scale(${1.14 - 0.08 * Math.min(1, t / 4)})`}} />
          <div style={{position: 'absolute', inset: 0, background: 'linear-gradient(180deg, rgba(255,255,255,0.18) 0%, transparent 35%)'}} />
        </div>
      </div>
      {name ? <div style={{marginTop: -18, padding: kicker ? '6px 26px 8px' : '10px 26px', borderRadius: 12, textAlign: 'center', whiteSpace: 'nowrap',
        background: `linear-gradient(180deg, ${RT.rib[0]} 0%, ${RT.rib[1]} 100%)`, border: `2px solid ${RT.ribEdge}`, boxShadow: `0 8px 20px rgba(0,0,0,0.5), 0 0 16px ${RT.ribGlow}`}}>
        {kicker ? <div style={{fontFamily: SANS, fontWeight: 600, fontSize: 26, color: RT.kick}}>{kicker}</div> : null}
        <div style={{fontFamily: SANS, fontWeight: 800, fontSize: 42, color: '#fff', textTransform: 'uppercase', letterSpacing: '0.01em'}}>{name}</div>
        {meta ? <div style={{fontFamily: SANS, fontWeight: 700, fontSize: 30, color: RT.meta, marginTop: 2}}>{meta}</div> : null}
      </div> : <svg width={36} height={22} viewBox="0 0 36 22" style={{marginTop: -1}}><polygon points="0,0 36,0 18,22" fill={RT.point} /></svg>}
      <div style={{width: 2, height: leader * Math.min(1, p * 1.3), background: `linear-gradient(${RT.frame[1]}, rgba(255,255,255,0.2))`}} />
      <div style={{width: 20, height: 20, borderRadius: 99, background: RT.dot, boxShadow: `0 0 0 ${6 + 5 * Math.abs(Math.sin(t * 3))}px ${RT.frameGlow}, 0 0 22px ${RT.dotGlow}`}} />
    </div>;
/** IconPin — small orange teardrop with an icon + navy name label (kicker + NAME) beside it: the amenity pins of the listing reels */
const IconPin: React.FC<{name: string; kicker?: string; icon?: string; p?: number}> = ({name, kicker, icon = 'pin', p = 1}) =>
  <div style={{display: 'flex', flexDirection: 'column', alignItems: 'center', opacity: Math.min(1, p * 1.5), transform: `scale(${0.6 + 0.4 * p})`, transformOrigin: '50% 100%'}}>
    <div style={{padding: kicker ? '5px 18px 7px' : '8px 18px', borderRadius: 10, textAlign: 'center', whiteSpace: 'nowrap', marginBottom: 8,
      background: `linear-gradient(180deg, ${RT.rib[0]} 0%, ${RT.rib[1]} 100%)`, border: `1.5px solid ${RT.ribEdge}`, boxShadow: '0 6px 16px rgba(0,0,0,0.5)'}}>
      {kicker ? <div style={{fontFamily: SANS, fontWeight: 600, fontSize: 22, color: RT.kick}}>{kicker}</div> : null}
      <div style={{fontFamily: SANS, fontWeight: 800, fontSize: 34, color: '#fff', textTransform: 'uppercase'}}>{name}</div>
    </div>
    <svg width={50} height={64} viewBox="0 0 60 78" style={{filter: 'drop-shadow(0 5px 6px rgba(0,0,0,0.5))'}}>
      <defs><linearGradient id="ipG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={RT.pin[0]} /><stop offset="1" stopColor={RT.pin[1]} /></linearGradient></defs>
      <path d="M30 2C14.5 2 3 13.5 3 28c0 19 27 47 27 47s27-28 27-47C57 13.5 45.5 2 30 2z" fill="url(#ipG)" stroke={RT.pinEdge} strokeWidth={2} />
    </svg>
    <div style={{marginTop: -60, height: 44, display: 'flex', alignItems: 'center'}}><Icon24 name={icon} size={26} /></div>
    <div style={{marginTop: 12, width: 24, height: 8, borderRadius: 99, background: 'rgba(80,230,255,0.55)', boxShadow: '0 0 12px #5FE6FF'}} />
  </div>;
/** SiteTag — the listing tag of a land reel (đất nền): a hexagon badge with an icon + a gradient card "kicker / LÔ ĐẤT 12 × 20m"
 *  on a thin stem over a pulsing ground dot. It rides the plot through every zoom at screen size, so the viewer never loses the lot.
 *  Learnt from the Đình Văn Media land reel (01/12/2026); ours adds a light that passes over the card and follows the theme colours. */
const SiteTag: React.FC<{title: string; kicker?: string; icon?: string; p?: number; t?: number; leader?: number; bare?: boolean}> = ({title, kicker, icon = 'doc', p = 1, t = 0, leader = 150, bare = false}) => {
  const sh = ((t * 0.45) % 2.2) - 0.6;
  return <div style={{display: 'flex', flexDirection: 'column', alignItems: 'center', opacity: Math.min(1, p * 1.6), transform: `translateY(${(1 - p) * 26}px) scale(${0.85 + 0.15 * p})`, transformOrigin: '50% 100%'}}>
    <div style={{display: 'flex', alignItems: 'center', filter: 'drop-shadow(0 10px 18px rgba(0,0,0,0.55))'}}>
      <div style={{position: 'relative', width: 112, height: 124, zIndex: 2, flex: 'none'}}>
        <svg width={112} height={124} viewBox="0 0 112 124" style={{position: 'absolute', inset: 0}}>
          <defs><linearGradient id="stHex" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={RT.rib[0]} /><stop offset="1" stopColor={RT.rib[1]} /></linearGradient></defs>
          <polygon points="56,4 106,33 106,91 56,120 6,91 6,33" fill="url(#stHex)" stroke={RT.ribEdge} strokeWidth={4} strokeLinejoin="round" />
        </svg>
        <div style={{position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center'}}><Icon24 name={icon} size={50} /></div>
      </div>
      <div style={{marginLeft: -20, padding: kicker ? '8px 30px 10px 36px' : '16px 30px 16px 36px', borderRadius: '0 14px 14px 0', position: 'relative', overflow: 'hidden', whiteSpace: 'nowrap',
        background: `linear-gradient(180deg, ${RT.pin[0]} 0%, ${RT.pin[1]} 100%)`, border: `2px solid ${RT.pinEdge}`, borderLeft: 'none'}}>
        {kicker ? <div style={{fontFamily: SANS, fontWeight: 600, fontSize: 26, color: 'rgba(255,255,255,0.93)'}}>{kicker}</div> : null}
        <div style={{fontFamily: SANS, fontWeight: 800, fontSize: 42, color: '#fff', letterSpacing: '0.01em', textTransform: 'uppercase'}}>{title}</div>
        <div style={{position: 'absolute', inset: 0, background: `linear-gradient(105deg, transparent ${sh * 100 - 10}%, rgba(255,255,255,0.35) ${sh * 100}%, transparent ${sh * 100 + 10}%)`}} />
      </div>
    </div>
    {bare ? null : <div style={{width: 3, height: leader * Math.min(1, p * 1.3), background: `linear-gradient(${RT.pinEdge}, rgba(255,255,255,0.15))`}} />}
    {bare ? null : <div style={{width: 20, height: 20, borderRadius: 99, background: RT.dot, boxShadow: `0 0 0 ${6 + 5 * Math.abs(Math.sin(t * 3))}px ${RT.frameGlow}, 0 0 22px ${RT.dotGlow}`}} />}
  </div>;
};
/** PoiTag — a flat amenity label in SCREEN space (land reel radar): an icon teardrop standing on a glowing ground ring and a
 *  navy pill "kicker / NAME" beside it, left or right (side), lifted by dy with an elbow line when a neighbour holds that row.
 *  Same size at every zoom, never tilts with the map, so close amenities stack in rows instead of covering each other. */
const POI_PILL = (name: string, kicker?: string) => [Math.max(name.length * 21.5, (kicker || '').length * 12) + 40, kicker ? 80 : 58];
const PoiTag: React.FC<{name: string; kicker?: string; icon?: string; side: number; dy: number; p: number; q: number; t: number}> = ({name, kicker, icon = 'pin', side, dy, p, q, t}) => {
  const [pw, ph] = POI_PILL(name, kicker), hy = -44; // pill row is centred on the pin head
  const ps = Math.min(1, p * 1.4), pl = q * Math.min(1, Math.max(0, p * 1.6 - 0.35)); // the pin lands first, the pill slides out of it
  return <div style={{position: 'absolute', width: 0, height: 0}}>
    <div style={{position: 'absolute', left: -26, top: -11, width: 52, height: 22, borderRadius: '50%', border: '2px solid rgba(95,230,255,0.85)',
      background: 'radial-gradient(ellipse, rgba(95,230,255,0.55) 0%, rgba(95,230,255,0) 70%)', boxShadow: '0 0 16px #5FE6FF',
      transform: `scale(${ps * (1 + 0.12 * Math.sin(t * 3.2))})`, opacity: ps}} />
    {dy !== 0 && pl > 0.01 ? <svg style={{position: 'absolute', left: Math.min(0, side * 34) - 2, top: Math.min(hy, hy + dy) - 2, overflow: 'visible'}} width={36} height={Math.abs(dy) + 4}>
      <polyline points={side > 0 ? `2,${dy > 0 ? 2 : Math.abs(dy) + 2} 14,${dy > 0 ? 2 : Math.abs(dy) + 2} 22,${dy > 0 ? Math.abs(dy) + 2 : 2} 36,${dy > 0 ? Math.abs(dy) + 2 : 2}`
        : `34,${dy > 0 ? 2 : Math.abs(dy) + 2} 22,${dy > 0 ? 2 : Math.abs(dy) + 2} 14,${dy > 0 ? Math.abs(dy) + 2 : 2} 0,${dy > 0 ? Math.abs(dy) + 2 : 2}`}
        fill="none" stroke={RT.ribEdge} strokeWidth={2.5} opacity={pl} />
    </svg> : null}
    <div style={{position: 'absolute', left: -25, top: -66, width: 50, height: 64, transform: `translateY(${(1 - ps) * -40}px) scale(${0.5 + 0.5 * ps})`, transformOrigin: '50% 100%', opacity: ps}}>
      <svg width={50} height={64} viewBox="0 0 60 78" style={{position: 'absolute', inset: 0, filter: 'drop-shadow(0 5px 6px rgba(0,0,0,0.5))'}}>
        <defs><linearGradient id="ptG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={RT.pin[0]} /><stop offset="1" stopColor={RT.pin[1]} /></linearGradient></defs>
        <path d="M30 2C14.5 2 3 13.5 3 28c0 19 27 47 27 47s27-28 27-47C57 13.5 45.5 2 30 2z" fill="url(#ptG)" stroke={RT.pinEdge} strokeWidth={2} />
      </svg>
      <div style={{position: 'absolute', left: 0, right: 0, top: 9, display: 'flex', justifyContent: 'center'}}><Icon24 name={icon} size={24} /></div>
    </div>
    {pl > 0.01 ? <div style={{position: 'absolute', top: hy + dy - ph / 2, height: ph, width: pw, ...(side > 0 ? {left: 34} : {left: -34 - pw}),
      opacity: pl, transform: `translateX(${(1 - pl) * -side * 26}px) scaleX(${0.7 + 0.3 * pl})`, transformOrigin: side > 0 ? '0% 50%' : '100% 50%',
      boxSizing: 'border-box', display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: side > 0 ? 'flex-start' : 'flex-end', padding: '0 20px',
      borderRadius: 10, whiteSpace: 'nowrap', background: `linear-gradient(180deg, ${RT.rib[0]} 0%, ${RT.rib[1]} 100%)`, border: `1.5px solid ${RT.ribEdge}`,
      boxShadow: `0 6px 16px rgba(0,0,0,0.5), 0 0 12px ${RT.ribGlow}`}}>
      {kicker ? <div style={{fontFamily: SANS, fontWeight: 600, fontSize: 22, lineHeight: 1.15, color: RT.kick}}>{kicker}</div> : null}
      <div style={{fontFamily: SANS, fontWeight: 800, fontSize: 34, lineHeight: 1.15, color: '#fff', textTransform: 'uppercase'}}>{name}</div>
    </div> : null}
  </div>;
};
const LUX = {cap: {fontFamily: SANS, fontWeight: 600, letterSpacing: '0.26em', textTransform: 'uppercase' as const},
  num: {fontFamily: SERIF, fontStyle: 'italic' as const, fontWeight: 500}, shadow: '0 2px 14px rgba(0,0,0,0.75), 0 0 2px rgba(0,0,0,0.6)'};

/**
 * GeoMap: props = geo.py's geomap.json (levels, camera, site, pois, rings, credit, scale) plus cues:
 * site_at (s, when the boundary starts drawing), site_draw (2), site_label, site_sub, routes [{name, at}] (which POI
 * routes draw, when), pins_at (other POIs pop), rings_at, color (lines, gold), camera (override keys {t, u, v, z, tilt}),
 * fill ('rgba(255,201,60,0.18)'), compass.
 * Plot cues: lots (geo.py "lots") + lots_at (the subdivision pops, coloured by status, with a legend), site_edges (true: the
 * length of every edge + the area in the middle once the boundary is drawn), lift_at / lift_m (4: the plot rises out of the
 * map as a 3D block), roads (geo.py "roads") + roads_at (a measuring arrow across the road with its width).
 * Land-reel cues (đất nền, 01/12/2026): site_tag {title, kicker, icon, at, until, hide: [[a, b]]} = the hexagon listing tag riding the
 * plot; lot_holo {ring (4 pts: front edge first), w, d, beats: [[at, until]…], road: {pts, name, label_at, ang, width_m}, rot_ref,
 * height_m, layers, color, dim_color, road_color} = the plot as a hologram with NGANG / DÀI arrows, area count-up, painted frontage
 * road; radar_pins [names] = amenities that pop when the radar beam passes them; radar_top = the radar title pinned at the top.
 */
const LOT_ST: Record<string, [string, string]> = {available: ['#22C55E', 'Còn trống'], sold: ['#EF4444', 'Đã bán'], reserved: ['#F59E0B', 'Đang giữ chỗ']};
export const GeoMap: React.FC<P> = ({duration, levels = [], camera = [], site = {}, pois = [], rings = [], scale = 1.5, credit = '', mpu = 38000000,
  site_at, site_draw = 2, site_label, site_sub, routes = [], pins_at, rings_at, color = GOLD, fill = 'rgba(255,201,60,0.18)', compass = true,
  lots = [], lots_at, legend = true, site_edges = false, lift_at, lift_m = 4, roads = [], roads_at,
  look = 'luxury', handheld = 0, volna = false, focus_at, houses = [], follow, vector, basemap = 'satellite', vector_at = 0, streets_at,
  plans = [], plans_at, plans_opacity = 0.72, iso = [], iso_at, osm3d_at, osm3d_color = '#E8ECF2', basemap_opacity = 0.7, tone = 'ivory', pin_style = 'glass', pin_scale = 0.78, pin_focus = true, clean = false, clean_dim = 0.6, site_label_until, pins_until, osm3d_min = 0,
  clouds_until, areas = [], photo_pin, glow_roads = [], glow_roads_at, glow_step = 0.45, glow_labels = true, glow_roads_until, river_at, radar_at, radar_r, radar_label,
  spokes_at, pins_only, pin_photo = true,
  pin_groups = [], spokes_names, spokes_until, glow_labels_until, sun, iso_labels = true, river_until, radar_until, focus, site_tag, lot_holo, radar_pins, radar_top}) => {
  const {frame, fps, t, W, H} = useT();
  const cam = camAt(camera.length ? camera : [{t: 0, u: site.u ?? 0.5, v: site.v ?? 0.5, z: 14}], t);
  if (follow && t >= follow.from) { // camera rides along a route (bay dọc đường vào lô), road ahead pointing up the screen
    const poi = pois.find((x: any) => x.name === follow.name);
    if (poi && poi.line) {
      const line = follow.reverse === false ? poi.line : [...poi.line].reverse(); // routes start at the site; default flies towards it
      const f = smooth(Math.min(1, (t - follow.from) / Math.max(0.1, follow.to - follow.from)));
      const [u, v] = along(line, f);
      // heading = sum of chords from a point behind to points ahead: positions are continuous, so the heading is too
      // (segment angles jumped at every OSRM kink and the map snapped round — the 13–15 s judder)
      let hx = 0, hy = 0;
      const look = follow.look ?? 0.1, [bu, bv] = along(line, Math.max(0, f - look * 0.5));
      for (let m = 1; m <= 10; m++) {
        const [au, av] = along(line, Math.min(1, f + (m / 10) * look));
        hx += au - bu; hy += av - bv;
      }
      const frot = -Math.atan2(hy, hx) * 180 / Math.PI - 90;
      const b = smooth(Math.min(1, (t - follow.from) / (follow.blend ?? 1.0))); // ease from the keyed camera into the flight
      let dr = ((frot - cam.rot) % 360 + 540) % 360 - 180;
      cam.u += (u - cam.u) * b; cam.v += (v - cam.v) * b;
      cam.z += ((follow.z ?? 17.5) - cam.z) * b; cam.tilt += ((follow.tilt ?? 55) - cam.tilt) * b;
      cam.rot += dr * b;
    }
  }
  if (handheld) { // a hand-held / drone drift so the map never moves like a machine
    const kk0 = 256 * scale * Math.pow(2, cam.z);
    cam.u += ((Math.sin(t * 0.83) + 0.35 * Math.sin(t * 1.71 + 1.3)) * handheld * 6) / kk0; // slow drone drift, no buzz at 60 fps
    cam.v += ((Math.sin(t * 0.67 + 2.1) + 0.35 * Math.sin(t * 1.93)) * handheld * 6) / kk0;
    cam.rot += Math.sin(t * 0.73) * handheld * 0.35;
    cam.tilt += Math.sin(t * 0.91 + 0.7) * handheld * 0.4;
  }
  const k = 256 * scale * Math.pow(2, cam.z); // screen px per mercator unit
  const PW = W * 2.2, PH = H * 2.2; // the tilted plane is bigger than the screen so its edges never show
  const X = (u: number) => PW / 2 + (u - cam.u) * k, Y = (v: number) => PH / 2 + (v - cam.v) * k;
  const o = Math.min(interpolate(t, [0, 0.25], [0, 1], CL), exit(frame, fps, duration, 0.25));
  const counter = `rotateZ(${-cam.rot}deg) rotateX(${-cam.tilt}deg)`; // labels stand up
  // ground point (mercator u, v) -> screen px under camera c: perspective(1.25H) rotateX(tilt) rotateZ(rot) about the screen centre.
  // The land-reel labels live in a flat overlay at this point: constant size at every zoom, clamped inside the frame, laid out
  // against each other in screen space — the tilted plane made them swell, shrink and slide out of the frame (01/12 feedback).
  const proj = (c: {u: number; v: number; z: number; tilt: number; rot: number}, u: number, v: number) => {
    const kk = 256 * scale * Math.pow(2, c.z), dx = (u - c.u) * kk, dy = (v - c.v) * kk;
    const r = c.rot * Math.PI / 180, a = c.tilt * Math.PI / 180, Pp = H * 1.25;
    const x1 = dx * Math.cos(r) - dy * Math.sin(r), y1 = dx * Math.sin(r) + dy * Math.cos(r);
    const y2 = y1 * Math.cos(a), z2 = y1 * Math.sin(a), s = Pp / Math.max(1, Pp - z2);
    return [W / 2 + x1 * s, H / 2 + y2 * s, s];
  };
  const label = (x: number, y: number, p: number, node: React.ReactNode, key: string, dx = 0, dy = 0) => <div key={key} style={{position: 'absolute', left: x, top: y,
    transform: `translate(-50%, -100%) ${counter} translate(${dx}px, ${dy + (1 - p) * 30}px) scale(${(0.6 + 0.4 * p) * pin_scale})`, transformOrigin: '50% 100%', opacity: Math.min(1, p * 1.5)}}>{node}</div>;
  // a card that has had its moment shrinks to a small name chip on its dot, so only the newest card is big (pin_focus)
  const chip = (x: number, y: number, q: number, name: string, key: string) => <div key={key} style={{position: 'absolute', left: x, top: y, opacity: q,
    transform: `translate(-50%, -100%) ${counter} translateY(-10px)`, transformOrigin: '50% 100%', display: 'flex', flexDirection: 'column', alignItems: 'center'}}>
    <div style={{padding: '7px 16px', borderRadius: 99, background: 'rgba(10,15,26,0.72)', border: '1px solid rgba(255,255,255,0.18)', fontFamily: SANS, fontWeight: 700,
      fontSize: 25, color: '#fff', whiteSpace: 'nowrap', backdropFilter: 'blur(8px)'}}>{name}</div>
    <div style={{width: 1.5, height: 18, background: 'rgba(255,255,255,0.6)'}} /><div style={{width: 12, height: 12, borderRadius: 99, background: '#fff', boxShadow: `0 0 10px ${ACCENT[tone] || '#fff'}`}} /></div>;
  const lux = look === 'luxury' || look === 'agency';
  const agency = look === 'agency';
  const card = (a: React.ReactNode, b?: React.ReactNode, big = false, icon?: string, kicker?: string, photo?: string, meta?: string) => pin_style === 'photo'
    ? (photo && pin_photo ? <PhotoPin photo={photo} name={String(a)} kicker={kicker} meta={meta} t={t} w={250} h={170} />
      : <IconPin name={String(a)} kicker={kicker} icon={icon || (big ? 'home' : 'pin')} />)
    : agency
    ? (pin_style === 'glass'
      ? <GlassPin name={String(a)} kicker={kicker} meta={meta ?? (b && !kicker ? String(b) : undefined)} photo={photo} icon={icon || (big ? 'home' : 'pin')} tone={tone} t={t} />
      : <AgencyPin name={String(a)} kicker={kicker ?? (b ? String(b) : undefined)} icon={icon || (big ? 'home' : 'pin')} tone={tone} />)
    : lux ? <div style={{display: 'flex', flexDirection: 'column', alignItems: 'center', textShadow: LUX.shadow}}>
    <div style={{...LUX.cap, fontSize: big ? 30 : 21, color: '#fff', whiteSpace: 'nowrap', paddingLeft: '0.26em'}}>{a}</div>
    {b ? <div style={{...LUX.num, fontSize: big ? 46 : 40, color, whiteSpace: 'nowrap', marginTop: 2}}>{b}</div> : null}
    <div style={{width: 1.5, height: big ? 120 : 90, marginTop: 8, background: 'linear-gradient(rgba(255,255,255,0.95), rgba(255,255,255,0.15))'}} />
    <div style={{width: 12, height: 12, borderRadius: 99, border: '1.5px solid #fff', marginTop: -2, boxShadow: `0 0 12px ${color}`}} />
  </div> : <div style={{display: 'flex', flexDirection: 'column', alignItems: 'center'}}>
    <div style={{padding: big ? '18px 30px' : '12px 22px', borderRadius: big ? 22 : 16, background: 'rgba(10,14,24,0.82)', border: `2px solid ${color}`,
      boxShadow: `0 10px 30px rgba(0,0,0,0.45), 0 0 24px ${color}55`, color: '#fff', fontFamily: SANS, textAlign: 'center', whiteSpace: 'nowrap'}}>
      <div style={{fontWeight: 800, fontSize: big ? 46 : 32, letterSpacing: '-0.01em'}}>{a}</div>
      {b ? <div style={{fontWeight: 600, fontSize: big ? 28 : 24, color, marginTop: 4}}>{b}</div> : null}
    </div>
    <div style={{width: 3, height: big ? 70 : 40, background: `linear-gradient(${color}, transparent)`}} />
  </div>;
  const ring: number[][] = (site.ring || []).map((p: number[]) => [X(p[0]), Y(p[1])]);
  const sp = site_at == null ? 0 : lerp(t, site_at, site_at + site_draw, 0, 1, (x) => smooth(x));
  const sl = ring.length ? pathLen([...ring, ring[0]]) : 0;
  const sd = ring.map((p) => p.join(',')).join(' ');
  return <AbsoluteFill style={{background: '#0B1520', overflow: 'hidden', opacity: o}}>
    <div style={{position: 'absolute', left: W / 2 - PW / 2, top: H / 2 - PH / 2, width: PW, height: PH, transformOrigin: '50% 50%',
      transform: `perspective(${H * 1.25}px) rotateX(${cam.tilt}deg) rotateZ(${cam.rot}deg)`, transformStyle: 'preserve-3d'}}>
      {levels.map((L: any, i: number) => {
        const op = i === 0 ? 1 : interpolate(cam.z, [L.z - 1.4, L.z - 0.8], [0, 1], CL);
        if (op <= 0) return null;
        // a coarse level far below the camera zoom is a plane hundreds of thousands of px wide: Chrome then mis-sorts the 3D
        // layers (slabs / pins vanish behind the map) and renders slowly. Skip it once a finer level is fully in.
        const vw = (PW / 2) / k, vh = (PH / 2) / k;
        const covers = (M: any) => cam.u > M.u0 + vw && cam.u < M.u0 + M.du - vw && cam.v > M.v0 + vh && cam.v < M.v0 + M.dv - vh * 0.6;
        if (cam.z - L.z > 2.6 && levels.some((M: any, j: number) => j > i && M.z <= cam.z + 0.5 && interpolate(cam.z, [M.z - 1.4, M.z - 0.8], [0, 1], CL) >= 1 && covers(M))) return null;
        return <Img key={i} src={url(L.src)} style={{position: 'absolute', left: X(L.u0), top: Y(L.v0), width: L.du * k, height: L.dv * k, opacity: op,
          imageRendering: 'auto', filter: clean ? `saturate(0.55) brightness(${clean_dim}) contrast(1.08)` : undefined}} />;
      })}
      {basemap !== 'satellite' ? <div style={{position: 'absolute', inset: 0, background: basemap === 'light' ? '#EEF1F4' : '#08111F',
        opacity: lerp(t, vector_at, vector_at + 0.8) * (basemap === 'blend' ? basemap_opacity : 1)}} /> : null}
      {vector ? (() => {
        const vp = lerp(t, vector_at, vector_at + 1.0);
        const dark = basemap !== 'light';
        const pts = (a: number[][]) => a.map((q) => `${X(q[0]).toFixed(1)},${Y(q[1]).toFixed(1)}`).join(' ');
        return <svg width={PW} height={PH} style={{position: 'absolute', inset: 0, overflow: 'visible', opacity: vp}}>
          <defs>{(vector.roads || []).filter((r: any) => r.name && r.major).slice(0, 40).map((r: any, i: number) =>
            <path key={i} id={`st${i}`} d={'M' + (X(r.pts[0][0]) > X(r.pts[r.pts.length - 1][0]) ? [...r.pts].reverse() : r.pts)
              .map((q: number[]) => `${X(q[0]).toFixed(1)} ${Y(q[1]).toFixed(1)}`).join(' L')} />)}</defs>
          {!clean ? (vector.water || []).map((w: any, i: number) => <polygon key={`wa${i}`} points={pts(w)} fill={dark ? '#0E2C4A' : '#BFD9F2'} />) : null}
          {!clean ? (vector.parks || []).map((w: any, i: number) => <polygon key={`pk${i}`} points={pts(w)} fill={dark ? '#0F2A22' : '#D5ECD9'} />) : null}
          {basemap !== 'satellite' && !clean ? (vector.buildings || []).map((b: any, i: number) => <polygon key={`bd${i}`} points={pts(b.pts)} fill={dark ? '#1A2740' : '#D9DEE5'} />) : null}
          {(vector.roads || []).filter((r: any) => !clean || r.major).map((r: any, i: number) => <polyline key={`rd${i}`} points={pts(r.pts)} fill="none" strokeLinecap="round" strokeLinejoin="round"
            stroke={clean ? '#FFF6E2' : r.major ? (dark ? '#F2C66B' : '#FFFFFF') : (dark ? '#3B4E6E' : '#FFFFFF')} strokeOpacity={clean ? 0.32 : r.major ? 0.85 : 0.7}
            strokeWidth={(clean ? 3 : r.major ? 7 : 3.5) * Math.max(0.6, Math.min(2.2, Math.pow(2, cam.z - 16)))} />)}
          {streets_at != null ? (vector.roads || []).filter((r: any) => r.name && r.major).slice(0, 40).map((r: any, i: number) => {
            const sp2 = lerp(t, streets_at + i * 0.05, streets_at + i * 0.05 + 0.6);
            return sp2 > 0 ? <text key={`sn${i}`} opacity={sp2} fill="#fff" fontFamily="BVP, sans-serif" fontWeight={600} fontSize={26} letterSpacing="5"
              style={{textShadow: '0 1px 6px #000', paintOrder: 'stroke'}} stroke="rgba(0,0,0,0.55)" strokeWidth={5}>
              <textPath href={`#st${i}`} startOffset="50%" textAnchor="middle">{String(r.name).toUpperCase()}</textPath></text> : null;
          }) : null}
        </svg>;
      })() : null}
      {plans_at != null ? plans.map((pl: any, i: number) => {
        const pp = lerp(t, plans_at + i * 0.4, plans_at + i * 0.4 + 1.0);
        if (pp <= 0 || !pl.quad) return null;
        const q = pl.quad.map((c: number[]) => [X(c[0]), Y(c[1])]);
        return <Img key={`pl${i}`} src={url(pl.src)} style={{position: 'absolute', left: 0, top: 0, width: pl.w, height: pl.h, transformOrigin: '0 0',
          transform: quadMatrix(pl.w, pl.h, q), opacity: pp * (pl.opacity ?? plans_opacity), mixBlendMode: 'multiply'}} />;
      }) : null}
      {iso_at != null && iso.length ? <svg width={PW} height={PH} style={{position: 'absolute', inset: 0, overflow: 'visible'}}>
        {[...iso].reverse().map((band: any, i: number) => {
          const j = iso.length - 1 - i;
          const ip = lerp(t, iso_at + j * 0.45, iso_at + j * 0.45 + 0.8, 0, 1, EASE_IN);
          const c = RT.iso[j % 4];
          return ip > 0 ? <g key={`iso${j}`} opacity={ip}>{band.polys.map((poly: number[][], m: number) =>
            <polygon key={m} points={poly.map((q) => `${X(q[0])},${Y(q[1])}`).join(' ')} fill={c} fillOpacity={0.2} stroke={c} strokeWidth={5} strokeOpacity={0.95} filter="url(#glow)" />)}</g> : null;
        })}
      </svg> : null}
      <div style={{position: 'absolute', inset: 0, background: 'radial-gradient(ellipse at 50% 50%, transparent 30%, rgba(5,10,20,0.45) 75%)'}} />
      <svg width={PW} height={PH} style={{position: 'absolute', inset: 0, overflow: 'visible'}}>
        <defs><filter id="glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="6" result="b" />
          <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge></filter>
          <linearGradient id="argT" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor={RT.slab[0]} /><stop offset="1" stopColor={RT.slab[1]} /></linearGradient>
          {focus ? <radialGradient id="focusG" gradientUnits="userSpaceOnUse" cx={X(site.u)} cy={Y(site.v)} r={(focus.r || 1e-6) * k}>
            <stop offset="0.28" stopColor="#05060A" stopOpacity={0} /><stop offset="1" stopColor="#05060A" stopOpacity={focus.dim ?? 0.62} /></radialGradient> : null}</defs>
        {focus ? (() => { // spotlight on the plot: the city around it sinks into the dark while the house rises
          const fo = lerp(t, focus.at, focus.at + 0.9) * (focus.until != null ? 1 - lerp(t, focus.until, focus.until + 0.6) : 1);
          return fo > 0 ? <rect x={-PW} y={-PH} width={PW * 3} height={PH * 3} fill="url(#focusG)" opacity={fo} /> : null;
        })() : null}
        {areas.map((ar: any, i: number) => { // an administrative area (city / ward) lights up gold, rises as a slab with its name lying on it, then settles.
          // Drawn flat in this SVG with the roof shifted by the camera tilt (translateZ layers were mis-sorted by Chrome on big planes).
          if (!ar.ring || t < ar.at - 0.05) return null;
          const until = ar.until ?? 1e9;
          const up = smooth(Math.min(1, Math.max(0, (t - ar.at) / 0.9)));
          const down = smooth(Math.min(1, Math.max(0, (t - until) / 0.8)));
          if (down >= 1 && !ar.keep) return null;
          const rp: number[][] = ar.ring.map((q: number[]) => [X(q[0]), Y(q[1])]);
          const xs = rp.map((q) => q[0]), ys = rp.map((q) => q[1]);
          const bw = Math.max(...xs) - Math.min(...xs), bh = Math.max(...ys) - Math.min(...ys);
          const hpx = Math.min(bw, bh) * (ar.lift ?? 0.05) * up * (1 - down);
          const d = hpx * Math.tan((Math.max(8, cam.tilt) * Math.PI) / 180); // even a top view gets a hint of thickness
          const th = (cam.rot * Math.PI) / 180;
          const vx = -d * Math.sin(th), vy = -d * Math.cos(th);
          const top = rp.map((q) => [q[0] + vx, q[1] + vy]);
          const sy = (q: number[]) => q[0] * Math.sin(th) + q[1] * Math.cos(th); // screen-down coordinate of a plane point
          const walls = rp.map((a, j) => ({a, b: rp[(j + 1) % rp.length], k: j})).sort((m, n) => (sy(m.a) + sy(m.b)) - (sy(n.a) + sy(n.b)));
          const alpha = (ar.opacity ?? 0.8) * (1 - down * (ar.keep ? 0.82 : 1));
          const c = centroid(top);
          const L = pathLen([...top, top[0]]);
          const fs = Math.max(36, Math.min(Math.min(bw, bh * 2.2) * (ar.name_size ?? 0.2), (0.92 * Math.max(bw, bh)) / (0.64 * Math.max(4, String(ar.name || '').length))));
          const nameOp = lerp(t, ar.at + 0.35, ar.at + 0.9) * (1 - lerp(t, until - 0.35, until + 0.15)); // the name leaves before the dive blows it up
          return <g key={`ar${i}`}>
            {d > 0.5 ? walls.map((w) => <polygon key={`aw${w.k}`} points={`${w.a[0]},${w.a[1]} ${w.b[0]},${w.b[1]} ${w.b[0] + vx},${w.b[1] + vy} ${w.a[0] + vx},${w.a[1] + vy}`}
              fill={RT.wall} fillOpacity={0.95 * (1 - down)} stroke={RT.wallEdge} strokeOpacity={0.6 * (1 - down)} strokeWidth={1} />) : null}
            <polygon points={top.map((q) => q.join(',')).join(' ')} fill="url(#argT)" fillOpacity={alpha} />
            <polygon points={top.map((q) => q.join(',')).join(' ')} fill="none" stroke="#FFF6DC" strokeWidth={ar.edge ?? 5} strokeLinecap="round"
              strokeDasharray={ar.dotted === false ? `${L * up} ${L}` : '3 12'} opacity={(ar.keep ? 1 - down * 0.35 : 1 - down) * up} />
            {ar.name && nameOp > 0 ? <g transform={`translate(${c[0]},${c[1]}) rotate(${ar.name_rot ?? -22})`} opacity={nameOp}>
              <text y={fs * 0.12} textAnchor="middle" dominantBaseline="middle" fontFamily="BVP, sans-serif" fontWeight={800} fontSize={fs} fill={RT.nameShadow} fillOpacity={0.75}>{ar.name}</text>
              <text y={-fs * 0.02} textAnchor="middle" dominantBaseline="middle" fontFamily="BVP, sans-serif" fontWeight={800} fontSize={fs} fill="#FFFFFF">{ar.name}</text>
            </g> : null}
          </g>;
        })}
        {rings.map((r: any, i: number) => {
          const p = rings_at == null ? 0 : lerp(t, rings_at + i * 0.25, rings_at + i * 0.25 + 0.7, 0, 1, EASE_IN);
          if (p <= 0) return null;
          return <g key={i} opacity={p * 0.9}>
            <circle cx={X(site.u)} cy={Y(site.v)} r={r.r * k * p} fill="none" stroke="#fff" strokeWidth={lux ? 1.6 : 3} strokeDasharray={lux ? '2 10' : '14 12'} strokeLinecap="round" />
          </g>;
        })}
        {sun && sun.at != null ? (() => { // compass rose on the ground + the sun's path (E → S → W) + the facing arrow
          const sp = lerp(t, sun.at, sun.at + 0.9, 0, 1, (x) => smooth(x)) * (sun.until != null ? 1 - lerp(t, sun.until, sun.until + 0.4) : 1);
          if (sp <= 0) return null;
          const cx = X(site.u), cy = Y(site.v), R = (sun.r || 1.6e-6) * k * (0.85 + 0.15 * sp);
          const P = (b: number, r: number) => [cx + Math.sin((b * Math.PI) / 180) * r, cy - Math.cos((b * Math.PI) / 180) * r];
          const arc: number[][] = [];
          for (let b = 80; b <= 280; b += 5) arc.push(P(b, R * 0.8));
          const L = pathLen(arc), ap = lerp(t, sun.at + 0.4, sun.at + 1.7, 0, 1, (x) => smooth(x));
          const sb = 80 + 200 * Math.min(1, Math.max(0, (t - sun.at - 0.4) / 3.2));
          const sunP = P(sb, R * 0.8);
          const fb = sun.facing || 0, tip = P(fb, R * 1.02), base = P(fb, R * 0.12);
          const fa = lerp(t, sun.at + 0.9, sun.at + 1.5, 0, 1, (x) => smooth(x));
          const head = P(fb, R * 1.02), hl = P(fb - 9, R * 0.86), hr = P(fb + 9, R * 0.86);
          return <g opacity={sp}>
            <circle cx={cx} cy={cy} r={R} fill="rgba(8,10,16,0.42)" stroke={RT.compass} strokeOpacity={0.85} strokeWidth={3} strokeDasharray="3 11" strokeLinecap="round" />
            <circle cx={cx} cy={cy} r={R * 0.55} fill="none" stroke={RT.compass} strokeOpacity={0.3} strokeWidth={2} />
            {[...Array(16)].map((_, j) => { const a = P(j * 22.5, R * (j % 4 === 0 ? 0.86 : 0.93)), b2 = P(j * 22.5, R); return <line key={`tk${j}`} x1={a[0]} y1={a[1]} x2={b2[0]} y2={b2[1]} stroke={RT.compass} strokeOpacity={0.8} strokeWidth={j % 4 === 0 ? 4 : 2} />; })}
            {['B', 'Đ', 'N', 'T'].map((c, j) => { const q = P(j * 90, R * 1.13); return <text key={`cd${j}`} x={q[0]} y={q[1]} fill={j === 0 ? '#FF6B6B' : '#FFFFFF'} fontFamily="BVP, sans-serif" fontWeight={800} fontSize={R * 0.13} textAnchor="middle" dominantBaseline="middle">{c}</text>; })}
            <polyline points={arc.map((q) => q.join(',')).join(' ')} fill="none" stroke={RT.sun} strokeWidth={R * 0.035} strokeLinecap="round" strokeDasharray={`${L * ap} ${L}`} filter="url(#glow)" />
            {ap > 0.05 ? <g>
              <circle cx={sunP[0]} cy={sunP[1]} r={R * 0.11} fill={RT.sun} opacity={0.35} filter="url(#glow)" />
              <circle cx={sunP[0]} cy={sunP[1]} r={R * 0.06} fill={RT.sunCore} stroke={RT.sun} strokeWidth={3} />
            </g> : null}
            {fa > 0 ? <g opacity={fa}>
              <line x1={base[0]} y1={base[1]} x2={base[0] + (tip[0] - base[0]) * fa} y2={base[1] + (tip[1] - base[1]) * fa} stroke="#FFFFFF" strokeWidth={R * 0.04} strokeLinecap="round" />
              {fa > 0.95 ? <polygon points={`${head[0]},${head[1]} ${hl[0]},${hl[1]} ${hr[0]},${hr[1]}`} fill="#FFFFFF" /> : null}
            </g> : null}
          </g>;
        })() : null}
        {river_at != null && vector && vector.rivers ? (() => { // rivers / canals light up neon cyan
          const rp = lerp(t, river_at, river_at + 1.8, 0, 1, (x) => smooth(x)) * (river_until != null ? 1 - lerp(t, river_until, river_until + 0.5) : 1);
          const zs = Math.max(0.7, Math.min(2.2, Math.pow(2, cam.z - 15)));
          return rp > 0 ? <g>{vector.rivers.map((ln: number[][], i: number) => {
            const pts = ln.map((q) => [X(q[0]), Y(q[1])]);
            const L = pathLen(pts), d = pts.map((q) => q.join(',')).join(' ');
            return <g key={`rv${i}`}>
              <polyline points={d} fill="none" stroke="#38D9FF" strokeOpacity={0.45} strokeWidth={22 * zs} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={`${L * rp} ${L}`} filter="url(#glow)" />
              <polyline points={d} fill="none" stroke="#B8F6FF" strokeWidth={6 * zs} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={`${L * rp} ${L}`} />
            </g>;
          })}</g> : null;
        })() : null}
        {glow_roads_at != null ? glow_roads.map((gr: any, i: number) => { // main roads light up one by one (gold), names on them
          const gp = lerp(t, glow_roads_at + i * glow_step, glow_roads_at + i * glow_step + 1.0, 0, 1, (x) => smooth(x));
          const gq = glow_roads_until != null ? 1 - lerp(t, glow_roads_until, glow_roads_until + 0.5) : 1;
          if (gp <= 0 || gq <= 0) return null;
          const zs = Math.max(0.7, Math.min(2.4, Math.pow(2, cam.z - 15.5)));
          return <g key={`gr${i}`} opacity={gq}>{(gr.segs || []).map((sg: number[][], j: number) => {
            const pts = sg.map((q) => [X(q[0]), Y(q[1])]);
            const L = pathLen(pts), d = pts.map((q) => q.join(',')).join(' ');
            return <g key={j}>
              <polyline points={d} fill="none" stroke={RT.road} strokeOpacity={0.55} strokeWidth={20 * zs} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={`${L * gp} ${L}`} filter="url(#glow)" />
              <polyline points={d} fill="none" stroke={RT.roadCore} strokeWidth={8 * zs} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={`${L * gp} ${L}`} />
            </g>;
          })}</g>;
        }) : null}
        {radar_at != null && radar_r ? (() => { // scan ring around the site (bán kính), in the reel colour
          const rp = lerp(t, radar_at, radar_at + 1.1, 0, 1, (x) => smooth(x));
          const rq = radar_until != null ? 1 - lerp(t, radar_until, radar_until + 0.5) : 1;
          if (rp <= 0 || rq <= 0) return null;
          const R = radar_r * k, cx = X(site.u), cy = Y(site.v);
          const ping = ((t - radar_at) % 1.6) / 1.6; // a soft ping ring every 1.6 s
          return <g opacity={rq}>
            <circle cx={cx} cy={cy} r={R * rp} fill={RT.sweep} stroke={RT.road} strokeWidth={7} filter="url(#glow)" opacity={0.95} />
            <circle cx={cx} cy={cy} r={R * rp * 0.66} fill="none" stroke={RT.road} strokeOpacity={0.4} strokeWidth={2.5} strokeDasharray="6 14" />
            <circle cx={cx} cy={cy} r={R * rp * 0.33} fill="none" stroke={RT.road} strokeOpacity={0.35} strokeWidth={2.5} strokeDasharray="6 14" />
            {rp > 0.99 ? <circle cx={cx} cy={cy} r={R * ping} fill="none" stroke={RT.roadCore} strokeWidth={4} opacity={0.6 * (1 - ping)} /> : null}
          </g>;
        })() : null}
        {spokes_at != null ? pois.filter((x: any) => { const nm = spokes_names ?? pins_only; return !nm || nm.includes(x.name); }).map((poi: any, i: number) => { // light lines site -> amenity
          const p = lerp(t, spokes_at + i * 0.2, spokes_at + i * 0.2 + 0.7, 0, 1, (x) => smooth(x)) * (spokes_until != null ? 1 - lerp(t, spokes_until, spokes_until + 0.4) : 1);
          if (p <= 0) return null;
          const ax = X(site.u), ay = Y(site.v), bx = X(poi.u), by = Y(poi.v);
          return <g key={`sk${i}`}>
            <line x1={ax} y1={ay} x2={ax + (bx - ax) * p} y2={ay + (by - ay) * p} stroke={RT.road} strokeOpacity={0.5} strokeWidth={12} strokeLinecap="round" filter="url(#glow)" />
            <line x1={ax} y1={ay} x2={ax + (bx - ax) * p} y2={ay + (by - ay) * p} stroke={RT.roadCore} strokeWidth={4} strokeLinecap="round" />
          </g>;
        }) : null}
        {routes.map((rr: any, i: number) => {
          const poi = pois.find((x: any) => x.name === rr.name);
          if (!poi || !poi.line) return null;
          const pts = poi.line.map((q: number[]) => [X(q[0]), Y(q[1])]);
          const L = pathLen(pts);
          const p = lerp(t, rr.at, rr.at + (rr.dur || 1.6), 0, 1, (x) => smooth(x));
          if (p <= 0) return null;
          const d = pts.map((q: number[]) => q.join(',')).join(' ');
          return <g key={i}>
            <polyline points={d} fill="none" stroke="rgba(0,0,0,0.45)" strokeWidth={14} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={`${L * p} ${L}`} />
            <polyline points={d} fill="none" stroke={rr.color || color} strokeWidth={8} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={`${L * p} ${L}`} filter="url(#glow)" />
            <polyline points={d} fill="none" stroke="#fff" strokeWidth={4} strokeLinecap="round" strokeDasharray={`${L * 0.03} ${L}`}
              strokeDashoffset={-L * Math.max(0, p - 0.03)} opacity={p < 1 ? 1 : 0} />
          </g>;
        })}
        {focus_at != null && ring.length ? <path fillRule="evenodd" fill="#02060C" opacity={0.58 * lerp(t, focus_at, focus_at + 0.8)}
          d={`M0 0 H${PW} V${PH} H0 Z M${ring.map((q) => `${q[0]} ${q[1]}`).join(' L')} Z`} /> : null}
        {volna ? routes.map((rr: any, i: number) => {
          const poi = pois.find((x: any) => x.name === rr.name);
          if (!poi || !poi.line) return null;
          const pts = poi.line.map((q: number[]) => [X(q[0]), Y(q[1])]);
          const L = pathLen(pts), d = pts.map((q: number[]) => q.join(',')).join(' ');
          const t0 = rr.at + (rr.dur || 1.6) * 0.6;
          if (t < t0) return null;
          return <g key={`vo${i}`}>{[0, 1, 2].map((m) => {
            const ph = (((t - t0) * 0.42 + m / 3) % 1);
            return <g key={m}>
              <polyline points={d} fill="none" stroke={rr.color || color} strokeWidth={16} strokeLinecap="round" strokeOpacity={0.35}
                strokeDasharray={`${L * 0.12} ${L * 2}`} strokeDashoffset={-L * ph + L * 0.12} filter="url(#glow)" />
              <polyline points={d} fill="none" stroke="#FFFFFF" strokeWidth={5} strokeLinecap="round"
                strokeDasharray={`${L * 0.05} ${L * 2}`} strokeDashoffset={-L * ph + L * 0.05} />
            </g>;
          })}</g>;
        }) : null}
        {lots_at != null ? lots.map((l: any, i: number) => {
          const p = lerp(t, lots_at + i * 0.05, lots_at + i * 0.05 + 0.35);
          if (p <= 0) return null;
          const c = (LOT_ST[l.status] || LOT_ST.available)[0];
          return <polygon key={`lot${i}`} points={l.ring.map((q: number[]) => `${X(q[0])},${Y(q[1])}`).join(' ')} fill={c} fillOpacity={0.4 * p}
            stroke="#fff" strokeWidth={2.5} strokeOpacity={0.95 * p} />;
        }) : null}
        {roads_at != null ? roads.map((r: any, i: number) => {
          const p = lerp(t, roads_at + i * 0.3, roads_at + i * 0.3 + 0.6, 0, 1, EASE_IN);
          if (p <= 0) return null;
          const ax = X(r.a[0]), ay = Y(r.a[1]), bx = X(r.b[0]), by = Y(r.b[1]);
          const mx = (ax + bx) / 2, my = (ay + by) / 2;
          const A = [mx + (ax - mx) * p, my + (ay - my) * p], B = [mx + (bx - mx) * p, my + (by - my) * p];
          const L = Math.hypot(bx - ax, by - ay) || 1, ux = (bx - ax) / L, uy = (by - ay) / L, nx = -uy * 12, ny = ux * 12;
          const head = (q: number[], dir: number) => `${q[0]},${q[1]} ${q[0] - dir * ux * 22 + nx},${q[1] - dir * uy * 22 + ny} ${q[0] - dir * ux * 22 - nx},${q[1] - dir * uy * 22 - ny}`;
          return <g key={`rd${i}`}>
            <line x1={A[0]} y1={A[1]} x2={B[0]} y2={B[1]} stroke="#fff" strokeWidth={5} />
            <polygon points={head(A, -1)} fill="#fff" /><polygon points={head(B, 1)} fill="#fff" />
          </g>;
        }) : null}
        {ring.length && lift_at != null ? <polygon points={sd} fill="#000" opacity={0.45 * lerp(t, lift_at, lift_at + 0.6)} /> : null}
        {lux && site_edges && ring.length && site_at != null && t > site_at + site_draw ? (() => {
          const dp = lerp(t, site_at + site_draw, site_at + site_draw + 0.6);
          const c = centroid(ring);
          return <g opacity={dp} stroke="#fff" strokeWidth={1.6}>{ring.map((a, i) => {
            const b = ring[(i + 1) % ring.length];
            const mx2 = (a[0] + b[0]) / 2 - c[0], my2 = (a[1] + b[1]) / 2 - c[1], ml = Math.hypot(mx2, my2) || 1;
            const ox = (mx2 / ml) * 26, oy = (my2 / ml) * 26;
            const ex = b[0] - a[0], ey = b[1] - a[1], el = Math.hypot(ex, ey) || 1, tx = (-ey / el) * 7, ty = (ex / el) * 7;
            return <g key={`dl${i}`}><line x1={a[0] + ox} y1={a[1] + oy} x2={b[0] + ox} y2={b[1] + oy} strokeDasharray={`${el * dp} ${el}`} />
              <line x1={a[0] + ox - tx} y1={a[1] + oy - ty} x2={a[0] + ox + tx} y2={a[1] + oy + ty} /><line x1={b[0] + ox - tx} y1={b[1] + oy - ty} x2={b[0] + ox + tx} y2={b[1] + oy + ty} /></g>;
          })}</g>;
        })() : null}
        {ring.length && sp > 0 ? <g>
          <polygon points={sd} fill={fill} opacity={lerp(t, (site_at || 0) + site_draw * 0.7, (site_at || 0) + site_draw + 0.4)} />
          <polygon points={sd} fill="none" stroke={color} strokeWidth={7} strokeLinejoin="round" strokeDasharray={`${sl * sp} ${sl}`} filter="url(#glow)" />
          <polygon points={sd} fill="none" stroke="#fff" strokeWidth={5} strokeLinejoin="round" strokeDasharray={`${sl * 0.05} ${sl}`}
            strokeDashoffset={-((sl * (sp < 1 ? sp : 1 + ((t - (site_at || 0) - site_draw) * 0.35) % 1)) % sl)} />
        </g> : null}
      </svg>
      {ring.length && lift_at != null && t >= lift_at ? (() => {
        const lp = lerp(t, lift_at, lift_at + 1.1, 0, 1, (x) => smooth(x));
        const hpx = (lift_m / mpu) * k * lp;
        const clip = `polygon(${ring.map((q) => `${q[0]}px ${q[1]}px`).join(', ')})`;
        return <>
          {ring.map((a, i) => {
            const b = ring[(i + 1) % ring.length];
            const len = Math.hypot(b[0] - a[0], b[1] - a[1]), ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
            return <div key={`wall${i}`} style={{position: 'absolute', left: a[0], top: a[1], width: len, height: hpx, transformOrigin: '0 0',
              transform: `rotateZ(${ang}rad) rotateX(90deg)`, background: `linear-gradient(0deg, ${color}EE, ${color}55)`, borderTop: '2px solid #fff'}} />;
          })}
          <div style={{position: 'absolute', inset: 0, transform: `translateZ(${hpx}px)`, clipPath: clip}}>
            {levels.map((L: any, i: number) => {
              const op = i === 0 ? 1 : interpolate(cam.z, [L.z - 1.4, L.z - 0.8], [0, 1], CL);
              return op > 0 ? <Img key={i} src={url(L.src)} style={{position: 'absolute', left: X(L.u0), top: Y(L.v0), width: L.du * k, height: L.dv * k, opacity: op}} /> : null;
            })}
            <div style={{position: 'absolute', inset: 0, background: `${color}33`}} />
          </div>
          <svg width={PW} height={PH} style={{position: 'absolute', inset: 0, overflow: 'visible', transform: `translateZ(${hpx + 0.5}px)`}}>
            <polygon points={sd} fill="none" stroke={color} strokeWidth={6} filter="url(#glow)" />
          </svg>
        </>;
      })() : null}
      {osm3d_at != null && vector && vector.buildings ? vector.buildings.filter((b: any) => (b.levels || 0) >= osm3d_min).slice(0, 160).map((bd: any, i: number) => { // OSM footprints extruded
        if (t < osm3d_at + (i % 20) * 0.04) return null;
        const rp = bd.pts.map((q: number[]) => [X(q[0]), Y(q[1])]);
        const pr = smooth(Math.min(1, (t - osm3d_at - (i % 20) * 0.04) / 0.9));
        const hpx = (((bd.levels || 3) * 3.3) / mpu) * k * pr;
        return prism(rp.length > 2 && rp[0][0] === rp[rp.length - 1][0] && rp[0][1] === rp[rp.length - 1][1] ? rp.slice(0, -1) : rp, 0, Math.max(1, hpx),
          `linear-gradient(0deg, ${osm3d_color}, ${osm3d_color}CC)`, <div style={{position: 'absolute', inset: 0, background: '#FFFFFF'}} />, `ob${i}`);
      }) : null}
      {lot_holo && lot_holo.ring ? (() => { // LOT HOLOGRAM (đất nền): outline draws, ghost layers rise like a hologram, a scan line crosses it,
        // NGANG / DÀI measuring arrows with pills lying on the ground, the area counts up, the frontage road is painted with its name along it
        const LH = lot_holo, bts: number[][] = LH.beats || [[LH.at ?? 0, LH.until ?? 1e9]];
        const bt = bts.find((b) => t >= b[0] - 0.05 && t <= b[1] + 0.5);
        if (!bt) return null;
        const [a0, a1] = bt, fo = 1 - lerp(t, a1, a1 + 0.45);
        const hc = LH.color || '#5FE6FF', dc = LH.dim_color || '#FFE9C2', rc = LH.road_color || '#FFD23F', m2px = k / mpu;
        const rp: number[][] = LH.ring.map((q: number[]) => [X(q[0]), Y(q[1])]);
        const cp = centroid(rp), L = pathLen([...rp, rp[0]]), pts = rp.map((q) => q.join(',')).join(' ');
        const draw = lerp(t, a0 + 0.1, a0 + 0.8, 0, 1, (x) => smooth(x)), rise = lerp(t, a0 + 0.6, a0 + 1.4, 0, 1, (x) => smooth(x));
        const Hh = (LH.height_m ?? 3.2) * m2px * rise * (1 + 0.06 * Math.sin(t * 2.4)), nL = LH.layers ?? 5;
        const ref = LH.rot_ref ?? cam.rot;
        const readable = (deg: number) => { const sc = ((deg + ref) % 360 + 540) % 360 - 180; return sc > 90 || sc <= -90 ? deg + 180 : deg; };
        const fs = Math.max(30, Math.min(64, 1.9 * m2px));
        const pill = (x: number, y: number, ang: number, txt: string, col: string, op: number, key: string, big = 1) => {
          const w = fs * big * (0.62 * txt.length + 1.4), h = fs * big * 1.55;
          return <g key={key} transform={`translate(${x},${y}) rotate(${readable(ang)})`} opacity={op}>
            <rect x={-w / 2} y={-h / 2} width={w} height={h} rx={h / 2} fill="rgba(10,12,18,0.86)" stroke={col} strokeWidth={Math.max(2, fs * 0.08)} />
            <text x={0} y={fs * big * 0.06} textAnchor="middle" dominantBaseline="middle" fontFamily="BVP, sans-serif" fontWeight={800} fontSize={fs * big} fill="#fff">{txt}</text>
          </g>;
        };
        const dim = (a: number[], b: number[], txt: string, col: string, delay: number, key: string) => { // double arrow 2.6 m outside the edge
          const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, ox = mx - cp[0], oy = my - cp[1], ol = Math.hypot(ox, oy) || 1;
          const off = 2.6 * m2px, nx = (ox / ol) * off, ny = (oy / ol) * off;
          const dp = lerp(t, a0 + delay, a0 + delay + 0.6, 0, 1, (x) => smooth(x)), lp = lerp(t, a0 + delay + 0.4, a0 + delay + 0.8);
          const A = [a[0] + nx, a[1] + ny], B = [b[0] + nx, b[1] + ny], M = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2];
          const ex = (B[0] - A[0]) / 2 * dp, ey = (B[1] - A[1]) / 2 * dp, el = Math.hypot(ex, ey) || 1, ux = ex / el, uy = ey / el, ah = fs * 0.55;
          const head = (P: number[], sx: number, sy: number) => `${P[0]},${P[1]} ${P[0] - sx * ah * 1.4 - sy * ah * 0.7},${P[1] - sy * ah * 1.4 + sx * ah * 0.7} ${P[0] - sx * ah * 1.4 + sy * ah * 0.7},${P[1] - sy * ah * 1.4 - sx * ah * 0.7}`;
          const P1 = [M[0] + ex, M[1] + ey], P0 = [M[0] - ex, M[1] - ey];
          const ang = Math.atan2(B[1] - A[1], B[0] - A[0]) * 180 / Math.PI;
          return <g key={key} opacity={fo}>
            <line x1={a[0]} y1={a[1]} x2={A[0] + nx * 0.35} y2={A[1] + ny * 0.35} stroke="#fff" strokeOpacity={0.7 * dp} strokeWidth={Math.max(1.5, fs * 0.06)} />
            <line x1={b[0]} y1={b[1]} x2={B[0] + nx * 0.35} y2={B[1] + ny * 0.35} stroke="#fff" strokeOpacity={0.7 * dp} strokeWidth={Math.max(1.5, fs * 0.06)} />
            {dp > 0 ? <><line x1={P0[0]} y1={P0[1]} x2={P1[0]} y2={P1[1]} stroke={col} strokeWidth={Math.max(3, fs * 0.16)} strokeLinecap="round" filter="url(#glow)" />
              <polygon points={head(P1, ux, uy)} fill={col} /><polygon points={head(P0, -ux, -uy)} fill={col} /></> : null}
            {pill(M[0] + nx * 0.95, M[1] + ny * 0.95, ang, txt, col, lp, `${key}p`)}
          </g>;
        };
        const road = LH.road && LH.road.pts ? LH.road.pts.map((q: number[]) => [X(q[0]), Y(q[1])]) : null;
        const rdp = lerp(t, a0 + 0.2, a0 + 1.0, 0, 1, (x) => smooth(x)), rL = road ? pathLen(road) : 0;
        const sc = lerp(t, a0 + 0.9, a0 + 2.0), scan = [[rp[0][0] + (rp[3][0] - rp[0][0]) * sc, rp[0][1] + (rp[3][1] - rp[0][1]) * sc], [rp[1][0] + (rp[2][0] - rp[1][0]) * sc, rp[1][1] + (rp[2][1] - rp[1][1]) * sc]];
        const area = (LH.w || 0) * (LH.d || 0), cnt = lerp(t, a0 + 1.0, a0 + 1.9, 0, 1, (x) => smooth(x));
        return <React.Fragment key="lotholo">
          <svg width={PW} height={PH} style={{position: 'absolute', inset: 0, overflow: 'visible', transform: 'translateZ(0.5px)'}}>
            {road ? <g opacity={fo}>
              <polyline points={road.map((q: number[]) => q.join(',')).join(' ')} fill="none" stroke={rc} strokeOpacity={0.22} strokeWidth={(LH.road.width_m ?? 3.5) * m2px * 1.8} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={`${rL * rdp} ${rL}`} filter="url(#glow)" />
              <polyline points={road.map((q: number[]) => q.join(',')).join(' ')} fill="none" stroke={rc} strokeWidth={(LH.road.width_m ?? 3.5) * m2px} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={`${rL * rdp} ${rL}`} />
              {LH.road.name && LH.road.label_at ? pill(X(LH.road.label_at[0]), Y(LH.road.label_at[1]), LH.road.ang ?? 0, String(LH.road.name).toUpperCase(), rc, lerp(t, a0 + 0.9, a0 + 1.3), 'lhroad', 0.95) : null}
            </g> : null}
            <polygon points={pts} fill={hc} fillOpacity={0.14 * draw * fo} />
            <polygon points={pts} fill="none" stroke={hc} strokeWidth={Math.max(3, fs * 0.2)} strokeLinejoin="round" strokeDasharray={`${L * draw} ${L}`} filter="url(#glow)" opacity={fo} />
            {sc > 0 && sc < 1 ? <line x1={scan[0][0]} y1={scan[0][1]} x2={scan[1][0]} y2={scan[1][1]} stroke="#FFFFFF" strokeWidth={Math.max(3, fs * 0.14)} opacity={Math.sin(Math.PI * sc) * fo} filter="url(#glow)" /> : null}
            {rp.map((q, i) => <circle key={`lc${i}`} cx={q[0]} cy={q[1]} r={Math.max(4, fs * 0.22) * (1 + 0.15 * Math.sin(t * 4 + i))} fill={dc} opacity={draw * fo} />)}
            {LH.w ? dim(rp[2], rp[3], `NGANG ${fmt(LH.w)}m`, hc, 0.9, 'lhw') : null /* on the back edge, parallel to the frontage: the pill never sits on the road */}
            {LH.d ? dim(rp[1], rp[2], `DÀI ${fmt(LH.d)}m`, dc, 1.2, 'lhd') : null}
            {area ? <g transform={`translate(${cp[0]},${cp[1]}) rotate(${-ref})`} opacity={lerp(t, a0 + 0.9, a0 + 1.3) * fo}>
              <rect x={-fs * 3.4} y={-fs * 1.25} width={fs * 6.8} height={fs * 2.5} rx={fs * 0.45} fill="rgba(10,12,18,0.82)" stroke="rgba(255,255,255,0.25)" strokeWidth={2} />
              <text x={0} y={-fs * 0.5} textAnchor="middle" dominantBaseline="middle" fontFamily="BVP, sans-serif" fontWeight={700} fontSize={fs * 0.5} fill="rgba(255,255,255,0.8)" letterSpacing="0.08em">TỔNG DIỆN TÍCH</text>
              <text x={0} y={fs * 0.45} textAnchor="middle" dominantBaseline="middle" fontFamily="BVP, sans-serif" fontWeight={800} fontSize={fs * 1.05} fill="#fff">{fmt(area * cnt, 0)} m²</text>
            </g> : null}
          </svg>
          {Hh > 0.5 ? [...Array(nL)].map((_, j) => <div key={`lhl${j}`} style={{position: 'absolute', inset: 0, transform: `translateZ(${Hh * (j + 1) / nL}px)`, opacity: fo * (1 - (j + 1) / (nL + 1.5))}}>
            <svg width={PW} height={PH} style={{position: 'absolute', inset: 0, overflow: 'visible'}}>
              <polygon points={pts} fill={hc} fillOpacity={0.05} stroke={hc} strokeWidth={Math.max(2, fs * 0.12)} strokeLinejoin="round" />
            </svg>
          </div>) : null}
        </React.Fragment>;
      })() : null}
      {houses.map((hs: any, i: number) => { // houses rise (or drop from the sky) on lots: {lot | ring, floors, fh, at, drop, inset}
        const lot = hs.lot != null ? lots.find((l: any) => String(l.label) === String(hs.lot)) : null;
        const rr0 = hs.ring || (lot && lot.ring);
        if (!rr0 || t < hs.at) return null;
        const c0 = centroid(rr0), ins = hs.inset ?? 0.12;
        const rpx = rr0.map((q: number[]) => [X(c0[0] + (q[0] - c0[0]) * (1 - ins)), Y(c0[1] + (q[1] - c0[1]) * (1 - ins))]);
        if (hs.hero) { // the hero house: floors land one by one and their windows light up, glowing edges, roof terrace,
          // a light beam + ground pulses once it stands, the plot's width × depth on the ground, a floor counter on the roof
          const n = hs.floors || 4, fpx = ((hs.fh || 3.6) / mpu) * k, gap = hs.floor_step ?? 0.3, warm = RT.road;
          const rise = (j: number) => smooth(Math.min(1, Math.max(0, (t - hs.at - j * gap) / 0.42)));
          let H = 0;
          for (let j = 0; j < n; j++) H += fpx * rise(j);
          const lit = (j: number) => lerp(t, hs.at + j * gap + 0.3, hs.at + j * gap + 0.75);
          const until = hs.fx_until ?? 1e9, fxo = 1 - lerp(t, until, until + 0.5), done = hs.at + (n - 1) * gap + 0.42;
          const cp = centroid(rpx), m2px = k / mpu;
          const walls = rpx.map((a: number[], e: number) => {
            const b = rpx[(e + 1) % rpx.length];
            const len = Math.hypot(b[0] - a[0], b[1] - a[1]), ang = Math.atan2(b[1] - a[1], b[0] - a[0]), front = e === 0;
            const mull = Math.max(10, front ? len / 3 : 1.6 * m2px);
            return <div key={`hw${i}_${e}`} style={{position: 'absolute', left: a[0], top: a[1], width: len, height: Math.max(1, H), transformOrigin: '0 0', overflow: 'hidden',
              transform: `rotateZ(${ang}rad) rotateX(90deg)`, background: front ? '#F4F0E8' : '#E4DED2', borderLeft: `3px solid ${warm}`, borderBottom: `3px solid ${warm}`}}>
              {[...Array(n)].map((_, j) => <div key={j} style={{position: 'absolute', left: 0, right: 0, top: j * fpx, height: fpx}}>
                <div style={{position: 'absolute', left: front ? '7%' : '9%', right: front ? '7%' : '9%', top: fpx * 0.14, bottom: fpx * 0.17, background: '#1B2431', overflow: 'hidden'}}>
                  <div style={{position: 'absolute', inset: 0, opacity: lit(j), background: `linear-gradient(0deg, #FFE9C2 0%, #FFC27A 55%, ${warm} 130%)`}} />
                  <div style={{position: 'absolute', inset: 0, backgroundImage: `repeating-linear-gradient(90deg, rgba(255,255,255,0.7) 0 2px, transparent 2px ${mull}px)`}} />
                </div>
                {front && j > 0 ? <div style={{position: 'absolute', left: '4%', right: '4%', top: fpx * 0.1, height: Math.max(2, fpx * 0.05), background: '#FFFFFF', opacity: 0.9}} /> : null}
              </div>)}
            </div>;
          });
          const inner = rpx.map((q: number[]) => [cp[0] + (q[0] - cp[0]) * 0.62, cp[1] + (q[1] - cp[1]) * 0.62]);
          const kf = [...Array(n)].filter((_, j) => rise(j) > 0.5).length;
          const chipU = hs.chip_until ?? until, co = lerp(t, hs.at + 0.1, hs.at + 0.4) * (1 - lerp(t, chipU, chipU + 0.4));
          const bo = lerp(t, done, done + 0.5) * fxo, bw = Math.hypot(rpx[1][0] - rpx[0][0], rpx[1][1] - rpx[0][1]) * 1.1;
          const dimU = hs.dims_until ?? until;
          const dp = lerp(t, done + 0.15, done + 0.75, 0, 1, (x) => smooth(x)) * (1 - lerp(t, dimU, dimU + 0.4));
          const dim = (a: number[], b: number[], txt: string, key: string) => { // a dimension line 2.5 m outside an edge
            const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, ox = mx - cp[0], oy = my - cp[1], ol = Math.hypot(ox, oy) || 1, off = 2.5 * m2px;
            const sx = (ox / ol) * off, sy = (oy / ol) * off, A = [a[0] + sx, a[1] + sy], B = [a[0] + sx + (b[0] - a[0]) * dp, a[1] + sy + (b[1] - a[1]) * dp];
            return <React.Fragment key={key}>
              <svg width={PW} height={PH} style={{position: 'absolute', inset: 0, overflow: 'visible', transform: 'translateZ(0.6px)'}}>
                <line x1={A[0]} y1={A[1]} x2={B[0]} y2={B[1]} stroke={warm} strokeWidth={5} strokeLinecap="round" />
                <line x1={a[0]} y1={a[1]} x2={A[0] + sx * 0.3} y2={A[1] + sy * 0.3} stroke="#fff" strokeWidth={2.5} opacity={dp} />
                <line x1={b[0]} y1={b[1]} x2={b[0] + sx * 1.3} y2={b[1] + sy * 1.3} stroke="#fff" strokeWidth={2.5} opacity={dp > 0.98 ? 1 : 0} />
              </svg>
              {label(mx + sx * 1.6, my + sy * 1.6, lerp(t, done + 0.5, done + 0.9) * (1 - lerp(t, dimU, dimU + 0.4)), <div style={{padding: '6px 18px', borderRadius: 10, background: 'rgba(8,10,16,0.82)',
                border: `2px solid ${warm}`, color: '#fff', fontFamily: SANS, fontWeight: 800, fontSize: 34, whiteSpace: 'nowrap'}}>{txt}</div>, `${key}l`)}
            </React.Fragment>;
          };
          return <React.Fragment key={`hs${i}`}>
            {[0, 1, 2].map((m) => { // pulses on the ground
              const tt = t - done - m * 0.55;
              if (tt < 0 || fxo <= 0) return null;
              const ph = (tt % 1.65) / 1.65, r = (hs.pulse_m ?? 15) * m2px * (0.35 + ph);
              return <div key={`hp${m}`} style={{position: 'absolute', left: cp[0] - r, top: cp[1] - r, width: 2 * r, height: 2 * r, borderRadius: '50%', transform: 'translateZ(0.5px)',
                border: `4px solid ${warm}`, boxShadow: `0 0 22px ${warm}, inset 0 0 22px ${warm}55`, opacity: (1 - ph) * 0.85 * fxo}} />;
            })}
            {hs.dims && dp > 0 ? <>{dim(rpx[0], rpx[1], `${fmt(hs.dims[0])} m`, `dw${i}`)}{dim(rpx[1], rpx[2], `${fmt(hs.dims[1])} m`, `dd${i}`)}</> : null}
            {walls}
            <div style={{position: 'absolute', inset: 0, transform: `translateZ(${Math.max(1, H)}px)`}}>
              <svg width={PW} height={PH} style={{position: 'absolute', inset: 0, overflow: 'visible'}}>
                <polygon points={rpx.map((q: number[]) => q.join(',')).join(' ')} fill="#ECE5D8" stroke={warm} strokeWidth={4} strokeLinejoin="round" />
                <polygon points={inner.map((q: number[]) => q.join(',')).join(' ')} fill="#6F9B58" opacity={0.85 * rise(n - 1)} />
              </svg>
            </div>
            {bo > 0 ? [1, 0.38].map((wf, m) => <div key={`hb${m}`} style={{position: 'absolute', left: cp[0], top: cp[1], width: bw * wf, height: H * 1.6 + 30 * m2px, transformOrigin: '0 0',
              transform: `translateZ(${H}px) rotateZ(${-cam.rot}deg) translateX(${(-bw * wf) / 2}px) rotateX(90deg)`, opacity: bo * (m ? 0.9 : 0.55) * (0.85 + 0.15 * Math.sin(t * 6)),
              background: `linear-gradient(180deg, ${m ? '#FFF1DC' : warm} 0%, ${warm}66 35%, ${warm}00 100%)`}} />) : null}
            {co > 0 ? <div style={{position: 'absolute', left: cp[0], top: cp[1], transformOrigin: '50% 100%', opacity: co,
              transform: `translateZ(${H + 10}px) translate(-50%, -100%) ${counter} translateZ(60px) translateY(-14px)`}}>
              <div style={{display: 'flex', alignItems: 'baseline', gap: 12, padding: '8px 26px 10px', borderRadius: 16, whiteSpace: 'nowrap',
                background: `linear-gradient(180deg, ${RT.rib[0]}, ${RT.rib[1]})`, border: `2px solid ${warm}`, boxShadow: `0 0 24px ${RT.ribGlow}`}}>
                <span style={{fontFamily: SANS, fontWeight: 800, fontSize: 70, lineHeight: 1, color: RT.digit}}>{kf}</span>
                <span style={{fontFamily: SANS, fontWeight: 800, fontSize: 34, color: '#fff', letterSpacing: '0.06em'}}>TẦNG</span>
              </div>
            </div> : null}
          </React.Fragment>;
        }
        const fullH = ((hs.floors || 3) * (hs.fh || 3.4) / mpu) * k;
        let z0 = 0, hh = fullH;
        if (hs.drop) {
          const dp = spring({frame: frame - hs.at * fps, fps, config: {damping: 9, stiffness: 90, mass: 1.1}});
          z0 = (1 - dp) * fullH * 6;
        } else {
          hh = fullH * smooth(Math.min(1, (t - hs.at) / 1.2));
        }
        const wall = `repeating-linear-gradient(180deg, rgba(244,241,234,0.97) 0 ${fullH / (hs.floors || 3) * 0.3}px, rgba(70,95,130,0.92) ${fullH / (hs.floors || 3) * 0.3}px ${fullH / (hs.floors || 3) * 0.85}px, rgba(244,241,234,0.97) ${fullH / (hs.floors || 3) * 0.85}px ${fullH / (hs.floors || 3)}px)`;
        return prism(rpx, z0, Math.max(1, hh), wall, <div style={{position: 'absolute', inset: 0, background: '#E9E4D8'}} />, `hs${i}`);
      })}
      {lots_at != null ? lots.map((l: any, i: number) => {
        const p = lerp(t, lots_at + i * 0.05 + 0.15, lots_at + i * 0.05 + 0.45);
        const pts = l.ring.map((q: number[]) => [X(q[0]), Y(q[1])]);
        const c = centroid(pts);
        const wpx = Math.hypot(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]);
        return p > 0 && wpx > 26 ? <div key={`ll${i}`} style={{position: 'absolute', left: c[0], top: c[1], transform: `translate(-50%,-50%) ${counter}`, opacity: p,
          fontFamily: SANS, fontWeight: 800, fontSize: Math.min(30, wpx * 0.55), color: '#fff', textShadow: '0 2px 6px #000'}}>{l.label}</div> : null;
      }) : null}
      {roads_at != null ? roads.map((r: any, i: number) => {
        const p = lerp(t, roads_at + i * 0.3 + 0.4, roads_at + i * 0.3 + 0.8);
        return p > 0 ? <div key={`rl${i}`} style={{position: 'absolute', left: (X(r.a[0]) + X(r.b[0])) / 2, top: (Y(r.a[1]) + Y(r.b[1])) / 2,
          transform: `translate(-50%,-50%) ${counter} scale(${0.7 + 0.3 * p})`, opacity: p, whiteSpace: 'nowrap',
          ...(lux ? {...LUX.cap, fontSize: 20, color: '#fff', textShadow: LUX.shadow}
            : {padding: '8px 18px', borderRadius: 99, background: '#fff', color: '#111', fontFamily: SANS, fontWeight: 800, fontSize: 28, boxShadow: '0 6px 20px rgba(0,0,0,0.4)'})}}>{lux ? r.label : `↔ ${r.label}`}</div> : null;
      }) : null}
      {site_edges && ring.length && site_at != null ? (() => {
        const p = lerp(t, site_at + site_draw, site_at + site_draw + 0.5);
        if (p <= 0) return null;
        const c = centroid(ring);
        const narrow = Math.min(...ring.map((q, i) => Math.hypot(ring[(i + 1) % ring.length][0] - q[0], ring[(i + 1) % ring.length][1] - q[1]))) < 240; // thin plot: area label above it
        const lift = lift_at != null ? (lift_m / mpu) * k * lerp(t, lift_at, lift_at + 1.1, 0, 1, (x) => smooth(x)) : 0;
        return <>
          {ring.map((a, i) => {
            const b = ring[(i + 1) % ring.length], m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
            const dx = m[0] - c[0], dy = m[1] - c[1], dl = Math.hypot(dx, dy) || 1;
            const e = (site.edges_m || [])[i];
            return e ? <div key={`ed${i}`} style={{position: 'absolute', left: m[0] + (dx / dl) * 58, top: m[1] + (dy / dl) * 58,
              transform: `translateZ(${lift}px) translate(-50%,-50%) ${counter}`, opacity: p, whiteSpace: 'nowrap',
              ...(lux ? {...LUX.num, fontSize: 38, color: '#fff', textShadow: LUX.shadow}
                : {padding: '4px 12px', borderRadius: 10, background: 'rgba(10,14,24,0.85)', border: `2px solid ${color}`, color: '#fff', fontFamily: SANS, fontWeight: 800, fontSize: 26})}}>{fmt(e)} m</div> : null;
          })}
          {site.area_m2 ? <div style={{position: 'absolute', left: c[0], top: narrow ? Math.min(...ring.map((q) => q[1])) - 120 : c[1],
            transform: `translateZ(${lift + 1}px) translate(-50%,-50%) ${counter}`, opacity: p,
            textAlign: 'center', fontFamily: SANS, color: '#fff', textShadow: '0 2px 10px #000'}}>
            <div style={lux ? {...LUX.num, fontSize: 64, textShadow: LUX.shadow} : {fontWeight: 800, fontSize: 44}}>{fmt(site.area_m2, 0)} m²</div>
            {site.facing ? <div style={lux ? {...LUX.cap, fontSize: 20, color, textShadow: LUX.shadow} : {fontWeight: 700, fontSize: 24, color}}>Hướng {site.facing}</div> : null}
          </div> : null}
        </>;
      })() : null}
      {rings.map((r: any, i: number) => {
        const p = rings_at == null ? 0 : lerp(t, rings_at + i * 0.25 + 0.4, rings_at + i * 0.25 + 0.8);
        return p > 0 ? label(X(site.u), Y(site.v) - r.r * k, p, <div style={lux ? {...LUX.num, fontSize: 34, color: '#fff', textShadow: LUX.shadow}
          : {padding: '6px 16px', borderRadius: 99, background: '#fff', color: '#111', fontFamily: SANS, fontWeight: 800, fontSize: 26}}>{fmt(r.km, 0)} km</div>, `rl${i}`) : null;
      })}
      {routes.map((rr: any, i: number) => {
        const poi = pois.find((x: any) => x.name === rr.name);
        if (!poi) return null;
        const cat = (r: any) => r.card_at ?? (r.at + (r.dur || 1.6) - 0.1);
        const p0 = spring({frame: frame - cat(rr) * fps, fps, config: {damping: 12, stiffness: 160, mass: 0.6}});
        const nx = pin_focus && agency ? routes[i + 1] : null;
        const q = nx ? lerp(t, cat(nx) - 0.25, cat(nx) + 0.05) : 0;
        const fq = follow ? lerp(t, follow.from, follow.from + 0.4) : 0;
        const p = p0 * (1 - q) * (1 - fq);
        if (fq >= 1) return null;
        if (q > 0.98) return chip(X(poi.u), Y(poi.v), 1 - fq, poi.label ?? poi.name, `pc${i}`);
        return p > 0.01 ? <React.Fragment key={`prf${i}`}>{q > 0 ? chip(X(poi.u), Y(poi.v), q, poi.label ?? poi.name, `pc${i}`) : null}{label(X(poi.u), Y(poi.v), p, card(lux ? (poi.label ?? poi.name) : `${poi.icon || '📍'} ${poi.label ?? poi.name}`, poi.km ? `${fmt(poi.km)} km · ~${poi.min} phút` : `${fmt(poi.km_air)} km`, false, rr.icon || poi.glyph,
          (pin_style === 'glass' || pin_style === 'photo') ? poi.kicker : (poi.km ? `~${poi.min} phút · ${fmt(poi.km)} km` : undefined), poi.photo,
          poi.km ? `~${poi.min} phút · ${fmt(poi.km)} km` : undefined), `pr${i}`, rr.dx || 0, rr.dy || 0)}</React.Fragment> : null;
      })}
      {pins_at != null ? pois.filter((x: any) => !routes.find((r: any) => r.name === x.name) && (!pins_only || pins_only.includes(x.name))).map((poi: any, i: number) => {
        const p = spring({frame: frame - (pins_at + i * 0.2) * fps, fps, config: {damping: 12, stiffness: 160, mass: 0.6}})
          * (pins_until != null ? 1 - lerp(t, pins_until, pins_until + 0.35) : 1);
        return p > 0.01 ? label(X(poi.u), Y(poi.v), p, card(lux ? (poi.label ?? poi.name) : `${poi.icon || '📍'} ${poi.label ?? poi.name}`, poi.kicker || `cách ${fmt(poi.km_air)} km`, false, poi.glyph,
          (pin_style === 'glass' || pin_style === 'photo') ? poi.kicker : (poi.kicker || `cách ${fmt(poi.km_air)} km`), poi.photo, poi.meta || `cách ${fmt(poi.km_air)} km`), `pp${i}`, poi.dx || 0, poi.dy || 0) : null;
      }) : null}
      {site_label && site_at != null ? (() => {
        const p = spring({frame: frame - (site_at + site_draw * 0.6) * fps, fps, config: {damping: 12, stiffness: 140, mass: 0.7}});
        const top = ring.length ? Math.min(...ring.map((q) => q[1])) : Y(site.v);
        const q = site_label_until != null ? lerp(t, site_label_until, site_label_until + 0.35) : 0; // hands the stage to the route cards, keeps a chip
        if (q > 0.98) return chip(X(site.u), top - 10, 1, site_label, 'sitec');
        return p > 0.01 ? <React.Fragment key="sitef">{q > 0 ? chip(X(site.u), top - 10, q, site_label, 'sitec') : null}
          {label(X(site.u), top - 10, p * (1 - q), card(site_label, site_sub, true, 'home', pin_style === 'glass' ? 'Dự án' : site_sub, site.photo, site_sub), 'site')}</React.Fragment> : null;
      })() : null}
      {sun && sun.at != null && sun.label ? (() => {
        const lp = lerp(t, sun.at + 1.3, sun.at + 1.8) * (sun.until != null ? 1 - lerp(t, sun.until, sun.until + 0.4) : 1);
        if (lp <= 0) return null;
        const R = (sun.r || 1.6e-6) * k, fb = sun.facing || 0;
        const q = [X(site.u) + Math.sin((fb * Math.PI) / 180) * R * 1.05, Y(site.v) - Math.cos((fb * Math.PI) / 180) * R * 1.05];
        const plate = <div style={{padding: '12px 30px 14px', borderRadius: 16, textAlign: 'center', whiteSpace: 'nowrap',
          background: `linear-gradient(180deg, ${RT.plaque[0]} 0%, ${RT.plaque[2]} 100%)`, border: `2px solid ${RT.plaqueEdge}`, boxShadow: '0 12px 30px rgba(0,0,0,0.55)'}}>
          <div style={{fontFamily: SANS, fontWeight: 800, fontSize: 44, color: '#FFF6E6', letterSpacing: '0.02em'}}>{sun.label}</div>
          {sun.sub ? <div style={{fontFamily: SANS, fontWeight: 600, fontSize: 28, color: '#FFE2B8'}}>{sun.sub}</div> : null}
        </div>;
        if (sun.lift_m) { // above the house roof (takes the floor counter's place) instead of on the compass edge, where it hid the house
          return <div key="sunl" style={{position: 'absolute', left: X(site.u), top: Y(site.v), transformOrigin: '50% 100%', opacity: Math.min(1, lp * 1.5),
            transform: `translateZ(${(sun.lift_m / mpu) * k}px) translate(-50%, -100%) ${counter} translateZ(60px) translateY(${-14 + (1 - lp) * 30}px) scale(${0.6 + 0.4 * lp})`}}>{plate}</div>;
        }
        return label(q[0], q[1], lp, plate, 'sunl');
      })() : null}
      {iso_at != null && iso_labels && iso.length ? iso.map((band: any, j: number) => {
        const lp = lerp(t, iso_at + j * 0.45 + 0.5, iso_at + j * 0.45 + 0.9);
        if (lp <= 0 || !band.polys || !band.polys[0]) return null;
        const side = j % 3; // 0: left edge, 1: right edge, 2: top — labels of nested bands never stack
        const score = (q: number[]) => (side === 0 ? X(q[0]) : side === 1 ? -X(q[0]) : Y(q[1]));
        const top = band.polys[0].reduce((m: number[], q: number[]) => (score(q) < score(m) ? q : m), band.polys[0][0]);
        const c = RT.iso[j % 4];
        return label(X(top[0]), Y(top[1]), lp, <div style={{padding: '8px 22px', borderRadius: 99, whiteSpace: 'nowrap', background: 'rgba(8,14,28,0.85)',
          border: `3px solid ${c}`, color: '#fff', fontFamily: SANS, fontWeight: 800, fontSize: 36, boxShadow: `0 0 18px ${c}88`}}>🚗 {fmt(band.min, 0)} PHÚT</div>, `isl${j}`);
      }) : null}
      {pin_groups.map((g: any, gi: number) => (g.names || []).map((n: string) => pois.find((x: any) => x.name === n)).filter(Boolean).map((poi: any, i: number, arr: any[]) => {
        const t0 = g.at + i * (g.step ?? 0.18);
        const p = spring({frame: frame - t0 * fps, fps, config: {damping: 12, stiffness: 160, mass: 0.6}})
          * (g.until != null ? 1 - lerp(t, g.until, g.until + 0.35) : 1);
        if (p <= 0.01) return null;
        const nm = poi.label ?? poi.name, meta = poi.km ? `~${poi.min} phút · ${fmt(poi.km)} km` : `cách ${fmt(poi.km_air)} km`;
        const big = g.photo && poi.photo ? <PhotoPin photo={poi.photo} name={nm} kicker={poi.kicker} meta={meta} t={t} w={260} h={178} />
          : <IconPin name={nm} kicker={poi.kicker} icon={poi.glyph} />;
        if (g.focus && i < arr.length - 1) { // focus: only the newest card is big, the earlier ones shrink to a name chip on their dot
          const ts = t0 + (g.step ?? 0.18), q = lerp(t, ts - 0.05, ts + 0.3, 0, 1, (x) => smooth(x));
          if ((g.no_chip || []).includes(poi.name)) return q < 0.999 ? label(X(poi.u), Y(poi.v), p * (1 - q), big, `pg${gi}_${i}`, poi.dx || 0, poi.dy || 0) : null;
          if (q >= 0.999) return chip(X(poi.u), Y(poi.v), p, nm, `pgc${gi}_${i}`);
          return <React.Fragment key={`pgf${gi}_${i}`}>{q > 0 ? chip(X(poi.u), Y(poi.v), q * p, nm, `pgc${gi}_${i}`) : null}
            {label(X(poi.u), Y(poi.v), p * (1 - q), big, `pg${gi}_${i}`, poi.dx || 0, poi.dy || 0)}</React.Fragment>;
        }
        return label(X(poi.u), Y(poi.v), p, big, `pg${gi}_${i}`, poi.dx || 0, poi.dy || 0);
      }))}
      {radar_at != null && radar_r ? (() => { // the sweeping beam + label of the scan ring
        const rp = lerp(t, radar_at, radar_at + 1.1, 0, 1, (x) => smooth(x));
        const rq = radar_until != null ? 1 - lerp(t, radar_until, radar_until + 0.5) : 1;
        if (rp <= 0 || rq <= 0) return null;
        const R = radar_r * k * rp, cx = X(site.u), cy = Y(site.v);
        const ang = ((t - radar_at) * 150) % 360;
        const rc = RT.road, a = (x: number) => rc + Math.round(x * 255).toString(16).padStart(2, '0');
        return <>
          <div style={{position: 'absolute', left: cx - R, top: cy - R, width: 2 * R, height: 2 * R, borderRadius: '50%', overflow: 'hidden', transform: 'translateZ(1px)', opacity: rq,
            background: `conic-gradient(from ${ang - 90}deg, transparent 0deg, ${a(0.03)} 20deg, ${a(0.2)} 66deg, ${a(0.6)} 89.4deg, transparent 90deg)`}}>
            <div style={{position: 'absolute', inset: 0, backgroundImage: `linear-gradient(${a(0.13)} 1.5px, transparent 1.5px), linear-gradient(90deg, ${a(0.13)} 1.5px, transparent 1.5px)`,
              backgroundSize: '46px 46px'}} />
          </div>
          {radar_label && !radar_top ? label(cx, cy + R, lerp(t, radar_at + 0.6, radar_at + 1.0) * rq, <div style={{padding: '8px 22px', borderRadius: 99, whiteSpace: 'nowrap',
            background: `linear-gradient(180deg, ${RT.rib[0]}, ${RT.rib[1]})`, border: `2px solid ${rc}`, color: '#fff', fontFamily: SANS, fontWeight: 800, fontSize: 32, letterSpacing: '0.06em',
            boxShadow: `0 0 20px ${RT.ribGlow}`}}>{radar_label}</div>, 'radl') : null}
        </>;
      })() : null}
      {glow_roads_at != null ? glow_roads.map((gr: any, i: number) => { // road name plates
        const lp = lerp(t, glow_roads_at + i * glow_step + 0.5, glow_roads_at + i * glow_step + 0.9);
        const lq = glow_labels_until != null ? 1 - lerp(t, glow_labels_until, glow_labels_until + 0.35) : 1;
        if (lp * lq <= 0.01 || !gr.label_at || !gr.name || !glow_labels) return null;
        return <div key={`grl${i}`} style={{position: 'absolute', left: X(gr.label_at[0]), top: Y(gr.label_at[1]), opacity: lp * lq,
          transform: `translate(-50%,-50%) ${counter} scale(${(0.7 + 0.3 * lp) * pin_scale * (gr.scale || 1)})`, whiteSpace: 'nowrap', padding: '8px 22px', borderRadius: 10,
          background: `linear-gradient(180deg, ${RT.rib[0]} 0%, ${RT.rib[1]} 100%)`, border: `2px solid ${RT.ribEdge}`, color: '#fff', fontFamily: SANS, fontWeight: 800, fontSize: 30,
          letterSpacing: '0.04em', textTransform: 'uppercase', boxShadow: '0 8px 18px rgba(0,0,0,0.5)', fontSize: 38}}>{gr.name}</div>;
      }) : null}
      {radar_at != null && radar_r && radar_pins ? (() => {
        // an amenity appears the moment the beam's leading edge passes over it (estate_auto mirrors this time for the SFX);
        // a card that would sit on an earlier card has its moment (1 s), then shrinks to a name chip so the radar stays readable
        const cx = X(site.u), cy = Y(site.v), th = cam.rot * Math.PI / 180, ct = Math.cos(cam.tilt * Math.PI / 180);
        const items = pois.filter((x: any) => radar_pins.includes(x.name)).map((poi: any) => {
          const px = X(poi.u), py = Y(poi.v), a = (Math.atan2(px - cx, -(py - cy)) * 180 / Math.PI + 360) % 360;
          const sx = (px - cx) * Math.cos(th) - (py - cy) * Math.sin(th), sy = ((px - cx) * Math.sin(th) + (py - cy) * Math.cos(th)) * ct;
          const nm = String(poi.label ?? poi.name), w = (19 * Math.max(nm.length, (poi.kicker || '').length * 0.7) + 60) * pin_scale, h = 150 * pin_scale;
          return {poi, px, py, nm, tr: radar_at + 0.8 + ((a - 120 + 360) % 360) / 150, box: [sx - w / 2, sy - h, sx + w / 2, sy]};
        }).sort((m: any, n: any) => m.tr - n.tr);
        const kept: number[][] = [];
        items.forEach((it: any) => {
          const b = it.box;
          it.crowd = kept.some((o) => !(b[2] < o[0] || o[2] < b[0] || b[3] < o[1] || o[3] < b[1]));
          if (!it.crowd) kept.push(b);
        });
        return items.map((it: any, i: number) => { // the card itself is drawn flat in the screen overlay (radarLay)
          const fl = lerp(t, it.tr, it.tr + 0.6);
          if (t < it.tr || fl >= 1) return null;
          return <div key={`rdf${i}`} style={{position: 'absolute', left: it.px - 70, top: it.py - 70, width: 140, height: 140, borderRadius: '50%', border: `5px solid ${RT.roadCore}`,
            boxShadow: `0 0 24px ${RT.road}`, transform: `translateZ(1px) scale(${0.25 + fl * 1.5})`, opacity: 1 - fl}} />;
        });
      })() : null}
      {photo_pin && photo_pin.src && t >= (photo_pin.at ?? 0) ? (() => { // the house photo floating over the plot for the whole shot
        const gap = (photo_pin.hide || []).reduce((m: number, h: number[]) => Math.max(m, Math.min(lerp(t, h[0], h[0] + 0.3), 1 - lerp(t, h[1], h[1] + 0.35))), 0);
        const p = spring({frame: frame - (photo_pin.at ?? 0) * fps, fps, config: {damping: 13, stiffness: 150, mass: 0.7}}) * (photo_pin.until != null ? 1 - lerp(t, photo_pin.until, photo_pin.until + 0.3) : 1) * (1 - gap);
        return p > 0.01 ? label(X(site.u), Y(site.v), p, <PhotoPin photo={photo_pin.src} name={photo_pin.name} kicker={photo_pin.kicker} t={t} w={photo_pin.w || 260} h={photo_pin.h || 190} />, 'ppin') : null;
      })() : null}
      {site_tag && t >= (site_tag.at ?? 0) ? (() => { // the land listing tag riding the plot (SiteTag)
        const gap = (site_tag.hide || []).reduce((m: number, h: number[]) => Math.max(m, Math.min(lerp(t, h[0], h[0] + 0.3), 1 - lerp(t, h[1], h[1] + 0.35))), 0);
        const p = spring({frame: frame - (site_tag.at ?? 0) * fps, fps, config: {damping: 13, stiffness: 150, mass: 0.7}}) * (site_tag.until != null ? 1 - lerp(t, site_tag.until, site_tag.until + 0.3) : 1) * (1 - gap);
        return null; // drawn flat in the screen overlay below (tagGeom), so it keeps one size and stays inside the frame
      })() : null}
    </div>
    {legend && lots_at != null && lots.length ? (() => {
      const p = lerp(t, lots_at + 0.3, lots_at + 0.8);
      const cnt: Record<string, number> = {};
      lots.forEach((l: any) => { cnt[l.status] = (cnt[l.status] || 0) + 1; });
      return <div style={{position: 'absolute', left: 0, right: 0, bottom: 90, display: 'flex', justifyContent: 'center', gap: 14, opacity: p,
        transform: `translateY(${(1 - p) * 20}px)`}}>
        {Object.keys(LOT_ST).filter((kk) => cnt[kk]).map((kk) => <div key={kk} style={lux
          ? {display: 'flex', alignItems: 'center', gap: 10, color: '#fff', ...LUX.cap, fontSize: 19, textShadow: LUX.shadow, padding: '0 10px'}
          : {display: 'flex', alignItems: 'center', gap: 10, padding: '10px 18px', borderRadius: 99, background: 'rgba(10,14,24,0.82)', color: '#fff', fontFamily: SANS, fontWeight: 700, fontSize: 26}}>
          <span style={{width: lux ? 10 : 18, height: lux ? 10 : 18, borderRadius: lux ? 99 : 5, background: LOT_ST[kk][0], boxShadow: lux ? `0 0 10px ${LOT_ST[kk][0]}` : undefined}} />{LOT_ST[kk][1]} · {cnt[kk]}</div>)}
      </div>;
    })() : null}
    {clouds_until != null && t < clouds_until + 0.15 ? (() => { // the camera falls through two layers of clouds at the start
      const cp = Math.min(1, t / Math.max(0.1, clouds_until));
      const puff = (i: number, layer: number) => {
        const a = (i * 137.5 + layer * 61) * Math.PI / 180, r0 = 0.05 + ((i * 0.37 + layer * 0.21) % 0.36);
        const sp2 = layer ? 1.35 : 0.8, e = Math.pow(cp, layer ? 1.4 : 1.9);
        const r = r0 + e * sp2, base = (0.30 + ((i * 0.53) % 0.34)) * W * (layer ? 1.25 : 0.9) * (1 + e * (layer ? 2.4 : 1.2));
        const x = W / 2 + Math.cos(a) * r * W * 0.9, y = H / 2 + Math.sin(a) * r * H * 0.6;
        const op = (1 - Math.pow(cp, layer ? 0.9 : 1.3)) * (layer ? 0.98 : 0.8);
        return <div key={`c${layer}_${i}`} style={{position: 'absolute', left: x - base / 2, top: y - base * 0.3, width: base, height: base * 0.6, opacity: op, filter: `blur(${layer ? 16 : 10}px)`}}>
          {[0, 1, 2, 3].map((m) => <div key={m} style={{position: 'absolute', left: `${[8, 30, 52, 22][m]}%`, top: `${[30, 8, 26, 42][m]}%`, width: `${[46, 52, 44, 60][m]}%`, height: `${[62, 76, 64, 50][m]}%`,
            borderRadius: '50%', background: 'radial-gradient(ellipse at 45% 38%, #FFFFFF 0%, rgba(248,250,253,0.96) 38%, rgba(214,224,236,0.75) 62%, rgba(190,204,222,0) 74%)'}} />)}
        </div>;
      };
      return <AbsoluteFill style={{pointerEvents: 'none'}}>
        {[...Array(12)].map((_, i) => puff(i, 0))}
        {[...Array(9)].map((_, i) => puff(i, 1))}
        <AbsoluteFill style={{background: '#F4F7FB', opacity: Math.max(0, 0.55 - cp * 1.2)}} />
      </AbsoluteFill>;
    })() : null}
    {/* haze towards the horizon hides the mosaic edge when tilted (Google-Earth look) */}
    <AbsoluteFill style={{background: lux ? 'linear-gradient(180deg, rgba(150,175,205,1) 0%, rgba(120,150,185,0.75) 10%, rgba(60,80,110,0) 30%)'
      : 'linear-gradient(180deg, rgba(178,204,232,1) 0%, rgba(178,204,232,0.85) 12%, rgba(178,204,232,0) 34%)',
      opacity: interpolate(cam.tilt, [8, 40], [0, 1], CL), pointerEvents: 'none'}} />
    {(() => { // ---- flat label overlay (land reel): the listing tag + the radar amenities
      if (!site_tag && !(radar_at != null && radar_r && radar_pins)) return null;
      const TS = 0.8, PS = 0.82, M = 34, capY = H * 0.70; // tag scale, amenity scale, side margin, the caption band starts here
      const radarOn = (tt: number) => radar_top && radar_at != null && tt >= radar_at + 0.3 && (radar_until == null || tt < radar_until + 0.4);
      const tagGeom = (c: any, tt: number) => {
        const [sx, sy] = proj(c, site.u, site.v);
        const tw = (92 + Math.max(String(site_tag.title).length * 26.5, String(site_tag.kicker || '').length * 13.5) + 66) * TS, th = 124 * TS;
        const top = radarOn(tt) ? H * 0.15 + 100 : 120;
        const lead = Math.max(70, Math.min(site_tag.leader ?? 230, sy - th - top));
        const cx = Math.max(M + tw / 2, Math.min(W - M - tw / 2, sx));
        return {sx, sy, cx, by: sy - lead, tw, th};
      };
      const out: React.ReactNode[] = [];
      let lay: any[] = [];
      if (radar_at != null && radar_r && radar_pins) {
        // layout at the settled radar camera: greedy, in reveal order, against the tag, its stem, the title, the caption band and earlier labels
        const tref = radar_at + 1.4, cr = camAt(camera.length ? camera : [{t: 0, u: site.u ?? 0.5, v: site.v ?? 0.5, z: 14}], tref);
        const [rcx, rcy] = proj(cr, site.u, site.v);
        const obst: number[][] = [];
        if (site_tag) { const g = tagGeom(cr, tref); obst.push([g.cx - g.tw / 2, g.by - g.th, g.cx + g.tw / 2, g.by], [g.sx - 8, g.by, g.sx + 8, g.sy], [g.sx - 34, g.sy - 34, g.sx + 34, g.sy + 34]); }
        const pinsRef = pois.filter((x: any) => radar_pins.includes(x.name)).map((poi: any) => {
          const [px, py] = proj(cr, poi.u, poi.v);
          const a = (Math.atan2(X(poi.u) - X(site.u), -(Y(poi.v) - Y(site.v))) * 180 / Math.PI + 360) % 360;
          return {poi, px, py, nm: String(poi.label ?? poi.name), tr: radar_at + 0.8 + ((a - 120 + 360) % 360) / 150};
        }).sort((m: any, n: any) => m.tr - n.tr);
        pinsRef.forEach((it: any) => obst.push([it.px - 25 * PS, it.py - 66 * PS, it.px + 25 * PS, it.py + 10 * PS]));
        const ov = (b: number[], o: number[]) => Math.max(0, Math.min(b[2], o[2]) - Math.max(b[0], o[0])) * Math.max(0, Math.min(b[3], o[3]) - Math.max(b[1], o[1]));
        const top = radar_top ? H * 0.15 + 100 : 110;
        lay = pinsRef.map((it: any) => {
          const [pw, ph] = POI_PILL(it.nm, it.poi.kicker), away = it.px < rcx ? -1 : 1, rowH = (ph + 10) * PS;
          const cands = [[away, 0], [-away, 0], [away, -rowH], [away, rowH], [-away, -rowH], [-away, rowH], [away, -2 * rowH], [-away, -2 * rowH], [away, 2 * rowH], [-away, 2 * rowH]];
          let best: any = null;
          cands.forEach(([sd, dy], ci) => {
            const yc = it.py + (-44 * PS) + dy, x0 = sd > 0 ? it.px + 34 * PS : it.px - (34 + pw) * PS;
            const b = [x0 - 6, yc - ph * PS / 2 - 5, x0 + pw * PS + 6, yc + ph * PS / 2 + 5];
            let sc = obst.reduce((s, o) => s + ov(b, o), 0);
            sc += Math.max(0, M - b[0]) * ph * 4 + Math.max(0, b[2] - (W - M)) * ph * 4 + Math.max(0, top - b[1]) * pw * 4 + Math.max(0, b[3] - capY) * pw * 4;
            const raw = sc;
            sc += ci * 40; // prefer the plain beside-the-pin spot
            if (!best || sc < best.sc) best = {sc, raw, sd, dy: dy / PS, b};
          });
          const crowd = best.raw > 0.12 * pw * ph * PS * PS; // still sits on something: show it for its moment, then keep only the pin
          if (!crowd) obst.push(best.b);
          return {...it, side: best.sd, dy: best.dy, crowd};
        });
      }
      if (site_tag && t >= (site_tag.at ?? 0)) {
        const gap = (site_tag.hide || []).reduce((m: number, h: number[]) => Math.max(m, Math.min(lerp(t, h[0], h[0] + 0.3), 1 - lerp(t, h[1], h[1] + 0.35))), 0);
        const p = spring({frame: frame - (site_tag.at ?? 0) * fps, fps, config: {damping: 13, stiffness: 150, mass: 0.7}}) * (site_tag.until != null ? 1 - lerp(t, site_tag.until, site_tag.until + 0.3) : 1) * (1 - gap);
        const g = tagGeom(cam, t), on = g.sy > -200 && g.sy < H + 200 && g.sx > -200 && g.sx < W + 200;
        if (p > 0.01 && on) {
          const ls = Math.min(1, p * 1.3), ty = g.sy + (g.by - g.sy) * ls;
          out.push(<svg key="stst" style={{position: 'absolute', left: 0, top: 0, overflow: 'visible', opacity: Math.min(1, p * 1.6)}} width={W} height={H}>
            <defs><linearGradient id="stStem" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={RT.pinEdge} /><stop offset="1" stopColor="rgba(255,255,255,0.25)" /></linearGradient></defs>
            <line x1={g.sx} y1={g.sy} x2={g.sx + (g.cx - g.sx) * ls} y2={ty} stroke="url(#stStem)" strokeWidth={3} />
          </svg>);
          out.push(<div key="stdot" style={{position: 'absolute', left: g.sx - 10, top: g.sy - 10, width: 20, height: 20, borderRadius: 99, background: RT.dot, opacity: Math.min(1, p * 1.6),
            boxShadow: `0 0 0 ${6 + 5 * Math.abs(Math.sin(t * 3))}px ${RT.frameGlow}, 0 0 22px ${RT.dotGlow}`}} />);
          out.push(<div key="sttag" style={{position: 'absolute', left: g.cx, top: ty, transform: `translate(-50%, -100%) scale(${TS})`, transformOrigin: '50% 100%'}}>
            <SiteTag title={site_tag.title} kicker={site_tag.kicker} icon={site_tag.icon} t={t} p={p} bare /></div>);
        }
      }
      if (lay.length) {
        const rq = radar_until != null ? 1 - lerp(t, radar_until, radar_until + 0.4) : 1;
        lay.forEach((it: any, i: number) => {
          const p = spring({frame: frame - it.tr * fps, fps, config: {damping: 13, stiffness: 160, mass: 0.6}}) * rq;
          if (p <= 0.01) return;
          const q = it.crowd ? 1 - lerp(t, it.tr + 1.1, it.tr + 1.5, 0, 1, (x) => smooth(x)) : 1;
          const [px, py] = proj(cam, it.poi.u, it.poi.v);
          out.push(<div key={`rpt${i}`} style={{position: 'absolute', left: px, top: py, transform: `scale(${PS})`, transformOrigin: '0 0'}}>
            <PoiTag name={it.nm} kicker={it.poi.kicker} icon={it.poi.glyph} side={it.side} dy={it.dy} p={p} q={q} t={t} /></div>);
        });
      }
      return <AbsoluteFill style={{pointerEvents: 'none'}}>{out}</AbsoluteFill>;
    })()}
    {radar_top && radar_at != null && radar_label ? (() => {
      const p = lerp(t, radar_at + 0.4, radar_at + 0.9) * (radar_until != null ? 1 - lerp(t, radar_until, radar_until + 0.4) : 1);
      return p > 0.01 ? <div style={{position: 'absolute', top: H * 0.15, left: 0, right: 0, display: 'flex', justifyContent: 'center', opacity: p, transform: `translateY(${(1 - p) * -24}px)`}}>
        <div style={{padding: '14px 40px', borderRadius: 99, whiteSpace: 'nowrap', background: `linear-gradient(180deg, ${RT.rib[0]}, ${RT.rib[1]})`, border: `3px solid ${RT.ribEdge}`,
          color: '#fff', fontFamily: SANS, fontWeight: 800, fontSize: 46, letterSpacing: '0.05em', boxShadow: `0 0 28px ${RT.ribGlow}, 0 12px 26px rgba(0,0,0,0.5)`}}>{radar_label}</div>
      </div> : null;
    })() : null}
    {compass ? <div style={{position: 'absolute', top: 120, right: 70, width: 96, height: 96, borderRadius: 99, background: 'rgba(10,14,24,0.6)',
      border: '2px solid rgba(255,255,255,0.6)', transform: `rotate(${-cam.rot}deg)`, display: 'flex', alignItems: 'center', justifyContent: 'center'}}>
      <svg width={60} height={60} viewBox="-30 -30 60 60"><polygon points="0,-26 8,0 -8,0" fill="#FF4D4D" /><polygon points="0,26 8,0 -8,0" fill="#fff" />
        <text x={0} y={-30} fill="#fff" fontSize={14} fontFamily="sans-serif" fontWeight={800} textAnchor="middle">N</text></svg>
    </div> : null}
    {credit ? <div style={{position: 'absolute', bottom: 26, left: 0, right: 0, textAlign: 'center', fontFamily: SANS, fontSize: 20, color: 'rgba(255,255,255,0.75)',
      textShadow: '0 1px 4px #000'}}>{credit}</div> : null}
  </AbsoluteFill>;
};

// ================================================================ tiny 3D projector
type V3 = [number, number, number];
type View = {yaw: number; pitch: number; dist: number; tx: number; ty: number; tz: number; f: number; cx: number; cy: number};
function project(p: V3, v: View): [number, number, number] {
  const cy = Math.cos(v.yaw), sy = Math.sin(v.yaw);
  const x0 = p[0] - v.tx, y0 = p[1] - v.ty, z0 = p[2] - v.tz;
  const x1 = x0 * cy - y0 * sy, y1 = x0 * sy + y0 * cy;
  const cp = Math.cos(v.pitch), sp = Math.sin(v.pitch);
  const X = x1, Y = y1 * sp + z0 * cp;
  const depth = v.dist + y1 * cp - z0 * sp;
  const s = v.f / Math.max(1, depth);
  return [v.cx + X * s, v.cy - Y * s, depth];
}
const ccw = (pts: number[][]) => {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a > 0 ? pts : [...pts].reverse();
};
const polyArea = (pts: number[][]) => Math.abs(pts.reduce((s, p, i) => {
  const q = pts[(i + 1) % pts.length];
  return s + p[0] * q[1] - q[0] * p[1];
}, 0)) / 2;
const centroid = (pts: number[][]) => [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
const camDir = (v: View): V3 => { // unit vector from the scene towards the camera, in world coordinates
  const cp = Math.cos(v.pitch), sp = Math.sin(v.pitch), cy = Math.cos(v.yaw), sy = Math.sin(v.yaw);
  const y1 = -cp, z = sp; // in the yawed frame the camera sits at (0, -cos, sin)
  return [y1 * sy, y1 * cy, z];
};
const shade = (hex: string, k: number) => {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((x) => Math.max(0, Math.min(255, Math.round(x * k))));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
};
const bg3d = (dark: boolean) => dark ? 'radial-gradient(ellipse at 50% 35%, #1f2a44 0%, #0A0F1C 70%)' : T('radial-gradient(ellipse at 50% 35%, #FFFFFF 0%, #DCE4F5 75%)');

/**
 * Building3D: buildings [{pts: [[x,y],…] m (footprint from the drawing), floors, fh 3.3, color, at, name, base (m, podium
 * start height)}], style 'glass' | 'white' | 'wire', yaw0 / yaw1 (deg, orbit), pitch (deg, 28), zoom (1), dark (true),
 * title, sub, label_at.
 */
export const Building3D: React.FC<P> = ({duration, buildings = [], style = 'glass', yaw0 = -35, yaw1 = 25, pitch = 26, zoom = 1, dark = true,
  title, sub, label_at = 1.2}) => {
  const {frame, fps, t, W, H} = useT();
  const list = (buildings.length ? buildings : [{pts: [[0, 0], [24, 0], [24, 18], [0, 18]], floors: 20}]).map((b: any) => ({fh: 3.3, at: 0, base: 0, ...b, pts: ccw(b.pts)}));
  const all = list.flatMap((b: any) => b.pts);
  const minx = Math.min(...all.map((p: number[]) => p[0])), maxx = Math.max(...all.map((p: number[]) => p[0]));
  const miny = Math.min(...all.map((p: number[]) => p[1])), maxy = Math.max(...all.map((p: number[]) => p[1]));
  const topH = Math.max(...list.map((b: any) => b.base + b.floors * b.fh));
  const ext = Math.max(maxx - minx, maxy - miny, topH * 0.9);
  const yaw = ((yaw0 + (yaw1 - yaw0) * smooth(Math.min(1, t / Math.max(0.1, duration)))) * Math.PI) / 180;
  const view: View = {yaw, pitch: (pitch * Math.PI) / 180, dist: ext * 2.15 / zoom, tx: (minx + maxx) / 2, ty: (miny + maxy) / 2, tz: topH * 0.4,
    f: W * 1.25, cx: W / 2, cy: H * 0.6};
  const cd = camDir(view);
  const light: V3 = [-0.45, -0.6, 0.66];
  const faces: Array<{d: number; el: React.ReactNode}> = [];
  const o = Math.min(interpolate(t, [0, 0.2], [0, 1], CL), exit(frame, fps, duration, 0.25));
  const P2 = (p: V3) => project(p, view);
  // ground grid
  const grid: React.ReactNode[] = [];
  const g = Math.ceil(ext * 1.2 / 10) * 10, cxm = view.tx, cym = view.ty;
  for (let s = -g; s <= g; s += 10) {
    const a = P2([cxm + s, cym - g, 0]), b = P2([cxm + s, cym + g, 0]), c = P2([cxm - g, cym + s, 0]), d = P2([cxm + g, cym + s, 0]);
    grid.push(<line key={`gx${s}`} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke={dark ? 'rgba(120,160,255,0.16)' : 'rgba(30,50,110,0.12)'} strokeWidth={1.5} />);
    grid.push(<line key={`gy${s}`} x1={c[0]} y1={c[1]} x2={d[0]} y2={d[1]} stroke={dark ? 'rgba(120,160,255,0.16)' : 'rgba(30,50,110,0.12)'} strokeWidth={1.5} />);
  }
  list.forEach((b: any, bi: number) => {
    const wire = lerp(t, b.at, b.at + 0.6, 0, 1, EASE_IN);
    const rise = (t - b.at - 0.4) / 0.11; // floors appear one every 0.11 s
    const nf = Math.max(0, Math.min(b.floors, rise));
    const h = b.base + nf * b.fh;
    const solid = style === 'wire' ? 0 : lerp(t, b.at + 0.3, b.at + 0.9);
    const col = b.color || (style === 'white' ? '#F4F6FA' : T('#6E92FF'));
    const n = b.pts.length;
    // shadow
    const sh = b.pts.map((p: number[]) => P2([p[0] + h * 0.35, p[1] - h * 0.25, 0]));
    if (h > 0) faces.push({d: 1e9 - bi, el: <polygon key={`s${bi}`} points={sh.map((q) => `${q[0]},${q[1]}`).join(' ')} fill="rgba(0,0,0,0.28)" />});
    // footprint outline (wire stage)
    const fp = b.pts.map((p: number[]) => P2([p[0], p[1], b.base]));
    const fl = pathLen([...fp, fp[0]].map((q) => [q[0], q[1]]));
    faces.push({d: 1e9 - 10 - bi, el: <polygon key={`fp${bi}`} points={fp.map((q) => `${q[0]},${q[1]}`).join(' ')} fill="none" stroke={dark ? '#9FC0FF' : T('#3158FF')}
      strokeWidth={3} strokeDasharray={`${fl * wire} ${fl}`} />});
    if (h <= b.base) return;
    for (let i = 0; i < n; i++) {
      const a = b.pts[i], c = b.pts[(i + 1) % n];
      const ex = c[0] - a[0], ey = c[1] - a[1], len = Math.hypot(ex, ey) || 1;
      const nrm: V3 = [ey / len, -ex / len, 0];
      if (nrm[0] * cd[0] + nrm[1] * cd[1] <= 0) continue; // back face
      const q = [P2([a[0], a[1], b.base]), P2([c[0], c[1], b.base]), P2([c[0], c[1], h]), P2([a[0], a[1], h])];
      const lit = 0.55 + 0.45 * Math.max(0, nrm[0] * light[0] + nrm[1] * light[1]);
      const fillc = style === 'glass' ? `url(#glass${bi})` : shade(col, lit);
      const lines: React.ReactNode[] = [];
      for (let f = 1; f <= Math.floor(nf); f++) {  // floor slabs
        const zz = b.base + f * b.fh;
        const p1 = P2([a[0], a[1], zz]), p2 = P2([c[0], c[1], zz]);
        lines.push(<line key={`f${f}`} x1={p1[0]} y1={p1[1]} x2={p2[0]} y2={p2[1]} stroke={style === 'white' ? '#FFFFFF' : 'rgba(220,235,255,0.7)'} strokeWidth={style === 'white' ? 7 : 2} />);
      }
      const mull = Math.max(1, Math.round(len / 2.6));
      if (style !== 'wire') for (let f = 0; f < Math.floor(nf); f++) for (let m = 0; m < mull; m++) {  // one window per bay per floor
        const r0 = (m + 0.16) / mull, r1 = (m + 0.84) / mull;
        const z0 = b.base + f * b.fh + b.fh * 0.22, z1 = b.base + f * b.fh + b.fh * 0.86;
        const wq = [P2([a[0] + ex * r0, a[1] + ey * r0, z0]), P2([a[0] + ex * r1, a[1] + ey * r1, z0]), P2([a[0] + ex * r1, a[1] + ey * r1, z1]), P2([a[0] + ex * r0, a[1] + ey * r0, z1])];
        lines.push(<polygon key={`wn${f}_${m}`} points={wq.map((x) => `${x[0]},${x[1]}`).join(' ')} fill={`url(#win${bi})`} opacity={solid} stroke="rgba(255,255,255,0.5)" strokeWidth={1} />);
      }
      const dd = (q[0][2] + q[1][2] + q[2][2] + q[3][2]) / 4;
      faces.push({d: dd, el: <g key={`w${bi}_${i}`}>
        <polygon points={q.map((p) => `${p[0]},${p[1]}`).join(' ')} fill={fillc} fillOpacity={0.25 + 0.75 * solid} stroke={dark ? '#CFE0FF' : T('#3158FF')}
          strokeWidth={2} strokeOpacity={0.9} style={{filter: style === 'glass' ? `brightness(${lit + 0.15})` : undefined}} />
        {lines}
      </g>});
    }
    const roof = b.pts.map((p: number[]) => P2([p[0], p[1], h]));
    faces.push({d: -1e6 + bi, el: <polygon key={`r${bi}`} points={roof.map((q) => `${q[0]},${q[1]}`).join(' ')} fill={style === 'glass' ? shade('#9DB4E6', 1) : shade(col, 1.05)}
      fillOpacity={0.3 + 0.7 * solid} stroke={dark ? '#E4EEFF' : T('#3158FF')} strokeWidth={2} />});
  });
  faces.sort((a, b) => b.d - a.d);
  const lp = title ? spring({frame: frame - label_at * fps, fps, config: {damping: 14, stiffness: 140}}) : 0;
  return <AbsoluteFill style={{background: bg3d(dark), opacity: o}}>
    <svg width={W} height={H} style={{position: 'absolute', inset: 0}}>
      <defs>{list.map((b: any, bi: number) => <linearGradient key={bi} id={`glass${bi}`} x1="0" y1="0" x2="0.4" y2="1">
        <stop offset="0" stopColor="#BFD6FF" /><stop offset="0.45" stopColor={b.color || '#4F78C9'} /><stop offset="1" stopColor="#1B2C55" />
      </linearGradient>)}{list.map((b: any, bi: number) => <linearGradient key={`w${bi}`} id={`win${bi}`} x1="0" y1="0" x2="0.6" y2="1">
        <stop offset="0" stopColor={style === 'glass' ? '#E6F0FF' : '#7FA3C9'} /><stop offset="0.5" stopColor={style === 'glass' ? '#8FB0E8' : '#2B3F5C'} /><stop offset="1" stopColor="#16233A" />
      </linearGradient>)}</defs>
      {grid}
      {faces.map((f) => f.el)}
    </svg>
    {title ? <div style={{position: 'absolute', top: H * 0.1, left: 0, right: 0, textAlign: 'center', opacity: Math.min(1, lp * 1.4),
      transform: `translateY(${(1 - lp) * 30}px)`}}>
      <div style={{fontFamily: SANS, fontWeight: 800, fontSize: 84, color: dark ? '#fff' : T('#0E1530'), letterSpacing: '-0.02em'}}>{title}</div>
      {sub ? <div style={{fontFamily: SANS, fontWeight: 600, fontSize: 36, color: dark ? GOLD : T('#3158FF'), marginTop: 8}}>{sub}</div> : null}
    </div> : null}
  </AbsoluteFill>;
};

/**
 * FloorPlan2D: rooms [{name, pts: [[x,y],…] m, color}], wall_h 2.8, extrude_at (s, when it tilts into 3D; null = stays 2D),
 * yaw (deg, 3D view), title, sub, dims (true: overall width / depth dimension lines), dark (false),
 * doors / windows [{pts: [[x1,y1],[x2,y2]]}] (m, lying on a wall; a door swings from pts[0]). scripts/floorplan.py makes all of
 * this from a photo of the drawing.
 */
export const FloorPlan2D: React.FC<P> = ({duration, rooms = [], doors = [], windows = [], wall_h = 2.8, extrude_at = 3.2, yaw = -30, title, sub, dims = true, dark = false}) => {
  const {frame, fps, t, W, H} = useT();
  const R = (rooms.length ? rooms : [{name: 'Phòng khách', pts: [[0, 0], [5, 0], [5, 6], [0, 6]]}, {name: 'Bếp', pts: [[0, 6], [5, 6], [5, 9], [0, 9]]},
    {name: 'Ngủ', pts: [[0, 9], [5, 9], [5, 13], [0, 13]]}]).map((r: any) => ({...r, pts: ccw(r.pts)}));
  const all = R.flatMap((r: any) => r.pts);
  const minx = Math.min(...all.map((p: number[]) => p[0])), maxx = Math.max(...all.map((p: number[]) => p[0]));
  const miny = Math.min(...all.map((p: number[]) => p[1])), maxy = Math.max(...all.map((p: number[]) => p[1]));
  const ext = Math.max(maxx - minx, maxy - miny);
  const e3 = extrude_at == null ? 0 : lerp(t, extrude_at, extrude_at + 1.6, 0, 1, (x) => smooth(x));
  const pitchDeg = 90 - 52 * e3, yawDeg = yaw * e3;
  const fit = Math.min((W * 0.78) / Math.max(1, maxx - minx), (H * 0.6) / Math.max(1, maxy - miny)); // px per metre in the 2D view
  const view: View = {yaw: (yawDeg * Math.PI) / 180, pitch: (pitchDeg * Math.PI) / 180, dist: ((W * 1.05) / fit) * (1 + 0.55 * e3), tx: (minx + maxx) / 2, ty: (miny + maxy) / 2, tz: 0,
    f: W * 1.05, cx: W / 2, cy: H * (0.47 + 0.03 * e3)};
  const P2 = (p: V3) => project(p, view);
  const o = Math.min(interpolate(t, [0, 0.2], [0, 1], CL), exit(frame, fps, duration, 0.25));
  const wallP = lerp(t, 0.15, 1.4, 0, 1, (x) => smooth(x));
  const h = wall_h * e3;
  const ink = dark ? '#EAF0FF' : '#1B2333';
  const pal = ['#FFE7B8', '#D8ECFF', '#DFF5E1', '#FCE1E4', '#EDE3FF', '#FFF3D6'];
  // unique wall segments
  const segs: Array<[number[], number[]]> = [];
  const seen = new Set<string>();
  R.forEach((r: any) => r.pts.forEach((p: number[], i: number) => {
    const q = r.pts[(i + 1) % r.pts.length];
    const kk = [p, q].map((x) => `${x[0].toFixed(2)},${x[1].toFixed(2)}`).sort().join('|');
    if (!seen.has(kk)) {
      seen.add(kk);
      segs.push([p, q]);
    }
  }));
  const floorEls = R.map((r: any, i: number) => {
    const fp = lerp(t, 1.2 + i * 0.18, 1.6 + i * 0.18);
    const q = r.pts.map((p: number[]) => P2([p[0], p[1], 0]));
    return <polygon key={`fl${i}`} points={q.map((x) => `${x[0]},${x[1]}`).join(' ')} fill={r.color || pal[i % pal.length]} fillOpacity={fp} />;
  });
  const cd = camDir(view);
  // openings cut the walls they sit on: doors leave a gap (+ swing arc, lintel in 3D), windows keep a sill + header
  const opens: Array<{pts: number[][]; kind: 'door' | 'window'}> = [
    ...doors.map((d: any) => ({pts: d.pts || d, kind: 'door' as const})), ...windows.map((w: any) => ({pts: w.pts || w, kind: 'window' as const}))];
  type Piece = {a: number[]; b: number[]; kind: 'wall' | 'door' | 'window'};
  const pieces: Piece[] = [];
  segs.forEach(([a, b]) => {
    const ex = b[0] - a[0], ey = b[1] - a[1], len = Math.hypot(ex, ey) || 1;
    const ux = ex / len, uy = ey / len;
    const cuts: Array<[number, number, 'door' | 'window']> = [];
    opens.forEach((o) => {
      const [p, q] = o.pts;
      const off = (pt: number[]) => Math.abs((pt[0] - a[0]) * uy - (pt[1] - a[1]) * ux);
      if (off(p) > 0.2 || off(q) > 0.2) return;
      let t1 = (p[0] - a[0]) * ux + (p[1] - a[1]) * uy, t2 = (q[0] - a[0]) * ux + (q[1] - a[1]) * uy;
      if (t1 > t2) [t1, t2] = [t2, t1];
      t1 = Math.max(0, t1);
      t2 = Math.min(len, t2);
      if (t2 - t1 > 0.2) cuts.push([t1, t2, o.kind]);
    });
    cuts.sort((x, y) => x[0] - y[0]);
    let cur = 0;
    const at = (s: number) => [a[0] + ux * s, a[1] + uy * s];
    cuts.forEach(([t1, t2, kind]) => {
      if (t1 > cur + 0.01) pieces.push({a: at(cur), b: at(t1), kind: 'wall'});
      pieces.push({a: at(Math.max(cur, t1)), b: at(t2), kind});
      cur = Math.max(cur, t2);
    });
    if (len > cur + 0.01) pieces.push({a: at(cur), b: at(len), kind: 'wall'});
  });
  const opP = lerp(t, 1.3, 1.8);
  const quad = (a: number[], b: number[], z0: number, z1: number) => [P2([a[0], a[1], z0]), P2([b[0], b[1], z0]), P2([b[0], b[1], z1]), P2([a[0], a[1], z1])];
  const pts = (q: number[][]) => q.map((x) => `${x[0]},${x[1]}`).join(' ');
  const walls = pieces.map(({a, b, kind}, i) => {
    const q = quad(a, b, 0, h);
    const dd = (q[0][2] + q[1][2]) / 2;
    const ex = b[0] - a[0], ey = b[1] - a[1], len = Math.hypot(ex, ey) || 1;
    const lit = 0.8 + 0.2 * Math.abs((ey / len) * cd[0] - (ex / len) * cd[1]);
    const wallFill = shade(dark ? '#3A4766' : '#E9EDF4', lit);
    if (kind === 'door') {
      const nx = -ey / len, ny = ex / len; // swing towards the left normal, quarter circle from b around a
      const arc: number[][] = [];
      for (let s = 0; s <= 12; s++) {
        const th = (s / 12) * (Math.PI / 2);
        arc.push(P2([a[0] + (ex * Math.cos(th) + nx * len * Math.sin(th)), a[1] + (ey * Math.cos(th) + ny * len * Math.sin(th)), 0.02]));
      }
      const leaf = P2([a[0] + nx * len, a[1] + ny * len, 0.02]), hinge = P2([a[0], a[1], 0.02]);
      return {d: dd, el: <g key={`dr${i}`} opacity={opP}>
        <polyline points={pts(arc)} fill="none" stroke={ink} strokeWidth={2} strokeDasharray="6 5" strokeOpacity={0.7} />
        <line x1={hinge[0]} y1={hinge[1]} x2={leaf[0]} y2={leaf[1]} stroke={ink} strokeWidth={3} />
        {h > 2.15 ? <polygon points={pts(quad(a, b, 2.1, h))} fill={wallFill} fillOpacity={0.42} stroke={ink} strokeWidth={1.2} strokeOpacity={0.5} /> : null}
      </g>};
    }
    if (kind === 'window') {
      const nx = (-ey / len) * 0.07, ny = (ex / len) * 0.07;
      const l1 = [P2([a[0] + nx, a[1] + ny, Math.min(h, 0.9)]), P2([b[0] + nx, b[1] + ny, Math.min(h, 0.9)])];
      const l2 = [P2([a[0] - nx, a[1] - ny, Math.min(h, 0.9)]), P2([b[0] - nx, b[1] - ny, Math.min(h, 0.9)])];
      return {d: dd, el: <g key={`wd${i}`} opacity={opP}>
        {h > 0.05 ? <polygon points={pts(quad(a, b, 0, Math.min(h, 0.9)))} fill={wallFill} fillOpacity={0.42} stroke={ink} strokeWidth={1.2} strokeOpacity={0.5} /> : null}
        {h > 0.95 ? <polygon points={pts(quad(a, b, 0.9, Math.min(h, 2.1)))} fill="#9CCBFF" fillOpacity={0.35} stroke="#3C8DFF" strokeWidth={1.5} /> : null}
        {h > 2.15 ? <polygon points={pts(quad(a, b, 2.1, h))} fill={wallFill} fillOpacity={0.42} stroke={ink} strokeWidth={1.2} strokeOpacity={0.5} /> : null}
        {[l1, l2].map((l, k) => <line key={k} x1={l[0][0]} y1={l[0][1]} x2={l[1][0]} y2={l[1][1]} stroke="#3C8DFF" strokeWidth={3} />)}
      </g>};
    }
    return {d: dd, el: <g key={`wl${i}`}>
      {h > 0.05 ? <polygon points={pts(q)} fill={wallFill} fillOpacity={0.42} stroke={ink} strokeWidth={1.2} strokeOpacity={0.5} /> : null}
      <line x1={q[3][0]} y1={q[3][1]} x2={q[2][0]} y2={q[2][1]} stroke={ink} strokeWidth={h > 0.05 ? 5 : 9} strokeLinecap="square"
        strokeDasharray={`${Math.hypot(q[2][0] - q[3][0], q[2][1] - q[3][1]) * wallP} 9999`} />
    </g>};
  }).sort((a, b) => b.d - a.d);
  const labels = R.map((r: any, i: number) => {
    const c = centroid(r.pts);
    const p = P2([c[0], c[1], h * 0.02]);
    const lp = spring({frame: frame - (1.4 + i * 0.18) * fps, fps, config: {damping: 13, stiffness: 160, mass: 0.6}});
    const rw = Math.max(...r.pts.map((q: number[]) => q[0])) - Math.min(...r.pts.map((q: number[]) => q[0]));
    const fs = Math.max(16, Math.min(34, (rw * fit * 0.9) / Math.max(4, String(r.name).length * 0.58))); // narrow rooms get smaller text
    return <div key={`lb${i}`} style={{position: 'absolute', left: p[0], top: p[1], transform: `translate(-50%,-50%) scale(${0.6 + 0.4 * lp})`, opacity: Math.min(1, lp * 1.5),
      textAlign: 'center', fontFamily: SANS, color: ink, whiteSpace: 'nowrap', textShadow: dark ? '0 2px 8px #000' : '0 1px 6px rgba(255,255,255,0.9)'}}>
      <div style={{fontWeight: 800, fontSize: fs}}>{r.name}</div>
      <div style={{fontWeight: 600, fontSize: fs * 0.8, opacity: 0.75}}>{fmt(polyArea(r.pts))} m²</div>
    </div>;
  });
  const dimOp = dims ? lerp(t, 1.0, 1.5) * (1 - e3) : 0;
  const d1a = P2([minx, miny - ext * 0.06, 0]), d1b = P2([maxx, miny - ext * 0.06, 0]);
  const d2a = P2([maxx + ext * 0.06, miny, 0]), d2b = P2([maxx + ext * 0.06, maxy, 0]);
  const tp = title ? spring({frame: frame - 0.3 * fps, fps, config: {damping: 14, stiffness: 140}}) : 0;
  return <AbsoluteFill style={{background: dark ? bg3d(true) : 'linear-gradient(180deg,#FFFFFF,#EEF1F6)', opacity: o}}>
    <AbsoluteFill style={{backgroundImage: `linear-gradient(${dark ? 'rgba(255,255,255,0.05)' : 'rgba(20,40,90,0.06)'} 2px, transparent 2px), linear-gradient(90deg, ${dark ? 'rgba(255,255,255,0.05)' : 'rgba(20,40,90,0.06)'} 2px, transparent 2px)`,
      backgroundSize: '60px 60px', opacity: 1 - e3 * 0.6}} />
    <svg width={W} height={H} style={{position: 'absolute', inset: 0}}>
      {floorEls}
      {walls.map((w) => w.el)}
      <g opacity={dimOp} stroke={ink} strokeWidth={2} fill={ink} fontFamily="sans-serif" fontWeight={700} fontSize={30}>
        <line x1={d1a[0]} y1={d1a[1]} x2={d1b[0]} y2={d1b[1]} /><line x1={d2a[0]} y1={d2a[1]} x2={d2b[0]} y2={d2b[1]} />
        {[d1a, d1b, d2a, d2b].map((p, i) => <circle key={i} cx={p[0]} cy={p[1]} r={5} />)}
        <text x={(d1a[0] + d1b[0]) / 2} y={d1a[1] + 44} textAnchor="middle" stroke="none">{fmt(maxx - minx)} m</text>
        <text x={d2a[0] + 18} y={(d2a[1] + d2b[1]) / 2} stroke="none">{fmt(maxy - miny)} m</text>
      </g>
    </svg>
    {labels}
    {title ? <div style={{position: 'absolute', top: H * 0.07, left: 0, right: 0, textAlign: 'center', opacity: Math.min(1, tp * 1.4), transform: `translateY(${(1 - tp) * 24}px)`}}>
      <div style={{fontFamily: SANS, fontWeight: 800, fontSize: 76, color: dark ? '#fff' : T('#0E1530'), letterSpacing: '-0.02em'}}>{title}</div>
      {sub ? <div style={{fontFamily: SERIF, fontStyle: 'italic', fontSize: 40, color: dark ? GOLD : T('#3158FF'), marginTop: 6}}>{sub}</div> : null}
    </div> : null}
  </AbsoluteFill>;
};

/**
 * LotCard: the plot's data sheet sliding in over the map. props: title ("LÔ 07"), rows [{k: "Diện tích", v: "100 m²"}, …]
 * (each row ticks in, every `step` s), price, price_note, facing ("Tây Bắc": a compass needle points there), y (0.6), at.
 */
export const LotCard: React.FC<P> = ({duration, title = 'LÔ 01', kicker, rows = [], price, price_note, facing, y = 0.6, at = 0, step = 0.22, color = GOLD, look = 'luxury', tone = 'ivory'}) => {
  const {frame, fps, t, W, H} = useT();
  const s = spring({frame: frame - at * fps, fps, config: {damping: 15, stiffness: 140, mass: 0.7}});
  const o = exit(frame, fps, duration, 0.3);
  const DEG: Record<string, number> = {'Bắc': 0, 'Đông Bắc': 45, 'Đông': 90, 'Đông Nam': 135, 'Nam': 180, 'Tây Nam': 225, 'Tây': 270, 'Tây Bắc': 315};
  const needle = facing && DEG[facing] != null ? DEG[facing] : null;
  const np = lerp(t, at + 0.4, at + 1.2, 0, 1, (x) => smooth(x));
  if (look === 'glass') { // same language as the site-model chips: gold kicker, sans title, one glass pill per row
    const acc = ACCENT[tone] || ACCENT.ivory;
    return <AbsoluteFill style={{opacity: o}}>
      <div style={{position: 'absolute', left: W * 0.06, right: W * 0.06, top: H * y, fontFamily: SANS, color: '#fff'}}>
        {kicker ? <div style={{fontWeight: 700, fontSize: 28, letterSpacing: '0.2em', textTransform: 'uppercase', color: acc, opacity: s, textShadow: '0 2px 10px rgba(0,0,0,0.6)'}}>{kicker}</div> : null}
        <div style={{fontWeight: 800, fontSize: 64, lineHeight: 1.08, letterSpacing: '-0.015em', marginBottom: 18, opacity: s, transform: `translateY(${(1 - s) * 24}px)`,
          textShadow: '0 4px 18px rgba(0,0,0,0.55)'}}>{title}</div>
        <div style={{display: 'flex', flexDirection: 'column', gap: 12}}>
          {rows.map((r: any, i: number) => {
            const p = lerp(t, at + 0.3 + i * step, at + 0.62 + i * step, 0, 1, (x) => 1 - Math.pow(1 - x, 3));
            return <div key={i} style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 20, padding: '20px 28px', borderRadius: 22,
              background: 'linear-gradient(160deg, rgba(30,40,62,0.74), rgba(10,15,26,0.84))', border: '1px solid rgba(255,255,255,0.14)',
              boxShadow: '0 14px 30px rgba(0,0,0,0.38), inset 0 1px 0 rgba(255,255,255,0.1)', opacity: p, transform: `translateY(${(1 - p) * 26}px)`}}>
              <span style={{fontWeight: 600, fontSize: 33, color: 'rgba(255,255,255,0.82)'}}>{r.k}</span>
              <span style={{fontWeight: 800, fontSize: 40, color: r.hi ? acc : '#fff', whiteSpace: 'nowrap'}}>{r.v}</span></div>;
          })}
        </div>
        {price_note ? <div style={{marginTop: 14, fontWeight: 600, fontSize: 24, color: 'rgba(255,255,255,0.72)', textShadow: '0 2px 8px rgba(0,0,0,0.7)',
          opacity: lerp(t, at + 0.5 + rows.length * step, at + 0.9 + rows.length * step)}}>{price_note}</div> : null}
      </div>
    </AbsoluteFill>;
  }
  return <AbsoluteFill style={{opacity: o}}>
    {look === 'luxury' ? <div style={{position: 'absolute', left: 0, right: 0, bottom: 0, top: H * (y - 0.12),
      background: 'linear-gradient(180deg, rgba(4,8,14,0) 0%, rgba(4,8,14,0.72) 28%, rgba(4,8,14,0.9) 100%)', opacity: Math.min(1, s * 1.4)}} /> : null}
    <div style={{position: 'absolute', left: W * 0.07, right: W * 0.07, top: H * y, transform: `translateY(${(1 - s) * 140}px)`, opacity: Math.min(1, s * 1.4),
      ...(look === 'luxury' ? {padding: '10px 6px', textShadow: LUX.shadow}
        : {borderRadius: 30, background: 'rgba(10,14,24,0.88)', border: `2px solid ${color}88`, boxShadow: '0 30px 80px rgba(0,0,0,0.5)', padding: '30px 38px'}),
      fontFamily: SANS, color: '#fff'}}>
      <div style={{display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 18}}>
        <div style={look === 'luxury' ? {...LUX.num, fontSize: 92, lineHeight: 1} : {fontWeight: 800, fontSize: 54, letterSpacing: '-0.01em'}}>{title}</div>
        {needle != null ? <div style={{display: 'flex', alignItems: 'center', gap: 12}}>
          <svg width={74} height={74} viewBox="-37 -37 74 74"><circle r={34} fill="none" stroke="rgba(255,255,255,0.35)" strokeWidth={2} />
            <text x={0} y={-22} fill="#fff" fontSize={13} fontWeight={800} textAnchor="middle" fontFamily="sans-serif">B</text>
            <g transform={`rotate(${needle * np})`}><polygon points="0,-26 7,4 -7,4" fill={color} /><circle r={4} fill="#fff" /></g></svg>
          <div style={{fontWeight: 700, fontSize: 28, color}}>{facing}</div>
        </div> : null}
      </div>
      {rows.map((r: any, i: number) => {
        const p = lerp(t, at + 0.35 + i * step, at + 0.6 + i * step);
        return look === 'luxury' ? <div key={i} style={{display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', padding: '14px 0',
          borderTop: `1px solid ${i ? 'rgba(255,255,255,0.22)' : color}`, opacity: p, transform: `translateX(${(1 - p) * 30}px)`}}>
          <span style={{...LUX.cap, fontSize: 29, letterSpacing: '0.1em', fontWeight: 700, color: 'rgba(255,255,255,0.9)'}}>{r.k}</span><span style={{...LUX.num, fontSize: 54}}>{r.v}</span></div>
          : <div key={i} style={{display: 'flex', justifyContent: 'space-between', padding: '12px 0', borderTop: '1px solid rgba(255,255,255,0.12)',
          opacity: p, transform: `translateX(${(1 - p) * 30}px)`, fontSize: 32}}>
          <span style={{color: 'rgba(255,255,255,0.7)', fontWeight: 600}}>{r.k}</span><span style={{fontWeight: 800}}>{r.v}</span></div>;
      })}
      {price ? (() => {
        const p = lerp(t, at + 0.45 + rows.length * step, at + 0.8 + rows.length * step);
        return <div style={{marginTop: 14, paddingTop: 16, borderTop: `2px solid ${color}66`, opacity: p, transform: `scale(${0.9 + 0.1 * p})`, transformOrigin: 'left center'}}>
          <div style={look === 'luxury' ? {...LUX.num, fontSize: 84, color, lineHeight: 1.05} : {fontWeight: 800, fontSize: 58, color}}>{price}</div>
          {price_note ? <div style={{fontWeight: 600, fontSize: 24, color: 'rgba(255,255,255,0.6)'}}>{price_note}</div> : null}
        </div>;
      })() : null}
    </div>
  </AbsoluteFill>;
};


// ================================================================ globe, knockout / invert titles, lens flare
const TEX: Record<string, ImageData> = {};
/**
 * GlobeIntro: the Earth (textured from geo.py's world mosaic, Web-Mercator) spins to the site and the camera dives in
 * through a cloud layer — the "Zoom Earth" opener. props: world (image), lat, lon, spin (deg of rotation, 140),
 * dive_at (s, 0.45 of the clip), title, sub. Put the GeoMap fly-in right after it (cut on the cloud flash).
 */
export const GlobeIntro: React.FC<P> = ({duration, world, lat = 16, lon = 108, spin = 140, dive_at, title, sub, color = GOLD}) => {
  const {frame, fps, t, W, H} = useT();
  const ref = React.useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = React.useState(!!(world && TEX[world]));
  const [h0] = React.useState(() => (world && !TEX[world] ? delayRender('globe texture') : null));
  React.useEffect(() => {
    if (!world || TEX[world]) return;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = img.width; c.height = img.height;
      const g = c.getContext('2d')!;
      g.drawImage(img, 0, 0);
      TEX[world] = g.getImageData(0, 0, img.width, img.height);
      setReady(true);
      if (h0 != null) continueRender(h0);
    };
    img.onerror = () => { if (h0 != null) continueRender(h0); };
    img.src = url(world);
  }, [world, h0]);
  const da = dive_at ?? duration * 0.45;
  const sp = smooth(Math.min(1, t / Math.max(0.1, da + 0.6)));
  const lon0 = lon - spin * (1 - sp), lat0 = lat * (0.4 + 0.6 * sp);
  const dive = Math.max(0, (t - da) / Math.max(0.1, duration - da));
  const R = W * 0.36 * Math.pow(9, Math.pow(dive, 1.6)); // sphere radius in px, grows ~9× during the dive
  React.useEffect(() => {
    const cv = ref.current;
    if (!cv || !ready || !world) return;
    const hd = delayRender('globe frame');
    const S = 2, cw = Math.ceil(W / S), ch = Math.ceil(H / S);
    const g = cv.getContext('2d')!;
    const out = g.createImageData(cw, ch);
    const tex = TEX[world], tw = tex.width, th = tex.height, td = tex.data, od = out.data;
    const r = R / S, cx = cw / 2, cy = ch * 0.5;
    const phi0 = (lat0 * Math.PI) / 180, lam0 = (lon0 * Math.PI) / 180, sp0 = Math.sin(phi0), cp0 = Math.cos(phi0);
    for (let y = 0; y < ch; y++) {
      const ny = (cy - y) / r;
      for (let x = 0; x < cw; x++) {
        const nx = (x - cx) / r, rho2 = nx * nx + ny * ny, o = (y * cw + x) * 4;
        if (rho2 > 1) {
          const glow = Math.max(0, 1 - (Math.sqrt(rho2) - 1) * 6); // atmosphere rim
          od[o] = 60 * glow; od[o + 1] = 140 * glow; od[o + 2] = 255 * glow; od[o + 3] = 255 * glow;
          continue;
        }
        const cz = Math.sqrt(1 - rho2);
        const phi = Math.asin(cz * sp0 + ny * cp0);
        const lam = lam0 + Math.atan2(nx, cz * cp0 - ny * sp0);
        const u = (((lam * 180) / Math.PI + 180) / 360) % 1;
        const latc = Math.max(-1.48, Math.min(1.48, phi));
        const v = 0.5 - Math.log(Math.tan(Math.PI / 4 + latc / 2)) / (2 * Math.PI);
        const ti = (Math.min(th - 1, Math.max(0, Math.floor(v * th))) * tw + Math.floor(((u + 1) % 1) * tw)) * 4;
        const shade = 0.35 + 0.65 * Math.max(0, cz * 0.8 + nx * -0.25 + ny * 0.25); // sun from the upper left
        od[o] = td[ti] * shade; od[o + 1] = td[ti + 1] * shade; od[o + 2] = td[ti + 2] * shade; od[o + 3] = 255;
      }
    }
    g.putImageData(out, 0, 0);
    continueRender(hd);
  }, [frame, ready, R, lat0, lon0, W, H, world]);
  const cloud = interpolate(dive, [0.55, 0.85, 1], [0, 1, 0.9], CL);
  const tp = title ? spring({frame: frame - 0.4 * fps, fps, config: {damping: 16, stiffness: 120}}) * (1 - interpolate(dive, [0, 0.3], [0, 1], CL)) : 0;
  return <AbsoluteFill style={{background: 'radial-gradient(ellipse at 50% 50%, #0B1630 0%, #02040A 70%)', overflow: 'hidden'}}>
    {Array.from({length: 90}).map((_, i) => <div key={i} style={{position: 'absolute', left: `${(i * 97.3) % 100}%`, top: `${(i * 53.7) % 100}%`, width: i % 7 ? 2 : 3,
      height: i % 7 ? 2 : 3, borderRadius: 9, background: '#fff', opacity: 0.25 + ((i * 31) % 10) / 16}} />)}
    <canvas ref={ref} width={Math.ceil(W / 2)} height={Math.ceil(H / 2)} style={{position: 'absolute', inset: 0, width: W, height: H}} />
    <AbsoluteFill style={{background: `radial-gradient(ellipse at 50% 50%, rgba(255,255,255,${cloud}) 0%, rgba(235,242,250,${cloud * 0.95}) 45%, rgba(200,215,235,${cloud * 0.8}) 100%)`}} />
    {title ? <div style={{position: 'absolute', top: H * 0.14, left: 0, right: 0, textAlign: 'center', opacity: tp, textShadow: LUX.shadow}}>
      <div style={{...LUX.cap, fontSize: 30, color: '#fff', paddingLeft: '0.26em'}}>{title}</div>
      {sub ? <div style={{...LUX.num, fontSize: 52, color, marginTop: 6}}>{sub}</div> : null}
    </div> : null}
  </AbsoluteFill>;
};

/**
 * KnockoutText: a solid card with the words cut out, the video showing through the letters; then the camera flies
 * through a letter into the scene. props: text, sub, bg ('#F7F4EE'), ink (sub colour), size (300), at, fly_at, fly_x / fly_y
 * (where the dive goes, 0–1), fly_dur (1.0).
 */
export const KnockoutText: React.FC<P> = ({duration, text = 'LÀNG VÂN', sub, bg = '#F7F4EE', ink = '#1B2333', size = 300, at = 0, fly_at, fly_x = 0.5, fly_y = 0.47, fly_dur = 1.0}) => {
  const {frame, fps, t, W, H} = useT();
  const fa = fly_at ?? duration - fly_dur - 0.1;
  const f = Math.max(0, Math.min(1, (t - fa) / fly_dur));
  const sc = Math.pow(40, Math.pow(f, 2.2));
  const op = interpolate(t, [at, at + 0.35], [0, 1], CL) * (1 - interpolate(f, [0.7, 1], [0, 1], CL));
  const lines = String(text).split('\n');
  const fs = Math.min(size, (W * 0.9) / Math.max(...lines.map((l) => l.length * 0.62)));
  const id = `ko${frame}`;
  return <AbsoluteFill style={{opacity: op}}>
    <svg width={W} height={H} style={{position: 'absolute', inset: 0, transformOrigin: `${fly_x * 100}% ${fly_y * 100}%`, transform: `scale(${sc})`}}>
      <defs><mask id={id}><rect width={W} height={H} fill="#fff" />
        {lines.map((l, i) => <text key={i} x={W / 2} y={H * fly_y + (i - (lines.length - 1) / 2) * fs * 0.95 + fs * 0.35} textAnchor="middle"
          fontFamily="BVP, sans-serif" fontWeight={800} fontSize={fs} letterSpacing={-fs * 0.02} fill="#000">{l}</text>)}
      </mask></defs>
      <rect width={W} height={H} fill={bg} mask={`url(#${id})`} />
    </svg>
    {sub ? <div style={{position: 'absolute', top: H * fly_y + (lines.length / 2) * fs * 0.95 + 30, left: 0, right: 0, textAlign: 'center', ...LUX.cap,
      fontSize: 28, color: ink, paddingLeft: '0.26em', opacity: 1 - f * 3}}>{sub}</div> : null}
  </AbsoluteFill>;
};

/**
 * InvertTitle: huge words sliding across the frame. Use the overlay with "blend": "difference" so the letters invert
 * whatever is behind them (chữ âm bản: dark over the sky, light over the buildings). props: text, size (260), y (0.45),
 * dir (1 = right to left), speed (frame widths per clip, 0.5), weight.
 */
export const InvertTitle: React.FC<P> = ({duration, text = 'SIÊU DỰ ÁN', size = 260, y = 0.45, dir = 1, speed = 0.5, weight = 800, sub}) => {
  const {frame, fps, t, W, H} = useT();
  const x = (0.5 + dir * (0.25 - (t / duration) * speed)) * W;
  const op = Math.min(interpolate(t, [0, 0.25], [0, 1], CL), exit(frame, fps, duration, 0.3));
  return <AbsoluteFill style={{opacity: op}}>
    <div style={{position: 'absolute', left: x, top: H * y, transform: 'translate(-50%,-50%)', whiteSpace: 'nowrap', fontFamily: SANS, fontWeight: weight,
      fontSize: size, letterSpacing: '-0.03em', color: '#fff', lineHeight: 1}}>{text}</div>
    {sub ? <div style={{position: 'absolute', left: 0, right: 0, top: H * y + size * 0.62, textAlign: 'center', ...LUX.cap, fontSize: 30, color: '#fff',
      paddingLeft: '0.26em'}}>{sub}</div> : null}
  </AbsoluteFill>;
};

/**
 * LensFlare: anamorphic streak + ghosts that slide as if the sun moved past the lens. Use with "blend": "screen".
 * props: x0 → x1, y (0–1), at, dur, color ('#FFB561'), size (1).
 */
export const LensFlare: React.FC<P> = ({duration, x0 = 0.15, x1 = 0.85, y = 0.22, at = 0, dur, color = '#FFB561', size = 1}) => {
  const {t, W, H} = useT();
  const d = dur ?? duration;
  const p = smooth(Math.max(0, Math.min(1, (t - at) / d)));
  const a = Math.sin(Math.PI * Math.max(0, Math.min(1, (t - at) / d)));
  const sx = (x0 + (x1 - x0) * p) * W, sy = y * H, cx = W / 2, cy = H / 2;
  const ghosts = [0.35, 0.7, 1.25, 1.6];
  return <AbsoluteFill style={{opacity: a}}>
    <div style={{position: 'absolute', left: sx, top: sy, width: W * 1.6 * size, height: 10 * size, transform: 'translate(-50%,-50%)',
      background: `linear-gradient(90deg, transparent, ${color}55 30%, #fff 50%, ${color}55 70%, transparent)`, filter: 'blur(3px)'}} />
    <div style={{position: 'absolute', left: sx, top: sy, width: 260 * size, height: 260 * size, transform: 'translate(-50%,-50%)', borderRadius: '50%',
      background: `radial-gradient(circle, #fff 0%, ${color}cc 12%, ${color}33 40%, transparent 70%)`}} />
    {ghosts.map((g, i) => {
      const gx = sx + (cx - sx) * g * 2, gy = sy + (cy - sy) * g * 2, r = (40 + i * 34) * size;
      return <div key={i} style={{position: 'absolute', left: gx, top: gy, width: r, height: r, transform: 'translate(-50%,-50%)', borderRadius: '50%',
        border: `2px solid ${i % 2 ? '#7FD3FF55' : color + '55'}`, background: `radial-gradient(circle, transparent 55%, ${i % 2 ? '#7FD3FF22' : color + '22'} 100%)`}} />;
    })}
  </AbsoluteFill>;
};

// ================================================================ on real footage
/**
 * TrackedPlot: graphics glued to the ground of a drone shot. render.py fills `frames` (one homography per frame) from
 * props.track = {corners: [[x, y] ×4]} (fractions of the frame at the overlay start: the plot). props: ring (defaults to the
 * corners), draw_at (0.2), draw (1.4), edges ["5 m", "20 m", …] (one per edge), area ("100 m²"), facing, labels
 * [{at: [x, y], text, sub, t}], ground {text, sub} (big text lying on the plot), drops [{src (PNG cut-out), at: [x, y],
 * w (fraction of the frame width at the start), t}], focus (darken outside the plot), color.
 */
export const TrackedPlot: React.FC<P> = ({duration, frames = [], track = {}, ring, draw_at = 0.2, draw = 1.4, edges = [], area, facing, labels = [],
  ground, drops = [], focus = 0, color = GOLD}) => {
  const {frame, fps, t, W, H} = useT();
  const M = frames.length ? frames[Math.min(frame, frames.length - 1)] : [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const ref = (ring || track.corners || [[0.3, 0.55], [0.7, 0.55], [0.72, 0.72], [0.28, 0.72]]).map((q: number[]) => [q[0] * W, q[1] * H]);
  const P2 = (q: number[]) => {
    const w = M[6] * q[0] + M[7] * q[1] + M[8];
    return [(M[0] * q[0] + M[1] * q[1] + M[2]) / w, (M[3] * q[0] + M[4] * q[1] + M[5]) / w];
  };
  const scaleAt = (q: number[]) => { // local size change of the ground around q
    const a = P2(q), b = P2([q[0] + 10, q[1]]), c = P2([q[0], q[1] + 10]);
    return Math.sqrt(Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]))) / 10;
  };
  const rp = ref.map(P2);
  const L = pathLen([...rp, rp[0]]);
  const dp = lerp(t, draw_at, draw_at + draw, 0, 1, (x) => smooth(x));
  const after = lerp(t, draw_at + draw, draw_at + draw + 0.5);
  const d = rp.map((q: number[]) => q.join(',')).join(' ');
  const c = centroid(rp);
  const mat = `matrix3d(${M[0]},${M[3]},0,${M[6]},${M[1]},${M[4]},0,${M[7]},0,0,1,0,${M[2]},${M[5]},0,${M[8]})`;
  const o = exit(frame, fps, duration, 0.3);
  const rc = centroid(ref);
  return <AbsoluteFill style={{opacity: o}}>
    <svg width={W} height={H} style={{position: 'absolute', inset: 0}}>
      <defs><filter id="tglow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="5" result="b" />
        <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge></filter></defs>
      {focus ? <path fillRule="evenodd" fill="#02060C" opacity={focus * after} d={`M0 0 H${W} V${H} H0 Z M${rp.map((q: number[]) => q.join(' ')).join(' L')} Z`} /> : null}
      <polygon points={d} fill={color} fillOpacity={0.16 * after} />
      <polygon points={d} fill="none" stroke={color} strokeWidth={5} strokeLinejoin="round" strokeDasharray={`${L * dp} ${L}`} filter="url(#tglow)" />
      <polygon points={d} fill="none" stroke="#fff" strokeWidth={3.5} strokeDasharray={`${L * 0.05} ${L}`} strokeDashoffset={-((L * (dp < 1 ? dp : 1 + (t - draw_at - draw) * 0.3)) % L)} />
      {rp.map((q: number[], i: number) => <circle key={i} cx={q[0]} cy={q[1]} r={5 + 3 * Math.sin(t * 5 + i)} fill="#fff" opacity={after} />)}
    </svg>
    {ground ? <div style={{position: 'absolute', left: 0, top: 0, width: W, height: H, transformOrigin: '0 0', transform: mat, opacity: after}}>
      <div style={{position: 'absolute', left: rc[0], top: rc[1], transform: 'translate(-50%,-50%)', textAlign: 'center', whiteSpace: 'nowrap', textShadow: '0 2px 12px rgba(0,0,0,0.6)'}}>
        <div style={{...LUX.cap, fontSize: ground.size || 64, color: '#fff', paddingLeft: '0.26em'}}>{ground.text}</div>
        {ground.sub ? <div style={{...LUX.num, fontSize: (ground.size || 64) * 0.7, color}}>{ground.sub}</div> : null}
      </div>
    </div> : null}
    {edges.map((e: string, i: number) => {
      const a = rp[i], b = rp[(i + 1) % rp.length];
      if (!a || !b || !e) return null;
      const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], dx = m[0] - c[0], dy = m[1] - c[1], dl = Math.hypot(dx, dy) || 1;
      return <div key={`e${i}`} style={{position: 'absolute', left: m[0] + (dx / dl) * 44, top: m[1] + (dy / dl) * 44, transform: 'translate(-50%,-50%)',
        opacity: after, ...LUX.num, fontSize: 36, color: '#fff', textShadow: LUX.shadow, whiteSpace: 'nowrap'}}>{e}</div>;
    })}
    {area ? <div style={{position: 'absolute', left: c[0], top: Math.min(...rp.map((q: number[]) => q[1])) - 70, transform: 'translate(-50%,-100%)', opacity: after,
      textAlign: 'center', textShadow: LUX.shadow}}>
      <div style={{...LUX.num, fontSize: 64, color: '#fff'}}>{area}</div>
      {facing ? <div style={{...LUX.cap, fontSize: 20, color}}>Hướng {facing}</div> : null}
    </div> : null}
    {labels.map((lb: any, i: number) => {
      const q = P2([lb.at[0] * W, lb.at[1] * H]);
      const lp = spring({frame: frame - (lb.t ?? draw_at + draw) * fps, fps, config: {damping: 13, stiffness: 150, mass: 0.6}});
      return lp > 0.01 ? <div key={`l${i}`} style={{position: 'absolute', left: q[0], top: q[1], transform: `translate(-50%,-100%) translateY(${(1 - lp) * 30}px)`,
        opacity: Math.min(1, lp * 1.5), display: 'flex', flexDirection: 'column', alignItems: 'center', textShadow: LUX.shadow}}>
        <div style={{...LUX.cap, fontSize: 21, color: '#fff', whiteSpace: 'nowrap', paddingLeft: '0.26em'}}>{lb.text}</div>
        {lb.sub ? <div style={{...LUX.num, fontSize: 40, color, whiteSpace: 'nowrap'}}>{lb.sub}</div> : null}
        <div style={{width: 1.5, height: 110, marginTop: 8, background: 'linear-gradient(rgba(255,255,255,0.95), rgba(255,255,255,0.15))'}} />
        <div style={{width: 12, height: 12, borderRadius: 99, border: '1.5px solid #fff', marginTop: -2, boxShadow: `0 0 12px ${color}`}} />
      </div> : null;
    })}
    {drops.map((dr: any, i: number) => {
      const at0 = [dr.at[0] * W, dr.at[1] * H], q = P2(at0), sc = scaleAt(at0);
      const sp = spring({frame: frame - (dr.t ?? 0.5) * fps, fps, config: {damping: 9, stiffness: 90, mass: 1.1}});
      if (sp <= 0.001) return null;
      return <Img key={`d${i}`} src={url(dr.src)} style={{position: 'absolute', left: q[0], top: q[1] - (1 - sp) * H * 0.7, width: (dr.w || 0.3) * W * sc,
        transform: 'translate(-50%,-100%)', filter: 'drop-shadow(0 18px 18px rgba(0,0,0,0.45))'}} />;
    })}
  </AbsoluteFill>;
};

/**
 * LuxLabel: a quiet luxury caption over footage: small wide-tracked caps, an optional serif italic line, a hairline that
 * draws under it, a soft dark glow for readability. props: text, sub, x (0.08), y (0.72), align (left | center | right), at,
 * line (true), size (26), color.
 */
export const LuxLabel: React.FC<P> = ({duration, text = 'NHÃN', sub, x = 0.08, y = 0.72, align = 'left', at = 0, line = true, size = 26, color = GOLD}) => {
  const {frame, fps, t, W, H} = useT();
  const p = lerp(t, at, at + 0.45, 0, 1, EASE_IN);
  const lp = lerp(t, at + 0.15, at + 0.75, 0, 1, (q) => smooth(q));
  const o = exit(frame, fps, duration, 0.3);
  const tx = align === 'center' ? '-50%' : align === 'right' ? '-100%' : '0';
  return <AbsoluteFill style={{opacity: o}}>
    <div style={{position: 'absolute', left: x * W, top: y * H, transform: `translate(${tx}, 0)`, textAlign: align as any, textShadow: LUX.shadow,
      opacity: Math.min(1, p * 1.4)}}>
      <div style={{...LUX.cap, fontSize: size, color: '#fff', whiteSpace: 'nowrap', transform: `translateY(${(1 - p) * 14}px)`,
        paddingLeft: align === 'center' ? '0.26em' : 0}}>{text}</div>
      {line ? <div style={{height: 1.5, marginTop: 10, width: `${lp * 100}%`, background: `linear-gradient(90deg, ${color}, rgba(255,255,255,0.4))`,
        marginLeft: align === 'right' ? 'auto' : align === 'center' ? 'auto' : 0, marginRight: align === 'center' ? 'auto' : 0}} /> : null}
      {sub ? <div style={{...LUX.num, fontSize: size * 1.5, color, whiteSpace: 'nowrap', marginTop: 6, opacity: lp}}>{sub}</div> : null}
    </div>
  </AbsoluteFill>;
};

// ================================================================ AGENCY pack: stat title, step timeline, CTA checklist, tag label
const parseNum = (str: string) => { // "7,9" → {v: 7.9, dec: 1, sep: ','}, "1.286" → 1286 (Vietnamese thousands dot)
  const m = String(str).match(/^(\D*)(\d[\d.,]*)(.*)$/);
  if (!m) return null;
  const raw = m[2];
  let v: number, dec = 0;
  if (/^\d{1,3}(\.\d{3})+$/.test(raw)) v = parseFloat(raw.replace(/\./g, ''));
  else if (raw.includes(',')) { v = parseFloat(raw.replace(',', '.')); dec = raw.split(',')[1].length; }
  else v = parseFloat(raw);
  return {pre: m[1], v, dec, post: m[3], thousands: /^\d{1,3}(\.\d{3})+$/.test(raw)};
};
const showNum = (n: ReturnType<typeof parseNum>, k: number) => {
  if (!n) return '';
  const x = n.v * k;
  const body = n.thousands ? Math.round(x).toLocaleString('de-DE') : n.dec ? x.toFixed(n.dec).replace('.', ',') : String(Math.round(x));
  return n.pre + body + n.post;
};
/**
 * StatTitle: the agency headline number. props: value ("7,9" | "42+" | "1.286" | "10–15%"), unit ("ha", "tháp", "triệu/m²"),
 * caption ("QUY MÔ DỰ ÁN"), kicker (small line above, e.g. "GIÁ THAM KHẢO TỪ"), y (0.1 = top of the block), size (210),
 * tone copper | gold | white, count (true: plain numbers count up), at, scrim (true: soft dark band behind for readability).
 */
export const StatTitle: React.FC<P> = ({duration, value = '42+', unit, caption, kicker, compare, y = 0.085, size = 210, tone = 'ivory', count = true, at = 0, scrim = true, x = 0.5}) => {
  const {frame, fps, t, W, H} = useT();
  const pIn = spring({frame: frame - at * fps, fps, config: {damping: 15, stiffness: 120, mass: 0.8}});
  const o = Math.min(1, pIn * 1.6) * exit(frame, fps, duration, 0.3);
  const n0 = count && !/[–-]/.test(String(value).slice(1)) ? parseNum(String(value)) : null;
  const n = n0 && (n0.v >= 10 || n0.dec) ? n0 : null; // single digits ("2 tòa tháp") just land, counting 1→2 looks odd
  const k = n ? 1 - Math.pow(1 - Math.min(1, Math.max(0, (t - at) / 0.9)), 3) : 1;
  const g = METAL[tone] || COPPER;
  const cp = lerp(t, at + 0.35, at + 0.8);
  return <AbsoluteFill style={{opacity: o}}>
    {scrim ? <div style={{position: 'absolute', left: 0, right: 0, top: 0, height: H * (y + 0.24),
      background: 'linear-gradient(180deg, rgba(4,8,14,0.55) 0%, rgba(4,8,14,0.32) 55%, rgba(4,8,14,0) 100%)'}} /> : null}
    <div style={{position: 'absolute', left: x * W, top: H * y, transform: `translateX(-50%) translateY(${(1 - pIn) * 40}px)`, textAlign: 'center', whiteSpace: 'nowrap'}}>
      {kicker ? <div style={{fontFamily: SANS, fontWeight: 800, fontSize: size * 0.24, color: '#fff', textTransform: 'uppercase', letterSpacing: '0.02em',
        textShadow: '0 3px 12px rgba(0,0,0,0.6)', marginBottom: -size * 0.06}}>{kicker}</div> : null}
      <div style={{display: 'inline-flex', alignItems: 'baseline', gap: size * 0.06}}>
        <span style={{fontFamily: SANS, fontWeight: 800, fontSize: size, lineHeight: 1, letterSpacing: '-0.03em', ...metalText(g)}}>{n ? showNum(n, k) : value}</span>
        {unit ? <span style={{fontFamily: SANS, fontWeight: 800, fontSize: size * 0.38, lineHeight: 1,
          ...(tone === 'ivory' ? {color: ACCENT.ivory, textShadow: '0 3px 10px rgba(0,0,0,0.55)'} : metalText(g))}}>{unit}</span> : null}
      </div>
      {tone === 'ivory' && caption ? <div style={{width: 90 * cp, height: 3, borderRadius: 3, background: ACCENT.ivory, margin: '10px auto 4px'}} /> : null}
      {caption ? <div style={{fontFamily: SANS, fontWeight: 800, fontSize: Math.max(40, size * 0.21), color: '#fff', textTransform: 'uppercase', letterSpacing: tone === 'ivory' ? '0.06em' : '0.01em',
        textShadow: '0 3px 12px rgba(0,0,0,0.65)', marginTop: size * 0.02, opacity: cp, transform: `translateY(${(1 - cp) * 14}px)`}}>{caption}</div> : null}
      {(() => { // plain-language comparison under the number: "≈ 2,5 sân bóng đá" (auto for ha)
        let c = compare;
        if (compare === 'auto' && n && /^ha$/i.test(String(unit || ''))) c = `≈ ${(n.v / 0.714).toFixed(1).replace('.', ',')} sân bóng đá`;
        if (!c || c === 'auto') return null;
        const q = lerp(t, at + 0.9, at + 1.3);
        return <div style={{display: 'inline-block', marginTop: 16, padding: '8px 22px', borderRadius: 99, background: 'rgba(8,14,24,0.6)',
          border: `1.5px solid ${tone === 'champagne' ? '#D2B072' : 'rgba(246,205,164,0.7)'}`, fontFamily: SANS, fontWeight: 700, fontSize: 30, color: '#fff',
          opacity: q, transform: `translateY(${(1 - q) * 10}px)`}}>{c}</div>;
      })()}
    </div>
  </AbsoluteFill>;
};

/**
 * StepTimeline: payment policy / roadmap as a vertical gold line with numbered dots. props: title ("CHÍNH SÁCH THANH TOÁN"),
 * steps [{label: "KÝ HỢP ĐỒNG MUA BÁN", value: "10–15%", unit}], x (0.12), y (0.22), gap (0.17 of the height), step (0.6 s), tone.
 */
export const StepTimeline: React.FC<P> = ({duration, title, steps = [], x = 0.12, y = 0.22, gap = 0.17, step = 0.6, at = 0.2, tone = 'copper', size = 150}) => {
  const {frame, fps, t, W, H} = useT();
  const o = exit(frame, fps, duration, 0.3);
  const g = METAL[tone] || COPPER;
  const lineP = lerp(t, at, at + step * Math.max(1, steps.length), 0, 1, (q) => smooth(q));
  return <AbsoluteFill style={{opacity: o}}>
    <div style={{position: 'absolute', inset: 0, background: 'linear-gradient(90deg, rgba(4,8,14,0.6) 0%, rgba(4,8,14,0.25) 60%, rgba(4,8,14,0) 100%)', opacity: lerp(t, 0, 0.4)}} />
    {title ? <div style={{position: 'absolute', left: 0, right: 0, top: H * (y - 0.09), textAlign: 'center', fontFamily: SANS, fontWeight: 800, fontSize: 40,
      color: '#F6D9BD', textTransform: 'uppercase', textShadow: '0 3px 12px rgba(0,0,0,0.6)', opacity: lerp(t, 0, 0.35)}}>{title}</div> : null}
    <div style={{position: 'absolute', left: x * W, top: H * y, width: 4, height: H * gap * (steps.length - 0.4) * lineP, borderRadius: 4,
      background: 'linear-gradient(180deg, #F6CDA4, #9A5E3C)'}} />
    {steps.map((s: any, i: number) => {
      const p = spring({frame: frame - (at + i * step) * fps, fps, config: {damping: 14, stiffness: 130, mass: 0.7}});
      const top = H * (y + i * gap);
      return <div key={i} style={{position: 'absolute', left: x * W - 22, top: top + 30, display: 'flex', alignItems: 'flex-start', gap: 30, opacity: Math.min(1, p * 1.5),
        transform: `translateX(${(1 - p) * 40}px)`}}>
        <div style={{width: 48, height: 48, borderRadius: 99, background: 'radial-gradient(circle, #F6CDA4 0%, #B57B52 100%)', boxShadow: '0 0 0 6px rgba(246,205,164,0.25)',
          display: 'grid', placeItems: 'center', fontFamily: SANS, fontWeight: 800, fontSize: 24, color: '#4A2A18', flex: 'none', marginTop: size * 0.3}}>{i + 1}</div>
        <div>
          <div style={{fontFamily: SANS, fontWeight: 700, fontSize: 30, color: '#F6D9BD', textTransform: 'uppercase', textShadow: '0 2px 8px rgba(0,0,0,0.6)'}}>{s.label}</div>
          <div style={{display: 'flex', alignItems: 'baseline', gap: 16, marginTop: -size * 0.04}}>
            <span style={{fontFamily: SANS, fontWeight: 800, fontSize: size, lineHeight: 1.02, letterSpacing: '-0.03em', ...metalText(g)}}>{s.value}</span>
            {s.unit ? <span style={{fontFamily: SANS, fontWeight: 800, fontSize: size * 0.36, color: '#fff', textShadow: '0 3px 10px rgba(0,0,0,0.6)'}}>{s.unit}</span> : null}
          </div>
        </div>
      </div>;
    })}
  </AbsoluteFill>;
};

/**
 * CtaChecklist: "BÌNH LUẬN / NHẮN TIN NGAY · để nhận" + items with copper icon bubbles. props: title, sub ("để nhận"),
 * items [{t: "BẢNG GIÁ GỐC", icon: "tag"}], y (0.1), step (0.35), x (0.5 = centred block).
 */
export const CtaChecklist: React.FC<P> = ({duration, title = 'BÌNH LUẬN / NHẮN TIN NGAY', sub = 'để nhận', items = [], y = 0.08, step = 0.35, at = 0.1, tone = 'copper'}) => {
  const {frame, fps, t, W, H} = useT();
  const o = exit(frame, fps, duration, 0.3);
  const p0 = spring({frame: frame - at * fps, fps, config: {damping: 14, stiffness: 130}});
  return <AbsoluteFill style={{opacity: o}}>
    <div style={{position: 'absolute', left: 0, right: 0, top: 0, height: H * (y + 0.12 + items.length * 0.06),
      background: 'linear-gradient(180deg, rgba(4,8,14,0.7) 0%, rgba(4,8,14,0.45) 70%, rgba(4,8,14,0) 100%)'}} />
    <div style={{position: 'absolute', left: 0, right: 0, top: H * y, display: 'flex', flexDirection: 'column', alignItems: 'center', opacity: Math.min(1, p0 * 1.5),
      transform: `translateY(${(1 - p0) * 30}px)`}}>
      <Icon24 name="chat" size={52} />
      <div style={{fontFamily: SANS, fontWeight: 800, fontSize: 56, color: '#fff', textTransform: 'uppercase', textShadow: '0 3px 12px rgba(0,0,0,0.6)', marginTop: 8,
        whiteSpace: 'nowrap'}}>{title}</div>
      {sub ? <div style={{fontFamily: SANS, fontWeight: 500, fontSize: 28, color: 'rgba(255,240,225,0.85)', marginTop: 2}}>{sub}</div> : null}
      <div style={{display: 'flex', flexDirection: 'column', gap: 22, marginTop: 30, alignItems: 'flex-start'}}>
        {items.map((it: any, i: number) => {
          const p = spring({frame: frame - (at + 0.4 + i * step) * fps, fps, config: {damping: 13, stiffness: 150, mass: 0.6}});
          return <div key={i} style={{display: 'flex', alignItems: 'center', gap: 20, opacity: Math.min(1, p * 1.5), transform: `translateX(${(1 - p) * -40}px)`}}>
            <div style={{width: 58, height: 58, borderRadius: 99, background: CARD_BG[tone] || CARD_BG.copper, display: 'grid', placeItems: 'center', boxShadow: '0 6px 14px rgba(0,0,0,0.4)',
              border: tone === 'champagne' || tone === 'ivory' ? `1.5px solid ${ACCENT[tone]}` : 'none'}}>
              <Icon24 name={it.icon || 'check'} size={30} color={tone === 'ivory' ? ACCENT.ivory : '#fff'} /></div>
            <div style={{fontFamily: SANS, fontWeight: 800, fontSize: 40, color: '#fff', textTransform: 'uppercase', textShadow: '0 3px 10px rgba(0,0,0,0.6)', whiteSpace: 'nowrap'}}>{it.t || it}</div>
          </div>;
        })}
      </div>
    </div>
  </AbsoluteFill>;
};

/**
 * TagLabel: the agency pin card over footage or a photo, pointing at something (a room feature, a tower). props: name, kicker,
 * icon, x, y (where the marker tip sits), at, tone (copper | gold | navy), pin (true: teardrop marker; false: card only).
 */
export const TagLabel: React.FC<P> = ({duration, name = 'NHÃN', kicker, meta, photo, icon, x = 0.5, y = 0.6, at = 0, tone = 'ivory', pin = true, style = 'glass'}) => {
  const {frame, fps, W, H, t} = useT();
  if (style === 'glass') {
    const pg = spring({frame: frame - at * fps, fps, config: {damping: 14, stiffness: 140, mass: 0.7}});
    return <AbsoluteFill style={{opacity: exit(frame, fps, duration, 0.3)}}>
      <div style={{position: 'absolute', left: x * W, top: y * H, transform: `translate(-50%, ${pin ? '-100%' : '-50%'})`}}>
        <GlassPin name={name} kicker={kicker} meta={meta} photo={photo} icon={icon} tone={tone} p={pg} t={t - at} leader={pin ? 70 : 0} />
      </div>
    </AbsoluteFill>;
  }
  const p = spring({frame: frame - at * fps, fps, config: {damping: 12, stiffness: 150, mass: 0.6}});
  const o = exit(frame, fps, duration, 0.3);
  return <AbsoluteFill style={{opacity: o}}>
    <div style={{position: 'absolute', left: x * W, top: y * H, transform: `translate(-50%, ${pin ? '-100%' : '-50%'})`}}>
      {pin ? <AgencyPin name={name} kicker={kicker} icon={icon} tone={tone} p={p} />
        : <div style={{background: CARD_BG[tone] || CARD_BG.copper, borderRadius: 8, padding: '12px 26px', textAlign: 'center', whiteSpace: 'nowrap', opacity: Math.min(1, p * 1.5),
          transform: `scale(${0.7 + 0.3 * p})`, boxShadow: '0 10px 24px rgba(0,0,0,0.45)'}}>
          {kicker ? <div style={{fontFamily: SANS, fontWeight: 500, fontSize: 22, color: 'rgba(255,240,225,0.9)'}}>{kicker}</div> : null}
          <div style={{fontFamily: SANS, fontWeight: 800, fontSize: 34, color: '#fff', textTransform: 'uppercase'}}>{name}</div></div>}
    </div>
  </AbsoluteFill>;
};

// ================================================================ PlotSpotlight
/** n points evenly spaced along a closed outline (so two different shapes can morph point by point) */
function resample(poly: number[][], n: number): number[][] {
  const pts = [...poly, poly[0]];
  return Array.from({length: n}, (_, i) => { const a = along(pts, i / n); return [a[0], a[1]]; });
}
const signedArea = (p: number[][]) => p.reduce((s, q, i) => { const r = p[(i + 1) % p.length]; return s + q[0] * r[1] - r[0] * q[1]; }, 0) / 2;
/** rotate / flip B so its points line up with A (same winding, least total travel) — the morph then looks like one line moving */
function alignTo(A: number[][], B: number[][]): number[][] {
  let b = signedArea(A) * signedArea(B) < 0 ? [...B].reverse() : B;
  const ca = centroid(A), cb = centroid(b);
  let best = 0, bestD = Infinity;
  for (let k = 0; k < b.length; k++) {
    let d = 0;
    for (let i = 0; i < A.length; i += 3) { const q = b[(i + k) % b.length]; d += Math.hypot(A[i][0] - ca[0] - (q[0] - cb[0]), A[i][1] - ca[1] - (q[1] - cb[1])); }
    if (d < bestD) { bestD = d; best = k; }
  }
  return b.map((_, i) => b[(i + best) % b.length]);
}
/**
 * PlotSpotlight — a plot on real footage (flycam / GES), told in three beats:
 *   1. the world around it drains to black & white while the plot keeps its colour, and a light runs the boundary;
 *   2. the plot LIFTS out of the ground like a cut slab (soil / glass / gold walls + a soft shadow), a glass name card
 *      stands on it;
 *   3. its outline peels off the ground and flies up into a "Thông tin khu đất" sheet: the same shape, edge lengths,
 *      area, facing and short rows.
 * src = this overlay's own footage (render.py cuts it from the timeline when src is omitted), frames = per-frame
 * homographies (render.py tracks them from `track`), ring = plot polygon in 0–1 of the frame at the overlay start.
 * sheet = {title, value, unit, rows: [[k, v]…] (≤4), shape: [[x, y]…] (top-down, any units; default = ring), edges: ["20 m"…],
 *          texture (top-down photo covering the shape's bbox), style: 'model' (default: 3D site model on a plinth) | 'card' (flat sheet),
 *          yaw, spin (°/s), tilt, size (0–1 of width), y, rows_y, facing}
 */
export const PlotSpotlight: React.FC<P> = ({duration, src, frames = [], track = {}, ring, desat_at = 0.1, desat = 0.92, dim = 0.22,
  draw_at = 0.35, draw = 1.3, lift_at, lift = 110, walls = 'soil', ground, label, label_at, sheet, sheet_at, color = '#F3D28B', tone = 'ivory'}) => {
  const {frame, fps, t, W, H} = useT();
  const M = frames.length ? frames[Math.min(frame, frames.length - 1)] : [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const ref = (ring || track.corners || [[0.3, 0.55], [0.7, 0.55], [0.72, 0.72], [0.28, 0.72]]).map((q: number[]) => [q[0] * W, q[1] * H]);
  const P2 = (q: number[]) => {
    const w = M[6] * q[0] + M[7] * q[1] + M[8];
    return [(M[0] * q[0] + M[1] * q[1] + M[2]) / w, (M[3] * q[0] + M[4] * q[1] + M[5]) / w];
  };
  const rp = ref.map(P2);
  const c = centroid(rp);
  const a0 = P2(centroid(ref)), a1 = P2([centroid(ref)[0] + 10, centroid(ref)[1]]), a2 = P2([centroid(ref)[0], centroid(ref)[1] + 10]);
  const sc = Math.sqrt(Math.abs((a1[0] - a0[0]) * (a2[1] - a0[1]) - (a1[1] - a0[1]) * (a2[0] - a0[0]))) / 10;
  const gs = lerp(t, desat_at, desat_at + 0.7, 0, 1, (x) => smooth(x));
  const dp = lerp(t, draw_at, draw_at + draw, 0, 1, (x) => smooth(x));
  const after = lerp(t, draw_at + draw, draw_at + draw + 0.5);
  const lp = lift_at != null ? spring({frame: frame - lift_at * fps, fps, config: {damping: 15, stiffness: 90, mass: 0.9}}) : 0;
  const sp = sheet && sheet_at != null ? lerp(t, sheet_at, sheet_at + 1.1, 0, 1, (x) => smooth(x)) : 0;
  const h = lift * sc * lp;
  const up = rp.map((q: number[]) => [q[0], q[1] - h]);
  const o = exit(frame, fps, duration, 0.3);
  const acc = ACCENT[tone] || color;
  const vid = (style: React.CSSProperties) => src
    ? <OffthreadVideo src={url(src)} muted style={{position: 'absolute', left: 0, top: 0, width: W, height: H, objectFit: 'cover', ...style}} /> : null;
  const clip = `polygon(${rp.map((q: number[]) => `${q[0].toFixed(1)}px ${q[1].toFixed(1)}px`).join(',')})`;
  const L = pathLen([...up, up[0]]);
  const d = up.map((q: number[]) => q.join(',')).join(' ');
  const WALL: Record<string, [string, string]> = {soil: ['#A8774A', '#3A2412'], glass: ['rgba(190,220,255,0.55)', 'rgba(40,70,110,0.75)'], gold: ['#E7C27A', '#5E4318']};
  const wc = WALL[walls] || WALL.soil;
  // walls: edges whose outward normal faces the camera (points down the screen), far ones first
  const wallQuads = h > 0.5 ? rp.map((a: number[], i: number) => {
    const b = rp[(i + 1) % rp.length];
    let nx = -(b[1] - a[1]), ny = b[0] - a[0]; // edge normal, flipped to point away from the plot centre
    if (nx * ((a[0] + b[0]) / 2 - c[0]) + ny * ((a[1] + b[1]) / 2 - c[1]) < 0) { nx = -nx; ny = -ny; }
    return ny > 0 ? {i, a, b, y: (a[1] + b[1]) / 2, shade: Math.min(1, ny / (Math.hypot(b[0] - a[0], b[1] - a[1]) || 1))} : null;
  }).filter(Boolean).sort((p: any, q: any) => p.y - q.y) as any[] : [];
  // the sheet (beat 3)
  let sheetEl: React.ReactNode = null, morph: React.ReactNode = null;
  if (sheet && sp > 0 && sheet.style === 'card') {
    const cw = W * 0.88, ch = H * 0.3, cx0 = (W - cw) / 2, cy0 = H * 0.075, box = ch - 70;
    const shp: number[][] = sheet.shape && sheet.shape.length > 2 ? sheet.shape : ref;
    const xs = shp.map((q) => q[0]), ys = shp.map((q) => q[1]);
    const bw = Math.max(...xs) - Math.min(...xs) || 1, bh = Math.max(...ys) - Math.min(...ys) || 1, k = box / Math.max(bw, bh);
    const ox = cx0 + 40 + (box - bw * k) / 2 - Math.min(...xs) * k, oy = cy0 + 35 + (box - bh * k) / 2 - Math.min(...ys) * k;
    const tgt = shp.map((q) => [ox + q[0] * k, oy + q[1] * k]);
    const N = 96, A = resample(up, N), B = alignTo(A, resample(tgt, N));
    const mid = A.map((q, i) => [q[0] + (B[i][0] - q[0]) * sp, q[1] + (B[i][1] - q[1]) * sp - Math.sin(sp * Math.PI) * H * 0.06]);
    const cardP = lerp(t, sheet_at + 0.55, sheet_at + 1.0, 0, 1, (x) => smooth(x));
    const rowP = (i: number) => lerp(t, sheet_at + 0.95 + i * 0.16, sheet_at + 1.3 + i * 0.16);
    const tc = centroid(tgt);
    morph = <svg width={W} height={H} style={{position: 'absolute', inset: 0}}>
      <polygon points={mid.map((q) => q.join(',')).join(' ')} fill="#C9A24E" fillOpacity={0.22 * cardP} stroke={cardP > 0.5 ? '#A57C2C' : acc} strokeWidth={cardP > 0.5 ? 5 : 6}
        strokeLinejoin="round" filter={cardP > 0.5 ? undefined : 'url(#psglow)'} />
      {cardP > 0.5 ? tgt.map((q, i) => <circle key={`v${i}`} cx={q[0]} cy={q[1]} r={7} fill="#fff" stroke="#A57C2C" strokeWidth={3} opacity={rowP(0)} />) : null}
      {cardP > 0.5 ? (sheet.edges || []).map((e: string, i: number) => {
        const p = tgt[i], q = tgt[(i + 1) % tgt.length];
        if (!p || !q || !e) return null;
        const mx = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2, nx = mx - tc[0], ny = my - tc[1], nl = Math.hypot(nx, ny) || 1;
        return <text key={i} x={mx + nx / nl * 26} y={my + ny / nl * 26 + 9} textAnchor="middle" fontFamily={SANS} fontWeight={700} fontSize={25}
          fill="#3B2F1C" opacity={rowP(0)}>{e}</text>;
      }) : null}
    </svg>;
    sheetEl = <div style={{position: 'absolute', left: cx0, top: cy0, width: cw, height: ch, borderRadius: 28, opacity: cardP, transform: `translateY(${(1 - cardP) * 30}px)`,
      background: 'linear-gradient(165deg, rgba(253,250,242,0.97), rgba(240,232,214,0.96))', border: `1.5px solid ${acc}`,
      boxShadow: '0 24px 60px rgba(0,0,0,0.45), inset 0 1px 0 #fff'}}>
      <div style={{position: 'absolute', left: box + 80, right: 36, top: 34, display: 'flex', flexDirection: 'column', gap: 10}}>
        <div style={{fontFamily: SANS, fontWeight: 700, fontSize: 22, letterSpacing: '0.16em', textTransform: 'uppercase', color: '#9A7A3E'}}>{sheet.title || 'Thông tin khu đất'}</div>
        {sheet.value ? <div style={{display: 'flex', alignItems: 'baseline', gap: 12, opacity: rowP(0)}}>
          <span style={{fontFamily: SANS, fontWeight: 800, fontSize: 104, lineHeight: 0.95, color: '#141A26', letterSpacing: '-0.02em'}}>{sheet.value}</span>
          <span style={{fontFamily: SANS, fontWeight: 700, fontSize: 44, color: '#9A7A3E'}}>{sheet.unit}</span></div> : null}
        <div style={{width: 80 * rowP(0), height: 3, background: acc, borderRadius: 3, margin: '2px 0 6px'}} />
        {(sheet.rows || []).slice(0, 4).map((r: string[], i: number) => <div key={i} style={{display: 'flex', justifyContent: 'space-between', gap: 16,
          fontFamily: SANS, fontSize: 28, opacity: rowP(i + 1), transform: `translateX(${(1 - rowP(i + 1)) * 16}px)`, borderBottom: '1px solid rgba(60,45,20,0.12)', paddingBottom: 6}}>
          <span style={{color: '#6B5B40', fontWeight: 500}}>{r[0]}</span><span style={{color: '#141A26', fontWeight: 800}}>{r[1]}</span></div>)}
      </div>
      {sheet.facing ? <div style={{position: 'absolute', left: 40, bottom: 18, display: 'flex', alignItems: 'center', gap: 8, fontFamily: SANS, fontWeight: 700, fontSize: 22,
        color: '#6B5B40', opacity: rowP(1)}}>
        <svg width={26} height={26} viewBox="0 0 24 24"><path d="M12 2l4 10h-8z" fill="#B0412E" /><path d="M12 22l-4-10h8z" fill="#6B5B40" /></svg>{sheet.facing}</div> : null}
    </div>;
  } else if (sheet && sp > 0) {
    // "sa bàn" — a 3D site model: the outline lands, the slab extrudes with the real top-down photo on it and turns slowly
    // on a gold plinth ring, architectural dimension lines on the ground, the big number above, the specs as glass chips below
    const shp: number[][] = sheet.shape && sheet.shape.length > 2 ? sheet.shape : ref;
    const xs = shp.map((q) => q[0]), ys = shp.map((q) => q[1]);
    const mnx = Math.min(...xs), mny = Math.min(...ys), bw = Math.max(...xs) - mnx || 1, bh = Math.max(...ys) - mny || 1;
    const size = W * (sheet.size ?? 0.68), k = size / Math.max(bw, bh);
    const loc = shp.map((q) => [(q[0] - mnx - bw / 2) * k, (q[1] - mny - bh / 2) * k]);
    const cardP = lerp(t, sheet_at + 0.8, sheet_at + 1.45, 0, 1, (x) => smooth(x));
    const rowP = (i: number) => lerp(t, sheet_at + 1.25 + i * 0.13, sheet_at + 1.6 + i * 0.13);
    const yaw = ((sheet.yaw ?? -16) + (sheet.spin ?? 6) * Math.max(0, t - sheet_at)) * Math.PI / 180;
    const tilt = (sheet.tilt ?? 54) * Math.PI / 180, fcam = 2300, mcx = W / 2, mcy = H * (sheet.y ?? 0.47);
    const hs = size * 0.115 * cardP;
    const pr = (x: number, y: number, z: number) => {
      const xr = x * Math.cos(yaw) - y * Math.sin(yaw), yr = x * Math.sin(yaw) + y * Math.cos(yaw);
      const s2 = fcam / (fcam - yr * Math.sin(tilt) - z * Math.cos(tilt));
      return [mcx + xr * s2, mcy + (yr * Math.cos(tilt) - z * Math.sin(tilt)) * s2];
    };
    const bot = loc.map((q) => pr(q[0], q[1], 0)), top = loc.map((q) => pr(q[0], q[1], hs));
    const cb = centroid(bot);
    const walls3 = bot.map((a, i) => {
      const b = bot[(i + 1) % bot.length];
      let nx = -(b[1] - a[1]), ny = b[0] - a[0];
      if (nx * ((a[0] + b[0]) / 2 - cb[0]) + ny * ((a[1] + b[1]) / 2 - cb[1]) < 0) { nx = -nx; ny = -ny; }
      const l2 = Math.hypot(nx, ny) || 1;
      return ny > 0 ? {i, a, b, at: top[i], bt: top[(i + 1) % top.length], y: (a[1] + b[1]) / 2, lit: 0.62 + 0.38 * (nx / l2)} : null;
    }).filter(Boolean).sort((p: any, q: any) => p.y - q.y) as any[];
    const c00 = pr(-bw / 2 * k, -bh / 2 * k, hs), c10 = pr(bw / 2 * k, -bh / 2 * k, hs), c01 = pr(-bw / 2 * k, bh / 2 * k, hs);
    const texM = `matrix(${c10[0] - c00[0]},${c10[1] - c00[1]},${c01[0] - c00[0]},${c01[1] - c00[1]},${c00[0]},${c00[1]})`;
    const ringPts = (R: number) => Array.from({length: 73}, (_, i) => { const a = i / 72 * Math.PI * 2; return pr(Math.cos(a) * R, Math.sin(a) * R, 0); });
    const R0 = size * 0.66, bg = lerp(t, sheet_at, sheet_at + 0.8);
    const N = 96, A = resample(up, N), B = alignTo(A, resample(top, N));
    const mid = A.map((q, i) => [q[0] + (B[i][0] - q[0]) * sp, q[1] + (B[i][1] - q[1]) * sp - Math.sin(sp * Math.PI) * H * 0.05]);
    const off = size * 0.075;
    const dims = (sheet.edges || []).map((e: string, i: number) => {
      const a = loc[i], b = loc[(i + 1) % loc.length];
      if (!a || !b || !e) return null;
      let nx = -(b[1] - a[1]), ny = b[0] - a[0];
      const l2 = Math.hypot(nx, ny) || 1; nx /= l2; ny /= l2;
      if (nx * (a[0] + b[0]) + ny * (a[1] + b[1]) < 0) { nx = -nx; ny = -ny; }
      const a1 = pr(a[0] + nx * off * 0.35, a[1] + ny * off * 0.35, 0), a2 = pr(a[0] + nx * off, a[1] + ny * off, 0);
      const b1 = pr(b[0] + nx * off * 0.35, b[1] + ny * off * 0.35, 0), b2 = pr(b[0] + nx * off, b[1] + ny * off, 0);
      const m = pr((a[0] + b[0]) / 2 + nx * off * 2.3, (a[1] + b[1]) / 2 + ny * off * 2.3, 0);
      const mb = pr((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 0), mn = pr((a[0] + b[0]) / 2 + nx * off, (a[1] + b[1]) / 2 + ny * off, 0);
      if (mn[1] < mb[1]) m[1] -= hs * 1.15 + 26; // back edge: lift the label clear of the slab top
      m[0] = Math.max(80, Math.min(W - 80, m[0]));
      return {i, e, a1, a2, b1, b2, m};
    }).filter(Boolean) as any[];
    const dP = rowP(0);
    const nDir = (() => { const p0 = pr(0, 0, 0), p1 = pr(0, -1, 0); const l = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) || 1; return [(p1[0] - p0[0]) / l, (p1[1] - p0[1]) / l]; })();
    const compass = [mcx + size * 0.58, mcy + size * 0.36];
    morph = <svg width={W} height={H} style={{position: 'absolute', inset: 0}}>
      <defs>
        <linearGradient id="mwall" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#B88A57" /><stop offset="0.18" stopColor="#8A6038" /><stop offset="1" stopColor="#3A2412" /></linearGradient>
        <clipPath id="mtop"><polygon points={top.map((q) => q.join(',')).join(' ')} /></clipPath>
        <filter id="mshadow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation={22} /></filter>
        <filter id="mglow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="5" result="b" /><feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge></filter>
        <radialGradient id="mpool" cx="50%" cy="50%" r="50%"><stop offset="0" stopColor={acc} stopOpacity={0.16} /><stop offset="1" stopColor={acc} stopOpacity={0} /></radialGradient>
      </defs>
      <ellipse cx={mcx} cy={mcy + size * 0.04} rx={R0 * 1.25} ry={R0 * 1.25 * Math.cos(tilt)} fill="url(#mpool)" opacity={bg} />
      <polyline points={ringPts(R0).map((q) => q.join(',')).join(' ')} fill="none" stroke={acc} strokeOpacity={0.55 * cardP} strokeWidth={2} />
      <polyline points={ringPts(R0 * 1.08).map((q) => q.join(',')).join(' ')} fill="none" stroke={acc} strokeOpacity={0.3 * cardP} strokeWidth={1.5} strokeDasharray="4 10" />
      {Array.from({length: 24}, (_, i) => { const a = i / 24 * Math.PI * 2, p = pr(Math.cos(a) * R0, Math.sin(a) * R0, 0), q = pr(Math.cos(a) * R0 * 1.035, Math.sin(a) * R0 * 1.035, 0);
        return <line key={i} x1={p[0]} y1={p[1]} x2={q[0]} y2={q[1]} stroke={acc} strokeOpacity={0.6 * cardP} strokeWidth={i % 6 ? 1.5 : 3} />; })}
      <polygon points={bot.map((q) => `${q[0] + size * 0.03},${q[1] + size * 0.05}`).join(' ')} fill="#000" opacity={0.6 * cardP} filter="url(#mshadow)" />
      {dims.map((d: any) => <g key={`d${d.i}`} opacity={dP} stroke="rgba(255,255,255,0.75)" strokeWidth={1.6}>
        <line x1={d.a1[0]} y1={d.a1[1]} x2={d.a2[0]} y2={d.a2[1]} /><line x1={d.b1[0]} y1={d.b1[1]} x2={d.b2[0]} y2={d.b2[1]} />
        <line x1={d.a2[0]} y1={d.a2[1]} x2={d.b2[0]} y2={d.b2[1]} stroke={acc} strokeWidth={2.2} />
        <circle cx={d.a2[0]} cy={d.a2[1]} r={3.5} fill={acc} stroke="none" /><circle cx={d.b2[0]} cy={d.b2[1]} r={3.5} fill={acc} stroke="none" />
      </g>)}
      {walls3.map((w: any) => <g key={`w${w.i}`}>
        <polygon points={`${w.a[0]},${w.a[1]} ${w.b[0]},${w.b[1]} ${w.bt[0]},${w.bt[1]} ${w.at[0]},${w.at[1]}`} fill="url(#mwall)" />
        <polygon points={`${w.a[0]},${w.a[1]} ${w.b[0]},${w.b[1]} ${w.bt[0]},${w.bt[1]} ${w.at[0]},${w.at[1]}`} fill="#000" opacity={0.55 * (1 - w.lit)} />
        {[0.35, 0.62].map((f, j) => <line key={j} x1={w.a[0] + (w.at[0] - w.a[0]) * f} y1={w.a[1] + (w.at[1] - w.a[1]) * f} x2={w.b[0] + (w.bt[0] - w.b[0]) * f}
          y2={w.b[1] + (w.bt[1] - w.b[1]) * f} stroke="rgba(0,0,0,0.28)" strokeWidth={1.4} />)}
      </g>)}
      {sheet.texture ? <g clipPath="url(#mtop)" opacity={cardP}><image href={url(sheet.texture)} x={0} y={0} width={1} height={1} preserveAspectRatio="none" transform={texM} /></g> : null}
      <polygon points={top.map((q) => q.join(',')).join(' ')} fill={sheet.texture ? 'none' : '#C9A24E'} fillOpacity={0.25} stroke={acc} strokeWidth={3.5} strokeLinejoin="round"
        opacity={cardP} filter="url(#mglow)" />
      {top.map((q, i) => <circle key={`tv${i}`} cx={q[0]} cy={q[1]} r={5.5} fill="#fff" opacity={cardP} />)}
      {cardP < 1 ? <polygon points={mid.map((q) => q.join(',')).join(' ')} fill="none" stroke={acc} strokeWidth={5} strokeLinejoin="round" opacity={1 - cardP} filter="url(#mglow)" /> : null}
      <g opacity={rowP(1)} transform={`translate(${compass[0]},${compass[1]})`}>
        <circle r={34} fill="rgba(10,15,26,0.6)" stroke="rgba(255,255,255,0.3)" strokeWidth={1.5} />
        <path d={`M ${nDir[0] * 24} ${nDir[1] * 24} L ${-nDir[1] * 8} ${nDir[0] * 8} L ${nDir[1] * 8} ${-nDir[0] * 8} Z`} fill="#E0605A" />
        <path d={`M ${-nDir[0] * 24} ${-nDir[1] * 24} L ${-nDir[1] * 8} ${nDir[0] * 8} L ${nDir[1] * 8} ${-nDir[0] * 8} Z`} fill="rgba(255,255,255,0.8)" />
        <text x={nDir[0] * 50} y={nDir[1] * 50 + 8} textAnchor="middle" fontFamily={SANS} fontWeight={800} fontSize={24} fill="#fff">N</text>
      </g>
    </svg>;
    sheetEl = <>
      <AbsoluteFill style={{opacity: bg * 0.92, background: 'radial-gradient(80% 55% at 50% 46%, rgba(20,28,46,0.72) 0%, rgba(6,9,16,0.93) 70%, rgba(3,5,10,0.97) 100%)'}} />
    </>;
    const rows = (sheet.rows || []).slice(0, 4);
    morph = <>{morph}
      {dims.map((d: any) => <div key={`dl${d.i}`} style={{position: 'absolute', left: d.m[0], top: d.m[1], transform: 'translate(-50%,-50%)', opacity: dP, whiteSpace: 'nowrap',
        fontFamily: SANS, fontWeight: 700, fontSize: 30, color: '#fff', textShadow: '0 2px 10px rgba(0,0,0,0.85)', letterSpacing: '0.02em'}}>{d.e}</div>)}
      <div style={{position: 'absolute', left: 0, right: 0, top: H * 0.065, textAlign: 'center', opacity: cardP, transform: `translateY(${(1 - cardP) * 24}px)`}}>
        <div style={{fontFamily: SANS, fontWeight: 700, fontSize: 30, letterSpacing: '0.22em', textTransform: 'uppercase', color: acc, paddingLeft: '0.22em'}}>{sheet.title || 'Thông tin khu đất'}</div>
        {sheet.value ? <div style={{display: 'flex', justifyContent: 'center', alignItems: 'baseline', gap: 16, marginTop: 4}}>
          <span style={{fontFamily: SANS, fontWeight: 800, fontSize: 196, lineHeight: 0.95, letterSpacing: '-0.03em', ...metalText(METAL.ivory)}}>{sheet.value}</span>
          <span style={{fontFamily: SANS, fontWeight: 800, fontSize: 76, color: acc, textShadow: '0 3px 10px rgba(0,0,0,0.6)'}}>{sheet.unit}</span></div> : null}
        <div style={{width: 120 * cardP, height: 3, borderRadius: 3, background: acc, margin: '22px auto 0'}} />
      </div>
      <div style={{position: 'absolute', left: W * 0.06, right: W * 0.06, top: H * (sheet.rows_y ?? 0.71), display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 18}}>
        {rows.map((r: string[], i: number) => <div key={i} style={{padding: '18px 24px', borderRadius: 22, background: 'linear-gradient(160deg, rgba(30,40,62,0.72), rgba(10,15,26,0.8))',
          border: '1px solid rgba(255,255,255,0.14)', boxShadow: '0 14px 30px rgba(0,0,0,0.4), inset 0 1px 0 rgba(255,255,255,0.1)', opacity: rowP(i + 1),
          transform: `translateY(${(1 - rowP(i + 1)) * 22}px)`}}>
          <div style={{fontFamily: SANS, fontWeight: 600, fontSize: 24, letterSpacing: '0.14em', textTransform: 'uppercase', color: acc}}>{r[0]}</div>
          <div style={{fontFamily: SANS, fontWeight: 800, fontSize: 44, color: '#fff', marginTop: 2}}>{r[1]}</div></div>)}
      </div>
    </>;
  }
  return <AbsoluteFill style={{opacity: o}}>
    {vid({filter: `grayscale(${desat * gs}) brightness(${1 - dim * gs}) contrast(${1 + 0.06 * gs})`})}
    <svg width={W} height={H} style={{position: 'absolute', inset: 0, opacity: sheet && sheet.style !== 'card' ? 1 - sp : 1}}>
      <defs>
        <filter id="psglow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="6" result="b" /><feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge></filter>
        <filter id="psshadow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation={10 + h * 0.15} /></filter>
        <linearGradient id="pswall" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={wc[0]} /><stop offset="1" stopColor={wc[1]} /></linearGradient>
      </defs>
      {h > 0.5 ? <polygon points={rp.map((q: number[]) => `${q[0] + h * 0.25},${q[1] + h * 0.18}`).join(' ')} fill="#000" opacity={0.5 * lp} filter="url(#psshadow)" /> : null}
      {wallQuads.map((w: any) => <g key={w.i}>
        <polygon points={`${w.a[0]},${w.a[1]} ${w.b[0]},${w.b[1]} ${w.b[0]},${w.b[1] - h} ${w.a[0]},${w.a[1] - h}`} fill="url(#pswall)" />
        <polygon points={`${w.a[0]},${w.a[1]} ${w.b[0]},${w.b[1]} ${w.b[0]},${w.b[1] - h} ${w.a[0]},${w.a[1] - h}`} fill="#000" opacity={0.35 * (1 - w.shade)} />
        {walls === 'soil' ? Array.from({length: 3}, (_, s) => <line key={s} x1={w.a[0]} y1={w.a[1] - h * (0.3 + s * 0.22)} x2={w.b[0]} y2={w.b[1] - h * (0.3 + s * 0.22)}
          stroke="rgba(0,0,0,0.25)" strokeWidth={1.5} />) : null}
      </g>)}
    </svg>
    <div style={{position: 'absolute', left: 0, top: 0, width: W, height: H, transform: `translateY(${-h}px)`, clipPath: clip, WebkitClipPath: clip,
      opacity: sheet && sheet.style !== 'card' ? 1 - sp : 1}}>
      {vid({filter: `saturate(${1 + 0.08 * gs}) brightness(${1 + 0.04 * gs})`})}
    </div>
    <svg width={W} height={H} style={{position: 'absolute', inset: 0, opacity: 1 - sp * (sheet && sheet.style !== 'card' ? 1 : 0.75)}}>
      <polygon points={d} fill={acc} fillOpacity={0.04 * after} />
      <polygon points={d} fill="none" stroke={acc} strokeWidth={5} strokeLinejoin="round" strokeDasharray={`${L * dp} ${L}`} filter="url(#psglow)" />
      <polygon points={d} fill="none" stroke="#fff" strokeWidth={4} strokeLinecap="round" strokeDasharray={`${L * 0.04} ${L}`}
        strokeDashoffset={-((L * (dp < 1 ? dp : 1 + (t - draw_at - draw) * 0.25)) % L)} filter="url(#psglow)" />
    </svg>
    {ground ? <div style={{position: 'absolute', left: 0, top: -h, width: W, height: H, transformOrigin: '0 0', opacity: after * (1 - sp),
      transform: `matrix3d(${M[0]},${M[3]},0,${M[6]},${M[1]},${M[4]},0,${M[7]},0,0,1,0,${M[2]},${M[5]},0,${M[8]})`}}>
      <div style={{position: 'absolute', left: centroid(ref)[0], top: centroid(ref)[1], transform: 'translate(-50%,-50%)', textAlign: 'center', whiteSpace: 'nowrap',
        textShadow: '0 2px 14px rgba(0,0,0,0.7)'}}>
        <div style={{...LUX.cap, fontSize: ground.size || 58, color: '#fff', paddingLeft: '0.26em'}}>{ground.text}</div>
        {ground.sub ? <div style={{...LUX.num, fontSize: (ground.size || 58) * 0.72, color: acc}}>{ground.sub}</div> : null}
      </div>
    </div> : null}
    {label ? (() => {
      const la = label_at ?? (lift_at != null ? lift_at + 0.35 : draw_at + draw);
      const pg = spring({frame: frame - la * fps, fps, config: {damping: 14, stiffness: 140, mass: 0.7}});
      const top = Math.min(...up.map((q: number[]) => q[1]));
      return pg > 0.01 ? <div style={{position: 'absolute', left: c[0] + (label.dx || 0), top: top - 6 + (label.dy || 0), transform: 'translate(-50%,-100%)', opacity: 1 - sp}}>
        <GlassPin name={label.name} kicker={label.kicker} meta={label.meta} photo={label.photo} icon={label.icon || 'home'} tone={tone} p={pg} t={t - la} leader={60} />
      </div> : null;
    })() : null}
    {sheetEl}
    {morph}
  </AbsoluteFill>;
};

/**
 * RunTitle — "chữ chạy" for a place / amenity over footage, no box: the gold kicker opens its letter-spacing, the name rises
 * letter by letter out of a mask (blur → sharp), a light sweeps across it, a hairline draws; on exit the letters lift away.
 * Props: name, kicker, x 0.5, y 0.8 (baseline area), align center | left, at, size 96, tone, scrim (soft dark gradient behind).
 */
export const RunTitle: React.FC<P> = ({duration, name = 'Hồ bơi resort', kicker, x = 0.5, y = 0.8, align = 'center', at = 0.05, size = 96, tone = 'ivory', scrim = true}) => {
  const {frame, fps, t, W, H} = useT();
  const acc = ACCENT[tone] || ACCENT.ivory;
  const chars = Array.from(String(name).normalize('NFC'));
  const win = Math.min(0.6, Math.max(0.25, duration * 0.3)); // the whole name is in by ~30 % of the shot, so fast cuts still read
  const step = win / Math.max(1, chars.length), ld = Math.min(0.42, Math.max(0.24, duration * 0.18));
  const outAt = duration - 0.45;
  const kp = lerp(t, at, at + Math.min(0.6, win + 0.15), 0, 1, (q) => smooth(q));
  const lp = lerp(t, at + 0.25, at + 0.9, 0, 1, (q) => smooth(q));
  const sweep = lerp(t, at + 0.1 + win, at + 0.1 + win + 0.7, -0.2, 1.2);
  const ko = 1 - lerp(t, outAt, outAt + 0.3);
  const left = align === 'left';
  return <AbsoluteFill>
    {scrim ? <AbsoluteFill style={{background: `linear-gradient(180deg, rgba(0,0,0,0) ${Math.max(0, y - 0.22) * 100}%, rgba(4,8,16,0.55) ${Math.min(100, (y + 0.06) * 100)}%, rgba(4,8,16,0.7) 100%)`,
      opacity: Math.min(lerp(t, at - 0.1, at + 0.4), 1 - lerp(t, outAt + 0.1, duration))}} /> : null}
    <div style={{position: 'absolute', left: left ? x * W : 0, right: left ? undefined : 0, top: y * H, transform: 'translateY(-100%)', textAlign: left ? 'left' : 'center'}}>
      {kicker ? <div style={{fontFamily: SANS, fontWeight: 700, fontSize: size * 0.3, textTransform: 'uppercase', color: acc, opacity: kp * ko,
        letterSpacing: `${0.05 + 0.25 * kp}em`, paddingLeft: left ? 0 : `${0.05 + 0.25 * kp}em`, textShadow: '0 2px 10px rgba(0,0,0,0.6)', marginBottom: size * 0.08,
        transform: `translateY(${(1 - ko) * -16}px)`}}>{kicker}</div> : null}
      <div style={{display: 'inline-block', position: 'relative', overflow: 'hidden', padding: `${size * 0.08}px 0.04em ${size * 0.16}px`, lineHeight: 1.08}}>
        {chars.map((ch, i) => {
          const a = at + 0.06 + i * step;
          const p = lerp(t, a, a + ld, 0, 1, (q) => 1 - Math.pow(1 - q, 3));
          const shine = Math.max(0, 1 - Math.abs(i / Math.max(1, chars.length - 1) - sweep) / 0.14); // light passing over this letter
          const q2 = lerp(t, outAt + i * step * 0.5, outAt + 0.35 + i * step * 0.5, 0, 1, (q) => q * q);
          return <span key={i} style={{display: 'inline-block', whiteSpace: 'pre', fontFamily: SANS, fontWeight: 800, fontSize: size, letterSpacing: '-0.015em',
            color: shine > 0 ? `rgb(255,${Math.round(255 - 22 * shine)},${Math.round(255 - 70 * shine)})` : '#fff',
            textShadow: `0 4px 18px rgba(0,0,0,0.55)${shine > 0 ? `, 0 0 ${18 * shine}px rgba(255,220,150,${0.9 * shine})` : ''}`, opacity: p * (1 - q2), filter: `blur(${(1 - p) * 10 + q2 * 6}px)`,
            transform: `translateY(${(1 - p) * size * 0.9 - q2 * size * 0.5}px)`}}>{ch}</span>;
        })}
      </div>
      <div style={{width: size * 2.4 * lp, height: 2.5, background: `linear-gradient(90deg, ${left ? acc : 'transparent'}, ${acc}, transparent)`, margin: left ? `${size * 0.02}px 0 0` : `${size * 0.02}px auto 0`,
        opacity: ko}} />
    </div>
  </AbsoluteFill>;
};


// ================================================================ LOCATION REEL pack ("nhập vị trí là ra video", learnt 30/11/2026)
/**
 * SpecSheet — the listing data scene: navy blueprint backdrop, the house photo in a glowing frame on the left, glass cards
 * (icon + kicker + VALUE) sliding in from the right one by one, then a copper price plaque.
 * props: photo, rows [{icon, k, v}], price {kicker, value} | string, title, kicker, at 0.15, step 0.55, price_at
 */
export const SpecSheet: React.FC<P> = ({duration, photo, rows = [], price, title, kicker, at = 0.15, step = 0.55, price_at}) => {
  const {frame, fps, t, W, H} = useT();
  const o = Math.min(interpolate(t, [0, 0.3], [0, 1], CL), exit(frame, fps, duration, 0.3));
  const n = Math.max(1, rows.length);
  const gap = 26, cardH = Math.min(170, (H * 0.5 - (n - 1) * gap) / n);
  const y0 = H * 0.27, photoH = n * cardH + (n - 1) * gap;
  const ph = spring({frame: frame - at * fps, fps, config: {damping: 15, stiffness: 120, mass: 0.8}});
  const pAt = price_at ?? at + 0.4 + n * step;
  const pp = spring({frame: frame - pAt * fps, fps, config: {damping: 11, stiffness: 150, mass: 0.7}});
  const pr = typeof price === 'string' ? {value: price} : price;
  const sweep = ((t * 0.35) % 1.6) - 0.3;
  return <AbsoluteFill style={{opacity: o, background: `radial-gradient(ellipse at 40% 30%, ${RT.bg[0]} 0%, ${RT.bg[1]} 45%, ${RT.bg[2]} 100%)`, overflow: 'hidden'}}>
    <AbsoluteFill style={{backgroundImage: `linear-gradient(${RT.grid} 1.5px, transparent 1.5px), linear-gradient(90deg, ${RT.grid} 1.5px, transparent 1.5px)`,
      backgroundSize: '60px 60px', transform: `translateY(${-t * 12}px)`}} />
    <AbsoluteFill style={{background: `linear-gradient(115deg, transparent ${sweep * 100 - 12}%, ${RT.sweep} ${sweep * 100}%, transparent ${sweep * 100 + 12}%)`}} />
    {title ? <div style={{position: 'absolute', top: H * 0.12, left: 0, right: 0, textAlign: 'center', opacity: lerp(t, 0.1, 0.5), transform: `translateY(${(1 - lerp(t, 0.1, 0.5)) * 20}px)`}}>
      {kicker ? <div style={{fontFamily: SANS, fontWeight: 700, fontSize: 30, letterSpacing: '0.22em', color: RT.kickTitle, textTransform: 'uppercase'}}>{kicker}</div> : null}
      <div style={{fontFamily: SANS, fontWeight: 800, fontSize: 66, color: '#fff', letterSpacing: '-0.01em', textTransform: 'uppercase', marginTop: 6}}>{title}</div>
    </div> : null}
    {photo ? <div style={{position: 'absolute', left: W * 0.065, top: y0, width: W * 0.36, height: photoH, borderRadius: 24, padding: 8,
      background: `linear-gradient(160deg, ${RT.photoEdge[0]}, ${RT.photoEdge[1]})`, boxShadow: `0 0 40px ${RT.photoGlow}, 0 30px 60px rgba(0,0,0,0.55)`,
      opacity: Math.min(1, ph * 1.4), transform: `translateY(${(1 - ph) * 80}px)`}}>
      <div style={{width: '100%', height: '100%', borderRadius: 18, overflow: 'hidden', border: '1.5px solid rgba(200,225,255,0.7)'}}>
        {/\.(mp4|webm|mov)$/i.test(photo) ? <OffthreadVideo src={url(photo)} muted style={{width: '100%', height: '100%', objectFit: 'cover'}} />
          : <Img src={url(photo)} style={{width: '100%', height: '100%', objectFit: 'cover', transform: `scale(${1.15 - 0.1 * Math.min(1, t / duration)})`}} />}
      </div>
    </div> : null}
    {rows.map((r: any, i: number) => {
      const q = spring({frame: frame - (at + 0.35 + i * step) * fps, fps, config: {damping: 14, stiffness: 160, mass: 0.6}});
      const left = photo ? W * 0.47 : W * 0.1, width = photo ? W * 0.47 : W * 0.8;
      const vs = Math.min(44, ((width - cardH * 0.52 - 110) / Math.max(8, String(r.v).length)) * 1.6);
      return <div key={i} style={{position: 'absolute', left, top: y0 + i * (cardH + gap), width, height: cardH, borderRadius: 26, display: 'flex', alignItems: 'center', gap: 22,
        padding: '0 26px', background: `linear-gradient(135deg, ${RT.card[0]} 0%, ${RT.card[1]} 100%)`, border: `2px solid ${RT.cardEdge}`,
        boxShadow: `0 0 ${18 + 10 * q}px ${RT.cardGlow}, inset 0 1px 0 rgba(255,255,255,0.25)`, opacity: Math.min(1, q * 1.5), transform: `translateX(${(1 - q) * 160}px)`}}>
        <div style={{width: cardH * 0.52, height: cardH * 0.52, flex: 'none', borderRadius: 18, display: 'grid', placeItems: 'center', background: 'rgba(255,255,255,0.12)',
          border: '1.5px solid rgba(200,225,255,0.5)'}}><Icon24 name={r.icon || 'check'} size={cardH * 0.28} /></div>
        <div style={{display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0}}>
          <div style={{fontFamily: SANS, fontWeight: 600, fontSize: 25, color: RT.cardText}}>{r.k}</div>
          <div style={{fontFamily: SANS, fontWeight: 800, fontSize: vs, color: '#fff', textTransform: 'uppercase', whiteSpace: 'nowrap', letterSpacing: '0.005em'}}>{r.v}</div>
        </div>
      </div>;
    })}
    {pr && pr.value ? <div style={{position: 'absolute', left: 0, right: 0, top: y0 + photoH + 70, display: 'flex', justifyContent: 'center'}}>
      <div style={{padding: '18px 56px 22px', borderRadius: 20, textAlign: 'center', background: `linear-gradient(180deg, ${RT.plaque[0]} 0%, ${RT.plaque[1]} 60%, ${RT.plaque[2]} 100%)`,
        border: `2px solid ${RT.plaqueEdge}`, boxShadow: `0 20px 44px rgba(0,0,0,0.55), 0 0 30px ${RT.frameGlow}`, opacity: Math.min(1, pp * 1.4),
        transform: `scale(${0.6 + 0.4 * pp})`, position: 'relative', overflow: 'hidden'}}>
        {pr.kicker ? <div style={{fontFamily: SANS, fontWeight: 700, fontSize: 24, letterSpacing: '0.16em', color: RT.plaqueKick, textTransform: 'uppercase'}}>{pr.kicker}</div> : null}
        <div style={{fontFamily: SANS, fontWeight: 800, fontSize: 84, lineHeight: 1.05, textTransform: 'uppercase', ...metalText(METAL.ivory)}}>{pr.value}</div>
        <div style={{position: 'absolute', top: 0, bottom: 0, width: 120, left: `${(((t - pAt) * 0.8) % 1.4) * 100 - 20}%`, transform: 'skewX(-20deg)',
          background: 'linear-gradient(90deg, transparent, rgba(255,255,255,0.35), transparent)'}} />
      </div>
    </div> : null}
  </AbsoluteFill>;
};

/**
 * PriceCompare — overlay: market price card (crossed out with a red X) » offer price card, at the bottom of a map shot.
 * props: old {k, v, note}, new {k, v, note}, at 0.2, y 0.8
 */
export const PriceCompare: React.FC<P> = ({duration, old: oldP = {k: 'Giá thị trường', v: '25+ TỶ'}, new: newP = {k: 'Giá chào bán', v: '21,5 TỶ'}, at = 0.2, y = 0.8}) => {
  const {frame, fps, t, W, H} = useT();
  const o = exit(frame, fps, duration, 0.3);
  const a = spring({frame: frame - at * fps, fps, config: {damping: 13, stiffness: 160, mass: 0.6}});
  const x = lerp(t, at + 0.55, at + 1.0);
  const b = spring({frame: frame - (at + 1.2) * fps, fps, config: {damping: 10, stiffness: 150, mass: 0.7}});
  const box = (pp: number, d: any, hot: boolean) => <div style={{width: W * 0.34, padding: '22px 10px 26px', borderRadius: 20, textAlign: 'center', position: 'relative',
    background: hot ? `linear-gradient(180deg, ${RT.hot[0]} 0%, ${RT.hot[1]} 100%)` : `linear-gradient(180deg, ${RT.old[0]} 0%, ${RT.old[1]} 100%)`,
    border: hot ? `3px solid ${RT.hotEdge}` : '2px solid rgba(255,255,255,0.35)', boxShadow: hot ? `0 0 36px ${RT.hotGlow}, 0 20px 40px rgba(0,0,0,0.5)` : '0 16px 30px rgba(0,0,0,0.5)',
    opacity: Math.min(1, pp * 1.5), transform: `scale(${0.7 + 0.3 * pp})`}}>
    <div style={{display: 'flex', justifyContent: 'center'}}><Icon24 name="money" size={40} /></div>
    <div style={{fontFamily: SANS, fontWeight: 600, fontSize: 26, color: 'rgba(255,255,255,0.85)', marginTop: 6}}>{d.k}</div>
    <div style={{fontFamily: SANS, fontWeight: 800, fontSize: 76, lineHeight: 1.05, color: '#fff'}}>{d.v}</div>
    {d.note ? <div style={{fontFamily: SANS, fontWeight: 700, fontSize: 28, color: RT.note}}>{d.note}</div> : null}
  </div>;
  const x1 = x < 0.5 ? x * 2 : 1, x2 = x < 0.5 ? 0 : (x - 0.5) * 2;
  return <AbsoluteFill style={{opacity: o, pointerEvents: 'none'}}>
    <AbsoluteFill style={{background: `linear-gradient(180deg, transparent ${y * 100 - 22}%, rgba(4,8,18,0.75) ${y * 100 + 4}%)`, opacity: a}} />
    <div style={{position: 'absolute', left: 0, right: 0, top: H * y, transform: 'translateY(-50%)', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: W * 0.03}}>
      <div style={{position: 'relative'}}>{box(a, oldP, false)}
        <svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none" style={{position: 'absolute', inset: 0, overflow: 'visible'}}>
          {x1 > 0 ? <line x1={10} y1={12} x2={10 + 80 * x1} y2={12 + 76 * x1} stroke="#FF3B3B" strokeWidth={9} strokeLinecap="round" vectorEffect="non-scaling-stroke" /> : null}
          {x2 > 0 ? <line x1={90} y1={12} x2={90 - 80 * x2} y2={12 + 76 * x2} stroke="#FF3B3B" strokeWidth={9} strokeLinecap="round" vectorEffect="non-scaling-stroke" /> : null}
        </svg></div>
      <div style={{display: 'flex', gap: 2, opacity: a}}>{[0, 1, 2].map((i) => <div key={i} style={{fontFamily: SANS, fontWeight: 800, fontSize: 64, color: RT.chev,
        opacity: 0.3 + 0.7 * Math.max(0, Math.sin(t * 5 - i * 0.8))}}>›</div>)}</div>
      {box(b, newP, true)}
    </div>
  </AbsoluteFill>;
};

/**
 * ReelCaption — voice-over captions for the location reel: chunks [{t0, t1, text}] (seconds), one line at a time, big bold
 * white with a dark halo, words with a digit in gold; pops in per chunk. y 0.7, size 60.
 */
export const ReelCaption: React.FC<P> = ({chunks = [], y = 0.7, size = 60}) => {
  const {t, W, H} = useT();
  const c = chunks.find((q: any) => t >= q.t0 && t < q.t1);
  if (!c) return null;
  const p = lerp(t, c.t0, c.t0 + 0.14);
  return <AbsoluteFill style={{pointerEvents: 'none'}}>
    <div style={{position: 'absolute', left: W * 0.06, right: W * 0.06, top: H * (c.y ?? y), transform: `translateY(-50%) scale(${0.92 + 0.08 * p})`, opacity: p,
      textAlign: 'center', fontFamily: SANS, fontWeight: 800, fontSize: size, lineHeight: 1.18, color: '#fff',
      textShadow: '0 0 3px rgba(0,0,0,0.95), 0 3px 10px rgba(0,0,0,0.85), 0 0 26px rgba(0,0,0,0.6)'}}>
      {String(c.text).split(' ').map((w: string, i: number) => <span key={i} style={/\d/.test(w) ? {color: RT.digit} : undefined}>{w}{' '}</span>)}
    </div>
  </AbsoluteFill>;
};

/**
 * LocationReel — one render for a whole location video: scenes [{comp, at, dur, props}] play in order (each comp gets
 * its own clock), layers [{comp, at, dur, props}] sit on top (PriceCompare, StatTitle…), flashes [t] = short white flashes
 * on the big cuts, badge {text, sub} = a small brand plate top-left.
 */
export const LocationReel: React.FC<P> = ({scenes = [], layers = [], flashes = [], badge, xfade = 0.6}) => {
  const {fps, t, H} = useT();
  const seq = (it: any, i: number, key: string, list: any[]) => {
    const C = ESTATE_COMPS[it.comp];
    if (!C) return null;
    // scenes overlap by xfade: the next one dissolves in over this one (no dip to black, no white flash)
    const ext = key === 's' && i < list.length - 1 ? xfade : 0;
    const fadeIn = key === 's' && i > 0 ? xfade : 0;
    const d = it.dur + ext;
    const local = t - it.at;
    const op = fadeIn ? Math.min(1, Math.max(0, local / fadeIn)) : 1;
    return <Sequence key={key + i} from={Math.round(it.at * fps)} durationInFrames={Math.max(1, Math.round(d * fps))} layout="absolute-fill">
      <AbsoluteFill style={{opacity: op * op * (3 - 2 * op)}}><C {...(it.props || {})} duration={d} /></AbsoluteFill>
    </Sequence>;
  };
  const fl = flashes.reduce((m: number, f: number) => Math.max(m, Math.abs(t - f) < 0.12 ? 1 - Math.abs(t - f) / 0.12 : 0), 0);
  return <AbsoluteFill style={{background: '#000'}}>
    {scenes.map((s: any, i: number) => seq(s, i, 's', scenes))}
    {layers.map((s: any, i: number) => seq(s, i, 'l', layers))}
    {fl > 0 ? <AbsoluteFill style={{background: '#fff', opacity: fl * 0.8}} /> : null}
    {badge ? <div style={{position: 'absolute', top: H * 0.05, left: 50, display: 'flex', flexDirection: 'column', padding: '10px 22px', borderRadius: 14,
      background: 'rgba(6,12,26,0.6)', border: '1px solid rgba(255,255,255,0.18)'}}>
      <div style={{fontFamily: SANS, fontWeight: 800, fontSize: 30, color: '#fff'}}>{badge.text}</div>
      {badge.sub ? <div style={{fontFamily: SANS, fontWeight: 600, fontSize: 22, color: '#FFD98A'}}>{badge.sub}</div> : null}
    </div> : null}
  </AbsoluteFill>;
};

export const ESTATE_COMPS: Record<string, React.FC<any>> = {GeoMap, Building3D, FloorPlan2D, LotCard, GlobeIntro, KnockoutText, InvertTitle, LensFlare, TrackedPlot, LuxLabel, StatTitle, StepTimeline, CtaChecklist, TagLabel, PlotSpotlight, RunTitle, SpecSheet, PriceCompare, LocationReel, ReelCaption};
