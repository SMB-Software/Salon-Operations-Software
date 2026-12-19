import { API_DEFAULT_VERSION, API_PREFIX } from '@salon/shared';
import type { CookieOptions, Request, Response } from 'express';

/** The refresh cookie is only ever sent to the auth endpoints. */
export const REFRESH_COOKIE_PATH = `/${API_PREFIX}/v${API_DEFAULT_VERSION}/auth`;

/** `__Secure-` prefix whenever the cookie is Secure (browsers then refuse it over HTTP). */
export const refreshCookieName = (secure: boolean): string =>
  secure ? '__Secure-salon_rt' : 'salon_rt';

export function refreshCookieOptions(secure: boolean, maxAgeMs?: number): CookieOptions {
  return {
    httpOnly: true,
    secure,
    sameSite: 'strict',
    path: REFRESH_COOKIE_PATH,
    ...(maxAgeMs !== undefined ? { maxAge: maxAgeMs } : {}),
  };
}

/** Reads one cookie without a parser dependency. */
export function readCookie(req: Request, name: string): string | undefined {
  const header = req.headers.cookie;
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    if (part.slice(0, index).trim() === name) {
      try {
        return decodeURIComponent(part.slice(index + 1).trim());
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

export function setRefreshCookie(
  res: Response,
  token: string,
  secure: boolean,
  maxAgeMs: number,
): void {
  res.cookie(refreshCookieName(secure), token, refreshCookieOptions(secure, maxAgeMs));
}

export function clearRefreshCookie(res: Response, secure: boolean): void {
  res.clearCookie(refreshCookieName(secure), refreshCookieOptions(secure));
}
