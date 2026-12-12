"""OKLab palette derivation and nearest-color quantization for Pythagoras Isles."""
import json
import pathlib
import numpy as np
from PIL import Image


def srgb_to_linear(c: np.ndarray) -> np.ndarray:
    c = c / 255.0
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def linear_rgb_to_oklab(rgb: np.ndarray) -> np.ndarray:
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    l = 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b
    m = 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b
    s = 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b
    l_ = np.cbrt(np.maximum(l, 0.0))
    m_ = np.cbrt(np.maximum(m, 0.0))
    s_ = np.cbrt(np.maximum(s, 0.0))
    L = 0.2104542553 * l_ + 0.7936177850 * m_ - 0.0040720468 * s_
    a = 1.9779984951 * l_ - 2.4285922050 * m_ + 0.4505937099 * s_
    b_ = 0.0259040371 * l_ + 0.7827717662 * m_ - 0.8086757660 * s_
    return np.stack([L, a, b_], axis=-1)


def build_world_palette(style_path: pathlib.Path, out_json: pathlib.Path, n_colors: int = 160) -> np.ndarray:
    img = Image.open(style_path).convert('RGB')
    small = img.resize((320, 180), Image.Resampling.NEAREST)
    q = small.quantize(colors=n_colors, method=Image.Quantize.MEDIANCUT)
    pal_flat = q.getpalette()[: n_colors * 3]
    pal = np.array(pal_flat, dtype=np.uint8).reshape(-1, 3)
    extras = np.array([
        [14, 16, 24], [24, 28, 40], [255, 224, 178], [232, 184, 140],
        [255, 214, 102], [255, 168, 60], [94, 242, 230], [32, 186, 198],
        [212, 68, 72], [156, 38, 46], [52, 74, 128], [245, 242, 235],
    ], dtype=np.uint8)
    pal = np.unique(np.vstack([pal, extras]), axis=0)
    out_json.parent.mkdir(parents=True, exist_ok=True)
    out_json.write_text(json.dumps({'colors': pal.tolist()}, indent=2), encoding='utf-8')
    return pal


def load_or_build_palette(style_path: pathlib.Path, out_json: pathlib.Path) -> np.ndarray:
    if out_json.exists():
        data = json.loads(out_json.read_text(encoding='utf-8'))
        return np.array(data['colors'], dtype=np.uint8)
    return build_world_palette(style_path, out_json)


def derive_asset_palette(rgba_samples: list[np.ndarray], n_colors: int = 48) -> np.ndarray:
    """Derive a crisp per-character or per-family palette directly from its own opaque pixels."""
    pts = []
    for arr in rgba_samples:
        mask = arr[..., 3] >= 128
        if np.any(mask):
            pts.append(arr[mask, :3])
    if not pts:
        return np.array([[0, 0, 0], [255, 255, 255]], dtype=np.uint8)
    all_rgb = np.vstack(pts)
    side = int(np.ceil(np.sqrt(len(all_rgb))))
    pad = np.zeros((side * side, 3), dtype=np.uint8)
    pad[:len(all_rgb)] = all_rgb
    img = Image.fromarray(pad.reshape(side, side, 3))
    q = img.quantize(colors=n_colors, method=Image.Quantize.MEDIANCUT)
    pal = np.array(q.getpalette()[: n_colors * 3], dtype=np.uint8).reshape(-1, 3)
    # Always preserve crisp dark outline & eye highlight white
    anchors = np.array([[16, 16, 26], [30, 24, 34], [248, 244, 236]], dtype=np.uint8)
    return np.unique(np.vstack([pal, anchors]), axis=0)


def quantize_rgba_oklab(rgba: np.ndarray, palette_rgb: np.ndarray) -> np.ndarray:
    """Snap opaque pixels to nearest OKLab palette entry while preserving binary alpha."""
    out = rgba.copy()
    mask = out[..., 3] >= 128
    if not np.any(mask):
        return out
    pix_lin = srgb_to_linear(out[mask, :3].astype(np.float32))
    pix_lab = linear_rgb_to_oklab(pix_lin)
    pal_lin = srgb_to_linear(palette_rgb.astype(np.float32))
    pal_lab = linear_rgb_to_oklab(pal_lin)
    idx = np.empty(pix_lab.shape[0], dtype=np.int32)
    step = 4096
    for i in range(0, pix_lab.shape[0], step):
        chunk = pix_lab[i:i + step, None, :]
        d2 = np.sum((chunk - pal_lab[None, :, :]) ** 2, axis=-1)
        idx[i:i + step] = np.argmin(d2, axis=1)
    out[mask, :3] = palette_rgb[idx]
    out[~mask] = 0
    return out
