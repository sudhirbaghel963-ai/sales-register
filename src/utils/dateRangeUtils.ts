/**
 * Date range helpers in Asia/Kolkata timezone
 */
export type DatePreset =
  | 'today'
  | 'yesterday'
  | 'last_7_days'
  | 'last_30_days'
  | 'this_month'
  | 'last_month'
  | 'this_year'
  | 'custom';

export interface DateRange {
  startDate: string; // YYYY-MM-DD
  endDate: string;   // YYYY-MM-DD
}

export function getTodayIST(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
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

    case 'custom':
    default:
      return { startDate: todayStr, endDate: todayStr };
  }
}
