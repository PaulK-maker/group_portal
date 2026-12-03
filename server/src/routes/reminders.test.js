import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import mongoose from 'mongoose';
import User from '../models/User.js';
import Group from '../models/Group.js';
import Membership from '../models/Membership.js';
import Contribution from '../models/Contribution.js';
import ContributionProject from '../models/ContributionProject.js';
import Reminder from '../models/Reminder.js';
import reminderRoutes from './reminders.js';

test('project reminder requires a fresh preview and saves the chosen audience', async (t) => {
  const id = () => new mongoose.Types.ObjectId();
  const group = id(), user = id(), member = id(), project = id();
  let paid = 0;
  t.mock.method(User, 'findOne', () => ({ select: async () => ({ _id: user }) }));
  t.mock.method(Group, 'findById', async () => ({ _id: group, name: 'Test group' }));
  t.mock.method(Membership, 'findOne', async () => ({ role: 'admin' }));
  t.mock.method(Membership, 'find', () => ({ populate: async () =>
    [{ _id: member, user: { name: 'Example', email: 'example@example.test' } }],
  }));
  t.mock.method(ContributionProject, 'findOne', () => ({ lean: async () => ({
    _id: project, kind: 'monthly', name: 'Project', startMonth: '2026-01',
    targets: [{ membership: member, amountCents: 5000 }],
  }) }));
  t.mock.method(Contribution, 'aggregate', async () => [{ _id: member, totalCents: paid }]);
  let saved;
  t.mock.method(Reminder, 'create', async (data) => { saved = data; return data; });
  t.mock.method(console, 'log', () => {});
  const oldProvider = process.env.EMAIL_PROVIDER;
  delete process.env.EMAIL_PROVIDER;
  t.after(() => {
    if (oldProvider === undefined) delete process.env.EMAIL_PROVIDER;
    else process.env.EMAIL_PROVIDER = oldProvider;
  });
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => { req.auth = () => ({ tokenType: 'session_token', userId: 'clerk-test' }); next(); });
  app.use('/groups/:groupId/reminders', reminderRoutes);
  app.use((err, req, res, next) => res.status(err.status || 500).json({ error: err.message }));
  const server = await new Promise((resolve) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}/groups/${group}/reminders`;
  const params = new URLSearchParams({ audience: 'project-due', projectId: String(project), throughMonth: '2026-02' });
  const preview = await (await fetch(`${base}/preview?${params}`)).json();
  assert.equal(preview.count, 1);
  const body = { audience: 'project-due', projectId: String(project), throughMonth: '2026-02', subject: 'Reminder', body: 'Balance: {balance}', snapshot: preview.snapshot };
  const send = () => fetch(base, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  paid = 5000;
  assert.equal((await send()).status, 409);
  assert.equal(saved, undefined);
  body.snapshot = (await (await fetch(`${base}/preview?${params}`)).json()).snapshot;
  const response = await send();
  assert.equal(response.status, 201);
  assert.equal((await response.json()).dryRun, true);
  assert.equal(saved.audience, 'project-due');
  assert.equal(saved.project, String(project));
  assert.equal(saved.throughMonth, '2026-02');
});
