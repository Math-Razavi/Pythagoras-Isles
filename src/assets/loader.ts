import {
  type AtlasJson,
  type LoadedAtlas,
  createZeroEmissive,
  synthesizeNormalsFromAlpha,
  uploadRgbaTexture,
} from './atlas';
import { CHARACTER_IDS } from '../sim/characters';
import type { CharacterId } from '../sim/types';

export interface AssetManifest {
  generated: string;
  assets: string[];
}

export interface GameBundle {
  manifestAvailable: boolean;
  characters: Partial<Record<CharacterId, LoadedAtlas>>;
  props: LoadedAtlas | null;
  mapTiles: LoadedAtlas | null;
  enemies: LoadedAtlas | null;
  loadedPaths: string[];
  missingPaths: string[];
}

function isImageBytesOk(buf: ArrayBuffer): boolean {
  const b = new Uint8Array(buf);
  if (b.length < 12) return false;
  // PNG signature or JPEG or RIFF/WebP
  const isPng = b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
  const isJpg = b[0] === 0xff && b[1] === 0xd8;
  const isRiff = b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46;
  return isPng || isJpg || isRiff;
}

export class AssetLoader {
  private manifestSet: Set<string> | null = null;
  readonly loadedPaths: string[] = [];
  readonly missingPaths: string[] = [];

  async init(): Promise<boolean> {
    try {
      const res = await fetch('./__assets.json', { cache: 'no-store' });
      const ct = res.headers.get('content-type') ?? '';
      if (!res.ok || ct.includes('text/html')) return false;
      const data = (await res.json()) as AssetManifest;
      if (Array.isArray(data.assets)) {
        this.manifestSet = new Set(data.assets);
        return true;
      }
    } catch {
      // Fallback: allow direct probing if __assets.json unavailable
    }
    return false;
  }

  has(relPath: string): boolean {
    if (!this.manifestSet) return true;
    return this.manifestSet.has(relPath);
  }

  async fetchJson<T>(relPath: string): Promise<T | null> {
    if (!this.has(relPath)) {
      this.missingPaths.push(relPath);
      return null;
    }
    try {
      const res = await fetch(`./assets/${relPath}`, { cache: 'no-cache' });
      const ct = res.headers.get('content-type') ?? '';
      if (!res.ok || ct.includes('text/html')) {
        this.missingPaths.push(relPath);
        return null;
      }
      const data = (await res.json()) as T;
      this.loadedPaths.push(relPath);
      return data;
    } catch {
      this.missingPaths.push(relPath);
      return null;
    }
  }

  async fetchRgba(relPath: string): Promise<{ w: number; h: number; data: Uint8Array } | null> {
    if (!this.has(relPath)) {
      this.missingPaths.push(relPath);
      return null;
    }
    try {
      const res = await fetch(`./assets/${relPath}`, { cache: 'no-cache' });
      const ct = res.headers.get('content-type') ?? '';
      if (!res.ok || ct.includes('text/html')) {
        this.missingPaths.push(relPath);
        return null;
      }
      const buf = await res.arrayBuffer();
      if (!isImageBytesOk(buf)) {
        this.missingPaths.push(relPath);
        return null;
      }
      const blob = new Blob([buf]);
      const bmp = await createImageBitmap(blob, {
        premultiplyAlpha: 'none',
        colorSpaceConversion: 'none',
      });
      const w = bmp.width;
      const h = bmp.height;
      const canvas = new OffscreenCanvas(w, h);
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(bmp, 0, 0);
      bmp.close();
      const img = ctx.getImageData(0, 0, w, h);
      this.loadedPaths.push(relPath);
      return { w, h, data: new Uint8Array(img.data.buffer) };
    } catch {
      this.missingPaths.push(relPath);
      return null;
    }
  }

  async loadAtlas(gl: WebGL2RenderingContext, id: string, baseDir: string): Promise<LoadedAtlas | null> {
    const json = await this.fetchJson<AtlasJson>(`${baseDir}/atlas.json`);
    if (!json || !json.frames) return null;
    const alb = await this.fetchRgba(`${baseDir}/atlas.png`);
    if (!alb) return null;

    // Enforce crisp binary sprite alpha
    for (let i = 3; i < alb.data.length; i += 4) {
      alb.data[i] = alb.data[i] >= 128 ? 255 : 0;
    }

    const norRaw = await this.fetchRgba(`${baseDir}/atlas_n.png`);
    const hasAuthoredNormals = !!(norRaw && norRaw.w === alb.w && norRaw.h === alb.h);
    const norData = hasAuthoredNormals ? norRaw!.data : synthesizeNormalsFromAlpha(alb.data, alb.w, alb.h);

    const emiRaw = await this.fetchRgba(`${baseDir}/atlas_e.png`);
    const hasAuthoredEmissive = !!(emiRaw && emiRaw.w === alb.w && emiRaw.h === alb.h);
    const emiData = hasAuthoredEmissive ? emiRaw!.data : createZeroEmissive(alb.w, alb.h);

    return {
      id,
      w: alb.w,
      h: alb.h,
      albedoTex: uploadRgbaTexture(gl, alb.w, alb.h, alb.data),
      normalTex: uploadRgbaTexture(gl, alb.w, alb.h, norData),
      emissiveTex: uploadRgbaTexture(gl, alb.w, alb.h, emiData),
      frames: json.frames,
      animations: json.animations ?? {},
      hasAuthoredNormals,
      hasAuthoredEmissive,
    };
  }
}

export async function loadGameBundle(gl: WebGL2RenderingContext): Promise<GameBundle> {
  const loader = new AssetLoader();
  const manifestAvailable = await loader.init();
  const characters: Partial<Record<CharacterId, LoadedAtlas>> = {};
  for (const cid of CHARACTER_IDS) {
    const atlas = await loader.loadAtlas(gl, `char_${cid}`, `characters/${cid}`);
    if (atlas) characters[cid] = atlas;
  }
  const props = await loader.loadAtlas(gl, 'props', 'props');
  const mapTiles = await loader.loadAtlas(gl, 'map', 'map');
  const enemies = await loader.loadAtlas(gl, 'enemies', 'enemies');
  return {
    manifestAvailable,
    characters,
    props,
    mapTiles,
    enemies,
    loadedPaths: loader.loadedPaths,
    missingPaths: loader.missingPaths,
  };
}
