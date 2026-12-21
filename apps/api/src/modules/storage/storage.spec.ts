import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cleanFileName, contentDisposition, sniffContentType } from './file-content.js';
import {
  assertStorageKey,
  LinkSigner,
  linkSigningKey,
  LocalFileStorage,
  MemoryFileStorage,
} from './file-storage.js';

const signer = new LinkSigner(linkSigningKey(undefined, 'x'.repeat(40)));
const KEY = 'tenants/0192f0aa-0000-7000-8000-000000000001/expenses/abc/1.png';

describe('sniffContentType', () => {
  it('recognises receipts by their first bytes', () => {
    expect(sniffContentType(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0]))).toBe('image/jpeg');
    expect(sniffContentType(Buffer.from('89504e470d0a1a0a0000', 'hex'))).toBe('image/png');
    expect(sniffContentType(Buffer.from('RIFF\0\0\0\0WEBPVP8 ', 'latin1'))).toBe('image/webp');
    expect(sniffContentType(Buffer.from('%PDF-1.7\n'))).toBe('application/pdf');
  });

  it('refuses anything else, whatever it is called', () => {
    expect(sniffContentType(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeNull();
    expect(sniffContentType(Buffer.from('<html><script>alert(1)</script>'))).toBeNull();
    expect(sniffContentType(Buffer.alloc(0))).toBeNull();
  });
});

describe('cleanFileName', () => {
  it('drops paths and control characters and uses the real extension', () => {
    expect(cleanFileName('../../etc/passwd', 'image/png')).toBe('passwd.png');
    expect(cleanFileName('C:\\Users\\me\\bill\u0000 march.pdf.exe', 'application/pdf')).toBe(
      'bill march.pdf.pdf',
    );
    expect(cleanFileName(undefined, 'image/jpeg')).toBe('receipt.jpg');
  });

  it('writes a safe Content-Disposition', () => {
    expect(contentDisposition('inline', 'බිල්"x.png')).toBe(
      `inline; filename="_____x.png"; filename*=UTF-8''${encodeURIComponent('බිල්"x.png')}`,
    );
  });
});

describe('storage keys', () => {
  it('accepts server-made keys only', () => {
    expect(() => assertStorageKey(KEY)).not.toThrow();
    for (const bad of ['../x', 'tenants/../x', 'Tenants/A', '/abs/path', 'tenants//x', 'a']) {
      expect(() => assertStorageKey(bad), bad).toThrow();
    }
  });
});

describe('LinkSigner', () => {
  const claims = { k: KEY, n: 'bill.png', t: 'image/png', e: Math.floor(Date.now() / 1000) + 60 };

  it('round-trips a token until it expires', () => {
    const token = signer.sign(claims);
    expect(signer.verify(token)).toEqual(claims);
    expect(signer.verify(token, (claims.e + 1) * 1000)).toBeNull();
  });

  it('refuses tampered tokens and tokens signed with another key', () => {
    const token = signer.sign(claims);
    const [payload, mac] = token.split('.');
    const other = Buffer.from(JSON.stringify({ ...claims, k: KEY.replace('1.png', '2.png') }));
    expect(signer.verify(`${other.toString('base64url')}.${mac}`)).toBeNull();
    expect(signer.verify(`${payload}.${mac}x`)).toBeNull();
    expect(new LinkSigner(Buffer.from('another-key')).verify(token)).toBeNull();
  });
});

describe('MemoryFileStorage', () => {
  it('stores, links and removes files', async () => {
    const storage = new MemoryFileStorage(signer, 'http://api.test/');
    await storage.put(KEY, Buffer.from('png'), 'image/png');
    await expect(storage.put(KEY, Buffer.from('again'), 'image/png')).rejects.toThrow();
    const link = await storage.link(KEY, {
      fileName: 'b.png',
      contentType: 'image/png',
      ttlSeconds: 60,
    });
    expect(link.url).toMatch(/^http:\/\/api\.test\/api\/v1\/files\/[\w-]+\.[\w-]+$/);
    expect(signer.verify(link.url.split('/').pop()!)?.k).toBe(KEY);
    await storage.remove(KEY);
    expect(await storage.get(KEY)).toBeNull();
  });
});

describe('LocalFileStorage', () => {
  it('keeps files under its directory', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'salon-storage-'));
    try {
      const storage = new LocalFileStorage(dir, signer, 'http://api.test');
      await storage.put(KEY, Buffer.from('hello'), 'image/png');
      expect((await storage.get(KEY))?.toString()).toBe('hello');
      await storage.remove(KEY);
      expect(await storage.get(KEY)).toBeNull();
      await expect(storage.get('tenants/../../secret')).rejects.toThrow(/Invalid storage key/);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
