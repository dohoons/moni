/* eslint-disable react-refresh/only-export-components */
import { useCallback, useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { overlay } from 'overlay-kit';
import type { PaymentMethod } from '../constants';
import { api } from '../services/api';
import { showAlert } from '../services/message-dialog';
import ModalShell from './ModalShell';
import { Button } from './Button';

interface TemplateSaveModalProps {
  isOpen: boolean;
  input: TemplateSaveInput;
  onClose: () => void;
  onAfterClose?: () => void;
}

type TemplateSaveInput = {
  type: 'income' | 'expense';
  amount: number | null;
  memo: string | null;
  method: PaymentMethod | null;
  category: string | null;
};

export function useTemplateSave() {
  const openTemplateSaveModal = useCallback(
    (input: TemplateSaveInput) =>
      overlay.openAsync<void>(({ isOpen, close, unmount }) => (
        <TemplateSaveModal
          isOpen={isOpen}
          input={input}
          onClose={() => close(undefined)}
          onAfterClose={unmount}
        />
      )),
    []
  );

  return { openTemplateSaveModal };
}

function TemplateSaveModal({ isOpen, input, onClose, onAfterClose }: TemplateSaveModalProps) {
  const queryClient = useQueryClient();
  const hasAmount = input.amount !== null;
  const [name, setName] = useState('');
  const [includeAmount, setIncludeAmount] = useState(hasAmount);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setName('');
    setIncludeAmount(hasAmount);
    setIsSubmitting(false);
  }, [isOpen, hasAmount]);

  const handleSubmit = async () => {
    if (isSubmitting) return;
    if (!name.trim()) return;

    setIsSubmitting(true);
    try {
      const finalAmount = includeAmount && hasAmount ? input.amount : null;
      if (!finalAmount && !input.memo && !input.method && !input.category) {
        await showAlert('템플릿에 저장할 값을 1개 이상 입력해주세요.');
        return;
      }

      await api.createTemplate({
        name: name.trim(),
        type: input.type,
        amount: finalAmount,
        memo: input.memo,
        method: input.method,
        category: input.category,
      });
      await queryClient.invalidateQueries({ queryKey: ['templates'] });
      await showAlert('템플릿으로 저장했습니다.');
      onClose();
    } catch (error) {
      console.error('Failed to save template:', error);
      await showAlert('템플릿 저장에 실패했습니다: ' + (error instanceof Error ? error.message : '알 수 없는 오류'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const summaryParts = [
    input.type === 'income' ? '수입' : '지출',
    includeAmount && hasAmount && input.amount !== null ? `${Math.abs(input.amount).toLocaleString()}원` : null,
    input.memo,
    input.method,
    input.category ? `#${input.category}` : null,
  ].filter(Boolean);

  return (
    <ModalShell
      open={isOpen}
      onAfterClose={onAfterClose}
      onBackdropClick={onClose}
      variant="sheet"
      sheetZIndexClassName="z-[80]"
      sheetBackdropClassName="bg-[#191F28]/42 backdrop-blur-[5px]"
      sheetPanelMaxWidthClassName="sm:max-w-sm"
      adjustForViewport
      pullToClose
    >
      <ModalShell.SheetHandle />
      <div className="border-b border-[#F2F4F6] px-5 pb-3.5 pt-2 sm:px-6 sm:py-4">
        <h3 className="text-[17px] font-bold tracking-[-0.02em] text-[#191F28]">템플릿 저장</h3>
        {summaryParts.length > 0 && (
          <p className="mt-1 truncate text-[12px] text-[#6B7684]">{summaryParts.join(' · ')}</p>
        )}
      </div>
      <div className="space-y-4 px-5 py-5 sm:px-6">
        <div>
          <label htmlFor="template-name" className="mb-1.5 block text-[12.5px] font-semibold text-[#4E5968]">
            템플릿 이름
          </label>
          <input
            id="template-name"
            type="text"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="예: 모닝 커피, 점심 카드"
            className="h-[48px] w-full rounded-[14px] border border-transparent bg-[#F2F4F6] px-4 text-[15px] font-medium text-[#191F28] outline-none transition-all placeholder:font-normal placeholder:text-[#8B95A1] focus:border-[#3182F6] focus:bg-white focus:ring-[3px] focus:ring-[#3182F6]/12"
          />
        </div>
        <label className={`flex items-center gap-2.5 rounded-[14px] bg-[#F7F8FA] px-4 py-3.5 text-[14px] font-medium ${hasAmount ? 'cursor-pointer text-[#191F28]' : 'text-[#ADB5BD]'}`}>
          <input
            type="checkbox"
            checked={hasAmount ? includeAmount : false}
            disabled={!hasAmount}
            onChange={(event) => setIncludeAmount(event.target.checked)}
            className="h-4 w-4 rounded accent-[#3182F6]"
          />
          <span>금액 포함해서 저장</span>
        </label>
      </div>
      <ModalShell.Footer className="flex gap-2.5">
        <Button variant="secondary" size="lg" onClick={onClose} className="flex-1">
          취소
        </Button>
        <Button
          variant="primary"
          size="lg"
          disabled={!name.trim() || isSubmitting}
          loading={isSubmitting}
          onClick={() => void handleSubmit()}
          className="flex-[1.4]"
        >
          저장
        </Button>
      </ModalShell.Footer>
    </ModalShell>
  );
}

export default TemplateSaveModal;
