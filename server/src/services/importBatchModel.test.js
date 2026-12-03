import { test } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import ImportBatch from '../models/ImportBatch.js';

const id = () => new mongoose.Types.ObjectId();
const payment = () => ({
  sourceName: 'Example Member', sourceAmount: '50', sourceRow: 3, sourceColumn: 3,
  amountCents: 5000, date: new Date('2026-11-24T00:00:00Z'),
  reportingMonth: '2026-01', category: 'Dues',
});
const batch = (row) => new ImportBatch({
  group: id(), fileName: 'example.xlsx', sheetName: 'Contributions', createdBy: id(), payments: [row],
});

test('new batch payments are held until checked and retain their source', async () => {
  const record = batch(payment());
  await record.validate();
  assert.equal(record.payments[0].status, 'held');
  assert.equal(record.payments[0].sourceAmount, '50');
  assert.equal(record.payments[0].amountCents, 5000);
});

test('linking and merging require member and administrator audit', async () => {
  const record = batch({ ...payment(), membership: id(), status: 'merged' });
  await assert.rejects(record.validate(), /Linking a member requires|merged payment requires/);
  Object.assign(record.payments[0], { linkedBy: id(), linkedAt: new Date(), acceptedBy: id(), acceptedAt: new Date(), mergedBy: id(), mergedAt: new Date() });
  await record.validate();
});

test('a payment with no source name stays held until it is linked', async () => {
  const record = batch({ ...payment(), sourceName: '', status: 'counted' });
  await assert.rejects(record.validate(), /no name must be linked/);
  Object.assign(record.payments[0], { membership: id(), linkedBy: id(), linkedAt: new Date(), acceptedBy: id(), acceptedAt: new Date() });
  await record.validate();
});

test('conflicted payments cannot count until the same admin reviews and confirms', async () => {
  const admin = id();
  const record = batch({ ...payment(), status: 'counted', conflicts: [{ paymentId: id() }] });
  await assert.rejects(record.validate(), /Possible duplicates require review and confirmation/);
  Object.assign(record.payments[0], { reviewedBy: admin, reviewedAt: new Date('2026-11-01'), confirmedBy: id(), confirmedAt: new Date('2026-11-02') });
  await assert.rejects(record.validate(), /Possible duplicates require review and confirmation/);
  record.payments[0].confirmedBy = admin;
  await record.validate();
});
