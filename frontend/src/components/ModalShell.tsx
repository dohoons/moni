import { createContext, useContext, useEffect, useEffectEvent, useRef } from 'react';
import type { CSSProperties, HTMLAttributes, ReactNode, Ref } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { RemoveScroll } from 'react-remove-scroll';
import { useModalViewportAdjustment } from '../hooks/useModalViewportAdjustment';
import { usePullDownToClose } from '../hooks/usePullDownToClose';
import { EASE_OUT_EXPO, SPRING_SHEET } from './MotionPrimitives';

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
  const pullToCloseOptions = typeof pullToClose === 'boolean' ? { enabled: pullToClose } : pullToClose;
  const pullDownToClose = usePullDownToClose({
    onClose: onBackdropClick,
    enabled: open && (pullToCloseOptions?.enabled ?? false),
    threshold: pullToCloseOptions?.threshold,
  });
  const runEscClose = useEffectEvent(() => {
    (onEsc ?? onBackdropClick)();
  });
  const { style: viewportStyle, keyboardInset } = useModalViewportAdjustment({
    open,
    enabled: adjustForViewport,
    bottomGap: viewportBottomGap,
  });
  const {
    onClick: panelOnClick,
    className: panelExtraClassName,
    onTouchStart: panelTouchStart,
    onTouchMove: panelTouchMove,
    onTouchEnd: panelTouchEnd,
    onTouchCancel: panelTouchCancel,
    ...restPanelProps
  } = panelProps ?? {};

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

  const handlePanelClick: NonNullable<HTMLAttributes<HTMLDivElement>['onClick']> = (event) => {
    event.stopPropagation();
    panelOnClick?.(event);
  };
  const handlePanelTouchStart: NonNullable<HTMLAttributes<HTMLDivElement>['onTouchStart']> = (event) => {
    pullDownToClose.panelTouch.onTouchStart(event);
    panelTouchStart?.(event);
  };
  const handlePanelTouchMove: NonNullable<HTMLAttributes<HTMLDivElement>['onTouchMove']> = (event) => {
    pullDownToClose.panelTouch.onTouchMove(event);
    panelTouchMove?.(event);
  };
  const handlePanelTouchEnd: NonNullable<HTMLAttributes<HTMLDivElement>['onTouchEnd']> = (event) => {
    pullDownToClose.panelTouch.onTouchEnd();
    panelTouchEnd?.(event);
  };
  const handlePanelTouchCancel: NonNullable<HTMLAttributes<HTMLDivElement>['onTouchCancel']> = (event) => {
    pullDownToClose.panelTouch.onTouchCancel();
    panelTouchCancel?.(event);
  };
  const setPanelRef = (node: HTMLDivElement | null) => {
    pullDownToClose.panelRef.current = node;
    if (!panelRef) return;
    if (typeof panelRef === 'function') {
      panelRef(node);
      return;
    }
    panelRef.current = node;
  };

  const mergedPanelStyle: CSSProperties | undefined =
    panelStyle || pullDownToClose.panelStyle || viewportStyle
      ? { ...panelStyle, ...pullDownToClose.panelStyle, ...viewportStyle }
      : undefined;

  const resolvedOverlayClassName =
    variant === 'sheet'
      ? joinClassNames(
          'fixed inset-0 flex items-end justify-center overscroll-contain p-0 sm:items-center sm:p-4',
          sheetZIndexClassName,
          sheetBackdropClassName,
          overlayClassName
        )
      : overlayClassName ??
        'fixed inset-0 z-50 flex items-end justify-center overscroll-contain bg-[#191F28]/38 backdrop-blur-[5px] p-0 sm:items-center sm:p-4';

  const resolvedPanelClassName =
    variant === 'sheet'
      ? joinClassNames(
          'clarity-sheet-surface flex w-full max-w-none flex-col overflow-hidden rounded-t-[26px] sm:rounded-[26px]',
          sheetPanelMaxHeightClassName,
          sheetPanelMaxWidthClassName,
          panelClassName
        )
      : panelClassName ??
        'clarity-sheet-surface w-full max-w-none overflow-hidden rounded-t-[26px] sm:max-w-md sm:rounded-[26px]';

  return (
    <ModalShellContext.Provider value={{ keyboardOpen: keyboardInset > 0 }}>
      <AnimatePresence onExitComplete={() => onAfterClose?.()}>
        {open && (
          <RemoveScroll enabled={open} allowPinchZoom={allowPinchZoom}>
            <motion.div
              key="modal-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2, ease: EASE_OUT_EXPO }}
              className={resolvedOverlayClassName}
              style={overlayStyle}
              onClick={open ? onBackdropClick : undefined}
            >
              <motion.div
                key="modal-panel-wrapper"
                initial={{ opacity: 0, y: 40, scale: 0.985 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 34, scale: 0.985 }}
                transition={SPRING_SHEET}
                className="flex w-full justify-center"
              >
                <div
                  {...restPanelProps}
                  className={panelExtraClassName ? `${resolvedPanelClassName} ${panelExtraClassName}` : resolvedPanelClassName}
                  ref={setPanelRef}
                  style={mergedPanelStyle}
                  onClick={handlePanelClick}
                  onTouchStart={handlePanelTouchStart}
                  onTouchMove={handlePanelTouchMove}
                  onTouchEnd={handlePanelTouchEnd}
                  onTouchCancel={handlePanelTouchCancel}
                >
                  {children}
                </div>
              </motion.div>
            </motion.div>
          </RemoveScroll>
        )}
      </AnimatePresence>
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
