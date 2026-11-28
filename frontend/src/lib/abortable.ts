import axios from 'axios';

/**
 * True when the error is just a request cancelled on purpose (AbortController),
 * for example because the user changed period before the response arrived.
 * It is not a failure: no error is shown and the state is not cleared.
 */
export function isRequestCanceled(error: unknown): boolean {
  return axios.isCancel(error);
}
