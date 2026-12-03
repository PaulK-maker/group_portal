import mongoose from 'mongoose';

const conflictSchema = new mongoose.Schema({
  paymentId: { type: mongoose.Schema.Types.ObjectId, required: true },
  batchId: { type: mongoose.Schema.Types.ObjectId, ref: 'ImportBatch' },
}, { _id: false });

const paymentSchema = new mongoose.Schema({
  sourceName: { type: String, trim: true, maxlength: 200, default: '' },
  sourceAmount: { type: String, required: true, maxlength: 100 },
  sourceRow: { type: Number, required: true, min: 1 },
  sourceColumn: { type: Number, required: true, min: 1 },
  amountCents: { type: Number, required: true, min: 1, validate: Number.isSafeInteger },
  date: { type: Date, required: true },
  reportingMonth: { type: String, required: true, match: /^\d{4}-(0[1-9]|1[0-2])$/ },
  category: { type: String, required: true },
  memo: { type: String, trim: true, maxlength: 200, default: '' },
  membership: { type: mongoose.Schema.Types.ObjectId, ref: 'Membership' },
  linkedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  linkedAt: Date,
  acceptedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  acceptedAt: Date,
  proposedMembership: { type: mongoose.Schema.Types.ObjectId, ref: 'Membership' },
  proposedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  proposedAt: Date,
  status: { type: String, enum: ['held', 'counted', 'merged', 'excluded'], default: 'held', required: true },
  conflicts: { type: [conflictSchema], default: [] },
  reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  reviewedAt: Date,
  confirmedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  confirmedAt: Date,
  mergedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  mergedAt: Date,
}, { timestamps: true });

paymentSchema.pre('validate', function validatePayment(next) {
  if (this.membership && (!this.linkedBy || !this.linkedAt || !this.acceptedBy || !this.acceptedAt ||
      this.acceptedAt < this.linkedAt)) {
    this.invalidate('membership', 'Linking a member requires an admin proposal and member acceptance');
  }
  if (!this.membership && (this.linkedBy || this.linkedAt || this.acceptedBy || this.acceptedAt)) {
    this.invalidate('membership', 'A link audit requires a member');
  }
  if ((this.proposedMembership || this.proposedBy || this.proposedAt) &&
      (!this.proposedMembership || !this.proposedBy || !this.proposedAt || this.membership ||
       !['held', 'counted'].includes(this.status))) {
    this.invalidate('proposedMembership', 'A pending assignment requires a member and administrator audit on an unlinked payment');
  }
  if (['counted', 'merged'].includes(this.status) && !this.sourceName && !this.membership) {
    this.invalidate('status', 'A payment with no name must be linked before it can count');
  }
  if (this.status === 'merged' && (!this.membership || !this.mergedBy || !this.mergedAt)) {
    this.invalidate('status', 'A merged payment requires a linked member and merge audit');
  }
  if (this.conflicts.length && ['counted', 'merged'].includes(this.status) &&
      (!this.reviewedBy || !this.reviewedAt || !this.confirmedBy || !this.confirmedAt ||
       String(this.reviewedBy) !== String(this.confirmedBy) || this.confirmedAt < this.reviewedAt)) {
    this.invalidate('status', 'Possible duplicates require review and confirmation by the same admin');
  }
  next();
});

const importBatchSchema = new mongoose.Schema({
  group: { type: mongoose.Schema.Types.ObjectId, ref: 'Group', required: true, index: true },
  fileName: { type: String, required: true, trim: true, maxlength: 255 },
  sheetName: { type: String, required: true, trim: true, maxlength: 100 },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  payments: {
    type: [paymentSchema],
    required: true,
    validate: [(payments) => payments.length > 0 && payments.length <= 1000, 'Choose 1 to 1000 payments'],
  },
}, { timestamps: true, optimisticConcurrency: true });

export default mongoose.model('ImportBatch', importBatchSchema);
