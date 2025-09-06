// @ts-check

export class HttpError extends Error {
  /** @type {number} */
  status;
  /** @type {string | undefined} */
  code;

  /**
   * @param {number} status
   * @param {string} message
   * @param {string} [code]
   */
  constructor(status, message, code) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    if (code) this.code = code;
  }
}

/** Convenience factory */
export const createError = (status, message, code) => new HttpError(status, message, code);
