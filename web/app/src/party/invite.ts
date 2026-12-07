import { config } from '@/config';

/**
 * Party invites (JamInviteLink.kt): `https://<party server host>/invite/<CODE>`,
 * optionally `?server=<custom server>`, and `avyra://party/<CODE>`. As on the
 * phone, the https form exists only when the build's party server is https;
 * otherwise invites use the scheme.
 */

/** `https://<host>` of the build's party server, or '' when it isn't https. */
export function inviteOrigin(server: string): string {
  try {
    const url = new URL(server.trim());
    return url.protocol === 'https:' ? `https://${url.host.toLowerCase()}` : '';
  } catch {
    return '';
  }
}

export const INVITE_ORIGIN = inviteOrigin(config.partyServerUrl);
export const CODE_LENGTH = 6;

/** Letters and digits only, upper case; null unless it's six of them. */
export function cleanCode(raw: string): string | null {
  const cleaned = raw.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  return cleaned.length === CODE_LENGTH ? cleaned : null;
}

export function sanitizeServerUrl(raw: string | null | undefined): string | null {
  const trimmed = raw?.trim().replace(/\/+$/, '');
  if (!trimmed) return null;
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    return new URL(withScheme).host ? withScheme : null;
  } catch {
    return null;
  }
}

export function parseInvite(value: string): { code: string; serverUrl: string | null } | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  const server = sanitizeServerUrl(url.searchParams.get('server'));
  if (url.protocol === 'avyra:' && url.host.toLowerCase() === 'party') {
    const code = cleanCode(url.pathname.replace(/^\/+|\/+$/g, '') || url.searchParams.get('code') || '');
    return code ? { code, serverUrl: server } : null;
  }
  const match = url.pathname.match(/^\/invite\/([A-Za-z0-9]{6})$/);
  if ((url.protocol === 'https:' || url.protocol === 'http:') && match) return { code: match[1]!.toUpperCase(), serverUrl: server };
  return null;
}

/**
 * The link to share (JamInviteLink.url): a custom server's own invite page,
 * else the build's party server's, else `avyra://party/<CODE>`.
 */
export function inviteUrl(code: string, customServer: string | null, origin: string = INVITE_ORIGIN): string {
  const upper = code.toUpperCase();
  const base = customServer?.trim().replace(/\/+$/, '');
  if (base && base.toLowerCase() !== origin) return `${base}/invite/${upper}`;
  if (origin) return `${origin}/invite/${upper}`;
  return `avyra://party/${upper}`;
}
