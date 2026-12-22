import { readFileSync, writeFileSync } from 'node:fs';
import { mainSiteAssets } from './cache-bust.mjs';

// Shrinks the copies in dist/ only: the gallery's own scripts and styles plus the shared Three.js
// modules. Sources, work packages and the poster fingerprint keep reading the original files.
// Modules stay separate, so lazy loading and the import map work exactly as they do unminified.
export async function minifySite(dist, site) {
  const { transformWithEsbuild } = await import('vite');
  const { scripts, styles } = mainSiteAssets(dist, site);
  let before = 0, after = 0;
  await Promise.all([...scripts, ...styles].map(async (file) => {
    const source = readFileSync(file, 'utf8');
    const { code } = await transformWithEsbuild(source, file, {
      loader: file.endsWith('.css') ? 'css' : 'js',
      minify: true, sourcemap: false, target: 'esnext',
      // The interface copy is Chinese; escaping it to \uXXXX would double its size.
      charset: 'utf8',
    });
    before += Buffer.byteLength(source);
    after += Buffer.byteLength(code);
    writeFileSync(file, code);
  }));
  return { files: scripts.length + styles.length, before, after };
}
