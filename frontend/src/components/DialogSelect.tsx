import { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import ModalShell from './ModalShell';
import { getCategoryIcon, getCategoryMeta } from '../lib/categoryMeta';
import { IconButton } from './Button';
import { SPRING_SNAPPY } from './MotionPrimitives';

export interface DialogSelectOption<T extends string> {
  value: T;
  label: string;
}

interface DialogSelectProps<T extends string> {
  id: string;
  label: string;
  value: T | '';
  placeholder?: string;
  noneLabel?: string;
  showCategoryIcons?: boolean;
  options: readonly DialogSelectOption<T>[];
  onChange: (value: T | '') => void;
}

function DialogSelect<T extends string>({
  id,
  label,
  value,
  placeholder = '선택 안함',
  noneLabel = '선택 안함',
  showCategoryIcons = false,
  options,
  onChange,
}: DialogSelectProps<T>) {
  const [isOpen, setIsOpen] = useState(false);

  const selectedLabel = useMemo(
    () => options.find((option) => option.value === value)?.label ?? '',
    [options, value],
  );

  const handleSelect = (nextValue: T | '') => {
    onChange(nextValue);
    setIsOpen(false);
  };

  return (
    <>
      <motion.button
        id={id}
        type="button"
        whileTap={{ scale: 0.975 }}
        transition={SPRING_SNAPPY}
        onClick={() => setIsOpen(true)}
        className="flex h-[48px] w-full items-center justify-between gap-2 rounded-[14px] border border-transparent bg-[#F2F4F6] px-3.5 text-left text-[14.5px] font-medium outline-none transition-all hover:bg-[#EAECEF] focus:border-[#3182F6] focus:bg-white focus:ring-[3px] focus:ring-[#3182F6]/12"
      >
        <span className={`truncate ${selectedLabel ? 'text-[#191F28]' : 'font-normal text-[#8B95A1]'}`}>
          {selectedLabel || placeholder}
        </span>
        <svg className="h-4 w-4 shrink-0 text-[#8B95A1]" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="m6 9 6 6 6-6" />
        </svg>
      </motion.button>

      <ModalShell
        open={isOpen}
        onBackdropClick={() => setIsOpen(false)}
        variant="sheet"
        sheetZIndexClassName="z-[70]"
        sheetBackdropClassName="bg-[#191F28]/38 backdrop-blur-[5px]"
        sheetPanelMaxWidthClassName="sm:max-w-sm"
        pullToClose
      >
        <ModalShell.SheetHandle />
        <div className="flex items-center justify-between border-b border-[#F2F4F6] px-5 pb-3.5 pt-2 sm:px-6 sm:py-4">
          <h4 className="text-[17px] font-bold tracking-[-0.02em] text-[#191F28]">{label} 선택</h4>
          <IconButton
            variant="tonal"
            size="xs"
            onClick={() => setIsOpen(false)}
            aria-label="닫기"
            className="rounded-full"
          >
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </IconButton>
        </div>

        <ModalShell.Body safeAreaBottom className="px-4 py-3">
          <div className="space-y-1">
            <motion.button
              type="button"
              whileTap={{ scale: 0.985 }}
              transition={SPRING_SNAPPY}
              onClick={() => handleSelect('')}
              className={`flex w-full items-center justify-between rounded-[14px] px-4 py-3 text-left text-[15px] transition-colors ${
                value === ''
                  ? 'bg-[#E8F3FF] font-semibold text-[#1B64DA]'
                  : 'font-medium text-[#4E5968] hover:bg-[#F2F4F6]'
              }`}
            >
              <span>{noneLabel}</span>
              {value === '' && (
                <svg className="h-4 w-4 text-[#3182F6]" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="m5 13 4 4L19 7" />
                </svg>
              )}
            </motion.button>
            {options.map((option, idx) => {
              const isSelected = value === option.value;
              const catMeta = showCategoryIcons ? getCategoryMeta(option.label, idx) : null;
              return (
                <motion.button
                  key={option.value}
                  type="button"
                  whileTap={{ scale: 0.985 }}
                  transition={SPRING_SNAPPY}
                  onClick={() => handleSelect(option.value)}
                  className={`flex w-full items-center justify-between rounded-[14px] px-4 py-3 text-left text-[15px] transition-colors ${
                    isSelected
                      ? 'bg-[#E8F3FF] font-semibold text-[#1B64DA]'
                      : 'font-medium text-[#191F28] hover:bg-[#F2F4F6]'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    {catMeta && (
                      <span
                        className="flex h-7 w-7 items-center justify-center rounded-[9px]"
                        style={{ backgroundColor: isSelected ? '#FFFFFF' : catMeta.softBg }}
                      >
                        {getCategoryIcon(option.label, catMeta.color, 'h-4 w-4')}
                      </span>
                    )}
                    <span>{option.label}</span>
                  </span>
                  {isSelected && (
                    <svg className="h-4 w-4 text-[#3182F6]" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="m5 13 4 4L19 7" />
                    </svg>
                  )}
                </motion.button>
              );
            })}
          </div>
        </ModalShell.Body>
      </ModalShell>
    </>
  );
}

export default DialogSelect;
