/* eslint-disable react-refresh/only-export-components */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { overlay } from 'overlay-kit';
import { api, type Template } from '../services/api';
import { showAlert, showConfirm } from '../services/message-dialog';
import ModalShell from './ModalShell';
import { getCategoryIcon, getCategoryMeta } from '../lib/categoryMeta';
import { Button, IconButton } from './Button';

const EMPTY_TEMPLATES: Template[] = [];

interface TemplatePickerModalProps {
  isOpen: boolean;
  onAfterClose?: () => void;
  onClose: () => void;
  onSelect: (template: Template) => void;
}

interface SortableTemplateRowProps {
  template: Template;
  canDrag: boolean;
  savingOrder: boolean;
  activeDeletingId: string | null;
  onTemplateClick: (template: Template) => void;
  onDelete: (template: Template) => void;
  onDragHandlePointerDown: () => void;
  getSubtitle: (template: Template) => string;
  getAmountLabel: (template: Template) => string;
}

async function fetchTemplates() {
  const response = await api.getTemplates();
  return response.data || [];
}

function orderTemplates(templates: Template[], orderedTemplateIds: string[] | null) {
  if (!orderedTemplateIds) return templates;
  const byId = new Map(templates.map((item) => [item.id, item]));
  const ordered = orderedTemplateIds
    .map((id) => byId.get(id))
    .filter((item): item is Template => item !== undefined);
  const orderedIdSet = new Set(orderedTemplateIds);
  const remaining = templates.filter((item) => !orderedIdSet.has(item.id));
  return [...ordered, ...remaining];
}

function buildReorderPayload(ids: string[], templates: Template[]) {
  const templateIds = templates.map((template) => template.id);
  const available = new Set(templateIds);
  const seen = new Set<string>();
  const ordered: string[] = [];

  ids.forEach((id) => {
    if (!available.has(id) || seen.has(id)) return;
    ordered.push(id);
    seen.add(id);
  });

  templateIds.forEach((id) => {
    if (seen.has(id)) return;
    ordered.push(id);
    seen.add(id);
  });

  return ordered;
}

function reorderTemplatesInCache(templates: Template[], ids: string[]) {
  const byId = new Map(templates.map((item) => [item.id, item]));
  const ordered = ids
    .map((id) => byId.get(id))
    .filter((item): item is Template => item !== undefined);
  const orderedSet = new Set(ordered.map((item) => item.id));
  const remaining = templates.filter((item) => !orderedSet.has(item.id));

  return [...ordered, ...remaining].map((item, index) => ({
    ...item,
    sortOrder: index + 1,
  }));
}

function areSameOrder(a: string[], b: string[]) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function SortableTemplateRow({
  template,
  canDrag,
  savingOrder,
  activeDeletingId,
  onTemplateClick,
  onDelete,
  onDragHandlePointerDown,
  getSubtitle,
  getAmountLabel,
}: SortableTemplateRowProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: template.id,
    disabled: !canDrag,
  });

  const style = {
    transform: CSS.Translate.toString(transform),
    transition: isDragging ? 'none' : transition,
    willChange: isDragging ? ('transform' as const) : undefined,
  };

  const catLabel = template.category || (template.type === 'income' ? '수입' : '기타');
  const catMeta = getCategoryMeta(catLabel);
  const { onPointerDown: dndOnPointerDown, ...restListeners } = canDrag ? (listeners ?? {}) : {};

  return (
    <div
      ref={setNodeRef}
      style={style}
      role="button"
      tabIndex={0}
      onClick={() => onTemplateClick(template)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onTemplateClick(template);
        }
      }}
      className={`mb-2 flex w-full items-center gap-2.5 rounded-[16px] px-3 py-3 text-left transition-colors ${
        isDragging
          ? 'relative z-10 bg-[#E8F3FF] ring-1 ring-[#3182F6]/30 shadow-md'
          : 'bg-[#F7F8FA] hover:bg-[#F2F4F6]'
      }`}
      data-template-id={template.id}
    >
      <span
        aria-label={canDrag ? '드래그 핸들' : '드래그 핸들(사용 불가)'}
        data-no-pull-close="true"
        {...attributes}
        {...restListeners}
        onPointerDown={(event) => {
          if (!canDrag) return;
          onDragHandlePointerDown();
          dndOnPointerDown?.(event);
        }}
        onTouchStart={(event) => {
          if (!canDrag) return;
          event.stopPropagation();
        }}
        onTouchMove={(event) => {
          if (!canDrag) return;
          event.stopPropagation();
        }}
        onTouchEnd={(event) => {
          if (!canDrag) return;
          event.stopPropagation();
        }}
        onTouchCancel={(event) => {
          if (!canDrag) return;
          event.stopPropagation();
        }}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
        }}
        className={`flex h-9 w-6 shrink-0 touch-none select-none items-center justify-center rounded-[9px] transition-colors ${
          isDragging
            ? 'cursor-grabbing bg-[#3182F6]/15 text-[#3182F6]'
            : canDrag
              ? 'cursor-grab bg-white text-[#8B95A1] shadow-[0_1px_2px_rgba(0,27,55,0.04)] hover:text-[#191F28]'
              : 'cursor-not-allowed bg-white/60 text-[#D1D6DB]'
        }`}
      >
        <svg aria-hidden="true" className="h-4 w-2" viewBox="0 0 8 16" fill="currentColor">
          <circle cx="4" cy="3.5" r="1.1" />
          <circle cx="4" cy="8" r="1.1" />
          <circle cx="4" cy="12.5" r="1.1" />
        </svg>
      </span>

      <div
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px]"
        style={{ backgroundColor: catMeta.softBg }}
        aria-hidden="true"
      >
        {getCategoryIcon(catLabel, catMeta.color, 'h-4 w-4')}
      </div>

      <div className="min-w-0 flex-1">
        <p className="truncate text-[14.5px] font-semibold tracking-[-0.015em] text-[#191F28]">{template.name}</p>
        <p className="truncate text-[12px] text-[#6B7684]">{getSubtitle(template)}</p>
      </div>

      <div className="min-w-[68px] text-right">
        <p className={`text-[13.5px] font-bold tabular-nums ${template.type === 'income' ? 'text-[#03B26C]' : 'text-[#191F28]'}`}>
          {getAmountLabel(template)}
        </p>
        <p className="text-[11px] font-medium text-[#8B95A1]">{template.type === 'income' ? '수입' : '지출'}</p>
      </div>

      <IconButton
        variant="weak-danger"
        size="xs"
        aria-label={
          activeDeletingId === template.id
            ? '템플릿 삭제 중'
            : savingOrder
              ? '순서 저장 중에는 삭제할 수 없음'
              : '템플릿 삭제'
        }
        disabled={activeDeletingId !== null || savingOrder}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          onDelete(template);
        }}
        title={savingOrder ? '순서 저장 중에는 삭제할 수 없습니다' : '삭제'}
        className="ml-0.5"
      >
        {activeDeletingId === template.id ? (
          <span
            aria-hidden="true"
            className="block h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent"
          />
        ) : (
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M6 7h12m-9 0V5a1 1 0 011-1h4a1 1 0 011 1v2m-8 0v12a2 2 0 002 2h4a2 2 0 002-2V7"
            />
          </svg>
        )}
      </IconButton>
    </div>
  );
}

export function useTemplatePicker() {
  const openTemplatePickerModal = useCallback(
    () =>
      overlay.openAsync<Template | null>(({ isOpen, close, unmount }) => (
        <TemplatePickerModal
          isOpen={isOpen}
          onAfterClose={unmount}
          onClose={() => close(null)}
          onSelect={(template) => close(template)}
        />
      )),
    []
  );

  return { openTemplatePickerModal };
}

function TemplatePickerModal({
  isOpen,
  onAfterClose,
  onClose,
  onSelect,
}: TemplatePickerModalProps) {
  const queryClient = useQueryClient();
  const {
    data: templatesData,
    isPending: isLoading,
    isFetching,
    error: templatesError,
  } = useQuery({
    queryKey: ['templates'],
    queryFn: fetchTemplates,
    staleTime: 1 * 60 * 1000,
  });

  const templates = templatesData ?? EMPTY_TEMPLATES;
  const errorMessage = templatesError
    ? (templatesError instanceof Error ? templatesError.message : '템플릿을 불러오지 못했습니다.')
    : undefined;
  const [orderedTemplateIds, setOrderedTemplateIds] = useState<string[] | null>(null);
  const [skipClickId, setSkipClickId] = useState<string | null>(null);
  const [localSavingOrder, setLocalSavingOrder] = useState(false);
  const [localDeletingId, setLocalDeletingId] = useState<string | null>(null);
  const [isDraggingItem, setIsDraggingItem] = useState(false);

  const queuedReorderIdsRef = useRef<string[] | null>(null);
  const listContainerRef = useRef<HTMLDivElement | null>(null);
  const isDraggingRef = useRef(false);
  const isHandlePointerActiveRef = useRef(false);

  const filtered = useMemo(
    () => orderTemplates(templates, orderedTemplateIds),
    [orderedTemplateIds, templates]
  );
  const orderedIds = useMemo(() => filtered.map((item) => item.id), [filtered]);

  const reorderMutation = useMutation({
    mutationFn: async (ids: string[]) => {
      await api.reorderTemplates(ids);
      return ids;
    },
    onMutate: async (ids) => {
      await queryClient.cancelQueries({ queryKey: ['templates'] });
      const previous = queryClient.getQueryData<Template[]>(['templates']) ?? [];
      queryClient.setQueryData(['templates'], reorderTemplatesInCache(previous, ids));
      setOrderedTemplateIds(ids);
      return undefined;
    },
    onError: async (error) => {
      await showAlert('템플릿 순서 저장에 실패했습니다: ' + (error instanceof Error ? error.message : '알 수 없는 오류'));
    },
    onSettled: async () => {
      await queryClient.invalidateQueries({ queryKey: ['templates'] });
      setOrderedTemplateIds(null);
      setLocalSavingOrder(false);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await api.deleteTemplate(id);
      return id;
    },
    onMutate: async (id) => {
      await queryClient.cancelQueries({ queryKey: ['templates'] });
      const previous = queryClient.getQueryData<Template[]>(['templates']) ?? [];
      queryClient.setQueryData(['templates'], previous.filter((item) => item.id !== id));
      setOrderedTemplateIds((prev) => {
        if (!prev) return prev;
        return prev.filter((templateId) => templateId !== id);
      });
      setLocalDeletingId(id);
      if (queuedReorderIdsRef.current) {
        queuedReorderIdsRef.current = queuedReorderIdsRef.current.filter((queuedId) => queuedId !== id);
      }
      return { previous };
    },
    onError: async (error, _id, context) => {
      if (context?.previous) {
        queryClient.setQueryData(['templates'], context.previous);
      }
      await showAlert('템플릿 삭제에 실패했습니다: ' + (error instanceof Error ? error.message : '알 수 없는 오류'));
    },
    onSettled: async () => {
      setLocalDeletingId(null);
      await queryClient.invalidateQueries({ queryKey: ['templates'] });
    },
  });

  const savingOrder = localSavingOrder || reorderMutation.isPending;
  const activeDeletingId = localDeletingId;
  const canDrag = !isLoading && !errorMessage && !activeDeletingId;
  const isHeaderLoading = !!templatesData && !errorMessage && (savingOrder || isFetching);

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 6,
      },
    })
  );

  const startReorderPersist = useCallback(
    (candidateIds: string[]) => {
      const cached = queryClient.getQueryData<Template[]>(['templates']) ?? templates;
      const payload = buildReorderPayload(candidateIds, cached);
      if (!payload.length) return;
      if (areSameOrder(payload, cached.map((item) => item.id))) return;

      setLocalSavingOrder(true);
      reorderMutation.mutate(payload);
    },
    [queryClient, reorderMutation, templates]
  );

  const requestPersistReorder = useCallback(
    (candidateIds: string[]) => {
      if (activeDeletingId || reorderMutation.isPending) {
        queuedReorderIdsRef.current = candidateIds;
        return;
      }
      startReorderPersist(candidateIds);
    },
    [activeDeletingId, reorderMutation.isPending, startReorderPersist]
  );

  useEffect(() => {
    if (activeDeletingId || reorderMutation.isPending) return;
    const queued = queuedReorderIdsRef.current;
    if (!queued || !queued.length) return;
    queuedReorderIdsRef.current = null;
    startReorderPersist(queued);
  }, [activeDeletingId, reorderMutation.isPending, startReorderPersist]);

  useEffect(() => {
    if (!isOpen) return;
    const container = listContainerRef.current;

    const preventScrollDuringDrag = (event: Event) => {
      if (!isDraggingRef.current && !isHandlePointerActiveRef.current) return;
      if (event.cancelable) {
        event.preventDefault();
      }
    };

    const clearHandlePointer = () => {
      isHandlePointerActiveRef.current = false;
    };

    container?.addEventListener('touchmove', preventScrollDuringDrag, { passive: false });
    container?.addEventListener('wheel', preventScrollDuringDrag, { passive: false });
    window.addEventListener('pointerup', clearHandlePointer);
    window.addEventListener('pointercancel', clearHandlePointer);
    window.addEventListener('touchend', clearHandlePointer);
    window.addEventListener('touchcancel', clearHandlePointer);

    return () => {
      container?.removeEventListener('touchmove', preventScrollDuringDrag);
      container?.removeEventListener('wheel', preventScrollDuringDrag);
      window.removeEventListener('pointerup', clearHandlePointer);
      window.removeEventListener('pointercancel', clearHandlePointer);
      window.removeEventListener('touchend', clearHandlePointer);
      window.removeEventListener('touchcancel', clearHandlePointer);
      isHandlePointerActiveRef.current = false;
      isDraggingRef.current = false;
    };
  }, [isOpen]);

  const handleDragHandlePointerDown = useCallback(() => {
    isHandlePointerActiveRef.current = true;
  }, []);

  const handleDragStart = useCallback(() => {
    isDraggingRef.current = true;
    setIsDraggingItem(true);
  }, []);

  const handleDragCancel = useCallback(() => {
    isDraggingRef.current = false;
    isHandlePointerActiveRef.current = false;
    setIsDraggingItem(false);
  }, []);

  const handleDragEnd = useCallback(
    (event: DragEndEvent) => {
      isDraggingRef.current = false;
      isHandlePointerActiveRef.current = false;
      setIsDraggingItem(false);

      const activeId = String(event.active.id);
      const overId = event.over ? String(event.over.id) : null;

      if (!overId || activeId === overId) return;

      const sourceIndex = orderedIds.indexOf(activeId);
      const targetIndex = orderedIds.indexOf(overId);
      if (sourceIndex === -1 || targetIndex === -1) return;

      const nextIds = arrayMove(orderedIds, sourceIndex, targetIndex);
      setOrderedTemplateIds(nextIds);
      setSkipClickId(activeId);
      requestPersistReorder(nextIds);
    },
    [orderedIds, requestPersistReorder]
  );

  const handleTemplateClick = (template: Template) => {
    if (skipClickId === template.id) {
      setSkipClickId(null);
      return;
    }
    onSelect(template);
  };

  const handleDeleteTemplate = async (template: Template) => {
    if (activeDeletingId || savingOrder) return;

    const confirmed = await showConfirm(`"${template.name}" 템플릿을 삭제할까요?`, {
      primaryLabel: '삭제',
      secondaryLabel: '취소',
      tone: 'danger',
    });
    if (!confirmed) return;

    deleteMutation.mutate(template.id);
  };

  const getSubtitle = (template: Template) => {
    const parts = [template.memo, template.method, template.category].filter(Boolean);
    if (parts.length === 0) return '입력값 없음';
    return parts.join(' · ');
  };

  const getAmountLabel = (template: Template) => {
    if (template.amount === null) return '금액 미지정';
    return `${Math.abs(template.amount).toLocaleString()}원`;
  };

  const dragActive = isOpen && isDraggingItem;

  return (
    <ModalShell
      open={isOpen}
      onAfterClose={onAfterClose}
      onBackdropClick={onClose}
      variant="sheet"
      sheetZIndexClassName="z-[60]"
      sheetBackdropClassName="bg-[#191F28]/38 backdrop-blur-[5px]"
      pullToClose={!dragActive}
    >
      <ModalShell.SheetHandle />
      <div className="flex items-center justify-between border-b border-[#F2F4F6] px-5 pb-3.5 pt-2 sm:px-6 sm:py-4">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="text-[17px] font-bold tracking-[-0.02em] text-[#191F28]">템플릿 선택</h3>
            {isHeaderLoading && (
              <span
                aria-label="템플릿 동기화 중"
                className="block h-3.5 w-3.5 animate-spin rounded-full border-2 border-[#3182F6] border-t-transparent"
              />
            )}
          </div>
          <p className="mt-0.5 text-[12px] text-[#6B7684]">왼쪽 핸들을 끌어 자주 쓰는 순서대로 정렬하세요</p>
        </div>
      </div>

      <div
        ref={listContainerRef}
        className={`min-h-0 flex-1 overflow-y-auto px-4 py-3.5 ${
          dragActive ? 'touch-none select-none overscroll-none' : 'overscroll-contain'
        }`}
      >
        {isLoading && <p className="px-2 py-6 text-center text-[13.5px] text-[#6B7684]">불러오는 중...</p>}
        {!isLoading && errorMessage && <p className="px-2 py-6 text-center text-[13.5px] text-[#F04452]">{errorMessage}</p>}
        {!isLoading && !errorMessage && filtered.length === 0 && (
          <p className="px-2 py-8 text-center text-[13.5px] text-[#6B7684]">저장된 템플릿이 없습니다.</p>
        )}
        {!isLoading && !errorMessage && (
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            autoScroll={false}
            onDragStart={handleDragStart}
            onDragEnd={handleDragEnd}
            onDragCancel={handleDragCancel}
          >
            <SortableContext items={orderedIds} strategy={verticalListSortingStrategy}>
              {filtered.map((template) => (
                <SortableTemplateRow
                  key={template.id}
                  template={template}
                  canDrag={canDrag}
                  savingOrder={savingOrder}
                  activeDeletingId={activeDeletingId}
                  onTemplateClick={handleTemplateClick}
                  onDelete={(item) => {
                    void handleDeleteTemplate(item);
                  }}
                  onDragHandlePointerDown={handleDragHandlePointerDown}
                  getSubtitle={getSubtitle}
                  getAmountLabel={getAmountLabel}
                />
              ))}
            </SortableContext>
          </DndContext>
        )}
      </div>

      <ModalShell.Footer className="px-5">
        <Button variant="secondary" size="lg" fullWidth onClick={onClose}>
          닫기
        </Button>
      </ModalShell.Footer>
    </ModalShell>
  );
}

export default TemplatePickerModal;
