const normalizeTag = (value) => String(value).normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
function normalizeTags(values) {
  if (!Array.isArray(values) || values.some((value) => typeof value !== 'string')) throw new Error('Tags must be a list of text labels');
  const tags = [...new Set(values.map(normalizeTag).filter(Boolean))];
  if (tags.length > 20) throw new Error('Use up to 20 tags per transaction');
  if (tags.some((tag) => tag.length > 40)) throw new Error('Tags must be 40 characters or fewer');
  return tags;
}
module.exports = { normalizeTag, normalizeTags };
