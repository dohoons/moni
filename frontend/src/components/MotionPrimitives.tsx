/* eslint-disable react-refresh/only-export-components */
import type { ReactNode } from 'react';
import { motion } from 'motion/react';

export const SPRING_SNAPPY = {
  type: 'spring' as const,
  stiffness: 430,
  damping: 33,
  mass: 0.78,
};

export const SPRING_GENTLE = {
  type: 'spring' as const,
  stiffness: 320,
  damping: 30,
  mass: 0.88,
};

export const SPRING_SHEET = {
  type: 'spring' as const,
  stiffness: 370,
  damping: 35,
  mass: 0.84,
};

export const EASE_OUT_EXPO: [number, number, number, number] = [0.16, 1, 0.3, 1];

export function PageReveal({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.24, ease: EASE_OUT_EXPO }}
      className={className}
    >
      {children}
    </motion.div>
  );
}
