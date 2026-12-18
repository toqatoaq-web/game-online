import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  const appBuildId = `build-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

  return {
    define: {
      __APP_BUILD_ID__: JSON.stringify(appBuildId),
    },
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(import.meta.dirname, 'dist');
          const srcAssets = path.resolve(import.meta.dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }

          if (fs.existsSync(distDir)) {
            fs.writeFileSync(
              path.resolve(distDir, 'version.json'),
              JSON.stringify({buildId: appBuildId, builtAt: new Date().toISOString()}),
              'utf-8'
            );
          }

          // Inject built JS/CSS bundle URLs and unique build cache name into dist/sw.js
          const swPath = path.resolve(distDir, 'sw.js');
          const bundleDir = path.resolve(distDir, 'assets');
          if (fs.existsSync(swPath)) {
            let swSrc = fs.readFileSync(swPath, 'utf-8');
            swSrc = swSrc.replace("'amir-games-v6'", JSON.stringify(`amir-games-${appBuildId}`));
            if (fs.existsSync(bundleDir)) {
              const bundleFiles = fs
                .readdirSync(bundleDir)
                .filter((f) => /\.(js|css|woff2?|svg|png)$/i.test(f))
                .map((f) => `/assets/${f}`);
              swSrc = swSrc.replace(
                '/*__PRECACHE_BUNDLES__*/[]',
                JSON.stringify(bundleFiles)
              );
            }
            fs.writeFileSync(swPath, swSrc, 'utf-8');
          }
        },
      },
    ],
    // Pre-bundle pre-installed React hook libraries at boot so lazy discovery
    // with HMR disabled cannot split React across mismatched .vite/deps hashes.
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client', 'lucide-react'],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
