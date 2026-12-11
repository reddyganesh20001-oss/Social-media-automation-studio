import { describe, expect, it } from 'vitest';
import { hashPassword, isValidEmail, normalizeEmail, verifyPassword } from '@/lib/auth/password';
import { signSessionToken, verifySessionToken } from '@/lib/auth/session';
import { buildAuthHeaders } from '@/lib/auth/clientAuth';

describe('workspace auth helpers', () => {
  it('hashes and verifies passwords with scrypt timing-safe check', async () => {
    const hash = await hashPassword('CorrectHorseBattery99');
    expect(hash.startsWith('scrypt$')).toBe(true);
    expect(await verifyPassword('CorrectHorseBattery99', hash)).toBe(true);
    expect(await verifyPassword('WrongPassword99', hash)).toBe(false);
    expect(await verifyPassword('', hash)).toBe(false);
  });

  it('normalizes and validates emails', () => {
    expect(normalizeEmail('  User@Example.COM ')).toBe('user@example.com');
    expect(isValidEmail('user@example.com')).toBe(true);
    expect(isValidEmail('not-an-email')).toBe(false);
  });

  it('signs and verifies workspace session tokens and rejects tampering', () => {
    const token = signSessionToken({
      sub: 'user_123',
      email: 'lead@example.com',
      wid: 'ws_456',
    });
    const decoded = verifySessionToken(token);
    expect(decoded?.sub).toBe('user_123');
    expect(decoded?.email).toBe('lead@example.com');
    expect(decoded?.wid).toBe('ws_456');

    const tampered = `${token.slice(0, -4)}xxxx`;
    expect(verifySessionToken(tampered)).toBeNull();
  });

  it('builds Authorization Bearer + X-Requested-With headers cleanly', () => {
    expect(buildAuthHeaders('tok_abc', { 'Content-Type': 'application/json' })).toEqual({
      'X-Requested-With': 'XMLHttpRequest',
      'Content-Type': 'application/json',
      Authorization: 'Bearer tok_abc',
    });
    expect(buildAuthHeaders(null)).toEqual({
      'X-Requested-With': 'XMLHttpRequest',
    });
  });
});
