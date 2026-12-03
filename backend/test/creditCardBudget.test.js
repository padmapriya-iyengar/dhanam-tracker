const assert = require('node:assert/strict');
const test = require('node:test');
const CreditCardBudget = require('../src/models/CreditCardBudget');

test('budgets carry across missing months and year boundaries while preserving manual edits', async (t) => {
  const records = [
    { creditCardId: 'a', month: 2, year: 2027, budgetAmount: 900 },
    { creditCardId: 'a', month: 1, year: 2027, budgetAmount: 0, _id: 'january', notes: 'January note' },
    { creditCardId: 'b', month: 1, year: 2027, budgetAmount: 750 },
    { creditCardId: 'c', month: 12, year: 2026, budgetAmount: 0, manuallySet: true },
    { creditCardId: 'b', month: 11, year: 2026, budgetAmount: 500 },
    { creditCardId: 'a', month: 11, year: 2026, budgetAmount: 600, notes: 'November note' },
    { creditCardId: 'c', month: 11, year: 2026, budgetAmount: 400 },
  ];
  const find = t.mock.method(CreditCardBudget, 'find', () => ({
    sort(order) {
      assert.deepEqual(order, { year: -1, month: -1 });
      return { lean: async () => records.slice(1) };
    },
  }));

  const [a, b, c] = await CreditCardBudget.findEffectiveForMonth('household', 1, 2027);
  assert.deepEqual(find.mock.calls[0].arguments[0], {
    userId: 'household',
    $or: [{ year: 2027, month: { $lte: 1 } }, { year: { $lt: 2027 } }],
  });
  assert.equal(a.budgetAmount, 600);
  assert.equal(a._id, 'january');
  assert.equal(a.notes, 'January note');
  assert.equal(b.budgetAmount, 750);
  assert.equal(c.budgetAmount, 0);
  assert.equal(c._id, undefined);
});
