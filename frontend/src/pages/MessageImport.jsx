import { AlertTriangle, CheckCircle2, ClipboardPaste, Loader2, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { expensesApi, incomeApi, messageImportApi } from '../services/api';
import { useApp } from '../context/AppContext';

const MAX_PASTE_LENGTH = 20000;
const confidenceLabel = (value) => value >= .8 ? 'High confidence' : value >= .55 ? 'Review suggested' : 'Low confidence';

function canImport(draft) {
  return draft.status === 'completed' && ['expense', 'income', 'refund'].includes(draft.classification);
}

function validationError(draft, baseCurrency) {
  if (!canImport(draft)) return 'Only completed expenses, income, and refunds can be saved.';
  if (!Number.isFinite(Number(draft.amount)) || Number(draft.amount) <= 0 || !draft.transactionDate || !draft.memberId) {
    return 'Enter a positive amount, date, and member.';
  }
  if (draft.currency !== baseCurrency) return `Convert the amount and set the currency to ${baseCurrency} before saving.`;
  if (draft.classification === 'expense' && !draft.categoryId) return 'Choose an expense category.';
  return '';
}

async function saveTransaction({ id, draft }) {
  const common = {
    clientMutationId: id,
    memberId: draft.memberId,
    amount: Number(draft.amount),
    date: draft.transactionDate,
    savingsAccountId: draft.accountType === 'savings' ? draft.accountId : null,
  };
  if (draft.classification === 'expense') {
    await expensesApi.create({
      ...common,
      categoryId: draft.categoryId,
      subCategoryId: draft.subCategoryId || null,
      description: draft.description || draft.merchant,
      paymentMethod: draft.accountType === 'credit_card' ? 'credit_card' : draft.accountType === 'savings' ? 'savings' : 'current_account',
      creditCardId: draft.accountType === 'credit_card' ? draft.accountId : null,
      notes: 'Created from AI-assisted message import.',
    });
    await messageImportApi.feedback({
      merchant: draft.merchant,
      description: draft.description,
      categoryId: draft.categoryId,
      subCategoryId: draft.subCategoryId || null,
    }).catch(() => null);
  } else {
    await incomeApi.create({
      ...common,
      source: draft.merchant || (draft.classification === 'refund' ? 'Refund' : 'Transaction credit'),
      description: draft.description,
    });
  }
}

export default function MessageImport() {
  const { currentUser } = useApp();
  const baseCurrency = currentUser?.currency || 'AED';
  const [message, setMessage] = useState('');
  const [rows, setRows] = useState([]);
  const [options, setOptions] = useState(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const selected = rows.filter((row) => row.selected);
  const canSave = selected.length > 0 && selected.every(({ draft }) => !validationError(draft, baseCurrency));

  function updateRow(id, changes) {
    setRows((current) => current.map((row) => row.id === id ? { ...row, ...changes } : row));
  }

  async function analyze() {
    setAnalyzing(true);
    setError('');
    setSuccess('');
    try {
      const { data } = await messageImportApi.analyze(message);
      setOptions(data.options);
      const seen = new Set();
      setRows(data.transactions.map(({ draft, duplicates }, index) => {
        const signature = JSON.stringify([
          draft.classification, draft.amount, draft.currency, draft.transactionDate,
          draft.memberId, draft.accountType, draft.accountId,
          (draft.merchant || draft.description || '').trim().toLowerCase(),
        ]);
        const duplicateInPaste = !!draft.amount && !!draft.transactionDate && seen.has(signature);
        if (canImport(draft)) seen.add(signature);
        const id = Array.from(crypto.getRandomValues(new Uint32Array(4)), (value) => value.toString(16).padStart(8, '0')).join('');
        return {
          id,
          number: index + 1,
          draft,
          duplicates,
          duplicateInPaste,
          selected: canImport(draft) && !duplicates.length && !duplicateInPaste,
        };
      }));
      if (!data.transactions.length) setError('No transaction messages were found in the pasted text.');
    } catch (cause) {
      setError(cause.response?.data?.error || cause.message || 'The messages could not be analyzed.');
    } finally {
      setAnalyzing(false);
    }
  }

  async function create() {
    if (!canSave || saving || analyzing) return;
    setSaving(true);
    setError('');
    setSuccess('');
    let saved = 0;
    for (const row of selected) {
      try {
        await saveTransaction(row);
        setRows((current) => current.filter((item) => item.id !== row.id));
        saved += 1;
      } catch (cause) {
        updateRow(row.id, { error: cause.response?.data?.error || cause.message || 'Could not save this transaction.' });
      }
    }
    if (saved) setSuccess(`Saved ${saved} transaction${saved === 1 ? '' : 's'}.`);
    if (saved < selected.length) setError('Some transactions could not be saved. Review the errors below and retry.');
    if (saved === rows.length) setMessage('');
    setSaving(false);
  }

  return (
    <div className="max-w-4xl mx-auto space-y-5">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wider text-indigo-500">AI-assisted entry</p>
        <h1 className="text-2xl font-bold text-slate-800 mt-1">Import transaction text</h1>
        <p className="text-sm text-slate-500 mt-1">Paste up to 25 bank or card messages together, then review and save the transactions you select.</p>
        <p className="text-xs leading-relaxed text-slate-400 mt-2">PockIt only processes text that you manually paste or explicitly share. No SMS messages are automatically read. No bank accounts are accessed.</p>
      </div>

      <section className="bg-white border border-slate-100 rounded-xl shadow-sm p-4 sm:p-5">
        <label htmlFor="import-messages" className="block text-sm font-semibold text-slate-700 mb-2">Transaction messages</label>
        <textarea id="import-messages" value={message} onChange={(event) => setMessage(event.target.value)} rows={7} disabled={analyzing || saving}
          placeholder="Paste your bank or card transaction messages here"
          className="w-full rounded-lg border border-slate-200 px-3 py-3 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-200 focus:border-indigo-400 resize-y" />
        <div className="mt-3 flex items-center justify-between gap-3">
          <span className="text-xs text-slate-400">{message.length.toLocaleString()}/{MAX_PASTE_LENGTH.toLocaleString()} characters</span>
          <button onClick={analyze} disabled={analyzing || saving || message.trim().length < 8 || message.length > MAX_PASTE_LENGTH}
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
            {analyzing ? <Loader2 size={17} className="animate-spin" /> : <Sparkles size={17} />}
            {analyzing ? 'Extracting...' : 'Extract transactions'}
          </button>
        </div>
      </section>

      {error && <div className="rounded-lg bg-rose-50 border border-rose-100 px-4 py-3 text-sm text-rose-700">{error}</div>}
      {success && <div className="rounded-lg bg-emerald-50 border border-emerald-100 px-4 py-3 text-sm text-emerald-700 flex gap-2"><CheckCircle2 size={18} />{success}</div>}

      {rows.length > 0 && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-bold text-slate-800">Review transactions ({rows.length})</h2>
            <button onClick={create} disabled={!canSave || saving || analyzing}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
              {saving ? <Loader2 size={17} className="animate-spin" /> : <ClipboardPaste size={17} />}
              {saving ? 'Saving...' : `Save selected (${selected.length})`}
            </button>
          </div>
          {rows.map((row) => (
            <TransactionReview key={row.id} row={row} options={options} baseCurrency={baseCurrency}
              disabled={saving || analyzing} onChange={(changes) => updateRow(row.id, changes)} />
          ))}
        </div>
      )}
    </div>
  );
}

function TransactionReview({ row, options, baseCurrency, disabled, onChange }) {
  const { draft, duplicates, duplicateInPaste, selected, error } = row;
  const category = options.categories.find((item) => item.id === draft.categoryId);
  const selectedAccount = options.accounts.find((item) => item.id === draft.accountId && item.type === draft.accountType);
  const warnings = [...draft.warnings];
  if (duplicates.length) warnings.unshift('Possible duplicate of an existing transaction. Select this draft only if it is a separate transaction.');
  if (duplicateInPaste) warnings.unshift('A similar transaction appears earlier in this paste.');
  const update = (key, value) => setDraft((current) => ({ ...current, [key]: value }));
  const setDraft = (change) => onChange({ draft: change(draft), error: '' });
  const issue = validationError(draft, baseCurrency);

  return (
    <fieldset disabled={disabled} className="min-w-0 bg-white border border-slate-100 rounded-xl shadow-sm overflow-hidden">
      <div className="p-4 sm:p-5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-bold text-slate-800">{row.number}. {draft.merchant || draft.description || 'Transaction'}</h3>
          <p className="text-xs text-slate-500 mt-1">AI classification: <span className="font-semibold capitalize">{draft.classification}</span> · {confidenceLabel(draft.confidence)} ({Math.round(draft.confidence * 100)}%)</p>
        </div>
        <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
          <input type="checkbox" checked={selected} disabled={!canImport(draft) && !selected}
            onChange={(event) => onChange({ selected: event.target.checked })} />
          Include in import
        </label>
        <span className={`px-2.5 py-1 rounded-full text-xs font-semibold ${draft.status === 'completed' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>{draft.status}</span>
      </div>

      {warnings.length > 0 && <div className="mx-4 sm:mx-5 mt-4 rounded-lg bg-amber-50 border border-amber-100 p-3 text-xs text-amber-800 space-y-1">
        {warnings.map((warning) => <p key={warning} className="flex gap-2"><AlertTriangle size={14} className="shrink-0 mt-0.5" />{warning}</p>)}
      </div>}

      <div className="p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label="Type"><select value={draft.classification} onChange={(e) => update('classification', e.target.value)} className="input"><option value="expense">Expense</option><option value="income">Income</option><option value="refund">Refund / recovery</option><option value="transfer">Transfer</option><option value="reminder">Reminder</option><option value="unknown">Unknown</option></select></Field>
        <Field label="Status"><select value={draft.status} onChange={(e) => update('status', e.target.value)} className="input"><option value="completed">Completed</option><option value="pending">Pending</option><option value="unknown">Unknown</option></select></Field>
        <Field label="Amount"><div className="flex gap-2"><input className="input flex-1" type="number" step="0.01" value={draft.amount || ''} onChange={(e) => update('amount', e.target.value)} /><input className="input w-24 uppercase" maxLength={3} value={draft.currency} onChange={(e) => update('currency', e.target.value.toUpperCase())} aria-label="Currency" /></div></Field>
        <Field label="Date"><input className="input" type="date" value={draft.transactionDate || ''} onChange={(e) => update('transactionDate', e.target.value)} /></Field>
        <Field label="Member"><select className="input" value={draft.memberId || ''} onChange={(e) => update('memberId', e.target.value)}><option value="">Select member</option>{options.members.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field>
        <Field label="Account"><select className="input" value={selectedAccount ? `${selectedAccount.type}:${selectedAccount.id}` : ''} onChange={(e) => { const [accountType, accountId] = e.target.value.split(':'); setDraft((current) => ({ ...current, accountType: accountType || null, accountId: accountId || null })); }}><option value="">Select account</option>{options.accounts.map((item) => <option key={`${item.type}:${item.id}`} value={`${item.type}:${item.id}`}>{item.name}{item.lastFourDigits ? ` •••• ${item.lastFourDigits}` : ''}</option>)}</select></Field>
        {draft.classification === 'expense' && <Field label="Category"><select className="input" value={draft.categoryId || ''} onChange={(e) => setDraft((current) => ({ ...current, categoryId: e.target.value, subCategoryId: null }))}><option value="">Select category</option>{options.categories.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field>}
        {draft.classification === 'expense' && <Field label="Subcategory"><select className="input" value={draft.subCategoryId || ''} onChange={(e) => update('subCategoryId', e.target.value)}><option value="">None</option>{(category?.subcategories || []).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field>}
        <div className="sm:col-span-2"><Field label="Description"><input className="input" value={draft.description || ''} onChange={(e) => update('description', e.target.value)} /></Field></div>
      </div>
      {(issue || error) && <p className="px-4 sm:px-5 pb-5 text-xs text-amber-700">{error || issue}</p>}
    </fieldset>
  );
}

function Field({ label, children }) {
  return <label className="block"><span className="block text-xs font-semibold text-slate-600 mb-1.5">{label}</span>{children}</label>;
}
