const test = require('node:test');
const assert = require('node:assert/strict');
const monthlyStatement = require('../src/services/monthlyStatement');

test('monthly statements filter by account identity and include transfers in the matching direction', async (t) => {
  const member = { _id: 'member-1', name: 'Alex' };
  const savings = { _id: 'savings-1', name: 'Savings', memberId: member };
  const otherSavings = { ...savings, _id: 'savings-2' };
  const card = { _id: 'card-1', name: 'Rewards', memberId: member };
  const date = new Date(2026, 10, 10);
  const currentExpense = { _id: 'current', memberId: member, amount: 30, date, paymentMethod: 'debit_card', subscriptionId: 'recorded' };
  const savingsExpense = { _id: 'savings', memberId: member, amount: 15, date, paymentMethod: 'savings', savingsAccountId: savings };
  const cardExpense = { _id: 'card', memberId: member, amount: 45, date, paymentMethod: 'credit_card', creditCardId: card };
  const fromCurrent = { date, fromAccountType: 'current', fromMemberId: member };
  const pending = { memberId: member, name: 'Recurring', amount: 5, dayOfMonth: 15 };
  const fixtures = {
    Expense: [
      currentExpense, savingsExpense, cardExpense,
      { ...currentExpense, _id: 'tagged-current', amount: 7, tags: ['#savings'] },
      { ...cardExpense, _id: 'tagged-card', amount: 6, tags: ['savings'] },
    ],
    Income: [
      { _id: 'salary', memberId: member, amount: 200, date },
      { _id: 'interest', memberId: member, amount: 9, date, savingsAccountId: savings },
      { _id: 'recorded-transfer-credit', memberId: member, amount: 80, date, savingsAccountId: savings, source: 'Inward Remittance' },
      { _id: 'other-interest', memberId: member, amount: 4, date, savingsAccountId: otherSavings },
    ],
    Transfer: [
      { ...fromCurrent, _id: 'deposit', amount: 80, toAccountType: 'savings', toSavingsAccountId: savings },
      { ...fromCurrent, _id: 'payment', amount: 20, toAccountType: 'credit_card', toCreditCardId: card, budgetTreatment: 'card_payment' },
      { ...fromCurrent, _id: 'tagged-deposit', amount: 12, toAccountType: 'savings', toSavingsAccountId: savings, tags: ['savings'] },
    ],
    ExpenseRecovery: [{ _id: 'recovery', date, amount: 5, expenseId: cardExpense }],
    Subscription: [
      { ...pending, _id: 'recorded', paymentMethod: 'savings', savingsAccountId: savings },
      { ...pending, _id: 'savings-pending', paymentMethod: 'savings', savingsAccountId: savings },
      { ...pending, _id: 'card-pending', paymentMethod: 'credit_card', creditCardId: card },
    ],
  };
  for (const [name, rows] of Object.entries(fixtures)) {
    t.mock.method(require(`../src/models/${name}`), 'find', (filter) => {
      assert.equal(filter.userId, 'household');
      const query = { populate: () => query, sort: () => query, lean: async () => rows };
      return query;
    });
  }

  const household = await monthlyStatement('household', 11, 2026);
  assert.deepEqual(household.totals, { income: 293, expenses: 65, cardTransactions: 51, savings: 25, netCashFlow: 228 });
  const categories = Object.fromEntries(household.activities.map((row) => [row.recordId, row.statementCategory]));
  assert.equal(categories.card, null);
  assert.equal(categories.payment, 'expenses');
  assert.equal(categories.deposit, null);
  assert.equal(categories['tagged-current'], 'savings');
  assert.equal(categories['tagged-deposit'], 'savings');
  assert.ok(household.activities.filter((row) => row.type === 'transfer').every((row) => row.signedAmount === 0));

  const current = await monthlyStatement('household', 11, 2026, ['current:member-1']);
  assert.deepEqual(current.totals, { income: 200, expenses: 50, cardTransactions: 0, savings: 19, netCashFlow: 150 });
  assert.equal(current.activities.find((row) => row.recordId === 'deposit').signedAmount, -80);

  const filteredSavings = await monthlyStatement('household', 11, 2026, ['savings:savings-1']);
  assert.deepEqual(filteredSavings.totals, { income: 89, expenses: 15, cardTransactions: 0, savings: 0, netCashFlow: 74 });
  assert.equal(filteredSavings.activities.find((row) => row.recordId === 'deposit').signedAmount, 80);
  assert.deepEqual(filteredSavings.pending.map((row) => row.id), ['savings-pending']);
  assert.equal(filteredSavings.members[0].netCashFlow, 74);

  const filteredCard = await monthlyStatement('household', 11, 2026, ['credit_card:card-1']);
  assert.deepEqual(filteredCard.totals, { income: 0, expenses: 0, cardTransactions: 51, savings: 6, netCashFlow: 0 });
  assert.deepEqual(filteredCard.activities.map((row) => row.recordId), ['card', 'tagged-card', 'payment']);
  assert.deepEqual(filteredCard.pending.map((row) => row.id), ['card-pending']);

  const combined = await monthlyStatement('household', 11, 2026, ['current:member-1', 'savings:savings-1', 'savings:savings-1']);
  assert.deepEqual(combined.totals, { income: 289, expenses: 65, cardTransactions: 0, savings: 19, netCashFlow: 224 });
  assert.deepEqual(combined.activities.filter((row) => row.recordId === 'deposit').map((row) => row.signedAmount), [0]);
  assert.deepEqual(combined.activities.filter((row) => row.recordId === 'payment').map((row) => row.signedAmount), [-20]);

  fixtures.Income.push(
    { _id: 'unrelated-salary', memberId: member, amount: 80, date, savingsAccountId: savings, source: 'Salary' },
    { _id: 'different-account', memberId: member, amount: 80, date, savingsAccountId: otherSavings, source: 'Inward Remittance' },
    { _id: 'different-day', memberId: member, amount: 80, date: new Date(2026, 10, 11), savingsAccountId: savings, source: 'Inward Remittance' },
  );
  const withUnrelatedCredits = await monthlyStatement('household', 11, 2026);
  assert.deepEqual(
    withUnrelatedCredits.activities.filter((row) => row.type === 'income' && row.amount === 80).map((row) => row.recordId),
    ['different-day', 'different-account', 'recorded-transfer-credit', 'unrelated-salary'],
  );

  const empty = await monthlyStatement('household', 11, 2026, ['savings:empty']);
  assert.deepEqual(empty.activities, []);
  assert.equal(empty.totals.netCashFlow, 0);
});

test('January statement selects income by funding month, including December salary by default', async (t) => {
  for (const model of ['Expense', 'Transfer', 'Subscription']) {
    t.mock.method(require(`../src/models/${model}`), 'find', () => {
      const query = { populate: () => query, sort: () => query, lean: async () => [] };
      return query;
    });
  }
  const salaryDate = new Date(2026, 11, 28);
  const findIncome = t.mock.method(require('../src/models/Income'), 'find', () => {
    const query = {
      populate: () => query,
      sort: () => query,
      lean: async () => [{ _id: 'salary', source: 'Salary', date: salaryDate, amount: 500 }],
    };
    return query;
  });

  const statement = await monthlyStatement('household', 1, 2027);
  assert.deepEqual(findIncome.mock.calls[0].arguments[0], {
    userId: 'household',
    $or: [
      { fundingOverride: true, fundingMonth: 1, fundingYear: 2027 },
      { fundingOverride: { $ne: true }, source: /^salary$/i, month: 12, year: 2026 },
      { fundingOverride: { $ne: true }, source: { $not: /^salary$/i }, month: 1, year: 2027 },
    ],
  });
  assert.equal(statement.totals.income, 500);
  assert.equal(statement.totals.netCashFlow, 500);
  assert.equal(statement.activities[0].date, salaryDate);
});
