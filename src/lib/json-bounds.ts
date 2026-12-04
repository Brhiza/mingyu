import { checkRemoteRequestStructure } from '../core/worker-budget';

export { checkRemoteJsonPrefix, RemoteInputStructureError } from '../core/worker-budget';

/** Apply the remote request limits, with the saved-chart allowance where applicable. */
export function checkRemoteJsonStructure(value: unknown, snapshot?: readonly string[] | 'root') {
  if (snapshot === 'root') {
    checkRemoteRequestStructure({ result: value }, ['result']);
  } else {
    checkRemoteRequestStructure(value, snapshot);
  }
}
