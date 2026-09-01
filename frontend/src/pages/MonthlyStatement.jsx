import { ArrowRightLeft, CalendarDays, CheckCircle2, ChevronDown, Download, FileText, Filter, Printer, ShoppingCart, TrendingUp, Undo2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import DirhamSymbol from '../components/DirhamSymbol';
import LoadingSpinner from '../components/LoadingSpinner';
import { useApp } from '../context/AppContext';
import { fmt, getCurrencyCode, monthlyStatementApi } from '../services/api';

const MONTHS = Array.from({ length: 12 }, (_, index) => ({ value: index + 1, label: new Date(2024, index, 1).toLocaleString('en', { month: 'long' }) }));
const TYPE_META = {
  expense: { label: 'Expense', icon: ShoppingCart, tone: 'bg-rose-50 text-rose-700' },
  income: { label: 'Income', icon: TrendingUp, tone: 'bg-emerald-50 text-emerald-700' },
  transfer: { label: 'Transfer', icon: ArrowRightLeft, tone: 'bg-blue-50 text-blue-700' },
  recovery: { label: 'Recovery', icon: Undo2, tone: 'bg-violet-50 text-violet-700' },
};

function money(value) {
  return `${getCurrencyCode()} ${fmt(Math.abs(value || 0))}`;
}

function csvCell(value) {
  const text = String(value ?? '');
  return `"${text.replaceAll('"', '""')}"`;
}

function downloadCsv(statement, activities) {
  const rows = [
    ['Date', 'Time', 'Member', 'Activity', 'Description', 'Category', 'Sub-category', 'Account / Route', 'Amount', 'Household cash flow', 'Notes'],
    ...activities.map((row) => {
      const date = new Date(row.date);
      return [date.toLocaleDateString('en-CA'), date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), row.member, TYPE_META[row.type]?.label || row.type, row.description, row.category, row.subCategory, row.account, row.amount, row.signedAmount, row.notes];
    }),
  ];
  const csv = `\uFEFF${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}`;
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `pockit-household-statement-${statement.period.year}-${String(statement.period.month).padStart(2, '0')}.csv`;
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
  const dailyNet = rows.reduce((sum, row) => sum + row.signedAmount, 0);
  return (
    <article className="statement-day mb-4 overflow-hidden rounded-xl border border-slate-100 bg-white shadow-sm">
      <button type="button" onClick={() => setOpen((value) => !value)} className="flex w-full items-center justify-between gap-3 bg-slate-50 px-4 py-2 text-left" aria-expanded={open}>
        <div><p className="font-semibold text-slate-700">{new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', day: '2-digit', month: 'long' })}</p><p className="text-xs text-slate-400">{rows.length} activit{rows.length === 1 ? 'y' : 'ies'}</p></div>
        <div className="flex items-center gap-2"><p className={`text-sm font-bold ${dailyNet >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>Net {dailyNet >= 0 ? '+' : '-'}{money(dailyNet)}</p><ChevronDown size={16} className={`no-print text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`} /></div>
      </button>
      <div className={`statement-day-content divide-y divide-slate-100 ${open ? 'block' : 'hidden'}`}>{rows.map((row) => { const meta = TYPE_META[row.type] || TYPE_META.transfer; const Icon = meta.icon; return <div key={row.id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] gap-3 px-4 py-3 sm:grid-cols-[5rem_7rem_minmax(0,1fr)_9rem]"><p className="hidden text-xs text-slate-400 sm:block">{new Date(row.date).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</p><div><span className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-[10px] font-semibold ${meta.tone}`}><Icon size={11} /> {meta.label}</span><p className="mt-1 text-xs font-medium text-slate-600">{row.member}</p></div><div className="min-w-0"><p className="truncate text-sm font-semibold text-slate-800">{row.description}</p><p className="truncate text-xs text-slate-400">{[row.category, row.subCategory, row.account].filter(Boolean).join(' · ')}</p></div><p className={`text-right font-bold ${row.type === 'expense' ? 'text-rose-600' : row.type === 'income' || row.type === 'recovery' ? 'text-emerald-600' : 'text-blue-600'}`}>{row.type === 'expense' ? '-' : row.type === 'transfer' ? '' : '+'}<DirhamSymbol className="mr-0.5 inline h-[0.85em] w-auto align-middle" />{fmt(row.amount)}</p></div>; })}</div>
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
  const [statement, setStatement] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    setLoading(true); setError(''); setStatement(null);
    monthlyStatementApi.get({ month, year }).then(({ data }) => setStatement(data)).catch((cause) => setError(cause.response?.data?.error || cause.message)).finally(() => setLoading(false));
  }, [month, year]);

  const activities = useMemo(() => (statement?.activities || []).filter((row) => (!memberId || row.memberId === memberId) && (!type || row.type === type)), [statement, memberId, type]);
  const grouped = useMemo(() => activities.reduce((groups, row) => {
    const key = new Date(row.date).toLocaleDateString('en-CA');
    if (!groups[key]) groups[key] = [];
    groups[key].push(row);
    return groups;
  }, {}), [activities]);
  const activeHousehold = households.find((row) => row.householdId === activeHouseholdId);
  const periodLabel = `${MONTHS[month - 1].label} ${year}`;

  if (loading) return <LoadingSpinner text="Preparing monthly statement..." />;

  return (
    <div className="monthly-statement space-y-6">
      <header className="statement-header flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div><h1 className="page-title">Monthly Household Statement</h1><p className="mt-0.5 text-sm text-slate-500">{activeHousehold?.householdName || 'Household'} · consolidated activity across all members</p></div>
        <div className="no-print flex flex-wrap gap-2"><button type="button" onClick={() => downloadCsv(statement, activities)} className="btn-secondary"><Download size={15} /> Export CSV</button><button type="button" onClick={() => window.print()} className="btn-primary"><Printer size={15} /> Print / PDF</button></div>
      </header>

      <section className="no-print card grid grid-cols-2 gap-3 md:grid-cols-4">
        <div><label className="label">Month</label><select className="input" value={month} onChange={(event) => setMonth(Number(event.target.value))}>{MONTHS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></div>
        <div><label className="label">Year</label><select className="input" value={year} onChange={(event) => setYear(Number(event.target.value))}>{Array.from({ length: 7 }, (_, index) => now.getFullYear() - 3 + index).map((item) => <option key={item}>{item}</option>)}</select></div>
        <div><label className="label">Member</label><select className="input" value={memberId} onChange={(event) => setMemberId(event.target.value)}><option value="">Entire household</option>{members.map((member) => <option key={member._id} value={member._id}>{member.name}</option>)}</select></div>
        <div><label className="label">Activity</label><select className="input" value={type} onChange={(event) => setType(event.target.value)}><option value="">All activities</option>{Object.entries(TYPE_META).map(([value, meta]) => <option key={value} value={value}>{meta.label}</option>)}</select></div>
      </section>

      {error && <div className="rounded-xl border border-rose-100 bg-rose-50 p-4 text-sm text-rose-700">{error}</div>}
      {statement && <>
        <section className="statement-title hidden border-b-2 border-slate-800 pb-4 print:block"><p className="text-2xl font-bold text-slate-900">{activeHousehold?.householdName || 'Household'}</p><p className="text-sm text-slate-500">Monthly Household Statement · {periodLabel}</p></section>

        <section className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          {[
            ['Income', statement.totals.income, 'text-emerald-700'], ['Expenses', statement.totals.expenses, 'text-rose-700'],
            ['Recoveries', statement.totals.recoveries, 'text-violet-700'], ['Transfers', statement.totals.transfers, 'text-blue-700'], ['Net cash flow', statement.totals.netCashFlow, statement.totals.netCashFlow >= 0 ? 'text-emerald-700' : 'text-rose-700'],
          ].map(([label, value, tone]) => <div key={label} className="rounded-xl border border-slate-100 bg-white p-4"><p className="text-xs font-semibold uppercase tracking-wide text-slate-400">{label}</p><p className={`mt-1 text-xl font-bold ${tone}`}><DirhamSymbol className="mr-0.5 inline h-[0.85em] w-auto align-middle" />{fmt(value)}</p>{label === 'Transfers' && <p className="mt-1 text-[10px] text-slate-400">Excluded from net cash flow</p>}</div>)}
        </section>

        <StatementSection title="Member summary" subtitle="Income and spending attributed to each household member" icon={Filter}>
          <div className="grid gap-3 sm:grid-cols-2">{statement.members.map((member) => <div key={member.memberId} className="rounded-xl border border-slate-100 p-3"><div className="mb-2 flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full" style={{ background: member.color || '#6366f1' }} /><p className="font-semibold text-slate-800">{member.name}</p><p className={`ml-auto font-bold ${member.netCashFlow >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>{money(member.netCashFlow)}</p></div><div className="grid grid-cols-3 gap-2 text-xs"><div><p className="text-slate-400">Income</p><p className="font-semibold text-emerald-700">{money(member.income)}</p></div><div><p className="text-slate-400">Expenses</p><p className="font-semibold text-rose-700">{money(member.expenses)}</p></div><div><p className="text-slate-400">Transfers</p><p className="font-semibold text-blue-700">{money(member.transfers)}</p></div></div></div>)}</div>
        </StatementSection>

        <StatementSection title={`Daily activity · ${periodLabel}`} subtitle={`${activities.length} recorded activities in chronological order`} icon={CalendarDays} card={false}>
          {Object.keys(grouped).length === 0 ? <div className="card py-10 text-center text-sm text-slate-400">No activity matches the selected filters.</div> : Object.entries(grouped).map(([date, rows]) => <StatementDay key={date} date={date} rows={rows} />)}
        </StatementSection>

        <StatementSection title="Planned but not recorded" subtitle={`Recurring items that have no expense for ${periodLabel}`} icon={FileText} defaultOpen={false}>{statement.pending.length === 0 ? <p className="flex items-center gap-2 text-sm text-emerald-600"><CheckCircle2 size={15} /> All recurring items are recorded.</p> : <div className="divide-y divide-slate-100">{statement.pending.map((row) => <div key={row.id} className="flex items-center gap-3 py-2.5"><span className="w-12 text-xs text-slate-400">Day {row.dayOfMonth}</span><div className="min-w-0 flex-1"><p className="truncate text-sm font-medium text-slate-700">{row.name}</p><p className="truncate text-xs text-slate-400">{row.member} · {[row.category, row.subCategory].filter(Boolean).join(' / ')}</p></div><p className="font-semibold text-amber-700"><DirhamSymbol className="mr-0.5 inline h-[0.85em] w-auto align-middle" />{fmt(row.amount)}</p></div>)}</div>}</StatementSection>
      </>}
    </div>
  );
}
