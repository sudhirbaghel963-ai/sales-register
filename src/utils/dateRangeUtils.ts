/**
 * Date range helpers in Asia/Kolkata timezone
 */
export type DatePreset =
  | 'today'
  | 'yesterday'
  | 'this_week'
  | 'last_7_days'
  | 'last_30_days'
  | 'this_month'
  | 'last_month'
  | 'this_year'
  | 'custom'
  | 'all_time';

export interface DateRange {
  startDate: string; // YYYY-MM-DD (or '' for all_time)
  endDate: string;   // YYYY-MM-DD (or '' for all_time)
}

export function getTodayIST(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
}

export function isValidIsoCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const dt = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(dt.getTime()) && dt.toISOString().slice(0, 10) === value;
}

export function getDateRangeFromPreset(preset: DatePreset): DateRange {
  const todayStr = getTodayIST();
  const [y, m, d] = todayStr.split('-').map(Number);
  const now = new Date(Date.UTC(y, m - 1, d));

  const format = (date: Date): string => {
    return date.toISOString().split('T')[0];
  };

  switch (preset) {
    case 'today':
      return { startDate: todayStr, endDate: todayStr };

    case 'yesterday': {
      const yest = new Date(now);
      yest.setUTCDate(now.getUTCDate() - 1);
      const s = format(yest);
      return { startDate: s, endDate: s };
    }

    case 'this_week': {
      // Monday-start business week in IST
      const daysSinceMonday = (now.getUTCDay() + 6) % 7;
      const monday = new Date(now);
      monday.setUTCDate(now.getUTCDate() - daysSinceMonday);
      return { startDate: format(monday), endDate: todayStr };
    }

    case 'last_7_days': {
      const d7 = new Date(now);
      d7.setUTCDate(now.getUTCDate() - 6);
      return { startDate: format(d7), endDate: todayStr };
    }

    case 'last_30_days': {
      const d30 = new Date(now);
      d30.setUTCDate(now.getUTCDate() - 29);
      return { startDate: format(d30), endDate: todayStr };
    }

    case 'this_month': {
      const start = new Date(Date.UTC(y, m - 1, 1));
      return { startDate: format(start), endDate: todayStr };
    }

    case 'last_month': {
      const startLastMonth = new Date(Date.UTC(y, m - 2, 1));
      const endLastMonth = new Date(Date.UTC(y, m - 1, 0)); // last day of prev month
      return { startDate: format(startLastMonth), endDate: format(endLastMonth) };
    }

    case 'this_year': {
      const startYear = new Date(Date.UTC(y, 0, 1));
      return { startDate: format(startYear), endDate: todayStr };
    }

    case 'all_time':
      return { startDate: '', endDate: '' };

    case 'custom':
    default:
      return { startDate: todayStr, endDate: todayStr };
  }
}

export function validateExportDateRange(
  preset: DatePreset,
  customStart?: string,
  customEnd?: string
):
  | { ok: true; startDate: string | null; endDate: string | null; slug: string; displayLabel: string }
  | { ok: false; error: string } {
  if (preset === 'all_time') {
    return {
      ok: true,
      startDate: null,
      endDate: null,
      slug: 'All_Time',
      displayLabel: 'All Time',
    };
  }

  if (preset === 'custom') {
    const start = (customStart || '').trim();
    const end = (customEnd || '').trim();
    if (!start && !end) {
      return {
        ok: true,
        startDate: null,
        endDate: null,
        slug: 'All_Time',
        displayLabel: 'All Time',
      };
    }
    if ((start && !isValidIsoCalendarDate(start)) || (end && !isValidIsoCalendarDate(end))) {
      return { ok: false, error: 'Please select valid calendar dates (YYYY-MM-DD).' };
    }
    const resolvedStart = start || end;
    const resolvedEnd = end || start;
    if (resolvedEnd < resolvedStart) {
      return { ok: false, error: 'From Date cannot be later than To Date.' };
    }
    return {
      ok: true,
      startDate: resolvedStart,
      endDate: resolvedEnd,
      slug: resolvedStart === resolvedEnd ? resolvedStart : `${resolvedStart}_to_${resolvedEnd}`,
      displayLabel: resolvedStart === resolvedEnd ? resolvedStart : `${resolvedStart} to ${resolvedEnd}`,
    };
  }

  const range = getDateRangeFromPreset(preset);
  const labelMap: Record<string, string> = {
    today: 'Today',
    yesterday: 'Yesterday',
    this_week: 'This_Week',
    last_7_days: 'Last_7_Days',
    last_30_days: 'Last_30_Days',
    this_month: 'This_Month',
    last_month: 'Last_Month',
    this_year: 'This_Year',
  };
  const slug = `${labelMap[preset] || preset}_${range.endDate}`;
  return {
    ok: true,
    startDate: range.startDate || null,
    endDate: range.endDate || null,
    slug,
    displayLabel:
      range.startDate === range.endDate
        ? range.startDate
        : `${range.startDate} to ${range.endDate}`,
  };
}
