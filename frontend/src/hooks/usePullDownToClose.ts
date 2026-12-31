import { useEffect, useEffectEvent, useRef } from 'react';

interface UsePullDownToCloseOptions {
  enabled?: boolean;
  threshold?: number;
  panelElement: HTMLDivElement | null;
  onDragStart?: () => void;
  onDragMove: (offsetY: number) => void;
  onDragCancel: (offsetY: number, velocityPxPerSec: number) => void;
  onDragDismiss: (offsetY: number, velocityPxPerSec: number) => void;
}

type DragPhase = 'idle' | 'pending' | 'dragging' | 'ignored';

interface TouchSample {
  y: number;
  t: number;
}

const DRAG_ACTIVATION_DISTANCE = 6;
const VELOCITY_WINDOW_MS = 100;
const FLICK_MIN_DISTANCE = 28;
const FLICK_MIN_VELOCITY = 480; // px/s
const CANCEL_UPWARD_VELOCITY = -120; // px/s
const NO_PULL_CLOSE_SELECTOR =
  '[data-no-pull-close="true"], [aria-roledescription="sortable"], input[type="range"], [role="slider"]';

function isScrollableElement(el: HTMLElement): boolean {
  const style = window.getComputedStyle(el);
  const canScrollY = style.overflowY === 'auto' || style.overflowY === 'scroll';
  return canScrollY && el.scrollHeight > el.clientHeight + 1;
}

function collectScrollableAncestors(
  target: EventTarget | null,
  boundary: HTMLDivElement | null
): HTMLElement[] {
  if (!(target instanceof HTMLElement)) return [];

  const ancestors: HTMLElement[] = [];
  let node: HTMLElement | null = target;
  while (node && node !== boundary) {
    if (isScrollableElement(node)) {
      ancestors.push(node);
    }
    node = node.parentElement;
  }
  return ancestors;
}

function areAllAtTop(elements: HTMLElement[]): boolean {
  for (let i = 0; i < elements.length; i += 1) {
    if (elements[i].scrollTop > 1) return false;
  }
  return true;
}

function computeReleaseVelocity(samples: TouchSample[], now: number): number {
  if (samples.length < 2) return 0;

  const latest = samples[samples.length - 1];
  // If finger paused at rest before lifting, velocity is 0
  if (now - latest.t > 90) return 0;

  let reference = samples[0];
  for (let i = samples.length - 2; i >= 0; i -= 1) {
    reference = samples[i];
    if (latest.t - reference.t >= 32) {
      break;
    }
  }

  const dt = latest.t - reference.t;
  if (dt < 8) return 0;

  return ((latest.y - reference.y) / dt) * 1000;
}

export function usePullDownToClose({
  enabled = true,
  threshold = 88,
  panelElement,
  onDragStart,
  onDragMove,
  onDragCancel,
  onDragDismiss,
}: UsePullDownToCloseOptions) {
  const phaseRef = useRef<DragPhase>('idle');
  const startXRef = useRef(0);
  const startYRef = useRef(0);
  const currentOffsetYRef = useRef(0);
  const scrollableAncestorsRef = useRef<HTMLElement[]>([]);
  const samplesRef = useRef<TouchSample[]>([]);

  const handleDragStart = useEffectEvent(() => {
    onDragStart?.();
  });
  const handleDragMove = useEffectEvent((offsetY: number) => {
    onDragMove(offsetY);
  });
  const handleDragCancel = useEffectEvent((offsetY: number, velocity: number) => {
    onDragCancel(offsetY, velocity);
  });
  const handleDragDismiss = useEffectEvent((offsetY: number, velocity: number) => {
    onDragDismiss(offsetY, velocity);
  });

  useEffect(() => {
    if (!enabled || !panelElement) return;

    const resetGestureState = () => {
      phaseRef.current = 'idle';
      currentOffsetYRef.current = 0;
      scrollableAncestorsRef.current = [];
      samplesRef.current = [];
    };

    const onTouchStart = (event: TouchEvent) => {
      if (event.touches.length !== 1) {
        if (phaseRef.current === 'dragging') {
          const offsetY = currentOffsetYRef.current;
          resetGestureState();
          handleDragCancel(offsetY, 0);
        } else {
          phaseRef.current = 'ignored';
        }
        return;
      }

      if (event.target instanceof Element && event.target.closest(NO_PULL_CLOSE_SELECTOR)) {
        phaseRef.current = 'ignored';
        return;
      }

      const scrollableAncestors = collectScrollableAncestors(event.target, panelElement);
      if (!areAllAtTop(scrollableAncestors)) {
        phaseRef.current = 'ignored';
        return;
      }

      const touch = event.touches[0];
      const now = performance.now();
      startXRef.current = touch.clientX;
      startYRef.current = touch.clientY;
      currentOffsetYRef.current = 0;
      scrollableAncestorsRef.current = scrollableAncestors;
      samplesRef.current = [{ y: touch.clientY, t: now }];
      phaseRef.current = 'pending';
    };

    const onTouchMove = (event: TouchEvent) => {
      const phase = phaseRef.current;
      if (phase === 'idle' || phase === 'ignored') return;

      if (event.touches.length !== 1) {
        if (phase === 'dragging') {
          const offsetY = currentOffsetYRef.current;
          resetGestureState();
          handleDragCancel(offsetY, 0);
        } else {
          phaseRef.current = 'ignored';
        }
        return;
      }

      const touch = event.touches[0];
      const rawDeltaX = touch.clientX - startXRef.current;
      const rawDeltaY = touch.clientY - startYRef.current;
      const now = performance.now();

      if (phase === 'pending') {
        if (Math.hypot(rawDeltaX, rawDeltaY) < DRAG_ACTIVATION_DISTANCE) {
          return;
        }

        if (
          rawDeltaY > 0 &&
          rawDeltaY > Math.abs(rawDeltaX) * 1.15 &&
          areAllAtTop(scrollableAncestorsRef.current)
        ) {
          phaseRef.current = 'dragging';
          handleDragStart();
        } else {
          phaseRef.current = 'ignored';
          return;
        }
      }

      if (event.cancelable) {
        event.preventDefault();
      }

      const offsetY = Math.max(0, rawDeltaY - DRAG_ACTIVATION_DISTANCE);
      currentOffsetYRef.current = offsetY;

      const samples = samplesRef.current;
      samples.push({ y: touch.clientY, t: now });
      while (samples.length > 2 && now - samples[0].t > VELOCITY_WINDOW_MS) {
        samples.shift();
      }

      handleDragMove(offsetY);
    };

    const onTouchEnd = () => {
      if (phaseRef.current !== 'dragging') {
        resetGestureState();
        return;
      }

      const now = performance.now();
      const offsetY = currentOffsetYRef.current;
      const velocity = computeReleaseVelocity(samplesRef.current, now);
      const panelHeight = Math.max(panelElement.offsetHeight, 260);
      const effectiveThreshold = Math.min(threshold, Math.round(panelHeight * 0.28));

      const shouldClose =
        (offsetY >= effectiveThreshold && velocity >= CANCEL_UPWARD_VELOCITY) ||
        (offsetY >= FLICK_MIN_DISTANCE && velocity >= FLICK_MIN_VELOCITY);

      resetGestureState();

      if (shouldClose) {
        handleDragDismiss(offsetY, Math.max(0, velocity));
      } else {
        handleDragCancel(offsetY, velocity);
      }
    };

    const onTouchCancel = () => {
      if (phaseRef.current !== 'dragging') {
        resetGestureState();
        return;
      }

      const offsetY = currentOffsetYRef.current;
      resetGestureState();
      handleDragCancel(offsetY, 0);
    };

    panelElement.addEventListener('touchstart', onTouchStart, { passive: true });
    panelElement.addEventListener('touchmove', onTouchMove, { passive: false });
    panelElement.addEventListener('touchend', onTouchEnd, { passive: true });
    panelElement.addEventListener('touchcancel', onTouchCancel, { passive: true });

    return () => {
      panelElement.removeEventListener('touchstart', onTouchStart);
      panelElement.removeEventListener('touchmove', onTouchMove);
      panelElement.removeEventListener('touchend', onTouchEnd);
      panelElement.removeEventListener('touchcancel', onTouchCancel);
      resetGestureState();
    };
  }, [enabled, panelElement, threshold]);
}
