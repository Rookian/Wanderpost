'use strict';
// Writing files safely: atomic writes, retries while Windows holds a file, and one
// read-modify-write at a time per file.
const crypto = require('crypto');
const fsp = require('fs/promises');
const path = require('path');

// Writes a whole file through a temporary one and a rename, so a crash never leaves half
// a file. Each write has its own temporary name. On Windows a rename can fail for a
// moment while a virus scanner or Google Drive holds the file: it is tried again.
async function renameRetry(from, to) {
  for (let i = 0; ; i++) {
    try { return await fsp.rename(from, to); } catch (err) {
      if (i >= 8 || !['EPERM', 'EBUSY', 'EACCES'].includes(err.code)) {
        await fsp.rm(from, { force: true }).catch(() => {});
        throw err;
      }
      await new Promise(r => setTimeout(r, 50 * 2 ** Math.min(i, 5)));
    }
  }
}

async function writeFileAtomic(file, content, encoding) {
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  await fsp.writeFile(tmp, content, encoding);
  await renameRetry(tmp, file);
}

async function writeJsonAtomic(file, data) {
  await writeFileAtomic(file, JSON.stringify(data, null, 2));
}

// One read-modify-write at a time per file: requests come in parallel (keys pressed
// quickly, publishing while the user ticks a post), and the later write would otherwise
// overwrite the earlier one.
const fileLocks = new Map();

function withLock(file, fn) {
  const key = path.resolve(file).toLowerCase();
  const prev = fileLocks.get(key) || Promise.resolve();
  const run = prev.catch(() => {}).then(fn);
  const tail = run.catch(() => {});
  fileLocks.set(key, tail);
  tail.then(() => { if (fileLocks.get(key) === tail) fileLocks.delete(key); });
  return run;
}

module.exports = { renameRetry, writeFileAtomic, writeJsonAtomic, withLock };
