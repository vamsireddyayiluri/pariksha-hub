import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { canonicalManifestHash } from '../../services/scanning-service/src/repository';

describe('Scenario 7: resumable duplicate-safe scanning', () => {
  it('identifies the same chunk manifest regardless of transport order', () => {
    const chunks = [
      { chunkIndex: 0, checksum: createHash('sha256').update('a').digest('hex'), sizeBytes: 1 },
      { chunkIndex: 1, checksum: createHash('sha256').update('b').digest('hex'), sizeBytes: 1 },
    ];
    expect(canonicalManifestHash([...chunks].reverse())).toBe(canonicalManifestHash(chunks));
  });

  it('changes the manifest identity when any chunk payload changes', () => {
    const checksum = createHash('sha256').update('a').digest('hex');
    const original = canonicalManifestHash([{ chunkIndex: 0, checksum, sizeBytes: 1 }]);
    const changed = canonicalManifestHash([
      {
        chunkIndex: 0,
        checksum: createHash('sha256').update('different').digest('hex'),
        sizeBytes: 9,
      },
    ]);
    expect(changed).not.toBe(original);
  });
});
