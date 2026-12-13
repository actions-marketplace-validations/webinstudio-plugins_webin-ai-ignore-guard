import * as esbuild from 'esbuild';

const watch = process.argv.includes('--watch');

const extensionConfig = {
  entryPoints: ['src/extension.ts'],
  bundle: true,
  outfile: 'dist/extension.js',
  external: ['vscode'],
  format: 'cjs',
  platform: 'node',
  target: 'node20',
  sourcemap: false,
  minify: true,
  logLevel: 'info',
};

const cliCoreConfig = {
  entryPoints: ['src/core.ts'],
  bundle: true,
  outfile: 'dist/cli-core.mjs',
  format: 'esm',
  platform: 'node',
  target: 'node20',
  sourcemap: false,
  minify: false,
  logLevel: 'info',
};

const testCoreConfig = {
  entryPoints: ['src/core.ts'],
  bundle: true,
  outfile: '.test-dist/core.cjs',
  format: 'cjs',
  platform: 'node',
  target: 'node20',
  sourcemap: true,
  minify: false,
  logLevel: 'info',
};

async function main() {
  if (watch) {
    const ctx = await esbuild.context(extensionConfig);
    await ctx.watch();
    console.log('Watching extension bundle...');
    return;
  }
  await Promise.all([
    esbuild.build(extensionConfig),
    esbuild.build(cliCoreConfig),
    esbuild.build(testCoreConfig),
  ]);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
