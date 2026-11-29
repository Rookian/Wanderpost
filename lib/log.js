'use strict';
// Console messages for problems the app works around (see TD-06).

// For fallbacks that keep the app going: say once per kind of problem what went wrong,
// so it can be found in the console (TD-06), without flooding it.
const logged = new Set();

function logOnce(context, err) {
  const msg = `${context}: ${err && err.message ? err.message : err}`;
  if (logged.has(msg)) return;
  logged.add(msg);
  console.warn(`[wanderpost] ${msg}`);
}

// For reading a file that may simply not be there yet: anything else (broken JSON, no
// access) is worth a line in the console.
function logUnlessMissing(context, err) {
  if (!err || err.code !== 'ENOENT') logOnce(context, err);
}

module.exports = { logOnce, logUnlessMissing };
