import type { InputState } from '../types';

export interface JoystickVisualState {
  active: boolean;
  originX: number;
  originY: number;
  knobX: number;
  knobY: number;
  normX: number;
  normY: number;
}

export interface ControlsCallbacks {
  onPauseToggle?: () => void;
  onMuteToggle?: () => void;
  onFirstInteraction?: () => void;
}

const JOY_DEADZONE_PX = 6;
const JOY_MAX_RADIUS_PX = 52;

export class GameControls {
  private readonly surface: HTMLElement;
  private readonly callbacks: ControlsCallbacks;
  private readonly keysDown = new Set<string>();

  private slideButtonEl: HTMLElement | null = null;
  private slidePointerId: number | null = null;
  private slideButtonHeld = false;
  private mouseSlideHeld = false;
  private slideEdgeQueued = false;

  private joyPointerId: number | null = null;
  private joyOriginX = 0;
  private joyOriginY = 0;
  private joyKnobX = 0;
  private joyKnobY = 0;
  private joyNormX = 0;
  private joyNormY = 0;

  private readonly boundKeyDown: (e: KeyboardEvent) => void;
  private readonly boundKeyUp: (e: KeyboardEvent) => void;
  private readonly boundWindowBlur: () => void;
  private readonly boundSurfacePointerDown: (e: PointerEvent) => void;
  private readonly boundSurfacePointerMove: (e: PointerEvent) => void;
  private readonly boundSurfacePointerUp: (e: PointerEvent) => void;
  private readonly boundSlidePointerDown: (e: PointerEvent) => void;
  private readonly boundSlidePointerUp: (e: PointerEvent) => void;

  private disposed = false;

  constructor(surface: HTMLElement, callbacks: ControlsCallbacks = {}) {
    this.surface = surface;
    this.callbacks = callbacks;

    this.boundKeyDown = this.handleKeyDown.bind(this);
    this.boundKeyUp = this.handleKeyUp.bind(this);
    this.boundWindowBlur = this.handleWindowBlur.bind(this);
    this.boundSurfacePointerDown = this.handleSurfacePointerDown.bind(this);
    this.boundSurfacePointerMove = this.handleSurfacePointerMove.bind(this);
    this.boundSurfacePointerUp = this.handleSurfacePointerUp.bind(this);
    this.boundSlidePointerDown = this.handleSlidePointerDown.bind(this);
    this.boundSlidePointerUp = this.handleSlidePointerUp.bind(this);

    window.addEventListener('keydown', this.boundKeyDown, { passive: false });
    window.addEventListener('keyup', this.boundKeyUp);
    window.addEventListener('blur', this.boundWindowBlur);

    this.surface.addEventListener('pointerdown', this.boundSurfacePointerDown);
    this.surface.addEventListener('pointermove', this.boundSurfacePointerMove);
    this.surface.addEventListener('pointerup', this.boundSurfacePointerUp);
    this.surface.addEventListener('pointercancel', this.boundSurfacePointerUp);
  }

  public bindSlideButton(el: HTMLElement | null): void {
    if (this.slideButtonEl === el) return;
    if (this.slideButtonEl) {
      this.slideButtonEl.removeEventListener('pointerdown', this.boundSlidePointerDown);
      this.slideButtonEl.removeEventListener('pointerup', this.boundSlidePointerUp);
      this.slideButtonEl.removeEventListener('pointercancel', this.boundSlidePointerUp);
      this.slideButtonEl.removeEventListener('lostpointercapture', this.boundSlidePointerUp);
    }
    this.slideButtonEl = el;
    this.slidePointerId = null;
    this.slideButtonHeld = false;
    if (this.slideButtonEl) {
      this.slideButtonEl.addEventListener('pointerdown', this.boundSlidePointerDown);
      this.slideButtonEl.addEventListener('pointerup', this.boundSlidePointerUp);
      this.slideButtonEl.addEventListener('pointercancel', this.boundSlidePointerUp);
      this.slideButtonEl.addEventListener('lostpointercapture', this.boundSlidePointerUp);
    }
  }

  public queueSlide(): void {
    this.slideEdgeQueued = true;
  }

  public sample(): InputState {
    let kbX = 0;
    let kbZ = 0;

    if (this.keysDown.has('KeyA') || this.keysDown.has('ArrowLeft')) kbX -= 1;
    if (this.keysDown.has('KeyD') || this.keysDown.has('ArrowRight')) kbX += 1;
    if (this.keysDown.has('KeyW') || this.keysDown.has('ArrowUp')) kbZ -= 1;
    if (this.keysDown.has('KeyS') || this.keysDown.has('ArrowDown')) kbZ += 1;

    if (kbX !== 0 && kbZ !== 0) {
      const inv = 1 / Math.SQRT2;
      kbX *= inv;
      kbZ *= inv;
    }

    const useJoy = this.joyPointerId !== null && (this.joyNormX !== 0 || this.joyNormY !== 0);
    const moveX = useJoy ? this.joyNormX : kbX;
    const moveZ = useJoy ? this.joyNormY : kbZ;

    const kbSlideHeld =
      this.keysDown.has('Space') ||
      this.keysDown.has('ShiftLeft') ||
      this.keysDown.has('ShiftRight') ||
      this.keysDown.has('Enter');

    const slideHeld = kbSlideHeld || this.slideButtonHeld || this.mouseSlideHeld;
    const slidePressed = this.slideEdgeQueued;
    this.slideEdgeQueued = false;

    return {
      moveX,
      moveZ,
      slidePressed,
      slideHeld,
    };
  }

  public getJoystickVisual(): JoystickVisualState {
    return {
      active: this.joyPointerId !== null,
      originX: this.joyOriginX,
      originY: this.joyOriginY,
      knobX: this.joyKnobX,
      knobY: this.joyKnobY,
      normX: this.joyNormX,
      normY: this.joyNormY,
    };
  }

  public reset(): void {
    this.keysDown.clear();
    this.slidePointerId = null;
    this.slideButtonHeld = false;
    this.mouseSlideHeld = false;
    this.slideEdgeQueued = false;
    this.joyPointerId = null;
    this.joyNormX = 0;
    this.joyNormY = 0;
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.bindSlideButton(null);
    window.removeEventListener('keydown', this.boundKeyDown);
    window.removeEventListener('keyup', this.boundKeyUp);
    window.removeEventListener('blur', this.boundWindowBlur);
    this.surface.removeEventListener('pointerdown', this.boundSurfacePointerDown);
    this.surface.removeEventListener('pointermove', this.boundSurfacePointerMove);
    this.surface.removeEventListener('pointerup', this.boundSurfacePointerUp);
    this.surface.removeEventListener('pointercancel', this.boundSurfacePointerUp);
    this.reset();
  }

  private handleKeyDown(e: KeyboardEvent): void {
    this.callbacks.onFirstInteraction?.();

    const code = e.code;
    if (
      code === 'Space' ||
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight'
    ) {
      e.preventDefault();
    }

    if (!e.repeat) {
      if (code === 'KeyP' || code === 'Escape') {
        this.callbacks.onPauseToggle?.();
        return;
      }
      if (code === 'KeyM') {
        this.callbacks.onMuteToggle?.();
        return;
      }
      if (code === 'Space' || code === 'ShiftLeft' || code === 'ShiftRight' || code === 'Enter') {
        this.slideEdgeQueued = true;
      }
    }

    this.keysDown.add(code);
  }

  private handleKeyUp(e: KeyboardEvent): void {
    this.keysDown.delete(e.code);
  }

  private handleWindowBlur(): void {
    this.reset();
  }

  private isInteractiveUiTarget(target: EventTarget | null): boolean {
    if (!(target instanceof Element)) return false;
    return Boolean(
      target.closest('button, a, input, select, textarea, [data-no-joystick], .sf-overlay-interactive'),
    );
  }

  private handleSurfacePointerDown(e: PointerEvent): void {
    this.callbacks.onFirstInteraction?.();

    if (this.isInteractiveUiTarget(e.target)) {
      return;
    }

    // Desktop left-click on arena triggers slide
    if (e.pointerType === 'mouse') {
      if (e.button === 0) {
        this.mouseSlideHeld = true;
        this.slideEdgeQueued = true;
      }
      return;
    }

    // Touch / Pen: floating follow-thumb joystick on left 68% of viewport
    const rect = this.surface.getBoundingClientRect();
    const localX = e.clientX - rect.left;
    const localY = e.clientY - rect.top;

    if (this.joyPointerId === null && localX <= rect.width * 0.68) {
      this.joyPointerId = e.pointerId;
      this.joyOriginX = localX;
      this.joyOriginY = localY;
      this.joyKnobX = localX;
      this.joyKnobY = localY;
      this.joyNormX = 0;
      this.joyNormY = 0;
      try {
        this.surface.setPointerCapture(e.pointerId);
      } catch {
        // Ignore synthetic event capture errors
      }
    }
  }

  private handleSurfacePointerMove(e: PointerEvent): void {
    if (e.pointerId !== this.joyPointerId) return;

    const rect = this.surface.getBoundingClientRect();
    const localX = e.clientX - rect.left;
    const localY = e.clientY - rect.top;

    let dx = localX - this.joyOriginX;
    let dy = localY - this.joyOriginY;
    let dist = Math.hypot(dx, dy);

    // Follow-thumb: smoothly drag origin if thumb exceeds max radius
    if (dist > JOY_MAX_RADIUS_PX) {
      const pull = dist - JOY_MAX_RADIUS_PX;
      const nx = dx / dist;
      const ny = dy / dist;
      this.joyOriginX += nx * pull;
      this.joyOriginY += ny * pull;
      // Keep origin inside surface bounds
      this.joyOriginX = Math.max(24, Math.min(rect.width - 24, this.joyOriginX));
      this.joyOriginY = Math.max(24, Math.min(rect.height - 24, this.joyOriginY));
      dx = localX - this.joyOriginX;
      dy = localY - this.joyOriginY;
      dist = Math.hypot(dx, dy);
    }

    if (dist < JOY_DEADZONE_PX) {
      this.joyKnobX = localX;
      this.joyKnobY = localY;
      this.joyNormX = 0;
      this.joyNormY = 0;
    } else {
      const clampedDist = Math.min(dist, JOY_MAX_RADIUS_PX);
      const nx = dx / dist;
      const ny = dy / dist;
      this.joyKnobX = this.joyOriginX + nx * clampedDist;
      this.joyKnobY = this.joyOriginY + ny * clampedDist;
      const mag = Math.min(1, (dist - JOY_DEADZONE_PX) / (JOY_MAX_RADIUS_PX - JOY_DEADZONE_PX));
      this.joyNormX = nx * mag;
      this.joyNormY = ny * mag;
    }
  }

  private handleSurfacePointerUp(e: PointerEvent): void {
    if (e.pointerType === 'mouse') {
      this.mouseSlideHeld = false;
    }
    if (e.pointerId === this.joyPointerId) {
      try {
        if (this.surface.hasPointerCapture(e.pointerId)) {
          this.surface.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore
      }
      this.joyPointerId = null;
      this.joyNormX = 0;
      this.joyNormY = 0;
    }
  }

  private handleSlidePointerDown(e: PointerEvent): void {
    e.stopPropagation();
    e.preventDefault();
    this.callbacks.onFirstInteraction?.();

    this.slidePointerId = e.pointerId;
    this.slideButtonHeld = true;
    this.slideEdgeQueued = true;

    if (this.slideButtonEl) {
      try {
        this.slideButtonEl.setPointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
    }
  }

  private handleSlidePointerUp(e: PointerEvent): void {
    if (this.slidePointerId !== null && e.pointerId !== this.slidePointerId) return;
    if (this.slideButtonEl && this.slidePointerId !== null) {
      try {
        if (this.slideButtonEl.hasPointerCapture(this.slidePointerId)) {
          this.slideButtonEl.releasePointerCapture(this.slidePointerId);
        }
      } catch {
        // Ignore
      }
    }
    this.slidePointerId = null;
    this.slideButtonHeld = false;
  }
}
