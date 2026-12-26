import { ApiError, OfflineError } from '../lib/api/errors';
import { PickError } from '../lib/pickFiles';

/** What came of reading a photo or a PDF, said under it. */
export type Outcome = { tone: 'info' | 'soon' | 'late'; words: string; canRetry?: boolean };

export function failedReading(
  error: unknown,
  what: 'photo' | 'file',
  fields: 'numbers' | 'details',
): Outcome {
  if (error instanceof PickError) return { tone: 'late', words: error.message };
  if (error instanceof OfflineError) {
    return {
      tone: 'soon',
      words: `Reading a ${what} needs a signal. Type the ${fields} in, or try again when you have one.`,
      canRetry: true,
    };
  }
  return {
    tone: 'late',
    words: `The ${what} could not be read. Try again, or type the ${fields} in.`,
    canRetry: error instanceof ApiError,
  };
}
