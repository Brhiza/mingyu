import { type Method } from './core';
import { runCli } from './cli-runner';
import { installBrokenPipeHandler } from './lib/cli-options';

declare const __MINGYU_CLI_METHODS__: readonly Method[] | undefined;

const availableMethods = typeof __MINGYU_CLI_METHODS__ === 'undefined' ? undefined : __MINGYU_CLI_METHODS__;

let stdoutBroken = false;
installBrokenPipeHandler(process.stdout, () => { stdoutBroken = true; });
installBrokenPipeHandler(process.stderr);

runCli(process.argv.slice(2), {
  availableMethods,
  stdout: (chunk) => {
    if (!stdoutBroken) process.stdout.write(chunk);
  },
}).then((exitCode) => {
  if (exitCode !== 0) process.exitCode = exitCode;
});
