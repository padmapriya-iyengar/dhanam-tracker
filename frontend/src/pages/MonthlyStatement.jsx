import { ArrowRightLeft, CalendarDays, CheckCircle2, ChevronDown, CreditCard, Download, FileText, Filter, Printer, ShoppingCart, TrendingUp, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import DirhamSymbol from '../components/DirhamSymbol';
import LoadingSpinner from '../components/LoadingSpinner';
import { useApp } from '../context/AppContext';
import { accountsApi, fmt, getCurrencyCode, monthlyStatementApi } from '../services/api';

const MONTHS = Array.from({ length: 12 }, (_, index) => ({ value: index + 1, label: new Date(2024, index, 1).toLocaleString('en', { month: 'long' }) }));
const TYPE_META = {
  expense: { label: 'Expense', icon: ShoppingCart, tone: 'bg-rose-50 text-rose-700' },
  card: { label: 'CC transaction', icon: CreditCard, tone: 'bg-violet-50 text-violet-700' },
  income: { label: 'Income', icon: TrendingUp, tone: 'bg-emerald-50 text-emerald-700' },
  transfer: { label: 'Transfer', icon: ArrowRightLeft, tone: 'bg-blue-50 text-blue-700' },
};

const activityType = (row) => row.cardPurchase ? 'card' : row.type;

const ACTIVITY_SECTIONS = [
  { key: 'income', title: 'Income', icon: TrendingUp },
  { key: 'expenses', title: 'Actual Expenses', icon: ShoppingCart },
  { key: 'card', title: 'CC Transactions', icon: CreditCard },
  { key: 'savings', title: 'Savings', icon: CalendarDays },
  { key: 'other', title: 'Other Activity', icon: ArrowRightLeft },
];

function money(value) {
  return `${getCurrencyCode()} ${fmt(Math.abs(value || 0))}`;
}

function accountLabel(account) {
  return [
    account.bankName,
    account.name,
    account.lastFourDigits ? `\u2022\u2022\u2022\u2022 ${account.lastFourDigits}` : '',
    account.type !== 'current' ? account.owner : '',
  ].filter(Boolean).join(' \u00b7 ');
}

function shortAccountLabel(account) {
  return [account.name, account.lastFourDigits ? `\u2022\u2022\u2022\u2022 ${account.lastFourDigits}` : ''].filter(Boolean).join(' ');
}

function AccountPicker({ accounts, selectedAccounts, accountKeys, onApply }) {
  const dialog = useRef(null);
  const [draft, setDraft] = useState([]);
  const selectionLabel = accountKeys.length === 1
    ? shortAccountLabel(selectedAccounts[0])
    : accountKeys.length > 1 ? `${accountKeys.length} accounts selected` : 'All accounts';

  function openPicker() {
    setDraft(accountKeys);
    dialog.current.showModal();
  }

  function apply(event) {
    event.preventDefault();
    onApply(accounts.filter(({ key }) => draft.includes(key)).map(({ key }) => key));
    dialog.current.close();
  }

  return (
    <>
      <button type="button" onClick={openPicker} disabled={!accounts.length} aria-haspopup="dialog"
        className="input flex items-center justify-between gap-2 text-left disabled:opacity-60">
        <span className="truncate">{selectionLabel}</span>
        <ChevronDown size={16} className="shrink-0 text-slate-500" />
      </button>
      <dialog ref={dialog} aria-labelledby="statement-account-title"
        className="no-print m-auto w-[calc(100%_-_2rem)] max-w-md overflow-hidden rounded-xl bg-white p-0 text-slate-800 shadow-xl backdrop:bg-slate-900/40">
        <form onSubmit={apply} className="flex max-h-[85dvh] flex-col">
          <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3">
            <h2 id="statement-account-title" className="font-semibold">Select accounts</h2>
            <button type="button" onClick={() => dialog.current.close()} aria-label="Close account picker"
              className="rounded-md p-2 text-slate-500 hover:bg-slate-100"><X size={18} /></button>
          </div>
          <div className="min-h-0 overflow-y-auto px-3 py-2">
            {accounts.map((account) => (
              <label key={account.key} className="flex cursor-pointer items-start gap-3 rounded-lg px-2 py-2 hover:bg-slate-50">
                <input type="checkbox" checked={draft.includes(account.key)} className="mt-1 shrink-0 accent-indigo-600"
                  onChange={(event) => {
                    const { checked } = event.target;
                    setDraft((current) => checked ? [...current, account.key] : current.filter((key) => key !== account.key));
                  }} />
                <span className="min-w-0 break-words text-sm">
                  <span className="block font-medium">{shortAccountLabel(account)}</span>
                  <span className="block text-xs text-slate-500">
                    {[account.bankName, account.type !== 'current' ? account.owner : ''].filter(Boolean).join(' \u00b7 ')}
                  </span>
                </span>
              </label>
            ))}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-4 py-3">
            <button type="button" onClick={() => setDraft([])} disabled={!draft.length}
              className="rounded px-2 py-1 text-sm font-medium text-indigo-700 hover:bg-indigo-50 disabled:opacity-50">Clear selection</button>
            <button type="submit" className="btn-primary">{draft.length ? `Apply (${draft.length})` : 'Show all accounts'}</button>
          </div>
        </form>
      </dialog>
    </>
  );
}

function csvCell(value) {
  const text = String(value ?? '');
  return `"${text.replaceAll('"', '""')}"`;
}

function statementCashFlow(row) {
  if (row.statementCategory === 'income') return row.amount;
  if (row.statementCategory === 'expenses') return -row.amount;
  return 0;
}

function downloadCsv(statement, activities, selectedAccounts) {
  const rows = [
    ['Date', 'Time', 'Member', 'Activity', 'Description', 'Category', 'Sub-category', 'Account / Route', 'Amount', 'Signed activity amount', 'Statement category', 'Net cash flow contribution', 'Notes'],
    ...activities.map((row) => {
      const date = new Date(row.date);
      return [date.toLocaleDateString('en-CA'), date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), row.member, TYPE_META[activityType(row)]?.label || row.type, row.description, row.category, row.subCategory, row.account, row.amount, row.signedAmount, row.statementCategory || '', statementCashFlow(row), row.notes];
    }),
  ];
  const csv = `\uFEFF${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}`;
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  const scope = selectedAccounts.length
    ? selectedAccounts.map(accountLabel).join('-').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 80)
    : 'household';
  link.download = `pockit-${scope}-statement-${statement.period.year}-${String(statement.period.month).padStart(2, '0')}.csv`;
  document.body.appendChild(link); link.click(); link.remove(); URL.revokeObjectURL(url);
}

function StatementSection({ title, subtitle, icon: Icon, children, defaultOpen = true, card = true }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className={card ? 'card' : ''}>
      <button type="button" onClick={() => setOpen((value) => !value)} className="statement-collapse-toggle no-print flex w-full items-center gap-2 text-left" aria-expanded={open}>
        <Icon size={17} className="text-indigo-500" />
        <div className="min-w-0 flex-1"><h2 className="font-semibold text-slate-800">{title}</h2>{subtitle && <p className="text-xs text-slate-400">{subtitle}</p>}</div>
        <ChevronDown size={17} className={`text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      <div className="statement-print-heading hidden items-center gap-2 print:flex"><Icon size={17} className="text-indigo-500" /><div><h2 className="font-semibold text-slate-800">{title}</h2>{subtitle && <p className="text-xs text-slate-400">{subtitle}</p>}</div></div>
      <div className={`statement-collapsible-content ${open ? 'mt-4 block' : 'hidden'}`}>{children}</div>
    </section>
  );
}

function StatementDay({ date, rows }) {
  const [open, setOpen] = useState(false);
  const dailyTotal = rows.reduce((sum, row) => sum + row.amount, 0);
  return (
    <article className="statement-day mb-4 overflow-hidden rounded-xl border border-slate-100 bg-white shadow-sm">
      <button type="button" onClick={() => setOpen((value) => !value)} className="flex w-full items-center justify-between gap-3 bg-slate-50 px-4 py-2 text-left" aria-expanded={open}>
        <div><p className="font-semibold text-slate-700">{new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', day: '2-digit', month: 'long' })}</p><p className="text-xs text-slate-400">{rows.length} activit{rows.length === 1 ? 'y' : 'ies'}</p></div>
        <div className="flex items-center gap-2"><p className="text-sm font-bold text-slate-700">{money(dailyTotal)}</p><ChevronDown size={16} className={`no-print text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`} /></div>
      </button>
      <div className={`statement-day-content divide-y divide-slate-100 ${open ? 'block' : 'hidden'}`}>{rows.map((row) => { const meta = TYPE_META[activityType(row)] || TYPE_META.transfer; const Icon = meta.icon; return <div key={row.id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] gap-3 px-4 py-3 sm:grid-cols-[5rem_7rem_minmax(0,1fr)_9rem]"><p className="hidden text-xs text-slate-400 sm:block">{new Date(row.date).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</p><div><span className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-[10px] font-semibold ${meta.tone}`}><Icon size={11} /> {meta.label}</span><p className="mt-1 text-xs font-medium text-slate-600">{row.member}</p></div><div className="min-w-0"><p className="truncate text-sm font-semibold text-slate-800">{row.description}</p><p className="truncate text-xs text-slate-400">{[row.category, row.subCategory, row.account, row.cardPurchase && row.statementCategory === 'savings' ? '#savings' : ''].filter(Boolean).join(' · ')}</p></div><p className={`text-right font-bold ${row.type === 'expense' ? 'text-rose-600' : row.type === 'income' ? 'text-emerald-600' : 'text-blue-600'}`}>{row.signedAmount < 0 ? '-' : row.signedAmount > 0 ? '+' : ''}<DirhamSymbol className="mr-0.5 inline h-[0.85em] w-auto align-middle" />{fmt(row.amount)}</p></div>; })}</div>
    </article>
  );
}

export default function MonthlyStatement() {
  const now = new Date();
  const { members, households, activeHouseholdId } = useApp();
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [year, setYear] = useState(now.getFullYear());
  const [memberId, setMemberId] = useState('');
  const [type, setType] = useState('');
  const [accounts, setAccounts] = useState([]);
  const [accountKeys, setAccountKeys] = useState([]);
  const accountFilter = accountKeys.join(',');
  const [accountError, setAccountError] = useState('');
  const [statement, setStatement] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    accountsApi.getAll()
      .then(({ data }) => { if (active) setAccounts(data); })
      .catch(() => { if (active) setAccountError('Could not load the account filter.'); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setStatement(null);
    monthlyStatementApi.get({ month, year, account: accountFilter || undefined })
      .then(({ data }) => { if (active) setStatement({ ...data, accountFilter }); })
      .catch((cause) => { if (active) setError(cause.response?.data?.error || cause.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [month, year, accountFilter]);

  const selectedAccounts = accounts.filter((item) => accountKeys.includes(item.key));
  const scopeLabel = selectedAccounts.length ? selectedAccounts.map(accountLabel).join(', ') : 'All accounts';
  const scopedMembers = statement?.members.filter((member) => !memberId || member.memberId === memberId) || [];
  const totals = (memberId ? scopedMembers[0] : statement?.totals) || { income: 0, expenses: 0, cardTransactions: 0, savings: 0, netCashFlow: 0 };

  const activities = useMemo(() => (statement?.activities || []).filter((row) => (!memberId || row.memberId === memberId) && (!type || activityType(row) === type)), [statement, memberId, type]);
  const activitySections = useMemo(() => {
    const sections = new Map(ACTIVITY_SECTIONS.map((section) => [
      section.key, { ...section, days: new Map(), count: 0, total: 0 },
    ]));
    for (const row of activities) {
      const section = sections.get(row.cardPurchase ? 'card' : row.statementCategory || 'other');
      const date = new Date(row.date).toLocaleDateString('en-CA');
      if (!section.days.has(date)) section.days.set(date, []);
      section.days.get(date).push(row);
      section.count += 1;
      section.total += row.amount;
    }
    return [...sections.values()].filter((section) => section.count || (!type && ['income', 'expenses', 'card'].includes(section.key)));
  }, [activities, type]);
  const activeHousehold = households.find((row) => row.householdId === activeHouseholdId);
  const periodLabel = `${MONTHS[month - 1].label} ${year}`;

  const ready = !loading && statement?.accountFilter === accountFilter && statement.period.month === month && statement.period.year === year;

  return (
    <div className="monthly-statement space-y-6">
      <header className="statement-header flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div><h1 className="page-title">Monthly Household Statement</h1><p className="mt-0.5 text-sm text-slate-500">{activeHousehold?.householdName || 'Household'}</p></div>
        <div className="no-print flex shrink-0 flex-wrap gap-2"><button type="button" disabled={!ready} onClick={() => downloadCsv(statement, activities, selectedAccounts)} className="btn-secondary"><Download size={15} /> Export CSV</button><button type="button" disabled={!ready} onClick={() => window.print()} className="btn-primary"><Printer size={15} /> Print / PDF</button></div>
      </header>

      <section className="no-print card grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5 [&>div]:min-w-0">
        <div><label className="label">Month</label><select className="input" value={month} onChange={(event) => setMonth(Number(event.target.value))}>{MONTHS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></div>
        <div><label className="label">Year</label><select className="input" value={year} onChange={(event) => setYear(Number(event.target.value))}>{Array.from({ length: 7 }, (_, index) => now.getFullYear() - 3 + index).map((item) => <option key={item}>{item}</option>)}</select></div>
        <div><label className="label">Member</label><select className="input" value={memberId} onChange={(event) => setMemberId(event.target.value)}><option value="">Entire household</option>{members.map((member) => <option key={member._id} value={member._id}>{member.name}</option>)}</select></div>
        <div>
          <span className="label">Accounts</span>
          <AccountPicker accounts={accounts} selectedAccounts={selectedAccounts} accountKeys={accountKeys} onApply={setAccountKeys} />
          {accountError && <p className="mt-1 text-xs text-rose-700">{accountError}</p>}
        </div>
        <div><label className="label">Activity</label><select className="input" value={type} onChange={(event) => setType(event.target.value)}><option value="">All activities</option>{Object.entries(TYPE_META).map(([value, meta]) => <option key={value} value={value}>{meta.label}</option>)}</select></div>
        {selectedAccounts.length > 0 && (
          <div className="col-span-full flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
            {selectedAccounts.map((account) => (
              <button key={account.key} type="button" title={accountLabel(account)} aria-label={`Remove ${accountLabel(account)} from filter`}
                onClick={() => setAccountKeys((current) => current.filter((key) => key !== account.key))}
                className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-800 hover:bg-indigo-100">
                <span className="truncate">{shortAccountLabel(account)}</span>
                <X size={13} className="shrink-0" />
              </button>
            ))}
            <button type="button" onClick={() => setAccountKeys([])}
              className="rounded px-2 py-1 text-xs font-semibold text-indigo-700 hover:bg-indigo-50">Clear all</button>
          </div>
        )}
      </section>

      {error && <div className="rounded-xl border border-rose-100 bg-rose-50 p-4 text-sm text-rose-700">{error}</div>}
      {loading && <LoadingSpinner text="Preparing monthly statement..." />}
      {ready && <>
        <section className="statement-title hidden border-b-2 border-slate-800 pb-4 print:block"><p className="text-2xl font-bold text-slate-900">{activeHousehold?.householdName || 'Household'}</p><p className="text-sm text-slate-500">Monthly Household Statement · {periodLabel} · {scopeLabel}</p></section>

        <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {[
            ['Income', totals.income, 'text-emerald-700'], ['CC Transactions', totals.cardTransactions, 'text-violet-700'],
            ['Actual Expenses', totals.expenses, 'text-rose-700'],
            ['Savings', totals.savings, 'text-blue-700'], ['Net cash flow', totals.netCashFlow, totals.netCashFlow >= 0 ? 'text-emerald-700' : 'text-rose-700'],
          ].map(([label, value, tone]) => <div key={label} className="rounded-xl border border-slate-100 bg-white p-4"><p className="text-xs font-semibold uppercase tracking-wide text-slate-400">{label}</p><p className={`mt-1 text-xl font-bold ${tone}`}><DirhamSymbol className="mr-0.5 inline h-[0.85em] w-auto align-middle" />{fmt(value)}</p></div>)}
        </section>

        <StatementSection title="Member summary" subtitle="Income and spending attributed to each household member" icon={Filter}>
          <div className="grid gap-3 sm:grid-cols-2">{scopedMembers.map((member) => <div key={member.memberId} className="rounded-xl border border-slate-100 p-3"><div className="mb-2 flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full" style={{ background: member.color || '#6366f1' }} /><p className="font-semibold text-slate-800">{member.name}</p><p className={`ml-auto font-bold ${member.netCashFlow >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>{member.netCashFlow < 0 ? '-' : ''}{money(member.netCashFlow)}</p></div><div className="grid grid-cols-2 gap-2 text-xs xl:grid-cols-4"><div><p className="text-slate-400">Income</p><p className="font-semibold text-emerald-700">{money(member.income)}</p></div><div><p className="text-slate-400">CC Transactions</p><p className="font-semibold text-violet-700">{money(member.cardTransactions)}</p></div><div><p className="text-slate-400">Actual Expenses</p><p className="font-semibold text-rose-700">{money(member.expenses)}</p></div><div><p className="text-slate-400">Savings</p><p className="font-semibold text-blue-700">{money(member.savings)}</p></div></div></div>)}</div>
        </StatementSection>

        {activitySections.map(({ key, title, icon, days, count, total }) => (
          <StatementSection key={key} title={title} subtitle={`${count} ${count === 1 ? 'transaction' : 'transactions'} · ${money(total)}`} icon={icon} card={false}>
            {count
              ? [...days].map(([date, rows]) => <StatementDay key={date} date={date} rows={rows} />)
              : <p className="py-2 text-sm text-slate-500">No transactions match the selected filters.</p>}
          </StatementSection>
        ))}
        {!activitySections.length && <p className="py-2 text-sm text-slate-500">No activity matches the selected filters.</p>}

        <StatementSection title="Planned but not recorded" subtitle={`Recurring items that have no expense for ${periodLabel}`} icon={FileText} defaultOpen={false}>{statement.pending.length === 0 ? <p className="flex items-center gap-2 text-sm text-emerald-600"><CheckCircle2 size={15} /> {accountKeys.length ? 'No unrecorded recurring items for the selected accounts.' : 'All recurring items are recorded.'}</p> : <div className="divide-y divide-slate-100">{statement.pending.map((row) => <div key={row.id} className="flex items-center gap-3 py-2.5"><span className="w-12 text-xs text-slate-400">Day {row.dayOfMonth}</span><div className="min-w-0 flex-1"><p className="truncate text-sm font-medium text-slate-700">{row.name}</p><p className="truncate text-xs text-slate-400">{row.member} · {[row.category, row.subCategory].filter(Boolean).join(' / ')}</p></div><p className="font-semibold text-amber-700"><DirhamSymbol className="mr-0.5 inline h-[0.85em] w-auto align-middle" />{fmt(row.amount)}</p></div>)}</div>}</StatementSection>
      </>}
    </div>
  );
}
