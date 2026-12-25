/** Default byte limit for an outbound HTTP response body. @public */
export const DEFAULT_MAX_FETCH_RESPONSE_BYTES = 4 * 1024 * 1024;

/** Minimum allowed value for `maxFetchResponseBytes`. @public */
export const MIN_MAX_FETCH_RESPONSE_BYTES = 1024;

/** Maximum allowed value for `maxFetchResponseBytes`. @public */
export const MAX_MAX_FETCH_RESPONSE_BYTES = 64 * 1024 * 1024;
