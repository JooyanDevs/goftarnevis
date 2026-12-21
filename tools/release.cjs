// Publish the built installer + latest.json to GitHub Releases (auto-update feed) and GitLab.
// Usage: node tools/release.cjs ["release notes"]
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const GREEN = '\x1b[32m'; const RESET = '\x1b[0m';
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'app', 'package.json'), 'utf8'));
const version = pkg.version;
const tag = 'v' + version;
const installer = path.join(ROOT, 'dist', 'installer', `GoftarNevis-Setup-${version}.exe`);
const manifest = path.join(ROOT, 'dist', 'installer', 'latest.json');
const notes = process.argv[2] || `گفتارنویس ${version} — نسخهٔ تازه با موتور TinyASR تلگرام، تبدیل فایل و صدای زنده به متن، بسته‌های زبانی و به‌روزرسانی خودکار.`;
if (!fs.existsSync(installer) || !fs.existsSync(manifest)) { console.error('Run node tools/build.cjs first'); process.exit(1); }

function run(cmd, args, opts = {}) {
  console.log(`> ${cmd} ${args.join(' ')}`);
  const r = spawnSync(cmd, args, { stdio: 'inherit', cwd: ROOT, ...opts });
  if (r.status !== 0) { console.error(`FAILED: ${cmd} (${r.status})`); process.exit(r.status || 1); }
}

// 1) commit + push source + tag to GitHub and GitLab (remotes: origin=GitHub, gitlab=GitLab when present)
const remotes = spawnSync('git', ['remote'], { cwd: ROOT, encoding: 'utf8' }).stdout.split(/\s+/).filter(Boolean);
if (remotes.length) {
  run('git', ['add', '--', '.gitignore', 'LICENSE', 'README.md', 'PRODUCT.md', 'DESIGN.md', 'docs', 'app', 'tools', 'installer', 'tests']);
  const st = spawnSync('git', ['status', '--porcelain'], { cwd: ROOT, encoding: 'utf8' }).stdout.trim();
  if (st) run('git', ['commit', '-m', `release: ${tag}`]);
  for (const remote of remotes) run('git', ['push', remote, 'HEAD:main']);
  try { spawnSync('git', ['tag', '-f', tag], { cwd: ROOT, stdio: 'inherit' }); } catch {}
  for (const remote of remotes) { const r = spawnSync('git', ['push', '--force', remote, tag], { cwd: ROOT, stdio: 'inherit' }); if (r.status !== 0) console.warn('tag push failed on ' + remote + ' (continuing to GitHub release)'); }
}

// 2) GitHub release with installer + manifest (this is what the auto-updater reads)
const view = spawnSync('gh', ['release', 'view', tag, '--repo', 'JooyanDevs/goftarnevis'], { cwd: ROOT, encoding: 'utf8' });
if (view.status === 0) {
  run('gh', ['release', 'upload', tag, installer, manifest, '--repo', 'JooyanDevs/goftarnevis', '--clobber']);
} else {
  const notesFile = path.join(ROOT, 'dist', 'release-notes.md');
  fs.writeFileSync(notesFile, notes, 'utf8');
  run('gh', ['release', 'create', tag, installer, manifest, '--repo', 'JooyanDevs/goftarnevis', '--title', `گفتارنویس ${version}`, '--notes-file', notesFile, '--latest']);
}
console.log(GREEN + `released ${tag}` + RESET);
