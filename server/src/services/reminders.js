import Membership from '../models/Membership.js';
import crypto from 'crypto';
import mongoose from 'mongoose';
import Contribution from '../models/Contribution.js';
import ContributionProject from '../models/ContributionProject.js';
import { totalsByMembership } from './totals.js';
import { sendEmail } from './mailer.js';
import { httpError } from '../utils/asyncHandler.js';

export const AUDIENCES = ['behind', 'all', 'project-due', 'project-current'];
export const MAX_RECIPIENTS = 200;

const money = (cents) => `$${(cents / 100).toFixed(2)}`;

export function fillTemplate(text, vars) {
  return text.replace(/\{(name|balance|pledge|paid|group|project)\}/g, (_, key) => vars[key] ?? '');
}

export function projectTargetCents(project, amountCents, throughMonth) {
  if (project.kind === 'one-time') return amountCents;
  const [startYear, startMonth] = project.startMonth.split('-').map(Number);
  const [year, month] = throughMonth.split('-').map(Number);
  const months = Math.max(0, (year - startYear) * 12 + month - startMonth + 1);
  const target = amountCents * months;
  if (!Number.isSafeInteger(target)) throw httpError(400, 'Project target exceeds the supported amount');
  return target;
}

export function recipientSnapshot(recipients, audience, projectId, throughMonth) {
  const rows = recipients.map((r) => [String(r.membershipId), r.name, r.email, r.project, r.pledgeCents, r.paidCents])
    .sort((a, b) => a[0].localeCompare(b[0]));
  return crypto.createHash('sha256').update(JSON.stringify([audience, projectId, throughMonth || '', rows])).digest('hex');
}

export async function recipientsFor(group, audience, options = {}) {
  const memberships = await Membership.find({ group: group._id, status: 'active', remindersOff: false })
    .populate('user', 'name email');
  if (audience === 'project-due' || audience === 'project-current') {
    const { projectId, throughMonth } = options;
    if (typeof projectId !== 'string' || !/^[a-f0-9]{24}$/.test(projectId)) throw httpError(400, 'Choose a project or event');
    const project = await ContributionProject.findOne({ _id: projectId, group: group._id }).lean();
    if (!project) throw httpError(404, 'Project not found');
    if (project.kind === 'monthly' && (typeof throughMonth !== 'string' ||
        !/^\d{4}-(0[1-9]|1[0-2])$/.test(throughMonth) || Number(throughMonth.slice(0, 4)) < 1000 ||
        throughMonth < project.startMonth)) {
      throw httpError(400, 'Choose a month on or after the project start month');
    }
    const paid = await Contribution.aggregate([
      { $match: { group: new mongoose.Types.ObjectId(String(group._id)), project: project._id, voided: false } },
      { $group: { _id: '$membership', totalCents: { $sum: '$amountCents' } } },
    ]);
    const paidByMember = new Map(paid.map((row) => [String(row._id), row.totalCents]));
    const targets = new Map(project.targets.map((target) => [String(target.membership), target.amountCents]));
    return memberships.filter((member) => member.user?.email && targets.has(String(member._id))).map((member) => {
      const paidCents = paidByMember.get(String(member._id)) || 0;
      if (!Number.isSafeInteger(paidCents) || paidCents < 0) throw httpError(400, 'Project payment total exceeds the supported amount');
      const pledgeCents = projectTargetCents(project, targets.get(String(member._id)), throughMonth);
      return {
        membershipId: member._id, name: member.user.name, email: member.user.email, paidCents, pledgeCents,
        balanceCents: Math.max(0, pledgeCents - paidCents), project: project.name,
      };
    }).filter((recipient) => audience === 'project-due' ? recipient.balanceCents > 0 : recipient.balanceCents === 0);
  }
  const totals = await totalsByMembership(group._id);
  return memberships
    .filter((m) => m.user?.email)
    .map((m) => {
      const paidCents = totals.get(String(m._id))?.totalCents || 0;
      return {
        name: m.user.name,
        email: m.user.email,
        pledgeCents: m.pledgeCents,
        paidCents,
        balanceCents: Math.max(0, m.pledgeCents - paidCents),
      };
    })
    .filter((r) => audience === 'all' || r.balanceCents > 0);
}

// One email per recipient, each with their own numbers. Returns how many worked and how many failed.
export async function sendReminders({ group, recipients, subject, body }) {
  let sent = 0;
  let failed = 0;
  const footer = `\n\n---\nYou get this as a member of ${group.name}. Turn reminders off on your Dashboard in Pamo-Ledger.`;
  for (const r of recipients) {
    const vars = {
      name: r.name,
      group: group.name,
      project: r.project || '',
      balance: money(r.balanceCents),
      pledge: money(r.pledgeCents),
      paid: money(r.paidCents),
    };
    try {
      await sendEmail({ to: r.email, subject: fillTemplate(subject, vars), text: fillTemplate(body, vars) + footer });
      sent += 1;
    } catch (err) {
      failed += 1;
      console.error(`[reminder failed] ${r.email}:`, err.message);
    }
  }
  return { sent, failed };
}
