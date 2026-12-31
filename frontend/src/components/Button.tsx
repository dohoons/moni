import type { ReactNode } from 'react';
import { motion, type HTMLMotionProps } from 'motion/react';
import { SPRING_SNAPPY } from './MotionPrimitives';

export type ButtonVariant =
  | 'primary'
  | 'income'
  | 'secondary'
  | 'weak-primary'
  | 'weak-danger'
  | 'danger'
  | 'outline'
  | 'ghost';

export type ButtonSize = 'xl' | 'lg' | 'md' | 'sm' | 'xs';

interface ButtonProps extends Omit<HTMLMotionProps<'button'>, 'children'> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
  loading?: boolean;
  leftIcon?: ReactNode;
  rightIcon?: ReactNode;
  children: ReactNode;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-[#3182F6] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.22),0_4px_12px_-4px_rgba(49,130,246,0.48)] hover:bg-[#1B64DA] active:bg-[#1652B8] disabled:bg-[#E5E8EB] disabled:text-[#A3ADB8] disabled:shadow-none',
  income:
    'bg-[#03B26C] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.22),0_4px_12px_-4px_rgba(3,178,108,0.42)] hover:bg-[#02985C] active:bg-[#02824E] disabled:bg-[#E5E8EB] disabled:text-[#A3ADB8] disabled:shadow-none',
  secondary:
    'bg-[#F2F4F6] text-[#333D4B] hover:bg-[#E5E8EB] active:bg-[#D7DCE2] disabled:bg-[#F2F4F6] disabled:text-[#B0B8C1]',
  'weak-primary':
    'bg-[#E8F3FF] text-[#1B64DA] hover:bg-[#D6E9FF] active:bg-[#C4DFFF] disabled:bg-[#F2F4F6] disabled:text-[#B0B8C1]',
  'weak-danger':
    'bg-[#FFEBEE] text-[#E02E3D] hover:bg-[#FFD9DF] active:bg-[#FFC7D0] disabled:bg-[#F2F4F6] disabled:text-[#B0B8C1]',
  danger:
    'bg-[#F04452] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.2),0_4px_12px_-4px_rgba(240,68,82,0.42)] hover:bg-[#DC2F3E] active:bg-[#C52433] disabled:bg-[#E5E8EB] disabled:text-[#A3ADB8] disabled:shadow-none',
  outline:
    'border border-[#E5E8EB] bg-white text-[#333D4B] shadow-[0_1px_2px_rgba(0,27,55,0.03)] hover:bg-[#F7F8FA] hover:border-[#D1D6DB] active:bg-[#F2F4F6] disabled:bg-[#F9FAFB] disabled:text-[#B0B8C1] disabled:shadow-none',
  ghost:
    'bg-transparent text-[#4E5968] hover:bg-[#F2F4F6] hover:text-[#191F28] active:bg-[#E5E8EB] disabled:text-[#B0B8C1]',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  xl: 'h-[52px] rounded-[16px] px-5 text-[15.5px] font-semibold tracking-[-0.015em] gap-2',
  lg: 'h-[48px] rounded-[14px] px-4 text-[15px] font-semibold tracking-[-0.015em] gap-2',
  md: 'h-[40px] rounded-[12px] px-3.5 text-[14px] font-semibold tracking-[-0.01em] gap-1.5',
  sm: 'h-[34px] rounded-[10px] px-3 text-[13px] font-semibold tracking-[-0.01em] gap-1.5',
  xs: 'h-[30px] rounded-[9px] px-2.5 text-[12px] font-semibold tracking-[-0.005em] gap-1',
};

export function Button({
  variant = 'primary',
  size = 'lg',
  fullWidth = false,
  loading = false,
  leftIcon,
  rightIcon,
  disabled,
  className = '',
  children,
  type = 'button',
  ...props
}: ButtonProps) {
  const isDisabled = Boolean(disabled || loading);

  return (
    <motion.button
      type={type}
      disabled={isDisabled}
      whileTap={isDisabled ? undefined : { scale: 0.968 }}
      transition={SPRING_SNAPPY}
      className={`inline-flex shrink-0 select-none items-center justify-center whitespace-nowrap transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#3182F6] focus-visible:ring-offset-2 disabled:cursor-not-allowed ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${fullWidth ? 'w-full' : ''} ${className}`}
      {...props}
    >
      {loading ? (
        <span
          className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent"
          aria-hidden="true"
        />
      ) : (
        leftIcon && <span className="-ml-0.5 flex shrink-0 items-center">{leftIcon}</span>
      )}
      <span>{children}</span>
      {!loading && rightIcon && <span className="-mr-0.5 flex shrink-0 items-center">{rightIcon}</span>}
    </motion.button>
  );
}

export type IconButtonVariant = 'ghost' | 'tonal' | 'surface' | 'weak-danger';
export type IconButtonSize = 'md' | 'sm' | 'xs';

interface IconButtonProps extends Omit<HTMLMotionProps<'button'>, 'children'> {
  variant?: IconButtonVariant;
  size?: IconButtonSize;
  children: ReactNode;
}

const ICON_BTN_VARIANTS: Record<IconButtonVariant, string> = {
  ghost: 'bg-transparent text-[#4E5968] hover:bg-[#E5E8EB]/75 hover:text-[#191F28] active:bg-[#D7DCE2]/80 disabled:opacity-40',
  tonal: 'bg-[#F2F4F6] text-[#4E5968] hover:bg-[#E5E8EB] hover:text-[#191F28] active:bg-[#D7DCE2] disabled:opacity-35',
  surface:
    'bg-white text-[#4E5968] border border-[#E5E8EB] shadow-[0_1px_2px_rgba(0,27,55,0.04)] hover:bg-[#F7F8FA] hover:text-[#191F28] active:bg-[#F2F4F6] disabled:opacity-35',
  'weak-danger':
    'bg-[#FFEBEE] text-[#E02E3D] hover:bg-[#FFD9DF] active:bg-[#FFC7D0] disabled:opacity-40',
};

const ICON_BTN_SIZES: Record<IconButtonSize, string> = {
  md: 'h-10 w-10 rounded-[12px]',
  sm: 'h-9 w-9 rounded-[11px]',
  xs: 'h-8 w-8 rounded-[10px]',
};

export function IconButton({
  variant = 'ghost',
  size = 'sm',
  disabled,
  className = '',
  children,
  type = 'button',
  ...props
}: IconButtonProps) {
  return (
    <motion.button
      type={type}
      disabled={disabled}
      whileTap={disabled ? undefined : { scale: 0.9 }}
      transition={SPRING_SNAPPY}
      className={`inline-flex shrink-0 select-none items-center justify-center transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#3182F6] focus-visible:ring-offset-1 disabled:cursor-not-allowed ${ICON_BTN_VARIANTS[variant]} ${ICON_BTN_SIZES[size]} ${className}`}
      {...props}
    >
      {children}
    </motion.button>
  );
}
