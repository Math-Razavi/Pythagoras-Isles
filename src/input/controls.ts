import type { Ability } from '../sim/types';

export interface InputCallbacks {
  onFirstInput: () => void;
  onMoveAxis: (ax: number, ay: number) => void;
  onClickWorld: (cssX: number, cssY: number) => void;
  onAbility: (ability: Ability) => void;
  onInteract: () => void;
  onTogglePause: () => void;
  onToggleJournal: () => void;
  onToggleLang: () => void;
  onZoomDelta: (delta: number) => void;
}

export class ControlHost {
  private keys = new Set<string>();
  private canvas: HTMLCanvasElement;
  private cb: InputCallbacks;
  private abort = new AbortController();

  constructor(canvas: HTMLCanvasElement, cb: InputCallbacks) {
    this.canvas = canvas; this.cb = cb;
    const signal = this.abort.signal;
    window.addEventListener('keydown', e => {
      const target = e.target as HTMLElement | null;
      if (e.key === 'Escape') { e.preventDefault(); cb.onTogglePause(); return; }
      if (target?.closest('input,textarea,select,button,a,[contenteditable=true],[role=dialog]')) return;
      cb.onFirstInput();
      const key = e.key.toLowerCase();
      if ([' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(key)) e.preventDefault();
      if (!e.repeat) {
        if (key === 'q' || key === ' ') { cb.onAbility('pulse'); return; }
        if (key === 'shift') { cb.onAbility('dash'); return; }
        if (key === 'r') { cb.onAbility('special'); return; }
        if (key === 'e' || key === 'enter') { cb.onInteract(); return; }
        if (key === 'm' || key === 'tab') { e.preventDefault(); cb.onToggleJournal(); return; }
        if (key === 'l') { cb.onToggleLang(); return; }
      }
      this.keys.add(key); this.emitAxis();
    }, { signal });
    window.addEventListener('keyup', e => { this.keys.delete(e.key.toLowerCase()); this.emitAxis(); }, { signal });
    window.addEventListener('blur', () => this.clear(), { signal });
    canvas.addEventListener('pointerdown', e => {
      cb.onFirstInput(); canvas.focus({ preventScroll: true });
      if (e.button !== 0 && e.button !== 2) return;
      const rect = canvas.getBoundingClientRect();
      cb.onClickWorld(e.clientX - rect.left, e.clientY - rect.top);
    }, { signal });
    canvas.addEventListener('wheel', e => { e.preventDefault(); cb.onZoomDelta(e.deltaY > 0 ? 24 : -24); }, { passive: false, signal });
    canvas.addEventListener('contextmenu', e => e.preventDefault(), { signal });
  }

  clear(): void { this.keys.clear(); this.cb.onMoveAxis(0, 0); }

  private emitAxis(): void {
    const x = Number(this.keys.has('d') || this.keys.has('arrowright')) - Number(this.keys.has('a') || this.keys.has('arrowleft'));
    const y = Number(this.keys.has('s') || this.keys.has('arrowdown')) - Number(this.keys.has('w') || this.keys.has('arrowup'));
    this.cb.onMoveAxis(x, y);
  }

  dispose(): void { this.abort.abort(); this.clear(); void this.canvas; }
}
