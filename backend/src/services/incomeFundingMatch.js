function incomeFundingMatch(month, year) {
  const previous = new Date(year, month - 2, 1);
  return {
    $or: [
      { fundingOverride: true, fundingMonth: month, fundingYear: year },
      { fundingOverride: { $ne: true }, source: /^salary$/i, month: previous.getMonth() + 1, year: previous.getFullYear() },
      { fundingOverride: { $ne: true }, source: { $not: /^salary$/i }, month, year },
    ],
  };
}

module.exports = incomeFundingMatch;
