import { createHmac, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';
import type { FileLink } from '@salon/shared';

/**
 * Port for stored files (ADR-021). Keys are made by the server
 * (`tenants/<tenant>/expenses/<expense>/<uuid>.<ext>`), never from what a
 * user typed. Drivers are chosen by STORAGE_DRIVER.
 */
export interface FileStorage {
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  /** The file's bytes, or null when it is not there. */
  get(key: string): Promise<Buffer | null>;
  /** Removes the file; a missing file is not an error. */
  remove(key: string): Promise<void>;
  /** A short-lived link that opens the file without signing in. */
  link(key: string, options: LinkOptions): Promise<FileLink>;
}

export interface LinkOptions {
  fileName: string;
  contentType: string;
  ttlSeconds: number;
}

export const FILE_STORAGE = Symbol('FILE_STORAGE');

/** Lowercase path segments of letters, digits, dots and dashes; no `..`. */
const KEY_PATTERN = /^[a-z0-9-]+(\/[a-z0-9][a-z0-9.-]*)+$/;

export function assertStorageKey(key: string): void {
  if (!KEY_PATTERN.test(key) || key.includes('..') || key.length > 255) {
    throw new Error(`Invalid storage key: ${key}`);
  }
}

// -----------------------------------------------------------------------------
// Signed links served by the API itself (local and memory drivers)
// -----------------------------------------------------------------------------

export interface LinkClaims {
  /** Storage key. */
  k: string;
  /** File name for the download. */
  n: string;
  /** Content type. */
  t: string;
  /** Expiry, seconds since the epoch. */
  e: number;
}

/**
 * HMAC-signed tokens for `GET /api/v1/files/:token`. The token names the file
 * and its expiry; nothing else is needed to open it, so the TTL is short.
 */
export class LinkSigner {
  constructor(private readonly secret: Buffer) {}

  sign(claims: LinkClaims): string {
    const payload = Buffer.from(JSON.stringify(claims)).toString('base64url');
    return `${payload}.${this.mac(payload)}`;
  }

  /** The claims of a valid, unexpired token; null otherwise. */
  verify(token: string, now = Date.now()): LinkClaims | null {
    const [payload, mac, extra] = token.split('.');
    if (!payload || !mac || extra !== undefined) return null;
    const expected = Buffer.from(this.mac(payload));
    const given = Buffer.from(mac);
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
    try {
      const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as LinkClaims;
      if (typeof claims.k !== 'string' || typeof claims.e !== 'number') return null;
      if (claims.e * 1000 <= now) return null;
      assertStorageKey(claims.k);
      return claims;
    } catch {
      return null;
    }
  }

  private mac(payload: string): string {
    return createHmac('sha256', this.secret).update(payload).digest('base64url');
  }
}

/** The signing key: its own secret, or one derived from the access-token secret. */
export function linkSigningKey(storageSecret: string | undefined, jwtSecret: string): Buffer {
  return storageSecret
    ? Buffer.from(storageSecret)
    : createHmac('sha256', jwtSecret).update('salon:file-links').digest();
}

abstract class ApiServedStorage implements FileStorage {
  constructor(
    private readonly signer: LinkSigner,
    private readonly publicApiUrl: string,
  ) {}

  abstract put(key: string, body: Buffer, contentType: string): Promise<void>;
  abstract get(key: string): Promise<Buffer | null>;
  abstract remove(key: string): Promise<void>;

  link(key: string, options: LinkOptions): Promise<FileLink> {
    assertStorageKey(key);
    const expires = Math.floor(Date.now() / 1000) + options.ttlSeconds;
    const token = this.signer.sign({
      k: key,
      n: options.fileName,
      t: options.contentType,
      e: expires,
    });
    return Promise.resolve({
      url: `${this.publicApiUrl.replace(/\/$/, '')}/api/v1/files/${token}`,
      expiresAt: new Date(expires * 1000).toISOString(),
    });
  }
}

/** Files on the API's disk (development, single-server installs with a volume). */
export class LocalFileStorage extends ApiServedStorage {
  private readonly root: string;

  constructor(directory: string, signer: LinkSigner, publicApiUrl: string) {
    super(signer, publicApiUrl);
    this.root = resolve(directory);
  }

  async put(key: string, body: Buffer, _contentType?: string): Promise<void> {
    const path = this.path(key);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, body, { flag: 'wx' });
  }

  async get(key: string): Promise<Buffer | null> {
    try {
      return await readFile(this.path(key));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  }

  async remove(key: string): Promise<void> {
    await rm(this.path(key), { force: true });
  }

  private path(key: string): string {
    assertStorageKey(key);
    const path = resolve(this.root, ...key.split('/'));
    if (!path.startsWith(this.root + sep)) throw new Error(`Invalid storage key: ${key}`);
    return path;
  }
}

/** Tests: files kept in memory. */
export class MemoryFileStorage extends ApiServedStorage {
  readonly files = new Map<string, { body: Buffer; contentType: string }>();

  put(key: string, body: Buffer, contentType: string): Promise<void> {
    assertStorageKey(key);
    if (this.files.has(key)) return Promise.reject(new Error(`File exists: ${key}`));
    this.files.set(key, { body: Buffer.from(body), contentType });
    return Promise.resolve();
  }

  get(key: string): Promise<Buffer | null> {
    return Promise.resolve(this.files.get(key)?.body ?? null);
  }

  remove(key: string): Promise<void> {
    this.files.delete(key);
    return Promise.resolve();
  }
}

// -----------------------------------------------------------------------------
// Supabase Storage: a private bucket, signed links issued by Supabase
// -----------------------------------------------------------------------------

export class SupabaseFileStorage implements FileStorage {
  private readonly base: string;

  constructor(
    url: string,
    private readonly serviceKey: string,
    private readonly bucket: string,
  ) {
    this.base = `${url.replace(/\/$/, '')}/storage/v1`;
  }

  async put(key: string, body: Buffer, contentType: string): Promise<void> {
    const res = await this.call(`/object/${this.bucket}/${this.encode(key)}`, {
      method: 'POST',
      headers: { 'Content-Type': contentType, 'x-upsert': 'false' },
      body: new Uint8Array(body),
    });
    if (!res.ok) throw await this.failure('upload', res);
  }

  async get(key: string): Promise<Buffer | null> {
    const res = await this.call(`/object/authenticated/${this.bucket}/${this.encode(key)}`, {
      method: 'GET',
    });
    if (res.status === 404 || res.status === 400) return null;
    if (!res.ok) throw await this.failure('download', res);
    return Buffer.from(await res.arrayBuffer());
  }

  async remove(key: string): Promise<void> {
    const res = await this.call(`/object/${this.bucket}`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prefixes: [key] }),
    });
    if (!res.ok && res.status !== 404) throw await this.failure('delete', res);
  }

  async link(key: string, options: LinkOptions): Promise<FileLink> {
    const res = await this.call(`/object/sign/${this.bucket}/${this.encode(key)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ expiresIn: options.ttlSeconds }),
    });
    if (!res.ok) throw await this.failure('sign', res);
    const { signedURL } = (await res.json()) as { signedURL: string };
    const url = new URL(`${this.base}${signedURL}`);
    url.searchParams.set('download', options.fileName);
    return {
      url: url.toString(),
      expiresAt: new Date(Date.now() + options.ttlSeconds * 1000).toISOString(),
    };
  }

  private encode(key: string): string {
    assertStorageKey(key);
    return key.split('/').map(encodeURIComponent).join('/');
  }

  private call(path: string, init: RequestInit): Promise<Response> {
    return fetch(`${this.base}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${this.serviceKey}`,
        apikey: this.serviceKey,
        ...(init.headers as Record<string, string> | undefined),
      },
      signal: AbortSignal.timeout(15_000),
    });
  }

  private async failure(what: string, res: Response): Promise<Error> {
    const text = await res.text().catch(() => '');
    return new Error(`Supabase Storage ${what} failed (${res.status}): ${text.slice(0, 200)}`);
  }
}
