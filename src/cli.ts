import { type Method } from './core';
import { runCli } from './cli-runner';

declare const __MINGYU_CLI_METHODS__: readonly Method[] | undefined;

const availableMethods = typeof __MINGYU_CLI_METHODS__ === 'undefined' ? undefined : __MINGYU_CLI_METHODS__;

runCli(process.argv.slice(2), { availableMethods }).then((exitCode) => {
  if (exitCode !== 0) process.exitCode = exitCode;
});
