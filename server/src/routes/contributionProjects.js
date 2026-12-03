import { Router } from 'express';
import mongoose from 'mongoose';
import ContributionProject from '../models/ContributionProject.js';
import Contribution from '../models/Contribution.js';
import Membership, { FINANCE_ROLES } from '../models/Membership.js';
import { requireAuth, loadUser, loadMembership, requireRole } from '../middleware/auth.js';
import { ah, httpError } from '../utils/asyncHandler.js';

const router = Router({ mergeParams: true });
router.use(requireAuth, loadUser, loadMembership, requireRole(...FINANCE_ROLES));
const admin = requireRole('admin');
const validId = (id) => typeof id === 'string' && /^[a-f0-9]{24}$/.test(id);
const validMonth = (month) => typeof month === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(month) && Number(month.slice(0, 4)) >= 1000;

router.get('/', ah(async (req, res) => {
  const projects = await ContributionProject.find({ group: req.group._id }).sort({ name: 1 }).lean();
  res.json({ projects });
}));

router.post('/', admin, ah(async (req, res) => {
  const { name, kind, startMonth } = req.body;
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 120) throw httpError(400, 'Enter a project or event name (up to 120 characters)');
  if (!['monthly', 'one-time'].includes(kind)) throw httpError(400, 'Choose monthly or one-time');
  if (kind === 'monthly' && !validMonth(startMonth)) throw httpError(400, 'Choose a valid start month');
  const project = await ContributionProject.create({
    group: req.group._id, createdBy: req.userId, name: name.trim(), kind,
    ...(kind === 'monthly' && { startMonth }), targets: [],
  });
  res.status(201).json({ project });
}));

router.put('/:projectId/targets', admin, ah(async (req, res) => {
  if (!validId(req.params.projectId)) throw httpError(400, 'Bad project id');
  const { targets, version } = req.body;
  if (!Number.isSafeInteger(version) || version < 0) throw httpError(400, 'Reload the project before updating targets');
  if (!Array.isArray(targets) || targets.length > 1000 ||
      targets.some((target) => !target || !validId(target.membershipId) ||
        !Number.isSafeInteger(target.amountCents) || target.amountCents < 1) ||
      new Set(targets.map((target) => target.membershipId)).size !== targets.length) {
    throw httpError(400, 'Enter one positive target per member');
  }
  const project = await ContributionProject.findOne({ _id: req.params.projectId, group: req.group._id });
  if (!project) throw httpError(404, 'Project not found');
  if (project.__v !== version) throw httpError(409, 'Project targets changed. Reload and review them again.');
  const members = await Membership.find({ group: req.group._id, _id: { $in: targets.map((target) => target.membershipId) } }).select('_id').lean();
  if (members.length !== targets.length) throw httpError(400, 'A selected member does not belong to this group');
  const before = new Map(project.targets.map((target) => [String(target.membership), target.amountCents]));
  const after = new Map(targets.map((target) => [target.membershipId, target.amountCents]));
  const changedAt = new Date();
  for (const membershipId of new Set([...before.keys(), ...after.keys()])) {
    if (before.get(membershipId) !== after.get(membershipId)) {
      project.targetChanges.push({
        membership: membershipId, previousAmountCents: before.get(membershipId),
        amountCents: after.get(membershipId), changedBy: req.userId, changedAt,
      });
    }
  }
  project.targets = targets.map((target) => ({ membership: target.membershipId, amountCents: target.amountCents }));
  try {
    await project.save();
  } catch (err) {
    if (err instanceof mongoose.Error.VersionError) throw httpError(409, 'Project targets changed. Reload and review them again.');
    throw err;
  }
  res.json({ project });
}));

router.put('/payments/:paymentId', admin, ah(async (req, res) => {
  if (!validId(req.params.paymentId)) throw httpError(400, 'Bad payment id');
  const { projectId } = req.body;
  if (projectId !== null && !validId(projectId)) throw httpError(400, 'Choose a project or clear the assignment');
  if (projectId && !(await ContributionProject.exists({ _id: projectId, group: req.group._id }))) throw httpError(400, 'Choose a project from this group');
  const payment = await Contribution.findOne({ _id: req.params.paymentId, group: req.group._id, voided: false });
  if (!payment) throw httpError(404, 'Active payment not found');
  if (String(payment.project || '') === String(projectId || '')) return res.json({ contribution: payment });
  const previousProject = payment.project;
  const changed = await Contribution.findOneAndUpdate(
    { _id: payment._id, group: req.group._id, voided: false, project: previousProject || { $exists: false } },
    {
      ...(projectId ? { $set: { project: new mongoose.Types.ObjectId(projectId) } } : { $unset: { project: 1 } }),
      $push: { projectChanges: { previousProject, project: projectId || undefined, changedBy: req.userId, changedAt: new Date() } },
    },
    { new: true, runValidators: true }
  );
  if (!changed) throw httpError(409, 'This payment changed. Reload and try again.');
  res.json({ contribution: changed });
}));

export default router;
