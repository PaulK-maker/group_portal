import { Router } from 'express';
import Organization from '../models/Organization.js';
import Group from '../models/Group.js';
import Membership from '../models/Membership.js';
import { requireAuth, loadUser, loadMembership, requireRole, isFinance } from '../middleware/auth.js';
import { ah, httpError } from '../utils/asyncHandler.js';
import { contributionCategories } from '../services/contributionCategories.js';

const router = Router();
router.use(requireAuth, loadUser);

// Create an organization + its first group; the creator becomes admin.
// Later: "add a group to an existing organization" for multi-group churches.
router.post('/', ah(async (req, res) => {
  const { orgName, orgType, groupName } = req.body;
  if (!orgName || !groupName) return res.status(400).json({ error: 'Organization and group name are required' });
  const org = await Organization.create({ name: orgName, type: orgType, createdBy: req.userId });
  const group = await Group.create({ organization: org._id, name: groupName });
  await Membership.create({ group: group._id, user: req.userId, role: 'admin' });
  res.status(201).json({ group });
}));

router.get('/:groupId', loadMembership, ah(async (req, res) => {
  const query = Group.findById(req.group._id).populate('organization', 'name type');
  if (isFinance(req)) query.select('+inboundToken');
  const group = (await query).toObject();
  group.settings.categories = contributionCategories(group.settings.categories);
  res.json({ group, myRole: req.membership.role, myMembershipId: req.membership._id });
}));

router.get('/:groupId/payment-links', loadMembership, ah(async (req, res) => {
  res.json({ links: req.group.paymentLinks || [], revision: req.group.paymentLinksRevision || 0 });
}));

router.put('/:groupId/payment-links', loadMembership, requireRole('admin'), ah(async (req, res) => {
  const { links, revision } = req.body;
  if (!Number.isSafeInteger(revision) || revision < 0 || !Array.isArray(links) || links.length > 10) {
    throw httpError(400, 'Provide up to 10 payment links and a valid revision');
  }
  const cleaned = links.map((link) => {
    if (!link || typeof link.label !== 'string' || !link.label.trim() || link.label.trim().length > 60 ||
        typeof link.url !== 'string' || link.url.length > 2048 || link.url !== link.url.trim() ||
        /\s/.test(link.url)) {
      throw httpError(400, 'Each payment link needs a label and a valid HTTPS address');
    }
    let url;
    try {
      url = new URL(link.url);
    } catch (err) {
      throw httpError(400, 'Each payment link needs a label and a valid HTTPS address');
    }
    if (url.protocol !== 'https:' || !url.hostname || url.username || url.password) {
      throw httpError(400, 'Payment links must use HTTPS and cannot contain login credentials');
    }
    return { label: link.label.trim(), url: url.href };
  });
  const group = await Group.findOneAndUpdate(
    { _id: req.group._id, paymentLinksRevision: revision === 0 ? { $in: [null, 0] } : revision },
    { $set: { paymentLinks: cleaned }, $inc: { paymentLinksRevision: 1 } },
    { new: true, runValidators: true }
  );
  if (!group) throw httpError(409, 'Payment links changed. Reload them before saving again.');
  res.json({ links: group.paymentLinks, revision: group.paymentLinksRevision });
}));

router.patch('/:groupId/settings', loadMembership, requireRole('admin'), ah(async (req, res) => {
  const { name, membersSeeAll, contributionLabel, categories } = req.body;
  const g = req.group;
  if (name) g.name = name;
  if (typeof membersSeeAll === 'boolean') g.settings.membersSeeAll = membersSeeAll;
  if (contributionLabel) g.settings.contributionLabel = contributionLabel;
  if (Array.isArray(categories) && categories.length) g.settings.categories = categories.map(String);
  await g.save();
  const group = g.toObject();
  group.settings.categories = contributionCategories(group.settings.categories);
  res.json({ group });
}));

export default router;
