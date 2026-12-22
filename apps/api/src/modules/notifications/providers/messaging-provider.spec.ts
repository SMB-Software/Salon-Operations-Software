import { createHmac } from 'node:crypto';
import {
  maskAddress,
  NotifyLkSmsProvider,
  type OutgoingMessage,
  ProviderError,
  secretMatches,
  verifyMetaSignature,
  WhatsAppCloudProvider,
} from './messaging-provider.js';

const message = (overrides: Partial<OutgoingMessage> = {}): OutgoingMessage => ({
  id: '0190a1b2-0000-7000-8000-000000000001',
  channel: 'SMS',
  to: '+94771234567',
  subject: null,
  body: 'Your appointment is confirmed',
  locale: 'en-LK',
  ...overrides,
});

describe('NotifyLkSmsProvider', () => {
  const provider = new NotifyLkSmsProvider({ userId: 'u1', apiKey: 'k1', senderId: 'SALON' });

  it('posts the number without "+" and plain text as is', () => {
    const { url, body } = provider.request(message());
    expect(url).toBe('https://app.notify.lk/api/v1/send');
    expect(Object.fromEntries(body)).toEqual({
      user_id: 'u1',
      api_key: 'k1',
      sender_id: 'SALON',
      to: '94771234567',
      message: 'Your appointment is confirmed',
    });
  });

  it('marks Sinhala and Tamil text as unicode', () => {
    expect(provider.request(message({ body: 'ඔබේ වේලාව තහවුරුයි' })).body.get('type')).toBe('unicode');
    expect(provider.request(message({ body: 'உறுதி' })).body.get('type')).toBe('unicode');
  });

  it('treats a gateway error as retryable only for 5xx and 429', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ status: 'error', message: 'Invalid number' }), { status: 400 }),
    );
    const refused = await provider.send(message()).catch((e: unknown) => e);
    expect(refused).toBeInstanceOf(ProviderError);
    expect((refused as ProviderError).retryable).toBe(false);

    fetchMock.mockResolvedValueOnce(new Response('busy', { status: 503 }));
    const outage = await provider.send(message()).catch((e: unknown) => e);
    expect((outage as ProviderError).retryable).toBe(true);

    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ status: 'success' }), { status: 200 }),
    );
    await expect(provider.send(message())).resolves.toEqual({ providerMessageId: null });
    fetchMock.mockRestore();
  });
});

describe('WhatsAppCloudProvider', () => {
  const provider = new WhatsAppCloudProvider({
    phoneNumberId: '123',
    accessToken: 'token',
    apiVersion: 'v23.0',
  });
  const template = {
    name: 'salon_appointment_confirmation',
    language: 'si',
    parameters: ['Amaya', ''],
  };

  it('sends an approved template with our id as the callback reference', () => {
    const payload = provider.payload(message({ channel: 'WHATSAPP', whatsappTemplate: template }));
    expect(payload).toMatchObject({
      messaging_product: 'whatsapp',
      to: '94771234567',
      type: 'template',
      template: {
        name: 'salon_appointment_confirmation',
        language: { code: 'si' },
        components: [
          {
            type: 'body',
            // Meta rejects empty parameters.
            parameters: [
              { type: 'text', text: 'Amaya' },
              { type: 'text', text: '-' },
            ],
          },
        ],
      },
      biz_opaque_callback_data: '0190a1b2-0000-7000-8000-000000000001',
    });
  });

  it('refuses free text: business-initiated messages need a template', () => {
    expect(() => provider.payload(message({ channel: 'WHATSAPP' }))).toThrow(ProviderError);
  });

  it('returns the WhatsApp message id, and retries rate limits', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ messages: [{ id: 'wamid.1' }] }), { status: 200 }),
    );
    await expect(
      provider.send(message({ channel: 'WHATSAPP', whatsappTemplate: template })),
    ).resolves.toEqual({ providerMessageId: 'wamid.1' });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://graph.facebook.com/v23.0/123/messages');
    expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer token');

    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { code: 130429, message: 'Rate limit hit' } }), {
        status: 400,
      }),
    );
    const limited = await provider
      .send(message({ channel: 'WHATSAPP', whatsappTemplate: template }))
      .catch((e: unknown) => e);
    expect((limited as ProviderError).retryable).toBe(true);
    expect((limited as ProviderError).code).toBe('130429');
    fetchMock.mockRestore();
  });
});

describe('webhook checks', () => {
  it('accepts only a Meta signature over the exact raw body', () => {
    const raw = Buffer.from('{"entry":[]}');
    const signature = `sha256=${createHmac('sha256', 'secret').update(raw).digest('hex')}`;
    expect(verifyMetaSignature(raw, signature, 'secret')).toBe(true);
    expect(verifyMetaSignature(Buffer.from('{"entry": []}'), signature, 'secret')).toBe(false);
    expect(verifyMetaSignature(raw, signature, 'other')).toBe(false);
    expect(verifyMetaSignature(raw, undefined, 'secret')).toBe(false);
    expect(verifyMetaSignature(undefined, signature, 'secret')).toBe(false);
    expect(verifyMetaSignature(raw, 'sha256=abc', 'secret')).toBe(false);
  });

  it('compares shared secrets exactly', () => {
    expect(secretMatches('abc', 'abc')).toBe(true);
    expect(secretMatches('abd', 'abc')).toBe(false);
    expect(secretMatches('ab', 'abc')).toBe(false);
    expect(secretMatches(undefined, 'abc')).toBe(false);
  });

  it('masks addresses for logs', () => {
    expect(maskAddress('+94771234567')).not.toContain('1234');
    expect(maskAddress('amaya@example.com')).not.toContain('amaya');
  });
});
