const test = require('node:test');
const assert = require('node:assert/strict');
const router = require('../src/routes/message-import');

test('message analysis returns one normalized draft per transaction and preserves the single-message response', async (t) => {
  const memberId = '000000000000000000000001';
  const categoryId = '000000000000000000000002';
  const user = { _id: 'household-a', currency: 'AED' };
  const modelData = {
    Member: [{ _id: memberId, name: 'Member' }],
    Category: [{ _id: categoryId, name: 'Groceries' }],
    SubCategory: [],
    CreditCard: [],
    SavingsAccount: [],
    MessageCategoryLearning: [],
  };
  for (const [name, rows] of Object.entries(modelData)) {
    t.mock.method(require(`../src/models/${name}`), 'find', () => {
      const query = { lean: async () => rows, sort: () => query, limit: () => query };
      return query;
    });
  }

  const duplicateQueries = [];
  t.mock.method(require('../src/models/Expense'), 'find', (filter) => {
    duplicateQueries.push(filter);
    return { limit: () => ({ lean: async () => filter.amount === 25 ? [{ _id: 'existing', amount: 25 }] : [] }) };
  });

  const expense = {
    classification: 'expense', status: 'completed', amount: 25, transactionDate: '2026-12-01',
    merchant: 'Grocery', accountType: 'current', accountId: memberId, categoryId,
  };
  let modelResponse = {
    transactions: [expense, { ...expense, amount: 42, categoryId: memberId }, { classification: 'reminder', status: 'pending' }],
    tooManyTransactions: false,
  };
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    const { messages } = JSON.parse(options.body);
    assert.ok(messages.at(-1).content.includes('AED 25 at Grocery'));
    return { ok: true, json: async () => ({ choices: [{ message: { content: JSON.stringify(modelResponse) } }] }) };
  });

  const analyze = router.stack.find(({ route }) => route.path === '/analyze').route.stack[0].handle;
  async function submit(body) {
    const response = { statusCode: 200 };
    await analyze({ user, body }, {
      status(code) { response.statusCode = code; return this; },
      json(data) { response.data = data; },
    });
    return response;
  }

  const previousKey = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = 'test-key';
  t.after(() => {
    if (previousKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = previousKey;
  });

  const batch = await submit({ batch: true, message: 'AED 25 at Grocery\nAED 42 at Grocery\nCard payment due tomorrow' });
  assert.equal(batch.statusCode, 200);
  assert.deepEqual(batch.data.transactions.map(({ draft }) => draft.amount), [25, 42, null]);
  assert.deepEqual(batch.data.transactions.map(({ duplicates }) => duplicates.length), [1, 0, 0]);
  assert.equal(batch.data.transactions[0].draft.memberId, memberId);
  assert.equal(batch.data.transactions[1].draft.categoryId, null);
  assert.equal(batch.data.transactions[2].draft.status, 'pending');
  assert.deepEqual(duplicateQueries.map(({ userId, amount }) => [userId, amount]), [[user._id, 25], [user._id, 42]]);

  modelResponse = expense;
  const single = await submit({ message: 'AED 25 at Grocery' });
  assert.equal(single.statusCode, 200);
  assert.deepEqual(single.data.draft, batch.data.transactions[0].draft);
  assert.deepEqual(single.data.options, batch.data.options);

  modelResponse = { transactions: [], tooManyTransactions: true };
  assert.equal((await submit({ batch: true, message: 'AED 25 at Grocery' })).statusCode, 400);
  assert.equal((await submit({ batch: true, message: 'x'.repeat(20001) })).statusCode, 400);
});
