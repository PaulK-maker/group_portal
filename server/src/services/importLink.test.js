import { test } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import ImportBatch from '../models/ImportBatch.js';
import { proposeImportedSourceRow, acceptImportedSourceRow } from './importLink.js';

const id = () => new mongoose.Types.ObjectId();
function fixture() {
  const batch = new ImportBatch({
    group: id(), createdBy: id(), fileName: 'example.xlsx', sheetName: 'Sheet',
    payments: [3, 3, 4].map((sourceRow, index) => ({
      sourceName: 'Example', sourceAmount: '50', sourceRow, sourceColumn: index + 3,
      amountCents: 5000, date: new Date('2026-11-20'), reportingMonth: `2026-0${index + 1}`,
      category: 'Dues', status: 'counted',
    })),
  });
  const user = id();
  return { batch, admin: id(), user, member: { _id: id(), group: batch.group, status: 'active', user } };
}

test('links all months only after member acceptance, holding newly detected duplicates for review', async () => {
  const { batch, admin, user, member } = fixture();
  const [first, second, unrelated] = batch.payments;
  Object.assign(second, { reviewedBy: admin, reviewedAt: new Date(), confirmedBy: admin, confirmedAt: new Date() });
  const conflicts = { [String(first._id)]: [], [String(second._id)]: [{ paymentId: id() }] };
  assert.equal(proposeImportedSourceRow(batch, 3, member._id, admin), 2);
  assert.equal(first.membership, undefined);
  assert.equal(first.status, 'counted');
  await batch.validate();
  assert.equal(acceptImportedSourceRow(batch, 3, member, user, conflicts), 2);
  assert.equal(String(first.membership), String(member._id));
  assert.equal(String(first.acceptedBy), String(user));
  assert.equal(String(first.linkedBy), String(admin));
  assert.equal(first.status, 'counted');
  assert.equal(second.status, 'held');
  assert.equal(second.reviewedBy, undefined);
  assert.equal(second.confirmedBy, undefined);
  assert.equal(unrelated.membership, undefined);
  await batch.validate();
});

test('requires a duplicate check for every affected row before changing any link', () => {
  const { batch, admin, user, member } = fixture();
  proposeImportedSourceRow(batch, 3, member._id, admin);
  assert.throws(() => acceptImportedSourceRow(batch, 3, member, user,
    { [String(batch.payments[0]._id)]: [] }), /Check possible duplicates again/);
  assert.equal(batch.payments[0].membership, undefined);
  assert.equal(batch.payments[1].membership, undefined);
});

test('only the assigned active member in the same group can accept a current proposal', () => {
  const { batch, admin, user, member } = fixture();
  const conflicts = Object.fromEntries(batch.payments.slice(0, 2).map((row) => [String(row._id), []]));
  proposeImportedSourceRow(batch, 3, member._id, admin);
  assert.throws(() => acceptImportedSourceRow(batch, 3, member, id(), conflicts), /no longer available/);
  assert.throws(() => acceptImportedSourceRow(batch, 3, { ...member, group: id() }, user, conflicts), /no longer available/);
  assert.throws(() => acceptImportedSourceRow(batch, 3, { ...member, status: 'inactive' }, user, conflicts), /no longer available/);
  proposeImportedSourceRow(batch, 3, id(), admin);
  assert.throws(() => acceptImportedSourceRow(batch, 3, member, user, conflicts), /no longer available/);
  assert.equal(batch.payments[0].membership, undefined);
});
