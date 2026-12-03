/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  test: {
    // les tests des Edge Functions (Deno) sont lancés à part : npx deno test supabase/functions
    include: ['src/**/*.test.ts'],
  },
})
