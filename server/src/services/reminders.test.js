import { test } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import Membership from '../models/Membership.js';
import Contribution from '../models/Contribution.js';
import ContributionProject from '../models/ContributionProject.js';
import { fillTemplate, projectTargetCents, recipientsFor, recipientSnapshot } from './reminders.js';

test('fills known placeholders and leaves other braces alone', () => {
  const text = fillTemplate('Hi {name}, you owe {balance} of {pledge}. {oops}', {
    name: 'Ann', balance: '$10.00', pledge: '$50.00',
  });
  assert.equal(text, 'Hi Ann, you owe $10.00 of $50.00. {oops}');
});

  test('calculates monthly targets across years and one-time targets without a schedule', () => {
    const project = { kind: 'monthly', startMonth: '2025-11' };
    assert.equal(projectTargetCents(project, 5000, '2026-02'), 20000);
    assert.equal(projectTargetCents(project, 5000, '2025-10'), 0);
    assert.equal(projectTargetCents({ kind: 'one-time' }, 15000), 15000);
    assert.throws(() => projectTargetCents(project, Number.MAX_SAFE_INTEGER, '2025-12'), /supported amount/);
  });

  test('project audiences use individual targets and all assigned payments, skipping members without targets or email', async (t) => {
    const id = () => new mongoose.Types.ObjectId();
    const group = { _id: id() }, projectId = id(), owing = id(), current = id(), noTarget = id(), noEmail = id();
    const project = {
      _id: projectId, name: 'Project', kind: 'monthly', startMonth: '2026-01',
      targets: [owing, current, noEmail].map((membership) => ({ membership, amountCents: 5000 })),
    };
    t.mock.method(Membership, 'find', (query) => {
      assert.equal(String(query.group), String(group._id));
      assert.equal(query.status, 'active');
      assert.equal(query.remindersOff, false);
      return { populate: async () => [
        { _id: owing, user: { name: 'Owing', email: 'owing@example.test' } },
        { _id: current, user: { name: 'Current', email: 'current@example.test' } },
        { _id: noTarget, user: { name: 'No target', email: 'none@example.test' } },
        { _id: noEmail, user: { name: 'No email' } },
      ] };
    });
    t.mock.method(ContributionProject, 'findOne', (query) => {
      assert.equal(String(query.group), String(group._id));
      return { lean: async () => project };
    });
    t.mock.method(Contribution, 'aggregate', async (pipeline) => {
      assert.equal(String(pipeline[0].$match.group), String(group._id));
      assert.equal(String(pipeline[0].$match.project), String(projectId));
      assert.equal(pipeline[0].$match.voided, false);
      return [{ _id: owing, totalCents: 5000 }, { _id: current, totalCents: 15000 }];
    });
    const options = { projectId: String(projectId), throughMonth: '2026-02' };
    const due = await recipientsFor(group, 'project-due', options);
    assert.deepEqual(due.map((r) => [r.name, r.pledgeCents, r.paidCents, r.balanceCents]), [['Owing', 10000, 5000, 5000]]);
    const upToDate = await recipientsFor(group, 'project-current', options);
    assert.deepEqual(upToDate.map((r) => [r.name, r.balanceCents]), [['Current', 0]]);
    assert.notEqual(recipientSnapshot(due, 'project-due', options.projectId, options.throughMonth),
      recipientSnapshot([{ ...due[0], paidCents: 6000 }], 'project-due', options.projectId, options.throughMonth));
    await assert.rejects(recipientsFor(group, 'project-due', { ...options, throughMonth: '2025-12' }), /on or after/);
  });
