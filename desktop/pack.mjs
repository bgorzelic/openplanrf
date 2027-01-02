// Puts the built planner and importer into the desktop app and packages it for this computer's system.
// Usage: node pack.mjs <version, like 0.4.0 or v0.4.0> [electron-builder options, like --dir]
// Needs explorer/openplan-explorer.html, importer/openplan-importer.html and LICENSES.txt (scripts/third-party-licenses.mjs) at the repository root.
import { build } from 'electron-builder';
import { copyFileSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const here = import.meta.dirname, root = join(here, '..'), [given = '', ...options] = process.argv.slice(2), version = given.replace(/^v/, '');
if (!/^\d+\.\d+\.\d+(-[\w.]+)?$/.test(version)) { console.error('usage: node pack.mjs <version> [--dir]'); process.exit(1); }
rmSync(join(here, 'pages'), { recursive: true, force: true }); mkdirSync(join(here, 'pages'));
for (const [from, to] of [['explorer/openplan-explorer.html', 'planner.html'], ['importer/openplan-importer.html', 'importer.html'], ['LICENSES.txt', 'LICENSES.txt']]) {
  if (!existsSync(join(root, from))) { console.error(`${from} is missing: build it first`); process.exit(1); }
  copyFileSync(join(root, from), join(here, 'pages', to));
}

const both = (...targets) => targets.map((target) => ({ target, arch: ['x64', 'arm64'] }));
await build({
  projectDir: here,
  publish: 'never',
  dir: options.includes('--dir'),
  config: {
    appId: 'com.openplanrf.desktop',
    productName: 'OpenplanRF',
    copyright: 'OpenplanRF contributors, AGPL-3.0-only',
    extraMetadata: { version },
    publish: null, // the app does not update itself, so no update files
    files: ['main.js', 'rules.js', 'pages/**'],
    directories: { buildResources: 'build', output: 'dist' },
    artifactName: 'openplanrf-${os}-${arch}.${ext}', // no version in the name, so a "latest" link keeps working
    electronLanguages: ['en-US', 'en'],
    // Closes the ways another program could use the app to run its own code.
    electronFuses: { runAsNode: false, enableNodeOptionsEnvironmentVariable: false, enableNodeCliInspectArguments: false, enableEmbeddedAsarIntegrityValidation: true, onlyLoadAppFromAsar: true },
    win: { target: both('nsis', 'zip'), artifactName: 'openplanrf-windows-${arch}.${ext}' },
    nsis: { oneClick: false, perMachine: false, allowToChangeInstallationDirectory: true, artifactName: 'openplanrf-windows-${arch}-setup.${ext}', buildUniversalInstaller: false },
    // "-" signs for this machine only. Apple silicon refuses an app with no signature at all. It does not stop Apple's warning: that takes a paid developer account.
    mac: { target: both('dmg', 'zip'), identity: '-', hardenedRuntime: false, category: 'public.app-category.productivity' },
    toolsets: { appimage: '1.0.3' }, // the older format needs a library that Ubuntu no longer installs
    linux: { extraFiles: [{ from: 'build/openplanrf.sh', to: 'openplanrf.sh' }], syncDesktopName: true, target: ['deb', 'rpm', 'AppImage', 'tar.gz'].map((target) => ({ target, arch: ['x64'] })), category: 'Engineering', synopsis: 'Plan Wi-Fi for a building', maintainer: 'OpenplanRF contributors <20882185+bgorzelic@users.noreply.github.com>' },
  },
});
