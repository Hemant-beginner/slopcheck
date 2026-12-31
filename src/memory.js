'use strict';
// 15.7.0: a memory ceiling, written down.
//
// Time had a guard; memory had a number nobody wrote down, and a tool that dies
// at eighty thousand names is a tool a monorepo cannot use. Two numbers, both
// measured from the process itself:
//
//   - bytes per name: what the scan holds beyond the runtime it started with,
//     divided by the names it judged;
//   - window bytes: the JSON size of the answers held at once in the largest
//     window. This is the number the window exists to bound, and it is the one
//     that grows when the window is raised.
//
// The ceilings are set well above the measurement on purpose, the way the time
// guard is: a test that fails on a slow or busy machine teaches people to ignore
// it. They are documented in docs/PERFORMANCE.md.
const BUDGET = {
  // Measured at 15.7.0 on a 5,000-name lock: 1,251 to 1,699 bytes per name at the
  // default window, across runs. The ceiling is several times that, so only a
  // change in the shape of the work fails it, not a busy machine.
  bytesPerName: 5000,
  // One window of answers, as JSON. The default window (200 names) holds 0.1 MB;
  // the widest the flags allow (--jobs 64, a 6,400-name window) holds 1.7 MB and
  // is over this ceiling, which is what the guard is for.
  windowBytes: 1024 * 1024
};

function reading({ heapPeak = 0, heapStart = 0, names = 0, window = 0, windowBytes = 0 } = {}) {
  const grown = Math.max(0, heapPeak - heapStart);
  return {
    heapPeak,
    heapStart,
    names,
    window,
    windowBytes,
    bytesPerName: names ? Math.round(grown / names) : 0
  };
}

// Which ceiling a reading crosses, if any. An empty list is a pass.
function overBudget(r) {
  const over = [];
  if (r.bytesPerName > BUDGET.bytesPerName) {
    over.push('bytes per name ' + r.bytesPerName + ' is past the ' + BUDGET.bytesPerName + ' ceiling');
  }
  if (r.windowBytes > BUDGET.windowBytes) {
    over.push('one window holds ' + mb(r.windowBytes) + ' MB of answers, past the ' +
      mb(BUDGET.windowBytes) + ' MB ceiling');
  }
  return over;
}

function mb(bytes) {
  return (bytes / 1048576).toFixed(1);
}

function describe(r) {
  return 'memory: peak ' + mb(r.heapPeak) + ' MB heap, baseline ' + mb(r.heapStart) + ' MB, ' +
    r.bytesPerName + ' bytes per name over ' + r.names + ' name(s), window ' + r.window +
    ' holding ' + mb(r.windowBytes) + ' MB of answers';
}

module.exports = { BUDGET, reading, overBudget, describe, mb };
