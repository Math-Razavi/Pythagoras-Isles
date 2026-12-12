import { K } from '../core/math';
import type { View, ViewMetrics } from '../core/view';
import type { LoadedAtlas } from '../assets/atlas';
import type { GameBundle } from '../assets/loader';
import { BRIDGES, ISLANDS } from '../sim/curriculum';
import type { SimSnapshot } from '../sim/types';
import {
  BLOOM_PRE_FS,
  BLOOM_STEP_FS,
  COMBINE_FS,
  FULLSCREEN_VS,
  GROUND_FS,
  LIGHT_FS,
  LIGHT_VS,
  POST_FS,
  SHADOW_FS,
  SHADOW_VS,
  SHAPE_FS,
  SHAPE_VS,
  SPRITE_FS,
  SPRITE_VS,
  UPSCALE_FS,
} from './shaders';
import { InstanceBatch, compileProgram, createTargetTex } from './gl';

export type DebugViewName = 'normal' | 'albedo' | 'emissive' | 'light' | 'shadow' | 'lit' | null;

export interface RenderPropInstance {
  wx: number;
  wy: number;
  z: number;
  frame: string;
  flipX: boolean;
  sway: number;
  phase: number;
}

export class Renderer {
  readonly gl: WebGL2RenderingContext;
  readonly floatSupport: boolean;

  private quadVao: WebGLVertexArrayObject;
  private quadVbo: WebGLBuffer;

  private progGround: WebGLProgram;
  private progSprite: WebGLProgram;
  private progShadow: WebGLProgram;
  private progLight: WebGLProgram;
  private progCombine: WebGLProgram;
  private progBloomPre: WebGLProgram;
  private progBloomStep: WebGLProgram;
  private progPost: WebGLProgram;
  private progUpscale: WebGLProgram;
  private progShape: WebGLProgram;

  private shadowBatch: InstanceBatch;
  private lightBatch: InstanceBatch;
  private shapeBatch: InstanceBatch;
  private groundBatch: InstanceBatch | null = null;
  private spriteBatches = new Map<LoadedAtlas, InstanceBatch>();

  // Render target pool
  private allocW = 0;
  private allocH = 0;
  private fbGbuf: WebGLFramebuffer | null = null;
  private fbShadow: WebGLFramebuffer | null = null;
  private fbLight: WebGLFramebuffer | null = null;
  private fbLit: WebGLFramebuffer | null = null;
  private fbPost: WebGLFramebuffer | null = null;
  private fbBloom: WebGLFramebuffer[] = [];

  private texAlb!: WebGLTexture;
  private texNor!: WebGLTexture;
  private texEmi!: WebGLTexture;
  private texLock!: WebGLTexture;
  private texDepth!: WebGLRenderbuffer;
  private texShadow!: WebGLTexture;
  private texLight!: WebGLTexture;
  private texLit!: WebGLTexture;
  private texPost!: WebGLTexture;
  private texBloom: WebGLTexture[] = [];

  debugView: DebugViewName = null;

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    this.floatSupport = !!gl.getExtension('EXT_color_buffer_float');
    gl.getExtension('EXT_float_blend');

    // Shared [0..1] quad
    this.quadVbo = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadVbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    this.quadVao = gl.createVertexArray()!;
    gl.bindVertexArray(this.quadVao);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

    this.progGround = compileProgram(gl, FULLSCREEN_VS, GROUND_FS);
    this.progSprite = compileProgram(gl, SPRITE_VS, SPRITE_FS);
    this.progShadow = compileProgram(gl, SHADOW_VS, SHADOW_FS);
    this.progLight = compileProgram(gl, LIGHT_VS, LIGHT_FS);
    this.progCombine = compileProgram(gl, FULLSCREEN_VS, COMBINE_FS);
    this.progBloomPre = compileProgram(gl, FULLSCREEN_VS, BLOOM_PRE_FS);
    this.progBloomStep = compileProgram(gl, FULLSCREEN_VS, BLOOM_STEP_FS);
    this.progPost = compileProgram(gl, FULLSCREEN_VS, POST_FS);
    this.progUpscale = compileProgram(gl, FULLSCREEN_VS, UPSCALE_FS);
    this.progShape = compileProgram(gl, SHAPE_VS, SHAPE_FS);

    this.shadowBatch = new InstanceBatch(gl, 4, this.quadVbo);
    this.lightBatch = new InstanceBatch(gl, 8, this.quadVbo);
    this.shapeBatch = new InstanceBatch(gl, 8, this.quadVbo);
  }

  private ensureTargets(w: number, h: number): void {
    if (w === this.allocW && h === this.allocH) return;
    const gl = this.gl;
    this.allocW = w;
    this.allocH = h;

    const delTex = (t?: WebGLTexture) => { if (t) gl.deleteTexture(t); };
    const delFb = (f?: WebGLFramebuffer | null) => { if (f) gl.deleteFramebuffer(f); };
    delTex(this.texAlb); delTex(this.texNor); delTex(this.texEmi); delTex(this.texLock);
    if (this.texDepth) gl.deleteRenderbuffer(this.texDepth);
    delTex(this.texShadow); delTex(this.texLight); delTex(this.texLit); delTex(this.texPost);
    this.texBloom.forEach(delTex);
    delFb(this.fbGbuf); delFb(this.fbShadow); delFb(this.fbLight); delFb(this.fbLit); delFb(this.fbPost);
    this.fbBloom.forEach(delFb);

    const hdrInt = this.floatSupport ? gl.RGBA16F : gl.RGBA8;
    const hdrType = this.floatSupport ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;

    this.texAlb = createTargetTex(gl, w, h, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.NEAREST);
    this.texNor = createTargetTex(gl, w, h, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.NEAREST);
    this.texEmi = createTargetTex(gl, w, h, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.NEAREST);
    this.texLock = createTargetTex(gl, w, h, gl.R8, gl.RED, gl.UNSIGNED_BYTE, gl.NEAREST);
    this.texDepth = gl.createRenderbuffer()!;
    gl.bindRenderbuffer(gl.RENDERBUFFER, this.texDepth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);

    this.fbGbuf = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbGbuf);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.texAlb, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, this.texNor, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT2, gl.TEXTURE_2D, this.texEmi, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT3, gl.TEXTURE_2D, this.texLock, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.texDepth);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1, gl.COLOR_ATTACHMENT2, gl.COLOR_ATTACHMENT3]);

    this.texShadow = createTargetTex(gl, w, h, gl.R8, gl.RED, gl.UNSIGNED_BYTE, gl.NEAREST);
    this.fbShadow = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbShadow);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.texShadow, 0);

    this.texLight = createTargetTex(gl, w, h, hdrInt, gl.RGBA, hdrType, gl.NEAREST);
    this.fbLight = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbLight);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.texLight, 0);

    this.texLit = createTargetTex(gl, w, h, hdrInt, gl.RGBA, hdrType, gl.LINEAR);
    this.fbLit = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbLit);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.texLit, 0);

    this.texPost = createTargetTex(gl, w, h, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.NEAREST);
    this.fbPost = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbPost);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.texPost, 0);

    this.texBloom = [];
    this.fbBloom = [];
    let bw = Math.max(1, Math.ceil(w / 2));
    let bh = Math.max(1, Math.ceil(h / 2));
    for (let i = 0; i < 4; i++) {
      const bt = createTargetTex(gl, bw, bh, hdrInt, gl.RGBA, hdrType, gl.LINEAR);
      const fb = gl.createFramebuffer()!;
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, bt, 0);
      this.texBloom.push(bt);
      this.fbBloom.push(fb);
      bw = Math.max(1, Math.ceil(bw / 2));
      bh = Math.max(1, Math.ceil(bh / 2));
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  private getSpriteBatch(atlas: LoadedAtlas): InstanceBatch {
    let b = this.spriteBatches.get(atlas);
    if (!b) {
      b = new InstanceBatch(this.gl, 16, this.quadVbo);
      this.spriteBatches.set(atlas, b);
    }
    return b;
  }

  private drawFullscreenQuad(): void {
    const gl = this.gl;
    gl.bindVertexArray(this.quadVao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindVertexArray(null);
  }

  render(
    view: View,
    snap: SimSnapshot,
    bundle: GameBundle,
    props: RenderPropInstance[],
    ambientTime: number
  ): ViewMetrics {
    const gl = this.gl;
    const m = view.metrics();
    this.ensureTargets(m.targetW, m.targetH);

    // Clear batches
    this.shadowBatch.clear();
    this.lightBatch.clear();
    this.shapeBatch.clear();
    this.groundBatch?.clear();
    for (const b of this.spriteBatches.values()) b.clear();

    // Populate sprites & shadows & lights
    this.populateScene(snap, bundle, props, ambientTime);

    // 1. Ground + Ocean + Bridges into G-Buffer MRT
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbGbuf);
    gl.viewport(0, 0, m.usedW, m.usedH);
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);

    gl.useProgram(this.progGround);
    gl.uniform2f(gl.getUniformLocation(this.progGround, 'uOrigin'), m.ox, m.oy);
    gl.uniform2f(gl.getUniformLocation(this.progGround, 'uUsedSize'), m.usedW, m.usedH);
    gl.uniform1f(gl.getUniformLocation(this.progGround, 'uTime'), ambientTime);

    const islPos: number[] = [];
    const islMeta: number[] = [];
    for (let i = 0; i < ISLANDS.length; i++) {
      const isl = ISLANDS[i];
      islPos.push(isl.cx, isl.cy, isl.rx, isl.ry);
      const biomeNum = isl.biome === 'coral' ? 0 : isl.biome === 'amber' ? 1 : isl.biome === 'crystal' ? 2 : 3;
      const unlocked = i <= snap.unlockedStage + 1 ? 1 : 0;
      const solved = i === 0 || snap.solvedStages[i - 1] ? 1 : 0;
      islMeta.push(biomeNum, isl.elevationZ, unlocked, solved);
    }
    gl.uniform4fv(gl.getUniformLocation(this.progGround, 'uIslands'), new Float32Array(islPos));
    gl.uniform4fv(gl.getUniformLocation(this.progGround, 'uIslandsMeta'), new Float32Array(islMeta));

    const brPos: number[] = [];
    const brSolved: number[] = [];
    for (let i = 0; i < BRIDGES.length; i++) {
      const br = BRIDGES[i];
      brPos.push(br.ax, br.ay, br.bx, br.by);
      brSolved.push(snap.solvedStages[i] || snap.freeExploreMode ? 1 : 0);
    }
    gl.uniform4fv(gl.getUniformLocation(this.progGround, 'uBridges'), new Float32Array(brPos));
    gl.uniform1fv(gl.getUniformLocation(this.progGround, 'uBridgeSolved'), new Float32Array(brSolved));
    gl.uniform1i(
      gl.getUniformLocation(this.progGround, 'uActiveStage'),
      snap.activeStageIndex ?? snap.nearPierStageIndex ?? snap.unlockedStage
    );
    this.drawFullscreenQuad();

    // 1b. Flat painted Gemini Neon island terrain & beacon pad atlas pass (no depth test)
    if (bundle.mapTiles && this.groundBatch) {
      gl.useProgram(this.progSprite);
      gl.uniform2f(gl.getUniformLocation(this.progSprite, 'uOrigin'), m.ox, m.oy);
      gl.uniform2f(gl.getUniformLocation(this.progSprite, 'uUsedSize'), m.usedW, m.usedH);
      gl.uniform1f(gl.getUniformLocation(this.progSprite, 'uTime'), ambientTime);
      gl.uniform1i(gl.getUniformLocation(this.progSprite, 'uAlb'), 0);
      gl.uniform1i(gl.getUniformLocation(this.progSprite, 'uNor'), 1);
      gl.uniform1i(gl.getUniformLocation(this.progSprite, 'uEmi'), 2);
      gl.uniform2f(gl.getUniformLocation(this.progSprite, 'uAtlasSize'), bundle.mapTiles.w, bundle.mapTiles.h);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, bundle.mapTiles.albedoTex);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, bundle.mapTiles.normalTex);
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, bundle.mapTiles.emissiveTex);
      this.groundBatch.draw(gl);
    }

    // 2. Depth-sorted sprites into G-buffer
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    gl.depthMask(true);
    gl.clearDepth(1.0);
    gl.clear(gl.DEPTH_BUFFER_BIT);

    gl.useProgram(this.progSprite);
    gl.uniform2f(gl.getUniformLocation(this.progSprite, 'uOrigin'), m.ox, m.oy);
    gl.uniform2f(gl.getUniformLocation(this.progSprite, 'uUsedSize'), m.usedW, m.usedH);
    gl.uniform1f(gl.getUniformLocation(this.progSprite, 'uTime'), ambientTime);
    gl.uniform1i(gl.getUniformLocation(this.progSprite, 'uAlb'), 0);
    gl.uniform1i(gl.getUniformLocation(this.progSprite, 'uNor'), 1);
    gl.uniform1i(gl.getUniformLocation(this.progSprite, 'uEmi'), 2);

    for (const [atlas, batch] of this.spriteBatches.entries()) {
      gl.uniform2f(gl.getUniformLocation(this.progSprite, 'uAtlasSize'), atlas.w, atlas.h);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, atlas.albedoTex);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, atlas.normalTex);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, atlas.emissiveTex);
      batch.draw(gl);
    }

    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);

    // 3. Shadows (R8 MAX blend)
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbShadow);
    gl.viewport(0, 0, m.usedW, m.usedH);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.MAX);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.useProgram(this.progShadow);
    gl.uniform2f(gl.getUniformLocation(this.progShadow, 'uOrigin'), m.ox, m.oy);
    gl.uniform2f(gl.getUniformLocation(this.progShadow, 'uUsedSize'), m.usedW, m.usedH);
    this.shadowBatch.draw(gl);
    gl.blendEquation(gl.FUNC_ADD);

    // 4. Additive local HDR lights
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbLight);
    gl.viewport(0, 0, m.usedW, m.usedH);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.useProgram(this.progLight);
    gl.uniform2f(gl.getUniformLocation(this.progLight, 'uOrigin'), m.ox, m.oy);
    gl.uniform2f(gl.getUniformLocation(this.progLight, 'uUsedSize'), m.usedW, m.usedH);
    gl.uniform2f(gl.getUniformLocation(this.progLight, 'uTargetSize'), m.targetW, m.targetH);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texNor);
    gl.uniform1i(gl.getUniformLocation(this.progLight, 'uNor'), 0);
    this.lightBatch.draw(gl);
    gl.disable(gl.BLEND);

    const maxU = m.usedW / m.targetW;
    const maxV = m.usedH / m.targetH;

    // 5. Combine -> lit
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbLit);
    gl.viewport(0, 0, m.usedW, m.usedH);
    gl.useProgram(this.progCombine);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.texAlb);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.texNor);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.texEmi);
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, this.texShadow);
    gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, this.texLight);
    gl.uniform1i(gl.getUniformLocation(this.progCombine, 'uAlb'), 0);
    gl.uniform1i(gl.getUniformLocation(this.progCombine, 'uNor'), 1);
    gl.uniform1i(gl.getUniformLocation(this.progCombine, 'uEmi'), 2);
    gl.uniform1i(gl.getUniformLocation(this.progCombine, 'uShadow'), 3);
    gl.uniform1i(gl.getUniformLocation(this.progCombine, 'uLight'), 4);
    gl.uniform2f(gl.getUniformLocation(this.progCombine, 'uMaxUv'), maxU, maxV);
    gl.uniform1f(gl.getUniformLocation(this.progCombine, 'uVictoryGlow'), snap.victory ? 1.0 : 0.0);
    this.drawFullscreenQuad();

    // 5b. Overlay procedural triangle & beacon markers on lit
    if (this.shapeBatch) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(this.progShape);
      gl.uniform2f(gl.getUniformLocation(this.progShape, 'uOrigin'), m.ox, m.oy);
      gl.uniform2f(gl.getUniformLocation(this.progShape, 'uUsedSize'), m.usedW, m.usedH);
      this.shapeBatch.draw(gl);
      gl.disable(gl.BLEND);
    }

    // 6. Bloom pyramid (4 downsample passes)
    let bw = Math.max(1, Math.ceil(m.targetW / 2));
    let bh = Math.max(1, Math.ceil(m.targetH / 2));

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbBloom[0]);
    gl.viewport(0, 0, bw, bh);
    gl.useProgram(this.progBloomPre);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texLit);
    gl.uniform1i(gl.getUniformLocation(this.progBloomPre, 'uLit'), 0);
    gl.uniform2f(gl.getUniformLocation(this.progBloomPre, 'uMaxUv'), maxU, maxV);
    this.drawFullscreenQuad();

    for (let i = 1; i < 4; i++) {
      const prevW = bw;
      const prevH = bh;
      bw = Math.max(1, Math.ceil(bw / 2));
      bh = Math.max(1, Math.ceil(bh / 2));
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbBloom[i]);
      gl.viewport(0, 0, bw, bh);
      gl.useProgram(this.progBloomStep);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.texBloom[i - 1]);
      gl.uniform1i(gl.getUniformLocation(this.progBloomStep, 'uSrc'), 0);
      gl.uniform2f(gl.getUniformLocation(this.progBloomStep, 'uTexel'), 1 / prevW, 1 / prevH);
      gl.uniform2f(gl.getUniformLocation(this.progBloomStep, 'uMaxUv'), maxU, maxV);
      this.drawFullscreenQuad();
    }

    // 7. Post grading into post target
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbPost);
    gl.viewport(0, 0, m.usedW, m.usedH);
    gl.useProgram(this.progPost);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.texLit);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.texBloom[1]);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.texAlb);
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, this.texNor);
    gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, this.texEmi);
    gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, this.texShadow);
    gl.activeTexture(gl.TEXTURE6); gl.bindTexture(gl.TEXTURE_2D, this.texLight);
    gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_2D, this.texLock);
    gl.uniform1i(gl.getUniformLocation(this.progPost, 'uLit'), 0);
    gl.uniform1i(gl.getUniformLocation(this.progPost, 'uBloom'), 1);
    gl.uniform1i(gl.getUniformLocation(this.progPost, 'uAlb'), 2);
    gl.uniform1i(gl.getUniformLocation(this.progPost, 'uNor'), 3);
    gl.uniform1i(gl.getUniformLocation(this.progPost, 'uEmi'), 4);
    gl.uniform1i(gl.getUniformLocation(this.progPost, 'uShadow'), 5);
    gl.uniform1i(gl.getUniformLocation(this.progPost, 'uLight'), 6);
    gl.uniform1i(gl.getUniformLocation(this.progPost, 'uLock'), 7);
    gl.uniform2f(gl.getUniformLocation(this.progPost, 'uMaxUv'), maxU, maxV);
    const dbgIdx =
      this.debugView === 'albedo' ? 1 :
      this.debugView === 'normal' ? 2 :
      this.debugView === 'emissive' ? 3 :
      this.debugView === 'light' ? 4 :
      this.debugView === 'shadow' ? 5 :
      this.debugView === 'lit' ? 6 : 0;
    gl.uniform1i(gl.getUniformLocation(this.progPost, 'uDebugView'), dbgIdx);
    this.drawFullscreenQuad();

    // 8. Final sharp-bilinear upscale to canvas
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, m.canvasW, m.canvasH);
    gl.useProgram(this.progUpscale);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texPost);
    gl.uniform1i(gl.getUniformLocation(this.progUpscale, 'uPost'), 0);
    gl.uniform2f(gl.getUniformLocation(this.progUpscale, 'uCanvasSize'), m.canvasW, m.canvasH);
    gl.uniform2f(gl.getUniformLocation(this.progUpscale, 'uTargetSize'), m.targetW, m.targetH);
    gl.uniform2f(gl.getUniformLocation(this.progUpscale, 'uMaxUv'), maxU, maxV);
    gl.uniform2f(gl.getUniformLocation(this.progUpscale, 'uRemainder'), m.rx, m.ry);
    gl.uniform1f(gl.getUniformLocation(this.progUpscale, 'uScale'), m.scale);
    this.drawFullscreenQuad();

    return m;
  }

  private pushAtlasSprite(
    atlas: LoadedAtlas,
    frameName: string,
    wx: number,
    wy: number,
    z: number,
    flipX: boolean,
    matTag: number,
    lock: number,
    sway = 0,
    phase = 0,
    tint = 0
  ): boolean {
    const f = atlas.frames[frameName];
    if (!f) return false;
    const sx = wx;
    const sy = wy * K - z;
    this.getSpriteBatch(atlas).push([
      sx, sy, wy, z,
      f.x, f.y, f.w, f.h,
      f.ax, f.ay, flipX ? 1 : 0, matTag,
      sway, phase, lock, tint,
    ]);
    return true;
  }

  private populateScene(
    snap: SimSnapshot,
    bundle: GameBundle,
    props: RenderPropInstance[],
    ambientTime: number
  ): void {
    // Painted Gemini Neon island platforms & beacon pad in flat ground pass
    const mapTiles = bundle.mapTiles;
    if (mapTiles) {
      if (!this.groundBatch) this.groundBatch = new InstanceBatch(this.gl, 16, this.quadVbo);
      for (let i = 0; i < ISLANDS.length; i++) {
        const isl = ISLANDS[i];
        const frameKey =
          isl.biome === 'coral' ? 'island_coral' :
          isl.biome === 'amber' ? 'island_amber' : 'island_crystal';
        const f = mapTiles.frames[frameKey];
        if (f) {
          this.groundBatch.push([
            isl.cx, isl.cy * K - isl.elevationZ, isl.cy, isl.elevationZ,
            f.x, f.y, f.w, f.h,
            f.ax, f.ay, i % 2, 0.0,
            0, 0, 0, 0,
          ]);
        }
        if (i === ISLANDS.length - 1 && mapTiles.frames['beacon_pad']) {
          const bf = mapTiles.frames['beacon_pad'];
          this.groundBatch.push([
            isl.cx, isl.cy * K - isl.elevationZ, isl.cy, isl.elevationZ + 2,
            bf.x, bf.y, bf.w, bf.h,
            bf.ax, bf.ay, 0, 0.0,
            0, 0, 0, 0,
          ]);
        }
      }
    }

    // Island lights & pier survey markers
    for (let i = 0; i < ISLANDS.length; i++) {
      const isl = ISLANDS[i];
      const col =
        isl.biome === 'coral' ? [0.25, 0.9, 0.92] :
        isl.biome === 'amber' ? [1.0, 0.65, 0.28] :
        isl.biome === 'crystal' ? [0.45, 0.78, 1.0] : [1.0, 0.86, 0.45];
      const radius = i === ISLANDS.length - 1 ? (snap.victory ? 360 : 210) : 175;
      const intensity = i === ISLANDS.length - 1 && snap.victory ? 1.65 : 0.75;
      this.lightBatch.push([isl.cx, isl.cy, 28 + isl.elevationZ, radius, col[0], col[1], col[2], intensity]);
    }

    // Bridge pier markers + world-space right-triangle survey dashes on unlocked gap
    for (let i = 0; i < BRIDGES.length; i++) {
      const b = BRIDGES[i];
      const isSolved = snap.solvedStages[i];
      const isFocus = i === (snap.activeStageIndex ?? snap.nearPierStageIndex ?? snap.unlockedStage);
      if (isFocus || isSolved) {
        this.lightBatch.push([
          b.ax,
          b.ay,
          16,
          95,
          isSolved ? 0.25 : 1.0,
          isSolved ? 0.95 : 0.74,
          isSolved ? 0.92 : 0.24,
          isSolved ? 0.65 : 0.9 + 0.25 * Math.sin(ambientTime * 4),
        ]);
      }

      // Draw right-triangle leg guide markers on the active unsolved gap (a = horizontal, b = vertical)
      if (!isSolved && i <= snap.unlockedStage) {
        const ax = b.ax;
        const ay = b.ay * K;
        const bx = b.bx;
        const by = b.by * K;
        const steps = 10;
        for (let s = 1; s < steps; s++) {
          const t = s / steps;
          // Horizontal leg (cyan)
          this.shapeBatch.push([ax + (bx - ax) * t - 2, ay - 2, 4, 3, 0.25, 0.92, 0.96, 0.85]);
          // Vertical leg (amber)
          this.shapeBatch.push([bx - 2, ay + (by - ay) * t - 2, 4, 3, 1.0, 0.72, 0.28, 0.85]);
        }
        // Corner 90-degree square marker at (bx, ay)
        this.shapeBatch.push([bx - 5, ay - 5, 10, 8, 1.0, 0.92, 0.45, 0.95]);
      }
    }

    // Static / swaying props from packed props atlas
    const propAtlas = bundle.props;
    for (const p of props) {
      let drawn = false;
      if (propAtlas) {
        drawn = this.pushAtlasSprite(propAtlas, p.frame, p.wx, p.wy, p.z, p.flipX, 1.0, 0.0, p.sway, p.phase);
      }
      if (!drawn) {
        // Clean pixel block fallback when prop atlas not yet packed
        const sx = p.wx;
        const sy = p.wy * K - p.z;
        this.shapeBatch.push([sx - 10, sy - 28, 20, 28, 0.22, 0.56, 0.58, 0.9]);
      }
      this.shadowBatch.push([p.wx, p.wy * K, 16, 8]);
    }

    // Enemies use the owner's independent enemy atlas. Hero artwork is unchanged.
    for (const enemy of snap.enemies) {
      if (!enemy.alive) continue;
      const sx = enemy.wx, sy = enemy.wy * K;
      const boss = enemy.kind === 'guardian';
      const kind = enemy.kind;
      const frame = `${kind}_${Math.floor(ambientTime * (enemy.state === 'windup' ? 10 : 4) + enemy.id) % 2}`;
      const tint = enemy.hitFlash > 0 ? 0.75 : boss ? 0.25 : 0;
      let drawn = false;
      if (bundle.enemies) drawn = this.pushAtlasSprite(bundle.enemies, frame, enemy.wx, enemy.wy, 0, enemy.facing === 'W' || enemy.facing === 'NW' || enemy.facing === 'SW', 0.9, 0, boss ? 1 : 0, enemy.id, tint);
      if (!drawn) this.shapeBatch.push([sx - 12, sy - 32, 24, 32, 0.85, 0.3, 0.27, 1]);
      this.shadowBatch.push([sx, sy, boss ? 23 : 14, boss ? 12 : 7]);
      const barW = boss ? 66 : 34;
      this.shapeBatch.push([sx - barW / 2 - 1, sy - 58, barW + 2, 6, 0.06, 0.09, 0.13, 1]);
      this.shapeBatch.push([sx - barW / 2, sy - 57, barW * enemy.hp / enemy.maxHp, 4, boss ? 1 : 0.92, boss ? 0.66 : 0.32, 0.25, 1]);
      if (enemy.state === 'windup') {
        const radius = boss ? 64 : enemy.kind === 'sentinel' ? 30 : 40;
        this.pushRing(sx, sy, radius, [1, 0.27, 0.2], 0.5 + 0.2 * Math.sin(ambientTime * 14));
        if (enemy.kind === 'sentinel') {
          for (let i = 0; i < 12; i++) {
            const t = i / 12;
            this.shapeBatch.push([sx + (enemy.aimX - sx) * t - 1, sy + (enemy.aimY * K - sy) * t - 1, 3, 2, 1, 0.4, 0.25, 0.8]);
          }
        }
      }
      if (boss) this.lightBatch.push([enemy.wx, enemy.wy, 24, 95, 1, 0.3, 0.18, 0.65]);
    }

    for (const orb of snap.orbs) {
      const sx = orb.wx, sy = orb.wy * K - 10;
      this.shapeBatch.push([sx - orb.radius, sy - orb.radius * 0.65, orb.radius * 2, orb.radius * 1.3, 0.97, 0.33, 0.24, 1]);
      this.shapeBatch.push([sx - 2, sy - 2, 4, 4, 1, 0.88, 0.6, 1]);
    }
    for (const pickup of snap.pickups) {
      const x = pickup.wx, y = pickup.wy * K - 10 - Math.sin(ambientTime * 3 + pickup.id) * 3;
      this.shapeBatch.push([x - 4, y - 6, 8, 12, 0.39, 0.9, 0.79, 1]);
      this.shapeBatch.push([x - 2, y - 4, 3, 5, 0.86, 1, 0.91, 1]);
    }
    for (const effect of snap.effects) {
      if (effect.kind === 'hit' || effect.kind === 'heal') continue;
      const progress = 1 - effect.ttl / effect.duration;
      const color: [number, number, number] = effect.kind === 'defeat' ? [1, 0.66, 0.32] : effect.kind === 'special' ? [0.65, 0.88, 1] : [0.38, 0.95, 0.79];
      this.pushRing(effect.wx, effect.wy * K, effect.radius * (0.25 + progress * 0.75), color, 1 - progress);
    }

    // Player character (with 5-facing + West mirror convention)
    const ch = snap.player;
    const lastIsland = ISLANDS[ISLANDS.length - 1];
    const zElev = Math.hypot((ch.wx - lastIsland.cx) / lastIsland.rx, (ch.wy - lastIsland.cy) / lastIsland.ry) < 0.9 ? 18 : 0;
    const flipX = ch.facing === 'W' || ch.facing === 'NW' || ch.facing === 'SW';
    const mappedDir =
      ch.facing === 'W' ? 'E' :
      ch.facing === 'NW' ? 'NE' :
      ch.facing === 'SW' ? 'SE' : ch.facing;

    const charAtlas = bundle.characters[ch.character];
    let charDrawn = false;
    if (charAtlas) {
      const animName = ch.moving ? 'walk' : 'idle';
      const anim = charAtlas.animations[animName] ?? charAtlas.animations.idle;
      const list = anim?.dirs?.[mappedDir] ?? anim?.dirs?.S ?? anim?.frames ?? Object.keys(charAtlas.frames);
      if (list && list.length > 0) {
        const idx = ch.moving
          ? Math.floor(ch.walkDist / 11) % list.length
          : Math.floor(ambientTime * (anim?.fps ?? 6)) % list.length;
        charDrawn = this.pushAtlasSprite(charAtlas, list[idx], ch.wx, ch.wy, zElev, flipX, 0.9, 1.0, 0, 0, ch.hurtFlash > 0 ? 0.6 : 0);
      }
    }
    if (!charDrawn) {
      const sx = ch.wx;
      const sy = ch.wy * K - zElev;
      const bob = ch.moving ? Math.abs(Math.sin(ch.walkDist * 0.14)) * 3 : Math.sin(ambientTime * 3) * 1;
      // Crisp pixel-art surveyor stand-in (cloak + lantern staff)
      this.shapeBatch.push([sx - 7, sy - 34 - bob, 14, 24, 0.16, 0.65, 0.72, 1.0]);
      this.shapeBatch.push([sx - 5, sy - 44 - bob, 10, 10, 0.95, 0.82, 0.66, 1.0]);
      this.shapeBatch.push([sx + (flipX ? -10 : 7), sy - 40 - bob, 4, 4, 1.0, 0.84, 0.35, 1.0]);
    }
    this.shadowBatch.push([ch.wx, ch.wy * K, 11, 6]);
    this.lightBatch.push([ch.wx, ch.wy, zElev + 24, 130, 1.0, 0.84, 0.42, 0.95]);
    if (ch.shield > 0) this.pushRing(ch.wx, ch.wy * K - 9, 24, [0.52, 0.82, 1], 0.8);

    // Companion firefly survey drone
    const comp = snap.companion;
    const compZ = 22 + (window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : Math.sin(comp.bobPhase) * 4);
    let compDrawn = false;
    if (propAtlas && propAtlas.frames['drone_0']) {
      const df = `drone_${Math.floor(ambientTime * 8) % 2}`;
      compDrawn = this.pushAtlasSprite(propAtlas, df in propAtlas.frames ? df : 'drone_0', comp.wx, comp.wy, compZ, false, 0.9, 0.0);
    }
    if (!compDrawn) {
      const csx = comp.wx;
      const csy = comp.wy * K - compZ;
      this.shapeBatch.push([csx - 4, csy - 4, 8, 8, 0.38, 0.96, 0.98, 1.0]);
    }
    this.shadowBatch.push([comp.wx, comp.wy * K, 6, 3]);
    this.lightBatch.push([comp.wx, comp.wy, compZ, 75, 0.35, 0.95, 1.0, 0.75]);
  }

  private pushRing(x: number, y: number, radius: number, color: [number, number, number], alpha: number): void {
    const count = Math.max(18, Math.min(60, Math.round(radius / 3)));
    for (let i = 0; i < count; i++) {
      const angle = i / count * Math.PI * 2;
      this.shapeBatch.push([x + Math.cos(angle) * radius - 2, y + Math.sin(angle) * radius * K - 1.5, 4, 3, ...color, alpha]);
    }
  }

  dispose(): void {
    const gl = this.gl;
    for (const batch of this.spriteBatches.values()) batch.dispose(gl);
    this.groundBatch?.dispose(gl); this.shadowBatch.dispose(gl); this.lightBatch.dispose(gl); this.shapeBatch.dispose(gl);
    for (const texture of [this.texAlb, this.texNor, this.texEmi, this.texLock, this.texShadow, this.texLight, this.texLit, this.texPost, ...this.texBloom]) if (texture) gl.deleteTexture(texture);
    for (const fb of [this.fbGbuf, this.fbShadow, this.fbLight, this.fbLit, this.fbPost, ...this.fbBloom]) if (fb) gl.deleteFramebuffer(fb);
    if (this.texDepth) gl.deleteRenderbuffer(this.texDepth);
    for (const program of [this.progGround, this.progSprite, this.progShadow, this.progLight, this.progCombine, this.progBloomPre, this.progBloomStep, this.progPost, this.progUpscale, this.progShape]) gl.deleteProgram(program);
    gl.deleteVertexArray(this.quadVao); gl.deleteBuffer(this.quadVbo);
  }
}
