import { WEEKDAYS } from '../constants';

const KST_TIME_ZONE = 'Asia/Seoul';
const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

const kstDateFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: KST_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

// 공개 API: 프로젝트 표준 날짜 문자열 반환 (KST, YYYY-MM-DD)
export function getTodayDate(): string {
  const parts = kstDateFormatter.formatToParts(new Date());

  const year = parts.find((part) => part.type === 'year')?.value;
  const month = parts.find((part) => part.type === 'month')?.value;
  const day = parts.find((part) => part.type === 'day')?.value;

  if (!year || !month || !day) {
    // Intl 파싱이 실패하면 KST(UTC+9, DST 없음) 기준으로 보정한다.
    const kstNow = new Date(Date.now() + KST_OFFSET_MS);
    return `${kstNow.getUTCFullYear()}-${pad2(kstNow.getUTCMonth() + 1)}-${pad2(kstNow.getUTCDate())}`;
  }

  return `${year}-${month}-${day}`;
}

// 공개 API: 월 시작/종료 날짜 문자열 반환 (KST 달력 기준, YYYY-MM-DD)
export function getMonthRange(year: number, month: number): { startDate: string; endDate: string } {
  const monthText = pad2(month);
  const lastDay = new Date(year, month, 0).getDate();
  return {
    startDate: `${year}-${monthText}-01`,
    endDate: `${year}-${monthText}-${pad2(lastDay)}`,
  };
}

// YYYY-MM-DD 형식과 실제 달력 존재 여부 검증
export function isValidDateString(dateString: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateString);
  if (!match) return false;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;

  const date = new Date(year, month - 1, day);
  return (
    date.getFullYear() === year &&
    date.getMonth() === month - 1 &&
    date.getDate() === day
  );
}

// 날짜 포맷 함수 (1월 15일 같은 형식)
export function formatDate(dateString: string): string {
  const date = new Date(dateString);
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const weekday = WEEKDAYS[date.getDay()];
  return `${month}월 ${day}일 (${weekday})`;
}
