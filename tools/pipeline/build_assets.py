"""Pixel-art extraction, normal/emissive synthesis, and atlas packing for Pythagoras Isles."""
import argparse
import json
import pathlib
import numpy as np
from PIL import Image
from scipy import ndimage

from palette import derive_asset_palette, load_or_build_palette, quantize_rgba_oklab

ROOT = pathlib.Path(__file__).resolve().parents[2]
RAW = ROOT / 'art-src' / 'raw'
STYLE_OUT = ROOT / 'art-src' / 'style'
PUB = ROOT / 'public' / 'assets'

DIRS_5 = ['S', 'SE', 'E', 'NE', 'N']


def key_magenta(rgb: np.ndarray, tol: float = 108.0) -> np.ndarray:
    """Convert flat magenta (#FF00FF) background into crisp binary alpha + dehalo."""
    r = rgb[..., 0].astype(np.float32)
    g = rgb[..., 1].astype(np.float32)
    b = rgb[..., 2].astype(np.float32)
    dist_mag = np.sqrt((r - 255.0) ** 2 + g ** 2 + (b - 255.0) ** 2)
    mag_dom = np.minimum(r, b) - g
    is_bg = (dist_mag < tol) | ((mag_dom > 72.0) & (g < 115.0))

    fg = ~is_bg
    # Fill only tiny <= 8px interior pinholes; NEVER fill intentional enclosed magenta cutouts (like compass/arm gaps)
    filled = ndimage.binary_fill_holes(fg)
    holes = filled & ~fg
    h_lbl, h_n = ndimage.label(holes)
    if h_n > 0:
        h_counts = np.bincount(h_lbl.ravel())
        h_counts[0] = 0
        small_holes = (h_counts <= 8) & (mag_dom.mean() >= 0)
        # Check per hole size only
        tiny_mask = np.zeros_like(fg)
        for hid in range(1, h_n + 1):
            if h_counts[hid] <= 8:
                tiny_mask |= (h_lbl == hid)
        fg |= tiny_mask & (mag_dom < 60.0)
    labeled, n = ndimage.label(fg)
    if n > 0:
        counts = np.bincount(labeled.ravel())
        counts[0] = 0
        keep = counts >= 24
        fg = keep[labeled]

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


def trim_and_pixelize(
    rgba: np.ndarray,
    target_h: int,
    palette: np.ndarray | None,
    character_feet_anchor: bool = False,
) -> tuple[np.ndarray, int, int]:
    """Crop foreground bbox, downsample to crisp art-pixel height, quantize, return (rgba, ax, ay)."""
    ys, xs = np.where(rgba[..., 3] >= 128)
    if len(ys) == 0:
        empty = np.zeros((target_h, target_h, 4), dtype=np.uint8)
        return empty, target_h // 2, target_h - 1
    y0, y1 = int(ys.min()), int(ys.max()) + 1
    x0, x1 = int(xs.min()), int(xs.max()) + 1
    crop = rgba[y0:y1, x0:x1]
    ch, cw = crop.shape[:2]
    scale = target_h / max(1, ch)
    tw = max(4, int(round(cw * scale)))

    pil_crop = Image.fromarray(crop)
    small = pil_crop.resize((tw, target_h), Image.Resampling.BOX)
    arr = np.array(small, dtype=np.uint8)
    arr[..., 3] = np.where(arr[..., 3] >= 110, 255, 0)
    if palette is not None:
        arr = quantize_rgba_oklab(arr, palette)

    ays, axs = np.where(arr[..., 3] >= 128)
    if len(ays) > 0:
        max_y = int(ays.max())
        if character_feet_anchor:
            # Compute torso/feet horizontal median across upper-to-lower body so side staffs never pull anchor off-center
            torso_mask = (ays >= int(target_h * 0.25)) & (ays <= int(target_h * 0.85))
            body_xs = axs[torso_mask] if np.any(torso_mask) else axs
            ax = int(round(float(np.median(body_xs))))
            ay = max_y
        else:
            bot_xs = axs[ays >= max_y - 2]
            ax = int(round(float(bot_xs.mean())))
            ay = max_y
    else:
        ax, ay = tw // 2, target_h - 1
    return arr, ax, ay


def synthesize_normal_and_emissive(rgba: np.ndarray, glow_mode: str = 'auto') -> tuple[np.ndarray, np.ndarray]:
    """Build registered normal map (+x right, +y up, +z viewer) and emissive map."""
    h, w = rgba.shape[:2]
    fg = rgba[..., 3] >= 128
    dist_in = ndimage.distance_transform_edt(fg).astype(np.float32)
    gx = ndimage.sobel(dist_in, axis=1)
    gy = ndimage.sobel(dist_in, axis=0)
    nx = -gx * 0.35
    ny = gy * 0.35 + 0.32
    nz = np.ones_like(nx) * 1.15
    norm = np.sqrt(nx * nx + ny * ny + nz * nz) + 1e-6
    nx /= norm
    ny /= norm
    nz /= norm

    nor = np.zeros((h, w, 4), dtype=np.uint8)
    nor[..., 0] = np.where(fg, np.clip((nx * 0.5 + 0.5) * 255, 0, 255), 128).astype(np.uint8)
    nor[..., 1] = np.where(fg, np.clip((ny * 0.5 + 0.5) * 255, 0, 255), 128).astype(np.uint8)
    nor[..., 2] = np.where(fg, np.clip((nz * 0.5 + 0.5) * 255, 0, 255), 255).astype(np.uint8)
    nor[..., 3] = np.where(fg, 255, 0)

    r = rgba[..., 0].astype(np.int32)
    g = rgba[..., 1].astype(np.int32)
    b = rgba[..., 2].astype(np.int32)
    warm_glow = fg & (r >= 220) & (g >= 155) & (b <= 135)
    cyan_glow = fg & (g >= 185) & (b >= 200) & (r <= 145)
    glow = warm_glow | cyan_glow
    if glow_mode == 'none':
        glow = np.zeros_like(fg)
    emi = np.zeros((h, w, 4), dtype=np.uint8)
    emi[glow, :3] = rgba[glow, :3]
    emi[..., 3] = 255
    return nor, emi


def pack_frames(
    items: list[tuple[str, np.ndarray, np.ndarray, np.ndarray, int, int]],
    out_dir: pathlib.Path,
    animations: dict | None = None,
    max_w: int = 512,
):
    pad = 2
    x, y, row_h = pad, pad, 0
    placements = []
    for name, alb, nor, emi, ax, ay in items:
        fh, fw = alb.shape[:2]
        if x + fw + pad > max_w:
            x = pad
            y += row_h + pad
            row_h = 0
        placements.append((name, alb, nor, emi, x, y, fw, fh, ax, ay))
        x += fw + pad
        row_h = max(row_h, fh)

    atlas_h = max(64, y + row_h + pad)
    alb_sheet = np.zeros((atlas_h, max_w, 4), dtype=np.uint8)
    nor_sheet = np.zeros((atlas_h, max_w, 4), dtype=np.uint8)
    nor_sheet[..., 0] = 128
    nor_sheet[..., 1] = 128
    nor_sheet[..., 2] = 255
    emi_sheet = np.zeros((atlas_h, max_w, 4), dtype=np.uint8)
    emi_sheet[..., 3] = 255

    frames_meta = {}
    for name, alb, nor, emi, px, py, fw, fh, ax, ay in placements:
        alb_sheet[py:py + fh, px:px + fw] = alb
        nor_sheet[py:py + fh, px:px + fw] = nor
        emi_sheet[py:py + fh, px:px + fw] = emi
        frames_meta[name] = {'x': px, 'y': py, 'w': fw, 'h': fh, 'ax': ax, 'ay': ay}

    out_dir.mkdir(parents=True, exist_ok=True)
    Image.fromarray(alb_sheet).save(out_dir / 'atlas.png')
    Image.fromarray(nor_sheet).save(out_dir / 'atlas_n.png')
    Image.fromarray(emi_sheet).save(out_dir / 'atlas_e.png')
    meta = {'frames': frames_meta}
    if animations is not None:
        meta['animations'] = animations
    (out_dir / 'atlas.json').write_text(json.dumps(meta, indent=2), encoding='utf-8')
    print(f'Packed {len(placements)} frames -> {out_dir} ({max_w}x{atlas_h})')


def build_character(cid: str) -> None:
    raw_path = RAW / f'{cid}_sheet_raw.jpg'
    if not raw_path.exists():
        raise FileNotFoundError(f'Missing {raw_path}')
    img = np.array(Image.open(raw_path).convert('RGB'))
    h, w = img.shape[:2]
    cw, ch = w // 5, h // 3

    row_names = ['idle', 'walk0', 'walk1']
    raw_cells: list[tuple[str, str, np.ndarray]] = []
    for r_idx, rname in enumerate(row_names):
        for c_idx, dname in enumerate(DIRS_5):
            cell = img[r_idx * ch:(r_idx + 1) * ch, c_idx * cw:(c_idx + 1) * cw]
            raw_cells.append((rname, dname, key_magenta(cell)))

    # Derive crisp per-character OKLab palette so eyes, skin, hair, and weapons retain faithful colors
    char_pal = derive_asset_palette([c[2] for c in raw_cells], n_colors=56)

    items = []
    anims = {
        'idle': {'fps': 4, 'loop': True, 'dirs': {}},
        'walk': {'fps': 8, 'loop': True, 'dirs': {}},
    }

    for rname, dname, keyed in raw_cells:
        px_alb, ax, ay = trim_and_pixelize(keyed, target_h=48, palette=char_pal, character_feet_anchor=True)
        px_nor, px_emi = synthesize_normal_and_emissive(px_alb)
        fname = f'{cid}_{rname}_{dname}'
        items.append((fname, px_alb, px_nor, px_emi, ax, ay))

        if rname == 'idle':
            anims['idle']['dirs'][dname] = [fname]
            if dname == 'S':
                # High-detail 64x64 bust portrait directly from full-res S idle cell
                ys, xs = np.where(keyed[..., 3] >= 128)
                if len(ys) > 0:
                    y0, y1 = int(ys.min()), int(ys.max()) + 1
                    x0, x1 = int(xs.min()), int(xs.max()) + 1
                    # Upper 56% bust crop centered on face/shoulders
                    bust_y1 = y0 + int((y1 - y0) * 0.56)
                    bust = keyed[y0:bust_y1, x0:x1]
                    bust_px, _, _ = trim_and_pixelize(bust, target_h=58, palette=char_pal)
                    p_img = Image.new('RGBA', (64, 64), (10, 20, 34, 255))
                    bw = min(62, bust_px.shape[1])
                    bh = min(62, bust_px.shape[0])
                    sub = Image.fromarray(bust_px[:bh, :bw])
                    p_img.paste(sub, ((64 - bw) // 2, 64 - bh), sub)
                    out_dir = PUB / 'characters' / cid
                    out_dir.mkdir(parents=True, exist_ok=True)
                    p_img.save(out_dir / 'portrait.png')
        elif rname == 'walk0':
            anims['walk']['dirs'][dname] = [fname, f'{cid}_idle_{dname}', f'{cid}_walk1_{dname}', f'{cid}_idle_{dname}']

    pack_frames(items, PUB / 'characters' / cid, anims)


def build_props(palette: np.ndarray) -> None:
    raw_path = RAW / 'props_sheet_raw.jpg'
    img = np.array(Image.open(raw_path).convert('RGB'))
    h, w = img.shape[:2]
    cw, ch = w // 4, h // 2

    specs = [
        (0, 0, 'coral_tree_0', 74),
        (0, 1, 'amber_pillar_0', 76),
        (0, 2, 'crystal_cluster_0', 48),
        (0, 3, 'grand_beacon_0', 112),
        (1, 0, 'coral_tree_1', 36),
        (1, 1, 'beacon_pillar_0', 68),
        (1, 2, 'drone_0', 22),
        (1, 3, 'drone_1', 22),
    ]
    items = []
    for r_idx, c_idx, name, target_h in specs:
        cell = img[r_idx * ch:(r_idx + 1) * ch, c_idx * cw:(c_idx + 1) * cw]
        keyed = key_magenta(cell)
        px_alb, ax, ay = trim_and_pixelize(keyed, target_h=target_h, palette=palette)
        px_nor, px_emi = synthesize_normal_and_emissive(px_alb)
        items.append((name, px_alb, px_nor, px_emi, ax, ay))
        if name == 'amber_pillar_0':
            items.append(('amber_pillar_1', px_alb, px_nor, px_emi, ax, ay))
        elif name == 'crystal_cluster_0':
            items.append(('crystal_cluster_1', px_alb, px_nor, px_emi, ax, ay))
        elif name == 'beacon_pillar_0':
            items.append(('beacon_pillar_1', px_alb, px_nor, px_emi, ax, ay))

    pack_frames(items, PUB / 'props')


def build_terrain_and_hud(palette: np.ndarray) -> None:
    # 1. Title screen 640x360 crisp pixel-art backdrop from style_key_raw.jpg
    style_img = Image.open(RAW / 'style_key_raw.jpg').convert('RGB')
    title_px = style_img.resize((640, 360), Image.Resampling.BOX)
    title_px.save(PUB / 'title_bg.png')

    # 2. Real Gemini Neon island platforms, bridges, piers, and beacon pads -> public/assets/map/
    raw_terr = np.array(Image.open(RAW / 'terrain_sheet_raw.jpg').convert('RGB'))
    th, tw = raw_terr.shape[:2]
    cw, ch = tw // 3, th // 2
    terr_specs = [
        (0, 0, 'island_coral', 210),
        (0, 1, 'island_amber', 210),
        (0, 2, 'island_crystal', 210),
        (1, 0, 'bridge_span', 64),
        (1, 1, 'pier_dock', 68),
        (1, 2, 'beacon_pad', 120),
    ]
    items = []
    for r_idx, c_idx, name, target_h in terr_specs:
        cell = raw_terr[r_idx * ch:(r_idx + 1) * ch, c_idx * cw:(c_idx + 1) * cw]
        keyed = key_magenta(cell)
        px_alb, _, _ = trim_and_pixelize(keyed, target_h=target_h, palette=palette)
        # Center anchor for ground platforms so islands center cleanly on (cx, cy * K)
        fh, fw = px_alb.shape[:2]
        ax, ay = fw // 2, fh // 2
        px_nor, px_emi = synthesize_normal_and_emissive(px_alb)
        items.append((name, px_alb, px_nor, px_emi, ax, ay))
    pack_frames(items, PUB / 'map', max_w=1024)

    # 3. HUD Icons from hud_icons_sheet_raw.jpg + favicon.png
    raw_icons = np.array(Image.open(RAW / 'hud_icons_sheet_raw.jpg').convert('RGB'))
    ih, iw = raw_icons.shape[:2]
    icw, ich = iw // 2, ih // 2
    icon_specs = [
        (0, 0, 'icon_compass'),
        (0, 1, 'icon_bridge'),
        (1, 0, 'icon_beacon'),
        (1, 1, 'icon_scroll'),
    ]
    hud_dir = PUB / 'hud'
    hud_dir.mkdir(parents=True, exist_ok=True)
    for r_idx, c_idx, name in icon_specs:
        cell = raw_icons[r_idx * ich:(r_idx + 1) * ich, c_idx * icw:(c_idx + 1) * icw]
        keyed = key_magenta(cell)
        px_alb, _, _ = trim_and_pixelize(keyed, target_h=56, palette=None)
        canvas = Image.new('RGBA', (64, 64), (0, 0, 0, 0))
        bh, bw = px_alb.shape[:2]
        sub = Image.fromarray(px_alb[:min(64, bh), :min(64, bw)])
        canvas.paste(sub, ((64 - min(64, bw)) // 2, (64 - min(64, bh)) // 2), sub)
        canvas.save(hud_dir / f'{name}.png')
        if name == 'icon_compass':
            canvas.resize((32, 32), Image.Resampling.NEAREST).save(ROOT / 'public' / 'favicon.png')


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--only', default='all', choices=['all', 'ava', 'kian', 'tara', 'props', 'map', 'hud'])
    args = parser.parse_args()

    palette = load_or_build_palette(RAW / 'style_key_raw.jpg', STYLE_OUT / 'palette-world.json')
    if args.only in ('all', 'ava'):
        build_character('ava')
    if args.only in ('all', 'kian'):
        build_character('kian')
    if args.only in ('all', 'tara'):
        build_character('tara')
    if args.only in ('all', 'props'):
        build_props(palette)
    if args.only in ('all', 'map', 'hud'):
        build_terrain_and_hud(palette)


if __name__ == '__main__':
    main()
