'use strict';
/* =========================================================
   화투 카드 아트 (20장) — 1~10월 · 광/열끗 · 띠
   고해상도 SVG · 전통 문양 디테일
   ========================================================= */
(function () {
  const F = '"Apple SD Gothic Neo","Malgun Gothic","Noto Sans KR",serif';
  const GWANG_MONTHS = [1, 3, 8];

  const MONTH_DATA = [
    { m: 1,  name: '송학',     band: '홍단', ribbon: '#b3342a', accent: '#c8342a' },
    { m: 2,  name: '매조',     band: '홍단', ribbon: '#b3342a', accent: '#b52a63' },
    { m: 3,  name: '벚꽃',     band: '홍단', ribbon: '#b3342a', accent: '#df7a9e' },
    { m: 4,  name: '흑싸리',   band: '초단', ribbon: '#2f6b3a', accent: '#5b4a9b' },
    { m: 5,  name: '난초',     band: '초단', ribbon: '#2f6b3a', accent: '#2f6b3a' },
    { m: 6,  name: '모란',     band: '청단', ribbon: '#26507d', accent: '#a51f47' },
    { m: 7,  name: '홍싸리',   band: '초단', ribbon: '#2f6b3a', accent: '#c0392b' },
    { m: 8,  name: '공산명월', band: '무단', ribbon: '#5a4a86', accent: '#2f4858' },
    { m: 9,  name: '국화',     band: '청단', ribbon: '#26507d', accent: '#c48b12' },
    { m: 10, name: '단풍',     band: '청단', ribbon: '#26507d', accent: '#b3541e' },
  ];

  /* ---------------- helpers ---------------- */
  const el = (cx, cy, rx, ry, fill, rot, op) =>
    `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="${fill}"` +
    (rot ? ` transform="rotate(${rot} ${cx} ${cy})"` : '') +
    (op == null ? '' : ` opacity="${op}"`) + '/>';

  function blossom(cx, cy, r, c1, c2, rot) {
    let s = `<g transform="rotate(${rot || 0} ${cx} ${cy})">`;
    for (let i = 0; i < 5; i++) {
      const a = (Math.PI * 2 / 5) * i - Math.PI / 2;
      s += `<circle cx="${(cx + Math.cos(a) * r * 0.58).toFixed(1)}" cy="${(cy + Math.sin(a) * r * 0.58).toFixed(1)}" r="${(r * 0.44).toFixed(1)}" fill="${c1}"/>`;
    }
    s += `<circle cx="${cx}" cy="${cy}" r="${(r * 0.27).toFixed(1)}" fill="${c2}"/>`;
    s += '</g>';
    return s;
  }

  function mum(cx, cy, r, c1, c2) {
    let s = '';
    const rings = [
      { k: 1.0, n: 16, col: c1, w: 0.38, h: 0.16 },
      { k: 0.84, n: 14, col: '#eab52c', w: 0.36, h: 0.16 },
      { k: 0.66, n: 12, col: '#f2cd62', w: 0.34, h: 0.15 },
      { k: 0.48, n: 10, col: c2, w: 0.32, h: 0.15 },
    ];
    rings.forEach((ring, ri) => {
      const rr = r * ring.k;
      for (let i = 0; i < ring.n; i++) {
        const a = (Math.PI * 2 / ring.n) * i + ri * 0.2;
        const px = cx + Math.cos(a) * rr * 0.5;
        const py = cy + Math.sin(a) * rr * 0.5;
        s += `<ellipse cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" rx="${(rr * ring.w).toFixed(1)}" ry="${(rr * ring.h).toFixed(1)}" fill="${ring.col}" transform="rotate(${(a * 180 / Math.PI + 90).toFixed(1)} ${px.toFixed(1)} ${py.toFixed(1)})"/>`;
      }
    });
    s += `<circle cx="${cx}" cy="${cy}" r="${(r * 0.16).toFixed(1)}" fill="#8a5c07"/>`;
    s += `<circle cx="${cx}" cy="${cy}" r="${(r * 0.09).toFixed(1)}" fill="#f7e2a4"/>`;
    return s;
  }

  function mapleLeaf(cx, cy, s, fill, rot, dark) {
    return `<g transform="translate(${cx},${cy}) rotate(${rot || 0}) scale(${s})">
      <path d="M0 -27 L4 -13 L13 -18 L11 -8 L22 -9 L15 -1 L24 5 L12 7 L14 17 L4 11 L0 23 L-4 11 L-14 17 L-12 7 L-24 5 L-15 -1 L-22 -9 L-11 -8 L-13 -18 L-4 -13 Z" fill="${fill}"/>
      <path d="M0 21 L0 -18 M0 6 L-13 1 M0 6 L12 1 M0 -6 L-8 -12 M0 -6 L7 -12" stroke="${dark || '#7c2a17'}" stroke-width="1.6" fill="none" opacity=".7" stroke-linecap="round"/>
    </g>`;
  }

  function pineTree(x, baseY, s) {
    return `<g transform="translate(${x},${baseY}) scale(${s})">
      <path d="M-3 -4 C-6 -46 -8 -92 -3 -126 C-1 -138 7 -139 10 -128 C5 -92 3 -48 6 -4 Z" fill="#6b4326"/>
      <path d="M-1 -12 C-1 -52 1 -94 4 -124" stroke="#8d5c34" stroke-width="2" fill="none" opacity=".65"/>
      <g fill="#1b5531">
        <ellipse cx="-26" cy="-58" rx="34" ry="13" transform="rotate(-8 -26 -58)"/>
        <ellipse cx="26" cy="-76" rx="32" ry="12" transform="rotate(6 26 -76)"/>
        <ellipse cx="-6" cy="-108" rx="27" ry="11" transform="rotate(-3 -6 -108)"/>
        <ellipse cx="-42" cy="-88" rx="21" ry="9"/>
        <ellipse cx="35" cy="-104" rx="18" ry="8"/>
      </g>
      <g fill="#2b7a45" opacity=".9">
        <ellipse cx="-30" cy="-62" rx="22" ry="7" transform="rotate(-8 -30 -62)"/>
        <ellipse cx="22" cy="-80" rx="20" ry="6" transform="rotate(6 22 -80)"/>
        <ellipse cx="-8" cy="-112" rx="17" ry="6"/>
      </g>
    </g>`;
  }

  function crane(x, y, s, flip) {
    return `<g transform="translate(${x},${y}) scale(${flip ? -s : s})">
      <path d="M-26 2 C-14 -10 12 -10 24 0 C16 10 -12 12 -26 2 Z" fill="#fdfbf2" stroke="#ded2b6" stroke-width=".7"/>
      <path d="M18 -2 C30 -10 38 -22 34 -30 C30 -24 20 -14 10 -6 Z" fill="#fdfbf2"/>
      <path d="M34 -30 C36 -40 42 -49 48 -53" stroke="#fdfbf2" stroke-width="4" fill="none" stroke-linecap="round"/>
      <circle cx="49" cy="-54" r="4.2" fill="#fdfbf2"/>
      <path d="M52 -56 l9 2 -9 3 z" fill="#c9a24a"/>
      <circle cx="50.6" cy="-58" r="1.7" fill="#c8342a"/>
      <path d="M-26 2 C-34 -4 -40 -2 -43 -8" stroke="#2b2620" stroke-width="3.2" fill="none" stroke-linecap="round"/>
      <path d="M-6 8 L-8 20 M4 9 L6 20" stroke="#6b4326" stroke-width="1.5" stroke-linecap="round"/>
      <path d="M14 0 C24 -4 31 -1 36 3" stroke="#e6dcc4" stroke-width="2" fill="none"/>
      <path d="M-14 -8 C-6 -14 6 -13 12 -6" stroke="#e6dcc4" stroke-width="2" fill="none"/>
    </g>`;
  }

  function bird(x, y, s, flip) {
    return `<g transform="translate(${x},${y}) scale(${flip ? -s : s})">
      <ellipse cx="0" cy="0" rx="13" ry="8" fill="#7a4b2a"/>
      <circle cx="11" cy="-6" r="6" fill="#8a5832"/>
      <path d="M16 -5 l7 2 -7 3 z" fill="#e0a92a"/>
      <circle cx="13" cy="-8" r="1.4" fill="#1d1a17"/>
      <path d="M-5 -6 C-16 -17 -27 -15 -31 -9 C-22 -6 -13 -2 -5 -2 Z" fill="#5e3a20"/>
      <path d="M-11 4 l-12 6 14 -2 z" fill="#5e3a20"/>
      <path d="M-2 7 l0 6 M4 7 l0 6" stroke="#4a2d18" stroke-width="1.2"/>
    </g>`;
  }

  function butterfly(x, y, s, c1, c2) {
    return `<g transform="translate(${x},${y}) scale(${s}) rotate(-14)">
      <path d="M0 0 C-10 -16 -26 -18 -26 -6 C-26 3 -12 6 0 0 Z" fill="${c1}"/>
      <path d="M0 0 C10 -16 26 -18 26 -6 C26 3 12 6 0 0 Z" fill="${c1}"/>
      <path d="M0 2 C-8 12 -20 16 -18 8 C-16 2 -8 1 0 2 Z" fill="${c2}"/>
      <path d="M0 2 C8 12 20 16 18 8 C16 2 8 1 0 2 Z" fill="${c2}"/>
      <ellipse cx="0" cy="1" rx="2.2" ry="9" fill="#3a2a18"/>
      <path d="M0 -8 C-4 -16 -7 -18 -9 -20 M0 -8 C4 -16 7 -18 9 -20" stroke="#3a2a18" stroke-width="1.2" fill="none"/>
      <circle cx="-13" cy="-8" r="3.4" fill="#fff" opacity=".55"/>
      <circle cx="13" cy="-8" r="3.4" fill="#fff" opacity=".55"/>
    </g>`;
  }

  function boar(x, y, s) {
    return `<g transform="translate(${x},${y}) scale(${s})">
      <path d="M-26 4 C-30 -12 -16 -22 2 -22 C22 -22 34 -12 33 0 C33 10 20 14 2 14 C-12 14 -24 12 -26 4 Z" fill="#3b3229"/>
      <path d="M-26 4 C-38 2 -46 6 -48 12 C-44 18 -34 16 -26 12 Z" fill="#4a3f33"/>
      <path d="M-48 12 C-52 10 -54 13 -52 15" stroke="#e8e0cc" stroke-width="2.4" fill="none" stroke-linecap="round"/>
      <circle cx="-36" cy="4" r="1.9" fill="#f4ecd8"/>
      <path d="M-22 -18 C-26 -26 -34 -30 -38 -28 C-34 -24 -30 -20 -26 -16 Z" fill="#2c251d"/>
      <path d="M-14 -22 C-10 -32 -2 -36 4 -34 C-2 -30 -6 -26 -8 -20 Z" fill="#2c251d"/>
      <path d="M-6 14 l0 8 M10 14 l0 8 M22 13 l0 8" stroke="#2c251d" stroke-width="4" stroke-linecap="round"/>
      <path d="M-4 6 C6 3 16 3 24 8" stroke="#5c5040" stroke-width="1.4" fill="none"/>
    </g>`;
  }

  function deer(x, y, s) {
    return `<g transform="translate(${x},${y}) scale(${s})">
      <path d="M-30 6 C-32 -8 -20 -18 -2 -18 C16 -18 28 -10 28 0 C28 10 14 14 -2 14 C-16 14 -28 13 -30 6 Z" fill="#8a5a34"/>
      <path d="M-18 -14 C-22 -22 -20 -30 -14 -34 C-12 -28 -10 -22 -8 -16 Z" fill="#8a5a34"/>
      <path d="M-10 -16 C-8 -26 -2 -32 6 -34 C2 -28 0 -22 -2 -16 Z" fill="#8a5a34"/>
      <path d="M-24 -10 C-30 -18 -36 -20 -42 -19 C-36 -15 -32 -11 -28 -6 Z" fill="#96703f"/>
      <path d="M-40 -19 C-44 -27 -42 -33 -37 -37 C-36 -30 -36 -25 -34 -20 Z" fill="#96703f"/>
      <path d="M-40 -19 C-48 -22 -53 -27 -54 -33 C-49 -31 -45 -27 -39 -23 Z" fill="#96703f"/>
      <path d="M-42 -25 L-33 -25 M-44 -30 L-34 -33 M-46 -32 L-52 -38" stroke="#5f3a1f" stroke-width="2.2" stroke-linecap="round" fill="none"/>
      <circle cx="-40" cy="-16" r="2.4" fill="#2a1c10"/>
      <path d="M-12 14 l0 9 M10 14 l0 9 M20 12 l0 9" stroke="#6b4326" stroke-width="4.4" stroke-linecap="round"/>
      <path d="M-30 0 C-22 4 -14 4 -6 1" stroke="#734a29" stroke-width="1.6" fill="none" opacity=".8"/>
      <g fill="#f0e6cf" opacity=".85">
        <circle cx="-14" cy="-6" r="2.4"/><circle cx="-3" cy="-10" r="2"/><circle cx="7" cy="-3" r="2.2"/><circle cx="15" cy="-11" r="1.8"/><circle cx="19" cy="1" r="2"/><circle cx="-20" cy="-2" r="1.8"/>
      </g>
    </g>`;
  }

  function bridge() {
    return `<g>
      <path d="M22 196 C56 168 144 168 178 196" fill="none" stroke="#a3231c" stroke-width="5" stroke-linecap="round"/>
      <path d="M22 190 C56 162 144 162 178 190" fill="none" stroke="#c8352a" stroke-width="2" opacity=".8"/>
      <path d="M22 196 L34 168 M178 196 L166 168 M100 178 L100 158" stroke="#8f1d16" stroke-width="3" stroke-linecap="round"/>
      <path d="M14 200 Q100 184 186 200 L186 206 Q100 192 14 206 Z" fill="#7f9a86" opacity=".55"/>
    </g>`;
  }

  function cup() {
    return `<g>
      <path d="M62 190 q38 -8 76 0 l-4 14 q-34 8 -68 0 Z" fill="#d8a83a"/>
      <path d="M62 190 q38 -8 76 0" stroke="#f6e3a4" stroke-width="2" fill="none"/>
      <path d="M68 204 q32 6 64 0" stroke="#8f6a14" stroke-width="2" fill="none" opacity=".7"/>
      <path d="M100 188 q-2 -8 4 -12" stroke="#5a7a4a" stroke-width="1.4" fill="none"/>
      <path d="M104 176 q-8 -6 -4 -14 q8 2 8 10" fill="#3f7a45"/>
    </g>`;
  }

  function mountains() {
    return `<g>
      <path d="M14 206 L48 128 L70 160 L96 112 L126 168 L150 136 L188 206 Z" fill="#33505f" opacity=".92"/>
      <path d="M14 206 L48 128 L66 152 L44 206 Z" fill="#26414f"/>
      <path d="M96 112 L126 168 L108 206 L82 206 Z" fill="#3f6070" opacity=".85"/>
      <path d="M14 206 L188 206 L188 210 L14 210 Z" fill="#2a404d"/>
    </g>`;
  }

  function geese(x, y, s) {
    let out = `<g transform="translate(${x},${y}) scale(${s})" stroke="#f4ead2" stroke-width="2.2" fill="none" stroke-linecap="round" opacity=".95">`;
    const pts = [[0, 0], [22, -14], [44, -24], [-22, 12], [-44, 22], [10, 18], [-10, -6]];
    for (const [px, py] of pts) out += `<path d="M${px - 7} ${py} q7 -6 7 0 q0 -6 7 0"/>`;
    out += '</g>';
    return out;
  }

  function wisteria(x, y, s, col) {
    let out = `<g transform="translate(${x},${y}) scale(${s})">`;
    out += `<path d="M-26 -30 C-14 0 -8 26 0 44" stroke="#4a3a1e" stroke-width="2" fill="none"/>`;
    for (let i = 0; i < 4; i++) {
      const bx = -22 + i * 13;
      const by = -14 + i * 10;
      out += `<path d="M${bx} ${by} C${bx + 6} ${by + 10} ${bx + 2} ${by + 24} ${bx + 4} ${by + 34}" stroke="#4a3a1e" stroke-width="1.2" fill="none"/>`;
      for (let j = 0; j < 5; j++) {
        const yy = by + 8 + j * 8;
        out += `<circle cx="${(bx + 3 + (j % 2) * 5).toFixed(1)}" cy="${yy}" r="${(4.4 - j * 0.5).toFixed(1)}" fill="${j % 2 ? col : '#7c6bbd'}"/>`;
      }
    }
    out += `<path d="M-24 -34 C-8 -22 8 -34 22 -24" stroke="#4a3a1e" stroke-width="1.6" fill="none"/>`;
    out += `<g fill="#3f7a45"><ellipse cx="-18" cy="-30" rx="7" ry="3.4" transform="rotate(-20 -18 -30)"/><ellipse cx="14" cy="-30" rx="6" ry="3" transform="rotate(16 14 -30)"/></g>`;
    out += '</g>';
    return out;
  }

  function orchid(x, y, s) {
    return `<g transform="translate(${x},${y}) scale(${s})">
      <path d="M-10 0 C-40 -26 -46 -70 -30 -96" stroke="#2f6b3a" stroke-width="3.4" fill="none" stroke-linecap="round"/>
      <path d="M-2 0 C-8 -34 2 -70 16 -92" stroke="#3d8048" stroke-width="3" fill="none" stroke-linecap="round"/>
      <path d="M10 0 C30 -20 44 -48 40 -74" stroke="#2f6b3a" stroke-width="3.2" fill="none" stroke-linecap="round"/>
      <path d="M-24 -8 C-40 -18 -52 -16 -64 -24" stroke="#3d8048" stroke-width="2.4" fill="none" stroke-linecap="round"/>
      <path d="M-30 -96 C-22 -104 -10 -102 -4 -94 C-12 -90 -22 -90 -30 -96 Z" fill="#2f6b3a"/>
      <g>
        <ellipse cx="-26" cy="-96" rx="9" ry="5" transform="rotate(-30 -26 -96)" fill="#8e44ad"/>
        <ellipse cx="-18" cy="-104" rx="9" ry="4.6" transform="rotate(28 -18 -104)" fill="#a15ec4"/>
        <ellipse cx="-24" cy="-108" rx="8" ry="4.2" transform="rotate(-6 -24 -108)" fill="#7b3596"/>
        <circle cx="-22" cy="-100" r="2.6" fill="#f2e3b6"/>
      </g>
      <g>
        <ellipse cx="42" cy="-78" rx="8" ry="4.4" transform="rotate(38 42 -78)" fill="#a15ec4"/>
        <ellipse cx="34" cy="-84" rx="8" ry="4" transform="rotate(-24 34 -84)" fill="#8e44ad"/>
        <circle cx="39" cy="-80" r="2.2" fill="#f2e3b6"/>
      </g>
    </g>`;
  }

  function peony(cx, cy, r) {
    let s = `<g transform="translate(${cx},${cy})">`;
    s += `<g fill="#8f1a3c">`;
    for (let i = 0; i < 9; i++) {
      const a = (Math.PI * 2 / 9) * i;
      s += `<ellipse cx="${(Math.cos(a) * r * 0.62).toFixed(1)}" cy="${(Math.sin(a) * r * 0.62).toFixed(1)}" rx="${(r * 0.46).toFixed(1)}" ry="${(r * 0.34).toFixed(1)}" transform="rotate(${(a * 180 / Math.PI).toFixed(0)} ${(Math.cos(a) * r * 0.62).toFixed(1)} ${(Math.sin(a) * r * 0.62).toFixed(1)})"/>`;
    }
    s += `</g><g fill="#c93a63">`;
    for (let i = 0; i < 7; i++) {
      const a = (Math.PI * 2 / 7) * i + 0.4;
      s += `<ellipse cx="${(Math.cos(a) * r * 0.35).toFixed(1)}" cy="${(Math.sin(a) * r * 0.35).toFixed(1)}" rx="${(r * 0.3).toFixed(1)}" ry="${(r * 0.22).toFixed(1)}" transform="rotate(${(a * 180 / Math.PI).toFixed(0)} ${(Math.cos(a) * r * 0.35).toFixed(1)} ${(Math.sin(a) * r * 0.35).toFixed(1)})"/>`;
    }
    s += `</g><circle r="${(r * 0.3).toFixed(1)}" fill="#e8849f"/><circle r="${(r * 0.14).toFixed(1)}" fill="#f7dbe3"/>`;
    s += `<g fill="#2f6b3a"><ellipse cx="${-r * 0.8}" cy="${r * 0.78}" rx="${r * 0.42}" ry="${r * 0.2}" transform="rotate(-18 ${-r * 0.8} ${r * 0.78})"/><ellipse cx="${r * 0.8}" cy="${r * 0.78}" rx="${r * 0.42}" ry="${r * 0.2}" transform="rotate(18 ${r * 0.8} ${r * 0.78})"/></g>`;
    s += '</g>';
    return s;
  }

  function bushClover(x, y, s, col) {
    let out = `<g transform="translate(${x},${y}) scale(${s})">`;
    for (let i = 0; i < 3; i++) {
      const bx = -22 + i * 22;
      out += `<path d="M${bx} 40 C${bx - 6} 12 ${bx + 4} -12 ${bx - 2} -34" stroke="#8a3b22" stroke-width="2.2" fill="none"/>`;
      for (let j = 0; j < 7; j++) {
        const t = j / 6;
        const yy = 34 - t * 66;
        const xx = bx + Math.sin(t * 5 + i) * 8;
        out += `<ellipse cx="${xx.toFixed(1)}" cy="${yy.toFixed(1)}" rx="5.6" ry="3.6" fill="${j % 2 ? col : '#a3231c'}" transform="rotate(${(t * 90 - 30).toFixed(0)} ${xx.toFixed(1)} ${yy.toFixed(1)})"/>`;
      }
    }
    out += '</g>';
    return out;
  }

  function curtain() {
    let stripes = '';
    for (let i = 0; i < 13; i++) {
      stripes += `<rect x="${20 + i * 12.4}" y="34" width="12.4" height="48" fill="${i % 2 ? '#a3231c' : '#cd3a2b'}"/>`;
    }
    return `<g>
      <rect x="20" y="34" width="161" height="48" fill="#8f1d16"/>
      ${stripes}
      <path d="M20 82 q10 10 20 0 q10 10 20 0 q10 10 20 0 q10 10 20 0 q10 10 20 0 q10 10 20 0 q10 10 20 0 q10 10 20 0 L181 82 L181 88 q-10 8 -20 0 q-10 8 -20 0 q-10 8 -20 0 q-10 8 -20 0 q-10 8 -20 0 q-10 8 -20 0 q-10 8 -20 0 q-10 8 -20 0 Z" fill="#7a1418"/>
      <rect x="20" y="30" width="161" height="6" fill="#d8ae5c"/>
      <path d="M20 34 L181 34" stroke="#f2dba2" stroke-width="1" opacity=".7"/>
      <path d="M30 82 l0 14 M170 82 l0 14" stroke="#d8ae5c" stroke-width="2"/>
      <circle cx="30" cy="98" r="3.4" fill="#e8c879"/><circle cx="170" cy="98" r="3.4" fill="#e8c879"/>
    </g>`;
  }

  /* ---------------- 월별 그림 ---------------- */
  const ART = {
    1: () => `<g>
      <circle cx="140" cy="64" r="25" fill="#c8342a"/>
      <circle cx="140" cy="64" r="25" fill="none" stroke="#8f1e16" stroke-width="1.2" opacity=".7"/>
      <circle cx="132" cy="56" r="8" fill="#e05a44" opacity=".45"/>
      ${pineTree(62, 202, 1)}
      ${crane(128, 116, 1.02, false)}
      <path d="M18 204 Q100 192 182 202 L182 208 Q100 198 18 210 Z" fill="#c9b684" opacity=".55"/>
    </g>`,
    2: () => `<g>
      <path d="M22 204 C56 176 96 140 132 104 C148 88 158 74 168 58" stroke="#6b4326" stroke-width="3.4" fill="none" stroke-linecap="round"/>
      <path d="M94 142 C110 150 124 154 140 152" stroke="#6b4326" stroke-width="2.2" fill="none" stroke-linecap="round"/>
      <path d="M132 104 C120 92 106 88 94 90" stroke="#6b4326" stroke-width="2" fill="none" stroke-linecap="round"/>
      <path d="M52 184 C44 172 34 166 24 166" stroke="#6b4326" stroke-width="1.8" fill="none" stroke-linecap="round"/>
      ${blossom(152, 62, 15, '#b52a63', '#f6d8e4')}
      ${blossom(126, 96, 13, '#c93a72', '#f8e0ea')}
      ${blossom(98, 92, 11, '#b52a63', '#f6d8e4')}
      ${blossom(60, 172, 12, '#c93a72', '#f8e0ea')}
      ${blossom(30, 158, 9, '#b52a63', '#f6d8e4')}
      <g fill="#8f1d4a"><circle cx="170" cy="76" r="4.4"/><circle cx="86" cy="104" r="3.6"/><circle cx="44" cy="182" r="3.4"/></g>
      ${bird(64, 128, 1.05, false)}
    </g>`,
    3: () => `<g>
      ${curtain()}
      <path d="M24 206 C60 180 100 168 136 152 C152 144 164 138 176 130" stroke="#6b4326" stroke-width="3" fill="none" stroke-linecap="round"/>
      <path d="M108 166 C118 178 128 186 142 190" stroke="#6b4326" stroke-width="2" fill="none" stroke-linecap="round"/>
      ${blossom(150, 132, 15, '#e07a9e', '#fff3f6')}
      ${blossom(118, 158, 13, '#e88aac', '#fff3f6')}
      ${blossom(78, 178, 12, '#e07a9e', '#fff3f6')}
      ${blossom(44, 194, 9, '#ef9fbb', '#fff3f6')}
      ${blossom(172, 106, 8, '#e88aac', '#fff3f6')}
      <g fill="#f4b7c9" opacity=".9"><circle cx="96" cy="140" r="2.4"/><circle cx="136" cy="176" r="2.2"/><circle cx="58" cy="160" r="2"/><circle cx="164" cy="150" r="2.2"/></g>
    </g>`,
    4: () => `<g>
      ${wisteria(96, 116, 1.25, '#5b4a9b')}
      ${bird(150, 164, 1.15, true)}
      <path d="M18 204 Q100 190 182 202" stroke="#2f6b3a" stroke-width="2" fill="none" opacity=".45"/>
    </g>`,
    5: () => `<g>
      ${bridge()}
      ${orchid(104, 190, 0.92)}
    </g>`,
    6: () => `<g>
      ${peony(96, 112, 46)}
      ${butterfly(154, 70, 1.05, '#c48b12', '#8a5a12')}
      <path d="M20 204 Q100 190 182 202" stroke="#2f6b3a" stroke-width="2" fill="none" opacity=".4"/>
    </g>`,
    7: () => `<g>
      ${bushClover(104, 118, 1.15, '#c0392b')}
      ${boar(88, 172, 1.0)}
      <path d="M18 204 Q100 192 182 202" stroke="#8a3b22" stroke-width="2" fill="none" opacity=".35"/>
    </g>`,
    8: () => `<g>
      <circle cx="120" cy="76" r="38" fill="#f7e7b8"/>
      <circle cx="120" cy="76" r="38" fill="none" stroke="#dfc47f" stroke-width="1.4"/>
      <circle cx="108" cy="64" r="7" fill="#fff8dd" opacity=".6"/>
      <circle cx="132" cy="88" r="4" fill="#e8d29a" opacity=".8"/>
      ${mountains()}
      ${geese(76, 66, 1.05)}
      <path d="M18 206 Q100 198 182 206" stroke="#26414f" stroke-width="2" fill="none" opacity=".5"/>
    </g>`,
    9: () => `<g>
      ${mum(100, 104, 62, '#e2a51c', '#b57d0d')}
      <path d="M100 158 C100 168 96 176 94 184" stroke="#2f6b3a" stroke-width="3" fill="none"/>
      <ellipse cx="66" cy="170" rx="16" ry="7" fill="#2f6b3a" transform="rotate(-18 66 170)"/>
      <ellipse cx="132" cy="176" rx="14" ry="6" fill="#2f6b3a" transform="rotate(14 132 176)"/>
      ${cup()}
    </g>`,
    10: () => `<g>
      <path d="M24 70 C50 66 66 82 84 92 C104 102 118 94 136 82" stroke="#7c3b1a" stroke-width="3" fill="none" stroke-linecap="round"/>
      <path d="M84 92 C88 114 84 130 76 144" stroke="#7c3b1a" stroke-width="2.2" fill="none" stroke-linecap="round"/>
      <path d="M52 74 C44 86 34 92 24 92" stroke="#7c3b1a" stroke-width="2" fill="none" stroke-linecap="round"/>
      ${mapleLeaf(154, 62, 1.05, '#c0392b', 14)}
      ${mapleLeaf(128, 46, 0.86, '#b3541e', -22)}
      ${mapleLeaf(44, 96, 0.78, '#d8542a', -8)}
      ${mapleLeaf(64, 142, 0.72, '#b3541e', 24)}
      ${deer(104, 184, 1.45)}
      <path d="M18 206 Q100 198 182 206" stroke="#7c3b1a" stroke-width="2" fill="none" opacity=".4"/>
    </g>`,
  };

  function ribbonBand(md) {
    const y = 212;
    return `<g>
      <path d="M13 ${y} Q60 ${y - 8} 100 ${y} T187 ${y} L187 268 Q140 260 100 268 T13 268 Z" fill="${md.ribbon}"/>
      <path d="M13 ${y + 2} Q60 ${y - 6} 100 ${y + 2} T187 ${y + 2}" stroke="rgba(255,255,255,.45)" stroke-width="1.4" fill="none"/>
      <path d="M13 ${y + 50} Q60 ${y + 42} 100 ${y + 50} T187 ${y + 50}" stroke="rgba(0,0,0,.22)" stroke-width="1.2" fill="none"/>
      <g opacity=".22" stroke="#fff" stroke-width="1">
        ${Array.from({ length: 9 }, (_, i) => `<path d="M${20 + i * 19} ${y + 8} q6 24 0 48"/>`).join('')}
      </g>
      <text x="100" y="${y + 36}" font-size="13" font-weight="800" letter-spacing="4" fill="rgba(255,255,255,.92)" text-anchor="middle" font-family="${F}">${md.band}</text>
    </g>`;
  }

  function gwangSeal() {
    return `<g transform="translate(168,38)">
      <circle r="19" fill="url(#gwangGlow)" opacity=".95"/>
      <g transform="rotate(-9)">
        <rect x="-13" y="-13" width="26" height="26" rx="3" fill="#b3231c" stroke="url(#goldG)" stroke-width="2.2"/>
        <rect x="-9.5" y="-9.5" width="19" height="19" rx="1.6" fill="none" stroke="#ffe9a8" stroke-width=".8" opacity=".75"/>
        <text y="6.4" font-size="15.5" font-weight="900" fill="#ffe9a8" text-anchor="middle" font-family="${F}">光</text>
      </g>
    </g>`;
  }

  function typeBadge(type) {
    const isYeol = type === 'yeol';
    return `<g>
      <rect x="128" y="256" width="50" height="17" rx="3.5" fill="${isYeol ? '#a3231c' : '#1c5f63'}" stroke="rgba(255,255,255,.35)" stroke-width=".7"/>
      <text x="153" y="268.6" font-size="10" font-weight="800" fill="#fff6e2" text-anchor="middle" font-family="${F}" letter-spacing="1">${isYeol ? '열끗' : '띠'}</text>
    </g>`;
  }

  function faceSVG(card) {
    const md = MONTH_DATA[card.month - 1];
    const isTti = card.type === 'tti';
    const pic = ART[card.month]();
    const art = isTti
      ? `<g transform="translate(100,126) scale(.8) translate(-100,-126)">${pic}</g>${ribbonBand(md)}`
      : `<g transform="translate(100,150) scale(1.12) translate(-100,-150)">${pic}</g>`;
    const numSize = card.month === 10 ? 12 : 14.5;
    return `<svg viewBox="0 0 200 300" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid meet" aria-hidden="true" focusable="false">
      <rect x="2.6" y="2.6" width="194.8" height="294.8" rx="16" fill="#b3231c"/>
      <rect x="6.4" y="6.4" width="187.2" height="287.2" rx="13" fill="#faf3e1"/>
      <rect x="6.4" y="6.4" width="187.2" height="287.2" rx="13" fill="url(#paperGrain)" opacity=".85"/>
      <rect x="11.5" y="11.5" width="177" height="277" rx="10" fill="none" stroke="#d5b877" stroke-width="1.2"/>
      <rect x="15.5" y="15.5" width="169" height="269" rx="8" fill="none" stroke="#a3231c" stroke-width=".7" opacity=".3"/>
      ${art}
      <path d="M6.4 120 L60 6.4 L104 6.4 L6.4 176 Z" fill="url(#glossG)" opacity=".55"/>
      <path d="M150 293 L194 236 L194 293 Z" fill="url(#glossG)" opacity=".4"/>
      <circle cx="28" cy="28" r="14" fill="#1e1a15"/>
      <circle cx="28" cy="28" r="14" fill="none" stroke="url(#goldG)" stroke-width="1.8"/>
      <circle cx="28" cy="28" r="10.5" fill="none" stroke="#f7e7bd" stroke-width=".5" opacity=".45"/>
      <text x="28" y="${card.month === 10 ? 33.6 : 33.4}" font-size="${numSize}" font-weight="800" fill="#f7e7bd" text-anchor="middle" font-family="${F}">${card.month}</text>
      ${card.type === 'gwang' ? gwangSeal() : typeBadge(card.type)}
      <text x="15" y="288" font-size="10.5" font-weight="700" fill="#8c7449" font-family="${F}" letter-spacing="1.2">${card.name}</text>
      <text x="185" y="288" font-size="8" font-weight="600" fill="#a8946a" text-anchor="end" font-family="${F}" opacity=".8">${md.name}</text>
    </svg>`;
  }

  window.HWATU = { MONTH_DATA, GWANG_MONTHS, faceSVG };
})();
