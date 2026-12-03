const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const Expense = require('../models/Expense');
const Income = require('../models/Income');
const Transfer = require('../models/Transfer');
const Subscription = require('../models/Subscription');
const SubCategory = require('../models/SubCategory');
const SavingsAccount = require('../models/SavingsAccount');
const monthlyFunding = require('../services/monthlyFunding');

const ALWAYS_EXCLUDED_RECURRING_SUB_CATEGORIES = [
  'Foreign Transfer',
  'Local Transfer',
  'Home Improvement',
];
const SAVINGS_EXPENSE_TAGS = ['savings', '#savings'];
const IGNORED_EXPENSE_TAGS = ['ignore', '#ignore'];
const isSavingsTagged = (tags) => tags?.some((tag) => SAVINGS_EXPENSE_TAGS.includes(tag));

function getDateRange(query) {
  const { period, date, month, year, week, quarter, half } = query;
  const y = parseInt(year) || new Date().getFullYear();
  let start, end, prevStart, prevEnd;

  switch (period) {
    case 'daily': {
      const d = date ? new Date(date) : new Date();
      start = new Date(d); start.setHours(0, 0, 0, 0);
      end = new Date(d); end.setHours(23, 59, 59, 999);
      prevStart = new Date(start); prevStart.setDate(prevStart.getDate() - 1);
      prevEnd = new Date(end); prevEnd.setDate(prevEnd.getDate() - 1);
      break;
    }
    case 'weekly': {
      const wk = parseInt(week) || getWeekNumber(new Date());
      const jan1 = new Date(y, 0, 1);
      const days = (wk - 1) * 7;
      start = new Date(jan1); start.setDate(jan1.getDate() + days);
      start.setHours(0, 0, 0, 0);
      end = new Date(start); end.setDate(start.getDate() + 6); end.setHours(23, 59, 59, 999);
      prevStart = new Date(start); prevStart.setDate(start.getDate() - 7);
      prevEnd = new Date(end); prevEnd.setDate(end.getDate() - 7);
      break;
    }
    case 'monthly': {
      const m = parseInt(month) || new Date().getMonth() + 1;
      start = new Date(y, m - 1, 1);
      end = new Date(y, m, 0, 23, 59, 59, 999);
      prevStart = new Date(y, m - 2, 1);
      prevEnd = new Date(y, m - 1, 0, 23, 59, 59, 999);
      break;
    }
    case 'quarterly': {
      const q = parseInt(quarter) || Math.ceil((new Date().getMonth() + 1) / 3);
      const startMonth = (q - 1) * 3;
      start = new Date(y, startMonth, 1);
      end = new Date(y, startMonth + 3, 0, 23, 59, 59, 999);
      prevStart = new Date(y, startMonth - 3, 1);
      prevEnd = new Date(y, startMonth, 0, 23, 59, 59, 999);
      break;
    }
    case 'halfyearly': {
      const h = parseInt(half) || (new Date().getMonth() < 6 ? 1 : 2);
      start = h === 1 ? new Date(y, 0, 1) : new Date(y, 6, 1);
      end = h === 1 ? new Date(y, 6, 0, 23, 59, 59, 999) : new Date(y, 12, 0, 23, 59, 59, 999);
      prevStart = h === 1 ? new Date(y - 1, 6, 1) : new Date(y, 0, 1);
      prevEnd = h === 1 ? new Date(y - 1, 12, 0, 23, 59, 59, 999) : new Date(y, 6, 0, 23, 59, 59, 999);
      break;
    }
    case 'yearly': {
      start = new Date(y, 0, 1);
      end = new Date(y, 11, 31, 23, 59, 59, 999);
      prevStart = new Date(y - 1, 0, 1);
      prevEnd = new Date(y - 1, 11, 31, 23, 59, 59, 999);
      break;
    }
    default: {
      start = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
      end = new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0, 23, 59, 59, 999);
      prevStart = new Date(new Date().getFullYear(), new Date().getMonth() - 1, 1);
      prevEnd = new Date(new Date().getFullYear(), new Date().getMonth(), 0, 23, 59, 59, 999);
    }
  }
  return { start, end, prevStart, prevEnd };
}

function getWeekNumber(d) {
  const oneJan = new Date(d.getFullYear(), 0, 1);
  return Math.ceil((((d - oneJan) / 86400000) + oneJan.getDay() + 1) / 7);
}

async function getAggregate(model, userId, dateRange) {
  const { start, end } = dateRange;
  const total = await model.aggregate([
    { $match: { userId, date: { $gte: start, $lte: end } } },
    { $group: { _id: null, total: { $sum: '$amount' } } },
  ]);
  return total[0]?.total || 0;
}

async function recurringExpenseFilter(userId, query) {
  if (query.excludeRecurring !== 'true') return {};

  const subscriptions = await Subscription.find({ userId, isActive: true }).select('categoryId subCategoryId');
  const excludedSubCategories = await SubCategory.find({
    name: { $in: ALWAYS_EXCLUDED_RECURRING_SUB_CATEGORIES },
    isActive: true,
  }).select('_id');

  const recurringAreas = subscriptions.map((subscription) => {
    const area = { categoryId: subscription.categoryId };
    if (subscription.subCategoryId) area.subCategoryId = subscription.subCategoryId;
    return area;
  });

  const filter = { subscriptionId: null };
  const excludedAreas = [
    ...recurringAreas,
    ...excludedSubCategories.map((subCategory) => ({ subCategoryId: subCategory._id })),
  ];
  if (excludedAreas.length > 0) filter.$nor = excludedAreas;
  return filter;
}

function expenseMatch(userId, start, end, recurringFilter = {}) {
  return { userId, date: { $gte: start, $lte: end }, ...recurringFilter };
}

function expenseSourceAccount(isSavings, member, savingsAccount) {
  if (isSavings) {
    const name = savingsAccount?.name || 'Savings account';
    const suffix = savingsAccount?.lastFourDigits ? ` · •••• ${savingsAccount.lastFourDigits}` : '';
    return { accountKey: `savings:${savingsAccount?._id || 'unknown'}`, accountName: name + suffix };
  }

  return {
    accountKey: `current:${member?._id || 'unknown'}`,
    accountName: member?.name ? `${member.name} · Current account` : 'Current account',
  };
}

function netExpenseStages(match, { includeAllRecoveries = false } = {}) {
  return [
    { $match: match },
    {
      $lookup: {
        from: 'expenserecoveries',
        let: { expenseId: '$_id' },
        pipeline: [
          {
            $match: {
              $expr: {
                $and: [
                  { $eq: ['$expenseId', '$$expenseId'] },
                  ...(includeAllRecoveries ? [] : [{ $eq: ['$budgetTreatment', 'reduce_expense'] }]),
                ],
              },
            },
          },
          { $group: { _id: null, amount: { $sum: '$amount' } } },
        ],
        as: 'budgetRecoveries',
      },
    },
    { $addFields: { recoveredForBudget: { $min: [{ $ifNull: [{ $first: '$budgetRecoveries.amount' }, 0] }, '$amount'] } } },
    { $addFields: { netAmount: { $max: [{ $subtract: ['$amount', '$recoveredForBudget'] }, 0] } } },
  ];
}

async function getExpenseAggregate(userId, dateRange, recurringFilter) {
  const { start, end } = dateRange;
  const total = await Expense.aggregate([
    ...netExpenseStages(expenseMatch(userId, start, end, recurringFilter)),
    { $group: { _id: null, total: { $sum: '$netAmount' } } },
  ]);
  return total[0]?.total || 0;
}

function parseObjectIds(value) {
  return String(value || '')
    .split(',')
    .map((id) => id.trim())
    .filter((id) => mongoose.Types.ObjectId.isValid(id))
    .map((id) => new mongoose.Types.ObjectId(id));
}

router.get('/custom', async (req, res) => {
  try {
    const { start, end } = getDateRange(req.query);
    const recurringFilter = await recurringExpenseFilter(req.user._id, req.query);
    const categoryIds = parseObjectIds(req.query.categoryIds);
    const subCategoryIds = parseObjectIds(req.query.subCategoryIds);

    const match = expenseMatch(req.user._id, start, end, recurringFilter);
    const selected = [];
    if (categoryIds.length > 0) selected.push({ categoryId: { $in: categoryIds } });
    if (subCategoryIds.length > 0) selected.push({ subCategoryId: { $in: subCategoryIds } });
    if (selected.length > 0) match.$or = selected;

    const [summary, bySubCategory, byCategory, byMember, dailyTrend, transactions] = await Promise.all([
      Expense.aggregate([
        ...netExpenseStages(match),
        { $group: { _id: null, total: { $sum: '$netAmount' }, count: { $sum: 1 } } },
      ]),
      Expense.aggregate([
        ...netExpenseStages(match),
        { $group: { _id: { categoryId: '$categoryId', subCategoryId: '$subCategoryId' }, total: { $sum: '$netAmount' }, count: { $sum: 1 } } },
        { $lookup: { from: 'categories', localField: '_id.categoryId', foreignField: '_id', as: 'category' } },
        { $unwind: '$category' },
        { $lookup: { from: 'subcategories', localField: '_id.subCategoryId', foreignField: '_id', as: 'subCategory' } },
        { $unwind: { path: '$subCategory', preserveNullAndEmptyArrays: true } },
        {
          $project: {
            _id: 0,
            categoryId: '$_id.categoryId',
            subCategoryId: '$_id.subCategoryId',
            categoryName: '$category.name',
            subCategoryName: { $ifNull: ['$subCategory.name', 'Uncategorized'] },
            color: '$category.color',
            total: 1,
            count: 1,
          },
        },
        { $sort: { total: -1 } },
      ]),
      Expense.aggregate([
        ...netExpenseStages(match),
        { $group: { _id: '$categoryId', total: { $sum: '$netAmount' }, count: { $sum: 1 } } },
        { $lookup: { from: 'categories', localField: '_id', foreignField: '_id', as: 'category' } },
        { $unwind: '$category' },
        { $project: { _id: 0, categoryId: '$_id', name: '$category.name', color: '$category.color', total: 1, count: 1 } },
        { $sort: { total: -1 } },
      ]),
      Expense.aggregate([
        ...netExpenseStages(match),
        { $group: { _id: '$memberId', total: { $sum: '$netAmount' }, count: { $sum: 1 } } },
        { $lookup: { from: 'members', localField: '_id', foreignField: '_id', as: 'member' } },
        { $unwind: '$member' },
        { $project: { _id: 0, memberId: '$_id', name: '$member.name', color: '$member.color', total: 1, count: 1 } },
        { $sort: { total: -1 } },
      ]),
      Expense.aggregate([
        ...netExpenseStages(match),
        {
          $group: {
            _id: { $dateToString: { format: '%Y-%m-%d', date: '$date' } },
            total: { $sum: '$netAmount' },
            count: { $sum: 1 },
          },
        },
        { $sort: { _id: 1 } },
      ]),
      Expense.find(match)
        .populate('memberId', 'name color role')
        .populate('categoryId', 'name color icon')
        .populate('subCategoryId', 'name')
        .sort({ date: -1, createdAt: -1, _id: -1 })
        .limit(100),
    ]);

    res.json({
      dateRange: { start, end },
      selected: { categoryIds, subCategoryIds },
      summary: {
        totalExpense: summary[0]?.total || 0,
        count: summary[0]?.count || 0,
      },
      bySubCategory,
      byCategory,
      byMember,
      dailyTrend,
      transactions,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/', async (req, res) => {
  try {
    const dateRange = getDateRange(req.query);
    const { start, end, prevStart, prevEnd } = dateRange;
    const recurringFilter = await recurringExpenseFilter(req.user._id, req.query);

    const includeAccountExpenses = req.query.includeAccountExpenses === 'true';
    const [
      expenseByCategory,
      expenseByMember,
      incomeByMember,
      totalExpense,
      matchedExpenses,
      cardPayments,
      matchedCardExpenses,
      totalIncome,
      prevTotalExpense,
      prevTotalIncome,
      dailyTrend,
    ] = await Promise.all([
      Expense.aggregate([
        ...netExpenseStages(expenseMatch(req.user._id, start, end, recurringFilter)),
        { $group: { _id: '$categoryId', total: { $sum: '$netAmount' }, count: { $sum: 1 } } },
        { $lookup: { from: 'categories', localField: '_id', foreignField: '_id', as: 'category' } },
        { $unwind: '$category' },
        { $project: { _id: 0, categoryId: '$_id', name: '$category.name', color: '$category.color', icon: '$category.icon', total: 1, count: 1 } },
        { $sort: { total: -1 } },
      ]),
      Expense.aggregate([
        ...netExpenseStages(expenseMatch(req.user._id, start, end, recurringFilter)),
        { $group: { _id: '$memberId', total: { $sum: '$netAmount' } } },
        { $lookup: { from: 'members', localField: '_id', foreignField: '_id', as: 'member' } },
        { $unwind: '$member' },
        { $project: { _id: 0, memberId: '$_id', name: '$member.name', color: '$member.color', total: 1 } },
      ]),
      Income.aggregate([
        { $match: { userId: req.user._id, date: { $gte: start, $lte: end } } },
        { $group: { _id: '$memberId', total: { $sum: '$amount' } } },
        { $lookup: { from: 'members', localField: '_id', foreignField: '_id', as: 'member' } },
        { $unwind: '$member' },
        { $project: { _id: 0, memberId: '$_id', name: '$member.name', color: '$member.color', total: 1 } },
      ]),
      getExpenseAggregate(req.user._id, { start, end }, recurringFilter),
      includeAccountExpenses ? Expense.aggregate([
        ...netExpenseStages(expenseMatch(req.user._id, start, end, {
          ...recurringFilter,
          $or: [
            { paymentMethod: { $in: ['current_account', 'debit_card', 'upi', 'netbanking', 'card', 'savings'] } },
            { paymentMethod: { $ne: 'credit_card' }, tags: { $in: SAVINGS_EXPENSE_TAGS } },
          ],
          tags: { $nin: IGNORED_EXPENSE_TAGS },
        })),
        { $project: { description: 1, date: 1, paymentMethod: 1, memberId: 1, savingsAccountId: 1, netAmount: 1, tags: 1 } },
      ]).then((items) => Expense.populate(items, [
        { path: 'memberId', select: 'name', match: { userId: req.user._id } },
        { path: 'savingsAccountId', model: SavingsAccount, select: 'name lastFourDigits', match: { userId: req.user._id } },
      ])) : [],
      includeAccountExpenses ? Transfer.find({
        userId: req.user._id,
        date: { $gte: start, $lte: end },
        fromAccountType: { $in: ['current', 'savings'] },
        toAccountType: 'credit_card',
        tags: { $nin: IGNORED_EXPENSE_TAGS },
      }).select('date amount tags fromAccountType fromMemberId fromSavingsAccountId toCreditCardId')
        .populate([
          { path: 'fromMemberId', select: 'name', match: { userId: req.user._id } },
          { path: 'fromSavingsAccountId', model: SavingsAccount, select: 'name lastFourDigits', match: { userId: req.user._id } },
          { path: 'toCreditCardId', select: 'bankName name', match: { userId: req.user._id } },
        ])
        .lean() : [],
      req.query.includeCreditCardExpenses === 'true' ? Expense.aggregate([
        ...netExpenseStages(expenseMatch(req.user._id, start, end, {
          paymentMethod: 'credit_card',
          tags: { $nin: IGNORED_EXPENSE_TAGS },
        }), { includeAllRecoveries: true }),
        { $match: { netAmount: { $gt: 0 } } },
        { $sort: { netAmount: -1, date: -1, _id: -1 } },
        { $project: { description: 1, date: 1, creditCardId: 1, netAmount: 1, tags: 1 } },
      ]).then((items) => Expense.populate(items, {
        path: 'creditCardId',
        select: 'name lastFourDigits',
        match: { userId: req.user._id },
      })) : [],
      getAggregate(Income, req.user._id, { start, end }),
      getExpenseAggregate(req.user._id, { start: prevStart, end: prevEnd }, recurringFilter),
      getAggregate(Income, req.user._id, { start: prevStart, end: prevEnd }),
      Expense.aggregate([
        ...netExpenseStages(expenseMatch(req.user._id, start, end, recurringFilter)),
        { $lookup: { from: 'categories', localField: 'categoryId', foreignField: '_id', as: 'category' } },
        { $unwind: '$category' },
        { $match: { 'category.name': { $ne: 'Finance & Loans' } } },
        {
          $group: {
            _id: { $dateToString: { format: '%Y-%m-%d', date: '$date' } },
            expenses: { $sum: '$netAmount' },
          },
        },
        { $sort: { _id: 1 } },
      ]),
    ]);

    const expenseItems = [
      ...matchedExpenses.map(({ memberId, savingsAccountId, ...item }) => ({
        ...item,
        ...expenseSourceAccount(item.paymentMethod === 'savings', memberId, savingsAccountId),
      })),
      ...cardPayments.map((payment) => {
        const card = payment.toCreditCardId;
        const cardLabel = card?.bankName || card?.name;
        return {
          _id: payment._id,
          date: payment.date,
          description: cardLabel ? `${cardLabel} Credit Card Bill` : 'Credit Card Bill',
          paymentMethod: payment.fromAccountType === 'savings' ? 'savings' : 'current_account',
          netAmount: payment.amount,
          tags: payment.tags,
          ...expenseSourceAccount(payment.fromAccountType === 'savings', payment.fromMemberId, payment.fromSavingsAccountId),
        };
      }),
    ].sort((a, b) => b.netAmount - a.netAmount || b.date - a.date || String(b._id).localeCompare(String(a._id)));
    const accountExpenseItems = [];
    const savingsExpenseItems = [];
    for (const { tags, ...item } of expenseItems) {
      if (isSavingsTagged(tags)) {
        savingsExpenseItems.push(item);
      } else {
        accountExpenseItems.push(item);
      }
    }
    const creditCardExpenseItems = [];
    const creditCardSavingsItems = [];
    for (const { tags, ...item } of matchedCardExpenses) {
      if (isSavingsTagged(tags)) {
        creditCardSavingsItems.push(item);
      } else {
        creditCardExpenseItems.push(item);
      }
    }

    const savings = totalIncome - totalExpense;
    const savingsRate = totalIncome > 0 ? ((savings / totalIncome) * 100).toFixed(1) : 0;
    const expenseChange = prevTotalExpense > 0 ? (((totalExpense - prevTotalExpense) / prevTotalExpense) * 100).toFixed(1) : 0;
    const incomeChange = prevTotalIncome > 0 ? (((totalIncome - prevTotalIncome) / prevTotalIncome) * 100).toFixed(1) : 0;
    const funding = (req.query.period || 'monthly') === 'monthly'
      ? await monthlyFunding(req.user._id, parseInt(req.query.month, 10) || start.getMonth() + 1, parseInt(req.query.year, 10) || start.getFullYear())
      : null;

    res.json({
      period: req.query.period || 'monthly',
      dateRange: { start, end },
      summary: {
        totalIncome,
        totalExpense,
        accountExpenses: accountExpenseItems.reduce((total, item) => total + item.netAmount, 0),
        savingsExpenses: savingsExpenseItems.reduce((total, item) => total + item.netAmount, 0),
        creditCardExpenses: creditCardExpenseItems.reduce((total, item) => total + item.netAmount, 0),
        creditCardSavings: creditCardSavingsItems.reduce((total, item) => total + item.netAmount, 0),
        savings,
        savingsRate: parseFloat(savingsRate),
        expenseChange: parseFloat(expenseChange),
        incomeChange: parseFloat(incomeChange),
        prevTotalExpense,
        prevTotalIncome,
      },
      expenseByCategory,
      accountExpenseItems,
      savingsExpenseItems,
      creditCardExpenseItems,
      creditCardSavingsItems,
      expenseByMember,
      incomeByMember,
      dailyTrend,
      funding,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Monthly trend for last N months
router.get('/trend', async (req, res) => {
  try {
    const months = parseInt(req.query.months) || 12;
    const now = new Date();
    const anchorYear = parseInt(req.query.year, 10) || now.getFullYear();
    const anchorMonth = parseInt(req.query.month, 10) || now.getMonth() + 1;
    const anchor = new Date(anchorYear, anchorMonth - 1, 1);
    const start = new Date(anchor.getFullYear(), anchor.getMonth() - months + 1, 1);
    const end = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0, 23, 59, 59, 999);
    const recurringFilter = await recurringExpenseFilter(req.user._id, req.query);

    const [expenseTrend, incomeTrend] = await Promise.all([
      Expense.aggregate([
        ...netExpenseStages({ userId: req.user._id, date: { $gte: start, $lte: end }, ...recurringFilter }),
        { $group: { _id: { month: '$month', year: '$year' }, total: { $sum: '$netAmount' } } },
        { $sort: { '_id.year': 1, '_id.month': 1 } },
      ]),
      Income.aggregate([
        { $match: { userId: req.user._id, date: { $gte: start, $lte: end } } },
        { $group: { _id: { month: '$month', year: '$year' }, total: { $sum: '$amount' } } },
        { $sort: { '_id.year': 1, '_id.month': 1 } },
      ]),
    ]);

    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const trendMap = {};

    for (let i = 0; i < months; i++) {
      const d = new Date(anchor.getFullYear(), anchor.getMonth() - months + 1 + i, 1);
      const key = `${d.getFullYear()}-${d.getMonth() + 1}`;
      trendMap[key] = { label: `${monthNames[d.getMonth()]} ${d.getFullYear()}`, income: 0, expenses: 0, savings: 0 };
    }

    expenseTrend.forEach(({ _id, total }) => {
      const key = `${_id.year}-${_id.month}`;
      if (trendMap[key]) trendMap[key].expenses = total;
    });
    incomeTrend.forEach(({ _id, total }) => {
      const key = `${_id.year}-${_id.month}`;
      if (trendMap[key]) trendMap[key].income = total;
    });

    const trend = Object.values(trendMap).map((t) => ({ ...t, savings: t.income - t.expenses }));
    res.json(trend);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
