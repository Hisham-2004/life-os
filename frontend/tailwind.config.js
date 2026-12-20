import typography from '@tailwindcss/typography'
/** @type {import('tailwindcss').Config} */
const v = (name) => `rgb(var(--${name}) / <alpha-value>)`
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        bg: v('bg'), surface: v('surface'), elevated: v('elevated'), line: v('line'),
        fg: v('fg'), muted: v('muted'), faint: v('faint'),
        accent: v('accent'), violet: v('violet'), success: v('success'), warn: v('warn'), danger: v('danger'),
      },
      fontFamily: {
        sans: ['"Inter Variable"', 'Inter', '"Hind Siliguri"', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        display: ['"Space Grotesk Variable"', '"Space Grotesk"', '"Inter Variable"', '"Hind Siliguri"', 'sans-serif'],
        mono: ['"JetBrains Mono Variable"', '"JetBrains Mono"', 'ui-monospace', 'monospace'],
      },
      boxShadow: {
        card: '0 1px 0 0 rgb(255 255 255 / 0.03) inset, 0 8px 24px -12px rgb(0 0 0 / 0.45)',
        glow: '0 0 0 1px rgb(var(--accent) / 0.35), 0 8px 30px -8px rgb(var(--accent) / 0.35)',
      },
      borderRadius: { xl: '14px', '2xl': '18px' },
      keyframes: {
        'fade-in': { from: { opacity: 0, transform: 'translateY(4px)' }, to: { opacity: 1, transform: 'none' } },
        'slide-in': { from: { transform: 'translateX(16px)', opacity: 0 }, to: { transform: 'none', opacity: 1 } },
        pulse2: { '0%,100%': { opacity: 0.4 }, '50%': { opacity: 1 } },
      },
      animation: { 'fade-in': 'fade-in .18s ease-out', 'slide-in': 'slide-in .2s ease-out', pulse2: 'pulse2 1.2s ease-in-out infinite' },
    },
  },
  plugins: [typography],
}
