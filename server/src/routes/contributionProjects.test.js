import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import mongoose from 'mongoose';
import User from '../models/User.js';
import Group from '../models/Group.js';
import Membership from '../models/Membership.js';
import Contribution from '../models/Contribution.js';
import ContributionProject from '../models/ContributionProject.js';
import projectRoutes from './contributionProjects.js';

test('only an admin can assign a group payment to a project in that group, with an audit', async (t) => {
  const id = () => new mongoose.Types.ObjectId();
  const group = id(), admin = id(), paymentId = id(), projectId = id();
  let role = 'member';
  t.mock.method(User, 'findOne', () => ({ select: async () => ({ _id: admin }) }));
  t.mock.method(Group, 'findById', async () => ({ _id: group }));
  t.mock.method(Membership, 'findOne', async () => ({ role }));
  t.mock.method(ContributionProject, 'exists', async (query) =>
    String(query.group) === String(group) && query._id === String(projectId));
  t.mock.method(Contribution, 'findOne', async (query) =>
    String(query.group) === String(group) && query._id === String(paymentId) ? { _id: paymentId } : null);
  let update;
  t.mock.method(Contribution, 'findOneAndUpdate', async (filter, changes) => {
    update = { filter, changes };
    return { _id: paymentId, project: projectId };
  });
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => { req.auth = () => ({ tokenType: 'session_token', userId: 'clerk-test' }); next(); });
  app.use('/groups/:groupId/contribution-projects', projectRoutes);
  app.use((err, req, res, next) => res.status(err.status || 500).json({ error: err.message }));
  const server = await new Promise((resolve) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const url = `http://127.0.0.1:${server.address().port}/groups/${group}/contribution-projects/payments/${paymentId}`;
  const assign = (selected) => fetch(url, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ projectId: selected }) });
  assert.equal((await assign(String(projectId))).status, 403);
  role = 'treasurer';
  assert.equal((await assign(String(projectId))).status, 403);
  role = 'admin';
  assert.equal((await assign(String(id()))).status, 400);
  assert.equal((await assign(String(projectId))).status, 200);
  assert.equal(String(update.filter.group), String(group));
  assert.equal(String(update.changes.$set.project), String(projectId));
  assert.equal(String(update.changes.$push.projectChanges.changedBy), String(admin));
  assert.deepEqual(update.filter.project, { $exists: false });
});

test('individual targets are group-scoped, audited, and reject a stale edit', async (t) => {
  const id = () => new mongoose.Types.ObjectId();
  const group = id(), admin = id(), member = id();
  const project = new ContributionProject({
    _id: id(), group, createdBy: admin, name: 'Monthly', kind: 'monthly', startMonth: '2026-01',
    targets: [{ membership: member, amountCents: 5000 }],
  });
  project.__v = 2;
  t.mock.method(User, 'findOne', () => ({ select: async () => ({ _id: admin }) }));
  t.mock.method(Group, 'findById', async () => ({ _id: group }));
  t.mock.method(Membership, 'findOne', async () => ({ role: 'admin' }));
  t.mock.method(ContributionProject, 'findOne', async (query) => {
    assert.equal(String(query.group), String(group));
    return project;
  });
  t.mock.method(Membership, 'find', (query) => ({ select: () => ({ lean: async () =>
    query._id.$in.filter((value) => value === String(member)).map((_id) => ({ _id })),
  }) }));
  let concurrentChange = false;
  t.mock.method(project, 'save', async () => {
    if (concurrentChange) throw new mongoose.Error.VersionError(project, 2, ['targets']);
    return project;
  });
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => { req.auth = () => ({ tokenType: 'session_token', userId: 'clerk-test' }); next(); });
  app.use('/groups/:groupId/contribution-projects', projectRoutes);
  app.use((err, req, res, next) => res.status(err.status || 500).json({ error: err.message }));
  const server = await new Promise((resolve) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const url = `http://127.0.0.1:${server.address().port}/groups/${group}/contribution-projects/${project._id}/targets`;
  const update = (version, membershipId) => fetch(url, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ version, targets: [{ membershipId, amountCents: 7000 }] }),
  });
  assert.equal((await update(1, String(member))).status, 409);
  assert.equal((await update(2, String(id()))).status, 400);
  assert.equal((await update(2, String(member))).status, 200);
  assert.equal(project.targets[0].amountCents, 7000);
  assert.equal(project.targetChanges[0].previousAmountCents, 5000);
  assert.equal(project.targetChanges[0].amountCents, 7000);
  assert.equal(String(project.targetChanges[0].changedBy), String(admin));
  await project.validate();
  concurrentChange = true;
  assert.equal((await update(2, String(member))).status, 409);
});
