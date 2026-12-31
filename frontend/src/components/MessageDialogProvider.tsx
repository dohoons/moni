import { useCallback, useEffect, useMemo, useRef } from 'react';
import { overlay } from 'overlay-kit';
import {
  setMessageDialogHandlers,
  type MessageDialogOptions,
} from '../services/message-dialog';
import ModalShell from './ModalShell';
import { Button } from './Button';

interface OverlayController<TResult> {
  isOpen: boolean;
  close: (result: TResult) => void;
  unmount: () => void;
}

interface MessageDialogOverlayProps {
  isOpen: boolean;
  type: 'alert' | 'confirm';
  message: string;
  options?: MessageDialogOptions;
  onPrimary: () => void;
  onDismiss: () => void;
  onAfterClose: () => void;
}

function MessageDialogOverlay({
  isOpen,
  type,
  message,
  options,
  onPrimary,
  onDismiss,
  onAfterClose,
}: MessageDialogOverlayProps) {
  const primaryButtonRef = useRef<HTMLButtonElement | null>(null);
  const isDangerTone = options?.tone === 'danger';

  useEffect(() => {
    if (!isOpen) return;
    const rafId = window.requestAnimationFrame(() => {
      primaryButtonRef.current?.focus();
    });
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [isOpen, onAfterClose]);

  useEffect(() => {
    if (!isOpen) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Enter') return;
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.isComposing) return;

      const target = event.target;
      if (target !== null && !(target instanceof HTMLElement)) return;
      if (target && (target.tagName === 'TEXTAREA' || target.isContentEditable)) return;

      event.preventDefault();
      event.stopPropagation();
      onPrimary();
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [isOpen, onPrimary]);

  return (
    <ModalShell
      open={isOpen}
      onAfterClose={onAfterClose}
      closeOnEsc={options?.allowEscClose !== false}
      onBackdropClick={() => {
        if (options?.allowEscClose === false) return;
        onDismiss();
      }}
      overlayClassName="fixed inset-0 z-[2000] flex items-end justify-center bg-[#191F28]/44 backdrop-blur-[5px] p-0 sm:items-center sm:p-4"
      panelClassName="clarity-sheet-surface w-full max-w-none rounded-t-[26px] sm:max-w-sm sm:rounded-[26px]"
      adjustForViewport
      panelProps={{
        role: type === 'alert' ? 'alertdialog' : 'dialog',
        'aria-modal': true,
        'aria-label': options?.title || message,
      }}
    >
      <ModalShell.SheetHandle />
      <div className="px-6 pb-4 pt-3 sm:pt-6">
        {isDangerTone && (
          <div className="mb-3.5 flex h-11 w-11 items-center justify-center rounded-[14px] bg-[#FFEBEE] text-[#F04452]">
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0zm-9 3.75h.008v.008H12v-.008z" />
            </svg>
          </div>
        )}
        <h3 className="text-[18px] font-bold leading-snug tracking-[-0.02em] text-[#191F28]">
          {options?.title || message}
        </h3>
        {options?.description && (
          <p className="mt-2 whitespace-pre-wrap text-[14px] leading-relaxed text-[#4E5968]">
            {options.description}
          </p>
        )}
      </div>
      <ModalShell.Footer className="border-t-0 bg-transparent px-6 pt-2">
        {type === 'confirm' && (
          <div className="flex gap-2.5">
            <Button variant="secondary" size="lg" onClick={onDismiss} className="flex-1">
              {options?.secondaryLabel || '취소'}
            </Button>
            <Button
              ref={primaryButtonRef}
              variant={isDangerTone ? 'danger' : 'primary'}
              size="lg"
              onClick={onPrimary}
              className="flex-1"
            >
              {options?.primaryLabel || '확인'}
            </Button>
          </div>
        )}
        {type === 'alert' && (
          <div className="flex">
            <Button
              ref={primaryButtonRef}
              variant={isDangerTone ? 'danger' : 'primary'}
              size="lg"
              fullWidth
              onClick={onPrimary}
            >
              {options?.primaryLabel || '확인'}
            </Button>
          </div>
        )}
      </ModalShell.Footer>
    </ModalShell>
  );
}

function MessageDialogProvider() {
  const openDialog = useCallback(
    (
      type: 'alert' | 'confirm',
      message: string,
      options?: MessageDialogOptions
    ) =>
      overlay.openAsync<boolean>(({ isOpen, close, unmount }: OverlayController<boolean>) => (
        <MessageDialogOverlay
          isOpen={isOpen}
          type={type}
          message={message}
          options={options}
          onPrimary={() => close(true)}
          onDismiss={() => close(false)}
          onAfterClose={unmount}
        />
      )),
    []
  );

  const dialogHandlers = useMemo(
    () => ({
      alert: async (message: string, options?: MessageDialogOptions) => {
        await openDialog('alert', message, options);
      },
      confirm: (message: string, options?: MessageDialogOptions) =>
        openDialog('confirm', message, options),
    }),
    [openDialog]
  );

  useEffect(() => {
    setMessageDialogHandlers(dialogHandlers);
    return () => {
      setMessageDialogHandlers(null);
    };
  }, [dialogHandlers]);

  return null;
}

export default MessageDialogProvider;
