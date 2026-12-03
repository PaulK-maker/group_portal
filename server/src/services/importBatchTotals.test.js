import { test } from 'node:test';
import assert from 'node:assert/strict';
import { importBatchTotals } from './importBatchTotals.js';

test('counts unlinked payments for the group and linked payments for their member', () => {
  const result = importBatchTotals([{ payments: [
    { status: 'counted', amountCents: 5000 },
    { status: 'counted', amountCents: 2000, membership: 'member' },
    { status: 'held', amountCents: 9000 },
    { status: 'excluded', amountCents: 8000 },
    { status: 'merged', amountCents: 7000, membership: 'member' },
  ] }]);
  assert.equal(result.totalCents, 7000);
  assert.equal(result.unlinkedCents, 5000);
  assert.equal(result.count, 2);
  assert.deepEqual(result.perMember.get('member'), { totalCents: 2000, count: 1 });
});

test('does not silently round a total beyond safe integer precision', () => {
  assert.throws(() => importBatchTotals([{ payments: [
    { status: 'counted', amountCents: Number.MAX_SAFE_INTEGER },
    { status: 'counted', amountCents: 1 },
  ] }]), /exceeds the supported amount/);
});
