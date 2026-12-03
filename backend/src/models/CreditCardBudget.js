const mongoose = require('mongoose');

const creditCardBudgetSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    creditCardId: { type: mongoose.Schema.Types.ObjectId, ref: 'CreditCard', required: true, index: true },
    month: { type: Number, required: true, min: 1, max: 12 },
    year: { type: Number, required: true },
    budgetAmount: { type: Number, required: true, min: 0 },
    manuallySet: Boolean,
    notes: { type: String, trim: true },
  },
  { timestamps: true }
);

creditCardBudgetSchema.index({ userId: 1, creditCardId: 1, month: 1, year: 1 }, { unique: true });

creditCardBudgetSchema.statics.findEffectiveForMonth = async function (userId, month, year) {
  const budgets = await this.find({
    userId,
    $or: [{ year, month: { $lte: month } }, { year: { $lt: year } }],
  }).sort({ year: -1, month: -1 }).lean();

  const effective = new Map();
  for (const budget of budgets) {
    const key = String(budget.creditCardId);
    const isCurrent = budget.month === month && budget.year === year;
    if (!effective.has(key) && isCurrent) effective.set(key, budget);

    // Older zero records are treated as unset unless they were explicitly saved.
    if (!budget.manuallySet && budget.budgetAmount === 0) continue;
    const current = effective.get(key);
    if (current && (current.manuallySet || current.budgetAmount > 0)) continue;
    effective.set(key, {
      ...current,
      creditCardId: budget.creditCardId,
      budgetAmount: budget.budgetAmount,
      manuallySet: budget.manuallySet,
    });
  }
  return [...effective.values()];
};

module.exports = mongoose.model('CreditCardBudget', creditCardBudgetSchema);
