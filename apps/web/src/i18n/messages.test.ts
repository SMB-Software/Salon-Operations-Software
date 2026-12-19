import { describe, expect, it } from 'vitest';
import enLK from './messages/en-LK.json';
import { messagesFor, resolveLocale } from './messages';

describe('messages', () => {
  it('falls back to English for untranslated strings', () => {
    expect(messagesFor('si-LK').nav.dashboard).toBe(enLK.nav.dashboard);
    expect(messagesFor('ta-LK')).toEqual(enLK);
  });

  it('resolves the user language, then the business default', () => {
    expect(resolveLocale('ta-LK', 'si-LK')).toBe('ta-LK');
    expect(resolveLocale(null, 'si-LK')).toBe('si-LK');
    expect(resolveLocale('fr-FR', undefined)).toBe('en-LK');
  });
});
