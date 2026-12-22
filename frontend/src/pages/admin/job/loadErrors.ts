import axios from "axios";

const NOT_FOUND = 404;
const UNPROCESSABLE = 422;

/**
 * True when the server said the thing does not exist (404, or 422 for a
 * malformed id). Anything else (network, 5xx) is a failure worth retrying,
 * never "not found". One check for the job and for a deep-linked candidate.
 */
export function isNotFoundError(err: unknown): boolean {
  const status = axios.isAxiosError(err) ? err.response?.status : undefined;
  return status === NOT_FOUND || status === UNPROCESSABLE;
}
