import { K, clamp } from './math';

export interface ViewMetrics {
  canvasW: number;
  canvasH: number;
  dpr: number;
  viewW: number;
  viewH: number;
  targetW: number;
  targetH: number;
  usedW: number;
  usedH: number;
  ox: number;
  oy: number;
  rx: number;
  ry: number;
  scale: number;
}

export class View {
  cx = 400;
  cy = 400 * K;
  zoom = 360;
  canvasW = 1280;
  canvasH = 720;
  dpr = 1;
  worldW = 2560;
  worldH = 2560;
  private pad = 2;

  setSurface(canvasW: number, canvasH: number, dpr: number): void {
    this.canvasW = Math.max(1, Math.round(canvasW));
    this.canvasH = Math.max(1, Math.round(canvasH));
    this.dpr = Math.max(1, dpr);
  }

  setWorldSize(w: number, h: number): void {
    this.worldW = w;
    this.worldH = h;
  }

  effectiveHeight(): number {
    const aspect = this.canvasW / this.canvasH;
    const baseH = clamp(this.zoom, 280, 480);
    if (aspect < 4 / 3) return Math.min(540, baseH * ((4 / 3) / Math.max(0.5, aspect)));
    return baseH;
  }

  metrics(): ViewMetrics {
    const viewH = this.effectiveHeight();
    const scale = this.canvasH / viewH;
    const viewW = this.canvasW / scale;
    const left = this.cx - viewW * 0.5;
    const top = this.cy - viewH * 0.5;
    const ox = Math.floor(left) - this.pad;
    const oy = Math.floor(top) - this.pad;
    const usedW = Math.ceil(viewW) + this.pad * 2 + 1;
    const usedH = Math.ceil(viewH) + this.pad * 2 + 1;
    // Align allocations in 64-px increments to avoid reallocation thrash
    const targetW = Math.ceil(usedW / 64) * 64;
    const targetH = Math.ceil(usedH / 64) * 64;
    const rx = (left - ox) * scale;
    const ry = (top - oy) * scale;
    return {
      canvasW: this.canvasW,
      canvasH: this.canvasH,
      dpr: this.dpr,
      viewW,
      viewH,
      targetW,
      targetH,
      usedW,
      usedH,
      ox,
      oy,
      rx,
      ry,
      scale,
    };
  }

  clampCamera(): void {
    const m = this.metrics();
    const maxW = this.worldW;
    const maxH = this.worldH * K;
    const halfW = Math.min(maxW * 0.5, m.viewW * 0.5);
    const halfH = Math.min(maxH * 0.5, m.viewH * 0.5);
    this.cx = clamp(this.cx, halfW, Math.max(halfW, maxW - halfW));
    this.cy = clamp(this.cy, halfH, Math.max(halfH, maxH - halfH));
  }

  cssToWorld(cssX: number, cssY: number, surfCssW: number, surfCssH: number): { wx: number; wy: number } {
    const m = this.metrics();
    const u = clamp(cssX / Math.max(1, surfCssW), 0, 1);
    const v = clamp(cssY / Math.max(1, surfCssH), 0, 1);
    const px = (this.cx - m.viewW * 0.5) + u * m.viewW;
    const py = (this.cy - m.viewH * 0.5) + v * m.viewH;
    return { wx: px, wy: py / K };
  }

  worldToCss(wx: number, wy: number, z: number, surfCssW: number, surfCssH: number): { x: number; y: number } {
    const m = this.metrics();
    const sx = wx;
    const sy = wy * K - z;
    const u = (sx - (this.cx - m.viewW * 0.5)) / m.viewW;
    const v = (sy - (this.cy - m.viewH * 0.5)) / m.viewH;
    return { x: u * surfCssW, y: v * surfCssH };
  }
}
