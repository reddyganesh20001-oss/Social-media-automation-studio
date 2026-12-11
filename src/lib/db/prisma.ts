import { PrismaClient, type Prisma } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool, type PoolConfig } from 'pg';

export type WorkspaceTxClient = Prisma.TransactionClient;

const globalForPrisma = globalThis as unknown as {
  __socialEnginePgPool?: Pool;
  __socialEnginePrisma?: PrismaClient;
  __socialEnginePoolAttached?: boolean;
};

export function isDatabaseConfigured(): boolean {
  return Boolean((process.env.DATABASE_URL || '').trim());
}

function safeDecodeComponent(val: string): string {
  try {
    return decodeURIComponent(val);
  } catch {
    return val;
  }
}

/**
 * Parses a PostgreSQL connection string into explicit `pg.PoolConfig` fields so
 * passwords containing `@`, `#`, `?`, `/`, or `:` never break `new URL()` inside
 * `pg-connection-string`, while keeping credentials strictly redacted from errors.
 */
export function buildPgPoolConfig(rawConnectionString: string): PoolConfig {
  let cleaned = (rawConnectionString || '').trim();
  if (/^DATABASE_URL\s*=/i.test(cleaned)) {
    cleaned = cleaned.replace(/^DATABASE_URL\s*=\s*/i, '').trim();
  }
  if (
    (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'"))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }

  const schemeMatch = /^(postgres(?:ql)?):\/\//i.exec(cleaned);
  if (!schemeMatch) {
    throw new Error(
      'DATABASE_URL must start with postgresql:// or postgres:// (check Settings -> Secrets).'
    );
  }

  const withoutScheme = cleaned.slice(schemeMatch[0].length);
  const lastAtIdx = withoutScheme.lastIndexOf('@');
  if (lastAtIdx <= 0) {
    throw new Error(
      'DATABASE_URL is missing user:password@host format (check Settings -> Secrets).'
    );
  }

  const userInfo = withoutScheme.slice(0, lastAtIdx);
  const hostAndRest = withoutScheme.slice(lastAtIdx + 1);

  const firstColonIdx = userInfo.indexOf(':');
  if (firstColonIdx <= 0) {
    throw new Error(
      'DATABASE_URL is missing username:password before @host (check Settings -> Secrets).'
    );
  }

  const rawUser = userInfo.slice(0, firstColonIdx);
  const rawPassword = userInfo.slice(firstColonIdx + 1);
  if (/^\[.*\]$/.test(rawPassword)) {
    throw new Error(
      'DATABASE_URL still has square brackets around the password placeholder. Remove [ and ] around your password.'
    );
  }

  const queryIdx = hostAndRest.indexOf('?');
  const authorityAndPath = queryIdx >= 0 ? hostAndRest.slice(0, queryIdx) : hostAndRest;
  const rawQuery = queryIdx >= 0 ? hostAndRest.slice(queryIdx + 1) : '';

  const slashIdx = authorityAndPath.indexOf('/');
  const hostPort = slashIdx >= 0 ? authorityAndPath.slice(0, slashIdx) : authorityAndPath;
  const dbPath = slashIdx >= 0 ? authorityAndPath.slice(slashIdx + 1) : 'postgres';

  if (!hostPort) {
    throw new Error('DATABASE_URL is missing the database hostname.');
  }

  const portColonIdx = hostPort.lastIndexOf(':');
  let host = hostPort;
  let port = 5432;
  if (portColonIdx > 0 && !hostPort.endsWith(']')) {
    host = hostPort.slice(0, portColonIdx);
    const parsedPort = Number(hostPort.slice(portColonIdx + 1));
    if (Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort <= 65535) {
      port = parsedPort;
    } else {
      throw new Error('DATABASE_URL contains an invalid port number.');
    }
  }

  const searchParams = new URLSearchParams(rawQuery);
  const sslMode = (searchParams.get('sslmode') || '').trim().toLowerCase();
  const sslParam = (searchParams.get('ssl') || '').trim().toLowerCase();
  const useLibpqCompat = (searchParams.get('usetlibpqcompat') || '').trim().toLowerCase() === 'true';
  const cleanHost = host.replace(/^\[(.+)\]$/, '$1').toLowerCase();
  const isSupabaseHost =
    cleanHost.endsWith('.supabase.com') || cleanHost.endsWith('.supabase.co');

  let ssl: PoolConfig['ssl'];
  if (sslMode === 'disable' || sslParam === 'false' || sslParam === '0') {
    ssl = false;
  } else if (sslMode === 'verify-full' || sslMode === 'verify-ca') {
    ssl = { rejectUnauthorized: true };
  } else if (
    sslMode === 'no-verify' ||
    (sslMode === 'require' && (useLibpqCompat || isSupabaseHost)) ||
    (!sslMode && isSupabaseHost)
  ) {
    // Supabase Supavisor uses Supabase's private CA unless a custom CA bundle is supplied.
    ssl = { rejectUnauthorized: false };
  } else if (sslMode || sslParam === 'true' || sslParam === '1') {
    ssl = { rejectUnauthorized: true };
  }

  return {
    user: safeDecodeComponent(rawUser),
    password: safeDecodeComponent(rawPassword),
    host: host.replace(/^\[(.+)\]$/, '$1'),
    port,
    database: dbPath ? safeDecodeComponent(dbPath) : 'postgres',
    ...(ssl !== undefined ? { ssl } : {}),
    // Keep enough pool slots for concurrent page-load API routes without exhausting Supavisor.
    max: 10,
    connectionTimeoutMillis: 20_000,
    idleTimeoutMillis: 30_000,
  };
}

function getOrCreatePool(): Pool {
  const connectionString = (process.env.DATABASE_URL || '').trim();
  if (!connectionString) {
    throw new Error(
      'DATABASE_URL is not configured. Set Supabase IPv4 Transaction Pooler (:6543?pgbouncer=true) using app_runtime.'
    );
  }

  if (!globalForPrisma.__socialEnginePgPool) {
    const poolConfig = buildPgPoolConfig(connectionString);
    const pool = new Pool(poolConfig);
    pool.on('error', () => {
      // Prevent unhandled error crashes if Supavisor closes an idle pooled connection
    });
    globalForPrisma.__socialEnginePgPool = pool;

    // Optionally attach Vercel Fluid Compute pool lifecycle management when @vercel/functions is installed.
    if (!globalForPrisma.__socialEnginePoolAttached) {
      globalForPrisma.__socialEnginePoolAttached = true;
      const pkgName = '@vercel/' + 'functions';
      void import(/* webpackIgnore: true */ pkgName)
        .then((mod: { attachDatabasePool?: (p: Pool) => void }) => {
          if (typeof mod?.attachDatabasePool === 'function') {
            mod.attachDatabasePool(pool);
          }
        })
        .catch(() => {
          // Running outside Vercel Fluid Compute (e.g. Cloud Run or local dev)
        });
    }
  }

  return globalForPrisma.__socialEnginePgPool;
}

export function getPrismaClient(): PrismaClient {
  if (!globalForPrisma.__socialEnginePrisma) {
    const pool = getOrCreatePool();
    const adapter = new PrismaPg(pool);
    globalForPrisma.__socialEnginePrisma = new PrismaClient({
      adapter,
      log: process.env.NODE_ENV === 'development' ? ['error', 'warn'] : ['error'],
    });
  }
  return globalForPrisma.__socialEnginePrisma;
}

/**
 * Executes a tenant-isolated interactive transaction under PostgreSQL RLS.
 * Injects transaction-scoped `app.workspace_id` via `set_config(..., true)` so Supavisor
 * transaction pooling never leaks tenant context across requests.
 *
 * IMPORTANT: Never hold this transaction open across external HTTP fetches or Gemini API calls.
 */
export async function withWorkspaceTx<T>(
  workspaceId: string,
  fn: (tx: WorkspaceTxClient) => Promise<T>,
  options?: { timeoutMs?: number }
): Promise<T> {
  const cleanWorkspaceId = (workspaceId || '').trim();
  if (!cleanWorkspaceId) {
    throw new Error('withWorkspaceTx requires a non-empty workspaceId.');
  }

  const prisma = getPrismaClient();
  return prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.workspace_id', ${cleanWorkspaceId}, true)`;
      return fn(tx);
    },
    {
      maxWait: 15_000,
      timeout: options?.timeoutMs ?? 25_000,
    }
  );
}

/**
 * Executes a user-scoped read transaction used strictly during session membership lookup
 * (`workspace_users`) while running under the `app_runtime` (NOBYPASSRLS) role.
 */
export async function withUserSessionTx<T>(
  userId: string,
  fn: (tx: WorkspaceTxClient) => Promise<T>
): Promise<T> {
  const cleanUserId = (userId || '').trim();
  if (!cleanUserId) {
    throw new Error('withUserSessionTx requires a non-empty userId.');
  }

  const prisma = getPrismaClient();
  return prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.user_id', ${cleanUserId}, true)`;
      return fn(tx);
    },
    {
      maxWait: 15_000,
      timeout: 15_000,
    }
  );
}

let phase1SchemaCache: { ready: boolean; checkedAt: number } | null = null;

/**
 * Checks via PostgreSQL information_schema whether the 0002 Phase 1 migration
 * (`workspaces.workspace_mode` + `voice_profiles` / `sources` / `briefs` / `drafts` / `usage_logs`)
 * has been applied, preventing Prisma Client from emitting `prisma:error` logs on Slice 1-3 DBs.
 */
export async function hasPhase1Schema(tx?: WorkspaceTxClient): Promise<boolean> {
  if (!isDatabaseConfigured()) return false;

  const now = Date.now();
  if (phase1SchemaCache) {
    const ttlMs = phase1SchemaCache.ready ? 60_000 : 10_000;
    if (now - phase1SchemaCache.checkedAt < ttlMs) {
      return phase1SchemaCache.ready;
    }
  }

  try {
    let ready = false;
    if (tx) {
      const rows = await tx.$queryRaw<Array<{ ready: boolean }>>`
        SELECT (
          EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'workspaces' AND column_name = 'workspace_mode'
          )
          AND EXISTS (
            SELECT 1 FROM information_schema.tables
            WHERE table_schema = 'public' AND table_name = 'voice_profiles'
          )
          AND EXISTS (
            SELECT 1 FROM information_schema.tables
            WHERE table_schema = 'public' AND table_name = 'usage_logs'
          )
        ) AS ready
      `;
      ready = Boolean(rows[0]?.ready);
    } else {
      const pool = getOrCreatePool();
      const res = await pool.query<{ ready: boolean }>(`
        SELECT (
          EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'workspaces' AND column_name = 'workspace_mode'
          )
          AND EXISTS (
            SELECT 1 FROM information_schema.tables
            WHERE table_schema = 'public' AND table_name = 'voice_profiles'
          )
          AND EXISTS (
            SELECT 1 FROM information_schema.tables
            WHERE table_schema = 'public' AND table_name = 'usage_logs'
          )
        ) AS ready
      `);
      ready = Boolean(res.rows[0]?.ready);
    }
    phase1SchemaCache = { ready, checkedAt: now };
    return ready;
  } catch {
    phase1SchemaCache = { ready: false, checkedAt: now };
    return false;
  }
}

let voiceCalibrationSchemaCache: { ready: boolean; checkedAt: number } | null = null;

/**
 * Checks via PostgreSQL information_schema whether the additive 0003 voice calibration
 * columns (`voice_profile_json`, `voice_locked`, `voice_confidence`) are present.
 */
export async function hasVoiceCalibrationSchema(tx?: WorkspaceTxClient): Promise<boolean> {
  if (!isDatabaseConfigured()) return false;

  const now = Date.now();
  if (voiceCalibrationSchemaCache) {
    const ttlMs = voiceCalibrationSchemaCache.ready ? 60_000 : 10_000;
    if (now - voiceCalibrationSchemaCache.checkedAt < ttlMs) {
      return voiceCalibrationSchemaCache.ready;
    }
  }

  try {
    let ready = false;
    if (tx) {
      const rows = await tx.$queryRaw<Array<{ ready: boolean }>>`
        SELECT (
          EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'voice_profiles' AND column_name = 'voice_profile_json'
          )
          AND EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'voice_profiles' AND column_name = 'voice_locked'
          )
        ) AS ready
      `;
      ready = Boolean(rows[0]?.ready);
    } else {
      const pool = getOrCreatePool();
      const res = await pool.query<{ ready: boolean }>(`
        SELECT (
          EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'voice_profiles' AND column_name = 'voice_profile_json'
          )
          AND EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'voice_profiles' AND column_name = 'voice_locked'
          )
        ) AS ready
      `);
      ready = Boolean(res.rows[0]?.ready);
    }
    voiceCalibrationSchemaCache = { ready, checkedAt: now };
    return ready;
  } catch {
    voiceCalibrationSchemaCache = { ready: false, checkedAt: now };
    return false;
  }
}

let chatAndComplianceSchemaCache: { ready: boolean; checkedAt: number } | null = null;

/**
 * Checks via PostgreSQL information_schema whether chat_sessions, chat_messages,
 * and social_drafts.synthetic_media_disclosure are present in the connected database.
 */
export async function hasChatAndComplianceSchema(tx?: WorkspaceTxClient): Promise<boolean> {
  if (!isDatabaseConfigured()) return false;

  const now = Date.now();
  if (chatAndComplianceSchemaCache) {
    const ttlMs = chatAndComplianceSchemaCache.ready ? 60_000 : 10_000;
    if (now - chatAndComplianceSchemaCache.checkedAt < ttlMs) {
      return chatAndComplianceSchemaCache.ready;
    }
  }

  try {
    let ready = false;
    if (tx) {
      const rows = await tx.$queryRaw<Array<{ ready: boolean }>>`
        SELECT (
          EXISTS (
            SELECT 1 FROM information_schema.tables
            WHERE table_schema = 'public' AND table_name = 'chat_sessions'
          )
          AND EXISTS (
            SELECT 1 FROM information_schema.tables
            WHERE table_schema = 'public' AND table_name = 'chat_messages'
          )
          AND EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'social_drafts' AND column_name = 'synthetic_media_disclosure'
          )
        ) AS ready
      `;
      ready = Boolean(rows[0]?.ready);
    } else {
      const pool = getOrCreatePool();
      const res = await pool.query<{ ready: boolean }>(`
        SELECT (
          EXISTS (
            SELECT 1 FROM information_schema.tables
            WHERE table_schema = 'public' AND table_name = 'chat_sessions'
          )
          AND EXISTS (
            SELECT 1 FROM information_schema.tables
            WHERE table_schema = 'public' AND table_name = 'chat_messages'
          )
          AND EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'social_drafts' AND column_name = 'synthetic_media_disclosure'
          )
        ) AS ready
      `);
      ready = Boolean(res.rows[0]?.ready);
    }
    chatAndComplianceSchemaCache = { ready, checkedAt: now };
    return ready;
  } catch {
    chatAndComplianceSchemaCache = { ready: false, checkedAt: now };
    return false;
  }
}

let cumulativeUsageSchemaCache: { ready: boolean; checkedAt: number } | null = null;

/**
 * Checks via PostgreSQL information_schema whether the 0005 usage_logs columns
 * (`user_id`, `thought_tokens`, `grounding_queries`, `duration_ms`) are present.
 */
export async function hasCumulativeUsageSchema(tx?: WorkspaceTxClient): Promise<boolean> {
  if (!isDatabaseConfigured()) return false;

  const now = Date.now();
  if (cumulativeUsageSchemaCache) {
    const ttlMs = cumulativeUsageSchemaCache.ready ? 60_000 : 10_000;
    if (now - cumulativeUsageSchemaCache.checkedAt < ttlMs) {
      return cumulativeUsageSchemaCache.ready;
    }
  }

  try {
    let ready = false;
    if (tx) {
      const rows = await tx.$queryRaw<Array<{ ready: boolean }>>`
        SELECT (
          EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'usage_logs' AND column_name = 'user_id'
          )
          AND EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'usage_logs' AND column_name = 'thought_tokens'
          )
          AND EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'usage_logs' AND column_name = 'grounding_queries'
          )
          AND EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'usage_logs' AND column_name = 'duration_ms'
          )
        ) AS ready
      `;
      ready = Boolean(rows[0]?.ready);
    } else {
      const pool = getOrCreatePool();
      const res = await pool.query<{ ready: boolean }>(`
        SELECT (
          EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'usage_logs' AND column_name = 'user_id'
          )
          AND EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'usage_logs' AND column_name = 'thought_tokens'
          )
          AND EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'usage_logs' AND column_name = 'grounding_queries'
          )
          AND EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'usage_logs' AND column_name = 'duration_ms'
          )
        ) AS ready
      `);
      ready = Boolean(res.rows[0]?.ready);
    }
    cumulativeUsageSchemaCache = { ready, checkedAt: now };
    return ready;
  } catch {
    cumulativeUsageSchemaCache = { ready: false, checkedAt: now };
    return false;
  }
}


