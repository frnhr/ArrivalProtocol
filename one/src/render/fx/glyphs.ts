import * as THREE from 'three';

/** Cells of the atlas: the digits stand at their own number. */
export const GLYPH = { sun: 10, noSun: 11 } as const;
export const GLYPH_COLUMNS = 4, GLYPH_ROWS = 3;

const CELL = 128;
const FACE = '700 104px "Chakra Petch", sans-serif';

/** The few signs that stand in the world itself instead of the interface: red channel the sign, green its dark surround. */
export function makeGlyphs(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = CELL * GLYPH_COLUMNS; canvas.height = CELL * GLYPH_ROWS;
  const g = canvas.getContext('2d')!;
  const texture = new THREE.CanvasTexture(canvas);
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.anisotropy = 4;

  const sun = (cx: number, cy: number): void => {
    g.beginPath(); g.arc(cx, cy, 19, 0, 7); g.stroke();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      g.beginPath(); g.moveTo(cx + c * 32, cy + s * 32); g.lineTo(cx + c * 47, cy + s * 47); g.stroke();
    }
  };
  const draw = (): void => {
    g.globalCompositeOperation = 'source-over';
    g.fillStyle = '#000'; g.fillRect(0, 0, canvas.width, canvas.height);
    g.globalCompositeOperation = 'lighter';
    g.font = FACE; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineCap = 'round'; g.lineJoin = 'round';
    // The surround first, fat and in green, then the sign in red.
    for (const [ink, fat] of [['#0f0', 22], ['#f00', 0]] as const) {
      g.strokeStyle = g.fillStyle = ink;
      for (let i = 0; i < 10; i++) {
        const x = (i % GLYPH_COLUMNS + 0.5) * CELL, y = (Math.floor(i / GLYPH_COLUMNS) + 0.5) * CELL + 6;
        if (fat) { g.lineWidth = fat; g.strokeText(String(i), x, y); }
        g.fillText(String(i), x, y);
      }
      g.lineWidth = 9 + fat;
      for (const i of [GLYPH.sun, GLYPH.noSun]) {
        const x = (i % GLYPH_COLUMNS + 0.5) * CELL, y = (Math.floor(i / GLYPH_COLUMNS) + 0.5) * CELL;
        sun(x, y);
        if (i === GLYPH.noSun) { g.beginPath(); g.moveTo(x - 44, y + 44); g.lineTo(x + 44, y - 44); g.stroke(); }
      }
    }
    texture.needsUpdate = true;
  };
  draw();
  // The typeface may still be on its way; until it is here the digits stand in the fallback.
  void document.fonts.load(FACE).then(draw, () => undefined);
  return texture;
}
