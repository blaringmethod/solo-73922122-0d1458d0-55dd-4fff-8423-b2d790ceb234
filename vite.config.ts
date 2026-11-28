import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: './',
  build: {
    outDir: 'dist',
    sourcemap: true,
  },
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    // 受限容器中默认 worker 线程池无法创建，改用 VM 线程单 worker
    pool: 'vmThreads',
    poolOptions: {
      vmThreads: { minThreads: 1, maxThreads: 1 },
    },
  },
});
