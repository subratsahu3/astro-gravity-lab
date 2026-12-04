import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  base: '/astro-gravity-lab/',
  test: {
    environment: 'node',
    globals: true,
  },
});
