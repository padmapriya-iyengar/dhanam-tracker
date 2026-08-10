const CategoryGoal = require('../models/CategoryGoal');

async function ensureCategoryGoalIndexes() {
  const indexes = await CategoryGoal.collection.indexes();
  const legacyIndexes = indexes.filter((index) => (
    index.unique
    && Object.keys(index.key).length === 1
    && index.key.categoryId === 1
  ));

  for (const index of legacyIndexes) {
    await CategoryGoal.collection.dropIndex(index.name);
  }

  await CategoryGoal.collection.createIndex(
    { userId: 1, categoryId: 1 },
    { unique: true, name: 'userId_1_categoryId_1' }
  );

  return legacyIndexes.map((index) => index.name);
}

module.exports = ensureCategoryGoalIndexes;
