import crypto from 'node:crypto';
import type { NextResponse } from 'next/server';
import { isDatabaseConfigured, withWorkspaceTx } from '@/lib/db/prisma';
import { isHttpsRequest } from '@/lib/auth/session';

export const BUFFER_AUTH_URL = 'https://auth.buffer.com/auth';
export const BUFFER_TOKEN_URL = 'https://auth.buffer.com/token';
export const BUFFER_OAUTH_SCOPES = [
  'posts:read',
  'posts:write',
  'account:read',
  'offline_access',
] as const;

export const BUFFER_PKCE_COOKIE_NAME = 'social_engine_buffer_pkce';
const PKCE_COOKIE_TTL_SECONDS = 600; // 10 minutes
const TOKEN_REFRESH_SKEW_MS = 60_000; // refresh 60s before expiry

const globalForVault = globalThis as unknown as {
  __socialEngineEphemeralVaultKey?: Buffer;
};

function toBase64Url(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function fromBase64Url(input: string): Buffer {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLen), 'base64');
}

function getEncryptionKey(keyOverride?: string): Buffer {
  const raw = (keyOverride ?? process.env.TOKEN_ENCRYPTION_KEY ?? '').trim();
  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    return Buffer.from(raw, 'hex');
  }
  if (raw.length >= 16) {
    return crypto.createHash('sha256').update(raw, 'utf8').digest();
  }
  if (!globalForVault.__socialEngineEphemeralVaultKey) {
    globalForVault.__socialEngineEphemeralVaultKey = crypto.randomBytes(32);
  }
  return globalForVault.__socialEngineEphemeralVaultKey;
}

/**
 * Encrypts OAuth access/refresh tokens using AES-256-GCM (`TOKEN_ENCRYPTION_KEY`).
 * Format: `v1:<iv_b64url>:<tag_b64url>:<ciphertext_b64url>`.
 */
export function encryptVaultSecret(plaintext: string, keyOverride?: string): string {
  const key = getEncryptionKey(keyOverride);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `v1:${toBase64Url(iv)}:${toBase64Url(authTag)}:${toBase64Url(encrypted)}`;
}

/**
 * Decrypts an AES-256-GCM vault ciphertext produced by `encryptVaultSecret`.
 */
export function decryptVaultSecret(encoded: string, keyOverride?: string): string {
  const parts = (encoded || '').trim().split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    throw new Error('Malformed encrypted vault secret.');
  }
  const key = getEncryptionKey(keyOverride);
  const iv = fromBase64Url(parts[1]);
  const authTag = fromBase64Url(parts[2]);
  const ciphertext = fromBase64Url(parts[3]);

  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString('utf8');
}

export interface PkcePair {
  codeVerifier: string;
  codeChallenge: string;
  codeChallengeMethod: 'S256';
}

export function generatePkcePair(): PkcePair {
  const codeVerifier = toBase64Url(crypto.randomBytes(32));
  const challengeDigest = crypto.createHash('sha256').update(codeVerifier, 'ascii').digest();
  return {
    codeVerifier,
    codeChallenge: toBase64Url(challengeDigest),
    codeChallengeMethod: 'S256',
  };
}

export function getBufferRedirectUri(): string {
  const explicit = (process.env.BUFFER_REDIRECT_URI || '').trim();
  if (explicit) return explicit;
  const appUrl = (process.env.APP_URL || 'http://127.0.0.1:3000').trim().replace(/\/+$/, '');
  return `${appUrl}/api/v1/oauth/buffer/callback`;
}

export function isBufferOAuthConfigured(): boolean {
  return Boolean((process.env.BUFFER_CLIENT_ID || '').trim());
}

export function getBufferEnvFallbackKey(): string | null {
  const key = (process.env.BUFFER_API_KEY || '').trim();
  return key.length > 0 ? key : null;
}

export interface PkceStateEnvelope {
  state: string;
  codeVerifier: string;
  workspaceId: string;
  redirectUri: string;
  exp: number;
}

export function sealPkceStateEnvelope(envelope: PkceStateEnvelope): string {
  return encryptVaultSecret(JSON.stringify(envelope));
}

export function unsealPkceStateEnvelope(sealed: string): PkceStateEnvelope | null {
  try {
    const raw = decryptVaultSecret(sealed);
    const parsed = JSON.parse(raw) as Partial<PkceStateEnvelope>;
    if (
      typeof parsed.state !== 'string' ||
      typeof parsed.codeVerifier !== 'string' ||
      typeof parsed.workspaceId !== 'string' ||
      typeof parsed.redirectUri !== 'string' ||
      typeof parsed.exp !== 'number'
    ) {
      return null;
    }
    if (parsed.exp <= Math.floor(Date.now() / 1000)) {
      return null;
    }
    return {
      state: parsed.state,
      codeVerifier: parsed.codeVerifier,
      workspaceId: parsed.workspaceId,
      redirectUri: parsed.redirectUri,
      exp: parsed.exp,
    };
  } catch {
    return null;
  }
}

export function setBufferPkceCookie(
  response: NextResponse,
  sealedEnvelope: string,
  req: Request
): void {
  const isHttps = isHttpsRequest(req);
  response.cookies.set(BUFFER_PKCE_COOKIE_NAME, sealedEnvelope, {
    httpOnly: true,
    secure: isHttps,
    sameSite: isHttps ? 'none' : 'lax',
    partitioned: isHttps,
    path: '/',
    maxAge: PKCE_COOKIE_TTL_SECONDS,
  });
}

export function clearBufferPkceCookie(response: NextResponse, req: Request): void {
  const isHttps = isHttpsRequest(req);
  response.cookies.set(BUFFER_PKCE_COOKIE_NAME, '', {
    httpOnly: true,
    secure: isHttps,
    sameSite: isHttps ? 'none' : 'lax',
    partitioned: isHttps,
    path: '/',
    maxAge: 0,
  });
}

export function readCookieValue(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    if (key === name) {
      const val = part.slice(idx + 1).trim();
      try {
        return decodeURIComponent(val);
      } catch {
        return val;
      }
    }
  }
  return null;
}

export function verifyOAuthStateMatch(expectedState: string, receivedState: string): boolean {
  const a = Buffer.from(expectedState || '', 'utf8');
  const b = Buffer.from(receivedState || '', 'utf8');
  return a.length > 0 && a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function buildBufferAuthorizeUrl(params: {
  clientId?: string;
  redirectUri?: string;
  state: string;
  codeChallenge: string;
}): string {
  const clientId = (params.clientId || process.env.BUFFER_CLIENT_ID || '').trim();
  if (!clientId) {
    throw new Error('BUFFER_CLIENT_ID is not configured on the server.');
  }
  const redirectUri = params.redirectUri || getBufferRedirectUri();

  const query = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: redirectUri,
    scope: BUFFER_OAUTH_SCOPES.join(' '),
    state: params.state,
    code_challenge: params.codeChallenge,
    code_challenge_method: 'S256',
  });

  return `${BUFFER_AUTH_URL}?${query.toString()}`;
}

export interface BufferTokenResponse {
  accessToken: string;
  refreshToken: string | null;
  expiresInSeconds: number;
  scopes: string[];
}

export async function exchangeBufferAuthCode(params: {
  code: string;
  codeVerifier: string;
  redirectUri: string;
  clientId?: string;
  clientSecret?: string;
  fetchImpl?: typeof fetch;
}): Promise<BufferTokenResponse> {
  const clientId = (params.clientId || process.env.BUFFER_CLIENT_ID || '').trim();
  const clientSecret = (params.clientSecret || process.env.BUFFER_CLIENT_SECRET || '').trim();
  if (!clientId) {
    throw new Error('BUFFER_CLIENT_ID is required to exchange Buffer OAuth code.');
  }

  const form = new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: clientId,
    code: params.code,
    redirect_uri: params.redirectUri,
    code_verifier: params.codeVerifier,
  });
  if (clientSecret) {
    form.set('client_secret', clientSecret);
  }

  const fetchFn = params.fetchImpl ?? fetch;
  const response = await fetchFn(BUFFER_TOKEN_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    body: form.toString(),
  });

  const payload = (await response.json().catch(() => null)) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
    error?: string;
    error_description?: string;
  } | null;

  if (!response.ok || !payload?.access_token) {
    const detail = payload?.error_description || payload?.error || `HTTP ${response.status}`;
    throw new Error(`Buffer OAuth code exchange failed: ${detail}`);
  }

  return {
    accessToken: payload.access_token,
    refreshToken: payload.refresh_token || null,
    expiresInSeconds:
      typeof payload.expires_in === 'number' && payload.expires_in > 0
        ? payload.expires_in
        : 3600,
    scopes: payload.scope ? payload.scope.split(/\s+/).filter(Boolean) : [...BUFFER_OAUTH_SCOPES],
  };
}

export async function refreshBufferAccessToken(params: {
  refreshToken: string;
  clientId?: string;
  clientSecret?: string;
  fetchImpl?: typeof fetch;
}): Promise<BufferTokenResponse> {
  const clientId = (params.clientId || process.env.BUFFER_CLIENT_ID || '').trim();
  const clientSecret = (params.clientSecret || process.env.BUFFER_CLIENT_SECRET || '').trim();
  if (!clientId) {
    throw new Error('BUFFER_CLIENT_ID is required to refresh Buffer OAuth token.');
  }

  const form = new URLSearchParams({
    grant_type: 'refresh_token',
    client_id: clientId,
    refresh_token: params.refreshToken,
  });
  if (clientSecret) {
    form.set('client_secret', clientSecret);
  }

  const fetchFn = params.fetchImpl ?? fetch;
  const response = await fetchFn(BUFFER_TOKEN_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    body: form.toString(),
  });

  const payload = (await response.json().catch(() => null)) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
    error?: string;
    error_description?: string;
  } | null;

  if (!response.ok || !payload?.access_token) {
    const detail = payload?.error_description || payload?.error || `HTTP ${response.status}`;
    throw new Error(`Buffer token refresh failed: ${detail}`);
  }

  return {
    accessToken: payload.access_token,
    refreshToken: payload.refresh_token || null,
    expiresInSeconds:
      typeof payload.expires_in === 'number' && payload.expires_in > 0
        ? payload.expires_in
        : 3600,
    scopes: payload.scope ? payload.scope.split(/\s+/).filter(Boolean) : [...BUFFER_OAUTH_SCOPES],
  };
}

export interface LockedSocialAccountRow {
  id: string;
  workspace_id: string;
  encrypted_access_token: string;
  encrypted_refresh_token: string | null;
  token_expires_at: Date | null;
}

export interface ValidBufferTokenResult {
  accessToken: string;
  source: 'oauth_db' | 'env_fallback';
  rotated: boolean;
  expiresAtIso?: string;
}

export interface BufferTokenVaultDeps {
  /**
   * Executes a callback holding a PostgreSQL row-level `FOR UPDATE` lock on
   * `(workspaceId, accountId)` inside a tenant-scoped transaction.
   */
  runLockedTransaction?: <T>(
    workspaceId: string,
    accountId: string,
    fn: (
      row: LockedSocialAccountRow | null,
      persistRotated: (next: {
        encryptedAccessToken: string;
        encryptedRefreshToken: string | null;
        tokenExpiresAt: Date;
      }) => Promise<void>
    ) => Promise<T>
  ) => Promise<T>;
  refreshTokenFn?: (refreshToken: string) => Promise<BufferTokenResponse>;
  nowMs?: () => number;
  encryptionKeyOverride?: string;
  envFallbackKey?: string | null;
}

async function defaultRunLockedTransaction<T>(
  workspaceId: string,
  accountId: string,
  fn: (
    row: LockedSocialAccountRow | null,
    persistRotated: (next: {
      encryptedAccessToken: string;
      encryptedRefreshToken: string | null;
      tokenExpiresAt: Date;
    }) => Promise<void>
  ) => Promise<T>
): Promise<T> {
  return withWorkspaceTx(workspaceId, async (tx) => {
    const rows = await tx.$queryRaw<LockedSocialAccountRow[]>`
      SELECT
        id,
        workspace_id,
        encrypted_access_token,
        encrypted_refresh_token,
        token_expires_at
      FROM tenant_social_accounts
      WHERE id = ${accountId}
        AND workspace_id = ${workspaceId}
      FOR UPDATE
    `;

    const lockedRow = rows[0] ?? null;

    const persistRotated = async (next: {
      encryptedAccessToken: string;
      encryptedRefreshToken: string | null;
      tokenExpiresAt: Date;
    }) => {
      await tx.$executeRaw`
        UPDATE tenant_social_accounts
        SET
          encrypted_access_token = ${next.encryptedAccessToken},
          encrypted_refresh_token = ${next.encryptedRefreshToken},
          token_expires_at = ${next.tokenExpiresAt},
          updated_at = NOW()
        WHERE id = ${accountId}
          AND workspace_id = ${workspaceId}
      `;
    };

    return fn(lockedRow, persistRotated);
  });
}

/**
 * Returns a valid Buffer access token for `(workspaceId, accountId)`:
 * - Acquires a PostgreSQL `SELECT ... FOR UPDATE` row-level lock before inspecting/refreshing.
 * - Immediately persists the newly rotated single-use `refresh_token` inside the same transaction
 *   so concurrent publish requests never reuse a spent refresh token and revoke the OAuth grant.
 * - Supports optional `BUFFER_API_KEY` env fallback for solo $0 MVP testing when requested/no DB.
 */
export async function getValidBufferToken(
  workspaceId: string,
  accountId: string,
  deps?: BufferTokenVaultDeps
): Promise<ValidBufferTokenResult> {
  const fallbackKey =
    deps?.envFallbackKey !== undefined ? deps.envFallbackKey : getBufferEnvFallbackKey();

  if (
    (!isDatabaseConfigured() && !deps?.runLockedTransaction) ||
    accountId === 'env-fallback'
  ) {
    if (fallbackKey) {
      return {
        accessToken: fallbackKey,
        source: 'env_fallback',
        rotated: false,
      };
    }
    throw new Error(
      'No Buffer OAuth connection found and BUFFER_API_KEY fallback is not configured.'
    );
  }

  const runLocked = deps?.runLockedTransaction ?? defaultRunLockedTransaction;
  const refreshFn =
    deps?.refreshTokenFn ?? ((rt: string) => refreshBufferAccessToken({ refreshToken: rt }));
  const now = deps?.nowMs ?? (() => Date.now());
  const keyOverride = deps?.encryptionKeyOverride;

  return runLocked(workspaceId, accountId, async (row, persistRotated) => {
    if (!row) {
      if (fallbackKey) {
        return {
          accessToken: fallbackKey,
          source: 'env_fallback',
          rotated: false,
        };
      }
      throw new Error(`Buffer account "${accountId}" not found in workspace scope.`);
    }

    const expiresAtMs = row.token_expires_at ? new Date(row.token_expires_at).getTime() : 0;
    const stillValid = expiresAtMs > now() + TOKEN_REFRESH_SKEW_MS;

    if (stillValid) {
      return {
        accessToken: decryptVaultSecret(row.encrypted_access_token, keyOverride),
        source: 'oauth_db',
        rotated: false,
        expiresAtIso: new Date(expiresAtMs).toISOString(),
      };
    }

    if (!row.encrypted_refresh_token) {
      throw new Error(
        'Buffer access token expired and no offline_access refresh token is stored. Reconnect Buffer OAuth.'
      );
    }

    const currentRefreshToken = decryptVaultSecret(row.encrypted_refresh_token, keyOverride);
    const refreshed = await refreshFn(currentRefreshToken);
    const nextExpiresAt = new Date(now() + refreshed.expiresInSeconds * 1000);

    // Immediately persist the rotated single-use refresh token while still holding FOR UPDATE lock
    const nextEncryptedAccess = encryptVaultSecret(refreshed.accessToken, keyOverride);
    const nextEncryptedRefresh = refreshed.refreshToken
      ? encryptVaultSecret(refreshed.refreshToken, keyOverride)
      : row.encrypted_refresh_token;

    await persistRotated({
      encryptedAccessToken: nextEncryptedAccess,
      encryptedRefreshToken: nextEncryptedRefresh,
      tokenExpiresAt: nextExpiresAt,
    });

    return {
      accessToken: refreshed.accessToken,
      source: 'oauth_db',
      rotated: true,
      expiresAtIso: nextExpiresAt.toISOString(),
    };
  });
}
