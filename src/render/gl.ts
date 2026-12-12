export function createGL(canvas: HTMLCanvasElement): WebGL2RenderingContext {
  const gl = canvas.getContext('webgl2', {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    premultipliedAlpha: false,
    powerPreference: 'high-performance',
  });
  if (!gl) throw new Error('WebGL2 is required for Pythagoras Isles.');
  return gl;
}

export function compileProgram(gl: WebGL2RenderingContext, vsSrc: string, fsSrc: string): WebGLProgram {
  const compile = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(s) ?? 'shader compile error';
      gl.deleteShader(s);
      throw new Error(log);
    }
    return s;
  };
  const vs = compile(gl.VERTEX_SHADER, vsSrc);
  const fs = compile(gl.FRAGMENT_SHADER, fsSrc);
  const prog = gl.createProgram()!;
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(prog) ?? 'program link error');
  }
  return prog;
}

export function createTargetTex(
  gl: WebGL2RenderingContext,
  w: number,
  h: number,
  internalFormat: number,
  format: number,
  type: number,
  filter: number
): WebGLTexture {
  const tex = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, w, h, 0, format, type, null);
  return tex;
}

export class InstanceBatch {
  readonly strideFloats: number;
  private data: Float32Array;
  private count = 0;
  private capacity = 64;
  readonly vao: WebGLVertexArrayObject;
  private vbo: WebGLBuffer;
  private gpuCap = 0;

  constructor(gl: WebGL2RenderingContext, strideFloats: number, quadVbo: WebGLBuffer) {
    this.strideFloats = strideFloats;
    this.data = new Float32Array(this.capacity * strideFloats);
    this.vao = gl.createVertexArray()!;
    this.vbo = gl.createBuffer()!;

    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, quadVbo);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    const vec4Count = Math.ceil(strideFloats / 4);
    const byteStride = strideFloats * 4;
    for (let k = 0; k < vec4Count; k++) {
      const loc = 1 + k;
      const comps = Math.min(4, strideFloats - k * 4);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, comps, gl.FLOAT, false, byteStride, k * 16);
      gl.vertexAttribDivisor(loc, 1);
    }
    gl.bindVertexArray(null);
  }

  clear(): void {
    this.count = 0;
  }

  push(vals: number[]): void {
    if (this.count >= this.capacity) {
      this.capacity *= 2;
      const next = new Float32Array(this.capacity * this.strideFloats);
      next.set(this.data);
      this.data = next;
    }
    const base = this.count * this.strideFloats;
    for (let i = 0; i < this.strideFloats; i++) {
      this.data[base + i] = vals[i] ?? 0;
    }
    this.count++;
  }

  draw(gl: WebGL2RenderingContext): number {
    if (this.count === 0) return 0;
    const usedFloats = this.count * this.strideFloats;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    if (this.count > this.gpuCap) {
      this.gpuCap = Math.max(this.capacity, this.count);
      gl.bufferData(gl.ARRAY_BUFFER, this.gpuCap * this.strideFloats * 4, gl.DYNAMIC_DRAW);
    }
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.data.subarray(0, usedFloats));
    gl.bindVertexArray(this.vao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.count);
    gl.bindVertexArray(null);
    return this.count;
  }

  dispose(gl: WebGL2RenderingContext): void { gl.deleteBuffer(this.vbo); gl.deleteVertexArray(this.vao); }
}
