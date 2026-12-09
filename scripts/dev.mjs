import { spawn } from 'node:child_process';
import { createServer } from 'vite';
import { context } from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

const viteServer = await createServer({
  configFile: path.join(root, 'vite.config.ts'),
});
await viteServer.listen();
const devUrl = viteServer.resolvedUrls?.local?.[0] || 'http://localhost:5179/';
console.log(`[dev] Vite ready at ${devUrl}`);

const commonEsbuild = {
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  sourcemap: true,
  external: ['electron', 'node-pty'],
  alias: {
    '@shared': path.join(root, 'shared'),
  },
};

const mainCtx = await context({
  ...commonEsbuild,
  entryPoints: [path.join(root, 'electron/main.ts')],
  outfile: path.join(root, 'dist-electron/main.cjs'),
});
const preloadCtx = await context({
  ...commonEsbuild,
  entryPoints: [path.join(root, 'electron/preload.ts')],
  outfile: path.join(root, 'dist-electron/preload.cjs'),
});

await Promise.all([mainCtx.rebuild(), preloadCtx.rebuild()]);
await Promise.all([mainCtx.watch(), preloadCtx.watch()]);

const electronBin = path.join(
  root,
  'node_modules',
  '.bin',
  process.platform === 'win32' ? 'electron.cmd' : 'electron'
);

const child = spawn(electronBin, ['.'], {
  cwd: root,
  stdio: 'inherit',
  shell: process.platform === 'win32',
  env: {
    ...process.env,
    VITE_DEV_SERVER_URL: devUrl,
  },
});

const cleanup = async () => {
  await Promise.all([mainCtx.dispose(), preloadCtx.dispose(), viteServer.close()]);
  process.exit(0);
};

child.on('exit', () => {
  cleanup();
});
process.on('SIGINT', () => {
  child.kill();
  cleanup();
});
