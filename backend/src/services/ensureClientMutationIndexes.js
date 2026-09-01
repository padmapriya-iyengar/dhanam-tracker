const models = [
  require('../models/Expense'),
  require('../models/ExpenseRecovery'),
  require('../models/Income'),
  require('../models/Transfer'),
];

async function ensureClientMutationIndexes() {
  for (const Model of models) {
    await Model.updateMany({ clientMutationId: null }, { $unset: { clientMutationId: 1 } });
    const name = 'userId_1_clientMutationId_1';
    const indexes = await Model.collection.indexes();
    const existing = indexes.find((index) => index.name === name);
    const isPartial = existing?.partialFilterExpression?.clientMutationId?.$type === 'string';
    if (existing && !isPartial) await Model.collection.dropIndex(name);
    if (!existing || !isPartial) {
      await Model.collection.createIndex(
        { userId: 1, clientMutationId: 1 },
        { name, unique: true, partialFilterExpression: { clientMutationId: { $type: 'string' } } }
      );
    }
  }
}

module.exports = ensureClientMutationIndexes;
