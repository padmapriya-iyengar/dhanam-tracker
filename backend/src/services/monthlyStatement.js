const Expense = require('../models/Expense');
const ExpenseRecovery = require('../models/ExpenseRecovery');
const Income = require('../models/Income');
const Subscription = require('../models/Subscription');
const Transfer = require('../models/Transfer');

const id = (value) => value?._id?.toString?.() || value?.toString?.() || '';
const name = (value, fallback = '') => value?.name || fallback;
const statementDay = new Intl.DateTimeFormat('en-CA', {
  timeZone: process.env.APP_TIMEZONE || 'Asia/Dubai', year: 'numeric', month: '2-digit', day: '2-digit',
});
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

function withoutRecordedTransferCredits(incomes, transfers) {
  const matches = new Map();
  const creditKey = (account, row) => `${account}|${statementDay.format(new Date(row.date))}|${row.amount}`;

  for (const row of transfers) {
    const { key } = transferAccount(row, 'to');
    if (!key) continue;
    const match = creditKey(key, row);
    matches.set(match, (matches.get(match) || 0) + 1);
  }

  const candidates = new Map();
  for (const row of incomes) {
    if (!/\b(?:remittance|(?:(?:inward|incoming|bank|funds?)\s+transfer)|transfer\s+(?:in|from|received))\b/i.test(`${row.source || ''} ${row.description || ''}`)) continue;
    const account = incomeAccountKey(row);
    if (!account) continue;
    const match = creditKey(account, row);
    if (!matches.has(match)) continue;
    if (!candidates.has(match)) candidates.set(match, []);
    candidates.get(match).push(row);
  }

  // Leave ambiguous groups visible rather than guessing which credit matches.
  const duplicates = new Set();
  for (const [match, rows] of candidates) {
    if (rows.length === matches.get(match)) rows.forEach((row) => duplicates.add(row));
  }
  return incomes.filter((row) => !duplicates.has(row));
}

const emptyTotals = () => ({ income: 0, expenses: 0, recoveries: 0, transfers: 0, netCashFlow: 0 });

function addActivity(totals, row) {
  if (row.type === 'income') totals.income += row.amount;
  if (row.type === 'expense') totals.expenses += row.amount;
  if (row.type === 'recovery') totals.recoveries += row.amount;
  if (row.type === 'transfer') totals.transfers += row.amount;
  totals.netCashFlow += row.signedAmount;
}

async function monthlyStatement(userId, month, year, accountKeys = []) {
  const accounts = new Set(accountKeys);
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
    ...expenses.filter((row) => matchesExpenseAccount(row, accounts)).map((row) => ({
      id: `expense:${id(row)}`, recordId: id(row), type: 'expense', date: row.date,
      memberId: id(row.memberId), member: name(row.memberId, 'Unassigned'), memberColor: row.memberId?.color,
      description: row.description || row.categoryId?.name || 'Expense', category: name(row.categoryId, 'Uncategorized'),
      subCategory: name(row.subCategoryId), account: row.creditCardId ? `${row.creditCardId.bankName || ''} ${row.creditCardId.name}`.trim() : row.savingsAccountId?.name || String(row.paymentMethod || '').replaceAll('_', ' '),
      amount: row.amount, signedAmount: -row.amount, notes: row.notes || '', internal: false,
    })),
    ...withoutRecordedTransferCredits(incomes, transfers)
      .filter((row) => !accounts.size || accounts.has(incomeAccountKey(row))).map((row) => ({
      id: `income:${id(row)}`, recordId: id(row), type: 'income', date: row.date,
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
      return [{
        id: `transfer:${id(row)}`, recordId: id(row), type: 'transfer', date: row.date,
        memberId: id(owner), member: name(owner, 'Household'), memberColor: owner?.color,
        description: row.description || 'Transfer', category: row.budgetTreatment === 'card_payment' ? 'Card payment' : 'Transfer', subCategory: '',
        account: `${from.label} -> ${to.label}`, amount: row.amount,
        signedAmount: (Number(incoming) - Number(outgoing)) * row.amount, notes: row.notes || '', internal: true,
      }];
    }),
    ...recoveries.filter((row) => row.expenseId && matchesExpenseAccount(row.expenseId, accounts)).map((row) => ({
      id: `recovery:${id(row)}`, recordId: id(row), type: 'recovery', date: row.date,
      memberId: id(row.expenseId.memberId), member: name(row.expenseId.memberId, 'Unassigned'), memberColor: row.expenseId.memberId?.color,
      description: row.notes || 'Expense recovery', category: name(row.expenseId.categoryId, 'Recovery'), subCategory: '',
      account: String(row.source || 'other').replaceAll('_', ' '), amount: row.amount, signedAmount: row.amount, notes: '', internal: false,
    })),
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
