import { httpError } from '../utils/asyncHandler.js';

function sourceRows(batch, sourceRow) {
  const rows = batch.payments.filter((payment) =>
    payment.sourceRow === sourceRow && ['held', 'counted'].includes(payment.status));
  if (!rows.length) throw httpError(404, 'No unmerged payments found for this spreadsheet row');
  if (rows.some((payment) => payment.membership)) throw httpError(409, 'This spreadsheet row is already linked');
  return rows;
}

export function proposeImportedSourceRow(batch, sourceRow, membership, admin, now = new Date()) {
  const rows = sourceRows(batch, sourceRow);
  for (const payment of rows) {
    payment.proposedMembership = membership;
    payment.proposedBy = admin;
    payment.proposedAt = now;
  }
  return rows.length;
}

export function acceptImportedSourceRow(batch, sourceRow, membership, user, currentConflicts, now = new Date()) {
  const rows = sourceRows(batch, sourceRow);
  if (String(membership.group) !== String(batch.group) || membership.status !== 'active' ||
      String(membership.user) !== String(user) ||
      rows.some((payment) => String(payment.proposedMembership) !== String(membership._id) ||
        !payment.proposedBy || !payment.proposedAt || now < payment.proposedAt)) {
    throw httpError(409, 'This assignment is no longer available for this member');
  }
  for (const payment of rows) {
    if (!Array.isArray(currentConflicts[String(payment._id)])) {
      throw httpError(409, 'Check possible duplicates again before linking this member');
    }
  }
  for (const payment of rows) {
    payment.membership = membership._id;
    payment.linkedBy = payment.proposedBy;
    payment.linkedAt = payment.proposedAt;
    payment.acceptedBy = user;
    payment.acceptedAt = now;
    payment.proposedMembership = undefined;
    payment.proposedBy = undefined;
    payment.proposedAt = undefined;
    payment.conflicts = currentConflicts[String(payment._id)];
    payment.status = payment.conflicts.length ? 'held' : 'counted';
    payment.reviewedBy = undefined;
    payment.reviewedAt = undefined;
    payment.confirmedBy = undefined;
    payment.confirmedAt = undefined;
  }
  return rows.length;
}
