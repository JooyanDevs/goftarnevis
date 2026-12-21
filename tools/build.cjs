// Build GoftarNevis: @electron/packager folder + Inno Setup installer + latest.json manifest.
// Usage: node tools/build.cjs [--skip-installer]
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const APP_DIR = path.join(ROOT, 'app');
const DIST = path.join(ROOT, 'dist');
const pkg = JSON.parse(fs.readFileSync(path.join(APP_DIR, 'package.json'), 'utf8'));
const version = pkg.version;
const skipInstaller = process.argv.includes('--skip-installer');
const REPO = 'JooyanDevs/goftarnevis';

function run(cmd, args, opts = {}) {
  console.log(`\n> ${cmd} ${args.join(' ')}`);
  const r = spawnSync(cmd, args, { stdio: 'inherit', ...opts });
  if (r.status !== 0) { console.error(`FAILED: ${cmd} (${r.status})`); process.exit(r.status || 1); }
}

async function main() {
  const appRequire = require('module').createRequire(path.join(APP_DIR, 'package.json'));
  const { packager } = appRequire('@electron/packager');
  const electronPkg = JSON.parse(fs.readFileSync(path.join(APP_DIR, 'node_modules', 'electron', 'package.json'), 'utf8'));
  fs.mkdirSync(DIST, { recursive: true });
  console.log(`Packaging GoftarNevis ${version} with Electron ${electronPkg.version} ...`);
  const out = await packager({
    dir: APP_DIR, out: DIST, name: 'GoftarNevis', platform: 'win32', arch: 'x64',
    electronVersion: electronPkg.version, overwrite: true, asar: false, prune: true,
    icon: path.join(APP_DIR, 'assets', 'icon.ico'),
    appVersion: version, buildVersion: version,
    appCopyright: 'Jooyan — GPL-3.0-or-later',
    win32metadata: {
      CompanyName: 'Jooyan', FileDescription: 'GoftarNevis — offline speech to text',
      ProductName: 'GoftarNevis', OriginalFilename: 'GoftarNevis.exe', InternalName: 'GoftarNevis',
    },
    ignore: [/^\/tests($|\/)/, /^\/\.git($|\/)/, /^\/node_modules($|\/)/, /^\/dist($|\/)/, /\.map$/],
    quiet: true,
  });
  console.log('Packaged to', out);
  const exeDir = path.join(DIST, 'GoftarNevis-win32-x64');
  if (!fs.existsSync(path.join(exeDir, 'GoftarNevis.exe'))) throw new Error('GoftarNevis.exe missing after packaging');
  const appFolderSize = dirSize(exeDir);
  console.log(`App folder size: ${(appFolderSize / 1048576).toFixed(1)} MB`);

  if (skipInstaller) return;
  const candidates = [
    process.env.ISCC,
    path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Inno Setup 6', 'ISCC.exe'),
    'C:\\Program Files (x86)\\Inno Setup 6\\ISCC.exe',
  ].filter(Boolean);
  const iscc = candidates.find((p) => fs.existsSync(p));
  if (!iscc) throw new Error('ISCC.exe (Inno Setup 6) not found; set ISCC env var');
  run(iscc, [`/DMyAppVersion=${version}`, path.join(ROOT, 'installer', 'GoftarNevis.iss')]);

  const installer = path.join(DIST, 'installer', `GoftarNevis-Setup-${version}.exe`);
  if (!fs.existsSync(installer)) throw new Error('installer missing: ' + installer);
  const buf = fs.readFileSync(installer);
  const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
  const manifest = {
    version,
    installerUrl: `https://github.com/${REPO}/releases/download/v${version}/GoftarNevis-Setup-${version}.exe`,
    sha256, size: buf.length,
    notes: `گفتارنویس ${version}`,
    builtAt: new Date().toISOString(),
  };
  fs.writeFileSync(path.join(DIST, 'installer', 'latest.json'), JSON.stringify(manifest, null, 2));
  console.log(`\nInstaller: ${installer}\n  size: ${(buf.length / 1048576).toFixed(1)} MB\n  sha256: ${sha256}`);
  fs.writeFileSync(path.join(DIST, 'build-info.json'), JSON.stringify({ version, sha256, size: buf.length, appFolderBytes: appFolderSize, builtAt: manifest.builtAt }, null, 2));
}
function dirSize(dir) {
  let n = 0;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) n += dirSize(p); else try { n += fs.statSync(p).size; } catch {}
  }
  return n;
}
main().catch((err) => { console.error(err); process.exit(1); });
