import { describe, expect, it } from 'vitest';
import { isTransientMistralFileError } from '@/lib/mistral-ocr-errors';

describe('isTransientMistralFileError', () => {
  it('matches Mistral Files 404 messages from the two batch-import failures', () => {
    expect(isTransientMistralFileError('File not found')).toBe(true);
    expect(isTransientMistralFileError('No file matches the given query')).toBe(true);
    expect(
      isTransientMistralFileError(
        'Mistral laikinai nerado įkelto PDF. Bandykite šį failą importuoti dar kartą.'
      )
    ).toBe(true);
  });

  it('does not treat extraction failures as transient file errors', () => {
    expect(isTransientMistralFileError('Nepavyko ištraukti privalomų laukų (tiekėjas arba suma)')).toBe(
      false
    );
  });
});
