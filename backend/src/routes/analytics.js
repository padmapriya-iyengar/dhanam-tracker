const crypto = require('crypto');
const express = require('express');
const PageView = require('../models/PageView');
const { requireAdmin } = require('../middleware/currentUser');

const router = express.Router();
const ALLOWED_RANGES = new Set([7, 30, 90]);

function normalizedPath(value) {
  if (typeof value !== 'string') return '';
  const path = value.trim().split('?')[0].split('#')[0];
  if (!path.startsWith('/') || path.length > 200 || path.startsWith('//')) return '';
  return path.replace(/\/+$/, '') || '/';
}

function clientIp(req) {
  const peer = req.socket?.remoteAddress || '';
  const localProxy = peer === '127.0.0.1' || peer === '::1' || peer === '::ffff:127.0.0.1';
  return localProxy ? (req.get('x-real-ip') || req.ip || peer) : (req.ip || peer);
}

router.post('/page-view', async (req, res) => {
  try {
    const path = normalizedPath(req.body?.path);
    if (!path) return res.status(400).json({ error: 'A valid page path is required' });

    const ipAddress = clientIp(req);
    const visitorHash = crypto
      .createHmac('sha256', process.env.AUTH_SECRET || 'dhanam-local-development-secret')
      .update(ipAddress || req.user._id.toString())
      .digest('hex');
    const retentionDays = Math.max(1, Number(process.env.ANALYTICS_RETENTION_DAYS) || 90);

    await PageView.create({
      path,
      userId: req.user._id,
      ipAddress,
      visitorHash,
      userAgent: (req.get('user-agent') || '').slice(0, 500),
      expiresAt: new Date(Date.now() + retentionDays * 24 * 60 * 60 * 1000),
    });
    return res.status(204).send();
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.get('/pages', requireAdmin, async (req, res) => {
  try {
    const days = Number(req.query.days) || 30;
    if (!ALLOWED_RANGES.has(days)) return res.status(400).json({ error: 'Days must be 7, 30, or 90' });
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const match = { createdAt: { $gte: since } };

    const [pages, totals, recent] = await Promise.all([
      PageView.aggregate([
        { $match: match },
        { $group: { _id: '$path', views: { $sum: 1 }, visitors: { $addToSet: '$visitorHash' }, lastViewedAt: { $max: '$createdAt' } } },
        { $project: { _id: 0, path: '$_id', views: 1, uniqueVisitors: { $size: '$visitors' }, lastViewedAt: 1 } },
        { $sort: { views: -1, path: 1 } },
      ]),
      PageView.aggregate([
        { $match: match },
        { $group: { _id: null, views: { $sum: 1 }, visitors: { $addToSet: '$visitorHash' } } },
        { $project: { _id: 0, views: 1, uniqueVisitors: { $size: '$visitors' } } },
      ]),
      PageView.find(match).sort({ createdAt: -1 }).limit(50).populate('userId', 'name email').lean(),
    ]);

    return res.json({ days, totals: totals[0] || { views: 0, uniqueVisitors: 0 }, pages, recent });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

module.exports = router;
