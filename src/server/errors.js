/** A problem the person can fix. Its message is shown to them as written. */
export class UserError extends Error {
  /** @param {{ confirm?: string }} [options] confirm: label of a "do it anyway" button */
  constructor(message, options = {}) {
    super(message);
    this.name = 'UserError';
    this.confirm = options.confirm;
  }
}

const isUniqueViolation = (error) => (error?.code ?? error?.cause?.code) === '23505';

/** Run work, turning a duplicate-value error from the database into a readable message. */
export async function uniqueOr(message, work) {
  try {
    return await work();
  } catch (error) {
    if (isUniqueViolation(error)) throw new UserError(message);
    throw error;
  }
}
