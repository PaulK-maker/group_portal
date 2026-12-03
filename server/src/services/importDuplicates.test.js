import { test } from 'node:test';
import assert from 'node:assert/strict';
import { possibleImportDuplicates } from './importDuplicates.js';

test('flags possible duplicates by member or exact normalized source name and reporting month', () => {
  const row = { id: 'a', sourceName: ' Example Member ', category: 'Dues', reportingMonth: '2026-01' };
  const existing = [
    { ...row, id: 'b', sourceName: 'example   member' },
    { ...row, id: 'c', sourceName: 'Different', membershipId: 'member' },
    { ...row, id: 'd', reportingMonth: '2026-02' },
    { ...row, id: 'e', category: 'Other' },
  ];
  assert.deepEqual(possibleImportDuplicates([{ ...row, membershipId: 'member' }], existing), { a: ['b', 'c'] });
});

test('flags same-batch matches but never treats blank names as identifying a person', () => {
  const row = { sourceName: 'Sam', category: 'Dues', reportingMonth: '2026-01' };
  const candidates = [
    { ...row, id: 'a' }, { ...row, id: 'b' },
    { ...row, id: 'c', sourceName: '' }, { ...row, id: 'd', sourceName: '' },
  ];
  assert.deepEqual(possibleImportDuplicates(candidates, []), { a: ['b'], b: ['a'], c: [], d: [] });
});
