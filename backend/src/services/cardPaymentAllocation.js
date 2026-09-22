function allocateOpenCyclePayment(currentPayments, previousPurchases, previousPayments) {
  const previousOutstanding = Math.max(Number(previousPurchases || 0) - Number(previousPayments || 0), 0);
  const appliedToCurrent = Math.max(Number(currentPayments || 0) - previousOutstanding, 0);
  return { previousOutstanding, appliedToCurrent };
}

const roundMoney = (value) => Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;

function allocateOpenCycleEvents(previousOutstanding, purchases, payments) {
  let previousRemaining = Math.max(Number(previousOutstanding || 0), 0);
  let currentOutstanding = 0;
  let appliedToCurrent = 0;
  const events = [
    ...purchases.map((row) => ({ type: 'purchase', date: new Date(row.date), amount: Number(row.amount || 0) })),
    ...payments.map((row) => ({ type: 'payment', date: new Date(row.date), amount: Number(row.amount || 0) })),
  ].sort((a, b) => (a.date - b.date) || (a.type === 'purchase' ? -1 : 1));

  events.forEach((event) => {
    if (event.type === 'purchase') {
      currentOutstanding += event.amount;
      return;
    }
    const appliedToPrevious = Math.min(previousRemaining, event.amount);
    previousRemaining -= appliedToPrevious;
    const availableForCurrent = event.amount - appliedToPrevious;
    const currentReduction = Math.min(currentOutstanding, availableForCurrent);
    currentOutstanding -= currentReduction;
    appliedToCurrent += currentReduction;
  });
  return { previousRemaining, currentOutstanding, appliedToCurrent };
}

function settledRemaining(purchases, payments, tolerance = 0.5) {
  const remaining = roundMoney(Math.max(Number(purchases || 0) - Number(payments || 0), 0));
  return remaining < tolerance ? 0 : remaining;
}

function cardAccountPosition(previousPurchases, previousPayments, currentPurchases, advancePayments = 0) {
  const previousOutstanding = settledRemaining(previousPurchases, previousPayments);
  const currentOutstanding = Math.max(Number(currentPurchases || 0) - Number(advancePayments || 0), 0);
  return {
    previousOutstanding,
    currentOutstanding,
    totalOutstanding: roundMoney(previousOutstanding + currentOutstanding),
  };
}

module.exports = { allocateOpenCycleEvents, allocateOpenCyclePayment, cardAccountPosition, settledRemaining };
