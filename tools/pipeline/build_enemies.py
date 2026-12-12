"""Pack the owner's 3-column, 2-row enemy sheet without altering its source."""
import json
import pathlib
import sys
import numpy as np
from PIL import Image
from scipy import ndimage
from build_assets import trim_and_pixelize, synthesize_normal_and_emissive, pack_frames
from palette import derive_asset_palette

ROOT = pathlib.Path(__file__).resolve().parents[2]


def key_enemy_cell(rgb: np.ndarray) -> np.ndarray:
    """Key outer magenta background while preserving light lavender/coral highlights inside sprites."""
    r = rgb[..., 0].astype(np.float32)
    g = rgb[..., 1].astype(np.float32)
    b = rgb[..., 2].astype(np.float32)
    dist_mag = np.sqrt((r - 255.0) ** 2 + g ** 2 + (b - 255.0) ** 2)
    mag_dom = np.minimum(r, b) - g
    cand_bg = (dist_mag < 104.0) | ((mag_dom > 72.0) & (g < 115.0))

    bg_lbl, bg_n = ndimage.label(cand_bg)
    bg_mask = np.zeros_like(cand_bg)
    if bg_n > 0:
        border_ids = set(bg_lbl[0, :].tolist()) | set(bg_lbl[-1, :].tolist()) | set(bg_lbl[:, 0].tolist()) | set(bg_lbl[:, -1].tolist())
        border_ids.discard(0)
        for bid in range(1, bg_n + 1):
            comp = bg_lbl == bid
            # Keep border-connected backdrop and only true bright-magenta interior cutouts (e.g. between claws/floating stones)
            if bid in border_ids or float(dist_mag[comp].mean()) < 48.0:
                bg_mask |= comp

    fg = ~bg_mask
    labeled, n = ndimage.label(fg)
    if n > 0:
        counts = np.bincount(labeled.ravel())
        counts[0] = 0
        fg = (counts >= 24)[labeled]

    rgba = np.zeros((*rgb.shape[:2], 4), dtype=np.uint8)
    rgba[..., :3] = rgb
    rgba[..., 3] = np.where(fg, 255, 0)

    eroded = ndimage.binary_erosion(fg, iterations=2)
    edge = fg & ~eroded
    edge_mag = edge & (mag_dom > 20.0)
    if np.any(edge_mag):
        rgba[edge_mag, 0] = np.clip(r[edge_mag] * 0.32, 12, 44).astype(np.uint8)
        rgba[edge_mag, 1] = np.clip(g[edge_mag] * 0.8 + 14, 12, 44).astype(np.uint8)
        rgba[edge_mag, 2] = np.clip(b[edge_mag] * 0.32, 18, 52).astype(np.uint8)
    return rgba


def synthesize_enemy_maps(rgba: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    nor, emi = synthesize_normal_and_emissive(rgba)
    fg = rgba[..., 3] >= 128
    r = rgba[..., 0].astype(np.int32)
    g = rgba[..., 1].astype(np.int32)
    b = rgba[..., 2].astype(np.int32)
    gold_core = fg & (r >= 220) & (g >= 185) & (b <= 155) & ((r - b) >= 70)
    emi[gold_core, :3] = rgba[gold_core, :3]
    return nor, emi


def main():
    sys.stdout.reconfigure(encoding='utf-8')
    source = ROOT / 'ax' / 'enemy.jpeg'
    image = np.array(Image.open(source).convert('RGB'))
    height, width = image.shape[:2]
    names = ['stalker', 'sentinel', 'spark']
    cells = []
    for row in range(2):
        for col, kind in enumerate(names):
            cell = image[row * height // 2:(row + 1) * height // 2,
                         col * width // 3:(col + 1) * width // 3]
            cells.append((kind, row, key_enemy_cell(cell)))
    palette = derive_asset_palette([cell[2] for cell in cells], n_colors=64)
    frames = []
    for kind, frame, cell in cells:
        albedo, ax, ay = trim_and_pixelize(cell, 44 if kind != 'sentinel' else 50, palette, True)
        normal, emissive = synthesize_enemy_maps(albedo)
        frames.append((f'{kind}_{frame}', albedo, normal, emissive, ax, ay))
        if kind == 'sentinel':
            boss, bx, by = trim_and_pixelize(cell, 76, palette, True)
            boss_n, boss_e = synthesize_enemy_maps(boss)
            frames.append((f'guardian_{frame}', boss, boss_n, boss_e, bx, by))
    destination = ROOT / 'public' / 'assets' / 'enemies'
    pack_frames(frames, destination)
    provenance = {
        'source': 'ax/enemy.jpeg',
        'origin': 'Artwork supplied by the project owner for this game.',
        'processing': '3 columns x 2 rows, magenta key, binary alpha, palette reduction, registered normal and emissive maps.',
    }
    (destination / 'provenance.json').write_text(json.dumps(provenance, indent=2), encoding='utf-8')


if __name__ == '__main__':
    main()
