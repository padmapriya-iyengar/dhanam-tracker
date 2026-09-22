const mongoose = require('mongoose');
const { normalizeTags } = require('../services/tags');

const accountTypes = ['current', 'savings', 'credit_card'];

const transferSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    createdByUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    updatedByUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    amount: { type: Number, required: true, min: 0.01 },
    date: { type: Date, required: true },
    month: { type: Number, required: true, min: 1, max: 12 },
    year: { type: Number, required: true },
    budgetTreatment: { type: String, enum: ['internal', 'monthly_expense', 'card_payment', 'savings_sweep', 'savings_draw'], default: 'internal' },
    cardPaymentType: { type: String, enum: ['statement', 'advance'], default: 'statement' },
    planningMonth: { type: Number, min: 1, max: 12 },
    planningYear: { type: Number },
    fromAccountType: { type: String, enum: accountTypes, required: true },
    fromMemberId: { type: mongoose.Schema.Types.ObjectId, ref: 'Member', default: null },
    fromSavingsAccountId: { type: mongoose.Schema.Types.ObjectId, ref: 'SavingsAccount', default: null },
    fromCreditCardId: { type: mongoose.Schema.Types.ObjectId, ref: 'CreditCard', default: null },
    toAccountType: { type: String, enum: accountTypes, required: true },
    toMemberId: { type: mongoose.Schema.Types.ObjectId, ref: 'Member', default: null },
    toSavingsAccountId: { type: mongoose.Schema.Types.ObjectId, ref: 'SavingsAccount', default: null },
    toCreditCardId: { type: mongoose.Schema.Types.ObjectId, ref: 'CreditCard', default: null },
    tags: { type: [String], default: [], set: normalizeTags },
    description: { type: String, trim: true },
    notes: { type: String, trim: true },
    imported: { type: Boolean, default: false },
    clientMutationId: { type: String, trim: true },
  },
  { timestamps: true }
);

transferSchema.index({ userId: 1, date: -1 });
transferSchema.index({ userId: 1, month: 1, year: 1 });
transferSchema.index({ userId: 1, planningYear: 1, planningMonth: 1, budgetTreatment: 1 });
transferSchema.index({ userId: 1, toCreditCardId: 1 });
transferSchema.index({ userId: 1, clientMutationId: 1 }, { unique: true, partialFilterExpression: { clientMutationId: { $type: 'string' } } });

module.exports = mongoose.model('Transfer', transferSchema);
