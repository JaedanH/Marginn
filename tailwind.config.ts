/** @type {import('tailwindcss').Config} */
export default {
  content: [
    './index.html',
    './src/**/*.{js,ts,jsx,tsx}',
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', 'ui-sans-serif', 'system-ui', 'sans-serif'],
      },
      colors: {
        /** Existing page background. */
        paper: '#f6f4f0',
        brand: {
          50: '#e8f2ec',
          100: '#d0e5d8',
          200: '#a3cbb3',
          300: '#76b18e',
          /** Existing button hover. */
          500: '#2d5a40',
          /** Existing primary. */
          600: '#1a3d2b',
          700: '#122b1e',
        },
      },
      borderRadius: {
        card: '1.25rem',
      },
      boxShadow: {
        card: '0 16px 40px -24px rgba(18, 43, 30, 0.55)',
        bar: '0 -12px 32px -20px rgba(18, 43, 30, 0.45)',
      },
    },
  },
  plugins: [],
}
