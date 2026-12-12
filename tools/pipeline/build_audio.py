"""Convert Gemini Neon inferno spectrograms into game WAV & OGG SFX + sfx.json."""
import json
import pathlib
import subprocess
import wave
import numpy as np
from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parents[2]
RAW_SPECTRO = ROOT / 'art-src' / 'raw' / 'sfx_spectro_raw.jpg'
OUT_AUDIO = ROOT / 'public' / 'assets' / 'audio'


def griffin_lim(mag: np.ndarray, n_fft: int = 1024, hop: int = 256, n_iter: int = 36) -> np.ndarray:
    """Reconstruct time-domain waveform from magnitude spectrogram."""
    rng = np.random.default_rng(7)
    angles = rng.uniform(0, 2 * np.pi, size=mag.shape)
    S = mag * np.exp(1j * angles)
    window = np.hanning(n_fft)
    n_frames = mag.shape[1]
    sig_len = (n_frames - 1) * hop + n_fft

    def istft(spec: np.ndarray) -> np.ndarray:
        y = np.zeros(sig_len, dtype=np.float64)
        wsum = np.zeros(sig_len, dtype=np.float64)
        for t in range(n_frames):
            frame = np.fft.irfft(spec[:, t], n=n_fft) * window
            start = t * hop
            y[start:start + n_fft] += frame
            wsum[start:start + n_fft] += window * window
        return y / np.maximum(wsum, 1e-8)

    def stft(y: np.ndarray) -> np.ndarray:
        out = np.zeros((n_fft // 2 + 1, n_frames), dtype=np.complex128)
        for t in range(n_frames):
            start = t * hop
            seg = y[start:start + n_fft] * window
            out[:, t] = np.fft.rfft(seg, n=n_fft)
        return out

    y = istft(S)
    for _ in range(n_iter):
        cur = stft(y)
        phase = cur / np.maximum(np.abs(cur), 1e-8)
        S = mag * phase
        y = istft(S)
    return y


def spectrogram_tile_to_wav(tile_rgb: np.ndarray, out_wav: pathlib.Path, duration_sec: float = 0.65, sr: int = 44100) -> None:
    # Convert RGB inferno glow to linear intensity (0..1)
    lum = (0.299 * tile_rgb[..., 0] + 0.587 * tile_rgb[..., 1] + 0.114 * tile_rgb[..., 2]) / 255.0
    # Trim silent outer black border if present
    rows_on = np.where(lum.max(axis=1) > 0.08)[0]
    cols_on = np.where(lum.max(axis=0) > 0.08)[0]
    if len(rows_on) > 10 and len(cols_on) > 10:
        lum = lum[rows_on[0]:rows_on[-1] + 1, cols_on[0]:cols_on[-1] + 1]

    n_fft = 1024
    hop = 256
    n_frames = max(16, int((duration_sec * sr - n_fft) / hop))
    n_bins = n_fft // 2 + 1

    # Flip vertical axis (top of image = high freq, bottom = low freq) & map to 110Hz..6800Hz
    lum_flip = np.flipud(lum)
    pil_lum = Image.fromarray(np.clip(lum_flip * 255, 0, 255).astype(np.uint8), 'L')
    freqs = np.linspace(0, sr / 2, n_bins)
    lo_f, hi_f = 120.0, 6800.0
    bin_mask = (freqs >= lo_f) & (freqs <= hi_f)
    active_bins = int(np.sum(bin_mask))

    resized = np.array(pil_lum.resize((n_frames, active_bins), Image.Resampling.BILINEAR), dtype=np.float64) / 255.0
    mag = np.zeros((n_bins, n_frames), dtype=np.float64)
    # Emphasize strong peaks while suppressing black background floor
    active_mag = np.maximum(0.0, resized - 0.10) ** 1.7
    mag[bin_mask, :] = active_mag * 28.0

    y = griffin_lim(mag, n_fft=n_fft, hop=hop, n_iter=36)
    # Smooth 8ms fade in, 40ms fade out to eliminate clicks
    fade_in = min(len(y) // 4, int(0.008 * sr))
    fade_out = min(len(y) // 3, int(0.045 * sr))
    if fade_in > 1:
        y[:fade_in] *= np.linspace(0, 1, fade_in)
    if fade_out > 1:
        y[-fade_out:] *= np.linspace(1, 0, fade_out)

    peak = np.max(np.abs(y)) or 1.0
    y = (y / peak) * 0.72  # -2.8 dBFS ceiling, zero clipping
    pcm = np.clip(y * 32767.0, -32767, 32767).astype('<i2')

    out_wav.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(out_wav), 'wb') as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        wf.writeframes(pcm.tobytes())

    out_ogg = out_wav.with_suffix('.ogg')
    subprocess.run(
        ['ffmpeg', '-y', '-loglevel', 'error', '-i', str(out_wav), '-c:a', 'libvorbis', '-q:a', '5', str(out_ogg)],
        check=True,
    )


def main():
    img = np.array(Image.open(RAW_SPECTRO).convert('RGB'))
    h, w = img.shape[:2]
    mh, mw = h // 2, w // 2
    tiles = {
        'stage_open': (img[0:mh, 0:mw], 0.55),
        'bridge_locked': (img[0:mh, mw:w], 0.70),
        'bridge_fail': (img[mh:h, 0:mw], 0.50),
        'beacon_lit': (img[mh:h, mw:w], 1.10),
    }
    for stem, (tile, dur) in tiles.items():
        out_wav = OUT_AUDIO / f'{stem}.wav'
        spectrogram_tile_to_wav(tile, out_wav, duration_sec=dur)
        print(f'Synthesized spectrogram SFX -> {stem}.wav / .ogg ({dur}s)')

    sfx_manifest = {
        'formats': ['ogg', 'wav'],
        'sounds': {
            'stage.open': {'files': ['stage_open'], 'gain': 0.75, 'pitchJitter': 0.03},
            'bridge.ok': {'files': ['stage_open'], 'gain': 0.85, 'pitchJitter': 0.02},
            'bridge.locked': {'files': ['bridge_locked'], 'gain': 0.90, 'pitchJitter': 0.02},
            'bridge.fail': {'files': ['bridge_fail'], 'gain': 0.85, 'pitchJitter': 0.03},
            'beacon.lit': {'files': ['beacon_lit'], 'gain': 0.95, 'pitchJitter': 0.0},
        },
    }
    (OUT_AUDIO / 'sfx.json').write_text(json.dumps(sfx_manifest, indent=2), encoding='utf-8')


if __name__ == '__main__':
    main()
