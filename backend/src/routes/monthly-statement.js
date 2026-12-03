const express = require('express');
const monthlyStatement = require('../services/monthlyStatement');

const router = express.Router();

router.get('/', async (req, res) => {
  try {
    const now = new Date();
    const month = parseInt(req.query.month, 10) || now.getMonth() + 1;
    const year = parseInt(req.query.year, 10) || now.getFullYear();
    if (month < 1 || month > 12 || year < 2000 || year > 2200) return res.status(400).json({ error: 'Valid month and year are required' });
    const account = req.query.account ?? '';
    const accountKeys = typeof account === 'string' && account ? account.split(',') : [];
    if (typeof account !== 'string' || accountKeys.some((key) => !/^(current|savings|credit_card):[a-f0-9]{24}$/.test(key))) {
      return res.status(400).json({ error: 'Select valid accounts' });
    }
    res.json(await monthlyStatement(req.user._id, month, year, accountKeys));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

module.exports = router;
