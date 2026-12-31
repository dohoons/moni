import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { CSSProperties, HTMLAttributes, ReactNode, Ref } from 'react';
import { createPortal } from 'react-dom';
import {
  animate,
  motion,
  useMotionValue,
  useReducedMotion,
  type AnimationPlaybackControlsWithThen,
} from 'motion/react';
import { RemoveScroll } from 'react-remove-scroll';
import { useModalViewportAdjustment } from '../hooks/useModalViewportAdjustment';
import { usePullDownToClose } from '../hooks/usePullDownToClose';

const modalStack: symbol[] = [];

const pushModal = (id: symbol) => {
  const existingIndex = modalStack.indexOf(id);
  if (existingIndex >= 0) {
    modalStack.splice(existingIndex, 1);
  }
  modalStack.push(id);
};

const removeModal = (id: symbol) => {
  const index = modalStack.indexOf(id);
  if (index >= 0) {
    modalStack.splice(index, 1);
  }
};

const isTopModal = (id: symbol) => modalStack[modalStack.length - 1] === id;

const SHEET_BREAKPOINT_QUERY = '(max-width: 639.98px)';
const EASE_SHEET_DISMISS: [number, number, number, number] = [0.32, 0.72, 0, 1];
const EASE_DRAG_DISMISS: [number, number, number, number] = [0.25, 0.85, 0.35, 1];
const EASE_SMOOTH_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1];
const SHEET_OPEN_SPRING = {
  type: 'spring' as const,
  stiffness: 420,
  damping: 40,
  mass: 0.82,
};
const SHEET_CANCEL_SPRING = {
  type: 'spring' as const,
  stiffness: 460,
  damping: 40,
  mass: 0.78,
};

const getIsBottomSheetLayout = () =>
  typeof window !== 'undefined' ? window.matchMedia(SHEET_BREAKPOINT_QUERY).matches : false;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

function assignRef<T>(ref: Ref<T> | undefined, value: T) {
  if (!ref) return;
  if (typeof ref === 'function') {
    ref(value);
    return;
  }
  ref.current = value;
}

interface ModalShellContextValue {
  keyboardOpen: boolean;
}

const ModalShellContext = createContext<ModalShellContextValue>({ keyboardOpen: false });

interface ModalShellProps {
  open: boolean;
  onBackdropClick: () => void;
  onAfterClose?: () => void;
  closeOnEsc?: boolean;
  onEsc?: () => void;
  overlayClassName?: string;
  panelClassName?: string;
  children: ReactNode;
  panelRef?: Ref<HTMLDivElement | null>;
  panelStyle?: CSSProperties;
  overlayStyle?: CSSProperties;
  panelProps?: HTMLAttributes<HTMLDivElement>;
  allowPinchZoom?: boolean;
  adjustForViewport?: boolean;
  viewportBottomGap?: number;
  variant?: 'custom' | 'sheet';
  sheetZIndexClassName?: string;
  sheetBackdropClassName?: string;
  sheetPanelMaxWidthClassName?: string;
  sheetPanelMaxHeightClassName?: string;
  pullToClose?: boolean | { enabled?: boolean; threshold?: number };
}

interface ModalSectionProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
}

interface ModalBodyProps extends ModalSectionProps {
  safeAreaBottom?: boolean;
}

interface ModalFooterProps extends ModalSectionProps {
  safeArea?: boolean;
}

const joinClassNames = (...classNames: Array<string | undefined | false>) =>
  classNames.filter(Boolean).join(' ');

function ModalShell({
  open,
  onBackdropClick,
  onAfterClose,
  closeOnEsc = true,
  onEsc,
  overlayClassName,
  panelClassName,
  children,
  panelRef,
  panelStyle,
  overlayStyle,
  panelProps,
  allowPinchZoom = true,
  adjustForViewport = false,
  viewportBottomGap = 12,
  variant = 'custom',
  sheetZIndexClassName = 'z-50',
  sheetBackdropClassName = 'bg-[#191F28]/38 backdrop-blur-[5px]',
  sheetPanelMaxWidthClassName = 'sm:max-w-md',
  sheetPanelMaxHeightClassName = 'max-h-[calc(100dvh-var(--sat,0px)-12px)] sm:max-h-[calc(100dvh-2.5rem)]',
  pullToClose = false,
}: ModalShellProps) {
  const modalIdRef = useRef(Symbol('modal-shell'));
  const prefersReducedMotion = useReducedMotion();

  const [isRendered, setIsRendered] = useState(open);
  if (open && !isRendered) {
    setIsRendered(true);
  }

  const [panelNode, setPanelNode] = useState<HTMLDivElement | null>(null);
  const panelNodeRef = useRef<HTMLDivElement | null>(null);
  const overlayNodeRef = useRef<HTMLDivElement | null>(null);

  const openRef = useRef(open);
  const closingByDragRef = useRef(false);
  const animTokenRef = useRef(0);
  const activeAnimationsRef = useRef<AnimationPlaybackControlsWithThen[]>([]);

  const panelY = useMotionValue(0);
  const panelScale = useMotionValue(1);
  const panelOpacity = useMotionValue(1);
  const backdropOpacity = useMotionValue(0);

  const stopActiveAnimations = useCallback(() => {
    const running = activeAnimationsRef.current;
    if (running.length === 0) return;
    activeAnimationsRef.current = [];
    for (let i = 0; i < running.length; i += 1) {
      running[i].stop();
    }
  }, []);

  const onAfterCloseRef = useRef(onAfterClose);
  useLayoutEffect(() => {
    onAfterCloseRef.current = onAfterClose;
  }, [onAfterClose]);

  const runEscClose = useEffectEvent(() => {
    (onEsc ?? onBackdropClick)();
  });

  const getPanelHeight = useCallback(() => {
    const el = panelNodeRef.current;
    if (el && el.offsetHeight > 0) return el.offsetHeight;
    return typeof window !== 'undefined' ? Math.round(window.innerHeight * 0.55) : 420;
  }, []);

  const playOpenAnimation = useCallback(() => {
    stopActiveAnimations();
    animTokenRef.current += 1;
    closingByDragRef.current = false;

    if (overlayNodeRef.current) {
      overlayNodeRef.current.style.pointerEvents = '';
    }

    if (prefersReducedMotion) {
      panelY.set(0);
      panelScale.set(1);
      panelOpacity.set(0);
      backdropOpacity.set(0);
      activeAnimationsRef.current = [
        animate(backdropOpacity, 1, { duration: 0.12 }),
        animate(panelOpacity, 1, { duration: 0.12 }),
      ];
      return;
    }

    const isBottomSheet = getIsBottomSheetLayout();
    if (isBottomSheet) {
      const startY = Math.max(getPanelHeight(), 260) + 20;
      panelY.set(startY);
      panelScale.set(1);
      panelOpacity.set(1);
      backdropOpacity.set(0);

      activeAnimationsRef.current = [
        animate(backdropOpacity, 1, { duration: 0.24, ease: EASE_SMOOTH_OUT }),
        animate(panelY, 0, SHEET_OPEN_SPRING),
      ];
    } else {
      panelY.set(16);
      panelScale.set(0.96);
      panelOpacity.set(0);
      backdropOpacity.set(0);

      activeAnimationsRef.current = [
        animate(backdropOpacity, 1, { duration: 0.2, ease: EASE_SMOOTH_OUT }),
        animate(panelOpacity, 1, { duration: 0.2, ease: EASE_SMOOTH_OUT }),
        animate(panelY, 0, { duration: 0.22, ease: EASE_SMOOTH_OUT }),
        animate(panelScale, 1, { duration: 0.22, ease: EASE_SMOOTH_OUT }),
      ];
    }
  }, [backdropOpacity, getPanelHeight, panelOpacity, panelScale, panelY, prefersReducedMotion, stopActiveAnimations]);

  const playExitAnimation = useCallback(
    ({
      fromDrag,
      currentY,
      velocity,
    }: {
      fromDrag: boolean;
      currentY: number;
      velocity: number;
    }) => {
      stopActiveAnimations();
      const token = ++animTokenRef.current;

      if (overlayNodeRef.current) {
        overlayNodeRef.current.style.pointerEvents = 'none';
      }

      const controls: AnimationPlaybackControlsWithThen[] = [];

      if (prefersReducedMotion) {
        controls.push(
          animate(backdropOpacity, 0, { duration: 0.12 }),
          animate(panelOpacity, 0, { duration: 0.12 })
        );
      } else {
        const isBottomSheet = getIsBottomSheetLayout();
        if (isBottomSheet) {
          const panelHeight = Math.max(getPanelHeight(), 260);
          const targetY = panelHeight + 24;
          const remaining = Math.max(0, targetY - currentY);

          const duration = fromDrag
            ? velocity > 300
              ? clamp(remaining / Math.max(velocity, 950), 0.13, 0.24)
              : clamp((remaining / panelHeight) * 0.24, 0.15, 0.24)
            : 0.24;

          const ease = fromDrag ? EASE_DRAG_DISMISS : EASE_SHEET_DISMISS;

          panelOpacity.set(1);
          panelScale.set(1);
          controls.push(
            animate(panelY, targetY, { duration, ease }),
            animate(backdropOpacity, 0, {
              duration: Math.max(0.12, duration * 0.92),
              ease: fromDrag ? 'easeOut' : EASE_SHEET_DISMISS,
            })
          );
        } else {
          const duration = 0.18;
          const targetY = fromDrag ? currentY + 56 : currentY + 14;
          controls.push(
            animate(panelY, targetY, { duration, ease: EASE_SHEET_DISMISS }),
            animate(panelScale, 0.97, { duration, ease: EASE_SHEET_DISMISS }),
            animate(panelOpacity, 0, { duration: 0.16, ease: 'easeOut' }),
            animate(backdropOpacity, 0, { duration, ease: 'easeOut' })
          );
        }
      }

      activeAnimationsRef.current = controls;

      void Promise.all(controls.map((control) => control.then(() => undefined))).then(() => {
        if (animTokenRef.current !== token) return;

        // Safety guard: if parent refused to close after drag-dismiss, restore panel cleanly.
        if (fromDrag && openRef.current) {
          closingByDragRef.current = false;
          if (overlayNodeRef.current) {
            overlayNodeRef.current.style.pointerEvents = '';
          }
          playOpenAnimation();
          return;
        }

        closingByDragRef.current = false;
        activeAnimationsRef.current = [];
        setIsRendered(false);
        onAfterCloseRef.current?.();
      });
    },
    [
      backdropOpacity,
      getPanelHeight,
      panelOpacity,
      panelScale,
      panelY,
      playOpenAnimation,
      prefersReducedMotion,
      stopActiveAnimations,
    ]
  );

  useLayoutEffect(() => {
    openRef.current = open;
    if (!isRendered) return;

    if (open) {
      playOpenAnimation();
      return;
    }

    if (closingByDragRef.current) {
      return;
    }

    playExitAnimation({
      fromDrag: false,
      currentY: panelY.get(),
      velocity: 0,
    });
  }, [open, isRendered, panelY, playOpenAnimation, playExitAnimation]);

  useEffect(
    () => () => {
      animTokenRef.current += 1;
      stopActiveAnimations();
    },
    [stopActiveAnimations]
  );

  const pullToCloseOptions = typeof pullToClose === 'boolean' ? { enabled: pullToClose } : pullToClose;
  const pullEnabled = open && (pullToCloseOptions?.enabled ?? false);

  usePullDownToClose({
    enabled: pullEnabled,
    threshold: pullToCloseOptions?.threshold,
    panelElement: panelNode,
    onDragStart: () => {
      stopActiveAnimations();
    },
    onDragMove: (offsetY) => {
      const panelHeight = Math.max(getPanelHeight(), 260);
      const progress = clamp(offsetY / panelHeight, 0, 1);

      panelY.set(offsetY);
      backdropOpacity.set(Math.max(0, 1 - progress * 0.9));

      if (!getIsBottomSheetLayout()) {
        panelOpacity.set(Math.max(0.3, 1 - progress * 0.55));
      } else {
        panelOpacity.set(1);
      }
    },
    onDragCancel: (_offsetY, velocity) => {
      stopActiveAnimations();
      activeAnimationsRef.current = [
        animate(panelY, 0, { ...SHEET_CANCEL_SPRING, velocity }),
        animate(backdropOpacity, 1, { duration: 0.22, ease: EASE_SMOOTH_OUT }),
        animate(panelOpacity, 1, { duration: 0.2, ease: EASE_SMOOTH_OUT }),
      ];
    },
    onDragDismiss: (offsetY, velocity) => {
      closingByDragRef.current = true;
      playExitAnimation({
        fromDrag: true,
        currentY: offsetY,
        velocity,
      });
      onBackdropClick();
    },
  });

  const { style: viewportStyle, keyboardInset } = useModalViewportAdjustment({
    open: isRendered,
    enabled: adjustForViewport,
    bottomGap: viewportBottomGap,
  });

  const contextValue = useMemo(
    () => ({ keyboardOpen: keyboardInset > 0 }),
    [keyboardInset]
  );

  const {
    onClick: panelOnClick,
    className: panelExtraClassName,
    onDrag: _ignoredOnDrag,
    onDragStart: _ignoredOnDragStart,
    onDragEnd: _ignoredOnDragEnd,
    onAnimationStart: _ignoredOnAnimationStart,
    ...restPanelProps
  } = panelProps ?? {};
  void _ignoredOnDrag;
  void _ignoredOnDragStart;
  void _ignoredOnDragEnd;
  void _ignoredOnAnimationStart;

  useEffect(() => {
    if (!open) return;

    const modalId = modalIdRef.current;
    pushModal(modalId);

    return () => {
      removeModal(modalId);
    };
  }, [open]);

  useEffect(() => {
    if (!open || !closeOnEsc) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (event.defaultPrevented) return;
      if (!isTopModal(modalIdRef.current)) return;

      event.preventDefault();
      event.stopPropagation();
      runEscClose();
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open, closeOnEsc]);

  const handleOverlayClick: NonNullable<HTMLAttributes<HTMLDivElement>['onClick']> = (event) => {
    event.stopPropagation();
    if (!open || closingByDragRef.current) return;
    onBackdropClick();
  };

  const handlePanelClick: NonNullable<HTMLAttributes<HTMLDivElement>['onClick']> = (event) => {
    event.stopPropagation();
    panelOnClick?.(event);
  };

  const setPanelRef = useCallback(
    (node: HTMLDivElement | null) => {
      panelNodeRef.current = node;
      setPanelNode(node);
      assignRef(panelRef, node);
    },
    [panelRef]
  );

  const mergedPanelStyle: CSSProperties | undefined =
    panelStyle || viewportStyle ? { ...panelStyle, ...viewportStyle } : undefined;

  const resolvedContainerClassName =
    variant === 'sheet'
      ? joinClassNames(
          'fixed inset-0 flex items-end justify-center overscroll-contain p-0 sm:items-center sm:p-4',
          sheetZIndexClassName,
          overlayClassName,
          !open && 'pointer-events-none'
        )
      : joinClassNames(
          overlayClassName ??
            'fixed inset-0 z-50 flex items-end justify-center overscroll-contain p-0 sm:items-center sm:p-4',
          !open && 'pointer-events-none'
        );

  const resolvedBackdropClassName =
    variant === 'sheet'
      ? joinClassNames('absolute inset-0', sheetBackdropClassName)
      : joinClassNames('absolute inset-0', overlayClassName ? '' : 'bg-[#191F28]/38 backdrop-blur-[5px]');

  const resolvedPanelClassName =
    variant === 'sheet'
      ? joinClassNames(
          'clarity-sheet-surface relative z-10 flex w-full max-w-none flex-col overflow-hidden rounded-t-[26px] sm:rounded-[26px]',
          sheetPanelMaxHeightClassName,
          sheetPanelMaxWidthClassName,
          panelClassName
        )
      : joinClassNames(
          'relative z-10',
          panelClassName ??
            'clarity-sheet-surface w-full max-w-none overflow-hidden rounded-t-[26px] sm:max-w-md sm:rounded-[26px]'
        );

  const modalContent = isRendered ? (
    <RemoveScroll enabled={isRendered} allowPinchZoom={allowPinchZoom} forwardProps>
      <div
        ref={overlayNodeRef}
        className={resolvedContainerClassName}
        style={overlayStyle}
        onClick={handleOverlayClick}
      >
        {resolvedBackdropClassName.trim() !== 'absolute inset-0' && (
          <motion.div
            aria-hidden="true"
            className={resolvedBackdropClassName}
            style={{
              opacity: backdropOpacity,
              willChange: 'opacity',
              transform: 'translateZ(0)',
            }}
          />
        )}
        <motion.div
          {...restPanelProps}
          ref={setPanelRef}
          className={panelExtraClassName ? `${resolvedPanelClassName} ${panelExtraClassName}` : resolvedPanelClassName}
          style={{
            ...mergedPanelStyle,
            y: panelY,
            scale: panelScale,
            opacity: panelOpacity,
            willChange: 'transform, opacity',
          }}
          onClick={handlePanelClick}
        >
          {children}
        </motion.div>
      </div>
    </RemoveScroll>
  ) : null;

  return (
    <ModalShellContext.Provider value={contextValue}>
      {modalContent && typeof document !== 'undefined'
        ? createPortal(modalContent, document.body)
        : modalContent}
    </ModalShellContext.Provider>
  );
}

const ModalHeader = ({ children, className, ...props }: ModalSectionProps) => (
  <div {...props} className={joinClassNames('border-b border-[#F2F4F6] px-5 py-4 sm:px-6', className)}>
    {children}
  </div>
);

const ModalBody = ({ children, className, safeAreaBottom = false, ...props }: ModalBodyProps) => (
  <div
    {...props}
    className={joinClassNames(
      'min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4 sm:px-6',
      safeAreaBottom && 'safe-area-sheet-body',
      className
    )}
  >
    {children}
  </div>
);

const ModalFooter = ({ children, className, safeArea = true, ...props }: ModalFooterProps) => {
  const { keyboardOpen } = useContext(ModalShellContext);
  return (
    <div
      {...props}
      className={joinClassNames(
        'border-t border-[#F2F4F6] bg-white px-5 pt-3.5 sm:px-6 sm:py-4',
        safeArea
          ? keyboardOpen
            ? 'pb-3.5'
            : 'pb-[max(1rem,calc(0.5rem+var(--sab,0px)))]'
          : 'pb-4',
        className
      )}
    >
      {children}
    </div>
  );
};

const ModalSheetHandle = ({ className, ...props }: Omit<HTMLAttributes<HTMLDivElement>, 'children'>) => (
  <div {...props} className={joinClassNames('flex justify-center px-6 pb-1.5 pt-2.5 sm:hidden', className)}>
    <div className="h-[4px] w-9 rounded-full bg-[#D1D6DB]" />
  </div>
);

const CompoundModalShell = Object.assign(ModalShell, {
  Header: ModalHeader,
  Body: ModalBody,
  Footer: ModalFooter,
  SheetHandle: ModalSheetHandle,
});

export default CompoundModalShell;
