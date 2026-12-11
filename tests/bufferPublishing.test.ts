import { describe, expect, it, vi } from 'vitest';
import {
  BUFFER_AUTH_URL,
  buildBufferAuthorizeUrl,
  decryptVaultSecret,
  encryptVaultSecret,
  generatePkcePair,
  getValidBufferToken,
  type LockedSocialAccountRow,
} from '@/server/publishing/bufferOAuth';
import {
  buildBufferCreatePostInput,
  executeBufferGraphQL,
  LINKEDIN_BUFFER_UTF16_CAP,
} from '@/server/publishing/bufferGraphQL';

const TEST_VAULT_KEY = 'abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789';

describe('Slice 3 Buffer 2026 PKCE Vault, Row-Locked Rotation & GraphQL Payload', () => {
  it('encrypts and decrypts OAuth tokens via AES-256-GCM and rejects tampering', () => {
    const sealed = encryptVaultSecret('buf_access_secret_token', TEST_VAULT_KEY);
    expect(sealed.startsWith('v1:')).toBe(true);
    expect(sealed).not.toContain('buf_access_secret_token');
    expect(decryptVaultSecret(sealed, TEST_VAULT_KEY)).toBe('buf_access_secret_token');

    // Flip first character of ciphertext segment -> GCM auth tag verification must fail deterministically
    const parts = sealed.split(':');
    const flippedFirst = parts[3].slice(0, 1) === 'A' ? 'B' : 'A';
    parts[3] = `${flippedFirst}${parts[3].slice(1)}`;
    expect(() => decryptVaultSecret(parts.join(':'), TEST_VAULT_KEY)).toThrow();
  });

  it('builds Buffer 2026 OAuth 2.0 PKCE S256 authorize URL with offline_access', () => {
    const pkce = generatePkcePair();
    expect(pkce.codeChallengeMethod).toBe('S256');
    expect(pkce.codeVerifier.length).toBeGreaterThanOrEqual(40);
    expect(pkce.codeChallenge.length).toBeGreaterThanOrEqual(40);

    const authUrl = new URL(
      buildBufferAuthorizeUrl({
        clientId: 'buf_client_123',
        redirectUri: 'https://example.run.app/api/v1/oauth/buffer/callback',
        state: 'state_xyz',
        codeChallenge: pkce.codeChallenge,
      })
    );

    expect(`${authUrl.origin}${authUrl.pathname}`).toBe(BUFFER_AUTH_URL);
    expect(authUrl.searchParams.get('code_challenge_method')).toBe('S256');
    expect(authUrl.searchParams.get('code_challenge')).toBe(pkce.codeChallenge);
    expect(authUrl.searchParams.get('scope')).toContain('offline_access');
    expect(authUrl.searchParams.get('scope')).toContain('posts:write');
  });

  it('acquires FOR UPDATE row lock under concurrent token refresh and rotates single-use refresh_token exactly once', async () => {
    const nowMs = 1_750_000_000_000;
    const spentRefreshTokens = new Set<string>();
    let refreshCallCount = 0;

    // In-memory row representing tenant_social_accounts with an expired access token
    const dbRow: LockedSocialAccountRow = {
      id: 'acct_1',
      workspace_id: 'ws_alpha',
      encrypted_access_token: encryptVaultSecret('access_expired_v1', TEST_VAULT_KEY),
      encrypted_refresh_token: encryptVaultSecret('single_use_rt_v1', TEST_VAULT_KEY),
      token_expires_at: new Date(nowMs - 5_000),
    };

    // Async mutex faithfully modeling PostgreSQL SELECT ... FOR UPDATE row serialization
    let rowLockQueue: Promise<void> = Promise.resolve();
    const runLockedTransaction = async <T,>(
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
    ): Promise<T> => {
      const previous = rowLockQueue;
      let release!: () => void;
      rowLockQueue = new Promise<void>((resolve) => {
        release = resolve;
      });
      await previous;
      try {
        const snapshot =
          dbRow.workspace_id === workspaceId && dbRow.id === accountId ? { ...dbRow } : null;
        return await fn(snapshot, async (next) => {
          dbRow.encrypted_access_token = next.encryptedAccessToken;
          dbRow.encrypted_refresh_token = next.encryptedRefreshToken;
          dbRow.token_expires_at = next.tokenExpiresAt;
        });
      } finally {
        release();
      }
    };

    // Mock Buffer token endpoint that REVOKES the grant if a single-use refresh_token is reused
    const refreshTokenFn = vi.fn(async (rt: string) => {
      if (spentRefreshTokens.has(rt)) {
        throw new Error(`REVOKED: single-use refresh_token "${rt}" was reused!`);
      }
      spentRefreshTokens.add(rt);
      refreshCallCount += 1;
      await new Promise((r) => setTimeout(r, 40));
      return {
        accessToken: `access_fresh_v${refreshCallCount + 1}`,
        refreshToken: `single_use_rt_v${refreshCallCount + 1}`,
        expiresInSeconds: 3600,
        scopes: ['posts:read', 'posts:write', 'account:read', 'offline_access'],
      };
    });

    // Fire 3 concurrent publish token requests simultaneously
    const [r1, r2, r3] = await Promise.all([
      getValidBufferToken('ws_alpha', 'acct_1', {
        runLockedTransaction,
        refreshTokenFn,
        nowMs: () => nowMs,
        encryptionKeyOverride: TEST_VAULT_KEY,
        envFallbackKey: null,
      }),
      getValidBufferToken('ws_alpha', 'acct_1', {
        runLockedTransaction,
        refreshTokenFn,
        nowMs: () => nowMs,
        encryptionKeyOverride: TEST_VAULT_KEY,
        envFallbackKey: null,
      }),
      getValidBufferToken('ws_alpha', 'acct_1', {
        runLockedTransaction,
        refreshTokenFn,
        nowMs: () => nowMs,
        encryptionKeyOverride: TEST_VAULT_KEY,
        envFallbackKey: null,
      }),
    ]);

    expect(refreshCallCount).toBe(1);
    expect(r1.accessToken).toBe('access_fresh_v2');
    expect(r2.accessToken).toBe('access_fresh_v2');
    expect(r3.accessToken).toBe('access_fresh_v2');
    expect(r1.rotated).toBe(true);
    expect(r2.rotated).toBe(false);
    expect(r3.rotated).toBe(false);

    // Verify rotated refresh token was immediately encrypted and stored in DB row
    expect(decryptVaultSecret(dbRow.encrypted_refresh_token!, TEST_VAULT_KEY)).toBe(
      'single_use_rt_v2'
    );
  });

  it('builds spec-compliant X, Threads, and LinkedIn Buffer GraphQL createPost inputs and enforces LinkedIn 1248 UTF-16 cap', () => {
    // X with reply_link -> metadata.twitter.thread[0].text === input.text
    const xInput = buildBufferCreatePostInput({
      channelId: 'ch_x',
      platform: 'x',
      text: 'Warp specialization pushed H100 FlashAttention-3 to 740 TFLOPS.',
      replyLink: 'https://arxiv.org/abs/2407.08608',
    });
    expect((xInput.metadata as { twitter: { thread: Array<{ text: string }> } }).twitter.thread).toEqual([
      { text: xInput.text },
      { text: 'https://arxiv.org/abs/2407.08608' },
    ]);

    // Threads with topic_tag + reply_link
    const threadsInput = buildBufferCreatePostInput({
      channelId: 'ch_threads',
      platform: 'threads',
      text: 'Async TMA prefetching removes the stall between GEMM and softmax on H100.',
      topicTag: 'GPUOptimization',
      replyLink: 'https://arxiv.org/abs/2407.08608',
    });
    const tMeta = (
      threadsInput.metadata as { threads: { topic: string; thread: Array<{ text: string }> } }
    ).threads;
    expect(tMeta.topic).toBe('GPUOptimization');
    expect(tMeta.thread[0].text).toBe(threadsInput.text);
    expect(tMeta.thread[1].text).toBe('https://arxiv.org/abs/2407.08608');

    // LinkedIn with document PDF + cover PNG + firstComment (NO linkAttachment)
    const liInput = buildBufferCreatePostInput({
      channelId: 'ch_li',
      platform: 'linkedin',
      text: 'FlashAttention-3 doubles H100 utilization.\n\nSwipe through the 7-slide breakdown.',
      firstComment: 'Full paper: https://arxiv.org/abs/2407.08608',
      documentAsset: {
        url: 'https://app.example.com/api/v1/media/carousel/ws_1/car_1/999/sig/carousel.pdf',
        thumbnailUrl: 'https://app.example.com/api/v1/media/carousel/ws_1/car_1/999/sig/cover.png',
        title: 'FlashAttention-3 FP8 Architecture',
      },
    });
    expect(liInput.linkAttachment).toBeUndefined();
    expect(liInput.assets).toEqual([
      {
        document: {
          url: 'https://app.example.com/api/v1/media/carousel/ws_1/car_1/999/sig/carousel.pdf',
          thumbnailUrl: 'https://app.example.com/api/v1/media/carousel/ws_1/car_1/999/sig/cover.png',
          title: 'FlashAttention-3 FP8 Architecture',
        },
      },
    ]);
    expect((liInput.metadata as { linkedin: { firstComment: string } }).linkedin.firstComment).toBe(
      'Full paper: https://arxiv.org/abs/2407.08608'
    );

    // LinkedIn UTF-16 > 1,248 pre-flight rejection
    expect(() =>
      buildBufferCreatePostInput({
        channelId: 'ch_li',
        platform: 'linkedin',
        text: 'a'.repeat(LINKEDIN_BUFFER_UTF16_CAP + 1),
      })
    ).toThrow(/LINKEDIN_UTF16_LIMIT_EXCEEDED/);

    // Publish Now -> mode: shareNow with no dueAt
    const publishNowInput = buildBufferCreatePostInput({
      channelId: 'ch_x',
      platform: 'x',
      text: 'Immediate dispatch test post.',
      publishMode: 'publish_now',
      scheduledAtIso: '2026-12-08T10:30:00.000Z',
    });
    expect(publishNowInput.mode).toBe('shareNow');
    expect(publishNowInput.dueAt).toBeUndefined();

    // Schedule -> mode: customScheduled with explicit dueAt
    const scheduledInput = buildBufferCreatePostInput({
      channelId: 'ch_x',
      platform: 'x',
      text: 'Scheduled dispatch test post.',
      publishMode: 'schedule',
      scheduledAtIso: '2026-12-08T10:30:00.000Z',
    });
    expect(scheduledInput.mode).toBe('customScheduled');
    expect(scheduledInput.dueAt).toBe('2026-12-08T10:30:00.000Z');
  });

  it('retries Buffer GraphQL on HTTP 429 honoring retry-after header', async () => {
    let calls = 0;
    const sleepCalls: number[] = [];

    const mockFetch: typeof fetch = async () => {
      calls += 1;
      if (calls === 1) {
        return new Response(JSON.stringify({ errors: [{ message: 'Rate limited' }] }), {
          status: 429,
          headers: { 'retry-after': '1' },
        });
      }
      return new Response(JSON.stringify({ data: { ping: 'ok' } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    const data = await executeBufferGraphQL<{ ping: string }>(
      'query { ping }',
      {},
      'tok_test',
      {
        fetchImpl: mockFetch,
        sleepImpl: async (ms) => {
          sleepCalls.push(ms);
        },
      }
    );

    expect(calls).toBe(2);
    expect(sleepCalls).toEqual([1000]);
    expect(data.ping).toBe('ok');
  });
});
