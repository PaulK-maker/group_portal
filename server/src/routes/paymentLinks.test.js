import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import mongoose from 'mongoose';
import User from '../models/User.js';
import Group from '../models/Group.js';
import Membership from '../models/Membership.js';
import groupRoutes from './groups.js';

test('payment links are group-scoped, admin-managed, HTTPS-only and protected from stale edits', async (t) => {
  const user = new mongoose.Types.ObjectId();
  const groupId = new mongoose.Types.ObjectId();
  const otherId = new mongoose.Types.ObjectId();
  const group = { _id: groupId, paymentLinks: [], paymentLinksRevision: 0 };
  let role = 'member';
  let updates = 0;
  t.mock.method(User, 'findOne', () => ({ select: async () => ({ _id: user }) }));
  t.mock.method(Membership, 'findOne', async (query) =>
    String(query.group) === String(groupId) ? { role } : null);
  t.mock.method(Group, 'findById', async (id) => String(id) === String(groupId) ? group : null);
  t.mock.method(Group, 'findOneAndUpdate', async (filter, update) => {
    assert.equal(String(filter._id), String(groupId));
    const expected = filter.paymentLinksRevision;
    if (typeof expected === 'number' ? expected !== group.paymentLinksRevision : group.paymentLinksRevision !== 0) return null;
    updates += 1;
    group.paymentLinks = update.$set.paymentLinks;
    group.paymentLinksRevision += update.$inc.paymentLinksRevision;
    return group;
  });
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => { req.auth = () => ({ tokenType: 'session_token', userId: 'test-user' }); next(); });
  app.use('/groups', groupRoutes);
  app.use((err, req, res, next) => res.status(err.status || 500).json({ error: err.message }));
  const server = await new Promise((resolve) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}/groups`;
  const url = `${base}/${groupId}/payment-links`;
  const put = (links, revision = 0) => fetch(url, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ links, revision }),
  });
  const links = [{ label: 'Cash App', url: 'https://cash.app/example' }];
  assert.deepEqual(await (await fetch(url)).json(), { links: [], revision: 0 });
  assert.equal((await fetch(`${base}/${otherId}/payment-links`)).status, 403);
  assert.equal((await put(links)).status, 403);
  role = 'treasurer';
  assert.equal((await put(links)).status, 403);
  role = 'admin';
  for (const invalid of ['javascript:alert(1)', 'http://example.test', 'https://user:pass@example.test', 'https://example.test/a b']) {
    assert.equal((await put([{ label: 'Example', url: invalid }])).status, 400);
  }
  assert.equal((await put([{ label: '  ', url: 'https://example.test' }])).status, 400);
  assert.equal((await put(Array(11).fill(links[0]))).status, 400);
  assert.equal(updates, 0);
  const saved = await put(links);
  assert.equal(saved.status, 200);
  assert.deepEqual(await saved.json(), { links, revision: 1 });
  role = 'member';
  assert.deepEqual(await (await fetch(url)).json(), { links, revision: 1 });
  role = 'admin';
  assert.equal((await put([], 0)).status, 409);
  assert.equal((await put([], 1)).status, 200);
  assert.deepEqual(group.paymentLinks, []);
});
