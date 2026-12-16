/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { devHost } from './devHost';

export default defineConfig({
  plugins: [react(), devHost()],
  base: './',
  test: {
    environment: 'node',
  },
});
