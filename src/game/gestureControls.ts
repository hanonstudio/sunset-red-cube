export interface GestureControlsOptions {
  canvas: HTMLCanvasElement;
  onMove: (moveX: number, moveY: number) => void;
  onCameraLook: (deltaX: number, deltaY: number) => void;
  onJump: () => void;
  onTapWorld: (clientX: number, clientY: number) => boolean | void;
  isEnabled?: () => boolean;
}

export interface GestureControlsHandle {
  reset: () => void;
  destroy: () => void;
}

/**
 * Sets up multi-touch gesture controls on touch-capable devices:
 * - Left screen half: floating virtual thumbstick driving normalized (moveX, moveY)
 * - Right screen half: drag to orbit camera; quick tap raycasts world interaction or jumps
 */
export function setupGestureControls({
  canvas,
  onMove,
  onCameraLook,
  onJump,
  onTapWorld,
  isEnabled,
}: GestureControlsOptions): GestureControlsHandle {
  const isTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
  if (!isTouch) {
    return {
      reset: () => {},
      destroy: () => {},
    };
  }

  const prevTouchAction = canvas.style.touchAction;
  canvas.style.touchAction = 'none';

  const ringRadius = 48;
  const maxStickRadius = 42;

  const stickOuter = document.createElement('div');
  stickOuter.className =
    'fixed left-0 top-0 z-20 pointer-events-none hidden w-24 h-24 rounded-full border-2 border-[#3a495e]/60 bg-[#f7eedc]/30 items-center justify-center shadow-md';
  stickOuter.setAttribute('aria-hidden', 'true');

  const stickKnob = document.createElement('div');
  stickKnob.className =
    'w-10 h-10 rounded-full border-2 border-[#3a495e]/80 bg-[#fffaf0]/75 shadow-sm';
  stickOuter.appendChild(stickKnob);
  document.body.appendChild(stickOuter);

  let leftTouchId: number | null = null;
  let stickOriginX = 0;
  let stickOriginY = 0;

  let rightTouchId: number | null = null;
  let rightStartX = 0;
  let rightStartY = 0;
  let rightStartTime = 0;
  let rightLastX = 0;
  let rightLastY = 0;
  let rightMoved = false;

  const hideStick = (): void => {
    stickOuter.classList.add('hidden');
    stickOuter.classList.remove('flex');
    stickKnob.style.transform = 'translate3d(0px, 0px, 0px)';
  };

  const reset = (): void => {
    if (leftTouchId !== null) {
      leftTouchId = null;
      hideStick();
      onMove(0, 0);
    }
    rightTouchId = null;
    rightMoved = false;
  };

  const handleTouchStart = (e: TouchEvent): void => {
    if (isEnabled && !isEnabled()) return;
    if (e.target !== canvas) return;

    const halfWidth = window.innerWidth * 0.5;
    let handledAny = false;

    for (let i = 0; i < e.changedTouches.length; i++) {
      const touch = e.changedTouches[i];
      if (touch.clientX < halfWidth) {
        if (leftTouchId === null) {
          leftTouchId = touch.identifier;
          stickOriginX = touch.clientX;
          stickOriginY = touch.clientY;
          stickOuter.style.transform = `translate3d(${stickOriginX - ringRadius}px, ${stickOriginY - ringRadius}px, 0px)`;
          stickKnob.style.transform = 'translate3d(0px, 0px, 0px)';
          stickOuter.classList.remove('hidden');
          stickOuter.classList.add('flex');
          onMove(0, 0);
          handledAny = true;
        }
      } else if (rightTouchId === null) {
        rightTouchId = touch.identifier;
        rightStartX = touch.clientX;
        rightStartY = touch.clientY;
        rightLastX = touch.clientX;
        rightLastY = touch.clientY;
        rightStartTime = performance.now();
        rightMoved = false;
        handledAny = true;
      }
    }

    if (handledAny) {
      e.preventDefault();
    }
  };

  const handleTouchMove = (e: TouchEvent): void => {
    if (isEnabled && !isEnabled()) {
      reset();
      return;
    }

    let handledAny = false;

    for (let i = 0; i < e.changedTouches.length; i++) {
      const touch = e.changedTouches[i];
      if (touch.identifier === leftTouchId) {
        const dx = touch.clientX - stickOriginX;
        const dy = touch.clientY - stickOriginY;
        const dist = Math.hypot(dx, dy);
        const clamped = Math.min(dist, maxStickRadius);
        const scale = dist > 0.001 ? clamped / dist : 0;
        const cx = dx * scale;
        const cy = dy * scale;
        stickKnob.style.transform = `translate3d(${cx}px, ${cy}px, 0px)`;
        onMove(cx / maxStickRadius, cy / maxStickRadius);
        handledAny = true;
      } else if (touch.identifier === rightTouchId) {
        const totalDist = Math.hypot(touch.clientX - rightStartX, touch.clientY - rightStartY);
        if (totalDist > 10) {
          rightMoved = true;
        }
        const deltaX = touch.clientX - rightLastX;
        const deltaY = touch.clientY - rightLastY;
        rightLastX = touch.clientX;
        rightLastY = touch.clientY;
        onCameraLook(deltaX, deltaY);
        handledAny = true;
      }
    }

    if (handledAny) {
      e.preventDefault();
    }
  };

  const handleTouchEndOrCancel = (e: TouchEvent): void => {
    let handledAny = false;

    for (let i = 0; i < e.changedTouches.length; i++) {
      const touch = e.changedTouches[i];
      if (touch.identifier === leftTouchId) {
        leftTouchId = null;
        hideStick();
        onMove(0, 0);
        handledAny = true;
      } else if (touch.identifier === rightTouchId) {
        const isTap =
          e.type === 'touchend' &&
          !rightMoved &&
          performance.now() - rightStartTime < 240;
        rightTouchId = null;
        rightMoved = false;
        handledAny = true;

        if (isTap && (!isEnabled || isEnabled())) {
          const hitInteractive = onTapWorld(touch.clientX, touch.clientY);
          if (!hitInteractive) {
            onJump();
          }
        }
      }
    }

    if (handledAny) {
      e.preventDefault();
    }
  };

  canvas.addEventListener('touchstart', handleTouchStart, { passive: false });
  canvas.addEventListener('touchmove', handleTouchMove, { passive: false });
  canvas.addEventListener('touchend', handleTouchEndOrCancel, { passive: false });
  canvas.addEventListener('touchcancel', handleTouchEndOrCancel, { passive: false });

  return {
    reset,
    destroy: () => {
      reset();
      canvas.removeEventListener('touchstart', handleTouchStart);
      canvas.removeEventListener('touchmove', handleTouchMove);
      canvas.removeEventListener('touchend', handleTouchEndOrCancel);
      canvas.removeEventListener('touchcancel', handleTouchEndOrCancel);
      canvas.style.touchAction = prevTouchAction;
      if (stickOuter.parentNode) {
        stickOuter.parentNode.removeChild(stickOuter);
      }
    },
  };
}
