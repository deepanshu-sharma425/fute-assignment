/** An error that is safe to show to the user, with its HTTP status. */
export class AppError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

// Another organisation's record and a non-existent one look identical, so ids cannot be probed.
export const notFound = (what: string) =>
  new AppError(404, 'not_found', `${what} was not found in your organisation.`);
export const forbidden = (message: string) => new AppError(403, 'forbidden', message);
export const invalid = (message: string) => new AppError(422, 'invalid', message);
export const conflict = (message: string) => new AppError(409, 'conflict', message);
