import { describe, expect, it } from 'vitest';
import {
  canonicalStatutePayload,
  decodeStatutePermalink,
  encodeBase64Url,
  encodeStatutePermalink,
  STATUTE_PERMALINK_VERSION,
  type StatutePermalinkPayload,
} from '@/lib/perm';

const payload: StatutePermalinkPayload = {
  v: STATUTE_PERMALINK_VERSION,
  id: 'single-outflow-cap',
  kind: 'MaxSingleOutflow',
  rule: 'No single agent action may move more than 1 GNOT out of the treasury in one crossing.',
  predicate: 'amount <= 1000000ugnot',
  params: ['1000000ugnot'],
};

describe('the statute permalink codec', () => {
  it('round-trips a v1 document', () => {
    const token = encodeStatutePermalink(payload);
    const decoded = decodeStatutePermalink(token);
    expect(decoded.ok).toBe(true);
    if (decoded.ok) expect(decoded.payload).toEqual(payload);
  });

  it('encodes base64url without padding or unsafe characters', () => {
    const token = encodeStatutePermalink(payload);
    expect(token).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(token).not.toContain('=');
  });

  it('produces the same token for the same document', () => {
    expect(encodeStatutePermalink(payload)).toBe(encodeStatutePermalink({ ...payload }));
  });

  it('rejects a token that is not base64url', () => {
    const decoded = decodeStatutePermalink('not a token!');
    expect(decoded.ok).toBe(false);
    if (!decoded.ok) expect(decoded.reason).toMatch(/base64url/i);
  });

  it('rejects a token that does not decode to JSON', () => {
    const decoded = decodeStatutePermalink(encodeBase64Url('plain text'));
    expect(decoded.ok).toBe(false);
    if (!decoded.ok) expect(decoded.reason).toMatch(/JSON/i);
  });

  it('rejects a document with the wrong version', () => {
    const decoded = decodeStatutePermalink(encodeStatutePermalink({ ...payload, v: 2 }));
    expect(decoded.ok).toBe(false);
    if (!decoded.ok) expect(decoded.reason).toMatch(/version/i);
  });

  it('rejects a document without a rule, predicate or params', () => {
    const noRule = decodeStatutePermalink(
      encodeBase64Url(JSON.stringify({ ...payload, rule: undefined })),
    );
    expect(noRule.ok).toBe(false);

    const noPredicate = decodeStatutePermalink(
      encodeBase64Url(JSON.stringify({ ...payload, predicate: undefined })),
    );
    expect(noPredicate.ok).toBe(false);

    const noParams = decodeStatutePermalink(
      encodeBase64Url(JSON.stringify({ ...payload, params: undefined })),
    );
    expect(noParams.ok).toBe(false);
  });

  it('keeps a canonical key order so the SHA-256 of a document is stable', () => {
    expect(canonicalStatutePayload(payload)).toBe(
      '{"v":1,"id":"single-outflow-cap","kind":"MaxSingleOutflow","rule":"No single agent action may move more than 1 GNOT out of the treasury in one crossing.","predicate":"amount <= 1000000ugnot","params":["1000000ugnot"]}',
    );
  });
});
