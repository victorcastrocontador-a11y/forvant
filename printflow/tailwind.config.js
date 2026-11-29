/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        royal: { 50: '#EFF5FF', 100: '#DBE8FE', 200: '#BFD5FE', 500: '#3B82F6', 600: '#2563EB', 700: '#1D4ED8', 800: '#1E3A8A', 900: '#14275E' },
        magenta: { 50: '#FDF4FF', 100: '#FAE8FF', 500: '#D946EF', 600: '#C026D3' },
        sun: { 50: '#FEFCE8', 100: '#FEF9C3', 400: '#FACC15', 500: '#EAB308' },
        tangerine: { 50: '#FFF7ED', 100: '#FFEDD5', 500: '#F97316', 600: '#EA580C' },
        grape: { 50: '#F5F3FF', 100: '#EDE9FE', 500: '#8B5CF6', 600: '#7C3AED', 700: '#6D28D9' },
        canvas: '#F8FAFC',
        ink: { DEFAULT: '#172033', soft: '#475569', muted: '#94A3B8' },
      },
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', 'Inter', 'system-ui', 'sans-serif'],
      },
      boxShadow: {
        soft: '0 1px 2px rgba(23,32,51,.04), 0 8px 24px -12px rgba(23,32,51,.12)',
        lift: '0 12px 32px -12px rgba(37,99,235,.35)',
      },
      borderRadius: { '2xl': '1rem', '3xl': '1.5rem' },
      keyframes: {
        'fade-in': { from: { opacity: 0, transform: 'translateY(4px)' }, to: { opacity: 1, transform: 'none' } },
        'slide-in': { from: { transform: 'translateX(100%)' }, to: { transform: 'none' } },
        shimmer: { '100%': { transform: 'translateX(100%)' } },
      },
      animation: {
        'fade-in': 'fade-in .25s ease-out',
        'slide-in': 'slide-in .25s ease-out',
      },
    },
  },
  plugins: [],
};
