import { defineConfig } from 'vite';

export default defineConfig({
  // Relative base so the build works from S3 / CloudFront / Amplify sub-paths.
  base: './',
  server: { host: true, port: 5173 },
  build: { target: 'es2022', outDir: 'dist' },
});
