'use strict';
// What depends on the operating system: running tools, finding ffmpeg, opening folders
// and the browser, the Windows folder dialog.
const fs = require('fs');
const path = require('path');
const { execFile, spawn } = require('child_process');
const { logOnce } = require('./log');

const APP_DIR = path.join(__dirname, '..');

// ---------- platform ----------
// Wanderpost is made for Windows; elsewhere (the tests on Linux) these fall back to the
// system's own tools or say plainly that they need Windows, instead of crashing.
const IS_WINDOWS = process.platform === 'win32';

// Opens a folder or a web address in Explorer / the default browser.
function reveal(target) {
  const [cmd, args] = IS_WINDOWS ? ['explorer.exe', [target]]
    : process.platform === 'darwin' ? ['open', [target]] : ['xdg-open', [target]];
  try {
    spawn(cmd, args, { detached: true, stdio: 'ignore' }).on('error', err => logOnce(`could not open ${cmd}`, err)).unref();
  } catch (err) {
    logOnce(`could not open ${cmd}`, err);
  }
}

function run(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { maxBuffer: 16 * 1024 * 1024, windowsHide: true, ...opts }, (err, stdout, stderr) => {
      if (err) { err.stderr = stderr; reject(err); } else resolve(stdout);
    });
  });
}

const toolCache = {};

// Looks on PATH first, then in the places winget puts ffmpeg, so a fresh
// install works without restarting Windows. (On Linux, where the tests run in CI,
// the plain name on PATH.)
function tool(name) {
  if (toolCache[name]) return toolCache[name];
  const exe = process.platform === 'win32' ? name + '.exe' : name;
  const dirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  const local = process.env.LOCALAPPDATA;
  if (local) dirs.push(path.join(local, 'Microsoft', 'WinGet', 'Links'));
  dirs.push(APP_DIR, path.join(APP_DIR, 'ffmpeg', 'bin'));
  for (const d of dirs) {
    const p = path.join(d, exe);
    if (fs.existsSync(p)) return (toolCache[name] = p);
  }
  if (local) {
    const pkgs = path.join(local, 'Microsoft', 'WinGet', 'Packages');
    try {
      for (const pkg of fs.readdirSync(pkgs)) {
        if (!/ffmpeg/i.test(pkg)) continue;
        for (const sub of fs.readdirSync(path.join(pkgs, pkg))) {
          const p = path.join(pkgs, pkg, sub, 'bin', exe);
          if (fs.existsSync(p)) return (toolCache[name] = p);
        }
      }
    } catch { /* no winget packages */ }
  }
  return null;
}

// Deletes a file the way Explorer does: into the Recycle Bin, so it can be restored from
// there. The path goes over in an environment variable (see pickFolderScript).
// The Recycle Bin is an outside system like WhatsApp: the tests replace it with a folder
// (WANDERPOST_FAKE_TRASH), the same on every system.
async function toTrash(file) {
  const fake = process.env.WANDERPOST_FAKE_TRASH;
  if (fake) {
    await fs.promises.mkdir(fake, { recursive: true });
    await fs.promises.rename(file, path.join(fake, `${Date.now()}-${path.basename(file)}`));
    return;
  }
  if (!IS_WINDOWS) throw new Error('Deleting files needs Windows (the Recycle Bin)');
  await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    'Add-Type -AssemblyName Microsoft.VisualBasic; [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($env:WP_TRASH_FILE, ' +
    "'OnlyErrorDialogs', 'SendToRecycleBin')"], { env: { ...process.env, WP_TRASH_FILE: file } });
  if (fs.existsSync(file)) throw new Error('Windows did not move the file to the Recycle Bin');
}

// Windows won't let a background process put a window in front of the browser,
// so the dialog gets an invisible always-on-top owner; owned windows stay above
// their owner. Only one dialog at a time: repeated clicks wait for the same one.
// The folder dialog runs in PowerShell. The start folder and the description are handed
// over in environment variables, never written into the script: PowerShell treats
// typographic quotes (’) as quotes too, so escaping can't make a path safe.
function pickFolderScript() {
  return [
    '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
    'Add-Type -AssemblyName System.Windows.Forms, System.Drawing',
    '$d = New-Object System.Windows.Forms.FolderBrowserDialog',
    '$d.Description = $env:WP_PICK_DESCRIPTION',
    '$d.ShowNewFolderButton = $env:WP_PICK_NEW -eq "1"',
    'if ($env:WP_PICK_START) { $d.SelectedPath = $env:WP_PICK_START }',
    '$owner = New-Object System.Windows.Forms.Form',
    '$owner.TopMost = $true',
    '$owner.ShowInTaskbar = $false',
    "$owner.FormBorderStyle = 'None'",
    "$owner.StartPosition = 'CenterScreen'",
    '$owner.Size = New-Object System.Drawing.Size(1, 1)',
    '$owner.Opacity = 0',
    '$owner.Show()',
    '$owner.Activate()',
    "$picked = if ($d.ShowDialog($owner) -eq 'OK') { $d.SelectedPath }",
    '$owner.Close()',
    '$picked',
  ].join('; ');
}

module.exports = {
  toTrash, IS_WINDOWS, reveal, run, tool, pickFolderScript };
