// Forces the DSH process probe to fail so CLI tests can exercise the "unknown" branch
// without depending on whether DSH is really running on this machine.
import { createRequire, syncBuiltinESMExports } from 'node:module';

const require = createRequire(import.meta.url);
const childProcess = require('node:child_process');
const originalExecFileSync = childProcess.execFileSync;

childProcess.execFileSync = (file, ...rest) => {
  if (file === 'tasklist') throw new Error('tasklist unavailable in test');
  return originalExecFileSync(file, ...rest);
};
syncBuiltinESMExports();
