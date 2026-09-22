const router = require('express').Router();
const Expense = require('../models/Expense');
const Income = require('../models/Income');
const Transfer = require('../models/Transfer');
router.get('/', async (req, res) => {
  try {
    const groups = await Promise.all([Expense, Income, Transfer].map((model) => model.distinct('tags', { userId: req.user._id })));
    res.json([...new Set(groups.flat())].sort((a, b) => a.localeCompare(b)));
  } catch (error) {
    res.status(500).json({ error: 'Unable to load tags' });
  }
});
module.exports = router;
