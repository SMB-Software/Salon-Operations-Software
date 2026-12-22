/**
 * Phase 8 — automation and integrations: customer messages (confirmations,
 * reminders, campaigns), their templates per locale, consent, delivery
 * tracking, customer segments and the staff inbox. Shared by the API (which
 * renders and sends) and the web app (which previews and edits), so a
 * template looks the same in the editor as on the client's phone.
 */
import { SUPPORTED_LOCALES, type SupportedLocale } from './locales.js';

// -----------------------------------------------------------------------------
// Channels, purposes, statuses
// -----------------------------------------------------------------------------

export const MESSAGE_CHANNELS = ['SMS', 'WHATSAPP', 'EMAIL'] as const;
export type MessageChannel = (typeof MESSAGE_CHANNELS)[number];

export const MESSAGE_CHANNEL_LABELS: Record<MessageChannel, string> = {
  SMS: 'SMS',
  WHATSAPP: 'WhatsApp',
  EMAIL: 'Email',
};

/**
 * TRANSACTIONAL messages are about the client's own bookings and purchases;
 * they need the client's consent to *appointment messages* on that channel.
 * MARKETING messages (campaigns) need *marketing* consent on that channel.
 * The two are recorded separately (docs/13-security-guidelines.md).
 */
export const MESSAGE_PURPOSES = ['TRANSACTIONAL', 'MARKETING'] as const;
export type MessagePurpose = (typeof MESSAGE_PURPOSES)[number];

/**
 * PENDING → SENDING → SENT → DELIVERED → READ, or FAILED. SKIPPED: never
 * sent, with a reason (no consent, no address...). CANCELLED: withdrawn
 * before sending (the appointment changed, the campaign was stopped).
 */
export const NOTIFICATION_STATUSES = [
  'PENDING',
  'SENDING',
  'SENT',
  'DELIVERED',
  'READ',
  'FAILED',
  'SKIPPED',
  'CANCELLED',
] as const;
export type NotificationStatus = (typeof NOTIFICATION_STATUSES)[number];

/** Statuses after which nothing more happens to a message (except provider receipts). */
export const FINAL_NOTIFICATION_STATUSES: readonly NotificationStatus[] = [
  'SENT',
  'DELIVERED',
  'READ',
  'FAILED',
  'SKIPPED',
  'CANCELLED',
];

/** The order a message's status moves in; provider receipts never move it back. */
const STATUS_RANK: Partial<Record<NotificationStatus, number>> = {
  SENT: 1,
  DELIVERED: 2,
  READ: 3,
};

/** Whether a provider receipt (`next`) should replace the current status. */
export function advancesStatus(current: NotificationStatus, next: NotificationStatus): boolean {
  if (next === 'FAILED') return current === 'SENT' || current === 'SENDING';
  const from = STATUS_RANK[current];
  const to = STATUS_RANK[next];
  return from !== undefined && to !== undefined && to > from;
}

export const SKIP_REASONS = [
  /** The client has not agreed to messages of this purpose on any usable channel. */
  'NO_CONSENT',
  /** No phone number or email for the channels the client agreed to. */
  'NO_ADDRESS',
  /** The business has turned this channel off, or the platform has no provider for it. */
  'CHANNEL_DISABLED',
  /** A walk-in without a client profile, or a deleted profile. */
  'NO_CUSTOMER',
  /** Too late to be useful (e.g. a reminder for an appointment that has started). */
  'EXPIRED',
] as const;
export type SkipReason = (typeof SKIP_REASONS)[number];

export const SKIP_REASON_LABELS: Record<SkipReason, string> = {
  NO_CONSENT: 'No consent',
  NO_ADDRESS: 'No phone or email',
  CHANNEL_DISABLED: 'Channel turned off',
  NO_CUSTOMER: 'No client profile',
  EXPIRED: 'Too late to send',
};

/** Consent per channel (marketing or appointment messages). */
export interface ChannelConsent {
  sms: boolean;
  whatsapp: boolean;
  email: boolean;
}

export const CHANNEL_CONSENT_KEY: Record<MessageChannel, keyof ChannelConsent> = {
  SMS: 'sms',
  WHATSAPP: 'whatsapp',
  EMAIL: 'email',
};

// -----------------------------------------------------------------------------
// Events and templates
// -----------------------------------------------------------------------------

/** Placeholders a template may use, `{{name}}`. Each event allows a subset. */
export const TEMPLATE_VARIABLES = [
  'customerName',
  'firstName',
  'businessName',
  'branchName',
  'branchPhone',
  'date',
  'time',
  'services',
  'staff',
  'itemName',
  /** A link for the client to act on (the booking page, Phase 9). */
  'link',
] as const;
export type TemplateVariable = (typeof TEMPLATE_VARIABLES)[number];
export type TemplateValues = Partial<Record<TemplateVariable, string>>;

export const MESSAGE_EVENTS = [
  'appointment.confirmation',
  'appointment.rescheduled',
  'appointment.cancelled',
  'appointment.reminder',
  'package.expiring',
  'membership.expiring',
  'waitlist.slot-available',
] as const;
export type MessageEvent = (typeof MESSAGE_EVENTS)[number];

export interface MessageEventDefinition {
  label: string;
  description: string;
  /**
   * In order: WhatsApp templates are approved by Meta with numbered
   * parameters ({{1}}, {{2}}...), sent in this order.
   */
  variables: readonly TemplateVariable[];
}

const APPOINTMENT_VARIABLES = [
  'customerName',
  'businessName',
  'date',
  'time',
  'services',
  'branchName',
  'branchPhone',
  'staff',
  'firstName',
] as const satisfies readonly TemplateVariable[];

const EXPIRY_VARIABLES = [
  'customerName',
  'businessName',
  'itemName',
  'date',
  'branchName',
  'branchPhone',
  'firstName',
] as const satisfies readonly TemplateVariable[];

const WAITLIST_VARIABLES = [
  'customerName',
  'businessName',
  'services',
  'date',
  'branchName',
  'branchPhone',
  'link',
  'firstName',
] as const satisfies readonly TemplateVariable[];

export const MESSAGE_EVENT_DEFINITIONS: Record<MessageEvent, MessageEventDefinition> = {
  'appointment.confirmation': {
    label: 'Booking confirmation',
    description: 'Sent when an appointment is booked (not for walk-ins).',
    variables: APPOINTMENT_VARIABLES,
  },
  'appointment.rescheduled': {
    label: 'Booking moved',
    description: 'Sent when an upcoming appointment moves to another time.',
    variables: APPOINTMENT_VARIABLES,
  },
  'appointment.cancelled': {
    label: 'Booking cancelled',
    description: 'Sent when an upcoming appointment is cancelled.',
    variables: APPOINTMENT_VARIABLES,
  },
  'appointment.reminder': {
    label: 'Appointment reminder',
    description: 'Sent the chosen number of hours before the appointment.',
    variables: APPOINTMENT_VARIABLES,
  },
  'package.expiring': {
    label: 'Package expiring',
    description: 'Sent a week before a package with sessions left expires.',
    variables: EXPIRY_VARIABLES,
  },
  'membership.expiring': {
    label: 'Membership ending',
    description: 'Sent a week before a membership ends.',
    variables: EXPIRY_VARIABLES,
  },
  'waitlist.slot-available': {
    label: 'Waitlist: a time opened up',
    description:
      'Sent to clients on the waitlist for a day when a booking that day is cancelled and their service fits.',
    variables: WAITLIST_VARIABLES,
  },
};

/** Variables a campaign message may use (it is about the client, not a booking). */
export const CAMPAIGN_VARIABLES = [
  'customerName',
  'firstName',
  'businessName',
] as const satisfies readonly TemplateVariable[];

export interface TemplateContent {
  /** Email only. */
  subject: string | null;
  body: string;
}

/** Longest template body accepted (an SMS of ten parts, a short email). */
export const TEMPLATE_BODY_MAX = 1600;
export const TEMPLATE_SUBJECT_MAX = 150;

type DefaultTemplates = Record<SupportedLocale, { short: string; subject: string; email: string }>;

/**
 * Built-in templates. A business overrides any of them per channel and
 * locale; SMS and WhatsApp use `short`, email uses `subject` and `email`.
 */
export const DEFAULT_TEMPLATES: Record<MessageEvent, DefaultTemplates> = {
  'appointment.confirmation': {
    'en-LK': {
      short:
        'Hi {{firstName}}, your {{businessName}} appointment is confirmed for {{date}} at {{time}} ({{services}}). {{branchName}} {{branchPhone}}',
      subject: 'Your appointment on {{date}} is confirmed',
      email:
        'Hi {{customerName}},\n\nYour appointment at {{businessName}} is confirmed.\n\nWhen: {{date}} at {{time}}\nWhat: {{services}}\nWith: {{staff}}\nWhere: {{branchName}}\n\nTo change it, call us on {{branchPhone}}.',
    },
    'si-LK': {
      short:
        'ආයුබෝවන් {{firstName}}, {{businessName}} හි ඔබගේ වෙන්කිරීම {{date}} {{time}} ට තහවුරු කර ඇත ({{services}}). {{branchName}} {{branchPhone}}',
      subject: '{{date}} දින ඔබගේ වෙන්කිරීම තහවුරුයි',
      email:
        'ආයුබෝවන් {{customerName}},\n\n{{businessName}} හි ඔබගේ වෙන්කිරීම තහවුරු කර ඇත.\n\nදිනය: {{date}} {{time}}\nසේවා: {{services}}\nකාර්ය මණ්ඩලය: {{staff}}\nස්ථානය: {{branchName}}\n\nවෙනස් කිරීමට {{branchPhone}} අමතන්න.',
    },
    'ta-LK': {
      short:
        'வணக்கம் {{firstName}}, {{businessName}} இல் உங்கள் முன்பதிவு {{date}} {{time}} க்கு உறுதிசெய்யப்பட்டது ({{services}}). {{branchName}} {{branchPhone}}',
      subject: '{{date}} அன்று உங்கள் முன்பதிவு உறுதிசெய்யப்பட்டது',
      email:
        'வணக்கம் {{customerName}},\n\n{{businessName}} இல் உங்கள் முன்பதிவு உறுதிசெய்யப்பட்டது.\n\nநாள்: {{date}} {{time}}\nசேவைகள்: {{services}}\nஊழியர்: {{staff}}\nஇடம்: {{branchName}}\n\nமாற்ற {{branchPhone}} ஐ அழைக்கவும்.',
    },
  },
  'appointment.rescheduled': {
    'en-LK': {
      short:
        'Hi {{firstName}}, your {{businessName}} appointment has moved to {{date}} at {{time}} ({{services}}). {{branchName}} {{branchPhone}}',
      subject: 'Your appointment has moved to {{date}}',
      email:
        'Hi {{customerName}},\n\nYour appointment at {{businessName}} has moved.\n\nNew time: {{date}} at {{time}}\nWhat: {{services}}\nWith: {{staff}}\nWhere: {{branchName}}\n\nQuestions? Call us on {{branchPhone}}.',
    },
    'si-LK': {
      short:
        '{{firstName}}, {{businessName}} හි ඔබගේ වෙන්කිරීම {{date}} {{time}} ට වෙනස් කර ඇත ({{services}}). {{branchName}} {{branchPhone}}',
      subject: 'ඔබගේ වෙන්කිරීම {{date}} දිනට වෙනස් කර ඇත',
      email:
        'ආයුබෝවන් {{customerName}},\n\n{{businessName}} හි ඔබගේ වෙන්කිරීම වෙනස් කර ඇත.\n\nනව වේලාව: {{date}} {{time}}\nසේවා: {{services}}\nකාර්ය මණ්ඩලය: {{staff}}\nස්ථානය: {{branchName}}\n\nප්‍රශ්න ඇත්නම් {{branchPhone}} අමතන්න.',
    },
    'ta-LK': {
      short:
        '{{firstName}}, {{businessName}} இல் உங்கள் முன்பதிவு {{date}} {{time}} க்கு மாற்றப்பட்டது ({{services}}). {{branchName}} {{branchPhone}}',
      subject: 'உங்கள் முன்பதிவு {{date}} க்கு மாற்றப்பட்டது',
      email:
        'வணக்கம் {{customerName}},\n\n{{businessName}} இல் உங்கள் முன்பதிவு மாற்றப்பட்டது.\n\nபுதிய நேரம்: {{date}} {{time}}\nசேவைகள்: {{services}}\nஊழியர்: {{staff}}\nஇடம்: {{branchName}}\n\nகேள்விகளுக்கு {{branchPhone}} ஐ அழைக்கவும்.',
    },
  },
  'appointment.cancelled': {
    'en-LK': {
      short:
        'Hi {{firstName}}, your {{businessName}} appointment on {{date}} at {{time}} has been cancelled. To book again call {{branchPhone}}.',
      subject: 'Your appointment on {{date}} was cancelled',
      email:
        'Hi {{customerName}},\n\nYour appointment at {{businessName}} on {{date}} at {{time}} ({{services}}) has been cancelled.\n\nTo book again, call us on {{branchPhone}}.',
    },
    'si-LK': {
      short:
        '{{firstName}}, {{date}} {{time}} ට තිබූ ඔබගේ {{businessName}} වෙන්කිරීම අවලංගු කර ඇත. නැවත වෙන්කිරීමට {{branchPhone}} අමතන්න.',
      subject: '{{date}} දින ඔබගේ වෙන්කිරීම අවලංගු කර ඇත',
      email:
        'ආයුබෝවන් {{customerName}},\n\n{{date}} {{time}} ට {{businessName}} හි තිබූ ඔබගේ වෙන්කිරීම ({{services}}) අවලංගු කර ඇත.\n\nනැවත වෙන්කිරීමට {{branchPhone}} අමතන්න.',
    },
    'ta-LK': {
      short:
        '{{firstName}}, {{date}} {{time}} க்கான உங்கள் {{businessName}} முன்பதிவு ரத்து செய்யப்பட்டது. மீண்டும் முன்பதிவு செய்ய {{branchPhone}} ஐ அழைக்கவும்.',
      subject: '{{date}} அன்று உங்கள் முன்பதிவு ரத்து செய்யப்பட்டது',
      email:
        'வணக்கம் {{customerName}},\n\n{{date}} {{time}} க்கான {{businessName}} முன்பதிவு ({{services}}) ரத்து செய்யப்பட்டது.\n\nமீண்டும் முன்பதிவு செய்ய {{branchPhone}} ஐ அழைக்கவும்.',
    },
  },
  'appointment.reminder': {
    'en-LK': {
      short:
        'Reminder: {{firstName}}, your {{businessName}} appointment is on {{date}} at {{time}} ({{services}}). {{branchName}} {{branchPhone}}',
      subject: 'Reminder: your appointment on {{date}} at {{time}}',
      email:
        'Hi {{customerName}},\n\nA reminder of your appointment at {{businessName}}.\n\nWhen: {{date}} at {{time}}\nWhat: {{services}}\nWith: {{staff}}\nWhere: {{branchName}}\n\nCan’t make it? Please call us on {{branchPhone}}.',
    },
    'si-LK': {
      short:
        'සිහිකැඳවීම: {{firstName}}, {{businessName}} හි ඔබගේ වෙන්කිරීම {{date}} {{time}} ට ({{services}}). {{branchName}} {{branchPhone}}',
      subject: 'සිහිකැඳවීම: {{date}} {{time}} ඔබගේ වෙන්කිරීම',
      email:
        'ආයුබෝවන් {{customerName}},\n\n{{businessName}} හි ඔබගේ වෙන්කිරීම පිළිබඳ සිහිකැඳවීමකි.\n\nදිනය: {{date}} {{time}}\nසේවා: {{services}}\nකාර්ය මණ්ඩලය: {{staff}}\nස්ථානය: {{branchName}}\n\nපැමිණීමට නොහැකි නම් {{branchPhone}} අමතන්න.',
    },
    'ta-LK': {
      short:
        'நினைவூட்டல்: {{firstName}}, உங்கள் {{businessName}} முன்பதிவு {{date}} {{time}} ({{services}}). {{branchName}} {{branchPhone}}',
      subject: 'நினைவூட்டல்: {{date}} {{time}} உங்கள் முன்பதிவு',
      email:
        'வணக்கம் {{customerName}},\n\n{{businessName}} இல் உங்கள் முன்பதிவு பற்றிய நினைவூட்டல்.\n\nநாள்: {{date}} {{time}}\nசேவைகள்: {{services}}\nஊழியர்: {{staff}}\nஇடம்: {{branchName}}\n\nவர முடியாவிட்டால் {{branchPhone}} ஐ அழைக்கவும்.',
    },
  },
  'package.expiring': {
    'en-LK': {
      short:
        'Hi {{firstName}}, your {{itemName}} package at {{businessName}} expires on {{date}} and still has sessions left. Book on {{branchPhone}}.',
      subject: 'Your {{itemName}} package expires on {{date}}',
      email:
        'Hi {{customerName}},\n\nYour {{itemName}} package at {{businessName}} expires on {{date}} and you still have sessions left.\n\nCall {{branchName}} on {{branchPhone}} to book them.',
    },
    'si-LK': {
      short:
        '{{firstName}}, {{businessName}} හි ඔබගේ {{itemName}} පැකේජය {{date}} දින කල් ඉකුත් වේ; තවමත් සැසි ඉතිරිව ඇත. වෙන්කිරීමට {{branchPhone}} අමතන්න.',
      subject: 'ඔබගේ {{itemName}} පැකේජය {{date}} දින කල් ඉකුත් වේ',
      email:
        'ආයුබෝවන් {{customerName}},\n\n{{businessName}} හි ඔබගේ {{itemName}} පැකේජය {{date}} දින කල් ඉකුත් වේ. ඔබට තවමත් සැසි ඉතිරිව ඇත.\n\nවෙන්කිරීමට {{branchName}} ({{branchPhone}}) අමතන්න.',
    },
    'ta-LK': {
      short:
        '{{firstName}}, {{businessName}} இல் உங்கள் {{itemName}} தொகுப்பு {{date}} அன்று காலாவதியாகும்; இன்னும் அமர்வுகள் உள்ளன. முன்பதிவுக்கு {{branchPhone}}.',
      subject: 'உங்கள் {{itemName}} தொகுப்பு {{date}} அன்று காலாவதியாகும்',
      email:
        'வணக்கம் {{customerName}},\n\n{{businessName}} இல் உங்கள் {{itemName}} தொகுப்பு {{date}} அன்று காலாவதியாகும். இன்னும் அமர்வுகள் மீதமுள்ளன.\n\nமுன்பதிவு செய்ய {{branchName}} ({{branchPhone}}) ஐ அழைக்கவும்.',
    },
  },
  'membership.expiring': {
    'en-LK': {
      short:
        'Hi {{firstName}}, your {{itemName}} membership at {{businessName}} ends on {{date}}. Renew at {{branchName}} or call {{branchPhone}}.',
      subject: 'Your {{itemName}} membership ends on {{date}}',
      email:
        'Hi {{customerName}},\n\nYour {{itemName}} membership at {{businessName}} ends on {{date}}.\n\nRenew it at {{branchName}}, or call us on {{branchPhone}}.',
    },
    'si-LK': {
      short:
        '{{firstName}}, {{businessName}} හි ඔබගේ {{itemName}} සාමාජිකත්වය {{date}} දින අවසන් වේ. අලුත් කිරීමට {{branchPhone}} අමතන්න.',
      subject: 'ඔබගේ {{itemName}} සාමාජිකත්වය {{date}} දින අවසන් වේ',
      email:
        'ආයුබෝවන් {{customerName}},\n\n{{businessName}} හි ඔබගේ {{itemName}} සාමාජිකත්වය {{date}} දින අවසන් වේ.\n\nඅලුත් කිරීමට {{branchName}} වෙත පැමිණෙන්න, නැතහොත් {{branchPhone}} අමතන්න.',
    },
    'ta-LK': {
      short:
        '{{firstName}}, {{businessName}} இல் உங்கள் {{itemName}} உறுப்பினர் {{date}} அன்று முடிவடையும். புதுப்பிக்க {{branchPhone}} ஐ அழைக்கவும்.',
      subject: 'உங்கள் {{itemName}} உறுப்பினர் {{date}} அன்று முடிவடையும்',
      email:
        'வணக்கம் {{customerName}},\n\n{{businessName}} இல் உங்கள் {{itemName}} உறுப்பினர் {{date}} அன்று முடிவடையும்.\n\nபுதுப்பிக்க {{branchName}} க்கு வாருங்கள், அல்லது {{branchPhone}} ஐ அழைக்கவும்.',
    },
  },
  'waitlist.slot-available': {
    'en-LK': {
      short:
        'Good news {{firstName}}: a time for {{services}} opened up at {{businessName}} on {{date}}. Book now: {{link}} or call {{branchPhone}}.',
      subject: 'A time opened up on {{date}}',
      email:
        'Hi {{customerName}},\n\nYou asked us to let you know if a time for {{services}} opened up on {{date}} at {{businessName}} ({{branchName}}). One just did.\n\nBook it here: {{link}}\nOr call us on {{branchPhone}}.\n\nTimes go to whoever books first.',
    },
    'si-LK': {
      short:
        'සුබ පුවතක් {{firstName}}: {{date}} දින {{businessName}} හි {{services}} සඳහා වේලාවක් ලැබී ඇත. දැන් වෙන්කරන්න: {{link}} හෝ {{branchPhone}} අමතන්න.',
      subject: '{{date}} දින වේලාවක් ලැබී ඇත',
      email:
        'ආයුබෝවන් {{customerName}},\n\n{{date}} දින {{businessName}} ({{branchName}}) හි {{services}} සඳහා වේලාවක් ලැබුණහොත් දැනුම් දෙන ලෙස ඔබ ඉල්ලා සිටියා. දැන් එවැනි වේලාවක් ඇත.\n\nමෙතැනින් වෙන්කරන්න: {{link}}\nනැතහොත් {{branchPhone}} අමතන්න.\n\nමුලින්ම වෙන්කරන අයට වේලාව හිමි වේ.',
    },
    'ta-LK': {
      short:
        'நல்ல செய்தி {{firstName}}: {{date}} அன்று {{businessName}} இல் {{services}} க்கு ஒரு நேரம் கிடைத்துள்ளது. இப்போதே முன்பதிவு செய்யுங்கள்: {{link}} அல்லது {{branchPhone}} ஐ அழைக்கவும்.',
      subject: '{{date}} அன்று ஒரு நேரம் கிடைத்துள்ளது',
      email:
        'வணக்கம் {{customerName}},\n\n{{date}} அன்று {{businessName}} ({{branchName}}) இல் {{services}} க்கு நேரம் கிடைத்தால் தெரிவிக்கும்படி கேட்டிருந்தீர்கள். இப்போது ஒன்று கிடைத்துள்ளது.\n\nஇங்கே முன்பதிவு செய்யுங்கள்: {{link}}\nஅல்லது {{branchPhone}} ஐ அழைக்கவும்.\n\nமுதலில் முன்பதிவு செய்பவருக்கே நேரம் கிடைக்கும்.',
    },
  },
};

/** The built-in template for an event, channel and locale (falls back to en-LK). */
export function defaultTemplate(
  event: MessageEvent,
  channel: MessageChannel,
  locale: string,
): TemplateContent {
  const byLocale = DEFAULT_TEMPLATES[event];
  const t = byLocale[resolveLocale(locale)] ?? byLocale['en-LK'];
  return channel === 'EMAIL'
    ? { subject: t.subject, body: t.email }
    : { subject: null, body: t.short };
}

/** A supported locale for `locale`: exact, then by language, then en-LK. */
export function resolveLocale(locale: string | null | undefined): SupportedLocale {
  if (!locale) return 'en-LK';
  const exact = SUPPORTED_LOCALES.find((l) => l.toLowerCase() === locale.toLowerCase());
  if (exact) return exact;
  const language = locale.split('-')[0]?.toLowerCase();
  return SUPPORTED_LOCALES.find((l) => l.split('-')[0] === language) ?? 'en-LK';
}

const PLACEHOLDER = /\{\{\s*([a-zA-Z]+)\s*\}\}/g;

/** Placeholders used in `text`, in order of first use. */
export function templatePlaceholders(text: string): string[] {
  const found: string[] = [];
  for (const match of text.matchAll(PLACEHOLDER)) {
    if (!found.includes(match[1]!)) found.push(match[1]!);
  }
  return found;
}

/** Placeholders in `text` that `allowed` does not contain (shown as an error). */
export function unknownPlaceholders(text: string, allowed: readonly string[]): string[] {
  return templatePlaceholders(text).filter((name) => !allowed.includes(name));
}

/**
 * Fills `{{name}}` placeholders. A missing value renders as an empty string,
 * then doubled spaces and empty brackets left behind are tidied up, so a
 * branch without a phone number doesn't print "call ()".
 */
export function renderTemplate(text: string, values: TemplateValues): string {
  return text
    .replace(PLACEHOLDER, (_, name: string) => values[name as TemplateVariable] ?? '')
    .replace(/\(\s*\)/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/ +([.,;:!?)])/g, '$1')
    .replace(/[ \t]+$/gm, '')
    .trim();
}

/** The first word of a name, for "Hi Nimali". */
export function firstName(fullName: string): string {
  return fullName.trim().split(/\s+/)[0] ?? fullName;
}

// -----------------------------------------------------------------------------
// SMS length
// -----------------------------------------------------------------------------

const GSM_BASIC =
  '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà';
const GSM_EXTENDED = '^{}\\[~]|€\f';

export interface SmsLength {
  encoding: 'GSM-7' | 'UCS-2';
  /** Characters as the network counts them (extended GSM characters count twice). */
  characters: number;
  /** Parts the message is split into (each billed as one SMS). */
  segments: number;
}

/**
 * How an SMS is billed. GSM-7 fits 160 characters (153 per part when split);
 * anything else, Sinhala and Tamil included, is sent as UCS-2: 70 (67 per part).
 */
export function smsLength(text: string): SmsLength {
  let gsm = true;
  let septets = 0;
  for (const char of text) {
    if (GSM_BASIC.includes(char)) septets += 1;
    else if (GSM_EXTENDED.includes(char)) septets += 2;
    else {
      gsm = false;
      break;
    }
  }
  if (gsm) {
    return {
      encoding: 'GSM-7',
      characters: septets,
      segments: septets === 0 ? 0 : septets <= 160 ? 1 : Math.ceil(septets / 153),
    };
  }
  // UCS-2 counts UTF-16 code units (an emoji is two).
  const units = text.length;
  return {
    encoding: 'UCS-2',
    characters: units,
    segments: units === 0 ? 0 : units <= 70 ? 1 : Math.ceil(units / 67),
  };
}

// -----------------------------------------------------------------------------
// Choosing the channel
// -----------------------------------------------------------------------------

export interface Recipient {
  phone: string | null;
  email: string | null;
  consent: ChannelConsent;
}

export type ChannelChoice =
  { channel: MessageChannel; address: string } | { channel: null; reason: SkipReason };

/**
 * The first channel in the business's order that is enabled, that the client
 * agreed to, and that has an address. With none: NO_CONSENT when the client
 * agreed to no enabled channel, NO_ADDRESS when they did but have no number
 * or email for it, CHANNEL_DISABLED when the business enabled none.
 */
export function chooseChannel(
  order: readonly MessageChannel[],
  enabled: ReadonlySet<MessageChannel>,
  recipient: Recipient,
): ChannelChoice {
  const usable = order.filter((c) => enabled.has(c));
  if (!usable.length) return { channel: null, reason: 'CHANNEL_DISABLED' };
  const consented = usable.filter((c) => recipient.consent[CHANNEL_CONSENT_KEY[c]]);
  if (!consented.length) return { channel: null, reason: 'NO_CONSENT' };
  for (const channel of consented) {
    const address = channel === 'EMAIL' ? recipient.email : recipient.phone;
    if (address) return { channel, address };
  }
  return { channel: null, reason: 'NO_ADDRESS' };
}

/** Normalises a channel order: known channels, each once, all three present. */
export function normaliseChannelOrder(order: readonly string[]): MessageChannel[] {
  const known = order.filter((c): c is MessageChannel =>
    (MESSAGE_CHANNELS as readonly string[]).includes(c),
  );
  return [...new Set([...known, ...MESSAGE_CHANNELS])];
}

// -----------------------------------------------------------------------------
// Quiet hours
// -----------------------------------------------------------------------------

/**
 * Whether `minute` (after local midnight) falls in quiet hours [start, end),
 * which may wrap past midnight (21:00–08:00). Equal bounds = no quiet hours.
 */
export function inQuietHours(minute: number, start: number | null, end: number | null): boolean {
  if (start === null || end === null || start === end) return false;
  return start < end ? minute >= start && minute < end : minute >= start || minute < end;
}

/** Minutes from `minute` until quiet hours end (0 when not in quiet hours). */
export function minutesUntilQuietEnds(
  minute: number,
  start: number | null,
  end: number | null,
): number {
  if (!inQuietHours(minute, start, end)) return 0;
  return (end! - minute + 1440) % 1440;
}

// -----------------------------------------------------------------------------
// Settings and template contracts
// -----------------------------------------------------------------------------

export const REMINDER_HOURS_OPTIONS = [2, 4, 12, 24, 48, 72] as const;

export interface NotificationSettings {
  /** Channels the business sends on. A channel without a platform provider is never used. */
  channels: Record<MessageChannel, boolean>;
  /** Order to try channels in, for each client (first enabled + consented + reachable wins). */
  channelOrder: MessageChannel[];
  confirmations: boolean;
  reschedules: boolean;
  cancellations: boolean;
  reminders: boolean;
  /** Hours before the appointment the reminder goes out. */
  reminderHoursBefore: number;
  expiryNotices: boolean;
  /** Minutes after local midnight; campaigns and reminders wait for the end. Null = none. */
  quietHoursStart: number | null;
  quietHoursEnd: number | null;
  /** Channels the platform has a provider for (read only). */
  availableChannels: MessageChannel[];
  updatedAt: string | null;
}

export interface NotificationTemplate {
  event: MessageEvent;
  channel: MessageChannel;
  locale: SupportedLocale;
  subject: string | null;
  body: string;
  /** False: the built-in text. True: the business's own wording. */
  customised: boolean;
  /** WhatsApp: the name of the template approved for this business (null = platform default). */
  whatsappTemplateName: string | null;
  variables: TemplateVariable[];
  updatedAt: string | null;
}

export interface MessageDelivery {
  id: string;
  /** ATTEMPT: we called the provider. RECEIPT: the provider told us what happened. */
  kind: 'ATTEMPT' | 'RECEIPT';
  status: NotificationStatus;
  provider: string;
  providerMessageId: string | null;
  error: string | null;
  occurredAt: string;
}

export interface Notification {
  id: string;
  /** Null when the message was skipped before a channel could be chosen. */
  channel: MessageChannel | null;
  purpose: MessagePurpose;
  event: string;
  locale: string;
  /** Phone number (E.164) or email address. Null when skipped before one was chosen. */
  recipient: string | null;
  customer: { id: string; fullName: string } | null;
  appointmentId: string | null;
  campaignId: string | null;
  subject: string | null;
  body: string;
  status: NotificationStatus;
  skipReason: SkipReason | null;
  attempts: number;
  lastError: string | null;
  sendAfter: string;
  sentAt: string | null;
  deliveredAt: string | null;
  createdAt: string;
  deliveries?: MessageDelivery[];
}

// -----------------------------------------------------------------------------
// Staff inbox (in-app notifications)
// -----------------------------------------------------------------------------

export const STAFF_NOTIFICATION_KINDS = [
  'LOW_STOCK',
  'CAMPAIGN_SENT',
  'MESSAGES_FAILING',
  'ONLINE_BOOKING',
  'WAITLIST',
] as const;
export type StaffNotificationKind = (typeof STAFF_NOTIFICATION_KINDS)[number];

export interface StaffNotification {
  id: string;
  kind: StaffNotificationKind;
  title: string;
  body: string;
  /** Path in the web app, e.g. "/inventory?low=1". */
  link: string | null;
  branch: { id: string; name: string } | null;
  read: boolean;
  createdAt: string;
}

export interface StaffInbox {
  items: StaffNotification[];
  unread: number;
}

// -----------------------------------------------------------------------------
// Marketing: segments and campaigns (BR-N2)
// -----------------------------------------------------------------------------

/**
 * Who a segment holds. All given conditions must hold (AND); an empty rule
 * set is every client. Spend and visits count completed visits and paid
 * sales at the given branches (all branches when none are given).
 */
export interface SegmentRules {
  branchIds?: string[];
  /** Last completed visit at least this many days ago ("we miss you"). */
  lastVisitOlderThanDays?: number;
  /** Last completed visit within this many days. */
  lastVisitWithinDays?: number;
  /** Clients who never had a completed visit. */
  neverVisited?: boolean;
  minVisits?: number;
  /** Net sales to the client, a decimal string. */
  minSpend?: string;
  genders?: ('FEMALE' | 'MALE' | 'OTHER')[];
  /** Birthday in this month (1–12). */
  birthdayMonth?: number;
  /** Profile created within this many days. */
  createdWithinDays?: number;
  /** Holds an active membership today. */
  hasActiveMembership?: boolean;
}

export const SEGMENT_MAX_DAYS = 3650;

/** Problems with a rule set, keyed by field (empty = valid). */
export function validateSegmentRules(rules: SegmentRules): Record<string, string> {
  const errors: Record<string, string> = {};
  const days = (key: keyof SegmentRules) => {
    const value = rules[key];
    if (value === undefined) return;
    if (
      typeof value !== 'number' ||
      !Number.isInteger(value) ||
      value < 1 ||
      value > SEGMENT_MAX_DAYS
    ) {
      errors[key] = `Enter a whole number of days from 1 to ${SEGMENT_MAX_DAYS}`;
    }
  };
  days('lastVisitOlderThanDays');
  days('lastVisitWithinDays');
  days('createdWithinDays');
  if (
    rules.lastVisitOlderThanDays !== undefined &&
    rules.lastVisitWithinDays !== undefined &&
    !errors.lastVisitOlderThanDays &&
    !errors.lastVisitWithinDays &&
    rules.lastVisitWithinDays <= rules.lastVisitOlderThanDays
  ) {
    errors.lastVisitWithinDays = 'Must be more days than "last visit at least … days ago"';
  }
  if (
    rules.neverVisited &&
    (rules.lastVisitOlderThanDays || rules.lastVisitWithinDays || rules.minVisits)
  ) {
    errors.neverVisited = 'Clients who never visited have no last visit or visit count';
  }
  if (
    rules.minVisits !== undefined &&
    (!Number.isInteger(rules.minVisits) || rules.minVisits < 1 || rules.minVisits > 10_000)
  ) {
    errors.minVisits = 'Enter a whole number from 1';
  }
  if (rules.minSpend !== undefined && !/^\d{1,12}(\.\d{1,2})?$/.test(rules.minSpend)) {
    errors.minSpend = 'Enter an amount, e.g. 5000 or 5000.00';
  }
  if (
    rules.birthdayMonth !== undefined &&
    (!Number.isInteger(rules.birthdayMonth) || rules.birthdayMonth < 1 || rules.birthdayMonth > 12)
  ) {
    errors.birthdayMonth = 'Choose a month';
  }
  return errors;
}

/** One line per condition, for lists and confirmations ("Last visit 60+ days ago"). */
export function describeSegmentRules(
  rules: SegmentRules,
  branchNames: ReadonlyMap<string, string> = new Map(),
): string[] {
  const lines: string[] = [];
  if (rules.branchIds?.length) {
    lines.push(
      `Visited ${rules.branchIds.map((id) => branchNames.get(id) ?? 'a branch').join(', ')}`,
    );
  }
  if (rules.neverVisited) lines.push('Never visited');
  if (rules.lastVisitOlderThanDays)
    lines.push(`Last visit ${rules.lastVisitOlderThanDays}+ days ago`);
  if (rules.lastVisitWithinDays)
    lines.push(`Visited in the last ${rules.lastVisitWithinDays} days`);
  if (rules.minVisits) lines.push(`${rules.minVisits}+ visits`);
  if (rules.minSpend) lines.push(`Spent ${rules.minSpend}+`);
  if (rules.genders?.length)
    lines.push(`Gender: ${rules.genders.map((g) => g.toLowerCase()).join(', ')}`);
  if (rules.birthdayMonth) {
    const month = new Date(Date.UTC(2000, rules.birthdayMonth - 1, 1)).toLocaleString('en', {
      month: 'long',
      timeZone: 'UTC',
    });
    lines.push(`Birthday in ${month}`);
  }
  if (rules.createdWithinDays) lines.push(`New in the last ${rules.createdWithinDays} days`);
  if (rules.hasActiveMembership !== undefined) {
    lines.push(rules.hasActiveMembership ? 'Active members' : 'Not members');
  }
  return lines.length ? lines : ['Every client'];
}

export interface CustomerSegment {
  id: string;
  name: string;
  description: string | null;
  rules: SegmentRules;
  isArchived: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SegmentPreview {
  /** Clients matching the rules. */
  matching: number;
  /** Of those, how many can receive a campaign on the channel (consent and address). */
  reachable: number;
  /** A few reachable clients, to check the rules make sense. */
  sample: { id: string; fullName: string }[];
}

export const CAMPAIGN_STATUSES = ['DRAFT', 'SCHEDULED', 'SENDING', 'SENT', 'CANCELLED'] as const;
export type CampaignStatus = (typeof CAMPAIGN_STATUSES)[number];

export interface CampaignStats {
  recipients: number;
  pending: number;
  sent: number;
  delivered: number;
  failed: number;
  skipped: number;
  cancelled: number;
}

export interface Campaign {
  id: string;
  name: string;
  channel: MessageChannel;
  segment: { id: string; name: string };
  subject: string | null;
  body: string;
  status: CampaignStatus;
  scheduledAt: string | null;
  startedAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  createdBy: { userId: string | null; name: string | null };
  stats: CampaignStats;
  createdAt: string;
  updatedAt: string;
}

/** Appended to marketing SMS and WhatsApp messages (PDPA: an easy way out). */
export const OPT_OUT_FOOTER: Record<SupportedLocale, string> = {
  'en-LK': 'Reply STOP to opt out.',
  'si-LK': 'නැවැත්වීමට STOP ලෙස පිළිතුරු දෙන්න.',
  'ta-LK': 'நிறுத்த STOP என பதிலளிக்கவும்.',
};

/** Words in a reply that withdraw marketing consent (case and punctuation ignored). */
export const OPT_OUT_KEYWORDS = [
  'STOP',
  'UNSUBSCRIBE',
  'STOPALL',
  'CANCEL',
  'END',
  'QUIT',
] as const;

/** Whether an inbound reply asks to stop marketing messages. */
export function isOptOutReply(text: string): boolean {
  const word = text
    .trim()
    .toUpperCase()
    .replace(/[^A-Z]/g, '');
  return (OPT_OUT_KEYWORDS as readonly string[]).includes(word);
}
