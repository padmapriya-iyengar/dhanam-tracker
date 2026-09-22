require('dotenv').config();
const express = require('express');
const cors = require('cors');
const mongoose = require('mongoose');
const { backfillExistingDataToDefaultUser, currentUser, requireAdmin, householdScope } = require('./middleware/currentUser');
const ensureHouseholds = require('./migrateHouseholds');
const seedDemoData = require('./seedDemoData');
const ensureCategoryGoalIndexes = require('./services/ensureCategoryGoalIndexes');
const ensureClientMutationIndexes = require('./services/ensureClientMutationIndexes');

const app = express();
const production = process.env.NODE_ENV === 'production';
if (production) {
  if (!process.env.AUTH_SECRET || process.env.AUTH_SECRET.length < 32) throw new Error('AUTH_SECRET must be at least 32 characters in production');
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is required in production');
  if (!process.env.CORS_ORIGIN) throw new Error('CORS_ORIGIN is required in production');
  if (!process.env.PUBLIC_APP_URL) throw new Error('PUBLIC_APP_URL is required in production');
  if (!process.env.RESEND_API_KEY || !process.env.EMAIL_FROM) throw new Error('Transactional email configuration is required in production');
  if (!process.env.GOOGLE_CLIENT_IDS) throw new Error('GOOGLE_CLIENT_IDS is required in production');
  if (process.env.CORS_ORIGIN.split(',').some((origin) => !origin.trim().startsWith('https://'))) {
    throw new Error('Production CORS_ORIGIN values must use HTTPS');
  }
}

app.disable('x-powered-by');
if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY) || 1);
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'Cache-Control': 'no-store',
  });
  if (production) res.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  if (production) {
    const sendJson = res.json.bind(res);
    res.json = (body) => sendJson(res.statusCode >= 500 && body?.error ? { error: 'Internal server error' } : body);
  }
  next();
});
const configuredOrigins = (process.env.CORS_ORIGIN || 'http://localhost:3000')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);
const localDevelopmentOrigin = /^http:\/\/(localhost|127\.0\.0\.1):\d+$/;
app.use(cors({
  origin(origin, callback) {
    if (!origin || configuredOrigins.includes(origin) || (process.env.NODE_ENV !== 'production' && localDevelopmentOrigin.test(origin))) {
      return callback(null, true);
    }
    return callback(new Error(`CORS origin not allowed: ${origin}`));
  },
}));
app.use(express.json({ limit: '256kb' }));

const loginAttempts = new Map();
app.use('/api/auth/login', (req, res, next) => {
  const now = Date.now();
  const recent = (loginAttempts.get(req.ip) || []).filter((time) => now - time < 15 * 60 * 1000);
  if (recent.length >= 10) return res.status(429).json({ error: 'Too many login attempts. Try again later.' });
  loginAttempts.set(req.ip, recent);
  res.on('finish', () => {
    if (res.statusCode === 401) loginAttempts.set(req.ip, [...recent, Date.now()]);
    else if (res.statusCode < 400) loginAttempts.delete(req.ip);
  });
  next();
});

// Routes
app.use('/api/auth', require('./routes/auth'));
app.use('/api/analytics', currentUser, require('./routes/analytics'));
app.use('/api/households', currentUser, require('./routes/households'));
app.use('/api/users', currentUser, requireAdmin, require('./routes/users'));
const financial = [currentUser, householdScope];
app.use('/api/members', financial, require('./routes/members'));
app.use('/api/categories', financial, require('./routes/categories'));
app.use('/api/income', financial, require('./routes/income'));
app.use('/api/expenses', financial, require('./routes/expenses'));
app.use('/api/reports', financial, require('./routes/reports'));
app.use('/api/monthly-statement', financial, require('./routes/monthly-statement'));
app.use('/api/insights', financial, require('./routes/insights'));
app.use('/api/message-import', financial, require('./routes/message-import'));
app.use('/api/chat', financial, require('./routes/chat'));
app.use('/api/balance', financial, require('./routes/balance'));
app.use('/api/savings', financial, require('./routes/savings'));
app.use('/api/credit-cards', financial, require('./routes/credit-cards'));
app.use('/api/transfers', financial, require('./routes/transfers'));
app.use('/api/tags', financial, require('./routes/tags'));
app.use('/api/accounts', financial, require('./routes/accounts'));
app.use('/api/subscriptions', financial, require('./routes/subscriptions'));
app.use('/api/category-goals', financial, require('./routes/category-goals'));
app.use('/api/mobile/home', financial, require('./routes/mobile-home'));
app.use('/api/mobile/capture', financial, require('./routes/mobile-capture'));

app.get('/api/health', (req, res) => res.json({ status: 'ok' }));

app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  if (error?.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON request body' });
  console.error('Unhandled request error:', error);
  return res.status(500).json({ error: 'Internal server error' });
});

const PORT = process.env.PORT || 5000;
const MONGODB_URI = process.env.MONGODB_URI;
if (!MONGODB_URI) throw new Error('MONGODB_URI is required');

mongoose
  .connect(MONGODB_URI)
  .then(async () => {
    console.log('Connected to MongoDB');
    await ensureClientMutationIndexes();
    if (!production || process.env.ENABLE_BOOTSTRAP_USERS === 'true') {
      await backfillExistingDataToDefaultUser();
      await seedDemoData();
      console.log('Bootstrap users are ready');
    }
    await ensureHouseholds();
    const removedGoalIndexes = await ensureCategoryGoalIndexes();
    if (removedGoalIndexes.length) console.log(`Removed legacy category-goal index(es): ${removedGoalIndexes.join(', ')}`);
    app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
  })
  .catch((err) => {
    console.error('MongoDB connection error:', err);
    process.exit(1);
  });
