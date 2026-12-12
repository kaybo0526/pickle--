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
  function blossom(cx, cy, r, c1, c2, rot) {
    let s = `<g transform="rotate(${rot || 0} ${cx} ${cy})">`;
    for (let i = 0; i < 5; i++) {
      const a = (Math.PI * 2 / 5) * i - Math.PI / 2;
      s += `<circle cx="${(cx + Math.cos(a) * r * 0.56).toFixed(1)}" cy="${(cy + Math.sin(a) * r * 0.56).toFixed(1)}" r="${(r * 0.46).toFixed(1)}" fill="${c1}"/>`;
    }
    s += `<circle cx="${cx}" cy="${cy}" r="${(r * 0.28).toFixed(1)}" fill="${c2}"/>`;
    s += `<g stroke="${c2}" stroke-width=".8" opacity=".8">`;
    for (let i = 0; i < 5; i++) {
      const a = (Math.PI * 2 / 5) * i - Math.PI / 2 + 0.3;
      s += `<line x1="${cx}" y1="${cy}" x2="${(cx + Math.cos(a) * r * 0.66).toFixed(1)}" y2="${(cy + Math.sin(a) * r * 0.66).toFixed(1)}"/>`;
    }
    s += '</g></g>';
    return s;
  }

  function mum(cx, cy, r, c1, c2) {
    let s = '';
    for (let ring = 0; ring < 3; ring++) {
      const rr = r * (1 - ring * 0.24);
      const n = 20 - ring * 4;
      const col = ['#d99a10', '#efb92f', '#f7d97e'][ring];
      for (let i = 0; i < n; i++) {
        const a = (Math.PI * 2 / n) * i + ring * 0.16;
        const px = cx + Math.cos(a) * rr * 0.44;
        const py = cy + Math.sin(a) * rr * 0.44;
        s += `<ellipse cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" rx="${(rr * 0.40).toFixed(1)}" ry="${(rr * 0.115).toFixed(1)}" fill="${col}" transform="rotate(${(a * 180 / Math.PI).toFixed(1)} ${px.toFixed(1)} ${py.toFixed(1)})"/>`;
      }
    }
    s += `<circle cx="${cx}" cy="${cy}" r="${(r * 0.21).toFixed(1)}" fill="${c2}"/>`;
    s += `<circle cx="${cx}" cy="${cy}" r="${(r * 0.21).toFixed(1)}" fill="none" stroke="#8a5c07" stroke-width="1.4"/>`;
    for (let i = 0; i < 8; i++) {
      const a = (Math.PI * 2 / 8) * i;
      s += `<circle cx="${(cx + Math.cos(a) * r * 0.1).toFixed(1)}" cy="${(cy + Math.sin(a) * r * 0.1).toFixed(1)}" r="${(r * 0.03).toFixed(1)}" fill="#f7e2a4" opacity=".9"/>`;
    }
    s += `<g fill="${c1}" opacity=".9">`;
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI * 2 / 6) * i + 0.3;
      s += `<circle cx="${(cx + Math.cos(a) * r * 0.13).toFixed(1)}" cy="${(cy + Math.sin(a) * r * 0.13).toFixed(1)}" r="${(r * 0.028).toFixed(1)}"/>`;
    }
    s += '</g>';
    return s;
  }

  function mapleLeaf(cx, cy, s, fill, rot) {
    let g = '';
    for (let i = 0; i < 5; i++) {
      g += `<g transform="rotate(${i * 72})"><path d="M0 4 C-7 -2 -9 -11 -7 -18 L-2.5 -14 L0 -26 L2.5 -14 L7 -18 C9 -11 7 -2 0 4 Z" fill="${fill}"/></g>`;
    }
    g += `<path d="M0 5 L0 19" stroke="#6f2412" stroke-width="2.6" stroke-linecap="round"/><circle r="2.2" fill="#6f2412"/>`;
    g += `<g stroke="#6f2412" stroke-width=".9" opacity=".55" fill="none"><path d="M0 0 L0 -16"/><path d="M0 0 L-11 -7"/><path d="M0 0 L11 -7"/></g>`;
    return `<g transform="translate(${cx},${cy}) rotate(${rot || 0}) scale(${s})">${g}</g>`;
  }

  function pineTree(x, baseY, s) {
    return `<g transform="translate(${x},${baseY}) scale(${s})">
      <path d="M-7 0 C-11 -62 -13 -124 -7 -176 C-5 -189 9 -190 12 -176 C8 -124 6 -62 10 0 Z" fill="#6b4326"/>
      <path d="M-3 -10 C-2 -64 1 -126 4 -172" stroke="#9a6a3f" stroke-width="2.4" fill="none" opacity=".55"/>
      <g fill="#194f2e" stroke="#123c22" stroke-width=".8">
        <ellipse cx="-30" cy="-64" rx="42" ry="16" transform="rotate(-8 -30 -64)"/>
        <ellipse cx="30" cy="-86" rx="40" ry="15" transform="rotate(7 30 -86)"/>
        <ellipse cx="-8" cy="-122" rx="34" ry="14" transform="rotate(-4 -8 -122)"/>
        <ellipse cx="-50" cy="-98" rx="26" ry="11"/>
        <ellipse cx="42" cy="-118" rx="23" ry="10"/>
        <ellipse cx="-4" cy="-166" rx="26" ry="11"/>
        <ellipse cx="2" cy="-180" rx="15" ry="7"/>
      </g>
      <g fill="#2c7c46">
        <ellipse cx="-34" cy="-70" rx="28" ry="8.5" transform="rotate(-8 -34 -70)"/>
        <ellipse cx="26" cy="-92" rx="26" ry="7.5" transform="rotate(7 26 -92)"/>
        <ellipse cx="-10" cy="-128" rx="21" ry="7"/>
        <ellipse cx="40" cy="-124" rx="14" ry="5.5"/>
      </g>
      <g stroke="#3f9a5a" stroke-width="1.6" opacity=".8" stroke-linecap="round">
        <path d="M-52 -70 l-8 -3 M-44 -62 l-9 -1 M38 -90 l9 -3 M48 -84 l8 -1 M-18 -126 l-8 -3"/>
      </g>
    </g>`;
  }

  function crane(x, y, s, flip) {
    return `<g transform="translate(${x},${y}) scale(${flip ? -s : s})">
      <path d="M-26 4 C-36 0 -44 -6 -50 -16 C-42 -10 -34 -6 -24 -2 Z" fill="#2b2620"/>
      <path d="M-24 0 C-14 -11 10 -13 24 -3 C16 10 -8 12 -24 0 Z" fill="#fdfbf2" stroke="#e2d6bb" stroke-width=".7"/>
      <path d="M-12 -6 C-2 -14 12 -15 22 -9 C14 -2 -2 0 -12 -6 Z" fill="#f3eddd" stroke="#d9cdb0" stroke-width=".7"/>
      <path d="M-6 -8 C0 -12 10 -13 18 -10" stroke="#c6b99b" stroke-width="1.2" fill="none"/>
      <path d="M-16 8 C-14 12 -10 14 -6 14" stroke="#c8342a" stroke-width="0" fill="none"/>
      <path d="M22 -2 C32 -10 37 -20 35 -31" stroke="#fdfbf2" stroke-width="4.8" fill="none" stroke-linecap="round"/>
      <circle cx="35.5" cy="-34" r="4.6" fill="#fdfbf2"/>
      <path d="M39 -35 l10 2.6 -10 3.4 z" fill="#c9a24a"/>
      <circle cx="37" cy="-38" r="1.9" fill="#c8342a"/>
      <circle cx="36.4" cy="-35" r=".9" fill="#1d1a17"/>
      <path d="M-8 10 L-10 25 M3 10 L5 25" stroke="#8a6b3a" stroke-width="1.7" stroke-linecap="round"/>
      <path d="M-10 25 l-5 4 M-10 25 l4 4 M5 25 l-4 4 M5 25 l5 4" stroke="#8a6b3a" stroke-width="1.4" stroke-linecap="round"/>
      <path d="M18 -4 C24 -8 30 -7 33 -4" stroke="#e6dcc4" stroke-width="1.8" fill="none"/>
    </g>`;
  }

  function bird(x, y, s, flip) {
    return `<g transform="translate(${x},${y}) scale(${flip ? -s : s})">
      <path d="M-26 4 C-32 0 -38 -2 -42 -8 C-34 -8 -27 -5 -22 -1 Z" fill="#4a2d18"/>
      <path d="M-22 -4 C-14 -14 2 -16 12 -9 C16 0 8 8 -4 8 C-14 8 -21 4 -22 -4 Z" fill="#7a4b2a"/>
      <path d="M-12 -2 C-5 -8 5 -9 11 -6 C5 0 -5 2 -12 -2 Z" fill="#a4713f" opacity=".9"/>
      <path d="M-4 -6 C-8 -14 -16 -17 -22 -14 C-16 -10 -10 -6 -4 -4 Z" fill="#5e3a20"/>
      <circle cx="14" cy="-10" r="7.6" fill="#8a5832"/>
      <path d="M20 -10 l10 3 -10 4 z" fill="#e0a92a"/>
      <circle cx="16.5" cy="-12.5" r="1.8" fill="#1d1a17"/>
      <circle cx="17" cy="-13" r=".7" fill="#fff" opacity=".8"/>
      <path d="M-6 8 l-1 7 M4 8 l1 7" stroke="#4a2d18" stroke-width="1.5" stroke-linecap="round"/>
      <path d="M-22 0 C-26 4 -27 8 -25 12" stroke="#4a2d18" stroke-width="1.6" fill="none"/>
    </g>`;
  }

  function butterfly(x, y, s, c1, c2) {
    return `<g transform="translate(${x},${y}) scale(${s}) rotate(-14)">
      <path d="M0 0 C-12 -20 -30 -22 -30 -7 C-30 4 -14 8 0 0 Z" fill="${c1}"/>
      <path d="M0 0 C12 -20 30 -22 30 -7 C30 4 14 8 0 0 Z" fill="${c1}"/>
      <path d="M0 3 C-10 15 -24 19 -21 9 C-18 2 -9 1 0 3 Z" fill="${c2}"/>
      <path d="M0 3 C10 15 24 19 21 9 C18 2 9 1 0 3 Z" fill="${c2}"/>
      <ellipse cx="0" cy="2" rx="2.6" ry="11" fill="#3a2a18"/>
      <path d="M0 -9 C-5 -18 -8 -21 -11 -23 M0 -9 C5 -18 8 -21 11 -23" stroke="#3a2a18" stroke-width="1.4" fill="none"/>
      <circle cx="-15" cy="-9" r="4.2" fill="#fff" opacity=".5"/>
      <circle cx="15" cy="-9" r="4.2" fill="#fff" opacity=".5"/>
      <circle cx="-16" cy="-9" r="1.8" fill="${c2}"/>
      <circle cx="16" cy="-9" r="1.8" fill="${c2}"/>
    </g>`;
  }

  function boar(x, y, s) {
    return `<g transform="translate(${x},${y}) scale(${s})">
      <path d="M-34 6 C-40 -12 -24 -26 0 -26 C26 -26 40 -14 39 0 C39 12 24 18 2 18 C-16 18 -32 15 -34 6 Z" fill="#3b3229"/>
      <path d="M-2 -26 C10 -30 24 -26 31 -18 C24 -14 10 -16 -2 -20 Z" fill="#5a4c3c" opacity=".9"/>
      <g stroke="#2c251d" stroke-width="2" stroke-linecap="round" opacity=".9">
        <path d="M-14 -22 l3 -7 M-4 -24 l2 -8 M6 -24 l2 -8 M16 -22 l3 -7"/>
      </g>
      <path d="M-34 6 C-46 2 -56 8 -58 16 C-52 23 -40 21 -32 15 Z" fill="#4a3f33"/>
      <path d="M-58 16 C-64 14 -66 18 -63 21 C-60 23 -56 21 -54 18 Z" fill="#5a4d3e"/>
      <path d="M-58 13 C-62 6 -64 2 -68 0 C-65 6 -63 11 -62 15 Z" fill="#e8e0cc"/>
      <path d="M-54 21 C-52 25 -48 27 -44 26" stroke="#efe8d6" stroke-width="2.6" fill="none" stroke-linecap="round"/>
      <circle cx="-44" cy="6" r="2.2" fill="#f4ecd8"/>
      <path d="M-24 -24 C-30 -34 -40 -38 -46 -35 C-40 -30 -34 -26 -28 -21 Z" fill="#2c251d"/>
      <path d="M-8 17 l0 11 M10 17 l0 11 M26 15 l0 11" stroke="#2c251d" stroke-width="5" stroke-linecap="round"/>
      <path d="M34 2 C42 0 48 4 48 10" stroke="#2c251d" stroke-width="2.4" fill="none" stroke-linecap="round"/>
      <path d="M-6 9 C6 5 18 6 28 12" stroke="#5c5040" stroke-width="1.6" fill="none"/>
      <path d="M-26 2 C-22 8 -16 11 -8 11" stroke="#2c251d" stroke-width="1.2" fill="none" opacity=".6"/>
    </g>`;
  }

  function deer(x, y, s) {
    return `<g transform="translate(${x},${y}) scale(${s})">
      <path d="M-34 8 C-36 -8 -22 -20 0 -20 C20 -20 34 -12 34 -1 C34 11 18 16 0 16 C-18 16 -32 15 -34 8 Z" fill="#8a5a34"/>
      <path d="M-34 6 C-44 -2 -52 -12 -50 -22 C-43 -15 -36 -9 -28 -4 Z" fill="#96703f"/>
      <path d="M-50 -22 C-53 -32 -50 -40 -44 -44 C-43 -36 -41 -30 -38 -24 Z" fill="#96703f"/>
      <path d="M-44 -44 C-46 -52 -44 -58 -39 -62 C-38 -54 -40 -48 -40 -42 Z" fill="#a8804c"/>
      <path d="M-50 -24 C-56 -30 -58 -37 -57 -43 C-52 -38 -49 -32 -45 -27 Z" fill="#96703f"/>
      <path d="M-47 -36 L-36 -38 M-45 -45 L-34 -48 M-53 -34 L-58 -40" stroke="#5f3a1f" stroke-width="2.4" stroke-linecap="round" fill="none"/>
      <circle cx="-48" cy="-18" r="2.6" fill="#2a1c10"/>
      <circle cx="-46" cy="-19" r=".9" fill="#fff" opacity=".7"/>
      <path d="M-16 16 l0 11 M10 16 l0 11 M26 13 l0 11" stroke="#6b4326" stroke-width="5" stroke-linecap="round"/>
      <path d="M-34 0 C-24 5 -14 5 -4 2" stroke="#734a29" stroke-width="1.8" fill="none" opacity=".8"/>
      <path d="M32 -4 C40 -8 46 -6 50 0" stroke="#6b4326" stroke-width="2.6" fill="none" stroke-linecap="round"/>
      <g fill="#f0e6cf" opacity=".85">
        <circle cx="-14" cy="-6" r="2.6"/><circle cx="-3" cy="-11" r="2.1"/><circle cx="8" cy="-3" r="2.4"/><circle cx="17" cy="-12" r="1.9"/><circle cx="21" cy="1" r="2.2"/><circle cx="-22" cy="-2" r="1.9"/><circle cx="4" cy="7" r="1.8"/>
      </g>
    </g>`;
  }

  function wisteria(x, y, s, col, flip) {
    return `<g transform="translate(${x},${y}) scale(${flip ? -s : s})">
      <path d="M-46 -16 C-26 -8 -10 4 2 20" stroke="#5a4322" stroke-width="3" fill="none" stroke-linecap="round"/>
      <path d="M-40 20 C-30 4 -18 -8 -6 -18" stroke="#5a4322" stroke-width="2" fill="none" opacity=".7"/>
      ${[0, 1, 2].map((i) => {
        const bx = -34 + i * 20;
        const by = -6 + i * 10;
        let g = `<path d="M${bx} ${by} C${bx + 8} ${by + 12} ${bx + 2} ${by + 30} ${bx + 6} ${by + 46}" stroke="#5a4322" stroke-width="1.6" fill="none"/>`;
        for (let j = 0; j < 6; j++) {
          const yy = by + 10 + j * 7.5;
          const xx = bx + 3 + Math.sin(j * 1.1) * 5;
          g += `<circle cx="${xx.toFixed(1)}" cy="${yy.toFixed(1)}" r="${(5.2 - j * 0.55).toFixed(1)}" fill="${j % 2 ? col : '#7c6bbd'}"/>`;
          g += `<circle cx="${(xx + 3).toFixed(1)}" cy="${(yy + 2).toFixed(1)}" r="${(3.6 - j * 0.4).toFixed(1)}" fill="#9a86d6" opacity=".8"/>`;
        }
        return g;
      }).join('')}
      <g fill="#3f7a45">
        <ellipse cx="-42" cy="-20" rx="10" ry="4.6" transform="rotate(-24 -42 -20)"/>
        <ellipse cx="-16" cy="-24" rx="9" ry="4.2" transform="rotate(-10 -16 -24)"/>
        <ellipse cx="8" cy="-14" rx="8" ry="3.8" transform="rotate(16 8 -14)"/>
      </g>
    </g>`;
  }

  function orchid(x, y, s) {
    return `<g transform="translate(${x},${y}) scale(${s})">
      <path d="M-14 0 C-56 -34 -66 -94 -44 -132" stroke="#2f6b3a" stroke-width="4" fill="none" stroke-linecap="round"/>
      <path d="M-4 0 C-14 -44 0 -94 20 -124" stroke="#3d8048" stroke-width="3.6" fill="none" stroke-linecap="round"/>
      <path d="M14 0 C40 -26 58 -66 52 -100" stroke="#2f6b3a" stroke-width="4" fill="none" stroke-linecap="round"/>
      <path d="M-30 -6 C-50 -18 -66 -16 -82 -26" stroke="#3d8048" stroke-width="3" fill="none" stroke-linecap="round"/>
      <path d="M24 -4 C44 -10 62 -8 78 -18" stroke="#3d8048" stroke-width="2.6" fill="none" stroke-linecap="round"/>
      <path d="M-44 -132 C-36 -144 -20 -142 -12 -132 C-22 -126 -36 -126 -44 -132 Z" fill="#2f6b3a"/>
      <g transform="translate(-30,-146) rotate(-12)">
        <ellipse cx="0" cy="-13" rx="6" ry="13" fill="#9a4fbb"/>
        <ellipse cx="-12" cy="-3" rx="5.6" ry="11" transform="rotate(52 -12 -3)" fill="#a15ec4"/>
        <ellipse cx="12" cy="-3" rx="5.6" ry="11" transform="rotate(-52 12 -3)" fill="#a15ec4"/>
        <ellipse cx="-6" cy="5" rx="5" ry="9" transform="rotate(22 -6 5)" fill="#8e44ad"/>
        <ellipse cx="6" cy="5" rx="5" ry="9" transform="rotate(-22 6 5)" fill="#8e44ad"/>
        <path d="M0 8 C-5 12 -5 16 0 18 C5 16 5 12 0 8 Z" fill="#6f2d8a"/>
        <circle cx="0" cy="0" r="3.4" fill="#f2e3b6"/>
      </g>
      <g transform="translate(52,-110) rotate(14) scale(.86)">
        <ellipse cx="0" cy="-13" rx="6" ry="13" fill="#a15ec4"/>
        <ellipse cx="-12" cy="-3" rx="5.6" ry="11" transform="rotate(52 -12 -3)" fill="#b57ad0"/>
        <ellipse cx="12" cy="-3" rx="5.6" ry="11" transform="rotate(-52 12 -3)" fill="#b57ad0"/>
        <ellipse cx="-6" cy="5" rx="5" ry="9" transform="rotate(22 -6 5)" fill="#8e44ad"/>
        <ellipse cx="6" cy="5" rx="5" ry="9" transform="rotate(-22 6 5)" fill="#8e44ad"/>
        <path d="M0 8 C-5 12 -5 16 0 18 C5 16 5 12 0 8 Z" fill="#6f2d8a"/>
        <circle cx="0" cy="0" r="3.4" fill="#f2e3b6"/>
      </g>
      <g fill="#2f6b3a">
        <ellipse cx="-70" cy="-30" rx="14" ry="5.6" transform="rotate(-24 -70 -30)"/>
        <ellipse cx="70" cy="-22" rx="12" ry="5" transform="rotate(20 70 -22)"/>
      </g>
    </g>`;
  }

  function peony(cx, cy, r) {
    let s = `<g transform="translate(${cx},${cy})">`;
    s += '<g fill="#8f1a3c">';
    for (let i = 0; i < 10; i++) {
      const a = (Math.PI * 2 / 10) * i;
      const px = Math.cos(a) * r * 0.62, py = Math.sin(a) * r * 0.62;
      s += `<ellipse cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" rx="${(r * 0.46).toFixed(1)}" ry="${(r * 0.33).toFixed(1)}" transform="rotate(${(a * 180 / Math.PI).toFixed(0)} ${px.toFixed(1)} ${py.toFixed(1)})"/>`;
    }
    s += '</g><g fill="#c93a63">';
    for (let i = 0; i < 8; i++) {
      const a = (Math.PI * 2 / 8) * i + 0.35;
      const px = Math.cos(a) * r * 0.34, py = Math.sin(a) * r * 0.34;
      s += `<ellipse cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" rx="${(r * 0.3).toFixed(1)}" ry="${(r * 0.22).toFixed(1)}" transform="rotate(${(a * 180 / Math.PI).toFixed(0)} ${px.toFixed(1)} ${py.toFixed(1)})"/>`;
    }
    s += `</g><circle r="${(r * 0.3).toFixed(1)}" fill="#e8849f"/><circle r="${(r * 0.13).toFixed(1)}" fill="#f9e6ec"/>`;
    s += `<g fill="#2f6b3a">
      <ellipse cx="${-r * 0.85}" cy="${r * 0.8}" rx="${r * 0.46}" ry="${r * 0.2}" transform="rotate(-20 ${-r * 0.85} ${r * 0.8})"/>
      <ellipse cx="${r * 0.85}" cy="${r * 0.8}" rx="${r * 0.46}" ry="${r * 0.2}" transform="rotate(20 ${r * 0.85} ${r * 0.8})"/>
      <ellipse cx="0" cy="${r * 0.95}" rx="${r * 0.4}" ry="${r * 0.18}"/>
    </g>`;
    s += '</g>';
    return s;
  }

  function bushClover(x, y, s, col) {
    let out = `<g transform="translate(${x},${y}) scale(${s})">`;
    for (let i = 0; i < 3; i++) {
      const bx = -30 + i * 30;
      out += `<path d="M${bx} 0 C${bx - 8} -34 ${bx + 6} -74 ${bx - 2} -114" stroke="#7a3220" stroke-width="2.6" fill="none"/>`;
      for (let j = 0; j < 7; j++) {
        const t = j / 6;
        const yy = -6 - t * 104;
        const xx = bx + Math.sin(t * 4 + i) * 8;
        const dir = j % 2 ? 1 : -1;
        out += `<ellipse cx="${(xx + dir * 8).toFixed(1)}" cy="${yy.toFixed(1)}" rx="7.5" ry="4.2" fill="${j % 3 === 0 ? '#a3231c' : col}" transform="rotate(${dir * 34} ${xx.toFixed(1)} ${yy.toFixed(1)})"/>`;
        out += `<path d="M${(xx + dir * 2).toFixed(1)} ${yy.toFixed(1)} l${dir * 11} 0" stroke="#5e1d12" stroke-width=".8" opacity=".45"/>`;
      }
      for (let k = 0; k < 3; k++) {
        const fx = bx + Math.sin(k * 1.4 + i) * 10;
        out += `<path d="M${fx.toFixed(1)} -112 C${(fx - 5).toFixed(1)} -122 ${(fx - 2).toFixed(1)} -130 ${(fx + 2).toFixed(1)} -134 C${(fx + 6).toFixed(1)} -128 ${(fx + 5).toFixed(1)} -119 ${(fx + 1).toFixed(1)} -112 Z" fill="${col}"/>`;
      }
    }
    out += '</g>';
    return out;
  }

  function curtain() {
    let stripes = '';
    for (let i = 0; i < 13; i++) {
      stripes += `<rect x="${20 + i * 12.4}" y="38" width="12.4" height="52" fill="${i % 2 ? '#9c1f18' : '#c93a2b'}"/>`;
    }
    let scallop = '';
    for (let i = 0; i < 8; i++) scallop += `<path d="M${20 + i * 20.1} 90 q10.05 12 20.1 0"/>`;
    return `<g>
      <path d="M20 92 L181 92 L181 98 L20 98 Z" fill="#6f1015"/>
      ${stripes}
      <g fill="#7a1418" stroke="#e2bd6c" stroke-width="1.1">${scallop}</g>
      <rect x="18" y="34" width="164" height="7" rx="2" fill="#d8ae5c"/>
      <rect x="18" y="34" width="164" height="2.4" fill="#f6e3a4" opacity=".8"/>
      <path d="M18 41 L182 41" stroke="#8f6a14" stroke-width="1" opacity=".6"/>
      <path d="M26 98 l0 16 M174 98 l0 16" stroke="#d8ae5c" stroke-width="2.4"/>
      <circle cx="26" cy="116" r="4" fill="#e8c879"/><circle cx="174" cy="116" r="4" fill="#e8c879"/>
      <g fill="#8f1d16" opacity=".55">
        <path d="M44 41 l6 50 -12 0 z"/><path d="M96 41 l6 50 -12 0 z"/><path d="M148 41 l6 50 -12 0 z"/>
      </g>
    </g>`;
  }

  function bridge() {
    return `<g>
      <path d="M8 214 C46 186 154 186 192 214" fill="none" stroke="#8f1d16" stroke-width="9" stroke-linecap="round"/>
      <path d="M8 214 C46 186 154 186 192 214" fill="none" stroke="#c8352a" stroke-width="4" stroke-linecap="round"/>
      <path d="M18 206 C52 174 148 174 182 206" fill="none" stroke="#a3231c" stroke-width="3" stroke-linecap="round"/>
      <path d="M30 208 L36 190 M64 190 L68 174 M100 186 L102 168 M136 190 L134 174 M170 208 L164 190" stroke="#8f1d16" stroke-width="2.6" stroke-linecap="round"/>
      <path d="M8 218 Q100 208 192 218 L192 226 Q100 216 8 226 Z" fill="#5d7a68" opacity=".55"/>
    </g>`;
  }

  function cup() {
    return `<g>
      <path d="M62 208 q40 -9 78 0 l-5 16 q-34 9 -68 0 Z" fill="#d8a83a"/>
      <path d="M62 208 q40 -9 78 0" stroke="#f8e8b0" stroke-width="2.4" fill="none"/>
      <path d="M68 224 q32 6 64 0" stroke="#8f6a14" stroke-width="2" fill="none" opacity=".7"/>
      <path d="M70 213 q30 5 62 0" stroke="#b8862a" stroke-width="1.2" fill="none" opacity=".6"/>
      <path d="M104 206 q-3 -9 4 -14" stroke="#5a7a4a" stroke-width="1.6" fill="none"/>
      <path d="M108 192 q-9 -7 -4 -16 q9 3 9 12" fill="#3f7a45"/>
      <path d="M100 206 q3 3 3 6" stroke="#3f7a45" stroke-width="1.2" fill="none"/>
    </g>`;
  }

  function mountains() {
    return `<g>
      <path d="M8 232 L48 142 L74 178 L102 122 L136 186 L158 150 L196 232 Z" fill="#33505f"/>
      <path d="M8 232 L48 142 L64 168 L36 232 Z" fill="#25404e"/>
      <path d="M102 122 L136 186 L118 232 L88 232 Z" fill="#42697c" opacity=".9"/>
      <path d="M102 122 L114 146 L90 146 Z" fill="#dbe6e8" opacity=".8"/>
      <path d="M48 142 L58 162 L38 162 Z" fill="#dbe6e8" opacity=".65"/>
      <path d="M8 232 L196 232 L196 238 L8 238 Z" fill="#2a404d"/>
    </g>`;
  }

  function geese(x, y, s) {
    let out = `<g transform="translate(${x},${y}) scale(${s})" stroke="#f6eeda" stroke-width="2.6" fill="none" stroke-linecap="round" opacity=".95">`;
    const pts = [[0, 0], [26, -16], [52, -28], [-26, 14], [-52, 26], [14, 20], [-14, -6]];
    for (const [px, py] of pts) out += `<path d="M${px - 8} ${py} q8 -7 8 0 q0 -7 8 0"/>`;
    out += '</g>';
    return out;
  }

  function grass(y, col) {
    let s = `<g stroke="${col || '#2f6b3a'}" stroke-width="2" fill="none" stroke-linecap="round" opacity=".75">`;
    for (let i = 0; i < 9; i++) {
      const x = 22 + i * 19;
      s += `<path d="M${x} ${y} q3 -7 -2 -13 M${x + 5} ${y} q-1 -8 4 -12"/>`;
    }
    s += '</g>';
    return s;
  }

  /* ---------------- 월별 그림 ---------------- */
  const ART = {
    1: () => `<g>
      <circle cx="144" cy="82" r="31" fill="#c8342a"/>
      <circle cx="144" cy="82" r="31" fill="none" stroke="#8f1e16" stroke-width="1.4" opacity=".65"/>
      <circle cx="135" cy="72" r="10" fill="#e8604a" opacity=".35"/>
      ${pineTree(56, 232, 1.1)}
      ${crane(124, 150, 1.28, false)}
      ${crane(158, 104, 0.62, true)}
      <path d="M14 232 Q100 222 186 232" stroke="#8a6b3a" stroke-width="2" fill="none" opacity=".4"/>
      ${grass(230, '#2f6b3a')}
    </g>`,
    2: () => `<g>
      <path d="M16 228 C48 200 88 168 124 132 C142 114 158 92 172 66" stroke="#5e3a20" stroke-width="4" fill="none" stroke-linecap="round"/>
      <path d="M112 144 C124 152 138 154 152 150" stroke="#5e3a20" stroke-width="2.6" fill="none" stroke-linecap="round"/>
      <path d="M136 112 C124 100 110 96 98 100" stroke="#5e3a20" stroke-width="2.4" fill="none" stroke-linecap="round"/>
      <path d="M52 200 C42 190 32 186 20 186" stroke="#5e3a20" stroke-width="2" fill="none" stroke-linecap="round"/>
      ${blossom(158, 74, 19, '#b52a63', '#f6d8e4')}
      ${blossom(134, 108, 15, '#c93a72', '#f8e0ea')}
      ${blossom(102, 130, 13, '#b52a63', '#f6d8e4')}
      ${blossom(72, 176, 14, '#c93a72', '#f8e0ea')}
      ${blossom(34, 190, 10, '#b52a63', '#f6d8e4')}
      <g fill="#8f1d4a"><circle cx="176" cy="96" r="5"/><circle cx="86" cy="112" r="4"/><circle cx="44" cy="206" r="4"/></g>
      ${bird(66, 216, 1.15, false)}
    </g>`,
    3: () => `<g>
      ${curtain()}
      <path d="M16 232 C56 210 100 190 138 172 C156 164 170 158 184 150" stroke="#6b4326" stroke-width="3.4" fill="none" stroke-linecap="round"/>
      <path d="M104 190 C114 202 128 208 144 210" stroke="#6b4326" stroke-width="2.4" fill="none" stroke-linecap="round"/>
      ${blossom(162, 152, 16, '#e07a9e', '#fff3f6')}
      ${blossom(128, 180, 15, '#e88aac', '#fff3f6')}
      ${blossom(90, 204, 13, '#e07a9e', '#fff3f6')}
      ${blossom(54, 218, 11, '#ef9fbb', '#fff3f6')}
      ${blossom(182, 128, 9, '#e88aac', '#fff3f6')}
      <g fill="#f4b7c9" opacity=".9">
        <circle cx="102" cy="160" r="2.8"/><circle cx="146" cy="196" r="2.4"/><circle cx="64" cy="180" r="2.2"/><circle cx="176" cy="172" r="2.6"/><circle cx="40" cy="150" r="2.2"/>
      </g>
      ${grass(230, '#3f7a45')}
    </g>`,
    4: () => `<g>
      ${wisteria(118, 168, 1.55, '#5b4a9b')}
      ${wisteria(54, 214, 0.9, '#6a58a8', true)}
      ${bird(146, 86, 1.1, true)}
      <path d="M14 232 Q100 222 186 232" stroke="#2f6b3a" stroke-width="2" fill="none" opacity=".35"/>
      ${grass(230, '#2f6b3a')}
    </g>`,
    5: () => `<g>
      ${bridge()}
      ${orchid(104, 222, 1.02)}
      ${grass(230, '#2f6b3a')}
    </g>`,
    6: () => `<g>
      ${peony(92, 132, 56)}
      ${butterfly(156, 74, 1.15, '#c48b12', '#8a5a12')}
      ${grass(230, '#3f7a45')}
    </g>`,
    7: () => `<g>
      ${bushClover(102, 228, 1.12, '#c0392b')}
      ${boar(92, 214, 0.98)}
      <path d="M14 232 Q100 224 186 232" stroke="#8a3b22" stroke-width="2" fill="none" opacity=".35"/>
      ${grass(230, '#2f6b3a')}
    </g>`,
    8: () => `<g>
      <circle cx="122" cy="92" r="45" fill="#f7e7b8"/>
      <circle cx="122" cy="92" r="52" fill="none" stroke="#e8d49a" stroke-width="1.2" opacity=".55"/>
      <circle cx="122" cy="92" r="60" fill="none" stroke="#e8d49a" stroke-width=".8" opacity=".3"/>
      <circle cx="108" cy="78" r="9" fill="#fff8dd" opacity=".55"/>
      <circle cx="136" cy="106" r="5" fill="#e8d29a" opacity=".8"/>
      ${mountains()}
      ${geese(64, 58, 1.75)}
      <path d="M14 232 Q100 224 186 232" stroke="#26414f" stroke-width="2" fill="none" opacity=".4"/>
    </g>`,
    9: () => `<g>
      ${mum(100, 122, 70, '#e2a51c', '#a86f07')}
      <path d="M100 186 C100 198 96 206 94 214" stroke="#2f6b3a" stroke-width="3.4" fill="none"/>
      <ellipse cx="62" cy="196" rx="19" ry="8" fill="#2f6b3a" transform="rotate(-20 62 196)"/>
      <ellipse cx="140" cy="202" rx="17" ry="7" fill="#2f6b3a" transform="rotate(16 140 202)"/>
      ${cup()}
      ${grass(230, '#2f6b3a')}
    </g>`,
    10: () => `<g>
      <path d="M16 84 C48 78 70 96 90 106 C112 116 130 106 148 92 C158 84 168 78 182 76" stroke="#7c3b1a" stroke-width="3.4" fill="none" stroke-linecap="round"/>
      <path d="M90 106 C94 132 90 152 80 170" stroke="#7c3b1a" stroke-width="2.6" fill="none" stroke-linecap="round"/>
      <path d="M50 90 C42 106 30 116 16 120" stroke="#7c3b1a" stroke-width="2.4" fill="none" stroke-linecap="round"/>
      ${mapleLeaf(166, 66, 0.92, '#c0392b', 16)}
      ${mapleLeaf(140, 84, 0.74, '#b3541e', -18)}
      ${mapleLeaf(38, 120, 0.7, '#d8542a', -6)}
      ${deer(100, 212, 1.42)}
      <path d="M14 232 Q100 224 186 232" stroke="#7c3b1a" stroke-width="2" fill="none" opacity=".4"/>
      ${grass(230, '#7c6a2a')}
    </g>`,
  };

  function ribbonBand(md) {
    const y = 208;
    return `<g>
      <path d="M13 ${y} Q60 ${y - 9} 100 ${y} T187 ${y} L187 270 Q140 262 100 270 T13 270 Z" fill="${md.ribbon}"/>
      <path d="M13 ${y + 3} Q60 ${y - 5} 100 ${y + 3} T187 ${y + 3}" stroke="rgba(255,255,255,.5)" stroke-width="1.6" fill="none"/>
      <path d="M13 ${y + 52} Q60 ${y + 44} 100 ${y + 52} T187 ${y + 52}" stroke="rgba(0,0,0,.25)" stroke-width="1.3" fill="none"/>
      <g opacity=".18" stroke="#fff" stroke-width="1.6">
        ${Array.from({ length: 9 }, (_, i) => `<path d="M${20 + i * 19} ${y + 8} q7 26 0 52"/>`).join('')}
      </g>
      <g opacity=".5" fill="#fff">
        <circle cx="30" cy="${y + 16}" r="1.6"/><circle cx="70" cy="${y + 16}" r="1.6"/><circle cx="110" cy="${y + 16}" r="1.6"/><circle cx="150" cy="${y + 16}" r="1.6"/>
        <circle cx="30" cy="${y + 46}" r="1.6"/><circle cx="70" cy="${y + 46}" r="1.6"/><circle cx="110" cy="${y + 46}" r="1.6"/><circle cx="150" cy="${y + 46}" r="1.6"/>
      </g>
      <text x="100" y="${y + 36}" font-size="14" font-weight="800" letter-spacing="5" fill="rgba(255,255,255,.94)" text-anchor="middle" font-family="${F}">${md.band}</text>
    </g>`;
  }

  function gwangSeal() {
    return `<g transform="translate(168,40)">
      <circle r="21" fill="url(#gwangGlow)" opacity=".95"/>
      <g transform="rotate(-9)">
        <rect x="-14" y="-14" width="28" height="28" rx="3" fill="#b3231c" stroke="url(#goldG)" stroke-width="2.4"/>
        <rect x="-10.5" y="-10.5" width="21" height="21" rx="1.6" fill="none" stroke="#ffe9a8" stroke-width=".9" opacity=".8"/>
        <text y="6.8" font-size="16.5" font-weight="900" fill="#ffe9a8" text-anchor="middle" font-family="${F}">光</text>
      </g>
    </g>`;
  }

  function typeBadge(type) {
    const isYeol = type === 'yeol';
    return `<g>
      <rect x="126" y="255" width="54" height="18" rx="3.5" fill="${isYeol ? '#a3231c' : '#1c5f63'}" stroke="rgba(255,255,255,.4)" stroke-width=".8"/>
      <text x="153" y="268.5" font-size="10.5" font-weight="800" fill="#fff6e2" text-anchor="middle" font-family="${F}" letter-spacing="1.4">${isYeol ? '열끗' : '띠'}</text>
    </g>`;
  }

  function faceSVG(card) {
    const md = MONTH_DATA[card.month - 1];
    const isTti = card.type === 'tti';
    const pic = ART[card.month]();
    const art = isTti
      ? `<g transform="translate(100,120) scale(.86) translate(-100,-120)">${pic}</g>${ribbonBand(md)}`
      : pic;
    const numSize = card.month === 10 ? 12.5 : 15;
    return `<svg viewBox="0 0 200 300" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid meet" aria-hidden="true" focusable="false">
      <rect x="2.6" y="2.6" width="194.8" height="294.8" rx="16" fill="#b3231c"/>
      <rect x="6.4" y="6.4" width="187.2" height="287.2" rx="13" fill="#faf3e1"/>
      <rect x="6.4" y="6.4" width="187.2" height="287.2" rx="13" fill="url(#paperGrain)" opacity=".85"/>
      <rect x="11.5" y="11.5" width="177" height="277" rx="10" fill="none" stroke="#d5b877" stroke-width="1.2"/>
      <rect x="15.5" y="15.5" width="169" height="269" rx="8" fill="none" stroke="#a3231c" stroke-width=".7" opacity=".3"/>
      ${art}
      <path d="M6.4 126 L64 6.4 L108 6.4 L6.4 182 Z" fill="url(#glossG)" opacity=".5"/>
      <path d="M150 293 L194 238 L194 293 Z" fill="url(#glossG)" opacity=".36"/>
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
