import * as THREE from 'three';
/** Canvas-drawn screens (4x4) and stencilled labels (4x8). No outside artwork. */
const rnd = (s: number) => () => ((s = (s * 16807) % 2147483647) / 2147483647);
export function screenAtlas(): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = c.height = 1024; const g = c.getContext('2d')!; g.fillStyle = '#000'; g.fillRect(0, 0, 1024, 1024);
  for (let i = 0; i < 16; i++) {
    const r = rnd(i * 77 + 5), x = (i % 4) * 256, y = (i >> 2) * 256; g.save(); g.beginPath(); g.rect(x + 3, y + 3, 250, 250); g.clip(); g.translate(x, y);
    const col = ['#8fb6a4', '#b9a06a', '#9fb0bd', '#8fb6a4'][i % 4]!, dim = ['#1c2b25', '#2a2415', '#20282e', '#1c2b25'][i % 4]!;
    g.fillStyle = ['#050b09', '#0b0804', '#06090c', '#050b09'][i % 4]!; g.fillRect(0, 0, 256, 256); g.strokeStyle = dim; g.fillStyle = col; g.font = '11px monospace'; g.lineWidth = 1;
    g.fillText(['BUS A', 'THERMAL', 'CO2 PPM', 'HULL', 'LOOP 2', 'NAV', 'VITALS', 'O2 PART', 'RCS', 'TANK 1-4', 'LOG', 'BERTH', 'DOCK', 'COMMS', 'PWR', 'FIRE'][i]! + '  ' + String((r() * 900 + 100) | 0), 12, 20); g.fillRect(12, 26, 232, 1);
    const k = i % 5;
    if (k === 0) for (let j = 0; j < 15; j++) { g.globalAlpha = 0.45 + 0.5 * r(); g.fillText(`${(r() * 65535 | 0).toString(16).padStart(4, '0')}  ${'.'.repeat(4 + r() * 12)} ${r() > 0.2 ? 'OK' : 'FAULT'}`, 12, 46 + j * 14); }
    if (k === 1 || k === 3) { for (let j = 0; j < 7; j++) { g.beginPath(); g.moveTo(12, 44 + j * 30); g.lineTo(244, 44 + j * 30); g.moveTo(12 + j * 38, 40); g.lineTo(12 + j * 38, 240); g.stroke(); } g.strokeStyle = col; g.lineWidth = 1.6; for (let q = 0; q < 2; q++) { g.beginPath(); let v = 90 + q * 60; for (let j = 0; j <= 58; j++) { v += (r() - 0.5) * 16; g.lineTo(12 + j * 4, v); } g.stroke(); } }
    if (k === 2) for (let j = 0; j < 9; j++) { const v = r(); g.strokeRect(16 + j * 25, 50, 15, 170); g.fillStyle = v < 0.2 ? '#b0503a' : col; g.fillRect(17 + j * 25, 220 - v * 168, 13, v * 168); }
    if (k === 4) { g.strokeStyle = col; g.lineWidth = 1.3; for (let j = 0; j < 9; j++) { const w = 30 + r() * 50, h = 18 + r() * 40; g.globalAlpha = 0.8; g.strokeRect(14 + r() * 170, 44 + r() * 150, w, h); } g.beginPath(); g.arc(128, 140, 60, 0, 7); g.stroke(); g.globalAlpha = 1; g.fillStyle = '#b0503a'; g.fillRect(140, 120, 10, 10); }
    g.restore();
  }
  g.fillStyle = 'rgba(0,0,0,.28)'; for (let y = 0; y < 1024; y += 4) g.fillRect(0, y, 1024, 1);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
export function decalAtlas(): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 1024; const g = c.getContext('2d')!;
  const T = ['CKT 4B-117|DO NOT PAINT', 'PNL 0412|REMOVE BEFORE SERVICE', 'EMERG|INTERCOM', 'FR 22  STBD', 'LOOP 2 RETURN|MAX 640 kPa', 'EVA 1', 'EVA 2', 'FIRST AID', 'AIR RETURN|KEEP CLEAR', 'LOCAL CONTROL', 'DISTRIBUTION 28 V', 'BUS TIE|LOCK OUT', 'FR 31  WINDOW', 'NET 480 KG|THIS SIDE UP', 'N2  21 MPa', 'STORES 07|CLASS 3', 'FILTERS|LOT 118', 'SPARES|PUMP ASSY', 'WATER  40 L', 'SAMPLE|KEEP COLD'];
  g.textAlign = 'left';
  T.forEach((t, i) => {
    const x = (i % 4) * 256, y = (i >> 2) * 128, l = t.split('|'), warn = i === 0 || i === 11 || i === 14;
    if (warn) { g.fillStyle = '#b58a2c'; g.fillRect(x + 8, y + 10, 240, 108); g.fillStyle = '#14130f'; } else if (i % 3 === 0) { g.fillStyle = '#c9c4b4'; g.fillRect(x + 8, y + 14, 240, 100); g.fillStyle = '#1a1a18'; } else g.fillStyle = i % 2 ? '#d6d2c6' : '#26261f';
    l.forEach((s, k) => { let z = l.length > 1 ? (k ? 24 : 40) : 46; g.font = `600 ${z}px "Arial Narrow", Arial, sans-serif`; while (g.measureText(s).width > 222) g.font = `600 ${--z}px "Arial Narrow", Arial, sans-serif`; g.fillText(s, x + 18, y + (l.length > 1 ? 58 + k * 36 : 78)); });
  });
  { let x = 0, y = 5 * 128; g.save(); g.beginPath(); g.rect(x, y + 20, 256, 88); g.clip(); g.fillStyle = '#a8822c'; g.fillRect(x, y, 256, 128); g.fillStyle = '#15140f'; for (let k = -2; k < 8; k++) { g.beginPath(); g.moveTo(k * 44, y + 128); g.lineTo(k * 44 + 22, y + 128); g.lineTo(k * 44 + 92, y); g.lineTo(k * 44 + 70, y); g.fill(); } g.restore();
    x = 256; g.fillStyle = '#a8822c'; g.fillRect(x, y + 48, 256, 30); x = 512; g.fillStyle = '#b9b4a4'; g.font = '700 100px "Arial Narrow", Arial, sans-serif'; g.fillText('2 - 04', x + 6, y + 98, 244); x = 768; g.fillText('\u2192 AFT', x + 6, y + 98, 244); }
  // scuff the print
  g.globalCompositeOperation = 'destination-out'; const r = rnd(99); for (let i = 0; i < 5200; i++) { g.globalAlpha = r() * 0.8; g.fillRect(r() * 1024, r() * 768, r() * r() * 26, 1 + r() * 2); }
  g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
  // spills and drag marks
  for (let k = 0; k < 8; k++) { const x = (k % 4) * 256, y = 768 + (k >> 2) * 128; g.save(); g.beginPath(); g.rect(x, y, 256, 128); g.clip(); if (k < 5) for (let j = 0; j < 46; j++) { const a = r() * 6.28, d = r() * r() * 88, X = x + 128 + Math.cos(a) * d, Y = y + 64 + Math.sin(a) * d * 0.45, R = (1 - d / 100) * 26 * r() + 2, q = g.createRadialGradient(X, Y, 0, X, Y, R); q.addColorStop(0, 'rgba(14,11,8,.55)'); q.addColorStop(0.7, 'rgba(18,14,10,.35)'); q.addColorStop(1, 'rgba(18,14,10,0)'); g.fillStyle = q; g.fillRect(X - R, Y - R, R * 2, R * 2); } else for (let j = 0; j < 9; j++) { g.strokeStyle = `rgba(16,14,12,${0.15 + r() * 0.4})`; g.lineWidth = 1 + r() * 7; const Y = y + 20 + r() * 88; g.beginPath(); g.moveTo(x + r() * 60, Y); g.quadraticCurveTo(x + 128, Y + (r() - 0.5) * 30, x + 190 + r() * 60, Y + (r() - 0.5) * 20); g.stroke(); } g.restore(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
/** Beam cookie: hot centre, faint reflector rings, soft rim. */
export function lampCookie(): THREE.CanvasTexture {
  const n = 256, c = document.createElement('canvas'); c.width = c.height = n; const g = c.getContext('2d')!, im = g.createImageData(n, n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const dx = (x + 0.5) / n * 2 - 1, dy = (y + 0.5) / n * 2 - 1, r = Math.hypot(dx, dy), a = Math.atan2(dy, dx);
    let v = 0.20 + 0.8 * Math.exp(-r * r * 9) + 0.10 * Math.exp(-((r - 0.62) ** 2) * 160) + 0.03 * Math.sin(a * 5 + r * 9) * r; v *= 1 - THREE.MathUtils.smoothstep(r, 0.72, 0.98);
    const i = (y * n + x) * 4, q = Math.max(0, Math.min(1, v)) ** (1 / 2.2) * 255; im.data[i] = q; im.data[i + 1] = q * 0.985; im.data[i + 2] = q * 0.96; im.data[i + 3] = 255;
  }
  g.putImageData(im, 0, 0); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
