export interface FrameRect {
  x: number;
  y: number;
  w: number;
  h: number;
  ax: number;
  ay: number;
}

export interface AtlasJson {
  frames: Record<string, FrameRect>;
  animations?: Record<string, {
    fps?: number;
    loop?: boolean;
    dirs?: Record<string, string[]>;
    frames?: string[];
  }>;
  meta?: Record<string, unknown>;
}

export interface LoadedAtlas {
  id: string;
  w: number;
  h: number;
  albedoTex: WebGLTexture;
  normalTex: WebGLTexture;
  emissiveTex: WebGLTexture;
  frames: Record<string, FrameRect>;
  animations: NonNullable<AtlasJson['animations']>;
  hasAuthoredNormals: boolean;
  hasAuthoredEmissive: boolean;
}

export function uploadRgbaTexture(
  gl: WebGL2RenderingContext,
  w: number,
  h: number,
  data: Uint8Array | null,
  filter = gl.NEAREST
): WebGLTexture {
  const tex = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
  return tex;
}

/** Synthesizes clean rounded silhouette normals (+x right, +y up, +z viewer) when _n.png is absent. */
export function synthesizeNormalsFromAlpha(rgba: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const a = rgba[i + 3];
      if (a < 128) {
        out[i] = 128;
        out[i + 1] = 128;
        out[i + 2] = 255;
        out[i + 3] = 0;
        continue;
      }
      let gx = 0;
      let gy = 0;
      for (let ky = -2; ky <= 2; ky++) {
        for (let kx = -2; kx <= 2; kx++) {
          const sx = Math.max(0, Math.min(w - 1, x + kx));
          const sy = Math.max(0, Math.min(h - 1, y + ky));
          const sa = rgba[(sy * w + sx) * 4 + 3] >= 128 ? 1 : 0;
          gx += kx * sa;
          gy += ky * sa;
        }
      }
      const nx = -gx * 0.14;
      const ny = gy * 0.14 + 0.25;
      const nz = 1.0;
      const len = Math.hypot(nx, ny, nz) || 1;
      out[i] = Math.round(((nx / len) * 0.5 + 0.5) * 255);
      out[i + 1] = Math.round(((ny / len) * 0.5 + 0.5) * 255);
      out[i + 2] = Math.round(((nz / len) * 0.5 + 0.5) * 255);
      out[i + 3] = 255;
    }
  }
  return out;
}

export function createZeroEmissive(w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h * 4);
  for (let i = 3; i < out.length; i += 4) out[i] = 255;
  return out;
}
