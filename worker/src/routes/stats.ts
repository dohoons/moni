import { Hono } from 'hono';
import type { AppEnv } from '../types';
import { getTodayKstDate } from '../lib/crypto';
import { requireAuth, requireScope } from '../middleware/auth';

interface MonthlyCategoryAggRow {
  ym: string;
  expense_category: string;
  income_total: number;
  expense_total: number;
  net_total: number;
}

interface DailyCategoryAggRow {
  day: number;
  expense_category: string;
  expense_total: number;
}

interface DailyExpenseAggRow {
  day: number;
  expense_total: number;
}

interface YearRangeRow {
  min_year: string | null;
  max_year: string | null;
}

interface MonthStats {
  incomeTotal: number;
  expenseTotal: number;
  total: number;
  byCategory: Record<string, number>;
}

function createEmptyMonthStats(): MonthStats {
  return { incomeTotal: 0, expenseTotal: 0, total: 0, byCategory: {} };
}

function parseOptionalYear(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed >= 1970 && parsed <= 2100 ? parsed : null;
}

function buildCumulativeDaily(dailyTotals: Map<number, number>, daysInMonth: number) {
  const result: Array<{ day: number; amount: number }> = [];
  let cumulative = 0;
  for (let day = 1; day <= daysInMonth; day++) {
    cumulative += dailyTotals.get(day) ?? 0;
    result.push({ day, amount: cumulative });
  }
  return result;
}

const statsRoutes = new Hono<AppEnv>();

statsRoutes.use('*', requireAuth);

statsRoutes.get('/', requireScope('read'), async (c) => {
  const today = getTodayKstDate();
  const defaultYear = Number.parseInt(today.slice(0, 4), 10);
  const defaultMonth = Number.parseInt(today.slice(5, 7), 10);

  const yearParam = Number.parseInt(c.req.query('year') ?? '', 10);
  const monthParam = Number.parseInt(c.req.query('month') ?? '', 10);

  const year = Number.isFinite(yearParam) && yearParam >= 1970 && yearParam <= 2100 ? yearParam : defaultYear;
  const month = Number.isFinite(monthParam) && monthParam >= 1 && monthParam <= 12 ? monthParam : defaultMonth;

  const prevYear = month === 1 ? year - 1 : year;
  const prevMonth = month === 1 ? 12 : month - 1;

  const currentYm = `${year}-${String(month).padStart(2, '0')}`;
  const prevYm = `${prevYear}-${String(prevMonth).padStart(2, '0')}`;
  const currentDaysInMonth = new Date(year, month, 0).getDate();
  const prevDaysInMonth = new Date(prevYear, prevMonth, 0).getDate();

  const startRange = `${year - 1}-01-01`;
  const endRange = `${year}-12-31`;
  const currentMonthStart = `${currentYm}-01`;
  const currentMonthEnd = `${currentYm}-${String(currentDaysInMonth).padStart(2, '0')}`;
  const prevMonthStart = `${prevYm}-01`;
  const prevMonthEnd = `${prevYm}-${String(prevDaysInMonth).padStart(2, '0')}`;

  const db = c.get('db');
  const [monthlyRows, currentDailyCategoryRows, prevDailyRows, yearRangeRow] = await Promise.all([
    db.queryAll<MonthlyCategoryAggRow>(
      `SELECT
         substr(date, 1, 7) AS ym,
         CASE WHEN amount < 0 THEN COALESCE(NULLIF(category, ''), '미분류') ELSE '' END AS expense_category,
         SUM(CASE WHEN amount > 0 THEN amount ELSE 0 END) AS income_total,
         SUM(CASE WHEN amount < 0 THEN -amount ELSE 0 END) AS expense_total,
         SUM(amount) AS net_total
       FROM records
       WHERE date >= ? AND date <= ?
       GROUP BY ym, expense_category`,
      [startRange, endRange]
    ),
    db.queryAll<DailyCategoryAggRow>(
      `SELECT
         CAST(substr(date, 9, 2) AS INTEGER) AS day,
         COALESCE(NULLIF(category, ''), '미분류') AS expense_category,
         SUM(-amount) AS expense_total
       FROM records
       WHERE date >= ? AND date <= ? AND amount < 0
       GROUP BY day, expense_category`,
      [currentMonthStart, currentMonthEnd]
    ),
    db.queryAll<DailyExpenseAggRow>(
      `SELECT
         CAST(substr(date, 9, 2) AS INTEGER) AS day,
         SUM(-amount) AS expense_total
       FROM records
       WHERE date >= ? AND date <= ? AND amount < 0
       GROUP BY day`,
      [prevMonthStart, prevMonthEnd]
    ),
    db.queryFirst<YearRangeRow>(
      `SELECT
         (SELECT substr(date, 1, 4) FROM records ORDER BY date ASC LIMIT 1) AS min_year,
         (SELECT substr(date, 1, 4) FROM records ORDER BY date DESC LIMIT 1) AS max_year`
    ),
  ]);

  const currentMonth = createEmptyMonthStats();
  const previousMonth = createEmptyMonthStats();
  const yearMonthlyByCategory: Array<{ month: number; byCategory: Record<string, number> }> = Array.from(
    { length: 12 },
    (_, index) => ({ month: index + 1, byCategory: {} })
  );

  let yearIncome = 0;
  let yearSavings = 0;
  let yearExpense = 0;
  let lastYearSavings = 0;

  const yearPrefix = `${year}-`;
  const lastYearPrefix = `${year - 1}-`;

  for (const row of monthlyRows) {
    const ym = row.ym || '';
    const incomeTotal = Number(row.income_total) || 0;
    const expenseTotal = Number(row.expense_total) || 0;
    const netTotal = Number(row.net_total) || 0;
    const category = row.expense_category || '미분류';

    if (ym === currentYm) {
      currentMonth.incomeTotal += incomeTotal;
      currentMonth.expenseTotal += expenseTotal;
      currentMonth.total += netTotal;
      if (expenseTotal > 0) {
        currentMonth.byCategory[category] = (currentMonth.byCategory[category] ?? 0) + expenseTotal;
      }
    }

    if (ym === prevYm) {
      previousMonth.incomeTotal += incomeTotal;
      previousMonth.expenseTotal += expenseTotal;
      previousMonth.total += netTotal;
      if (expenseTotal > 0) {
        previousMonth.byCategory[category] = (previousMonth.byCategory[category] ?? 0) + expenseTotal;
      }
    }

    if (ym.startsWith(yearPrefix)) {
      const m = Number.parseInt(ym.slice(5, 7), 10);
      if (Number.isFinite(m) && m >= 1 && m <= 12) {
        if (m <= month) {
          yearIncome += incomeTotal;
          yearSavings += netTotal;
          yearExpense += expenseTotal;
        }
        if (expenseTotal > 0) {
          const bucket = yearMonthlyByCategory[m - 1].byCategory;
          bucket[category] = (bucket[category] ?? 0) + expenseTotal;
        }
      }
    } else if (ym.startsWith(lastYearPrefix)) {
      lastYearSavings += netTotal;
    }
  }

  const currentDailyTotals = new Map<number, number>();
  const currentMonthDailyByCategory: Array<{ day: number; byCategory: Record<string, number> }> = Array.from(
    { length: currentDaysInMonth },
    (_, index) => ({ day: index + 1, byCategory: {} })
  );

  for (const row of currentDailyCategoryRows) {
    const day = Number(row.day);
    const expenseTotal = Number(row.expense_total) || 0;
    if (!Number.isFinite(day) || day < 1 || day > currentDaysInMonth || expenseTotal <= 0) continue;
    const category = row.expense_category || '미분류';
    const bucket = currentMonthDailyByCategory[day - 1].byCategory;
    bucket[category] = (bucket[category] ?? 0) + expenseTotal;
    currentDailyTotals.set(day, (currentDailyTotals.get(day) ?? 0) + expenseTotal);
  }

  const prevDailyTotals = new Map<number, number>();
  for (const row of prevDailyRows) {
    const day = Number(row.day);
    const expenseTotal = Number(row.expense_total) || 0;
    if (!Number.isFinite(day) || day < 1 || day > prevDaysInMonth || expenseTotal <= 0) continue;
    prevDailyTotals.set(day, (prevDailyTotals.get(day) ?? 0) + expenseTotal);
  }

  const currentMonthDaily = buildCumulativeDaily(currentDailyTotals, currentDaysInMonth);
  const previousMonthDaily = buildCumulativeDaily(prevDailyTotals, prevDaysInMonth);
  const availableYearRange = {
    minYear: parseOptionalYear(yearRangeRow?.min_year),
    maxYear: parseOptionalYear(yearRangeRow?.max_year),
  };

  return c.json({
    success: true,
    data: {
      currentMonth,
      previousMonth,
      currentMonthDaily,
      previousMonthDaily,
      currentMonthDailyByCategory,
      yearMonthlyByCategory,
      availableYearRange,
      yearIncome,
      yearSavings,
      yearExpense,
      lastYearSavings,
    },
  });
});

export default statsRoutes;
