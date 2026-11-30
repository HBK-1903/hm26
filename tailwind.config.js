/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // The channel tokens also support Tailwind opacity modifiers (bg-amber/10,
        // border-line/60, gradients, etc.) in both themes and high contrast.
        base: 'rgb(var(--c-base-rgb) / <alpha-value>)',
        surface: 'rgb(var(--c-surface-rgb) / <alpha-value>)',
        elevated: 'rgb(var(--c-elevated-rgb) / <alpha-value>)',
        line: 'rgb(var(--c-line-rgb) / <alpha-value>)',
        primary: 'rgb(var(--c-primary-rgb) / <alpha-value>)',
        ink: 'rgb(var(--c-primary-rgb) / <alpha-value>)',
        secondary: 'rgb(var(--c-secondary-rgb) / <alpha-value>)',
        muted: 'rgb(var(--c-muted-rgb) / <alpha-value>)',
        amber: 'rgb(var(--c-accent-rgb) / <alpha-value>)',
        accent: 'rgb(var(--c-accent-rgb) / <alpha-value>)',
        'on-accent': 'var(--c-on-accent)',
        ok: 'rgb(var(--c-ok-rgb) / <alpha-value>)',
        warn: 'rgb(var(--c-warn-rgb) / <alpha-value>)',
        danger: 'rgb(var(--c-danger-rgb) / <alpha-value>)',
        info: 'rgb(var(--c-info-rgb) / <alpha-value>)',
        special: 'rgb(var(--c-special-rgb) / <alpha-value>)',
      },
      fontFamily: {
        display: ['Georgia', 'Times New Roman', 'serif'],
        body: ['system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'],
        data: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      borderRadius: { card: '16px' },
      minHeight: { touch: '44px' },
      minWidth: { touch: '44px' },
    },
  },
  plugins: [],
};
