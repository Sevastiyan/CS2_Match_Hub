import { isBuiltin } from 'node:module';
import { readdirSync } from 'node:fs';
import { build, context } from 'esbuild';

const logos = readdirSync('client/logos').filter(name => name.endsWith('.png'));
const flags = readdirSync('client/flags').filter(name => name.endsWith('.png'));
const builds = [
  {
    entryPoints: ['client/app.js', 'client/index.html', 'client/style.css',
      ...logos.map(name => 'client/logos/' + name), ...flags.map(name => 'client/flags/' + name)],
    define: { TEAM_LOGOS: JSON.stringify(logos), COUNTRY_FLAGS: JSON.stringify(flags) },
    outdir: 'dist/client',
    loader: { '.html': 'copy', '.css': 'copy', '.png': 'copy' },
    bundle: true, minify: true, format: 'esm', platform: 'browser',
  },
  {
    entryPoints: ['server/index.js'], outfile: 'dist/server/index.cjs', bundle: true,
    platform: 'node', format: 'cjs', target: 'node24', metafile: true,
    plugins: [{
      name: 'verify-server-bundle',
      setup(builder) {
        builder.onEnd(({ metafile }) => {
          if (!metafile) return;
          const unresolved = Object.values(metafile.outputs).flatMap(output => output.imports)
            .filter(entry => entry.external && !isBuiltin(entry.path));
          return {
            errors: unresolved.map(entry => ({ text: 'Unbundled Devvit server import: ' + entry.path })),
          };
        });
      },
    }],
  },
];

if (process.argv.includes('--watch')) {
  const watchers = await Promise.all(builds.map(options => context(options)));
  await Promise.all(watchers.map(watcher => watcher.watch()));
} else {
  await Promise.all(builds.map(options => build(options)));
}
