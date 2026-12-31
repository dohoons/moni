import type { ReactNode } from 'react';

export interface CategoryMeta {
  color: string;
  softBg: string;
  inkColor: string;
}

export function normalizeCategoryKey(value: string): string {
  return value.replace(/[\s/.·-]/g, '').toLowerCase();
}

/* Perceptually balanced cool-crisp light palette (TDS v2 OKLCH spirit) */
export function getCategoryMeta(categoryLabel: string | null | undefined, order = 0): CategoryMeta {
  const normalized = normalizeCategoryKey(categoryLabel || '');

  if (normalized.includes('급여') || normalized.includes('수입')) {
    return { color: '#03B26C', softBg: '#E6F9F1', inkColor: '#028A54' };
  }
  if (normalized.includes('식비')) {
    return { color: '#3182F6', softBg: '#EBF4FF', inkColor: '#1B64DA' };
  }
  if (normalized.includes('교통') || normalized.includes('차량') || normalized.includes('자동차')) {
    return { color: '#00A3A3', softBg: '#E6F7F7', inkColor: '#007B7B' };
  }
  if (normalized.includes('주거') || normalized.includes('통신')) {
    return { color: '#6B5CE7', softBg: '#F0EEFE', inkColor: '#5243C7' };
  }
  if (normalized.includes('카드결제') || normalized.includes('카드')) {
    return { color: '#4E5968', softBg: '#EFF2F5', inkColor: '#333D4B' };
  }
  if (normalized.includes('저축') || normalized.includes('이자')) {
    return { color: '#10A352', softBg: '#E8F7EE', inkColor: '#0B7D3E' };
  }
  if (normalized.includes('생활용품')) {
    return { color: '#EB7B18', softBg: '#FFF3E6', inkColor: '#C25E0A' };
  }
  if (normalized.includes('의복')) {
    return { color: '#E1497A', softBg: '#FDECF2', inkColor: '#BD2E5E' };
  }
  if (normalized.includes('건강') || normalized.includes('문화')) {
    return { color: '#F04452', softBg: '#FFEBEE', inkColor: '#D12B39' };
  }
  if (normalized.includes('교육') || normalized.includes('육아')) {
    return { color: '#0B84D8', softBg: '#E8F4FC', inkColor: '#0867AA' };
  }
  if (normalized.includes('공과금')) {
    return { color: '#5C6B7E', softBg: '#EEF2F6', inkColor: '#3E4B5C' };
  }
  if (normalized.includes('경조사')) {
    return { color: '#D97706', softBg: '#FEF3E2', inkColor: '#B45309' };
  }
  if (normalized.includes('용돈')) {
    return { color: '#169C72', softBg: '#E7F7F1', inkColor: '#0F7A59' };
  }
  if (normalized.includes('기타') || normalized.includes('카테고리없음') || normalized.includes('미분류')) {
    return { color: '#6B7684', softBg: '#F2F4F6', inkColor: '#4E5968' };
  }

  const fallback: CategoryMeta[] = [
    { color: '#3182F6', softBg: '#EBF4FF', inkColor: '#1B64DA' },
    { color: '#00A3A3', softBg: '#E6F7F7', inkColor: '#007B7B' },
    { color: '#EB7B18', softBg: '#FFF3E6', inkColor: '#C25E0A' },
    { color: '#6B5CE7', softBg: '#F0EEFE', inkColor: '#5243C7' },
  ];
  const safeOrder = Number.isInteger(order) && order >= 0 ? order : 0;
  return fallback[safeOrder % fallback.length];
}

export function getCategoryIcon(categoryLabel: string | null | undefined, color: string, sizeClass = 'h-4 w-4'): ReactNode {
  const normalized = normalizeCategoryKey(categoryLabel || '');

  if (normalized.includes('급여') || normalized.includes('수입')) {
    return (
      <svg className={sizeClass} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M12 4v16m0-16-4.5 4.5M12 4l4.5 4.5" stroke={color} strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M5 19h14" stroke={color} strokeWidth="2" strokeLinecap="round" opacity="0.5" />
      </svg>
    );
  }

  if (normalized.includes('식비')) {
    return (
      <svg className={sizeClass} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M4.5 12h15l-2.2 6.8a1.5 1.5 0 0 1-1.43 1.03H8.13a1.5 1.5 0 0 1-1.43-1.03L4.5 12Z" fill={color} />
        <path d="M8.5 8.8c0-1.2.8-2 1.2-2.8M12 8.8c0-1.2.8-2 1.2-2.8M15.5 8.8c0-1.2.8-2 1.2-2.8" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    );
  }

  if (normalized.includes('교통') || normalized.includes('차량') || normalized.includes('자동차')) {
    return (
      <svg className={sizeClass} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M6.8 7.6h10.4l1.9 4.9v4.6a1 1 0 0 1-1 1h-1.3a1 1 0 0 1-1-1v-1H8.2v1a1 1 0 0 1-1 1H5.9a1 1 0 0 1-1-1v-4.6l1.9-4.9Z" fill={color} />
        <circle cx="8.3" cy="14.2" r="1.2" fill="#ffffff" />
        <circle cx="15.7" cy="14.2" r="1.2" fill="#ffffff" />
        <path d="M8.8 10.4h6.4" stroke="#ffffff" strokeWidth="1.4" strokeLinecap="round" opacity="0.85" />
      </svg>
    );
  }

  if (normalized.includes('주거') || normalized.includes('통신')) {
    return (
      <svg className={sizeClass} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M12 4.8 4.4 11v8.2a1 1 0 0 0 1 1h13.2a1 1 0 0 0 1-1V11L12 4.8Z" fill={color} />
        <path d="M9.6 20.2v-4.8a1 1 0 0 1 1-1h2.8a1 1 0 0 1 1 1v4.8" stroke="#ffffff" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    );
  }

  if (normalized.includes('카드결제') || normalized.includes('카드')) {
    return (
      <svg className={sizeClass} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <rect x="3.8" y="6" width="16.4" height="12" rx="2.6" fill={color} />
        <rect x="5" y="9.2" width="14" height="1.8" fill="#ffffff" opacity="0.65" />
        <rect x="7" y="13.6" width="4.8" height="1.5" rx="0.75" fill="#ffffff" />
      </svg>
    );
  }

  if (normalized.includes('저축') || normalized.includes('이자')) {
    return (
      <svg className={sizeClass} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <ellipse cx="12" cy="7.2" rx="6" ry="2.5" fill={color} />
        <path d="M6 7.2v3.6c0 1.4 2.7 2.5 6 2.5s6-1.1 6-2.5V7.2" fill={color} opacity="0.88" />
        <path d="M6 10.8v3.6c0 1.4 2.7 2.5 6 2.5s6-1.1 6-2.5v-3.6" fill={color} opacity="0.74" />
      </svg>
    );
  }

  if (normalized.includes('생활용품')) {
    return (
      <svg className={sizeClass} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M6 9h12l-1.1 9.2a1.5 1.5 0 0 1-1.5 1.3H8.6a1.5 1.5 0 0 1-1.5-1.3L6 9Z" fill={color} />
        <path d="M9 9a3 3 0 0 1 6 0" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    );
  }

  if (normalized.includes('의복')) {
    return (
      <svg className={sizeClass} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M9 5.2h6l2 2.2 2.2 1.6-1.7 3-2.1-.9v8H8.6v-8l-2.1.9-1.7-3L7 7.4l2-2.2Z" fill={color} />
      </svg>
    );
  }

  if (normalized.includes('건강') || normalized.includes('문화')) {
    return (
      <svg className={sizeClass} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M12 19.6s-6.6-3.9-6.6-8.6a3.8 3.8 0 0 1 6.6-2.5 3.8 3.8 0 0 1 6.6 2.5c0 4.7-6.6 8.6-6.6 8.6Z" fill={color} />
      </svg>
    );
  }

  if (normalized.includes('교육') || normalized.includes('육아')) {
    return (
      <svg className={sizeClass} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M4.8 6.8a2 2 0 0 1 2-2h10.4a2 2 0 0 1 2 2v10.4a1 1 0 0 1-1.6.8L15 16l-3 2.2L9 16l-2.6 2a1 1 0 0 1-1.6-.8V6.8Z" fill={color} />
      </svg>
    );
  }

  if (normalized.includes('공과금')) {
    return (
      <svg className={sizeClass} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <rect x="5.8" y="4.5" width="12.4" height="15" rx="2.2" fill={color} />
        <path d="M9 9.5h6M9 12.8h4" stroke="#ffffff" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    );
  }

  if (normalized.includes('경조사')) {
    return (
      <svg className={sizeClass} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <rect x="5" y="8" width="14" height="10.5" rx="2" fill={color} />
        <path d="M12 8v10.5M5 12.2h14" stroke="#ffffff" strokeWidth="1.5" />
        <circle cx="12" cy="7.6" r="1.9" fill={color} />
      </svg>
    );
  }

  if (normalized.includes('용돈')) {
    return (
      <svg className={sizeClass} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <rect x="4.8" y="6.2" width="14.4" height="11.6" rx="2.4" fill={color} />
        <circle cx="12" cy="12" r="2.2" fill="#ffffff" />
      </svg>
    );
  }

  return (
    <svg className={sizeClass} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="6.5" cy="12" r="1.7" fill={color} />
      <circle cx="12" cy="12" r="1.7" fill={color} />
      <circle cx="17.5" cy="12" r="1.7" fill={color} />
    </svg>
  );
}
