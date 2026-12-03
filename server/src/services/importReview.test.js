import { test } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import ImportBatch from '../models/ImportBatch.js';
import { reviewImportDuplicates, confirmImportDuplicates } from './importReview.js';

const id = () => new mongoose.Types.ObjectId();
function fixture() {
  const admin = id();
  const batch = new ImportBatch({
    group: id(), createdBy: admin, fileName: 'example.xlsx', sheetName: 'Sheet',
    payments: [1, 2].map((month) => ({
      sourceName: 'Example', sourceAmount: '50', sourceRow: 3, sourceColumn: month + 2,
      amountCents: 5000, date: new Date('2026-11-20'), reportingMonth: `2026-0${month}`, category: 'Dues',
    })),
  });
  const conflicts = Object.fromEntries(batch.payments.map((payment) => [String(payment._id), [{ paymentId: id() }]]));
  return { admin, batch, conflicts };
}

test('one review and one confirmation approve the batch conflicts, preserving an audit', async () => {
  const { admin, batch, conflicts } = fixture();
  assert.throws(() => confirmImportDuplicates(batch, conflicts, admin), /Review possible duplicates first/);
  assert.equal(reviewImportDuplicates(batch, conflicts, admin, new Date('2026-11-20')), 2);
  assert.deepEqual(batch.payments.map((row) => row.status), ['held', 'held']);
  assert.equal(confirmImportDuplicates(batch, conflicts, admin, new Date('2026-11-21')), 2);
  await batch.validate();
  assert.deepEqual(batch.payments.map((row) => row.status), ['counted', 'counted']);
  assert.equal(String(batch.payments[0].reviewedBy), String(admin));
  assert.equal(String(batch.payments[0].confirmedBy), String(admin));
});

test('a different admin or changed conflicts cannot approve a stale review', () => {
  const { admin, batch, conflicts } = fixture();
  reviewImportDuplicates(batch, conflicts, admin);
  assert.throws(() => confirmImportDuplicates(batch, conflicts, id()), /reviewed by another admin/);
  const changed = { ...conflicts, [String(batch.payments[1]._id)]: [{ paymentId: id() }] };
  assert.throws(() => confirmImportDuplicates(batch, changed, admin), /changed/);
  assert.deepEqual(batch.payments.map((row) => row.status), ['held', 'held']);
});

test('a newly conflicting payment requires a fresh batch review', () => {
  const { admin, batch, conflicts } = fixture();
  const firstOnly = { [String(batch.payments[0]._id)]: conflicts[String(batch.payments[0]._id)] };
  reviewImportDuplicates(batch, firstOnly, admin);
  assert.throws(() => confirmImportDuplicates(batch, conflicts, admin), /changed/);
  assert.deepEqual(batch.payments.map((row) => row.status), ['held', 'held']);
  reviewImportDuplicates(batch, conflicts, admin);
  assert.equal(confirmImportDuplicates(batch, conflicts, admin), 2);
});
