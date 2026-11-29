import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'vite';

const keyPath = path.resolve(__dirname, 'certs.local/key.pem');
const certPath = path.resolve(__dirname, 'certs.local/cert.pem');
const httpsConfig =
  fs.existsSync(keyPath) && fs.existsSync(certPath)
    ? {
        key: fs.readFileSync(keyPath),
        cert: fs.readFileSync(certPath),
      }
    : undefined;

export default defineConfig({
  base: './',
  server: {
    port: 5173,
    host: true,
    allowedHosts: true,
    https: httpsConfig,
  },
  preview: {
    port: 4173,
    host: true,
    allowedHosts: true,
    https: httpsConfig,
  },
  build: {
    target: 'es2022',
    sourcemap: true,
  },
});
