import React, { useState } from 'react';
import {
  getDateRangeFromPreset,
  getTodayIST,
  validateExportDateRange,
  type DatePreset,
} from '../../utils/dateRangeUtils';
import type { ExportResult } from '../../utils/excelExportService';
import { usePresence } from '../../lib/motionUtils';

export interface ExportExcelControlProps {
  title: string;
  description?: string;
  defaultPreset?: DatePreset;
  initialStartDate?: string;
  initialEndDate?: string;
  activeFilterSummary?: string;
  buttonVariant?: 'emerald' | 'outline';
  compactMobile?: boolean;
  onExport: (range: {
    preset: DatePreset;
    customStart: string;
    customEnd: string;
  }) => Promise<ExportResult>;
}

const PRESET_OPTIONS: Array<{ id: DatePreset; label: string }> = [
  { id: 'today', label: 'Today' },
  { id: 'yesterday', label: 'Yesterday' },
  { id: 'this_week', label: 'This Week' },
  { id: 'this_month', label: 'This Month' },
  { id: 'last_month', label: 'Last Month' },
  { id: 'custom', label: 'Custom Range' },
  { id: 'all_time', label: 'All Time' },
];

export const ExportExcelControl: React.FC<ExportExcelControlProps> = ({
  title,
  description,
  defaultPreset = 'all_time',
  initialStartDate = '',
  initialEndDate = '',
  activeFilterSummary,
  buttonVariant = 'emerald',
  compactMobile = false,
  onExport,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const { mounted: isModalMounted, isExiting: isModalExiting } = usePresence(isOpen, 350);
  const [preset, setPreset] = useState<DatePreset>(defaultPreset);
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [isExporting, setIsExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successInfo, setSuccessInfo] = useState<ExportResult | null>(null);

  const todayIST = getTodayIST();

  const openModal = () => {
    setError(null);
    setSuccessInfo(null);
    if (initialStartDate || initialEndDate) {
      setPreset('custom');
      setCustomStart(initialStartDate || initialEndDate);
      setCustomEnd(initialEndDate || initialStartDate);
    } else {
      setPreset(defaultPreset);
      const r = getDateRangeFromPreset(defaultPreset);
      setCustomStart(r.startDate);
      setCustomEnd(r.endDate);
    }
    setIsOpen(true);
  };

  const handlePresetSelect = (nextPreset: DatePreset) => {
    setPreset(nextPreset);
    setError(null);
    setSuccessInfo(null);
    if (nextPreset === 'all_time') {
      setCustomStart('');
      setCustomEnd('');
    } else if (nextPreset !== 'custom') {
      const r = getDateRangeFromPreset(nextPreset);
      setCustomStart(r.startDate);
      setCustomEnd(r.endDate);
    }
  };

  const handleRunExport = async () => {
    setError(null);
    setSuccessInfo(null);

    const validation = validateExportDateRange(preset, customStart, customEnd);
    if (!validation.ok) {
      setError(validation.error);
      return;
    }

    try {
      setIsExporting(true);
      const result = await onExport({
        preset,
        customStart,
        customEnd,
      });
      setSuccessInfo(result);
    } catch (err: any) {
      setError(err?.message || 'Failed to generate Excel export.');
    } finally {
      setIsExporting(false);
    }
  };

  const btnClass =
    buttonVariant === 'outline'
      ? 'h-8 px-2.5 sm:px-3 bg-cm-surface hover:bg-cm-surface-hover text-cm-text border border-cm-border text-[11px] sm:text-xs font-semibold rounded-cm-input transition flex items-center gap-1.5 shadow-xs shrink-0 whitespace-nowrap'
      : 'h-8 px-2.5 sm:px-3.5 bg-emerald-600 hover:bg-emerald-700 active:scale-[0.98] text-white text-[11px] sm:text-xs font-bold rounded-cm-input transition flex items-center gap-1.5 shadow-xs shrink-0 whitespace-nowrap';

  return (
    <>
      <button
        type="button"
        onClick={openModal}
        title={`Export ${title} to Excel (.xlsx)`}
        className={btnClass}
      >
        <span className="material-symbols-outlined text-[16px]">file_download</span>
        <span className={compactMobile ? 'hidden sm:inline' : ''}>Export Excel</span>
        {compactMobile && <span className="sm:hidden">Excel</span>}
      </button>

      {isModalMounted && (
        <div
          className={`fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 ${
            isModalExiting ? 'vm-backdrop-exit' : 'vm-backdrop-enter'
          }`}
          onClick={() => !isExporting && setIsOpen(false)}
        >
          <div
            className={`bg-cm-surface border border-cm-border rounded-cm-card shadow-cm-modal max-w-md w-full overflow-hidden ${
              isModalExiting ? 'vm-modal-exit' : 'vm-modal-enter'
            }`}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="px-4 py-3 border-b border-cm-border flex items-center justify-between gap-2 bg-cm-surface-subtle">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-cm-text flex items-center gap-1.5 truncate">
                  <span className="material-symbols-outlined text-[18px] text-emerald-700">
                    table_view
                  </span>
                  <span>Export Excel — {title}</span>
                </h3>
                {description && (
                  <p className="text-[11px] text-cm-text-muted truncate mt-0.5">{description}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => !isExporting && setIsOpen(false)}
                disabled={isExporting}
                aria-label="Close export dialog"
                className="p-1 text-cm-text-muted hover:text-cm-text rounded-cm-input hover:bg-cm-divider/50 transition"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>

            {/* Body */}
            <div className="p-4 space-y-3.5 text-xs">
              {/* Date Presets */}
              <div className="space-y-1.5">
                <label className="block text-[10px] font-bold uppercase tracking-wider text-cm-text-muted">
                  Select Date Range
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {PRESET_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={isExporting}
                      onClick={() => handlePresetSelect(opt.id)}
                      className={`px-2.5 py-1.5 rounded-cm-input text-[11px] font-semibold border transition ${
                        preset === opt.id
                          ? 'bg-cm-primary text-white border-cm-primary shadow-xs'
                          : 'bg-cm-surface text-cm-text-muted border-cm-border hover:bg-cm-surface-hover hover:text-cm-text'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* From Date / To Date */}
              {preset !== 'all_time' && (
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-cm-text-muted mb-1">
                      From Date
                    </label>
                    <input
                      type="date"
                      max={todayIST}
                      value={customStart}
                      disabled={isExporting}
                      onChange={(e) => {
                        setPreset('custom');
                        setCustomStart(e.target.value);
                        setError(null);
                      }}
                      className="w-full px-2.5 py-1.5 text-xs bg-cm-surface-subtle border border-cm-border-input rounded-cm-input text-cm-text focus:outline-none focus:border-cm-primary"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-cm-text-muted mb-1">
                      To Date
                    </label>
                    <input
                      type="date"
                      max={todayIST}
                      value={customEnd}
                      disabled={isExporting}
                      onChange={(e) => {
                        setPreset('custom');
                        setCustomEnd(e.target.value);
                        setError(null);
                      }}
                      className="w-full px-2.5 py-1.5 text-xs bg-cm-surface-subtle border border-cm-border-input rounded-cm-input text-cm-text focus:outline-none focus:border-cm-primary"
                    />
                  </div>
                </div>
              )}

              {/* Active Page Filters Notice */}
              {activeFilterSummary && (
                <div className="p-2.5 rounded-cm-input bg-cm-surface-subtle border border-cm-border text-[11px] text-cm-text-muted flex items-start gap-1.5">
                  <span className="material-symbols-outlined text-[15px] text-primary shrink-0 mt-0.5">
                    filter_alt
                  </span>
                  <span>
                    <strong className="text-cm-text">Active filters applied:</strong>{' '}
                    {activeFilterSummary}
                  </span>
                </div>
              )}

              {/* Error Banner */}
              {error && (
                <div className="p-2.5 rounded-cm-input bg-danger-subtle border border-danger/30 text-danger-dark text-[11px] flex items-start gap-1.5">
                  <span className="material-symbols-outlined text-[16px] shrink-0">error</span>
                  <span>{error}</span>
                </div>
              )}

              {/* Success Banner */}
              {successInfo && (
                <div className="p-2.5 rounded-cm-input bg-cm-badge-paid-bg border border-emerald-300 text-cm-badge-paid-text text-[11px] flex items-start gap-1.5">
                  <span className="material-symbols-outlined text-[16px] shrink-0">
                    check_circle
                  </span>
                  <div className="min-w-0">
                    <div className="font-bold">
                      Exported {successInfo.rowCount} record{successInfo.rowCount === 1 ? '' : 's'}
                    </div>
                    <div className="truncate font-mono text-[10px] mt-0.5">
                      {successInfo.filename}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="px-4 py-3 border-t border-cm-border bg-cm-surface-subtle flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={isExporting}
                onClick={() => setIsOpen(false)}
                className="px-3 py-1.5 text-xs font-semibold text-cm-text-muted hover:text-cm-text bg-white border border-cm-border rounded-cm-input transition"
              >
                {successInfo ? 'Done' : 'Cancel'}
              </button>
              <button
                type="button"
                disabled={isExporting}
                onClick={handleRunExport}
                className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-bold rounded-cm-input shadow-xs flex items-center gap-1.5 transition"
              >
                {isExporting ? (
                  <>
                    <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    <span>Exporting .xlsx...</span>
                  </>
                ) : (
                  <>
                    <span className="material-symbols-outlined text-[16px]">file_download</span>
                    <span>Download .xlsx</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
