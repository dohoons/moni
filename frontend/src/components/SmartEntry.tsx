import { useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { parseSmartEntry } from '../lib/parser';
import type { ParsedInput } from '../lib/parser';
import { getCategoryIcon, getCategoryMeta } from '../lib/categoryMeta';
import { Button } from './Button';
import { EASE_OUT_EXPO, SPRING_GENTLE, SPRING_SNAPPY } from './MotionPrimitives';

interface SmartEntryProps {
  onSubmit: (parsed: ParsedInput) => void;
  onParsedChange?: (parsed: ParsedInput | null) => void;
  onOpenTemplates?: () => void;
  onOpenDetail?: () => void;
}

function SmartEntry({ onSubmit, onParsedChange, onOpenTemplates, onOpenDetail }: SmartEntryProps) {
  const [isIncome, setIsIncome] = useState(false);
  const [input, setInput] = useState('');
  const [parsed, setParsed] = useState<ParsedInput | null>(null);
  const [isFocused, setIsFocused] = useState(false);
  const isSubmittingRef = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const parseAndSync = (value: string, incomeMode: boolean = isIncome) => {
    const trimmed = value.trim();
    if (!trimmed) {
      setParsed(null);
      onParsedChange?.(null);
      return;
    }

    const tokens = trimmed.split(/\s+/);
    const amountToken = tokens[0].replace(/,/g, '').replace(/^[+-]/, '');
    if (!/^\d+$/.test(amountToken)) {
      setParsed(null);
      onParsedChange?.(null);
      return;
    }

    const normalizedInput = `${incomeMode ? '+' : ''}${amountToken} ${tokens.slice(1).join(' ')}`.trim();

    try {
      const result = parseSmartEntry(normalizedInput);
      if (result.amount === 0) {
        setParsed(null);
        onParsedChange?.(null);
        return;
      }
      setParsed(result);
      onParsedChange?.(result);
    } catch {
      setParsed(null);
      onParsedChange?.(null);
    }
  };

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    const value = event.target.value;
    setInput(value);
    parseAndSync(value, isIncome);
  };

  const handleSubmit = () => {
    if (!parsed || isSubmittingRef.current) return;

    isSubmittingRef.current = true;
    onSubmit(parsed);
    setInput('');
    setParsed(null);
    onParsedChange?.(null);

    requestAnimationFrame(() => {
      inputRef.current?.focus();
    });

    setTimeout(() => {
      isSubmittingRef.current = false;
    }, 280);
  };

  const handleKeyPress = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' && parsed && !isSubmittingRef.current) {
      event.preventDefault();
      handleSubmit();
    }
  };

  const setIncomeMode = (incomeMode: boolean) => {
    setIsIncome(incomeMode);
    parseAndSync(input, incomeMode);
    requestAnimationFrame(() => {
      const node = inputRef.current;
      if (!node) return;
      const caret = node.value.length;
      node.focus();
      node.setSelectionRange(caret, caret);
    });
  };

  const previewCategory = parsed?.category || (parsed && parsed.amount < 0 ? '식비' : '수입');
  const previewCategoryMeta = getCategoryMeta(previewCategory);

  return (
    <div className="clarity-card-elevated overflow-hidden rounded-[24px] p-4">
      {/* Top Control Bar: Clean White-Thumb Segmented Switch + Matched TDS Buttons */}
      <div className="mb-3 flex items-center justify-between gap-2">
        <div
          className="relative inline-grid grid-cols-2 rounded-[11px] bg-[#F2F4F6] p-[3px]"
          role="group"
          aria-label="지출 또는 수입 선택"
        >
          <button
            type="button"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => setIncomeMode(false)}
            aria-pressed={!isIncome}
            className={`relative z-10 h-7 rounded-[8px] px-3.5 text-[12.5px] font-semibold tracking-[-0.01em] transition-colors ${
              !isIncome ? 'text-[#191F28]' : 'text-[#6B7684] hover:text-[#333D4B]'
            }`}
          >
            {!isIncome && (
              <motion.span
                layoutId="clarity-entry-mode-thumb"
                transition={SPRING_SNAPPY}
                className="absolute inset-0 -z-10 rounded-[8px] bg-white shadow-[0_1px_3px_rgba(0,27,55,0.12),0_0_0_0.5px_rgba(0,27,55,0.04)]"
              />
            )}
            지출
          </button>
          <button
            type="button"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => setIncomeMode(true)}
            aria-pressed={isIncome}
            className={`relative z-10 h-7 rounded-[8px] px-3.5 text-[12.5px] font-semibold tracking-[-0.01em] transition-colors ${
              isIncome ? 'text-[#03B26C]' : 'text-[#6B7684] hover:text-[#333D4B]'
            }`}
          >
            {isIncome && (
              <motion.span
                layoutId="clarity-entry-mode-thumb"
                transition={SPRING_SNAPPY}
                className="absolute inset-0 -z-10 rounded-[8px] bg-white shadow-[0_1px_3px_rgba(0,27,55,0.12),0_0_0_0.5px_rgba(0,27,55,0.04)]"
              />
            )}
            수입
          </button>
        </div>

        {(onOpenTemplates || onOpenDetail) && (
          <div className="flex items-center gap-1.5">
            {onOpenTemplates && (
              <Button
                variant="secondary"
                size="sm"
                onClick={onOpenTemplates}
                leftIcon={
                  <svg className="h-3.5 w-3.5 text-[#4E5968]" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
                  </svg>
                }
              >
                템플릿
              </Button>
            )}
            {onOpenDetail && (
              <Button
                variant="weak-primary"
                size="sm"
                onClick={onOpenDetail}
                leftIcon={
                  <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M12 5v14m-7-7h14" />
                  </svg>
                }
              >
                상세
              </Button>
            )}
          </div>
        )}
      </div>

      {/* Main Input Field */}
      <div
        className={`relative flex h-[50px] items-center rounded-[14px] border transition-all duration-150 ${
          isFocused
            ? 'border-[#3182F6] bg-white ring-[3px] ring-[#3182F6]/12'
            : 'border-transparent bg-[#F2F4F6] hover:bg-[#ECEFF3]'
        }`}
      >
        <input
          ref={inputRef}
          type="text"
          inputMode="text"
          autoCapitalize="off"
          autoCorrect="off"
          enterKeyHint="done"
          value={input}
          onFocus={() => setIsFocused(true)}
          onBlur={() => setIsFocused(false)}
          onChange={handleChange}
          onKeyDown={handleKeyPress}
          placeholder={isIncome ? '3200000 월급 급' : '5000 커피 신 식'}
          className="h-full w-full bg-transparent px-4 pr-11 text-[16px] font-medium tracking-[-0.01em] text-[#191F28] outline-none placeholder:font-normal placeholder:text-[#8B95A1]"
        />
        <AnimatePresence>
          {input && (
            <motion.button
              initial={{ opacity: 0, scale: 0.7 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.7 }}
              transition={SPRING_SNAPPY}
              type="button"
              aria-label="입력 지우기"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                setInput('');
                setParsed(null);
                onParsedChange?.(null);
                requestAnimationFrame(() => {
                  inputRef.current?.focus();
                });
              }}
              className="absolute right-2.5 flex h-7 w-7 items-center justify-center rounded-full bg-[#D1D6DB]/80 text-[#4E5968] transition-colors hover:bg-[#B0B8C1] hover:text-[#191F28]"
            >
              <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.4} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </motion.button>
          )}
        </AnimatePresence>
      </div>

      {/* Live Parsed Receipt Preview */}
      <AnimatePresence initial={false}>
        {parsed && (
          <motion.div
            key="parsed-preview"
            initial={{ opacity: 0, height: 0, y: -6 }}
            animate={{ opacity: 1, height: 'auto', y: 0 }}
            exit={{ opacity: 0, height: 0, y: -6 }}
            transition={SPRING_GENTLE}
            className="overflow-hidden"
          >
            <div className="pt-3">
              <div
                className={`rounded-[16px] p-3.5 ${
                  parsed.amount > 0
                    ? 'bg-[#E8FAF2]'
                    : 'bg-[#F7F9FB]'
                }`}
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <div
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px]"
                      style={{ backgroundColor: previewCategoryMeta.softBg }}
                    >
                      {getCategoryIcon(previewCategory, previewCategoryMeta.color, 'h-[18px] w-[18px]')}
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-[14.5px] font-semibold text-[#191F28]">
                        {parsed.memo || previewCategory}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11.5px]">
                        {parsed.category && (
                          <span
                            className="rounded-[6px] px-1.5 py-0.5 font-semibold"
                            style={{ backgroundColor: previewCategoryMeta.softBg, color: previewCategoryMeta.inkColor }}
                          >
                            {parsed.category}
                          </span>
                        )}
                        {parsed.method && (
                          <span className="rounded-[6px] bg-white px-1.5 py-0.5 font-medium text-[#4E5968] shadow-[0_1px_2px_rgba(0,27,55,0.05)]">
                            {parsed.method}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="shrink-0 text-right">
                    <span
                      className={`block text-[19px] font-extrabold tracking-[-0.03em] tabular-nums ${
                        parsed.amount > 0 ? 'text-[#03B26C]' : 'text-[#191F28]'
                      }`}
                    >
                      {parsed.amount > 0 ? '+' : '-'}
                      {Math.abs(parsed.amount).toLocaleString()}
                      <span className="ml-0.5 text-[13px] font-bold">원</span>
                    </span>
                  </div>
                </div>
              </div>

              <Button
                variant={parsed.amount > 0 ? 'income' : 'primary'}
                size="lg"
                fullWidth
                className="mt-2.5"
                onMouseDown={(event) => event.preventDefault()}
                onClick={handleSubmit}
                rightIcon={
                  <svg className="h-4 w-4 opacity-85" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.3} d="M5 12h14m-6-6 6 6-6 6" />
                  </svg>
                }
              >
                {parsed.amount > 0 ? '수입 기록하기' : '지출 기록하기'}
              </Button>
            </div>
          </motion.div>
        )}

        {!parsed && input && (
          <motion.div
            key="parse-hint"
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.16, ease: EASE_OUT_EXPO }}
            className="mt-2.5 flex items-center gap-1.5 px-1 text-[12px] text-[#6B7684]"
          >
            <span className="inline-block h-1.5 w-1.5 rounded-full bg-[#3182F6]" />
            <span>예: 5000 커피 신 식 (금액 · 메모 · 결제수단 · 카테고리)</span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export default SmartEntry;
