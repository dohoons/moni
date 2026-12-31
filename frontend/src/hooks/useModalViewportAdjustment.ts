import type { CSSProperties } from 'react';
import { useDialogViewport } from './useDialogViewport';

interface UseModalViewportAdjustmentOptions {
  open: boolean;
  enabled?: boolean;
  bottomGap?: number;
}

export function useModalViewportAdjustment({
  open,
  enabled = false,
  bottomGap = 12,
}: UseModalViewportAdjustmentOptions): { style?: CSSProperties; keyboardInset: number } {
  const { isMobile, keyboardInset } = useDialogViewport(open);

  if (!enabled || !isMobile) {
    return { style: undefined, keyboardInset: 0 };
  }

  return {
    keyboardInset,
    style: {
      marginBottom: keyboardInset,
      maxHeight: `calc(100dvh - ${bottomGap + keyboardInset}px - var(--sat, 0px))`,
    },
  };
}
