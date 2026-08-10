require('dotenv').config();
const mongoose = require('mongoose');
const User = require('./models/User');
const CategoryGoal = require('./models/CategoryGoal');
const ensureCategoryGoalIndexes = require('./services/ensureCategoryGoalIndexes');

async function migrateSecurity() {
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is required');
  await mongoose.connect(process.env.MONGODB_URI);

  const ownerEmail = (process.env.DEFAULT_USER_EMAIL || '').toLowerCase();
  const owner = ownerEmail ? await User.findOne({ email: ownerEmail }) : null;
  const legacyGoals = await CategoryGoal.countDocuments({ userId: { $exists: false } });
  if (legacyGoals && !owner) {
    throw new Error('Set DEFAULT_USER_EMAIL to the owner of existing category goals');
  }
  if (legacyGoals) await CategoryGoal.updateMany({ userId: { $exists: false } }, { userId: owner._id });

  await ensureCategoryGoalIndexes();
  console.log(`Security migration complete; assigned ${legacyGoals} legacy category goal(s).`);
  await mongoose.disconnect();
}

migrateSecurity().catch(async (error) => {
  console.error(`Security migration failed: ${error.message}`);
  await mongoose.disconnect();
  process.exit(1);
});
