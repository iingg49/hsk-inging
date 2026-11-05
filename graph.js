/* ──────────────────────────────────────────────────────────────────────────
   graph.js — WordGraph : ฟองคำแบบ force-directed สามระดับ
   ระดับ 1 clusters  ก้อนหมวดคำ (d3.pack สองชั้น: ก้อนใหญ่ → ฟองคำเล็กอัดอยู่ข้างใน)
   ระดับ 2 cluster   ซูมเข้าก้อน ฟองขยายแล้วตกลงมากองด้วยแรงโน้มถ่วง
   ระดับ 3 focus     เครือข่ายคำ คำกลาง + คำที่เชื่อมโยง (ข้ามหมวดได้) กางต่อได้
   ต้องโหลดหลัง d3 v7 สร้าง global window.WordGraph

   WordGraph.mount(svg, { words, links, colorOf, onSelect, onLevel, reduced,
                          groupBy:'rad'|'lv'|'pos',     // ค่าเริ่มต้น 'rad'
                          comps, chars,                 // comps.json / chars.json ใช้ตั้งป้ายราก (ไม่ส่งมาจะโหลด data/*.json เอง)
                          hud:true })                   // false = ไม่วาด breadcrumb/ปุ่มสลับ/ตัวนับใน SVG (ปุ่มโหลดเพิ่มกับคำอธิบายสีเส้นยังอยู่)
   WordGraph.clusters(groupBy)  ระดับ 1      WordGraph.openCluster(key)  ระดับ 2      WordGraph.focus(wordIndex)  ระดับ 3
   WordGraph.back() → true ถ้าถอยได้จริง / false ถ้าอยู่บนสุด (กด Escape ก็เรียกตัวเดียวกัน)
   WordGraph.loadMore() · .resize() · .destroy() · .state() · .audit() (ใช้ทดสอบ)
   onLevel(state) เรียกทุกครั้งที่สถานะเปลี่ยน:
     { level:'clusters'|'cluster'|'focus', groupBy, clusterKey, clusterLabel, wordIndex, shown, hidden, linksShown }
   ระดับ 1: shown = ฟองคำเล็กที่วาดจริง, hidden = คำที่ไม่ได้วาด (มี clusters, total เพิ่มมาด้วย)
   ระดับ 2: shown = คำที่ตกลงมาแล้ว, hidden = คำที่ซ่อนเพราะพื้นที่ไม่พอ
   ระดับ 3: shown = คำในเครือข่าย, hidden = คำเชื่อมโยงของคำกลางที่ยังไม่ได้กางออก, linksShown = เส้นที่เห็น

   มือถือ (เวทีกว้าง <= NARROW_W): ตัวอักษรป้ายก้อน/พิล >= 13px, ฟองและปุ่มกดได้ >= 44px, ก้อนที่ป้ายไม่พอที่จะอ่านออกยุบเข้า "อื่น ๆ"
     ค่าทั้งหมดอยู่ที่หัวข้อ "จอแคบ / จอสัมผัส" ด้านล่าง จอใหญ่ไม่เปลี่ยน
   นิ้ว: ปัดแนวตั้ง = เลื่อนหน้า, ลากแนวนอนบนฟอง = ลากฟอง, แตะ = click (ดูหัวข้อ "นิ้วกับเมาส์")
   ────────────────────────────────────────────────────────────────────────── */
(function (global) {
'use strict';

/* ═════ ค่าที่ปรับได้ (ปรับตรงนี้ที่เดียว) ═════ */
const RAD_MIN_WORDS = 55;   // รากที่มีคำน้อยกว่านี้ยุบเข้าก้อน "รากอื่น ๆ"
const POS_MIN_WORDS = 80;   // ชนิดคำที่มีคำน้อยกว่านี้ยุบเข้าก้อน "อื่น ๆ"
const FS_MIN = 14;          // ตัวอักษรในฟองระดับ 2/3 ห้ามเล็กกว่านี้ (px)
const FS_MIN_L1 = 11;       // ฟองเล็กในก้อน (ระดับ 1) จะใส่ตัวอักษรก็ต่อเมื่อใหญ่ถึงขนาดนี้
const FIT = 0.86;           // สัดส่วนที่ตัวอักษรกินพื้นที่วงกลม (กันล้นขอบ)
const SIZE_RATIO = 3;       // ฟองที่ใช้บ่อยสุด : น้อยสุด ในภาพเดียวกัน (รัศมี)
const SAT_RATIO = 2.4;      // ระดับ 3: ฟองรอบข้างใหญ่สุด : เล็กสุด ส่วนฟองกลางใหญ่กว่านั้น
const CENTER_RATIO = 3.2;   // ระดับ 3: ฟองกลาง : ฟองรอบข้างเล็กสุด
const RANK_CAP = 60000;     // อันดับที่ใหญ่กว่านี้ถือว่าเท่ากัน (ใช้คำนวณสเกล log)
const L1_FILL = 0.54;       // สัดส่วนพื้นที่ที่ก้อนทั้งหมดกินในหน้าแรก (เกิน ~0.6 วงกลมจะซ้อนกัน)
const L1_RMIN = 30;         // รัศมีก้อนเล็กสุด (ต้องพอใส่ป้ายสามบรรทัด)
const L1_SLACK = 0.7;       // ก้อนขนาดเล็กสุดทั้งหมดกินพื้นที่ได้ไม่เกินสัดส่วนนี้ของงบ ที่เหลือไว้ให้ก้อนใหญ่โตตามจำนวนคำ
const L1_DOTS_MAX = 150;    // ฟองเล็กในก้อนหนึ่งก้อนมากสุด
const L2_FILL = 0.6;        // ระดับ 2: สัดส่วนพื้นที่ที่กองฟองกิน (กองสูงราว 70% ของเวที ไม่ล้นจอ)
const L2_MAX = 600;         // ระดับ 2: โหลดเพิ่มได้รวมไม่เกินนี้ต่อก้อน
const L3_RING1_MAX = 18;    // ระดับ 3: คำรอบข้างชั้นแรกมากสุด
const L3_EXPAND = 8;        // ระดับ 3: คำที่เพิ่มต่อการคลิกหนึ่งครั้ง
const L3_NET_MAX = 64;      // ระดับ 3: คำในเครือข่ายรวมมากสุด
const L3_FILL = 0.5;        // ระดับ 3: สัดส่วนพื้นที่ที่ฟองกินได้
const GRAVITY = 0.55, REST_FLOOR = 0.42, REST_WALL = 0.5, REST_PAIR = 0.15;   // แรงโน้มถ่วง และความเด้งของพื้น/ผนัง/ฟองชนฟอง
const SIM_DT = 1000 / 60;

/* ── จอแคบ / จอสัมผัส (มือถือ) ──
   ค่าด้านล่างใช้เมื่อเวทีกว้าง <= NARROW_W (narrow) หรืออุปกรณ์ชี้แบบ coarse (touch) เท่านั้น
   จอใหญ่ใช้ค่าด้านบนเหมือนเดิมทุกประการ — ถ้าจะปรับความอ่านออก/กดโดนบนมือถือ ให้ปรับตรงนี้ที่เดียว */
const MIN_W = 240;          // ความกว้างเวทีต่ำสุดที่ใช้คำนวณ (เดิม 320 ทำให้เวที 284px ถูกย่อ 11% ทั้งตัวอักษรและเป้าแตะ)
const NARROW_W = 480;       // เวทีกว้างไม่เกินนี้ = จอมือถือ
const TAP_MIN = 44;         // เป้าแตะต่ำสุด (px, เส้นผ่านศูนย์กลางฟอง/ความสูงปุ่ม) ตามแนวทาง iOS/Android
const LAB_FS_MIN = 13;      // ระดับ 1: ตัวอักษรป้ายบนก้อน (และตัวอักษรในฟองจิ๋วถ้ามี) ห้ามเล็กกว่านี้ (px)
const L1_RMIN_NARROW = 34;  // ระดับ 1: รัศมีก้อนเล็กสุด ที่ป้ายสามบรรทัดขนาด LAB_FS_MIN ยังไม่ล้นขอบ (ก้อนที่เหลือยุบเข้า "อื่น ๆ")
const HUD_FS_NARROW = 13;   // ตัวอักษรพิล HUD / คำอธิบายสีเส้น (px)
const HUD_H_NARROW = 26;    // ความสูงพิลที่ไม่ใช่ปุ่ม (px) — ปุ่มบนจอสัมผัสสูง TAP_MIN

const TYPES = [   // short = ป้ายสั้นสำหรับจอแคบ (สี่ป้ายต้องลงสองแถวในความกว้าง ~260px)
  { bit: 1, key: 'char', label: 'ใช้ตัวอักษรร่วมกัน', short: 'ตัวอักษรร่วม', color: 'var(--wg-char, var(--accent, #d93a1f))' },
  { bit: 2, key: 'comp', label: 'ส่วนประกอบร่วมกัน', short: 'ส่วนประกอบร่วม', color: 'var(--wg-comp, var(--l4, #7c3aed))' },
  { bit: 4, key: 'root', label: 'รากเดียวกัน', short: 'รากเดียวกัน', color: 'var(--wg-root, var(--l1, #0d9488))' },
  { bit: 8, key: 'sent', label: 'อยู่ประโยคเดียวกัน', short: 'ประโยคเดียวกัน', color: 'var(--wg-sent, var(--l7, #92754a))' }
];
const POS_TH = { n: 'คำนาม', v: 'คำกริยา', a: 'คำคุณศัพท์', d: 'คำวิเศษณ์', vn: 'กริยา/นาม', an: 'คุณศัพท์/นาม',
  ad: 'คุณศัพท์/วิเศษณ์', m: 'คำบอกจำนวน', q: 'ลักษณนาม', mq: 'จำนวน+ลักษณนาม', qv: 'ลักษณนามกริยา',
  qt: 'ลักษณนามเวลา', r: 'สรรพนาม', p: 'บุพบท', c: 'สันธาน', cc: 'สันธานคู่', u: 'คำช่วย', y: 'คำลงท้าย',
  e: 'คำอุทาน', o: 'คำเลียนเสียง', t: 'คำบอกเวลา', tg: 'หน่วยคำเวลา', f: 'คำบอกทิศ', s: 'คำบอกสถานที่',
  b: 'คำจำแนก', z: 'คำบอกสภาพ', l: 'สำนวน', g: 'หน่วยคำ', h: 'คำนำหน้า', k: 'คำต่อท้าย', nr: 'ชื่อคน',
  ns: 'ชื่อสถานที่', nt: 'ชื่อองค์กร', nz: 'วิสามานยนาม' };
const LV_NAME = { 0: 'นอกเกณฑ์', 1: 'เริ่มต้น', 2: 'พื้นฐาน', 3: 'กลาง', 4: 'กลางสูง', 5: 'สูง', 6: 'สูงมาก', 7: 'ขั้นสูง' };
/* รากเส้นเดี่ยวที่ comps.json/chars.json ไม่มี */
const STROKE_RAD = { '丨': ['gǔn', 'vertical line'], '丶': ['zhǔ', 'dot'] };

const SVGNS = 'http://www.w3.org/2000/svg';
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const fmt = n => Math.round(n).toLocaleString('en-US');

let G = null;   // อินสแตนซ์ที่ mount อยู่ (มีได้หนึ่งอัน)

/* ═════ CSS (ฉีดครั้งเดียว ใช้ตัวแปรของหน้าเว็บทั้งหมด) ═════ */
const CSS = `
.wg-svg{-webkit-user-select:none;user-select:none;-webkit-tap-highlight-color:transparent}
.wg-svg text{font-family:var(--ui,system-ui,sans-serif)}
.wg-svg .wg-cn{font-family:var(--cn,"Noto Serif SC","Songti SC","Microsoft YaHei",serif);font-weight:600;text-anchor:middle;dominant-baseline:central;pointer-events:none}
.wg-node,.wg-cl{cursor:pointer;outline:none}
.wg-node .wg-c{stroke:var(--surface,#fff);stroke-width:2;vector-effect:non-scaling-stroke}
.wg-node.wg-ctr .wg-c{stroke:var(--ink,#121620);stroke-width:3.5}
.wg-node:hover .wg-c,.wg-node:focus-visible .wg-c{stroke:var(--ink,#121620);stroke-width:3}
.wg-node .wg-ring{fill:none;stroke:var(--accent,#d93a1f);stroke-width:3;vector-effect:non-scaling-stroke;display:none}
.wg-node.wg-cur .wg-ring{display:block}
.wg-clc{fill:var(--surface,#fff);stroke:var(--line-2,#ccd2e2);stroke-width:1.6;vector-effect:non-scaling-stroke}
.wg-cl.wg-oth .wg-clc{stroke-dasharray:5 5}
.wg-cl:hover .wg-clc,.wg-cl:focus-visible .wg-clc{stroke:var(--accent,#d93a1f);stroke-width:2.6}
.wg-plate{fill:var(--surface,#fff);pointer-events:none}
.wg-lab{fill:var(--ink,#121620);stroke:var(--surface,#fff);stroke-width:4;stroke-linejoin:round;paint-order:stroke fill;pointer-events:none;text-anchor:middle;dominant-baseline:central}
.wg-lab.wg-sub{fill:var(--ink-2,#4e576b);stroke-width:3.4}
.wg-hud{pointer-events:none}
.wg-pill rect{fill:color-mix(in srgb,var(--surface,#fff) 90%,transparent);stroke:var(--line,#e0e4ef);stroke-width:1}
.wg-pill text{fill:var(--ink-2,#4e576b);font-size:12px;dominant-baseline:central}
.wg-pill.wg-strong text{fill:var(--ink,#121620)}
.wg-num text{font-variant-numeric:tabular-nums}
.wg-btn{pointer-events:auto;cursor:pointer;outline:none}
.wg-btn:hover rect,.wg-btn:focus-visible rect{stroke:var(--accent,#d93a1f)}
.wg-btn:focus-visible rect{stroke-width:2}
.wg-btn.wg-on rect{fill:var(--ink,#121620);stroke:var(--ink,#121620)}
.wg-btn.wg-on text{fill:var(--surface,#fff)}
.wg-btn.wg-go rect{fill:var(--accent,#d93a1f);stroke:var(--accent,#d93a1f)}
.wg-btn.wg-go text{fill:var(--surface,#fff);font-weight:600}
.wg-scroll{fill:var(--line-2,#ccd2e2);opacity:.9}
`;
function injectStyle() {
  if (document.getElementById('wg-style')) return;
  const s = document.createElement('style'); s.id = 'wg-style'; s.textContent = CSS;
  document.head.appendChild(s);
}

/* ═════ ตัวช่วย ═════ */
function sv(tag, attrs, parent) {
  const e = document.createElementNS(SVGNS, tag);
  if (attrs) for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(e);
  return e;
}
const rankOf = i => { const r = G.words[i][8]; return r > 0 ? r : RANK_CAP; };
const lgRank = r => Math.log(clamp(r, 1, RANK_CAP));

/* วางตัวอักษรในวงกลม: lines = บรรทัด, k = ขนาดฟอนต์ต่อรัศมีหน่วย (fs = k·r) */
function fitInfo(word) {
  let f = G.fitCache.get(word);
  if (f) return f;
  const ch = Array.from(word), n = ch.length;
  let lines;
  if (n <= 3) lines = [ch.join('')];
  else { const h = Math.ceil(n / 2); lines = [ch.slice(0, h).join(''), ch.slice(h).join('')]; }
  const L = Math.max.apply(null, lines.map(s => Array.from(s).length)), m = lines.length;
  f = { lines, k: Math.min(2 * FIT / Math.sqrt(L * L + m * m), 1.08) };
  G.fitCache.set(word, f);
  return f;
}
const floorR = i => FS_MIN / fitInfo(G.words[i][0]).k;   // รัศมีต่ำสุดที่ตัวอักษรยังอ่านออก

/* สเกล log ของอันดับ → รัศมี (อันดับน้อย = ใช้บ่อย = ใหญ่) */
function rankScale(ranks, rLo, rHi) {
  let lo = Infinity, hi = -Infinity;
  ranks.forEach(r => { const l = lgRank(r); if (l < lo) lo = l; if (l > hi) hi = l; });
  const span = hi - lo;
  const f = r => span < 1e-6 ? (rLo + rHi) / 2 : rLo + (rHi - rLo) * clamp((hi - lgRank(r)) / span, 0, 1);
  f.lo = lo; f.hi = hi;
  return f;
}

/* ใส่ได้กี่ฟอง: เลือกจำนวนมากสุดที่พื้นที่รวม (รวมระยะห่าง) ไม่เกินงบ — ไม่ลดขนาดฟอง */
function fitCount(sorted, A, fill, rLo, maxN) {
  const budget = fill * A.w * A.h, pad = 3;
  const n = Math.min(sorted.length, maxN);
  if (!n) return 0;
  const lg = [], fl = [];
  for (let k = 0; k < n; k++) { lg.push(lgRank(rankOf(sorted[k]))); fl.push(floorR(sorted[k])); }
  const lo = lg[0];
  const area = N => {
    const hi = lg[N - 1], span = hi - lo;
    let s = 0;
    for (let k = 0; k < N; k++) {
      const t = span < 1e-6 ? .5 : (hi - lg[k]) / span;
      const r = Math.max(rLo + (SIZE_RATIO - 1) * rLo * t, fl[k]) + pad;
      s += Math.PI * r * r;
    }
    return s;
  };
  let a = 1, b = n;
  while (a < b) { const m = (a + b + 1) >> 1; if (area(m) <= budget) a = m; else b = m - 1; }
  return a;
}

/* สีตัวอักษรบนฟอง: คำนวณความต่างจากสีพื้นจริงตามธีมปัจจุบัน (เลือกขาวหรือเกือบดำ) */
function resolveRGB(color) {
  if (G.rgbCache.has(color)) return G.rgbCache.get(color);
  let rgb = null;
  try {
    G.probe.style.fill = color;
    const s = getComputedStyle(G.probe).fill || '';
    let m = s.match(/rgba?\(([^)]+)\)/);
    if (m) { const p = m[1].split(/[\s,\/]+/).filter(Boolean).map(parseFloat); rgb = [p[0], p[1], p[2]]; }
    else if ((m = s.match(/color\(srgb\s+([^)]+)\)/))) { const p = m[1].split(/\s+/).map(parseFloat); rgb = [p[0] * 255, p[1] * 255, p[2] * 255]; }
  } catch (e) { rgb = null; }
  G.rgbCache.set(color, rgb);
  return rgb;
}
function textOn(color) {
  const c = resolveRGB(color);
  if (!c) return '#fff';
  const lin = v => { v /= 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); };
  const L = .2126 * lin(c[0]) + .7152 * lin(c[1]) + .0722 * lin(c[2]);
  return 1.05 / (L + .05) >= (L + .05) / .0549 ? '#fff' : '#0b0f1a';
}

/* ═════ เครือข่ายคำ: links.adj + ย้อนทิศ, ถอยไปใช้ตัวอักษรร่วมเมื่อไม่มี links ═════ */
function prepLinks() {
  G.nbCache = new Map(); G.adj = null; G.rev = null; G.charIdx = null;
  const adj = G.links && G.links.adj;
  if (adj) {
    G.adj = adj; G.rev = new Map();
    for (const k in adj) {
      const i = +k, a = adj[k];
      for (let q = 0; q < a.length; q++) {
        const j = a[q][0]; let r = G.rev.get(j);
        if (!r) G.rev.set(j, r = []);
        r.push([i, a[q][1], a[q][2]]);
      }
    }
  } else {
    G.charIdx = new Map();
    G.words.forEach((w, i) => {
      new Set(Array.from(w[0])).forEach(c => { let a = G.charIdx.get(c); if (!a) G.charIdx.set(c, a = []); a.push(i); });
    });
  }
}
function nb(i) {
  let c = G.nbCache.get(i);
  if (c) return c;
  const m = new Map(), N = G.words.length;
  const add = (j, mask, w) => {
    if (j === i || j < 0 || j >= N) return;
    const o = m.get(j);
    if (o) { o[0] |= mask; if (w > o[1]) o[1] = w; } else m.set(j, [mask, w]);
  };
  if (G.adj) {
    (G.adj[i] || []).forEach(e => add(e[0], e[1], e[2]));
    (G.rev.get(i) || []).forEach(e => add(e[0], e[1], e[2]));
  } else {
    const mine = new Set(Array.from(G.words[i][0])), cnt = new Map();
    mine.forEach(ch => (G.charIdx.get(ch) || []).forEach(j => { if (j !== i) cnt.set(j, (cnt.get(j) || 0) + 1); }));
    cnt.forEach((n, j) => {
      const other = new Set(Array.from(G.words[j][0])).size;
      add(j, 1, Math.round(100 * n / Math.max(mine.size, other)));
    });
  }
  const list = [];
  m.forEach((v, j) => list.push([j, v[0], v[1]]));
  list.sort((a, b) => b[2] - a[2] || rankOf(a[0]) - rankOf(b[0]));
  c = { list, map: m };
  G.nbCache.set(i, c);
  return c;
}

/* ═════ การจัดกลุ่ม ═════ */
function shortDef(def, max) {
  if (!def) return '';
  let s = String(def).split(/[;(]/)[0].trim();
  if (s.length > max) {
    const cut = s.lastIndexOf(',', max);
    s = cut > 8 ? s.slice(0, cut) : s.slice(0, max - 1).trim() + '…';
  }
  return s;
}
function radInfo(key) {
  const c = (G.comps && G.comps[key]) || (G.chars && G.chars[key]) || null;   // comps ก่อน แล้วค่อย chars
  if (c && (c.py || c.def)) return { py: c.py || '', def: c.def || '' };
  if (STROKE_RAD[key]) return { py: STROKE_RAD[key][0], def: STROKE_RAD[key][1] };
  return { py: '', def: '' };
}
function labelFor(by, key, count, other) {
  const L = { l1: '', l2: '', l3: fmt(count) + ' คำ', full: '', glyph: false, short: '' };
  if (by === 'rad') {
    if (other) { L.l1 = 'อื่น ๆ'; L.l2 = 'รากที่เหลือ'; L.full = 'รากอื่น ๆ'; L.short = 'รากอื่น ๆ'; }
    else {
      const r = radInfo(key);
      L.l1 = key; L.glyph = true; L.l2 = shortDef(r.def, 24);
      L.full = (key + ' ' + r.py + ' ' + shortDef(r.def, 40)).trim(); L.short = (key + ' ' + shortDef(r.def, 16)).trim();
    }
  } else if (by === 'lv') {
    const lvn = key === '7' ? '7-9' : key;
    L.l1 = key === '0' ? 'นอก HSK' : 'HSK ' + lvn; L.l2 = LV_NAME[key] || '';
    L.full = key === '0' ? 'นอกเกณฑ์ HSK 3.0' : 'HSK 3.0 ระดับ ' + lvn; L.short = L.l1;
  } else {
    if (other) { L.l1 = 'อื่น ๆ'; L.l2 = 'ชนิดคำที่เหลือ'; L.full = 'ชนิดคำอื่น ๆ'; L.short = 'ชนิดคำอื่น ๆ'; }
    else if (key === '_none') { L.l1 = '—'; L.l2 = 'ไม่ระบุชนิด'; L.full = 'ไม่ระบุชนิดคำ'; L.short = 'ไม่ระบุชนิด'; }
    else { L.l1 = key; L.l2 = POS_TH[key] || ''; L.full = key + ' ' + (POS_TH[key] || ''); L.short = L.full.trim(); }
  }
  return L;
}
function getGroups(by) {
  if (G.groupCache[by]) return G.groupCache[by];
  const keyOf = by === 'rad' ? w => w[7] || '_none' : by === 'lv' ? w => String(w[4] | 0) : w => (w[6] && w[6][0]) || '_none';
  const min = by === 'rad' ? RAD_MIN_WORDS : by === 'pos' ? POS_MIN_WORDS : 0;
  const buckets = new Map();
  G.words.forEach((w, i) => { const k = keyOf(w); let a = buckets.get(k); if (!a) buckets.set(k, a = []); a.push(i); });
  const groups = []; let rest = [];
  buckets.forEach((idx, key) => { if (idx.length >= min) groups.push({ key, idx }); else rest = rest.concat(idx); });
  const byRank = (a, b) => rankOf(a) - rankOf(b);
  groups.forEach(g => { g.idx.sort(byRank); g.count = g.idx.length; g.other = false; });
  groups.sort((a, b) => b.count - a.count);
  if (rest.length) { rest.sort(byRank); groups.push({ key: '_other', idx: rest, count: rest.length, other: true }); }
  groups.forEach(g => { g.label = labelFor(by, g.key, g.count, g.other); });
  G.groupCache[by] = groups;
  return groups;
}
/* ถ้าพื้นที่ไม่พอสำหรับก้อนทั้งหมด ยุบก้อนท้าย ๆ เข้า "อื่น ๆ" (ไม่ลดขนาดจนป้ายอ่านไม่ออก) */
function fitGroups(by, A) {
  const all = getGroups(by), rmin = l1RMin(A);
  const maxK = Math.max(3, Math.floor(L1_SLACK * L1_FILL * A.w * A.h / (Math.PI * (rmin + 4) * (rmin + 4))));
  if (all.length <= maxK) return all;
  const keep = all.filter(g => !g.other).slice(0, maxK - 1);
  const dropped = all.filter(g => g.other || keep.indexOf(g) < 0);
  let idx = []; dropped.forEach(g => { idx = idx.concat(g.idx); });
  idx.sort((a, b) => rankOf(a) - rankOf(b));
  const og = { key: '_other', idx, count: idx.length, other: true };
  og.label = labelFor(by, '_other', og.count, true);
  return keep.concat([og]);
}

/* ═════ พื้นที่ใช้งาน ═════ */
/* ขนาด HUD ตามจอ: fs = ตัวอักษรพิล, h = ความสูงพิลทั่วไป, tapH = ความสูงปุ่ม (บนจอสัมผัสสูง TAP_MIN)
   r1/count/more = y ของบรรทัดบนสุด/ตัวนับ/ปุ่มโหลดเพิ่ม, top = ขอบบนของเวที (จอกว้าง >= 640 ได้ค่าเดิมทุกตัว) */
function hudM() {
  const fs = G.narrow ? HUD_FS_NARROW : 12, h = G.narrow ? HUD_H_NARROW : 22, tapH = G.touch ? TAP_MIN : 22;
  const stack = G.W < 640;   // จอแคบกว่า 640: ตัวนับลงมาอยู่บรรทัดที่สอง
  const r1 = 10, count = stack ? r1 + tapH + 8 : 10, more = stack ? count + h + 6 : 38;
  return { fs, h, tapH, stack, r1, count, more, top: stack ? count + h + 22 : 52 };
}
/* จอแคบและไม่มี HUD: คำอธิบายสีเส้นของระดับ 3 ขึ้นไปอยู่บนเวที (ล่างซ้ายมีข้อความบอกวิธีใช้ของหน้าเว็บวางทับอยู่) */
const legendTop = () => G.narrow && !G.hud;
function areaFor(level) {
  const M = hudM();
  let top = G.hud ? M.top : 14, bot = level === 'cluster' ? 12 : (G.W < 640 && level === 'focus' ? 2 * M.h + 26 : 40);   // focus: เผื่อคำอธิบายสีเส้นสองบรรทัด
  if (level === 'focus' && legendTop()) { top = 10 + (G.W >= 560 ? 1 : 2) * (M.h + 6) + 6; bot = 40; }   // กว้างพอ: คำอธิบายสี่ป้ายอยู่แถวเดียว
  const x0 = 12, x1 = G.W - 12, y0 = top, y1 = G.H - bot;
  return { x0, x1, y0, y1, w: x1 - x0, h: y1 - y0, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
}
/* รัศมีฟองเล็กสุดของระดับ 2/3 — โหมดสัมผัส: เส้นผ่านศูนย์กลางไม่ต่ำกว่า TAP_MIN */
const rLoFor = A => { const r = clamp(Math.min(A.w, A.h) / 26, 20, 26); return G.touch ? Math.max(r, TAP_MIN / 2) : r; };
/* ระดับ 1: รัศมีก้อนเล็กสุด */
const l1RMin = A => G.narrow ? L1_RMIN_NARROW : A.w < 560 ? 28 : L1_RMIN;

/* ═════ ลูปเฟรม: tween + animation ค่าบนโหนด + ฟิสิกส์ + วาด ═════ */
function kick() { if (G && !G.raf) G.raf = requestAnimationFrame(loop); }
function loop() {
  if (!G) return;
  G.raf = 0;
  const t0 = performance.now();
  const busy = frame();
  if (!G) return;
  const dt = performance.now() - t0;   // เก็บเวลา CPU ต่อเฟรมไว้ให้ audit() ดู
  G.perf.n++; G.perf.sum += dt; if (dt > G.perf.max) G.perf.max = dt;
  if (busy) G.raf = requestAnimationFrame(loop);
}
function tween(dur, fn, done, ease) {
  if (G.reduced || dur <= 0) { fn(1); if (done) done(); return; }
  G.tweens.push({ t0: performance.now(), dur, fn, done, ease: ease || d3.easeCubicInOut, tok: G.tok });
  kick();
}
/* animate ค่าบนวัตถุหนึ่งค่า: o.an = {prop, from, to, t0, dur, ease} */
function animate(o, prop, to, dur, delay, ease) {
  if (G.reduced || dur <= 0) { o[prop] = to; o.an = null; return; }
  o.an = { prop, from: o[prop], to, t0: performance.now() + (delay || 0), dur, ease: ease || d3.easeCubicOut };
  kick();
}
function stepAn(o, now) {
  const a = o.an;
  if (!a) return false;
  const u = (now - a.t0) / a.dur;
  if (u <= 0) { return true; }
  if (u >= 1) { o[a.prop] = a.to; o.an = null; return false; }
  o[a.prop] = a.from + (a.to - a.from) * a.ease(u);
  return true;
}

function frame() {
  const now = performance.now();
  const dt = Math.min(64, now - (G.last || now)); G.last = now;
  let busy = false;

  if (G.tweens.length) {
    const cur = G.tweens, dones = []; G.tweens = [];
    cur.forEach(t => {
      if (t.tok !== G.tok) return;
      const u = clamp((now - t.t0) / t.dur, 0, 1);
      t.fn(t.ease(u));
      if (u < 1) G.tweens.push(t); else if (t.done) dones.push(t);
    });
    dones.forEach(t => { if (G && t.tok === G.tok) t.done(); });
    if (!G) return false;
    if (G.tweens.length) busy = true;
  }

  /* ปล่อยฟองที่รอตก (ระดับ 2) */
  if (G.level === 'cluster' && G.l2 && G.l2.pending > 0) {
    let left = 0;
    G.map.forEach(n => {
      if (n.releaseAt == null) return;
      if (now >= n.releaseAt) {
        n.releaseAt = null; n.fx = null; n.fy = null;
        n.vy = 1 + Math.random() * 2.5; n.vx = (Math.random() - .5) * 3;
        G.l2.sleep = 0;
      } else left++;
    });
    G.l2.pending = left;
    if (left) busy = true;
  }

  /* animation ค่า (รัศมี/สเกลก้อน) */
  const lists = [G.draw, G.cn, G.cghost];
  for (let q = 0; q < lists.length; q++) {
    const L = lists[q];
    for (let k = 0; k < L.length; k++) if (stepAn(L[k], now)) busy = true;
  }
  if (G.ghosts.length || G.cghost.length) busy = cleanGhosts() || busy;
  if (G.dyingEdges.length) busy = true;
  if (G.level === 'focus' && G.l3) G.l3.edges.forEach(e => { if (e.an) busy = true; });

  /* ฟิสิกส์ */
  if (G.sim && G.simRun) {
    G.acc += dt;
    let steps = 0;
    while (G.acc >= SIM_DT && steps < 3) { G.acc -= SIM_DT; steps++; if (!stepSim()) break; }
    if (G.simRun) busy = true;
  }
  paint();
  return busy;
}

/* หนึ่งก้าวฟิสิกส์: d3 tick แล้วระดับ 2 แก้การทับซ้อน/พื้น/ผนังแบบ position-based ต่อ (กองฟองนิ่งจริง ไม่ยุบทับกัน) */
function tickSim() {
  const s = G.sim, pile = G.level === 'cluster';
  if (pile) { const ns = G.simNodes; for (let k = 0; k < ns.length; k++) { ns[k].px = ns[k].x; ns[k].py = ns[k].y; } }
  s.tick();
  if (pile) solvePile(5, true);
  else if (G.level === 'focus') solvePile(3, false);
}
/* แก้การทับซ้อนแบบ position-based: it = จำนวนรอบ, floor = true คือโลกมีพื้น (ระดับ 2) false คือกล่องปิด (ระดับ 3) */
function solvePile(iters, floor) {
  const A = G.area, nodes = G.simNodes, live = [];
  let maxR = 0;
  for (let k = 0; k < nodes.length; k++) { const n = nodes[k]; if (n.r > 1) { live.push(n); if (n.r > maxR) maxR = n.r; } }
  if (!live.length) return;
  const cell = 2 * maxR + 3;
  for (let it = 0; it < iters; it++) {
    pileOv = 0;
    const grid = new Map();
    for (let k = 0; k < live.length; k++) {
      const n = live[k], key = Math.floor(n.x / cell) * 100003 + Math.floor(n.y / cell), a = grid.get(key);
      if (a) a.push(k); else grid.set(key, [k]);
    }
    for (let k = 0; k < live.length; k++) {
      const a = live[k], cx = Math.floor(a.x / cell), cy = Math.floor(a.y / cell);
      for (let ox = -1; ox <= 1; ox++) for (let oy = -1; oy <= 1; oy++) {
        const arr = grid.get((cx + ox) * 100003 + cy + oy);
        if (!arr) continue;
        for (let q = 0; q < arr.length; q++) if (arr[q] > k) pairSolve(a, live[arr[q]]);
      }
    }
    for (let k = 0; k < live.length; k++) {
      const n = live[k];
      if (n.fx != null) continue;
      if (n.x - n.r < A.x0) { n.x = A.x0 + n.r; if (n.vx < 0) n.vx *= -REST_WALL; }
      else if (n.x + n.r > A.x1) { n.x = A.x1 - n.r; if (n.vx > 0) n.vx *= -REST_WALL; }
      if (n.y + n.r > A.y1) { n.y = A.y1 - n.r; if (n.vy > 0) n.vy = floor ? (n.vy > 1.5 ? -n.vy * REST_FLOOR : 0) : -n.vy * REST_WALL; if (floor) n.vx *= .97; }
      if (!floor && n.y - n.r < A.y0) { n.y = A.y0 + n.r; if (n.vy < 0) n.vy *= -REST_WALL; }
    }
    if (it >= 2 && pileOv < .1) break;   // ไม่มีคู่ไหนทับกันแล้ว ไม่ต้องวนต่อ
  }
}
let pileOv = 0;   // การทับซ้อนสูงสุดที่พบในรอบล่าสุดของ solvePile
function pairSolve(a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, min = a.r + b.r + 1.5, d2 = dx * dx + dy * dy;
  if (d2 >= min * min) return;
  const fa = a.fx != null, fb = b.fx != null;
  if (fa && fb) return;
  let d = Math.sqrt(d2), nx = 1, ny = 0;
  if (d > 1e-4) { nx = dx / d; ny = dy / d; } else d = 0;
  if (min - d > pileOv) pileOv = min - d;
  /* คู่ที่นอนเรียงแนวนอนบนพื้นแล้วอัดกันจนไม่มีทางหนี (ผนังกั้น) ให้ฟองหนึ่งถูกดันขึ้นเล็กน้อย จะได้ไปนั่งบนฟองข้างล่างแทน */
  if (G.level === 'cluster' && Math.abs(ny) < .3 && (a.y + a.r > G.area.y1 - 3 || b.y + b.r > G.area.y1 - 3)) {
    ny -= .3; const m = Math.hypot(nx, ny); nx /= m; ny /= m;
  }
  const ov = min - d, ma = a.r * a.r, mb = b.r * b.r;
  const wa = fa ? 0 : fb ? 1 : mb / (ma + mb), wb = 1 - wa;
  a.x -= nx * ov * wa; a.y -= ny * ov * wa; b.x += nx * ov * wb; b.y += ny * ov * wb;
  const rv = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
  if (rv < 0) {
    const j = (1 + REST_PAIR) * rv;
    a.vx += nx * j * wa; a.vy += ny * j * wa; b.vx -= nx * j * wb; b.vy -= ny * j * wb;
  }
}
/* หาฟองที่ยังทับกันเกิน 3px แล้วยกฟองที่อยู่สูงกว่าของคู่นั้นขึ้นเพื่อให้ตกใหม่ — คืน true ถ้ามี */
function unjam() {
  const ns = G.simNodes.filter(n => n.r > 1 && n.fx == null);
  const lift = new Set();
  for (let p = 0; p < ns.length; p++) for (let q = p + 1; q < ns.length; q++) {
    const a = ns[p], b = ns[q];
    if (a.r + b.r - Math.hypot(a.x - b.x, a.y - b.y) > 3) lift.add(a.r < b.r ? a : b);   // ย้ายฟองที่เล็กกว่า
  }
  const A = G.area;
  lift.forEach(n => {   // ไปปล่อยตกใหม่จากบนสุดของเวที ตำแหน่ง x สุ่ม (ฟองเล็กที่ติดซอกระหว่างฟองใหญ่กับผนังจะได้ไม่ตกกลับซอกเดิม)
    n.y = Math.min(n.y, A.y0 + n.r + 10); n.x = A.x0 + n.r + Math.random() * (A.w - 2 * n.r); n.vy = 0; n.vx = 0;
  });
  return lift.size > 0;
}
function stepSim() {
  const s = G.sim;
  if (!(s.alpha() >= s.alphaMin() || s.alphaTarget() > 0)) { G.simRun = false; onSettled(); return false; }
  tickSim();
  if (G.needHomes && s.alpha() < .035) recordHomes();
  if (G.level === 'cluster' && G.l2 && !G.dragging) {
    /* นอนหลับเมื่อกองนิ่ง: ปล่อยครบแล้วและทุกฟองแทบไม่ขยับต่อเนื่องหลายเฟรม */
    if (G.l2.pending > 0) { G.l2.sleep = 0; return true; }
    let mx = 0;
    G.simNodes.forEach(n => { if (n.fx == null && n.px != null) { const v = Math.abs(n.x - n.px) + Math.abs(n.y - n.py); if (v > mx) mx = v; } });
    G.l2.sleep = mx < .12 ? G.l2.sleep + 1 : 0;
    if (G.l2.sleep > 30) {
      solvePile(Math.max(60, Math.min(160, 24000 / Math.max(1, G.simNodes.length))), true);   // ก่อนหลับ: คลายรอยทับซ้อนที่เหลือจากการรับน้ำหนักของกอง
      /* ฟองที่ถูกผนังอัดจนยังทับกัน (แถวล่างเต็ม) ให้ยกขึ้นแล้วปล่อยตกใหม่ไปนั่งบนฟองอื่น */
      const jam = unjam();
      if (jam && G.l2.unjam < 4) { G.l2.unjam++; G.l2.sleep = 0; s.alphaTarget(.06); s.alpha(.5); return true; }
      s.alphaTarget(0); s.alpha(0); G.simRun = false;
      G.simNodes.forEach(n => { n.vx = 0; n.vy = 0; });
      onSettled(); return false;
    }
  }
  return true;
}
function onSettled() { if (G.needHomes) recordHomes(); }
function startSim(alpha, target) {
  G.sim.alpha(alpha).alphaTarget(target || 0);
  G.simRun = true; G.acc = 0; kick();
}
function recordHomes() {
  G.needHomes = false;
  G.simNodes.forEach(n => {
    if (n.pin) return;
    n.ax = n.x; n.ay = n.y; n.ak = n.homeK != null ? n.homeK : .05;
  });
}
/* ทำให้ฟิสิกส์นิ่งแบบซิงโครนัส (โหมด reduced) */
function settleSync(maxTicks) {
  const s = G.sim; s.alpha(1).alphaTarget(0);
  for (let k = 0; k < maxTicks && s.alpha() >= s.alphaMin(); k++) tickSim();
  G.simRun = false;
  if (G.needHomes) recordHomes();
}

/* แรงที่เขียนเอง */
function anchorForce() {
  let nodes;
  const f = () => { for (let k = 0; k < nodes.length; k++) { const n = nodes[k]; if (n.ak && n.fx == null) { n.vx += (n.ax - n.x) * n.ak; n.vy += (n.ay - n.y) * n.ak; } } };
  f.initialize = ns => { nodes = ns; };
  return f;
}
function boundsForce(A, kind) {
  let nodes;
  const f = () => {
    for (let k = 0; k < nodes.length; k++) {
      const n = nodes[k];
      if (n.fx != null) continue;
      const r = n.R != null ? n.R : n.r;
      if (n.x - r < A.x0) { n.x = A.x0 + r; if (n.vx < 0) n.vx *= -REST_WALL; }
      else if (n.x + r > A.x1) { n.x = A.x1 - r; if (n.vx > 0) n.vx *= -REST_WALL; }
      if (kind === 'floor') {
        if (n.y + r > A.y1) { n.y = A.y1 - r; if (n.vy > 0) n.vy = n.vy > 1.4 ? -n.vy * REST_FLOOR : 0; n.vx *= .96; }
      } else {
        if (n.y - r < A.y0) { n.y = A.y0 + r; if (n.vy < 0) n.vy *= -REST_WALL; }
        else if (n.y + r > A.y1) { n.y = A.y1 - r; if (n.vy > 0) n.vy *= -REST_WALL; }
      }
    }
  };
  f.initialize = ns => { nodes = ns; };
  return f;
}
function gravityForce() {
  let nodes;
  const f = () => { for (let k = 0; k < nodes.length; k++) { const n = nodes[k]; if (n.fx == null) n.vy += GRAVITY; } };
  f.initialize = ns => { nodes = ns; };
  return f;
}
/* วงรี: ดึงโหนดตามความลึกเข้าหาวงรีรอบศูนย์กลาง (ใช้ระดับ 3) */
function ringForce(getRing, k) {
  let nodes;
  const f = () => {
    for (let q = 0; q < nodes.length; q++) {
      const n = nodes[q];
      if (n.depth < 1 || n.fx != null) continue;
      const rg = getRing(n.depth);
      let dx = n.x - rg.cx, dy = n.y - rg.cy;
      if (!dx && !dy) dx = .01;
      const u = Math.hypot(dx / rg.a, dy / rg.b);
      n.vx += (rg.cx + dx / u - n.x) * k;
      n.vy += (rg.cy + dy / u - n.y) * k;
    }
  };
  f.initialize = ns => { nodes = ns; };
  return f;
}

/* ═════ วาด ═════ */
function paint() {
  if (!G.level) return;
  if (G.level === 'clusters') paintClusters();
  else paintWorld();
  if (G.camDirty) { G.gL1.setAttribute('transform', 'translate(' + G.cam.tx.toFixed(2) + ',' + G.cam.ty.toFixed(2) + ') scale(' + G.cam.k.toFixed(4) + ')'); G.camDirty = false; }
}
function paintCluster(c) {
  const vis = c.k > .01 && c.op > .01;
  if (!vis) { if (!c.hid) { c.el.style.display = 'none'; c.hid = true; } return; }
  if (c.hid) { c.el.style.display = ''; c.hid = false; }
  c.el.setAttribute('transform', 'translate(' + c.x.toFixed(1) + ',' + c.y.toFixed(1) + ')');
  c.body.setAttribute('transform', 'scale(' + c.k.toFixed(4) + ')');
  if (c.op !== c.lastOp) { c.el.style.opacity = c.op; c.lastOp = c.op; }
  if (c.lab && c.labOp !== c.lastLabOp) { c.lab.style.opacity = c.labOp; c.lastLabOp = c.labOp; }
}
function paintClusters() {
  G.cn.forEach(paintCluster);
  G.cghost.forEach(paintCluster);
}
function paintWorld() {
  const list = G.draw;
  for (let k = 0; k < list.length; k++) {
    const n = list[k];
    if (!n.el) continue;
    const vis = n.r > .4 && n.op > .01;
    if (!vis) { if (!n.hid) { n.el.style.display = 'none'; n.hid = true; } continue; }
    if (n.hid) { n.el.style.display = ''; n.hid = false; }
    n.el.setAttribute('transform', 'translate(' + n.x.toFixed(1) + ',' + n.y.toFixed(1) + ')');
    n.body.setAttribute('transform', 'scale(' + (n.r / 100 * (1 + (n.pl || 0))).toFixed(4) + ')');
    if (n.op !== n.lastOp) { n.el.style.opacity = n.op; n.lastOp = n.op; }
  }
  if (G.level === 'focus' && G.l3) paintEdges();
  if (G.dyingEdges.length) paintDying();
  if (G.scDirty) { G.gWorld.setAttribute('transform', 'translate(0,' + G.sc.toFixed(1) + ')'); G.scDirty = false; paintScrollbar(); }
}
function paintEdges() {
  G.l3.edges.forEach(e => {
    const a = e.a, b = e.b;
    if (!e.lines) return;
    if (e.an && !stepAn(e, performance.now())) e.an = null;
    for (let q = 0; q < e.lines.length; q++) {
      const l = e.lines[q];
      l.setAttribute('x1', a.x.toFixed(1)); l.setAttribute('y1', a.y.toFixed(1));
      l.setAttribute('x2', b.x.toFixed(1)); l.setAttribute('y2', b.y.toFixed(1));
    }
    const op = e.dying ? e.op : Math.min(e.op, Math.min(a.r, b.r) > 6 ? e.op : 0);
    if (op !== e.lastOp) { e.g.style.opacity = op; e.lastOp = op; }
  });
}

function paintDying() {
  const now = performance.now();
  G.dyingEdges = G.dyingEdges.filter(e => {
    stepAn(e, now);
    if (e.op <= .01 && !e.an) { if (e.g && e.g.parentNode) e.g.parentNode.removeChild(e.g); return false; }
    e.g.style.opacity = e.op;
    return true;
  });
}

/* ═════ โหนดคำ (ระดับ 2/3) ═════ */
function mkNode(i) {
  const w = G.words[i], color = G.colorOf(i);
  return { i, x: 0, y: 0, vx: 0, vy: 0, r: 0, tr: 20, op: 1, depth: 0, fit: fitInfo(w[0]), color,
    an: null, ak: 0, ax: 0, ay: 0, releaseAt: null, el: null, body: null, hid: false };
}
function ensureEl(n) {
  if (n.el) return;
  const w = G.words[n.i];
  const g = sv('g', { class: 'wg-node', role: 'button', tabindex: '-1', 'aria-label': w[0] + ' ' + (w[2] || '') });
  const body = sv('g', { class: 'wg-body' }, g);
  const c = sv('circle', { class: 'wg-c', r: 100 }, body);
  c.style.fill = n.color;
  sv('circle', { class: 'wg-ring', r: 112 }, body);
  const fs = n.fit.k * 100, m = n.fit.lines.length, fill = textOn(n.color);
  n.texts = n.fit.lines.map((ln, q) => {
    const t = sv('text', { class: 'wg-cn', x: 0, y: ((q - (m - 1) / 2) * fs * 1.04).toFixed(1), 'font-size': fs.toFixed(1) }, body);
    t.textContent = ln; t.style.fill = fill;
    return t;
  });
  const meaning = (w[3] || [])[0] || '';
  sv('title', null, g).textContent = w[0] + ' ' + (w[2] || '') + (meaning ? ' — ' + meaning : '');
  g.__n = n;
  n.el = g; n.body = body; n.circle = c;
  G.gNodes.appendChild(g);
  const sel = bindDrag(g, n, G.dragW);
  sel.on('click', e => onNodeClick(n, e));
  g.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onNodeClick(n, e); } });
  n.hid = false;
}
function dropEl(n) { if (n.el && n.el.parentNode) n.el.parentNode.removeChild(n.el); n.el = null; }
function refreshDraw() {
  G.draw = Array.from(G.map.values()).concat(G.ghosts);
  G.draw.forEach(ensureEl);
}
function makeGhost(n) {
  G.map.delete(n.i);
  n.fx = n.fy = null; n.ak = 0; n.releaseAt = null;
  animate(n, 'r', 0, 240, 0, d3.easeCubicIn);
  if (G.reduced) { dropEl(n); return; }
  G.ghosts.push(n);
}
function cleanGhosts() {
  let busy = false;
  G.ghosts = G.ghosts.filter(n => { if (n.r <= .5 && !n.an) { dropEl(n); return false; } busy = true; return true; });
  G.cghost = G.cghost.filter(c => {
    if (c.k <= .01 && !c.an) { if (c.el.parentNode) c.el.parentNode.removeChild(c.el); return false; }
    busy = true; return true;
  });
  if (G.draw.length && G.ghosts.length === 0) G.draw = G.draw.filter(n => n.el);
  return busy;
}
function clearWorld(animated) {
  G.map.forEach(n => { if (animated) makeGhost(n); else dropEl(n); });
  G.map.clear();
  if (!animated) { G.ghosts.forEach(dropEl); G.ghosts = []; }
  G.simNodes = []; G.draw = G.draw.filter(n => n.el);
  clearEdges();
  G.l2 = null; G.l3 = null;
}
function clearEdges() { while (G.gEdges.firstChild) G.gEdges.removeChild(G.gEdges.firstChild); }

function onNodeClick(n, e) {
  if (!G) return;
  if (G.level === 'cluster') { navigate({ level: 'focus', idx: n.i, push: true }); select(n.i); }
  else if (G.level === 'focus') {
    /* ตั้งเป็นศูนย์กลาง: ดับเบิลคลิก, หรือบนจอสัมผัสแตะฟองที่เลือกอยู่ซ้ำ (ดับเบิลแตะบนฟองที่ขยับอยู่พลาดง่าย) */
    const again = G.touchAt && performance.now() - G.touchAt < 700 && n.i === G.l3.cur;
    if (e && (e.detail === 2 || again) && n.i !== G.l3.center) { navigate({ level: 'focus', idx: n.i, replace: true }); }
    else if (n.i !== G.l3.center) expandNode(n.i);
    pulse(n);
    select(n.i);
  }
}
function select(i) { if (G.onSelect) { try { G.onSelect(i); } catch (err) { console.error(err); } } }
function pulse(n) {
  if (G.reduced) return;
  tween(420, u => { n.pl = .16 * Math.sin(u * Math.PI); }, () => { n.pl = 0; }, d3.easeCubicOut);
}

/* ── นิ้วกับเมาส์ ──
   d3.drag ใช้ touch events แล้วเรียก preventDefault ทุก touchmove และตั้ง touch-action:none ให้ element
   นิ้วที่เริ่มบนกราฟจึงเลื่อนหน้าไม่ได้เลย (วัดจริง: ปัดแนวตั้งบนพื้นหลัง/ฟองทุกระดับ หน้าขยับ 0px) ทั้งที่ CSS ตั้ง pan-y
   จึงแบ่งงานกัน: เมาส์ใช้ d3.drag ตามเดิม, นิ้วใช้ pointer events + touch-action:pan-y pinch-zoom
   → ปัดแนวตั้ง = เลื่อนหน้า (เบราว์เซอร์จัดการเอง), ลากแนวนอนบนฟอง = ลากฟอง, แตะ = click ปกติ */
const TOUCH_ACTION = 'pan-y pinch-zoom';
const mouseOnly = e => !e.ctrlKey && !e.button && !(G && G.touchAt && performance.now() - G.touchAt < 700);   // mouse events เลียนแบบที่เบราว์เซอร์ส่งตามหลังการแตะ ไม่นับ
/* ผูกการลากเข้ากับ element: เมาส์ → d3.drag (behavior), นิ้ว → pointer events เรียก handler start/drag/end ชุดเดียวกัน */
function bindDrag(el, datum, behavior) {
  const sel = d3.select(el).datum(datum).call(behavior);
  sel.on('touchstart.drag touchmove.drag touchend.drag touchcancel.drag', null);   // ถอดทางสัมผัสของ d3 (ตัวที่กินการเลื่อนหน้า)
  el.style.touchAction = TOUCH_ACTION;
  const hs = behavior.on('start'), hd = behavior.on('drag'), he = behavior.on('end');
  let st = null;
  const place = e => { const p = d3.pointer(e, el.parentNode); return { x: p[0] + st.ox, y: p[1] + st.oy }; };
  const finish = e => {
    if (!st || e.pointerId !== st.id) return;
    const s = st; st = null;
    if (G) G.touchAt = performance.now();
    if (s.mode !== 'drag') return;
    he.call(el, { x: s.x, y: s.y }, s.d);
    if (s.far) {   // ลากไกลกว่า 5px: ไม่ให้ click ที่ตามมาเปิดฟอง
      const stop = ev => { ev.stopPropagation(); ev.preventDefault(); };
      el.addEventListener('click', stop, true);
      setTimeout(() => el.removeEventListener('click', stop, true), 400);
    }
  };
  el.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' || !e.isPrimary || !G) return;
    G.touchAt = performance.now();
    const d = sel.datum(), p = d3.pointer(e, el.parentNode);
    st = { id: e.pointerId, cx: e.clientX, cy: e.clientY, ox: d.x - p[0], oy: d.y - p[1], d, mode: null, x: d.x, y: d.y, far: false };
  });
  el.addEventListener('pointermove', e => {
    if (!st || e.pointerId !== st.id || !G) return;
    const dx = e.clientX - st.cx, dy = e.clientY - st.cy, dist2 = dx * dx + dy * dy;
    if (st.mode == null) {
      if (dist2 < 36) return;                                   // ยังเป็นแค่การแตะ
      if (Math.abs(dy) > Math.abs(dx)) { st = null; return; }   // ขยับแนวตั้งก่อน = ผู้ใช้เลื่อนหน้า ไม่ใช่ลากฟอง
      st.mode = 'drag';
      hs.call(el, { x: st.d.x, y: st.d.y }, st.d);
    }
    if (dist2 > 25) st.far = true;
    const p = place(e); st.x = p.x; st.y = p.y;
    hd.call(el, { x: p.x, y: p.y }, st.d);
  });
  el.addEventListener('pointerup', finish);
  el.addEventListener('pointercancel', finish);
  return sel;
}

/* กองฟองระดับ 2 สูงกว่าเวที (หลังโหลดเพิ่ม): นิ้วปัดแนวตั้งเลื่อนกองก่อน พอกองสุดทางแล้วปล่อยให้เลื่อนหน้าต่อ
   ผูก touchmove แบบ non-passive เฉพาะตอนที่กองเลื่อนได้จริง ไม่งั้นทุกการเลื่อนหน้าบนกราฟจะต้องรอ main thread */
function syncPileTouch() {
  const on = !!(G && G.level === 'cluster' && G.scMax > 0);
  if (!G || on === !!G.pileTouch) return;
  G.pileTouch = on;
  G.el[on ? 'addEventListener' : 'removeEventListener']('touchmove', G.onTouchMove, { passive: false });
}
function pileTouchStart(e) {
  if (!G) return;
  const t = e.touches[0];
  G.tp = e.touches.length === 1 ? { x: t.clientX, y: t.clientY, py: t.clientY, mode: null } : null;
}
function pileTouchMove(e) {
  const p = G && G.tp;
  if (!p || e.touches.length !== 1 || G.level !== 'cluster' || G.scMax <= 0 || G.dragging) return;
  const t = e.touches[0];
  if (p.mode == null) {
    const dx = t.clientX - p.x, dy = t.clientY - p.y;
    if (dx * dx + dy * dy < 25) return;
    const canMove = (dy > 0 && G.sc < G.scMax - .5) || (dy < 0 && G.sc > .5);
    p.mode = Math.abs(dy) > Math.abs(dx) && canMove ? 'pile' : 'page';
  }
  if (p.mode !== 'pile') return;
  if (e.cancelable) e.preventDefault();
  const r = G.el.getBoundingClientRect();
  setScroll(G.sc + (t.clientY - p.py) * (G.H / (r.height || G.H)));
  p.py = t.clientY;
}

/* ลากฟองคำ: ระดับ 2 ปล่อยแล้วตกลงกอง, ระดับ 3 ปล่อยแล้วเด้งกลับที่ */
function makeDragW() {
  return d3.drag().clickDistance(5).filter(mouseOnly)
    .on('start', (e, n) => {
      if (!G.sim) return;
      n.fx = n.x; n.fy = n.y; n.releaseAt = null; G.dragging = n; n.dx0 = e.x; n.dy0 = e.y; n.raised = false;
      if (!G.reduced) { G.sim.alphaTarget(.22); if (!G.simRun) startSim(Math.max(G.sim.alpha(), .3), .22); }
    })
    .on('drag', (e, n) => {
      const A = G.area, r = n.r;
      /* ยกขึ้นบนสุดเฉพาะเมื่อลากจริง — ย้าย DOM ตอนกดเฉย ๆ จะทำให้เบราว์เซอร์ยกเลิก click */
      if (!n.raised && Math.hypot(e.x - n.dx0, e.y - n.dy0) > 6) { n.raised = true; n.el.parentNode.appendChild(n.el); }
      n.fx = clamp(e.x, A.x0 + r, A.x1 - r);
      n.fy = G.level === 'focus' ? clamp(e.y, A.y0 + r, A.y1 - r) : Math.min(e.y, A.y1 - r);
      n.x = n.fx; n.y = n.fy; n.vx = n.vy = 0;
      if (G.reduced) paint();
    })
    .on('end', (e, n) => {
      if (!G.sim) return;
      n.fx = null; n.fy = null; G.dragging = null;
      if (G.level === 'cluster') { if (G.l2) { G.l2.sleep = 0; G.l2.unjam = 0; } }
      if (G.reduced) {
        if (G.level === 'focus') { n.x = n.ax; n.y = n.ay; } else settleSync(400);
        paint(); return;
      }
      G.sim.alphaTarget(G.level === 'cluster' ? .06 : 0);
      if (!G.simRun) startSim(.3, G.level === 'cluster' ? .06 : 0);
    });
}

/* ═════ ระดับ 1: ก้อน ═════ */
function enterClusters(from, opt) {
  opt = opt || {};
  const A = areaFor('clusters'); G.area = A;
  const by = G.groupBy;
  const groups = fitGroups(by, A);
  G.groupsCur = groups;
  /* ล้างของเก่า */
  if (G.sim) { G.sim.stop(); G.sim = null; G.simRun = false; }
  while (G.gL1.firstChild) G.gL1.removeChild(G.gL1.firstChild);
  G.cn = []; G.cghost = [];
  G.cam = { k: 1, tx: 0, ty: 0 }; G.camDirty = true;
  G.gL1.style.display = '';
  if (!opt.keepWorld) G.gWorld.style.display = 'none';
  G.level = 'clusters';

  /* รัศมีก้อน: ∝ √จำนวนคำ โดยมีขั้นต่ำให้ป้ายอ่านออก และพอดีกับงบพื้นที่ */
  const rmin = l1RMin(A), rmax = Math.min(A.w, A.h) / 2 - 6;
  /* ก้อน "อื่น ๆ" เป็นถังรวมเศษ ไม่ใช่หมวดจริง จึงไม่ให้ใหญ่เกินก้อนจริงใหญ่สุดมากนัก (ป้ายยังบอกจำนวนจริง) */
  const bigReal = Math.max.apply(null, groups.filter(g => !g.other).map(g => g.count).concat([1]));
  const sizeCount = g => g.other ? Math.min(g.count, bigReal * 1.25) : g.count;
  const rad = s => groups.map(g => clamp(s * Math.sqrt(sizeCount(g)), rmin, rmax));
  const tot = s => rad(s).reduce((a, r) => a + Math.PI * (r + 4) * (r + 4), 0);
  let lo = 0, hi = 60;
  for (let q = 0; q < 40; q++) { const m = (lo + hi) / 2; if (tot(m) > L1_FILL * A.w * A.h) hi = m; else lo = m; }
  const radii = rad(lo);

  /* ตำแหน่งตั้งต้น: packSiblings (แล้วยืดตามสัดส่วนเวที) */
  const seeds = d3.packSiblings(radii.map(r => ({ r: r + 4 })));
  const enc = d3.packEnclose(seeds);
  const kx = clamp(A.w / A.h * .85, 1, 2.2), sc0 = Math.min(1, (A.h / 2) / Math.max(1, enc.r));
  let dots = 0;
  groups.forEach((g, q) => {
    const c = { key: g.key, g, R: radii[q], x: A.cx + (seeds[q].x - enc.x) * kx * sc0, y: A.cy + (seeds[q].y - enc.y) * sc0,
      vx: 0, vy: 0, k: G.reduced || opt.noPop ? 1 : 0, op: 1, labOp: 1, an: null, ak: 0, ax: 0, ay: 0 };
    c.r = c.R + 4;
    buildCluster(c);
    dots += c.dots.length;
    if (!G.reduced && !opt.noPop) animate(c, 'k', 1, 620, Math.min(q * 22, 700), d3.easeBackOut.overshoot(1.5));
    G.cn.push(c);
  });
  G.dotCount = dots;

  const sim = d3.forceSimulation(G.cn).randomSource(d3.randomLcg(.37)).alphaDecay(.04).velocityDecay(.2)
    .force('collide', d3.forceCollide(d => d.R + 4).strength(.95).iterations(3))
    .force('charge', d3.forceManyBody().strength(d => -d.R * .5).distanceMax(240))
    .force('center', d3.forceCenter(A.cx, A.cy).strength(.05))
    .force('x', d3.forceX(A.cx).strength(.03))
    .force('y', d3.forceY(A.cy).strength(.05 * clamp(A.w / A.h, 1, 2.4)))
    .force('bounds', boundsForce(A, 'box'))
    .force('anchor', anchorForce())
    .stop();
  G.sim = sim; G.simNodes = G.cn; G.needHomes = true;
  if (G.reduced) { settleSync(500); paint(); } else startSim(1, 0);
  G.stageTitle = 'clusters';
  finishEnter();
}
function buildCluster(c) {
  const g = c.g, by = G.groupBy, R = c.R, Rin = R - 4;
  const el = sv('g', { class: 'wg-cl' + (g.other ? ' wg-oth' : ''), role: 'button', tabindex: '0', 'aria-label': g.label.full + ' ' + g.count + ' คำ' });
  const body = sv('g', { class: 'wg-clb' }, el);
  sv('circle', { class: 'wg-clc', r: R }, body);
  /* ฟองเล็กในก้อน: เอาคำที่ใช้บ่อยสุดมาอัดด้วย d3.pack (ชั้นที่สอง) */
  const M = Math.min(g.count, L1_DOTS_MAX, Math.max(8, Math.floor(R * R / 45)));
  const ids = g.idx.slice(0, M);
  const sc = rankScale(ids.map(rankOf), 1, SIZE_RATIO);
  const root = d3.hierarchy({ children: ids.map(i => ({ i, v: Math.pow(sc(rankOf(i)), 2) })) })
    .sum(d => d.v || 0).sort((a, b) => b.value - a.value);
  d3.pack().size([2 * Rin, 2 * Rin]).padding(1.1)(root);
  const dg = sv('g', { class: 'wg-dots' }, body), glyphs = [];
  const fsDot = G.narrow ? Math.max(FS_MIN_L1, LAB_FS_MIN) : FS_MIN_L1;   // จอแคบ: ฟองจิ๋วที่ตัวอักษรจะเล็กกว่า LAB_FS_MIN ไม่ใส่ตัวอักษร (เป็นจุดสีเฉย ๆ)
  c.dots = root.leaves().map(l => ({ i: l.data.i, x: l.x - Rin, y: l.y - Rin, r: l.r }));
  c.dots.forEach(d => {
    const col = G.colorOf(d.i);
    const ce = sv('circle', { cx: d.x.toFixed(1), cy: d.y.toFixed(1), r: d.r.toFixed(2) }, dg);
    ce.style.fill = col; ce.style.opacity = .92;
    const fit = fitInfo(G.words[d.i][0]);
    if (d.r * fit.k >= fsDot) {
      const fs = fit.k * d.r, m = fit.lines.length, fl = textOn(col);
      fit.lines.forEach((ln, q) => {
        const t = sv('text', { class: 'wg-cn', x: d.x.toFixed(1), y: (d.y + (q - (m - 1) / 2) * fs * 1.04).toFixed(1), 'font-size': fs.toFixed(1) }, dg);
        t.textContent = ln; t.style.fill = fl;
        glyphs.push({ t, x: d.x, y: d.y });
      });
    }
  });
  /* ป้ายบนก้อน: ตัวราก/ชื่อ → ความหมาย → จำนวนคำ */
  const lab = sv('g', { class: 'wg-lablayer' }, body), L = g.label;
  const lm = G.narrow ? LAB_FS_MIN : 10;   // จอแคบ: ทุกบรรทัดของป้ายไม่เล็กกว่า LAB_FS_MIN
  const f1 = L.glyph ? clamp(R * .5, 16, 44) : clamp(Math.min(R * .3, (R * 1.5) / (Math.max(L.l1.length, 3) * .62)), G.narrow ? lm : 11, 26);
  const f2 = clamp(R * .15, lm, Math.max(14, lm)), f3 = clamp(R * .14, lm, Math.max(13, lm));
  const total = f1 + (L.l2 ? f2 * 1.3 : 0) + f3 * 1.3;
  let y = -total / 2;
  const line = (txt, fs, cls, cn) => {
    const yy = y + fs / 2;
    const t = sv('text', { class: 'wg-lab ' + (cls || '') + (cn ? ' wg-cn' : ''), x: 0, y: yy.toFixed(1), 'font-size': fs.toFixed(1) }, lab);
    if (cn) t.style.fontWeight = 700;
    t.textContent = txt; y += fs * 1.3;
    return t;
  };
  line(L.l1, f1, '', L.glyph).setAttribute('style', L.glyph ? 'font-weight:700' : 'font-weight:700;font-family:var(--ui,system-ui,sans-serif)');
  let l2 = '';
  if (L.l2) {
    const chord = 2 * Math.sqrt(Math.max(1, R * R - (y + f2) * (y + f2))) * .88;
    if (G.narrow) l2 = fitGloss(L.l2, f2, chord - 2);   // ตัวใหญ่ขึ้น: ตัดตามความกว้างจริงที่คอร์ดวงกลมรับได้ ไม่ตัดกลางคำ
    else { const cap = Math.max(4, Math.floor(chord / (f2 * .56))); l2 = L.l2.length > cap ? L.l2.slice(0, cap - 1).trim() + '…' : L.l2; }
    line(l2, f2, 'wg-sub');
  }
  line(L.l3, f3, 'wg-sub');
  /* แผ่นรองป้าย: ให้ป้ายอ่านออกชัดบนฟองเล็กที่อัดแน่น (ประมาณความกว้างจากจำนวนตัวอักษร; จอแคบวัดจากฟอนต์จริง) */
  const wl1 = L.glyph ? f1 * Array.from(L.l1).length : L.l1.length * f1 * .62;
  const wl2 = !L.l2 ? 0 : G.narrow ? textW(l2, f2) : Math.min(L.l2.length, 16) * f2 * .56;
  const wl3 = G.narrow ? textW(L.l3, f3) : L.l3.length * f3 * .56;
  const wMax = Math.max(wl1, wl2, wl3);
  const prx = Math.min(wMax / 2 + 9, R - 4), pry = Math.min(total / 2 + 5, R - 4);
  lab.insertBefore(sv('ellipse', { class: 'wg-plate', cx: 0, cy: 0, rx: prx.toFixed(1), ry: pry.toFixed(1), 'fill-opacity': R < 46 ? .94 : .8 }), lab.firstChild);
  glyphs.forEach(q => { if ((q.x / prx) * (q.x / prx) + (q.y / pry) * (q.y / pry) < 1.2 && q.t.parentNode) q.t.parentNode.removeChild(q.t); });
  sv('title', null, el).textContent = L.full + ' — ' + fmt(g.count) + ' คำ';
  c.el = el; c.body = body; c.lab = lab; c.hid = false;
  G.gL1.appendChild(el);
  const sel = bindDrag(el, c, G.dragC);
  sel.on('click', () => navigate({ level: 'cluster', key: c.key, push: true }));
  el.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); navigate({ level: 'cluster', key: c.key, push: true }); } });
}
function makeDragC() {
  return d3.drag().clickDistance(5).filter(mouseOnly)
    .on('start', (e, c) => {
      if (G.level !== 'clusters' || !G.sim) return;
      c.fx = c.x; c.fy = c.y; G.dragging = c; c.dx0 = e.x; c.dy0 = e.y; c.raised = false;
      if (!G.reduced) { G.sim.alphaTarget(.22); if (!G.simRun) startSim(.3, .22); }
    })
    .on('drag', (e, c) => {
      if (G.level !== 'clusters') return;
      if (!c.raised && Math.hypot(e.x - c.dx0, e.y - c.dy0) > 6) { c.raised = true; c.el.parentNode.appendChild(c.el); }
      const A = G.area; c.fx = clamp(e.x, A.x0 + c.R, A.x1 - c.R); c.fy = clamp(e.y, A.y0 + c.R, A.y1 - c.R);
      c.x = c.fx; c.y = c.fy;
      if (G.reduced) paint();
    })
    .on('end', (e, c) => {
      if (G.level !== 'clusters' || !G.sim) return;
      c.fx = c.fy = null; G.dragging = null;
      if (G.reduced) { c.x = c.ax; c.y = c.ay; paint(); return; }
      G.sim.alphaTarget(0);
      if (!G.simRun) startSim(.3, 0);
    });
}

/* กล้องซูมเข้าก้อน: ก้อนที่เลือกขยายเต็มเวที ก้อนอื่นจางหาย */
function zoomCam(c, A) {
  const k = clamp(Math.min(A.w, A.h) * .94 / (2 * c.R), 1, 14);
  return { k, tx: A.cx - k * c.x, ty: A.cy - k * c.y };
}

/* ═════ ระดับ 2: ซูมเข้าก้อน แล้วฟองตกลงกอง ═════ */
function enterCluster(key, from, opt) {
  opt = opt || {};
  const groups = G.groupsCur || fitGroups(G.groupBy, areaFor('clusters'));
  const grp = groups.find(g => g.key === String(key)) || getGroups(G.groupBy).find(g => g.key === String(key));
  if (!grp) return false;
  const prevLevel = G.level;
  const A = areaFor('cluster'); G.area = A;
  G.groupKey = grp.key; G.grp = grp;

  const run = (dotPos) => {
    G.zooming = false;
    /* เคลียร์ระดับก่อนหน้า */
    if (G.sim) { G.sim.stop(); G.sim = null; G.simRun = false; }
    clearWorld(true);
    G.gL1.style.display = 'none'; G.cn = []; G.cghost = [];
    const dead = Array.from(G.gL1.childNodes);   // ก้อนหลายพัน element: ลบทีหลังเพื่อไม่ให้เฟรมเปลี่ยนระดับกระตุก
    setTimeout(() => dead.forEach(n => { if (n.parentNode) n.parentNode.removeChild(n); }), 120);
    G.gWorld.style.display = '';
    G.level = 'cluster';
    const rLo = rLoFor(A); G.rLo = rLo;
    const pile = G.pile[grp.key + '|' + G.groupBy];
    let N0 = fitCount(grp.idx, A, L2_FILL, rLo, L2_MAX);
    const L = G.l2 = { key: grp.key, all: grp.idx, n0: N0, loaded: pile ? Math.max(N0, pile.loaded) : N0, sleep: 0, unjam: 0, pending: 0, worldTop: 0 };
    const ids = grp.idx.slice(0, N0);
    L.scale = rankScale(ids.map(rankOf), rLo, rLo * SIZE_RATIO);
    G.sc = 0; G.scMax = 0; G.scDirty = true;
    updateWorldTop();
    const sim = d3.forceSimulation().randomSource(d3.randomLcg(.51)).alphaDecay(.02).velocityDecay(.04)
      .force('collide', d3.forceCollide(d => d.r + 1.5).strength(.35).iterations(1))
      .force('gravity', gravityForce())
      .stop();
    G.sim = sim; G.needHomes = false;
    const nodes = [];
    const now = performance.now();
    addNodes(L.all.slice(0, L.loaded), { dotPos, pile, t0: now });
    G.simNodes = Array.from(G.map.values());
    sim.nodes(G.simNodes);
    refreshDraw();
    if (G.reduced) { G.map.forEach(n => { n.releaseAt = null; n.fx = n.fy = null; }); settleSync(700); paint(); }
    else startSim(.9, .06);
    renderHud(); if (!early) emit();
    kick();
  };

  /* ซูมจากระดับ 1 ถ้ามีก้อนอยู่ */
  let early = false;
  const c = prevLevel === 'clusters' ? G.cn.find(q => q.key === grp.key) : null;
  if (c && !G.reduced && !opt.instant) {
    G.tok++;
    if (G.sim) { G.sim.stop(); G.simRun = false; }
    const cam = zoomCam(c, A), dotPos = new Map();
    c.dots.forEach(d => dotPos.set(d.i, { x: cam.tx + cam.k * (c.x + d.x), y: cam.ty + cam.k * (c.y + d.y), r: cam.k * d.r }));
    G.cn.forEach(o => { if (o !== c) animate(o, 'op', 0, 420, 0, d3.easeCubicOut); });
    G.zooming = true;   // ระหว่างซูมยังถือว่าอยู่ระดับ 1 (ก้อนวาดต่อ) และไม่รับคลิกซ้อน
    /* แจ้ง onLevel ทันทีที่ผู้ใช้คลิก (ไม่รอซูมจบ) เพื่อให้ breadcrumb ภายนอกอัปเดตพร้อมกับภาพ */
    early = true;
    const n0 = fitCount(grp.idx, A, L2_FILL, rLoFor(A), L2_MAX), pl = G.pile[grp.key + '|' + G.groupBy], shown = pl ? Math.max(n0, pl.loaded) : n0;
    emit({ level: 'cluster', groupBy: G.groupBy, clusterKey: grp.key, clusterLabel: grp.label.full, wordIndex: null,
      shown, hidden: grp.idx.length - shown, linksShown: 0, total: grp.idx.length });
    tween(640, u => {
      G.cam = { k: 1 + (cam.k - 1) * u, tx: cam.tx * u, ty: cam.ty * u }; G.camDirty = true;
      c.labOp = clamp(1 - u * 2.4, 0, 1);
      paintClusters();
    }, () => { G.cam = { k: 1, tx: 0, ty: 0 }; G.camDirty = true; run(dotPos); });
    return true;
  }
  run(null);
  return true;
}
/* เพิ่มโหนดของคำเข้าระดับ 2 */
function addNodes(idxs, o) {
  const L = G.l2, A = G.area, rLo = G.rLo;
  const stag = clamp(2600 / Math.max(1, idxs.length), 8, 38);
  const nodes = idxs.map(i => { const n = mkNode(i); n.tr = Math.max(L.scale(rankOf(i)), floorR(i)); return n; });
  /* ท่าตั้งต้นก่อนปล่อยตก: อัดฟองขนาดจริงด้วย packSiblings (คำที่ใช้บ่อยอยู่กลาง) ไม่ให้ทับกันตอนลอยรอ */
  const hold = !o.fresh && !(o.pile && nodes.some(n => o.pile.pos.has(n.i)));
  if (hold) {
    const circles = nodes.map(n => ({ r: n.tr + 3 }));
    d3.packSiblings(circles);
    const enc = d3.packEnclose(circles);
    nodes.forEach((n, k) => { n.hx = A.cx + circles[k].x - enc.x; n.hy = A.cy + circles[k].y - enc.y; });
  }
  const held = [];
  nodes.forEach((n, k) => {
    const i = n.i, dp = o.dotPos && o.dotPos.get(i), pp = o.pile && o.pile.pos.get(i);
    if (pp && !o.fresh) {                       // กลับมาจากระดับ 3: ฟองโผล่ที่เดิม ไม่ต้องตกใหม่
      n.x = pp.x; n.y = pp.y; n.r = 0; animate(n, 'r', n.tr, 520, Math.min(k * 6, 400), d3.easeBackOut.overshoot(1.7));
    } else if (hold) {                          // ขยายจากจุดเล็กในก้อน (หรือโผล่ในท่าตั้งต้น) แล้วตกลงมาตามลำดับความถี่
      if (dp) { n.x = dp.x; n.y = dp.y; n.r = dp.r; } else { n.x = n.hx; n.y = n.hy; n.r = 0; }
      n.sx = n.x; n.sy = n.y;
      animate(n, 'r', n.tr, 560, 0, d3.easeBackOut.overshoot(1.7));
      n.fx = n.x; n.fy = n.y; n.releaseAt = o.t0 + 600 + k * stag;
      held.push(n);
    } else {                                    // โหลดเพิ่ม: ลอยมาจากเหนือจอ
      n.x = A.x0 + n.tr + Math.random() * (A.w - 2 * n.tr);
      n.y = L.worldTop - n.tr - 20 - Math.random() * 80; n.r = n.tr;
      n.fx = n.x; n.fy = n.y; n.releaseAt = o.t0 + 520 + k * stag;
    }
    if (n.releaseAt != null) L.pending++;
    G.map.set(i, n);
  });
  if (held.length) tween(520, u => { held.forEach(n => { if (n.releaseAt == null) return; n.x = n.sx + (n.hx - n.sx) * u; n.y = n.sy + (n.hy - n.sy) * u; n.fx = n.x; n.fy = n.y; }); }, null, d3.easeCubicInOut);
  if (G.reduced) G.map.forEach(n => { n.r = n.tr; n.an = null; });
}
/* ความสูงของโลกระดับ 2 (เลื่อนดูได้เมื่อโหลดเพิ่มจนกองสูงเกินจอ) */
function updateWorldTop() {
  const L = G.l2, A = G.area;
  let area = 0;
  for (let k = 0; k < L.loaded; k++) { const i = L.all[k]; const r = Math.max(L.scale(rankOf(i)), floorR(i)) + 3; area += Math.PI * r * r; }
  const pileH = area / (A.w * .72);   // กองจริงอัดแน่นราว 72% ของแถบที่มันกินอยู่
  L.worldTop = Math.min(0, A.y1 - pileH - 70);
  G.scMax = L.worldTop < 0 ? -L.worldTop + 10 : 0;
}
function loadMore() {
  if (!G || G.level !== 'cluster' || !G.l2) return false;
  const L = G.l2, cap = Math.min(L.all.length, L2_MAX);
  if (L.loaded >= cap) return false;
  const batch = Math.max(24, Math.round(L.n0 * .7));
  const next = Math.min(cap, L.loaded + batch), from = L.loaded;
  L.loaded = next;
  updateWorldTop();
  addNodes(L.all.slice(from, next), { t0: performance.now() - 300, fresh: true });
  G.simNodes = Array.from(G.map.values());
  G.sim.nodes(G.simNodes);
  refreshDraw();
  if (G.reduced) { G.map.forEach(n => { n.releaseAt = null; n.fx = n.fy = null; }); settleSync(700); paint(); }
  else { L.sleep = 0; L.unjam = 0; startSim(.8, .06); }
  /* เลื่อนขึ้นไปดูฟองใหม่ตก */
  const to = G.scMax, from0 = G.sc;
  tween(700, u => { G.sc = from0 + (to - from0) * u; G.scDirty = true; }, null, d3.easeCubicInOut);
  G.scDirty = true; renderHud(); emit();
  return true;
}
function setScroll(v) {
  if (!G || G.level !== 'cluster' || G.scMax <= 0) return;
  G.sc = clamp(v, 0, G.scMax); G.scDirty = true; kick();
}
function paintScrollbar() {
  if (!G.sbar) return;
  if (G.level !== 'cluster' || G.scMax <= 0) { G.sbar.style.display = 'none'; return; }
  const A = G.area, trackH = A.y1 - A.y0, total = trackH + G.scMax;
  const h = Math.max(30, trackH * trackH / total), y = A.y0 + (trackH - h) * (1 - G.sc / G.scMax);
  G.sbar.style.display = '';
  G.sbar.setAttribute('x', G.W - 7); G.sbar.setAttribute('y', y.toFixed(1)); G.sbar.setAttribute('height', h.toFixed(1));
}

/* ═════ ระดับ 3: เครือข่าย ═════ */
function ringAxes(depth) {
  /* วงรีต้องเว้นขอบเท่ารัศมีฟองใหญ่สุด ไม่งั้นฟองริมจะถูกผนังดันเข้ามาทับกัน */
  const A = G.area, sm = G.rLo * SAT_RATIO + 8, rxMax = A.w / 2 - sm, ryMax = A.h / 2 - sm;
  const f = depth === 1 ? .52 : depth === 2 ? .86 : 1;
  let a = rxMax * (depth === 1 ? .6 : f), b = ryMax * f;   // เวทีกว้าง: ให้วงในกว้างตาม
  if (depth === 1) {
    const need = G.l3.rC + G.rLo * 1.3 + 10;   // ฟองรอบข้างขนาดกลางต้องไม่ชนฟองกลาง
    a = Math.max(a, Math.min(need, rxMax)); b = Math.max(b, Math.min(need, ryMax));
  }
  return { cx: A.cx, cy: A.cy, a: Math.max(a, 30), b: Math.max(b, 30) };
}
function enterFocus(idx, from) {
  const A = areaFor('focus'); G.area = A;
  const prev = G.level;
  G.rLo = rLoFor(A);
  const keepNodes = prev === 'cluster' || prev === 'focus';
  if (!keepNodes) {
    if (G.sim) { G.sim.stop(); G.sim = null; G.simRun = false; }
    clearWorld(false);
  }
  if (prev === 'clusters') {
    /* ก้อนหดหายไป แล้วเครือข่ายค่อยผุดจากกลางจอ */
    G.cn.forEach(c => { c.an = null; c.fx = c.fy = null; });
    G.cghost = G.cn.slice(); G.cn = [];
    G.cghost.forEach(c => animate(c, 'k', 0, 260, 0, d3.easeCubicIn));
    if (G.reduced) { G.cghost.forEach(c => { if (c.el.parentNode) c.el.parentNode.removeChild(c.el); }); G.cghost = []; }
  }
  if (G.sim && prev === 'cluster') { G.sim.stop(); G.simRun = false; }
  G.gL1.style.display = G.cghost.length ? '' : 'none';
  G.gWorld.style.display = '';
  G.level = 'focus';
  /* เลื่อนโลกกลับตำแหน่งปกติ */
  if (G.sc) { const f0 = G.sc; tween(380, u => { G.sc = f0 * (1 - u); G.scDirty = true; }); }
  G.scMax = 0; G.l2 = null;
  const rC = Math.min(CENTER_RATIO * G.rLo, .3 * Math.min(A.w, A.h));
  const L = G.l3 = { center: idx, cur: idx, net: new Map(), expanded: new Set(), edges: new Map(), rC, hiddenN: 0 };
  L.net.set(idx, { i: idx, depth: 0, parent: -1, w: 0, mask: 0 });
  /* จำนวนคำชั้นแรกตามเส้นรอบวงของวงรี */
  const rg = ringAxes(1), per = 2 * Math.PI * Math.sqrt((rg.a * rg.a + rg.b * rg.b) / 2);
  const k1 = clamp(Math.floor(per / (2 * G.rLo * 1.4 + 8)), 4, L3_RING1_MAX);
  addChildren(idx, k1);
  rebuildFocus(true);
  return true;
}
function addChildren(p, k) {
  const L = G.l3, d = L.net.get(p).depth + 1;
  let added = 0;
  const list = nb(p).list;
  for (let q = 0; q < list.length && added < k; q++) {
    const j = list[q][0];
    if (L.net.has(j)) continue;
    L.net.set(j, { i: j, depth: d, parent: p, w: list[q][2], mask: list[q][1] });
    added++;
  }
  L.expanded.add(p);
  return added;
}
function expandNode(i) {
  const L = G.l3;
  L.cur = i;
  if (L.expanded.has(i)) { refreshRing(); return; }
  const info = L.net.get(i);
  if (!info) return;
  /* งบพื้นที่: ถ้าเกิน ตัดใบที่ยังไม่ได้กางและไกลสุดออก (ไม่ตัดคำที่กางไว้แล้ว) */
  const want = L3_EXPAND;
  const avail = nb(i).list.filter(e => !L.net.has(e[0])).length;
  const add = Math.min(want, avail);
  if (!add) { L.expanded.add(i); refreshRing(); setNote('ไม่มีคำเชื่อมโยงเพิ่มแล้ว'); return; }
  const rLo = G.rLo, A = G.area, budget = L3_FILL * A.w * A.h;
  const avg = Math.PI * Math.pow(rLo * 1.5 + 4, 2);
  const used = () => { let s = Math.PI * Math.pow(L.rC + 4, 2); L.net.forEach(v => { if (v.depth > 0) s += avg; }); return s; };
  let guard = 0;
  while ((used() + add * avg > budget || L.net.size + add > L3_NET_MAX) && guard++ < 80) {
    let victim = null, vs = -1;
    L.net.forEach((v, key) => {
      if (v.depth < 1 || L.expanded.has(key) || key === i) return;
      const hasKids = Array.from(L.net.values()).some(o => o.parent === key);
      if (hasKids) return;
      const s = v.depth * 1000 - v.w;
      if (s > vs) { vs = s; victim = key; }
    });
    if (victim == null) break;
    L.net.delete(victim);
  }
  const got = addChildren(i, add);
  setNote('กางเพิ่ม ' + got + ' คำจาก ' + G.words[i][0]);
  rebuildFocus(false);
}
function setNote(t) { G.note = t; renderHud(); }
function refreshRing() {
  G.map.forEach(n => { if (n.el) n.el.classList.toggle('wg-cur', n.i === G.l3.cur); });
  renderHud(); emit();
}
function rebuildFocus(first) {
  const L = G.l3, A = G.area, rLo = G.rLo;
  const sats = Array.from(L.net.values()).filter(v => v.depth > 0);
  const sc = rankScale(sats.length ? sats.map(v => rankOf(v.i)) : [1], rLo, rLo * SAT_RATIO);
  /* คำที่ไม่อยู่ในเครือข่าย: หายไป (หดเป็นศูนย์แล้วลบ) */
  Array.from(G.map.values()).forEach(n => { if (!L.net.has(n.i)) makeGhost(n); });
  let k = 0;
  L.net.forEach((v, i) => {
    let n = G.map.get(i);
    const tr = v.depth === 0 ? L.rC : Math.max(sc(rankOf(i)), floorR(i));
    if (!n) {
      n = mkNode(i);
      const par = v.parent >= 0 ? G.map.get(v.parent) : null;
      const a = Math.random() * Math.PI * 2;
      n.x = par ? par.x + Math.cos(a) * 4 : A.cx; n.y = par ? par.y + Math.sin(a) * 4 : A.cy;
      n.r = 0; G.map.set(i, n);
      animate(n, 'r', tr, 620, first ? 120 + k * 28 : k * 40, d3.easeBackOut.overshoot(1.8));
      k++;
    } else {
      animate(n, 'r', tr, 480, 0, d3.easeBackOut.overshoot(1.3));
    }
    n.tr = tr; n.depth = v.depth; n.parent = v.parent; n.R = null;
    n.fx = null; n.fy = null; n.releaseAt = null; n.vx = 0; n.vy = 0;
    n.pin = v.depth === 0;
    if (v.depth === 0) { n.ax = A.cx; n.ay = A.cy; n.ak = .12; n.homeK = .12; }
    else { n.ak = 0; n.homeK = .05; }
    if (G.reduced) n.r = tr;
  });
  /* เส้น */
  recomputeEdges();
  G.simNodes = Array.from(G.map.values());
  const links = [];
  L.edges.forEach(e => { if (!e.dying) links.push({ source: e.a, target: e.b, tree: e.tree, w: e.w }); });
  if (!G.sim || G.sim.__lvl !== 'focus') {
    if (G.sim) G.sim.stop();
    G.sim = d3.forceSimulation().randomSource(d3.randomLcg(.29)).alphaDecay(.035).velocityDecay(.2).stop();
    G.sim.__lvl = 'focus';
    G.sim.force('link', d3.forceLink().distance(d => d.source.tr + d.target.tr + (d.tree ? 16 : 50)).strength(d => d.tree ? .3 : .008))
      .force('charge', d3.forceManyBody().strength(d => -16 - d.tr * .9).distanceMax(260))
      .force('collide', d3.forceCollide(d => d.r + 5).strength(.92).iterations(3))
      .force('center', d3.forceCenter(A.cx, A.cy).strength(.04))
      .force('ring', ringForce(depth => ringAxes(depth), .055))
      .force('anchor', anchorForce())
      .force('bounds', boundsForce(A, 'box'));
  }
  G.sim.nodes(G.simNodes);
  G.sim.force('link').links(links);
  G.sim.force('center').x(A.cx).y(A.cy);
  G.sim.force('bounds', boundsForce(A, 'box'));
  G.needHomes = true;
  G.simNodes.forEach(n => { if (n.depth > 0) n.ak = 0; });
  refreshDraw();
  G.map.forEach(n => { if (n.el) { n.el.classList.toggle('wg-ctr', n.depth === 0); n.el.classList.toggle('wg-cur', n.i === L.cur); n.el.setAttribute('tabindex', '0'); } });
  if (G.reduced) { G.map.forEach(n => { n.r = n.tr; }); settleSync(500); paint(); }
  else startSim(first ? 1 : .9, 0);
  /* นับคำที่ซ่อนเพราะพื้นที่: เพื่อนบ้านของคำกลางที่ไม่ได้ขึ้น */
  const c1 = Array.from(L.net.values()).filter(v => v.depth === 1).length;
  L.hiddenN = Math.max(0, nb(L.center).list.length - c1);
  buildEdgeDom();
  renderHud(); emit();
  kick();
}
function recomputeEdges() {
  const L = G.l3, old = L.edges, next = new Map();
  const key = (a, b) => a < b ? a + '-' + b : b + '-' + a;
  const mk = (a, b, tree) => {
    const info = nb(a).map.get(b) || nb(b).map.get(a);
    if (!info) return;
    const kk = key(a, b);
    let e = old.get(kk);
    if (!e) e = { key: kk, op: 0, an: null, lines: null, g: null };
    e.a = G.map.get(a); e.b = G.map.get(b); e.mask = info[0]; e.w = info[1]; e.tree = tree; e.dying = false;
    if (!e.a || !e.b) return;
    next.set(kk, e);
  };
  L.net.forEach((v, i) => { if (v.parent >= 0) mk(i, v.parent, true); });
  /* เส้นข้ามกันระหว่างคำที่เห็นอยู่ (เฉพาะที่แรง และไม่เกินหนึ่งเส้นต่อคำ) */
  const ids = Array.from(L.net.keys()), used = new Map();
  const cands = [];
  for (let p = 0; p < ids.length; p++) for (let q = p + 1; q < ids.length; q++) {
    const kk = key(ids[p], ids[q]);
    if (next.has(kk)) continue;
    const info = nb(ids[p]).map.get(ids[q]) || nb(ids[q]).map.get(ids[p]);
    if (info && info[1] >= 18) cands.push([ids[p], ids[q], info[1]]);
  }
  cands.sort((a, b) => b[2] - a[2]);
  cands.forEach(c => {
    if ((used.get(c[0]) || 0) >= 1 || (used.get(c[1]) || 0) >= 1) return;
    used.set(c[0], 1); used.set(c[1], 1); mk(c[0], c[1], false);
  });
  /* เส้นที่หายไป: จางออกแล้วลบ */
  old.forEach((e, kk) => {
    if (next.has(kk)) return;
    if (e.g && e.g.parentNode) { if (G.reduced) e.g.parentNode.removeChild(e.g); else { e.dying = true; animate(e, 'op', 0, 220, 0); G.dyingEdges.push(e); } }
  });
  L.edges = next;
}
function buildEdgeDom() {
  G.l3.edges.forEach(e => {
    if (e.g) { if (!G.reduced && e.op < (e.tree ? .85 : .45)) animate(e, 'op', e.tree ? .85 : .45, 360, 260); return; }
    const g = sv('g', { class: 'wg-edge' }, G.gEdges);
    const types = TYPES.filter(t => e.mask & t.bit), seg = 7, kk = Math.max(1, types.length);
    e.lines = types.map((t, q) => {
      const l = sv('line', { 'stroke-linecap': 'round' }, g);
      l.style.stroke = t.color;
      l.setAttribute('stroke-width', (1.1 + e.w / 100 * 4 + (e.tree ? .4 : 0)).toFixed(2));
      if (kk > 1) { l.setAttribute('stroke-dasharray', seg + ' ' + seg * (kk - 1)); l.setAttribute('stroke-dashoffset', -seg * q); }
      return l;
    });
    e.g = g;
    const target = e.tree ? .85 : .45;
    if (G.reduced) e.op = target; else { e.op = 0; animate(e, 'op', target, 360, 260); }
  });
  /* ลบ DOM ของเส้นที่จางจบ */
  G.dyingEdges = G.dyingEdges.filter(e => { if (e.op > .01) return true; if (e.g && e.g.parentNode) e.g.parentNode.removeChild(e.g); return false; });
}

/* ═════ นำทาง ═════ */
function navigate(t) {
  if (!G) return false;
  if (G.zooming && t.level !== 'clusters') return false;   // กำลังซูมเข้าก้อนอยู่ ไม่รับคำสั่งซ้อน
  const from = G.level;
  G.tok++;
  G.zooming = false; G.note = '';
  /* ประวัติ: push = ลงไปอีกระดับ, replace = แทนระดับเดิม */
  const entry = { level: t.level, key: t.key, idx: t.idx, by: G.groupBy };
  if (t.level === 'clusters') G.hist = [entry];
  else if (t.push) {
    if (!G.hist.length) G.hist = [{ level: 'clusters', by: G.groupBy }];
    G.hist.push(entry);
  } else if (t.replace) { if (G.hist.length) G.hist[G.hist.length - 1] = entry; else G.hist = [entry]; }
  if (t.level === 'cluster' && t.push && from === 'focus') {
    /* กลับจากเครือข่ายไปก้อน: ให้ประวัติเป็น ภาพรวม → ก้อน */
    G.hist = [{ level: 'clusters', by: G.groupBy }, entry];
  }
  if (t.level === 'clusters') {
    if (from === 'cluster' || from === 'focus') {
      const wasKey = G.groupKey;
      if (from === 'cluster') G.pile[wasKey + '|' + G.groupBy] = null;
      clearWorld(true);
      if (G.sim) { G.sim.stop(); G.simRun = false; }
      G.gWorld.style.display = '';
      if (from === 'cluster' && !G.reduced && t.zoomBack !== false) { backToClusters(wasKey); return true; }
    }
    if (from === 'clusters' && G.cn.length && !G.reduced && t.animateSwap) {
      G.cn.forEach((c, q) => animate(c, 'k', 0, 200, 0, d3.easeCubicIn));
      G.cghost = G.cn; G.cn = [];
      tween(230, () => {}, () => enterClusters(from, {}));
      return true;
    }
    enterClusters(from, {});
    return true;
  }
  if (t.level === 'cluster') {
    if (from === 'cluster' || from === 'focus') savePile(from);
    if (from === 'focus') clearEdgesAnimated();
    return enterCluster(t.key, from, { instant: from !== 'clusters' });
  }
  if (t.level === 'focus') {
    if (from === 'cluster') savePile(from);
    return enterFocus(t.idx, from);
  }
  return false;
}
function clearEdgesAnimated() {
  if (!G.l3) return;
  G.l3.edges.forEach(e => { if (e.g && e.g.parentNode) e.g.parentNode.removeChild(e.g); });
  G.l3.edges = new Map();
}
function savePile(from) {
  if (from !== 'cluster' || !G.l2) return;
  const pos = new Map();
  G.map.forEach(n => pos.set(n.i, { x: n.x, y: n.y }));
  G.pile[G.groupKey + '|' + G.groupBy] = { pos, loaded: G.l2.loaded };
}
/* กลับจากระดับ 2 ไประดับ 1: ฟองหด แล้วกล้องถอยออกจากก้อน */
function backToClusters(wasKey) {
  const A = areaFor('clusters');
  /* สร้างระดับ 1 แบบไม่มีแอนิเมชัน จัดวางให้นิ่งก่อน แล้วตั้งกล้องซูมค้างที่ก้อนเดิม */
  enterClusters('cluster', { noPop: true, keepWorld: true });
  settleSync(500);
  const c = G.cn.find(q => q.key === wasKey);
  if (!c) return;
  const cam = zoomCam(c, A);
  G.cam = { k: cam.k, tx: cam.tx, ty: cam.ty }; G.camDirty = true;
  G.cn.forEach(o => { if (o !== c) o.op = 0; });
  c.labOp = 0;
  const tok = G.tok;
  tween(260, () => {}, () => {
    tween(620, u => {
      G.cam = { k: cam.k + (1 - cam.k) * u, tx: cam.tx * (1 - u), ty: cam.ty * (1 - u) }; G.camDirty = true;
      G.cn.forEach(o => { if (o !== c) o.op = u; });
      c.labOp = clamp((u - .3) / .7, 0, 1);
      paintClusters();
    }, null);
  });
}
function finishEnter() { renderHud(); emit(); kick(); }

/* ═════ HUD ภายใน SVG ═════ */
/* วัดความกว้างข้อความด้วย canvas — getComputedTextLength() บังคับให้เบราว์เซอร์จัดเลย์เอาต์ทั้ง SVG ซึ่งช้าตอนเปลี่ยนระดับ */
function textW(str, fs) {
  if (!G.mctx) {
    G.mctx = document.createElement('canvas').getContext('2d');
    G.mfam = (getComputedStyle(document.documentElement).getPropertyValue('--ui') || '').trim() || 'system-ui, sans-serif';
  }
  let w = 0;
  try { G.mctx.font = fs + 'px ' + G.mfam; w = G.mctx.measureText(str).width; } catch (e) { w = 0; }
  if (!w || !isFinite(w)) w = str.length * fs * .6;
  return w + 1;
}
/* คำแปลสั้นที่ใส่ในความกว้าง maxW ได้: ตัดทีละคำแปล (ที่เครื่องหมายจุลภาค) ก่อน ค่อยตัดตัวอักษรแล้วใส่ … */
function fitGloss(txt, fs, maxW) {
  if (textW(txt, fs) <= maxW) return txt;
  const parts = txt.split(/,\s*/);
  for (let n = parts.length - 1; n >= 1; n--) { const s = parts.slice(0, n).join(', '); if (textW(s, fs) <= maxW) return s; }
  let s = parts[0];
  while (s.length > 2 && textW(s + '…', fs) > maxW) s = s.slice(0, -1).trim();
  return s + '…';
}
/* พิล HUD: o.h = ความสูง (ปุ่มบนจอสัมผัสสูง TAP_MIN เป้าแตะจึงเป็นตัวพิลเอง ไม่ใช่กรอบล่องหน), o.cy = ให้ศูนย์กลางแนวตั้งอยู่ที่ y นี้ (แทน o.y ที่เป็นขอบบน) */
function pill(parent, label, o) {
  o = o || {};
  const M = hudM(), fs = o.fs || M.fs, h = o.h || (o.onClick ? M.tapH : M.h), pad = h >= 36 ? 16 : 10;
  const g = sv('g', { class: 'wg-pill' + (o.cls ? ' ' + o.cls : '') + (o.onClick ? ' wg-btn' : '') }, parent);
  const rect = sv('rect', { rx: h / 2, height: h }, g);
  const t = sv('text', { x: pad, y: h / 2 + .5 }, g);
  t.textContent = label;
  if (fs !== 12) t.setAttribute('style', 'font-size:' + fs + 'px');
  let w = 0;
  w = textW(label, fs);
  if (!w || !isFinite(w)) w = label.length * fs * .6;
  w += 2 * pad;
  rect.setAttribute('width', w.toFixed(1));
  const x = o.anchor === 'end' ? o.x - w : o.x, y = o.cy != null ? o.cy - h / 2 : o.y;
  g.setAttribute('transform', 'translate(' + x.toFixed(1) + ',' + y.toFixed(1) + ')');
  if (o.onClick) {
    g.setAttribute('role', 'button'); g.setAttribute('tabindex', '0');
    if (o.aria) g.setAttribute('aria-label', o.aria);
    g.addEventListener('click', e => { e.stopPropagation(); o.onClick(); });
    g.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); o.onClick(); } });
  }
  return { g, w, x, h };
}
function crumbList() {
  const out = [{ t: 'ภาพรวม', go: () => clusters() }];
  let clIdx = null;
  for (let q = G.hist.length - 1; q >= 0; q--) if (G.hist[q].level === 'cluster') { clIdx = G.hist[q]; break; }
  if (clIdx) {
    const grp = (G.groupsCur || []).find(g => g.key === clIdx.key) || getGroups(G.groupBy).find(g => g.key === clIdx.key);
    out.push({ t: grp ? grp.label.short : String(clIdx.key), go: G.level === 'cluster' ? null : () => openCluster(clIdx.key) });
  }
  if (G.level === 'focus' && G.l3) { const w = G.words[G.l3.center]; out.push({ t: w[0] + ' ' + (w[2] || ''), go: null }); }
  return out;
}
function renderHud() {
  const h = G.gHud;
  syncPileTouch();   // ระดับ/ความสูงกองเปลี่ยนทุกครั้งที่ HUD วาดใหม่ — ตรวจว่ากองเลื่อนด้วยนิ้วได้หรือไม่
  while (h.firstChild) h.removeChild(h.firstChild);
  if (!G.level || G.level === 'transition') return;
  const W = G.W, narrow = W < 640, M = hudM();
  const st = stateObj();
  if (G.hud) {
    let x = 12;
    const cy1 = M.r1 + M.tapH / 2;   // ศูนย์กลางแนวตั้งของบรรทัดบนสุด (ปุ่มสูง tapH พิลธรรมดาสูง h จัดกึ่งกลางเดียวกัน)
    if (G.level === 'clusters') {
      [['rad', 'ตามราก'], ['lv', 'ตามระดับ HSK'], ['pos', 'ตามชนิดคำ']].forEach(([k, lab]) => {
        const p = pill(h, lab, { x, cy: cy1, cls: k === G.groupBy ? 'wg-on' : '', onClick: () => clusters(k), aria: 'จัดกลุ่ม' + lab });
        p.g.setAttribute('aria-pressed', k === G.groupBy ? 'true' : 'false');
        x += p.w + 6;
      });
    } else {
      const b = pill(h, '‹ ย้อน', { x, cy: cy1, onClick: () => back(), aria: 'ย้อนกลับหนึ่งระดับ' });
      x += b.w + 8;
      crumbList().forEach((c, q, arr) => {
        if (q) { const s = sv('text', { x: x, y: cy1, style: 'fill:var(--ink-3,#8a93a8);font-size:' + M.fs + 'px;dominant-baseline:central' }, h); s.textContent = '›'; x += M.fs; }
        const last = q === arr.length - 1;
        const p = pill(h, c.t, { x, cy: cy1, cls: last ? 'wg-strong' : '', onClick: c.go, h: c.go ? undefined : M.h });
        if (!c.go) { p.g.classList.remove('wg-btn'); p.g.removeAttribute('tabindex'); p.g.removeAttribute('role'); }
        x += p.w + 6;
      });
    }
    let txt;
    if (G.level === 'clusters') txt = fmt(G.cn.length || G.groupsCur.length) + ' ก้อน · ' + fmt(G.groupsCur.reduce((a, g) => a + g.count, 0)) + ' คำ';
    else if (G.level === 'cluster') txt = fmt(st.shown) + ' คำ' + (st.hidden ? ' จาก ' + fmt(st.shown + st.hidden) : '');
    else txt = fmt(st.shown) + ' คำ · ' + fmt(st.linksShown) + ' เส้น';
    pill(h, txt, { x: W - 12, cy: M.stack ? M.count + M.h / 2 : cy1, anchor: 'end', cls: 'wg-num wg-strong', h: M.h });
  }
  /* ปุ่มโหลดเพิ่ม (ระดับ 2) อยู่นอก hud toggle เพราะเป็นส่วนของเวที */
  if (G.level === 'cluster' && G.l2) {
    const y = G.hud ? M.more : 10;
    if (st.hidden > 0) {
      const cap = Math.min(G.l2.all.length, L2_MAX);
      const more = G.l2.loaded < cap;
      let note = G.narrow ? 'ซ่อนอีก ' + fmt(st.hidden) + ' คำ' : 'ซ่อนอีก ' + fmt(st.hidden) + ' คำ (พื้นที่ไม่พอ)';   // จอแคบ: ไม่ให้พิลหมายเหตุไปชนปุ่ม
      let x = W - 12, cy = y + M.tapH / 2;
      if (more) {
        const batch = Math.min(cap - G.l2.loaded, Math.max(24, Math.round(G.l2.n0 * .7)));
        const b = pill(h, 'โหลดเพิ่ม +' + fmt(batch), { x, y, anchor: 'end', cls: 'wg-go', onClick: loadMore, aria: 'โหลดคำเพิ่ม' });
        x -= b.w + 6; cy = y + b.h / 2;
      } else note += ' · แสดงสูงสุด ' + fmt(L2_MAX);
      pill(h, note, { x, cy: more ? cy : y + M.h / 2, anchor: 'end', h: M.h });
    }
  }
  /* ล่าง */
  const by = G.H - 10 - M.h;   // ขอบบนของแถวพิลล่างสุด (จอกว้างได้ G.H - 32 เหมือนเดิม)
  if (G.level === 'clusters') {
    if (G.hud) pill(h, G.touch ? 'ขนาดก้อน = จำนวนคำ · แตะก้อนเพื่อซูมเข้า' : 'ขนาดก้อน = จำนวนคำ · คลิกก้อนเพื่อซูมเข้า · ลากได้', { x: 12, y: by });
  } else if (G.level === 'focus' && G.l3) {
    const up = legendTop();   // จอแคบ: คำอธิบายอยู่บนสุดของเวที แถวใหม่ต่อลงมา (จอกว้าง: อยู่ล่างสุด แถวใหม่ต่อขึ้นไป)
    let x = 12, ly = up ? 10 : by;
    const present = TYPES.filter(t => Array.from(G.l3.edges.values()).some(e => !e.dying && (e.mask & t.bit)));
    present.forEach(t => {
      const g = sv('g', { class: 'wg-pill' }, h), text = G.narrow ? t.short : t.label;
      const rect = sv('rect', { rx: M.h / 2, height: M.h }, g);
      const ln = sv('line', { x1: 9, x2: 25, y1: M.h / 2, y2: M.h / 2, 'stroke-width': 3, 'stroke-linecap': 'round' }, g);
      ln.style.stroke = t.color;
      const tx = sv('text', { x: 31, y: M.h / 2 + .5 }, g); tx.textContent = text;
      if (M.fs !== 12) tx.setAttribute('style', 'font-size:' + M.fs + 'px');
      let w = textW(text, M.fs);
      if (!w) w = text.length * 7;
      rect.setAttribute('width', (w + 42).toFixed(1));
      if (x > 12 && x + w + 42 > W - 12) { x = 12; ly += up ? M.h + 6 : -(M.h + 6); }   // แคบเกินไป: ขึ้นบรรทัดใหม่
      g.setAttribute('transform', 'translate(' + x + ',' + ly + ')');
      x += w + 48;
    });
    const hint = G.note || (G.touch ? 'แตะฟองรอบข้างเพื่อกางต่อ · แตะฟองเดิมซ้ำเพื่อตั้งเป็นศูนย์กลาง' : 'คลิกฟองรอบข้างเพื่อกางต่อ · ดับเบิลคลิกเพื่อตั้งเป็นศูนย์กลาง');
    if (G.hud && (!narrow || !present.length)) pill(h, hint, { x: G.W - 12, y: by, anchor: 'end' });
  }
  const sb = sv('rect', { class: 'wg-scroll', width: 4, rx: 2, x: W - 7, y: 0, height: 0 }, h);
  sb.style.display = 'none'; G.sbar = sb; G.scDirty = true;
}

/* ═════ state / callback ═════ */
function stateObj() {
  const s = { level: G.level === 'transition' ? 'clusters' : G.level, groupBy: G.groupBy, clusterKey: null, clusterLabel: null,
    wordIndex: null, shown: 0, hidden: 0, linksShown: 0 };
  const total = G.words.length;
  if (s.level === 'clusters') {
    s.shown = G.dotCount || 0; s.hidden = Math.max(0, total - s.shown);
    s.clusters = (G.groupsCur || []).length; s.total = total;
  } else if (s.level === 'cluster' && G.l2) {
    s.clusterKey = G.groupKey; s.clusterLabel = G.grp ? G.grp.label.full : null;
    s.shown = G.l2.loaded; s.hidden = G.l2.all.length - G.l2.loaded; s.total = G.l2.all.length;
  } else if (s.level === 'focus' && G.l3) {
    let cl = null;
    for (let q = G.hist.length - 1; q >= 0; q--) if (G.hist[q].level === 'cluster') { cl = G.hist[q]; break; }
    if (cl) { const grp = (G.groupsCur || []).find(g => g.key === cl.key) || getGroups(G.groupBy).find(g => g.key === cl.key); s.clusterKey = cl.key; s.clusterLabel = grp ? grp.label.full : null; }
    s.wordIndex = G.l3.center;
    s.shown = G.l3.net.size; s.hidden = G.l3.hiddenN;
    s.linksShown = Array.from(G.l3.edges.values()).filter(e => !e.dying).length;
    s.current = G.l3.cur;
  }
  return s;
}
function emit(s) {
  if (!G || !G.onLevel) return;
  try { G.onLevel(s || stateObj()); } catch (e) { console.error('WordGraph onLevel:', e); }
}

/* ═════ API สาธารณะ ═════ */
function mount(svgEl, opts) {
  if (G) destroy();
  opts = opts || {};
  if (typeof d3 === 'undefined') throw new Error('WordGraph ต้องใช้ d3 v7');
  injectStyle();
  G = {
    el: svgEl, words: opts.words || [], links: opts.links || null, comps: opts.comps || {}, chars: opts.chars || {},
    colorOf: opts.colorOf || (() => 'var(--accent, #d93a1f)'), onSelect: opts.onSelect, onLevel: opts.onLevel,
    hud: opts.hud !== false, groupBy: ['rad', 'lv', 'pos'].indexOf(opts.groupBy) >= 0 ? opts.groupBy : 'rad',
    reduced: opts.reduced != null ? !!opts.reduced : !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches),
    level: null, hist: [], tweens: [], tok: 0, raf: 0, last: 0, acc: 0, sim: null, simRun: false, simNodes: [], needHomes: false,
    map: new Map(), ghosts: [], draw: [], cn: [], cghost: [], dyingEdges: [], pile: {}, groupCache: {}, groupsCur: null,
    fitCache: new Map(), rgbCache: new Map(), cam: { k: 1, tx: 0, ty: 0 }, camDirty: false, sc: 0, scMax: 0, scDirty: false,
    l2: null, l3: null, note: '', dragging: null, dotCount: 0, perf: { n: 0, sum: 0, max: 0 }
  };
  svgEl.classList.add('wg-svg');
  while (svgEl.firstChild) svgEl.removeChild(svgEl.firstChild);
  measure();
  const root = sv('g', { class: 'wg-root' }, svgEl);
  G.root = root;
  G.bg = sv('rect', { class: 'wg-bg', x: 0, y: 0, width: G.W, height: G.H, fill: 'transparent' }, root);
  G.gL1 = sv('g', { class: 'wg-l1' }, root);
  G.gWorld = sv('g', { class: 'wg-world' }, root);
  G.gEdges = sv('g', { class: 'wg-edges', 'pointer-events': 'none' }, G.gWorld);
  G.gNodes = sv('g', { class: 'wg-nodes' }, G.gWorld);
  G.gHud = sv('g', { class: 'wg-hud' }, root);
  G.probe = sv('rect', { width: 0, height: 0, visibility: 'hidden' }, root);
  G.gWorld.style.display = 'none';
  G.dragW = makeDragW(); G.dragC = makeDragC();
  /* พื้นหลัง: เมาส์ลากเลื่อนกองด้วย d3.drag; นิ้วไม่ผ่าน d3 (ดูหัวข้อ "นิ้วกับเมาส์") เลื่อนกองด้วย pileTouch* */
  d3.select(G.bg).call(d3.drag().filter(mouseOnly).on('drag', e => { if (G.level === 'cluster') setScroll(G.sc + e.dy); }))
    .on('touchstart.drag touchmove.drag touchend.drag touchcancel.drag', null);
  G.bg.style.touchAction = TOUCH_ACTION;
  svgEl.style.touchAction = TOUCH_ACTION;
  G.onPtr = e => { if (G && e.pointerType !== 'mouse') G.touchAt = performance.now(); };
  ['pointerdown', 'pointerup', 'pointercancel'].forEach(t => svgEl.addEventListener(t, G.onPtr, true));
  G.onTouchStart = pileTouchStart; G.onTouchMove = pileTouchMove; G.pileTouch = false; G.tp = null;
  svgEl.addEventListener('touchstart', G.onTouchStart, { passive: true });
  prepLinks();
  if (!opts.comps && !opts.chars) loadRadMeta();
  /* ฟอนต์เว็บโหลดเสร็จทีหลังได้ — วาด HUD ใหม่ให้ความกว้างปุ่มตรงกับตัวอักษรจริง */
  if (document.fonts && document.fonts.ready) { const inst = G; document.fonts.ready.then(() => { if (G === inst && G.level && G.level !== 'transition') renderHud(); }); }
  /* wheel เลื่อนกองที่สูงเกินจอ */
  G.onWheel = e => { if (G.level === 'cluster' && G.scMax > 0) { e.preventDefault(); setScroll(G.sc - e.deltaY); } };
  svgEl.addEventListener('wheel', G.onWheel, { passive: false });
  G.onKey = e => {
    if (e.key !== 'Escape') return;
    const t = e.target, tag = t && t.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (t && t.isContentEditable)) return;
    if (back()) e.preventDefault();
  };
  document.addEventListener('keydown', G.onKey);
  /* ขนาดเปลี่ยน / ธีมเปลี่ยน */
  if (window.ResizeObserver) {
    G.ro = new ResizeObserver(() => { clearTimeout(G.roT); G.roT = setTimeout(() => { if (G) resize(); }, 160); });
    G.ro.observe(svgEl);
  }
  G.mo = new MutationObserver(() => restyle());
  G.mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class'] });
  if (window.matchMedia) { G.mq = matchMedia('(prefers-color-scheme: dark)'); G.mqFn = () => restyle(); if (G.mq.addEventListener) G.mq.addEventListener('change', G.mqFn); }
}
/* ผู้เรียกไม่ได้ส่ง comps/chars มา: โหลด data/comps.json และ data/chars.json เองเพื่อให้ป้ายรากมีความหมายกำกับ */
function loadRadMeta() {
  const inst = G;
  const get = n => fetch('data/' + n + '.json').then(r => r.ok ? r.json() : null).catch(() => null);
  Promise.all([get('comps'), get('chars')]).then(res => {
    if (G !== inst || (!res[0] && !res[1])) return;
    if (res[0]) G.comps = res[0];
    if (res[1]) G.chars = res[1];
    G.groupCache = {};
    if (G.level === 'clusters' && !G.zooming && G.groupBy === 'rad') { enterClusters('meta', { noPop: true }); renderHud(); }
  });
}
function measure() {
  const r = G.el.getBoundingClientRect();
  G.W = Math.max(MIN_W, Math.round(r.width || G.el.clientWidth || 900));
  G.H = Math.max(320, Math.round(r.height || G.el.clientHeight || 620));
  const coarse = !!(window.matchMedia && matchMedia('(pointer: coarse)').matches);
  G.narrow = G.W <= NARROW_W || (coarse && Math.min(window.innerWidth, window.innerHeight) <= NARROW_W);   // โทรศัพท์แนวนอนก็นับ (ด้านสั้นของจอ <= NARROW_W)
  G.touch = G.narrow || coarse;
  /* viewBox ต้องเท่าขนาดจริงของ svg (ไม่ปัดเศษ) ไม่งั้นสเกลเพี้ยน เช่น 375.6px กับ viewBox 376 ทำให้ตัวอักษร 13px เหลือ 12.99px */
  const vw = r.width && r.width >= MIN_W ? r.width : G.W, vh = r.height && r.height >= 320 ? r.height : G.H;
  G.el.setAttribute('viewBox', '0 0 ' + +vw.toFixed(2) + ' ' + +vh.toFixed(2));
  if (G.bg) { G.bg.setAttribute('width', G.W); G.bg.setAttribute('height', G.H); }
}
/* ธีมเปลี่ยน: สีตัวอักษรบนฟองต้องคำนวณใหม่ */
function restyle() {
  if (!G) return;
  G.rgbCache.clear();
  const upd = n => { if (n.el && n.texts) { const f = textOn(n.color); n.texts.forEach(t => { t.style.fill = f; }); } };
  G.draw.forEach(upd);
}
function clusters(by) {
  if (!G) return false;
  const swap = by && by !== G.groupBy;
  if (by && ['rad', 'lv', 'pos'].indexOf(by) >= 0) G.groupBy = by;
  G.pile = {};
  navigate({ level: 'clusters', animateSwap: G.level === 'clusters' && swap });
  return true;
}
function openCluster(key) {
  if (!G) return false;
  if (key == null) return false;
  if (!G.groupsCur) G.groupsCur = fitGroups(G.groupBy, areaFor('clusters'));
  if (!G.groupsCur.some(g => g.key === String(key)) && !getGroups(G.groupBy).some(g => g.key === String(key))) return false;
  return navigate({ level: 'cluster', key: String(key), push: G.level !== 'cluster' ? true : false, replace: G.level === 'cluster' });
}
function focus(idx) {
  if (!G) return false;
  idx = +idx;
  if (!(idx >= 0 && idx < G.words.length)) return false;
  if (G.level === 'focus' && G.l3.center === idx) { G.l3.cur = idx; refreshRing(); return true; }
  return navigate({ level: 'focus', idx, push: G.level !== 'focus', replace: G.level === 'focus' });
}
function back() {
  if (!G || G.hist.length <= 1) return false;
  G.hist.pop();
  const prev = G.hist[G.hist.length - 1];
  const from = G.level;
  if (prev.level === 'clusters') {
    G.hist = [prev];
    G.pile = from === 'focus' ? G.pile : {};
    navigate({ level: 'clusters' });
  } else if (prev.level === 'cluster') {
    G.hist.pop();
    navigate({ level: 'cluster', key: prev.key, push: true });
  } else if (prev.level === 'focus') {
    G.hist.pop();
    navigate({ level: 'focus', idx: prev.idx, push: true });
  }
  return true;
}
function resize() {
  if (!G) return;
  const ow = G.W, oh = G.H;
  measure();
  if (Math.abs(ow - G.W) < 2 && Math.abs(oh - G.H) < 2) return;
  if (!G.level) return;
  G.tok++;
  const lv = G.level === 'transition' ? 'clusters' : G.level;
  if (lv === 'clusters') enterClusters('resize', { noPop: true });
  else if (lv === 'cluster') {
    savePile('cluster');
    enterCluster(G.groupKey, 'resize', { instant: true });
  } else if (lv === 'focus') {
    const L = G.l3, keepNet = L.net, keepEx = L.expanded, cur = L.cur;
    const A = areaFor('focus'); G.area = A; G.rLo = rLoFor(A);
    L.rC = Math.min(CENTER_RATIO * G.rLo, .3 * Math.min(A.w, A.h));
    G.sim = null;
    rebuildFocus(false);
    if (G.sim) G.sim.force('center').x(A.cx).y(A.cy);
  }
  renderHud();
}
function destroy() {
  if (!G) return;
  if (G.raf) cancelAnimationFrame(G.raf);
  if (G.sim) G.sim.stop();
  clearTimeout(G.roT);
  if (G.ro) G.ro.disconnect();
  if (G.mo) G.mo.disconnect();
  if (G.mq && G.mq.removeEventListener) G.mq.removeEventListener('change', G.mqFn);
  document.removeEventListener('keydown', G.onKey);
  G.el.removeEventListener('wheel', G.onWheel);
  G.el.removeEventListener('touchstart', G.onTouchStart);
  G.el.removeEventListener('touchmove', G.onTouchMove);
  ['pointerdown', 'pointerup', 'pointercancel'].forEach(t => G.el.removeEventListener(t, G.onPtr, true));
  G.el.style.touchAction = '';
  if (G.root && G.root.parentNode) G.root.parentNode.removeChild(G.root);
  G.el.classList.remove('wg-svg');
  G = null;
}

global.WordGraph = {
  mount, clusters, openCluster, focus, back, resize, destroy, loadMore,
  state() { return G ? stateObj() : null; },
  /* ใช้ตอนทดสอบ: ตรวจว่าทุกฟองมีตัวอักษรและอ่านออก */
  audit() {
    if (!G) return null;
    const out = { level: G.level, bubbles: 0, empty: 0, minFont: Infinity, minR: Infinity, maxR: 0, smallFont: 0, textOutside: 0,
      overlaps: 0, worstOverlap: 0, outOfBounds: 0 };
    const items = [];
    G.map.forEach(n => {
      if (!n.el || n.r < .5) return;
      out.bubbles++;
      const fs = n.fit.k * n.r;
      if (!n.texts || !n.texts.length || !n.texts.every(t => t.textContent)) out.empty++;
      out.minFont = Math.min(out.minFont, fs); out.minR = Math.min(out.minR, n.r); out.maxR = Math.max(out.maxR, n.r);
      if (fs < FS_MIN - .6 && n.r >= n.tr - .5) out.smallFont++;
      /* ตัวอักษรต้องอยู่ในวงกลมจริง (วัดจาก bbox ของ DOM ไม่ใช่สูตร) */
      let far = 0;
      n.texts.forEach(t => {
        try { const b = t.getBBox(); [[b.x, b.y], [b.x + b.width, b.y], [b.x, b.y + b.height], [b.x + b.width, b.y + b.height]].forEach(p => { far = Math.max(far, Math.hypot(p[0], p[1])); }); } catch (e) { /* ignore */ }
      });
      if (far > 100) out.textOutside++;
      items.push({ x: n.x, y: n.y, r: n.r, w: G.words[n.i][0] });
    });
    G.cn.forEach(c => items.push({ x: c.x, y: c.y, r: c.R, w: c.key }));
    if (!out.bubbles) { out.minFont = null; out.minR = null; }
    const A = G.area;
    for (let p = 0; p < items.length; p++) {
      const a = items[p];
      if (A && (a.x - a.r < A.x0 - 1 || a.x + a.r > A.x1 + 1 || a.y + a.r > A.y1 + 1)) out.outOfBounds++;
      for (let q = p + 1; q < items.length; q++) {
        const b = items[q], ov = a.r + b.r - Math.hypot(a.x - b.x, a.y - b.y);
        if (ov > 2) {
          out.overlaps++;
          if (ov > out.worstOverlap) { out.worstOverlap = +ov.toFixed(1); out.worstPair = [a.w, b.w, Math.round(a.x), Math.round(a.y), Math.round(b.x), Math.round(b.y)]; }
        }
      }
    }
    out.items = items.length;
    out.frameMs = G.perf.n ? { avg: +(G.perf.sum / G.perf.n).toFixed(2), max: +G.perf.max.toFixed(1), n: G.perf.n } : null;
    G.perf = { n: 0, sum: 0, max: 0 };
    return out;
  }
};
})(window);
