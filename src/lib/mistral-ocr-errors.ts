export function isTransientMistralFileError(message: string): boolean {
  return /file not found|no file matches the given query|laikinai nerado/i.test(message);
}

export const TRANSIENT_MISTRAL_FILE_ERROR_LT =
  'Mistral laikinai nerado įkelto PDF. Bandykite šį failą importuoti dar kartą.';
