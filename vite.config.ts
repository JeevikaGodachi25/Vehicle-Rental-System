import tailwindcss from '@tailwindcss/vite';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

const htmlPages = [
  'index.html',
  'vehicles.html',
  'vehicle-details.html',
  'login.html',
  'signup.html',
  'my-bookings.html',
  'wishlist.html',
  'contact.html',
  'admin/dashboard.html',
  'admin/vehicles.html',
  'admin/bookings.html',
  'admin/customers.html',
];

const input = Object.fromEntries(
  htmlPages
    .filter((p) => fs.existsSync(path.resolve(__dirname, p)))
    .map((p) => [p.replace(/\.html$/, '').replace(/\//g, '_'), path.resolve(__dirname, p)])
);

export default defineConfig(() => {
  return {
    plugins: [
      tailwindcss(),
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    build: {
      rollupOptions: {
        input: Object.keys(input).length > 0 ? input : path.resolve(__dirname, 'index.html'),
      },
    },
    server: {
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
