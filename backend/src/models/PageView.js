const mongoose = require('mongoose');

const pageViewSchema = new mongoose.Schema({
  path: { type: String, required: true, trim: true, maxlength: 200, index: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  ipAddress: { type: String, default: '', maxlength: 64 },
  visitorHash: { type: String, required: true, index: true },
  userAgent: { type: String, default: '', maxlength: 500 },
  expiresAt: { type: Date, required: true, index: { expires: 0 } },
}, { timestamps: true });

pageViewSchema.index({ createdAt: -1 });
pageViewSchema.index({ path: 1, createdAt: -1 });

module.exports = mongoose.model('PageView', pageViewSchema);
