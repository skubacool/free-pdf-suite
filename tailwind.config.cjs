// Source of truth for /tailwind.css. Rebuild after adding new utility classes
// anywhere (pages or src/**/*.js):   npm run css
// The old tailwind.css was a one-off purged snapshot, so any class not used
// back then silently rendered unstyled (e.g. the Workspace banner).
module.exports = {
  content: ['./**/*.html', './src/**/*.js', '!./node_modules/**', '!./scratch/**'],
  theme: {
    extend: {
      // Design A ("Professional Document Studio"): action blue, navy ink, success green, light grey
      colors: {
        brand: { 50: '#E8F0FB', 100: '#D3E2F7', 200: '#A9C5EE', 300: '#7DA6E3', 400: '#4F83D3', 500: '#2F6CC9', 600: '#1F5FBF', 700: '#184C99', 800: '#143E7D', 900: '#12233F', 950: '#0B1628' },
        emerald: { 50: '#E3F3EE', 100: '#C7E8DD', 200: '#9DD6C3', 300: '#6CC0A5', 400: '#3AA586', 500: '#178E75', 600: '#0E7C66', 700: '#0B6654', 800: '#085141', 900: '#063D31' },
        slate: { 50: '#F4F6F9', 600: '#4F5B6B', 800: '#1B2E4D', 900: '#12233F' },
      },
      borderRadius: { lg: '0.375rem', xl: '0.5rem', '2xl': '0.625rem' },
      fontFamily: { sans: ['IBM Plex Sans Thai', 'ui-sans-serif', 'system-ui', 'Segoe UI', 'sans-serif'],
        // text boxes hold extracted Thai text: a device's code font has no Thai letters
        mono: ['IBM Plex Sans Thai', 'ui-monospace', 'monospace'] },
    },
  },
};
