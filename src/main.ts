import { Game } from './game/game';

declare global {
  interface Window {
    __game?: unknown;
  }
}

async function main() {
  const canvas = document.getElementById('game') as HTMLCanvasElement;
  const hudRoot = document.getElementById('hud') as HTMLElement;
  const q = new URLSearchParams(window.location.search);
  const soundDisabled = q.get('sound') === '0';

  window.__game = { ready: false };
  try {
    const game = new Game(canvas, hudRoot, soundDisabled);
    await game.init();
    window.__game = game.hooks();
    canvas.focus({ preventScroll: true });
  } catch (err) {
    console.error(err);
    hudRoot.innerHTML = '<main style="pointer-events:auto;max-width:520px;margin:15vh auto;padding:24px;color:#f2efda;background:#14272f;font:16px/1.8 Tahoma" dir="rtl"><h1>بازی آماده نشد</h1><p>مرورگر باید از WebGL2 پشتیبانی کند. شتاب‌دهی گرافیکی را بررسی کن و دوباره تلاش کن.</p><button id="retry-game" style="padding:12px 20px;cursor:pointer">تلاش دوباره</button></main>';
    document.getElementById('retry-game')?.addEventListener('click', () => location.reload());
    window.__game = { ready: false, error: err instanceof Error ? err.stack ?? err.message : String(err) };
  }
}

void main();
