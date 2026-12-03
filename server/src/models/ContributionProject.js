import mongoose from 'mongoose';

const targetSchema = new mongoose.Schema({
  membership: { type: mongoose.Schema.Types.ObjectId, ref: 'Membership', required: true },
  amountCents: { type: Number, required: true, min: 1, validate: Number.isSafeInteger },
}, { _id: false });

const contributionProjectSchema = new mongoose.Schema({
  group: { type: mongoose.Schema.Types.ObjectId, ref: 'Group', required: true, index: true },
  name: { type: String, required: true, trim: true, maxlength: 120 },
  kind: { type: String, enum: ['monthly', 'one-time'], required: true },
  startMonth: { type: String, match: /^\d{4}-(0[1-9]|1[0-2])$/ },
  targets: { type: [targetSchema], default: [] },
  targetChanges: [{
    membership: { type: mongoose.Schema.Types.ObjectId, ref: 'Membership', required: true },
    previousAmountCents: { type: Number, min: 1, validate: Number.isSafeInteger },
    amountCents: { type: Number, min: 1, validate: Number.isSafeInteger },
    changedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    changedAt: { type: Date, required: true },
  }],
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
}, { timestamps: true, optimisticConcurrency: true });

contributionProjectSchema.pre('validate', function validateProject(next) {
  if (this.kind === 'monthly' && !this.startMonth) this.invalidate('startMonth', 'Choose a start month');
  if (this.kind === 'one-time' && this.startMonth) this.invalidate('startMonth', 'One-time projects do not have a start month');
  const ids = this.targets.map((target) => String(target.membership));
  if (new Set(ids).size !== ids.length) this.invalidate('targets', 'A member can have only one target per project');
  next();
});

export default mongoose.model('ContributionProject', contributionProjectSchema);
