import { useState, useEffect, useRef } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import { motion } from 'motion/react';
import { overlay } from 'overlay-kit';
import { type ParsedInput } from '../lib/parser';
import { INCOME_CATEGORIES, EXPENSE_CATEGORIES, QUICK_NOTE_WORDS, type PaymentMethod } from '../constants';
import { useDialogViewport } from '../hooks/useDialogViewport';
import { showAlert, showConfirm } from '../services/message-dialog';
import type { Template } from '../services/api';
import ModalShell from './ModalShell';
import DialogSelect from './DialogSelect';
import DatePickerModal from './DatePickerModal';
import { getTodayDate, isValidDateString } from '../lib/date';
import { Button, IconButton } from './Button';
import { SPRING_SNAPPY } from './MotionPrimitives';

export interface Record {
  id: string;
  date: string;
  amount: number;
  memo: string;
  note?: string;
  method: PaymentMethod | null;
  category: string | null;
  created: string;
}

interface DetailEntryProps {
  isOpen: boolean;
  editRecord: Record | null;
  initialParsed?: ParsedInput | null;
  initialTemplate?: Template | null;
  onClose: () => void;
  onAfterClose?: () => void;
  onSubmit: (parsed: ParsedInput) => void;
  onUpdate: (id: string, parsed: Partial<ParsedInput>, date: string) => void;
  onDelete: (id: string) => void;
  openTemplateSaveModal?: (input: {
    type: 'income' | 'expense';
    amount: number | null;
    memo: string | null;
    method: PaymentMethod | null;
    category: string | null;
  }) => Promise<void>;
  showTemplateSaveButton?: boolean;
}

interface DetailFormState {
  isIncome: boolean;
  amount: string;
  memo: string;
  method: PaymentMethod | '';
  category: string;
  date: string;
  note: string;
}

type DetailEntryInnerProps = Omit<DetailEntryProps, 'initialParsed' | 'initialTemplate'> & {
  initialFormState: DetailFormState;
};

const PAYMENT_METHOD_OPTIONS = [
  { value: '신용카드', label: '신용카드' },
  { value: '체크카드', label: '체크카드' },
  { value: '현금', label: '현금' },
  { value: '계좌이체', label: '계좌이체' },
] as const;

function buildInitialFormState({
  editRecord,
  initialParsed,
  initialTemplate,
}: {
  editRecord: Record | null;
  initialParsed: ParsedInput | null;
  initialTemplate: Template | null;
}): DetailFormState {
  if (editRecord) {
    return {
      isIncome: editRecord.amount > 0,
      amount: Math.abs(editRecord.amount).toString(),
      memo: editRecord.memo || '',
      method: editRecord.method || '',
      category: editRecord.category || '',
      date: editRecord.date,
      note: editRecord.note || '',
    };
  }

  if (initialTemplate) {
    return {
      isIncome: initialTemplate.type === 'income',
      amount: initialTemplate.amount !== null ? Math.abs(initialTemplate.amount).toString() : '',
      memo: initialTemplate.memo || '',
      method: initialTemplate.method || '',
      category: initialTemplate.category || '',
      date: getTodayDate(),
      note: '',
    };
  }

  return {
    isIncome: (initialParsed?.amount ?? -1) > 0,
    amount: initialParsed?.amount ? Math.abs(initialParsed.amount).toString() : '',
    memo: initialParsed?.memo || '',
    method: initialParsed?.method || '',
    category: initialParsed?.category || '',
    date: getTodayDate(),
    note: initialParsed?.note || '',
  };
}

function DetailEntryInner({
  isOpen,
  editRecord,
  onClose,
  onAfterClose,
  onSubmit,
  onUpdate,
  onDelete,
  openTemplateSaveModal,
  showTemplateSaveButton = true,
  initialFormState,
}: DetailEntryInnerProps) {
  const [isIncome, setIsIncome] = useState(initialFormState.isIncome);
  const [amount, setAmount] = useState(initialFormState.amount);
  const [memo, setMemo] = useState(initialFormState.memo);
  const [method, setMethod] = useState<PaymentMethod | ''>(initialFormState.method);
  const [category, setCategory] = useState(initialFormState.category);
  const [date, setDate] = useState(initialFormState.date);
  const [note, setNote] = useState(initialFormState.note);
  const noteTextareaRef = useRef<HTMLTextAreaElement>(null);
  const { isMobile } = useDialogViewport(isOpen);

  const isEditMode = editRecord !== null;

  const handleTypeChange = (nextIsIncome: boolean) => {
    setIsIncome(nextIsIncome);

    if (!category) return;

    const validCategories = nextIsIncome ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
    if (!validCategories.some((validCategory) => validCategory === category)) {
      setCategory('');
    }
  };

  useEffect(() => {
    if (!isOpen || !isMobile) return;

    const handleFocusIn = (event: FocusEvent) => {
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;

      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement
      ) {
        window.setTimeout(() => {
          target.scrollIntoView({ block: 'center', behavior: 'smooth' });
        }, 140);
      }
    };

    window.addEventListener('focusin', handleFocusIn);
    return () => {
      window.removeEventListener('focusin', handleFocusIn);
    };
  }, [isOpen, isMobile]);

  const handleFormSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    void handleSubmit();
  };

  const trimmedAmount = amount.trim();
  const parsedNumber = Number(trimmedAmount);
  const isValidAmount = trimmedAmount.length > 0 && Number.isInteger(parsedNumber) && parsedNumber > 0;
  const numAmount = isValidAmount ? parsedNumber : 0;
  const parsedAmount = isIncome ? numAmount : -numAmount;
  const parsedMemo = memo.trim() || null;
  const parsedMethod = method || null;
  const parsedCategory = category.trim() || null;

  const trimmedNote = note.trim();

  const isUnchangedInEditMode =
    isEditMode &&
    !!editRecord &&
    parsedAmount === editRecord.amount &&
    parsedMemo === (editRecord.memo || null) &&
    parsedMethod === (editRecord.method || null) &&
    parsedCategory === (editRecord.category || null) &&
    date === editRecord.date &&
    trimmedNote === initialFormState.note.trim();

  const handleAppendQuickWord = (word: string) => {
    const base = note.trim();
    const nextValue = base ? `${base}, ${word} ` : `${word} `;
    setNote(nextValue);

    requestAnimationFrame(() => {
      const textarea = noteTextareaRef.current;
      if (!textarea) return;
      textarea.focus();
      const caret = nextValue.length;
      textarea.setSelectionRange(caret, caret);
    });
  };

  const handleSubmit = async () => {
    if (!isValidAmount) {
      await showAlert('0보다 큰 올바른 금액을 입력해주세요.');
      return;
    }

    if (isEditMode && !isValidDateString(date)) {
      await showAlert('올바른 날짜(YYYYMMDD)를 입력해주세요.');
      return;
    }

    if (isUnchangedInEditMode) {
      return;
    }

    const parsed: ParsedInput = {
      amount: parsedAmount,
      memo: parsedMemo,
      method: parsedMethod,
      category: parsedCategory,
      note: isIncome ? '' : trimmedNote,
    };

    if (isEditMode && editRecord) {
      onUpdate(editRecord.id, parsed, date);
    } else {
      onSubmit(parsed);
    }

    if (!isEditMode) {
      setIsIncome(false);
      setAmount('');
      setMemo('');
      setNote('');
      setMethod('');
      setCategory('');
    }
  };

  const handleDelete = async () => {
    if (isEditMode && editRecord) {
      if (
        await showConfirm('정말 삭제하시겠습니까?', {
          primaryLabel: '삭제',
          secondaryLabel: '취소',
          tone: 'danger',
        })
      ) {
        onDelete(editRecord.id);
      }
    }
  };

  const requestTemplateSave = async () => {
    if (!openTemplateSaveModal) return;
    await openTemplateSaveModal({
      type: isIncome ? 'income' : 'expense',
      amount: numAmount > 0 ? parsedAmount : null,
      memo: memo.trim() || null,
      method: method || null,
      category: category.trim() || null,
    });
  };

  const openDatePicker = async () => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }

    const selectedDate = await overlay.openAsync<string | null>(
      ({ isOpen: pickerOpen, close, unmount }) => (
        <DatePickerModal
          isOpen={pickerOpen}
          value={date}
          onClose={() => close(null)}
          onAfterClose={unmount}
          onSelect={(nextDate) => close(nextDate)}
        />
      )
    );

    if (selectedDate) {
      setDate(selectedDate);
    }
  };

  return (
    <ModalShell
      open={isOpen}
      onAfterClose={onAfterClose}
      onBackdropClick={onClose}
      variant="sheet"
      adjustForViewport
      pullToClose
    >
      <ModalShell.SheetHandle />
      {/* Header */}
      <div className="flex flex-shrink-0 items-center justify-between border-b border-[#F2F4F6] px-5 pb-3.5 pt-2 sm:px-6 sm:py-4">
        <h3 className="text-[18px] font-bold tracking-[-0.02em] text-[#191F28]">
          {isEditMode ? '기록 수정' : '상세 기록'}
        </h3>
        <div className="flex items-center gap-1.5">
          {showTemplateSaveButton && (
            <Button variant="weak-primary" size="sm" onClick={() => void requestTemplateSave()}>
              템플릿 저장
            </Button>
          )}
          {isEditMode && (
            <Button variant="weak-danger" size="sm" onClick={handleDelete}>
              삭제
            </Button>
          )}
        </div>
      </div>

      <form onSubmit={handleFormSubmit} noValidate className="flex min-h-0 flex-1 flex-col">
        <div className="space-y-4 overflow-y-auto overscroll-contain px-5 py-5 sm:px-6">
          {/* Clean White-Thumb Segmented Control */}
          <div className="relative grid grid-cols-2 rounded-[14px] bg-[#F2F4F6] p-1">
            <button
              type="button"
              onClick={() => handleTypeChange(false)}
              className={`relative z-10 h-10 rounded-[10px] text-[14px] font-semibold transition-colors ${
                !isIncome ? 'text-[#191F28]' : 'text-[#6B7684]'
              }`}
            >
              {!isIncome && (
                <motion.span
                  layoutId="clarity-detail-type-thumb"
                  transition={SPRING_SNAPPY}
                  className="absolute inset-0 -z-10 rounded-[10px] bg-white shadow-[0_1px_3px_rgba(0,27,55,0.12),0_0_0_0.5px_rgba(0,27,55,0.04)]"
                />
              )}
              지출
            </button>
            <button
              type="button"
              onClick={() => handleTypeChange(true)}
              className={`relative z-10 h-10 rounded-[10px] text-[14px] font-semibold transition-colors ${
                isIncome ? 'text-[#03B26C]' : 'text-[#6B7684]'
              }`}
            >
              {isIncome && (
                <motion.span
                  layoutId="clarity-detail-type-thumb"
                  transition={SPRING_SNAPPY}
                  className="absolute inset-0 -z-10 rounded-[10px] bg-white shadow-[0_1px_3px_rgba(0,27,55,0.12),0_0_0_0.5px_rgba(0,27,55,0.04)]"
                />
              )}
              수입
            </button>
          </div>

          {/* Hero Amount Field */}
          <div className="rounded-[18px] border border-transparent bg-[#F2F4F6] px-4 py-3.5 transition-all focus-within:border-[#3182F6] focus-within:bg-white focus-within:ring-[3px] focus-within:ring-[#3182F6]/12">
            <label htmlFor="amount" className="block text-[12px] font-semibold text-[#6B7684]">
              금액 <span className="text-[#F04452]">*</span>
            </label>
            <div className="mt-1 flex items-baseline gap-1.5">
              <span className={`text-[24px] font-bold ${isIncome ? 'text-[#03B26C]' : 'text-[#191F28]'}`}>
                {isIncome ? '+' : '-'}
              </span>
              <input
                id="amount"
                data-amount-input
                type="number"
                inputMode="numeric"
                min="1"
                value={amount}
                onChange={(e: ChangeEvent<HTMLInputElement>) => setAmount(e.target.value)}
                placeholder="0"
                className={`w-full bg-transparent text-[28px] font-extrabold tracking-[-0.03em] tabular-nums outline-none placeholder:text-[#C5CCD4] ${
                  isIncome ? 'text-[#03B26C]' : 'text-[#191F28]'
                }`}
              />
              <span className="shrink-0 text-[16px] font-semibold text-[#6B7684]">원</span>
            </div>
          </div>

          {/* Date (edit mode) */}
          {isEditMode && (
            <div>
              <label htmlFor="date" className="mb-1.5 block text-[12.5px] font-semibold text-[#4E5968]">
                날짜 (YYYYMMDD)
              </label>
              <div className="relative">
                <input
                  id="date"
                  type="text"
                  inputMode="numeric"
                  value={date.replace(/-/g, '')}
                  onChange={(e: ChangeEvent<HTMLInputElement>) => {
                    let val = e.target.value.replace(/\D/g, '');
                    if (val.length > 8) val = val.slice(0, 8);

                    let formatted = val;
                    if (val.length >= 5) {
                      formatted = val.slice(0, 4) + '-' + val.slice(4, 6) + (val.length > 6 ? '-' + val.slice(6) : '');
                    } else if (val.length >= 4) {
                      formatted = val.slice(0, 4) + '-' + val.slice(4);
                    }

                    setDate(formatted);
                  }}
                  placeholder="20261229"
                  maxLength={8}
                  className="h-[48px] w-full rounded-[14px] border border-transparent bg-[#F2F4F6] px-4 pr-12 text-[15px] font-medium tabular-nums text-[#191F28] outline-none transition-all placeholder:text-[#8B95A1] focus:border-[#3182F6] focus:bg-white focus:ring-[3px] focus:ring-[#3182F6]/12"
                />
                <IconButton
                  variant="surface"
                  size="xs"
                  onClick={() => void openDatePicker()}
                  aria-label="달력에서 날짜 선택"
                  className="absolute right-2 top-1/2 -translate-y-1/2"
                >
                  <svg className="h-[17px] w-[17px]" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={1.9}
                      d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"
                    />
                  </svg>
                </IconButton>
              </div>
            </div>
          )}

          {/* Memo */}
          <div>
            <label htmlFor="memo" className="mb-1.5 block text-[12.5px] font-semibold text-[#4E5968]">
              메모
            </label>
            <input
              id="memo"
              type="text"
              value={memo}
              onChange={(e: ChangeEvent<HTMLInputElement>) => setMemo(e.target.value)}
              placeholder="예: 점심, 커피, 교통비..."
              className="h-[48px] w-full rounded-[14px] border border-transparent bg-[#F2F4F6] px-4 text-[15px] font-medium text-[#191F28] outline-none transition-all placeholder:font-normal placeholder:text-[#8B95A1] focus:border-[#3182F6] focus:bg-white focus:ring-[3px] focus:ring-[#3182F6]/12"
            />
          </div>

          {/* Method & Category */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="method" className="mb-1.5 block text-[12.5px] font-semibold text-[#4E5968]">
                결제수단
              </label>
              <DialogSelect
                id="method"
                label="결제수단"
                value={method}
                options={PAYMENT_METHOD_OPTIONS}
                onChange={(selected) => setMethod(selected)}
              />
            </div>

            <div>
              <label htmlFor="category" className="mb-1.5 block text-[12.5px] font-semibold text-[#4E5968]">
                카테고리
              </label>
              <DialogSelect
                id="category"
                label="카테고리"
                value={category}
                showCategoryIcons
                options={(isIncome ? INCOME_CATEGORIES : EXPENSE_CATEGORIES).map((cat) => ({ value: cat, label: cat }))}
                onChange={(selected) => setCategory(selected)}
              />
            </div>
          </div>

          {/* Single-field Optional Detail Note */}
          {!isIncome && (
            <div>
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <label htmlFor="detail-note" className="text-[12.5px] font-semibold text-[#4E5968]">
                  세부 메모 <span className="font-normal text-[#8B95A1]">(선택)</span>
                </label>
                <div className="flex items-center gap-1">
                  {QUICK_NOTE_WORDS.map((word) => (
                    <button
                      key={word}
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => handleAppendQuickWord(word)}
                      className="rounded-full bg-[#F2F4F6] px-2 py-0.5 text-[11px] font-semibold text-[#4E5968] transition-colors hover:bg-[#E5E8EB] hover:text-[#191F28]"
                    >
                      {word}
                    </button>
                  ))}
                </div>
              </div>
              <textarea
                ref={noteTextareaRef}
                id="detail-note"
                rows={2}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="예: 맥주 6000, 과자 3000"
                className="w-full resize-none rounded-[14px] border border-transparent bg-[#F2F4F6] px-4 py-3 text-[14.5px] font-medium text-[#191F28] outline-none transition-all placeholder:font-normal placeholder:text-[#8B95A1] focus:border-[#3182F6] focus:bg-white focus:ring-[3px] focus:ring-[#3182F6]/12"
              />
            </div>
          )}
        </div>

        {/* Footer */}
        <ModalShell.Footer className="flex flex-shrink-0 gap-2.5">
          <Button variant="secondary" size="lg" onClick={onClose} className="flex-1">
            취소
          </Button>
          <Button
            type="submit"
            variant={isIncome ? 'income' : 'primary'}
            size="lg"
            disabled={isUnchangedInEditMode}
            className="flex-[1.6]"
          >
            {isEditMode ? '수정 완료' : '기록하기'}
          </Button>
        </ModalShell.Footer>
      </form>
    </ModalShell>
  );
}

function DetailEntry({
  isOpen,
  editRecord,
  initialParsed = null,
  initialTemplate = null,
  onClose,
  onAfterClose,
  onSubmit,
  onUpdate,
  onDelete,
  openTemplateSaveModal,
  showTemplateSaveButton = true,
}: DetailEntryProps) {
  const initialFormState = buildInitialFormState({
    editRecord,
    initialParsed,
    initialTemplate,
  });

  const sourceKey = editRecord
    ? `edit:${editRecord.id}`
    : initialTemplate
      ? `template:${initialTemplate.id}`
      : initialParsed
        ? 'parsed'
        : 'empty';
  return (
    <DetailEntryInner
      key={sourceKey}
      isOpen={isOpen}
      editRecord={editRecord}
      onClose={onClose}
      onAfterClose={onAfterClose}
      onSubmit={onSubmit}
      onUpdate={onUpdate}
      onDelete={onDelete}
      openTemplateSaveModal={openTemplateSaveModal}
      showTemplateSaveButton={showTemplateSaveButton}
      initialFormState={initialFormState}
    />
  );
}

export default DetailEntry;
