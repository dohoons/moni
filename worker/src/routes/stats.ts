import { Hono } from 'hono';
import type { AppEnv } from '../types';
import { getTodayKstDate } from '../lib/crypto';
import { requireAuth, requireScope } from '../middleware/auth';

interface StatRow {
  date: string;
  amount: number;
  category: string;
}

function getMonthRecords(records: StatRow[], year: number, month: number): StatRow[] {
  const monthPrefix = `${year}-${String(month).padStart(2, '0')}`;
  return records.filter((r) => r.date.startsWith(monthPrefix));
}

function getDailyExpenses(records: StatRow[], year: number, month: number) {
  const monthPrefix = `${year}-${String(month).padStart(2, '0')}`;
  const monthExpenses = getMonthRecords(records, year, month).filter((r) => r.amount < 0);
  const daysInMonth = new Date(year, month, 0).getDate();

  const dailyTotals = new Map<number, number>();
  for (const r of monthExpenses) {
    const day = Number.parseInt(r.date.slice(8, 10), 10);
    if (Number.isFinite(day)) {
      dailyTotals.set(day, (dailyTotals.get(day) ?? 0) + Math.abs(r.amount));
    }
  }

  const result: Array<{ day: number; amount: number }> = [];
  let cumulative = 0;
  for (let day = 1; day <= daysInMonth; day++) {
    cumulative += dailyTotals.get(day) ?? 0;
    result.push({ day, amount: cumulative });
  }
  return result;
}

function getMonthStats(records: StatRow[], year: number, month: number) {
  const monthRecords = getMonthRecords(records, year, month);
  let total = 0;
  let incomeTotal = 0;
  let expenseTotal = 0;
  const byCategory: Record<string, number> = {};

  for (const r of monthRecords) {
    total += r.amount;
    if (r.amount > 0) {
      incomeTotal += r.amount;
    } else if (r.amount < 0) {
      const absAmount = Math.abs(r.amount);
      expenseTotal += absAmount;
      const cat = r.category || '미분류';
      byCategory[cat] = (byCategory[cat] ?? 0) + absAmount;
    }
  }

  return { incomeTotal, expenseTotal, total, byCategory };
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

  // Query only the needed two-year range using the date index
  const startRange = `${year - 1}-01-01`;
  const endRange = `${year}-12-31`;

  const db = c.get('db');
  const rows = await db.queryAll<StatRow>(
    `SELECT date, amount, category
     FROM records
     WHERE date >= ? AND date <= ?`,
    [startRange, endRange]
  );

  const records: StatRow[] = rows.map((r) => ({
    date: r.date,
    amount: Number(r.amount) || 0,
    category: r.category || '',
  }));

  const currentMonth = getMonthStats(records, year, month);
  const previousMonth = getMonthStats(records, prevYear, prevMonth);
  const currentMonthDaily = getDailyExpenses(records, year, month);
  const previousMonthDaily = getDailyExpenses(records, prevYear, prevMonth);

  let yearIncome = 0;
  let yearSavings = 0;
  let yearExpense = 0;
  for (let m = 1; m <= month; m++) {
    const stats = getMonthStats(records, year, m);
    yearIncome += stats.incomeTotal;
    yearSavings += stats.total;
    yearExpense += stats.expenseTotal;
  }

  const lastYearPrefix = String(year - 1);
  const lastYearSavings = records
    .filter((r) => r.date.startsWith(lastYearPrefix))
    .reduce((sum, r) => sum + r.amount, 0);

  return c.json({
    success: true,
    data: {
      currentMonth,
      previousMonth,
      currentMonthDaily,
      previousMonthDaily,
      yearIncome,
      yearSavings,
      yearExpense,
      lastYearSavings,
    },
  });
});

export default statsRoutes;
