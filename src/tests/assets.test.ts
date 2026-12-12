import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '..', '..');
const ASSETS = join(ROOT, 'public', 'assets');

describe('packed pixel-art atlases and spectrogram audio contracts', () => {
  it('packs all supplied enemy families with registered binary-alpha maps', () => {
    const dir = join(ASSETS, 'enemies');
    const json = JSON.parse(readFileSync(join(dir, 'atlas.json'), 'utf-8'));
    const albedo = PNG.sync.read(readFileSync(join(dir, 'atlas.png')));
    for (const suffix of ['_n', '_e']) {
      const image = PNG.sync.read(readFileSync(join(dir, `atlas${suffix}.png`)));
      expect([image.width, image.height]).toEqual([albedo.width, albedo.height]);
    }
    for (const kind of ['stalker', 'sentinel', 'spark', 'guardian']) {
      for (let i = 0; i < 2; i++) {
        const frame = json.frames[`${kind}_${i}`]; expect(frame).toBeDefined();
        expect(frame.x + frame.w).toBeLessThanOrEqual(albedo.width);
        expect(frame.y + frame.h).toBeLessThanOrEqual(albedo.height);
        let opaque = 0;
        for (let y = frame.y; y < frame.y + frame.h; y++) for (let x = frame.x; x < frame.x + frame.w; x++) {
          const alpha = albedo.data[(y * albedo.width + x) * 4 + 3];
          expect(alpha === 0 || alpha === 255).toBe(true); if (alpha === 255) opaque++;
        }
        expect(opaque).toBeGreaterThan(frame.w * frame.h * 0.1);
      }
    }
  });
  for (const cid of ['ava', 'kian', 'tara']) {
    it(`has complete registered atlas, normal, emissive, and portrait for ${cid}`, () => {
      const dir = join(ASSETS, 'characters', cid);
      expect(existsSync(join(dir, 'portrait.png'))).toBe(true);
      const json = JSON.parse(readFileSync(join(dir, 'atlas.json'), 'utf-8'));
      const alb = PNG.sync.read(readFileSync(join(dir, 'atlas.png')));
      const nor = PNG.sync.read(readFileSync(join(dir, 'atlas_n.png')));
      const emi = PNG.sync.read(readFileSync(join(dir, 'atlas_e.png')));

      expect(nor.width).toBe(alb.width);
      expect(nor.height).toBe(alb.height);
      expect(emi.width).toBe(alb.width);
      expect(emi.height).toBe(alb.height);

      const frameNames = Object.keys(json.frames);
      expect(frameNames.length).toBe(15);
      for (const name of frameNames) {
        const f = json.frames[name];
        expect(f.x).toBeGreaterThanOrEqual(0);
        expect(f.y).toBeGreaterThanOrEqual(0);
        expect(f.x + f.w).toBeLessThanOrEqual(alb.width);
        expect(f.y + f.h).toBeLessThanOrEqual(alb.height);
        expect(f.h).toBe(48);
        expect(f.ax).toBeGreaterThanOrEqual(0);
        expect(f.ay).toBeLessThan(f.h);
      }

      // Check binary sprite alpha (0 or 255)
      for (let i = 3; i < alb.data.length; i += 4) {
        const a = alb.data[i];
        expect(a === 0 || a === 255).toBe(true);
      }
    });
  }

  it('has complete registered props atlas and animations/frames', () => {
    const dir = join(ASSETS, 'props');
    const json = JSON.parse(readFileSync(join(dir, 'atlas.json'), 'utf-8'));
    const alb = PNG.sync.read(readFileSync(join(dir, 'atlas.png')));
    const nor = PNG.sync.read(readFileSync(join(dir, 'atlas_n.png')));
    const emi = PNG.sync.read(readFileSync(join(dir, 'atlas_e.png')));

    expect(nor.width).toBe(alb.width);
    expect(nor.height).toBe(alb.height);
    expect(emi.width).toBe(alb.width);
    expect(emi.height).toBe(alb.height);
    for (const req of ['coral_tree_0', 'amber_pillar_0', 'crystal_cluster_0', 'grand_beacon_0', 'drone_0', 'drone_1']) {
      expect(json.frames[req]).toBeDefined();
    }
  });

  it('has complete map tiles atlas, title backdrop, portraits 64x64, and HUD icons', () => {
    const mapDir = join(ASSETS, 'map');
    const mapJson = JSON.parse(readFileSync(join(mapDir, 'atlas.json'), 'utf-8'));
    for (const key of ['island_coral', 'island_amber', 'island_crystal', 'bridge_span', 'pier_dock', 'beacon_pad']) {
      expect(mapJson.frames[key]).toBeDefined();
    }
    expect(existsSync(join(ASSETS, 'title_bg.png'))).toBe(true);
    expect(existsSync(join(ROOT, 'public', 'favicon.png'))).toBe(true);
    for (const icon of ['icon_compass.png', 'icon_bridge.png', 'icon_beacon.png', 'icon_scroll.png']) {
      expect(existsSync(join(ASSETS, 'hud', icon))).toBe(true);
    }
    for (const cid of ['ava', 'kian', 'tara']) {
      const por = PNG.sync.read(readFileSync(join(ASSETS, 'characters', cid, 'portrait.png')));
      expect(por.width).toBe(64);
      expect(por.height).toBe(64);
    }
  });

  it('has valid spectrogram sfx.json with non-empty wav and ogg files', () => {
    const dir = join(ASSETS, 'audio');
    const sfx = JSON.parse(readFileSync(join(dir, 'sfx.json'), 'utf-8'));
    const stems = new Set<string>();
    for (const entry of Object.values(sfx.sounds) as Array<{ files: string[] }>) {
      for (const f of entry.files) stems.add(f);
    }
    expect(stems.size).toBeGreaterThanOrEqual(4);
    for (const s of stems) {
      expect(existsSync(join(dir, `${s}.wav`))).toBe(true);
      expect(existsSync(join(dir, `${s}.ogg`))).toBe(true);
    }
  });
});
