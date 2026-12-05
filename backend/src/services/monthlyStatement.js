const Expense = require('../models/Expense');
const Income = require('../models/Income');
const Subscription = require('../models/Subscription');
const Transfer = require('../models/Transfer');
const incomeFundingMatch = require('./incomeFundingMatch');

const id = (value) => value?._id?.toString?.() || value?.toString?.() || '';
const name = (value, fallback = '') => value?.name || fallback;
const accountKey = (type, value) => id(value) ? `${type}:${id(value)}` : '';
const incomeAccountKey = (row) => row.savingsAccountId
  ? accountKey('savings', row.savingsAccountId)
  : accountKey('current', row.memberId);

function accountLabel(type, member, savings, card) {
  if (type === 'current') return `${name(member, 'Household')} current account`;
  if (type === 'savings') return name(savings, 'Savings account');
  if (type === 'credit_card') return card ? `${card.bankName || ''} ${card.name || 'Credit card'}`.trim() : 'Credit card';
  return String(type || 'Account').replaceAll('_', ' ');
}

function matchesAccount(accounts, type, value) {
  return accounts.has(accountKey(type, value));
}

function matchesExpenseAccount(row, accounts) {
  if (!accounts.size) return true;
  if (row.creditCardId || row.paymentMethod === 'credit_card') return matchesAccount(accounts, 'credit_card', row.creditCardId);
  if (row.savingsAccountId || row.paymentMethod === 'savings') return matchesAccount(accounts, 'savings', row.savingsAccountId);
  return matchesAccount(accounts, 'current', row.memberId);
}

function transferAccount(row, side) {
  const type = row[`${side}AccountType`];
  const member = row[`${side}MemberId`];
  const savings = row[`${side}SavingsAccountId`];
  const card = row[`${side}CreditCardId`];
  const value = type === 'current' ? member : type === 'savings' ? savings : card;
  return { key: accountKey(type, value), label: accountLabel(type, member, savings, card), owner: member || value?.memberId };
}

const currentPaymentMethods = new Set(['current_account', 'debit_card', 'upi', 'netbanking', 'card']);
const isSavings = (row) => row.tags?.some((tag) => /^(#)?savings$/i.test(tag));
const isCardPurchase = (row) => Boolean(row.creditCardId || row.paymentMethod === 'credit_card');
const emptyTotals = () => ({ income: 0, expenses: 0, cardTransactions: 0, savings: 0, netCashFlow: 0 });

function expenseStatementCategory(row) {
  if (isSavings(row)) return 'savings';
  if (isCardPurchase(row)) return null;
  return row.savingsAccountId || row.paymentMethod === 'savings' || currentPaymentMethods.has(row.paymentMethod)
    ? 'expenses' : null;
}

function addActivity(totals, row) {
  if (row.statementCategory) totals[row.statementCategory] += row.amount;
  if (row.cardPurchase) totals.cardTransactions += row.amount;
  totals.netCashFlow = totals.income - totals.expenses;
}

async function monthlyStatement(userId, month, year, accountKeys = []) {
  const accounts = new Set(accountKeys);
  const start = new Date(year, month - 1, 1);
  const end = new Date(year, month, 1);
  const dateFilter = { $gte: start, $lt: end };
  const [expenses, incomes, transfers, subscriptions] = await Promise.all([
    Expense.find({ userId, date: dateFilter })
      .populate('memberId', 'name color')
      .populate('categoryId', 'name color')
      .populate('subCategoryId', 'name')
      .populate('creditCardId', 'name bankName lastFourDigits')
      .populate('savingsAccountId', 'name bankName')
      .sort({ date: 1, createdAt: 1 }).lean(),
    Income.find({ userId, ...incomeFundingMatch(month, year) })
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
    Subscription.find({ userId, isActive: true })
      .populate('memberId', 'name color').populate('categoryId', 'name color').populate('subCategoryId', 'name')
      .populate('creditCardId', 'name bankName lastFourDigits').populate('savingsAccountId', 'name bankName').lean(),
  ]);

  const activities = [
    ...expenses.filter((row) => matchesExpenseAccount(row, accounts)).map((row) => ({
      id: `expense:${id(row)}`, recordId: id(row), type: 'expense', date: row.date, statementCategory: expenseStatementCategory(row),
      cardPurchase: isCardPurchase(row),
      memberId: id(row.memberId), member: name(row.memberId, 'Unassigned'), memberColor: row.memberId?.color,
      description: row.description || row.categoryId?.name || 'Expense', category: name(row.categoryId, 'Uncategorized'),
      subCategory: name(row.subCategoryId), account: row.creditCardId ? `${row.creditCardId.bankName || ''} ${row.creditCardId.name}`.trim() : row.savingsAccountId?.name || String(row.paymentMethod || '').replaceAll('_', ' '),
      amount: row.amount, signedAmount: -row.amount, notes: row.notes || '', internal: false,
    })),
    ...incomes
      .filter((row) => !accounts.size || accounts.has(incomeAccountKey(row))).map((row) => ({
      id: `income:${id(row)}`, recordId: id(row), type: 'income', date: row.date, statementCategory: 'income',
      memberId: id(row.memberId), member: name(row.memberId, 'Unassigned'), memberColor: row.memberId?.color,
      description: row.description || row.source || 'Income', category: row.source || 'Income', subCategory: '',
      account: row.savingsAccountId?.name || `${name(row.memberId, 'Household')} current account`, amount: row.amount, signedAmount: row.amount, notes: '', internal: false,
    })),
    ...transfers.flatMap((row) => {
      const from = transferAccount(row, 'from');
      const to = transferAccount(row, 'to');
      const outgoing = accounts.has(from.key);
      const incoming = accounts.has(to.key);
      if (accounts.size && !outgoing && !incoming) return [];
      const owner = (incoming && !outgoing ? to.owner : from.owner) || from.owner || to.owner;
      const fromBankAccount = row.fromAccountType === 'current' || row.fromAccountType === 'savings';
      const statementCategory = !accounts.size || outgoing
        ? isSavings(row) ? 'savings' : fromBankAccount && row.toAccountType === 'credit_card' ? 'expenses' : null
        : null;
      return [{
        id: `transfer:${id(row)}`, recordId: id(row), type: 'transfer', date: row.date, statementCategory,
        memberId: id(owner), member: name(owner, 'Household'), memberColor: owner?.color,
        description: row.description || 'Transfer', category: row.budgetTreatment === 'card_payment' ? 'Card payment' : 'Transfer', subCategory: '',
        account: `${from.label} -> ${to.label}`, amount: row.amount,
        signedAmount: (Number(incoming) - Number(outgoing)) * row.amount, notes: row.notes || '', internal: true,
      }];
    }),
  ].sort((a, b) => new Date(b.date) - new Date(a.date) || a.id.localeCompare(b.id));

  const existingSubscriptionIds = new Set(expenses.map((row) => id(row.subscriptionId)).filter(Boolean));
  const pending = subscriptions.filter((row) => !existingSubscriptionIds.has(id(row)) && matchesExpenseAccount(row, accounts)).map((row) => ({
    id: id(row), name: row.name, memberId: id(row.memberId), member: name(row.memberId, 'Unassigned'), memberColor: row.memberId?.color,
    dayOfMonth: row.dayOfMonth, amount: row.amount, category: name(row.categoryId), subCategory: name(row.subCategoryId),
  })).sort((a, b) => a.dayOfMonth - b.dayOfMonth || a.name.localeCompare(b.name));

  const memberMap = new Map();
  const totals = emptyTotals();
  for (const row of activities) {
    addActivity(totals, row);
    if (!row.memberId) continue;
    if (!memberMap.has(row.memberId)) {
      memberMap.set(row.memberId, { memberId: row.memberId, name: row.member, color: row.memberColor, ...emptyTotals() });
    }
    addActivity(memberMap.get(row.memberId), row);
  }

  return { period: { month, year, start, end: new Date(end.getTime() - 1) }, totals, members: [...memberMap.values()], activities, pending };
}

module.exports = monthlyStatement;
