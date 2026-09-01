const Expense = require('../models/Expense');
const ExpenseRecovery = require('../models/ExpenseRecovery');
const Income = require('../models/Income');
const Subscription = require('../models/Subscription');
const Transfer = require('../models/Transfer');

const id = (value) => value?._id?.toString?.() || value?.toString?.() || '';
const name = (value, fallback = '') => value?.name || fallback;

function accountLabel(type, member, savings, card) {
  if (type === 'current') return `${name(member, 'Household')} current account`;
  if (type === 'savings') return name(savings, 'Savings account');
  if (type === 'credit_card') return card ? `${card.bankName || ''} ${card.name || 'Credit card'}`.trim() : 'Credit card';
  return String(type || 'Account').replaceAll('_', ' ');
}

function totalsFor(activities) {
  return activities.reduce((totals, row) => {
    if (row.type === 'income') totals.income += row.amount;
    if (row.type === 'expense') totals.expenses += row.amount;
    if (row.type === 'recovery') totals.recoveries += row.amount;
    if (row.type === 'transfer') totals.transfers += row.amount;
    return totals;
  }, { income: 0, expenses: 0, recoveries: 0, transfers: 0 });
}

async function monthlyStatement(userId, month, year) {
  const start = new Date(year, month - 1, 1);
  const end = new Date(year, month, 1);
  const dateFilter = { $gte: start, $lt: end };
  const [expenses, incomes, transfers, recoveries, subscriptions] = await Promise.all([
    Expense.find({ userId, date: dateFilter })
      .populate('memberId', 'name color')
      .populate('categoryId', 'name color')
      .populate('subCategoryId', 'name')
      .populate('creditCardId', 'name bankName lastFourDigits')
      .populate('savingsAccountId', 'name bankName')
      .sort({ date: 1, createdAt: 1 }).lean(),
    Income.find({ userId, date: dateFilter })
      .populate('memberId', 'name color')
      .populate('savingsAccountId', 'name bankName')
      .sort({ date: 1, createdAt: 1 }).lean(),
    Transfer.find({ userId, date: dateFilter })
      .populate('fromMemberId', 'name color').populate('toMemberId', 'name color')
      .populate({ path: 'fromSavingsAccountId', select: 'name bankName memberId', populate: { path: 'memberId', select: 'name color' } })
      .populate({ path: 'toSavingsAccountId', select: 'name bankName memberId', populate: { path: 'memberId', select: 'name color' } })
      .populate({ path: 'fromCreditCardId', select: 'name bankName lastFourDigits memberId', populate: { path: 'memberId', select: 'name color' } })
      .populate({ path: 'toCreditCardId', select: 'name bankName lastFourDigits memberId', populate: { path: 'memberId', select: 'name color' } })
      .sort({ date: 1, createdAt: 1 }).lean(),
    ExpenseRecovery.find({ userId, date: dateFilter })
      .populate({ path: 'expenseId', populate: [{ path: 'memberId', select: 'name color' }, { path: 'categoryId', select: 'name color' }] })
      .sort({ date: 1, createdAt: 1 }).lean(),
    Subscription.find({ userId, isActive: true })
      .populate('memberId', 'name color').populate('categoryId', 'name color').populate('subCategoryId', 'name')
      .populate('creditCardId', 'name bankName lastFourDigits').populate('savingsAccountId', 'name bankName').lean(),
  ]);

  const activities = [
    ...expenses.map((row) => ({
      id: `expense:${id(row)}`, recordId: id(row), type: 'expense', date: row.date,
      memberId: id(row.memberId), member: name(row.memberId, 'Unassigned'), memberColor: row.memberId?.color,
      description: row.description || row.categoryId?.name || 'Expense', category: name(row.categoryId, 'Uncategorized'),
      subCategory: name(row.subCategoryId), account: row.creditCardId ? `${row.creditCardId.bankName || ''} ${row.creditCardId.name}`.trim() : row.savingsAccountId?.name || String(row.paymentMethod || '').replaceAll('_', ' '),
      amount: row.amount, signedAmount: -row.amount, notes: row.notes || '', internal: false,
    })),
    ...incomes.map((row) => ({
      id: `income:${id(row)}`, recordId: id(row), type: 'income', date: row.date,
      memberId: id(row.memberId), member: name(row.memberId, 'Unassigned'), memberColor: row.memberId?.color,
      description: row.description || row.source || 'Income', category: row.source || 'Income', subCategory: '',
      account: row.savingsAccountId?.name || `${name(row.memberId, 'Household')} current account`, amount: row.amount, signedAmount: row.amount, notes: '', internal: false,
    })),
    ...transfers.map((row) => {
      const from = accountLabel(row.fromAccountType, row.fromMemberId, row.fromSavingsAccountId, row.fromCreditCardId);
      const to = accountLabel(row.toAccountType, row.toMemberId, row.toSavingsAccountId, row.toCreditCardId);
      const owner = row.fromMemberId || row.fromSavingsAccountId?.memberId || row.fromCreditCardId?.memberId
        || row.toMemberId || row.toSavingsAccountId?.memberId || row.toCreditCardId?.memberId;
      return {
        id: `transfer:${id(row)}`, recordId: id(row), type: 'transfer', date: row.date,
        memberId: id(owner), member: name(owner, name(row.fromMemberId, name(row.toMemberId, 'Household'))), memberColor: owner?.color,
        description: row.description || 'Transfer', category: row.budgetTreatment === 'card_payment' ? 'Card payment' : 'Transfer', subCategory: '',
        account: `${from} -> ${to}`, amount: row.amount, signedAmount: 0, notes: row.notes || '', internal: true,
      };
    }),
    ...recoveries.filter((row) => row.expenseId).map((row) => ({
      id: `recovery:${id(row)}`, recordId: id(row), type: 'recovery', date: row.date,
      memberId: id(row.expenseId.memberId), member: name(row.expenseId.memberId, 'Unassigned'), memberColor: row.expenseId.memberId?.color,
      description: row.notes || 'Expense recovery', category: name(row.expenseId.categoryId, 'Recovery'), subCategory: '',
      account: String(row.source || 'other').replaceAll('_', ' '), amount: row.amount, signedAmount: row.amount, notes: '', internal: false,
    })),
  ].sort((a, b) => new Date(a.date) - new Date(b.date) || a.id.localeCompare(b.id));

  const existingSubscriptionIds = new Set(expenses.map((row) => id(row.subscriptionId)).filter(Boolean));
  const pending = subscriptions.filter((row) => !existingSubscriptionIds.has(id(row))).map((row) => ({
    id: id(row), name: row.name, memberId: id(row.memberId), member: name(row.memberId, 'Unassigned'), memberColor: row.memberId?.color,
    dayOfMonth: row.dayOfMonth, amount: row.amount, category: name(row.categoryId), subCategory: name(row.subCategoryId),
  })).sort((a, b) => a.dayOfMonth - b.dayOfMonth || a.name.localeCompare(b.name));

  const memberMap = new Map();
  activities.forEach((row) => {
    if (!row.memberId) return;
    if (!memberMap.has(row.memberId)) memberMap.set(row.memberId, { memberId: row.memberId, name: row.member, color: row.memberColor, income: 0, expenses: 0, recoveries: 0, transfers: 0 });
    const totals = memberMap.get(row.memberId);
    if (row.type === 'income') totals.income += row.amount;
    if (row.type === 'expense') totals.expenses += row.amount;
    if (row.type === 'recovery') totals.recoveries += row.amount;
    if (row.type === 'transfer') totals.transfers += row.amount;
  });
  const totals = totalsFor(activities);
  totals.netCashFlow = totals.income + totals.recoveries - totals.expenses;

  return { period: { month, year, start, end: new Date(end.getTime() - 1) }, totals, members: [...memberMap.values()].map((row) => ({ ...row, netCashFlow: row.income + row.recoveries - row.expenses })), activities, pending };
}

module.exports = monthlyStatement;
