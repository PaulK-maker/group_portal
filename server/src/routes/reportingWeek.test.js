import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import mongoose from 'mongoose';
import User from '../models/User.js';
import Group from '../models/Group.js';
import Membership from '../models/Membership.js';
import Contribution from '../models/Contribution.js';
import contributionRoutes from './contributions.js';

test('only an admin can set or clear a Monday reporting week, with an audit', async (t) => {
  const user = new mongoose.Types.ObjectId();
  const group = new mongoose.Types.ObjectId();
  const id = new mongoose.Types.ObjectId();
  let role = 'treasurer';
  const payment = { _id: id };
  t.mock.method(User, 'findOne', () => ({ select: async () => ({ _id: user }) }));
  t.mock.method(Group, 'findById', async () => ({ _id: group }));
  t.mock.method(Membership, 'findOne', async () => ({ role }));
  t.mock.method(Contribution, 'findOne', async (filter) => {
    assert.equal(String(filter.group), String(group));
    assert.equal(filter.voided, false);
    return payment;
  });
  let update;
  t.mock.method(Contribution, 'findOneAndUpdate', async (filter, changes) => {
    update = { filter, changes };
    return { ...payment, reportingWeek: changes.$set?.reportingWeek };
  });
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => { req.auth = () => ({ tokenType: 'session_token', userId: 'clerk-test' }); next(); });
  app.use('/groups/:groupId/contributions', contributionRoutes);
  app.use((err, req, res, next) => res.status(err.status || 500).json({ error: err.message }));
  const server = await new Promise((resolve) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const url = `http://127.0.0.1:${server.address().port}/groups/${group}/contributions/${id}/reporting-week`;
  const set = (reportingWeek) => fetch(url, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reportingWeek }) });
  assert.equal((await set('2026-11-09')).status, 403);
  role = 'admin';
  assert.equal((await set('2026-11-08')).status, 400);
  assert.equal((await set('2026-02-30')).status, 400);
  assert.equal((await set('2026-11-09')).status, 200);
  assert.equal(update.changes.$set.reportingWeek, '2026-11-09');
  assert.equal(String(update.changes.$push.reportingWeekChanges.changedBy), String(user));
  assert.deepEqual(update.filter.reportingWeek, { $exists: false });
  payment.reportingWeek = '2026-11-09';
  assert.equal((await set(null)).status, 200);
  assert.equal(update.filter.reportingWeek, '2026-11-09');
  assert.equal(update.changes.$push.reportingWeekChanges.previousWeek, '2026-11-09');
  assert.equal(update.changes.$unset.reportingWeek, 1);
});
