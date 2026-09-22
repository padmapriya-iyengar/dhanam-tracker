const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeTags } = require('../src/services/tags');

test('tags normalize case, Unicode and whitespace, and deduplicate', () => {
  assert.deepEqual(normalizeTags([' Holiday  Trip ', 'holiday trip', '\uff28\uff2f\uff2c\uff29\uff24\uff21\uff39 trip', '', ' Family ']), ['holiday trip', 'family']);
});

test('tags reject malformed and oversized input', () => {
  for (const invalid of ['holiday', null, [12], ['a'.repeat(41)], Array.from({ length: 21 }, (_, i) => `tag ${i}`)]) assert.throws(() => normalizeTags(invalid));
});

for (const name of ['Expense', 'Income', 'Transfer']) {
  test(`${name} persists normalized tags and supports removing all tags`, () => {
    const Model = require(`../src/models/${name}`);
    const record = new Model({ tags: [' Holiday ', 'HOLIDAY', 'Family'] });
    assert.deepEqual(record.toObject().tags, ['holiday', 'family']);
    record.tags = [];
    assert.deepEqual(record.toObject().tags, []);
    assert.deepEqual(new Model().tags.toObject(), []);
    const query = Model.findOneAndUpdate({}, { tags: [' Holiday ', 'HOLIDAY'] });
    assert.deepEqual(query._castUpdate(query.getUpdate()).$set.tags.toObject(), ['holiday']);
    assert.throws(() => Model.findOneAndUpdate({}, { tags: [12] })._castUpdate({ tags: [12] }));
  });
}


test('suggestions combine all transaction types within the requesting household', async () => {
  const models = ['Expense', 'Income', 'Transfer'].map((name) => require(`../src/models/${name}`));
  const original = models.map((model) => model.distinct);
  try {
    models.forEach((model, index) => { model.distinct = async (field, filter) => {
      assert.equal(field, 'tags');
      assert.deepEqual(filter, { userId: 'household-a' });
      return [['family', 'holiday'], ['salary', 'family'], ['holiday']][index];
    }; });
    const router = require('../src/routes/tags');
    let response;
    await router.stack[0].route.stack[0].handle({ user: { _id: 'household-a' } }, { json: (value) => { response = value; } });
    assert.deepEqual(response, ['family', 'holiday', 'salary']);
  } finally { models.forEach((model, index) => { model.distinct = original[index]; }); }
});
