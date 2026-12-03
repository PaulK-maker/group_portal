export function importBatchTotals(batches) {
  let totalCents = 0;
  let count = 0;
  let unlinkedCents = 0;
  const perMember = new Map();
  for (const batch of batches) {
    for (const payment of batch.payments) {
      if (payment.status !== 'counted') continue;
      totalCents += payment.amountCents;
      count += 1;
      if (!Number.isSafeInteger(totalCents)) throw new Error('Imported payment total exceeds the supported amount');
      if (!payment.membership) {
        unlinkedCents += payment.amountCents;
      } else {
        const key = String(payment.membership);
        const previous = perMember.get(key) || { totalCents: 0, count: 0 };
        perMember.set(key, { totalCents: previous.totalCents + payment.amountCents, count: previous.count + 1 });
      }
    }
  }
  return { totalCents, count, unlinkedCents, perMember };
}
