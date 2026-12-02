/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        // Core Sales Register Semantic Palette
        'primary': '#2563EB',
        'primary-hover': '#1D4ED8',
        'primary-subtle': '#EFF6FF',
        'on-primary': '#FFFFFF',

        'light-background': '#F8FAFC',
        'light-surface': '#FFFFFF',

        'text-primary': '#0F172A',
        'text-secondary': '#475569',
        'text-muted': '#64748B',

        'border': '#E2E8F0',
        'border-subtle': '#F1F5F9',
        'border-strong': '#CBD5E1',
        'subtle': '#F1F5F9',

        'danger': '#DC2626',
        'danger-subtle': '#FEF2F2',
        'danger-dark': '#991B1B',

        'success': '#059669',
        'success-subtle': '#ECFDF5',
        'success-dark': '#065F46',

        'info': '#0284C7',
        'info-subtle': '#F0F9FF',
        'info-dark': '#075985',

        // Calm Merchant Design System
        'cm-canvas': '#F1F1F1',
        'cm-surface': '#FFFFFF',
        'cm-surface-subtle': '#F9F9F9',
        'cm-surface-hover': '#F7F7F7',
        'cm-border': '#E3E3E3',
        'cm-divider': '#EEEEEE',
        'cm-border-input': '#C9CCCF',

        // Typography
        'cm-text': '#303030',
        'cm-text-muted': '#616161',
        'cm-text-disabled': '#8C9196',

        // Primary & Secondary Actions
        'cm-primary': '#303030',
        'cm-primary-hover': '#1A1A1A',
        'cm-secondary': '#FFFFFF',
        'cm-secondary-hover': '#F7F7F7',
        'cm-critical-btn': '#D72C0D',

        // Semantic Badges & Ledger Indicators
        'cm-badge-paid-bg': '#E3F1DF',
        'cm-badge-paid-text': '#108043',

        'cm-badge-pending-bg': '#FFF5EA',
        'cm-badge-pending-text': '#B98900',

        'cm-badge-neutral-bg': '#F1F2F3',
        'cm-badge-neutral-text': '#6D7175',

        'cm-badge-critical-bg': '#FDE8E8',
        'cm-badge-critical-text': '#C5221F',
      },
      borderRadius: {
        'cm-sm': '4px',
        'cm-input': '8px',
        'cm-card': '12px',
        'cm-pill': '9999px',
      },
      boxShadow: {
        'xs': '0 1px 2px 0 rgba(0, 0, 0, 0.05)',
        'cm-card': '0 1px 2px 0 rgba(0, 0, 0, 0.04), 0 1px 3px 1px rgba(0, 0, 0, 0.01)',
        'cm-sheet': '0 -4px 16px rgba(0, 0, 0, 0.08)',
        'cm-modal': '0 4px 20px rgba(0, 0, 0, 0.08)',
      },
      backdropBlur: {
        'xs': '2px',
      },
      fontFamily: {
        'sans': ['"Inter"', '-apple-system', 'BlinkMacSystemFont', '"Segoe UI"', 'Roboto', 'sans-serif'],
        'mono': ['"Fragment Mono"', 'ui-monospace', 'monospace'],
      },
      fontSize: {
        'headline-lg': ['24px', { lineHeight: '32px', letterSpacing: '-0.015em', fontWeight: '700' }],
        'headline-lg-mobile': ['20px', { lineHeight: '26px', letterSpacing: '-0.01em', fontWeight: '700' }],
        'headline-md': ['16px', { lineHeight: '22px', letterSpacing: '-0.005em', fontWeight: '600' }],
        'headline-sm': ['14px', { lineHeight: '20px', letterSpacing: '0em', fontWeight: '600' }],
        'body-lg': ['15px', { lineHeight: '22px', letterSpacing: '0em', fontWeight: '400' }],
        'body-md': ['14px', { lineHeight: '20px', letterSpacing: '0em', fontWeight: '400' }],
        'body-sm': ['12px', { lineHeight: '16px', letterSpacing: '0.01em', fontWeight: '400' }],
        'label-lg': ['14px', { lineHeight: '20px', letterSpacing: '0em', fontWeight: '500' }],
        'label-md': ['12px', { lineHeight: '16px', letterSpacing: '0.01em', fontWeight: '500' }],
        'label-sm': ['11px', { lineHeight: '14px', letterSpacing: '0.02em', fontWeight: '600' }],
      },
    },
  },
  plugins: [],
}
