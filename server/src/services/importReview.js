import { httpError } from '../utils/asyncHandler.js';

function conflictKey(conflict) {
  return `${String(conflict.batchId || '')}:${String(conflict.paymentId)}`;
}

function conflictKeys(conflicts) {
  return [...new Set(conflicts.map(conflictKey))].sort();
}

function sameConflicts(left, right) {
  return JSON.stringify(conflictKeys(left)) === JSON.stringify(conflictKeys(right));
}

export function reviewImportDuplicates(batch, currentConflicts, admin, now = new Date()) {
  const pending = batch.payments.filter((payment) => payment.status === 'held' && currentConflicts[String(payment._id)]?.length);
  if (!pending.length) throw httpError(400, 'There are no possible duplicates to review');
  for (const payment of pending) {
    payment.conflicts = currentConflicts[String(payment._id)];
    payment.reviewedBy = admin;
    payment.reviewedAt = now;
    payment.confirmedBy = undefined;
    payment.confirmedAt = undefined;
  }
  return pending.length;
}

export function confirmImportDuplicates(batch, currentConflicts, admin, now = new Date()) {
  const pending = batch.payments.filter((payment) => payment.status === 'held' && payment.reviewedBy);
  if (!pending.length) throw httpError(400, 'Review possible duplicates first');
  if (batch.payments.some((payment) => payment.status === 'held' &&
      currentConflicts[String(payment._id)]?.length && !payment.reviewedBy)) {
    throw httpError(409, 'Possible duplicates have changed or were reviewed by another admin. Review them again.');
  }
  for (const payment of pending) {
    const current = currentConflicts[String(payment._id)] || [];
    if (String(payment.reviewedBy) !== String(admin) || !payment.reviewedAt ||
        now < payment.reviewedAt || !current.length || !sameConflicts(payment.conflicts, current)) {
      throw httpError(409, 'Possible duplicates have changed or were reviewed by another admin. Review them again.');
    }
  }
  for (const payment of pending) {
    payment.status = 'counted';
    payment.confirmedBy = admin;
    payment.confirmedAt = now;
  }
  return pending.length;
}
