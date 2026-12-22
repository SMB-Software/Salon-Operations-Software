import { describe, expect, it } from 'vitest';
import {
  advancesStatus,
  chooseChannel,
  DEFAULT_TEMPLATES,
  defaultTemplate,
  describeSegmentRules,
  inQuietHours,
  isOptOutReply,
  MESSAGE_EVENT_DEFINITIONS,
  MESSAGE_EVENTS,
  type MessageChannel,
  minutesUntilQuietEnds,
  normaliseChannelOrder,
  renderTemplate,
  resolveLocale,
  smsLength,
  templatePlaceholders,
  unknownPlaceholders,
  validateSegmentRules,
} from './messaging.js';
import { SUPPORTED_LOCALES } from './locales.js';

const ALL = new Set<MessageChannel>(['SMS', 'WHATSAPP', 'EMAIL']);
const ORDER: MessageChannel[] = ['WHATSAPP', 'SMS', 'EMAIL'];

describe('templates', () => {
  it('has a built-in template for every event and locale, using only allowed placeholders', () => {
    for (const event of MESSAGE_EVENTS) {
      for (const locale of SUPPORTED_LOCALES) {
        const t = DEFAULT_TEMPLATES[event][locale];
        const allowed = MESSAGE_EVENT_DEFINITIONS[event].variables;
        for (const text of [t.short, t.subject, t.email]) {
          expect(text.length, `${event} ${locale}`).toBeGreaterThan(10);
          expect(unknownPlaceholders(text, allowed), `${event} ${locale}`).toEqual([]);
        }
      }
    }
  });

  it('picks the short text for SMS and WhatsApp and subject + body for email', () => {
    expect(defaultTemplate('appointment.reminder', 'SMS', 'en-LK').subject).toBeNull();
    const email = defaultTemplate('appointment.reminder', 'EMAIL', 'si-LK');
    expect(email.subject).toContain('{{date}}');
    expect(email.body).toContain('ආයුබෝවන්');
  });

  it('falls back by language, then to English', () => {
    expect(resolveLocale('si')).toBe('si-LK');
    expect(resolveLocale('TA-lk')).toBe('ta-LK');
    expect(resolveLocale('fr-FR')).toBe('en-LK');
    expect(resolveLocale(null)).toBe('en-LK');
  });

  it('fills placeholders and tidies what missing values leave behind', () => {
    expect(
      renderTemplate('Hi {{ firstName }}, see you at {{time}} ({{branchPhone}}).', {
        firstName: 'Nimali',
        time: '10:30',
      }),
    ).toBe('Hi Nimali, see you at 10:30.');
    expect(renderTemplate('{{unknown}}Hello', {})).toBe('Hello');
  });

  it('lists placeholders once, in order, and flags unknown ones', () => {
    expect(templatePlaceholders('{{date}} {{time}} {{date}}')).toEqual(['date', 'time']);
    expect(unknownPlaceholders('{{date}} {{price}}', ['date'])).toEqual(['price']);
  });
});

describe('smsLength', () => {
  it('counts GSM-7 messages in parts of 160, then 153', () => {
    expect(smsLength('a'.repeat(160))).toEqual({ encoding: 'GSM-7', characters: 160, segments: 1 });
    expect(smsLength('a'.repeat(161)).segments).toBe(2);
    expect(smsLength('a'.repeat(306)).segments).toBe(2);
    expect(smsLength('a'.repeat(307)).segments).toBe(3);
  });

  it('counts extended characters twice', () => {
    expect(smsLength('€').characters).toBe(2);
  });

  it('sends Sinhala and Tamil as UCS-2: 70 characters, then 67', () => {
    const si = smsLength('ආයුබෝවන්');
    expect(si.encoding).toBe('UCS-2');
    expect(si.segments).toBe(1);
    expect(smsLength('அ'.repeat(71)).segments).toBe(2);
    expect(smsLength('').segments).toBe(0);
  });
});

describe('chooseChannel', () => {
  const recipient = {
    phone: '+94771234567',
    email: 'nimali@example.com',
    consent: { sms: true, whatsapp: false, email: true },
  };

  it('takes the first enabled channel the client agreed to and can be reached on', () => {
    expect(chooseChannel(ORDER, ALL, recipient)).toEqual({
      channel: 'SMS',
      address: '+94771234567',
    });
    expect(chooseChannel(['EMAIL', 'SMS'], ALL, recipient)).toEqual({
      channel: 'EMAIL',
      address: 'nimali@example.com',
    });
  });

  it('never chooses a channel without consent', () => {
    const none = { ...recipient, consent: { sms: false, whatsapp: false, email: false } };
    expect(chooseChannel(ORDER, ALL, none)).toEqual({ channel: null, reason: 'NO_CONSENT' });
    // Consent only on a channel the business turned off.
    expect(
      chooseChannel(ORDER, new Set(['EMAIL']), {
        ...recipient,
        consent: { sms: true, whatsapp: true, email: false },
      }),
    ).toEqual({ channel: null, reason: 'NO_CONSENT' });
  });

  it('says why nothing was chosen', () => {
    expect(chooseChannel(ORDER, new Set(), recipient)).toEqual({
      channel: null,
      reason: 'CHANNEL_DISABLED',
    });
    expect(
      chooseChannel(ORDER, ALL, {
        ...recipient,
        phone: null,
        consent: { sms: true, whatsapp: true, email: false },
      }),
    ).toEqual({ channel: null, reason: 'NO_ADDRESS' });
  });

  it('normalises a channel order', () => {
    expect(normaliseChannelOrder(['EMAIL', 'EMAIL', 'FAX'])).toEqual(['EMAIL', 'SMS', 'WHATSAPP']);
  });
});

describe('quiet hours', () => {
  it('handles ranges that wrap past midnight', () => {
    const start = 21 * 60;
    const end = 8 * 60;
    expect(inQuietHours(22 * 60, start, end)).toBe(true);
    expect(inQuietHours(7 * 60, start, end)).toBe(true);
    expect(inQuietHours(8 * 60, start, end)).toBe(false);
    expect(inQuietHours(12 * 60, start, end)).toBe(false);
    expect(minutesUntilQuietEnds(22 * 60, start, end)).toBe(600);
    expect(minutesUntilQuietEnds(12 * 60, start, end)).toBe(0);
  });

  it('treats missing or equal bounds as no quiet hours', () => {
    expect(inQuietHours(100, null, null)).toBe(false);
    expect(inQuietHours(100, 60, 60)).toBe(false);
    expect(inQuietHours(100, 60, 120)).toBe(true);
  });
});

describe('provider receipts', () => {
  it('only move a message forward', () => {
    expect(advancesStatus('SENT', 'DELIVERED')).toBe(true);
    expect(advancesStatus('DELIVERED', 'READ')).toBe(true);
    expect(advancesStatus('READ', 'DELIVERED')).toBe(false);
    expect(advancesStatus('DELIVERED', 'SENT')).toBe(false);
    expect(advancesStatus('SENT', 'FAILED')).toBe(true);
    expect(advancesStatus('DELIVERED', 'FAILED')).toBe(false);
    expect(advancesStatus('SKIPPED', 'DELIVERED')).toBe(false);
  });
});

describe('opt-out replies', () => {
  it('recognises STOP and friends, ignoring case and punctuation', () => {
    for (const reply of ['STOP', 'stop', ' Stop! ', 'unsubscribe', 'S.T.O.P']) {
      expect(isOptOutReply(reply), reply).toBe(true);
    }
    for (const reply of ['Please stop by tomorrow', 'yes', '']) {
      expect(isOptOutReply(reply), reply).toBe(false);
    }
  });
});

describe('segment rules', () => {
  it('accepts sensible rules and describes them', () => {
    const rules = { lastVisitOlderThanDays: 60, minSpend: '5000', birthdayMonth: 3 };
    expect(validateSegmentRules(rules)).toEqual({});
    expect(describeSegmentRules(rules)).toEqual([
      'Last visit 60+ days ago',
      'Spent 5000+',
      'Birthday in March',
    ]);
    expect(describeSegmentRules({})).toEqual(['Every client']);
  });

  it('rejects impossible combinations and values', () => {
    expect(validateSegmentRules({ lastVisitOlderThanDays: 0 })).toHaveProperty(
      'lastVisitOlderThanDays',
    );
    expect(
      validateSegmentRules({ lastVisitOlderThanDays: 90, lastVisitWithinDays: 30 }),
    ).toHaveProperty('lastVisitWithinDays');
    expect(validateSegmentRules({ neverVisited: true, minVisits: 2 })).toHaveProperty(
      'neverVisited',
    );
    expect(validateSegmentRules({ minSpend: '12.345' })).toHaveProperty('minSpend');
    expect(validateSegmentRules({ birthdayMonth: 13 })).toHaveProperty('birthdayMonth');
  });
});
