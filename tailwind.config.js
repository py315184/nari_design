/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        teal:    { DEFAULT: '#6BA8A4', dark: '#3D7A75' },
        gold:    { DEFAULT: '#E8A020', dark: '#C4821A' },
        crimson: { DEFAULT: '#8B1A4A', dark: '#6B1030' },
        maroon:  '#8B1A1A',
        pink:    '#D4457A',
        'off-white': '#FDF8F3',
        sidebar:  '#2D6B65',
        'leaf-green': '#3D7A3D',
      },
      fontFamily: {
        deva:  ['"Noto Sans Devanagari"', 'sans-serif'],
        serif: ['"Playfair Display"', 'serif'],
        body:  ['Poppins', 'sans-serif'],
      },
      screens: {
        'sidebar-break': '900px',
      },
      keyframes: {
        sway: {
          '0%':   { transform: 'rotate(-8deg)' },
          '100%': { transform: 'rotate(8deg)' },
        },
        spin: {
          to: { transform: 'rotate(360deg)' },
        },
      },
      animation: {
        'sway-fwd': 'sway 3s ease-in-out infinite alternate',
        'sway-rev': 'sway 3s ease-in-out infinite alternate-reverse',
        'spin-slow': 'spin 0.9s linear infinite',
      },
    },
  },
  plugins: [],
}
