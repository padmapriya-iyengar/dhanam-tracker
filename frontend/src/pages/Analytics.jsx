import { Activity, Eye, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useApp } from '../context/AppContext';
import { analyticsApi } from '../services/api';

const PAGE_NAMES = {
  '/': 'Dashboard', '/income': 'Income', '/expenses': 'Expenses', '/subscriptions': 'Recurring Expenses',
  '/categories': 'Categories', '/reports': 'Reports', '/monthly-statement': 'Monthly Statement',
  '/insights': 'AI Insights', '/message-import': 'Message Import', '/savings': 'Savings Accounts',
  '/credit-cards': 'Credit Cards', '/transfers': 'Transfers', '/accounts': 'Account Overview',
  '/members': 'Members', '/users': 'Collaborators', '/analytics': 'Site Analytics',
};

const dateTime = (value) => value ? new Date(value).toLocaleString() : '—';

export default function Analytics() {
  const { currentUser } = useApp();
  const [days, setDays] = useState(30);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (currentUser?.role !== 'admin') return undefined;
    setLoading(true); setError('');
    analyticsApi.getPages(days)
      .then(({ data: result }) => setData(result))
      .catch((err) => setError(err.response?.data?.error || err.message))
      .finally(() => setLoading(false));
  }, [currentUser?.role, days]);

  if (currentUser?.role !== 'admin') return <div className="card text-center py-12"><p className="font-semibold text-slate-700">Administrator access required.</p></div>;

  return <div className="space-y-6">
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div><h1 className="page-title">Site Analytics</h1><p className="mt-0.5 text-sm text-slate-500">Page usage and recent access activity</p></div>
      <select className="input w-full sm:w-40" value={days} onChange={(event) => setDays(Number(event.target.value))}><option value={7}>Last 7 days</option><option value={30}>Last 30 days</option><option value={90}>Last 90 days</option></select>
    </div>
    {error && <p role="alert" className="rounded-lg border border-rose-100 bg-rose-50 px-3 py-2 text-sm text-rose-600">{error}</p>}
    <div className="grid gap-4 sm:grid-cols-3">
      {[{ label: 'Page views', value: data?.totals.views || 0, icon: Eye }, { label: 'Unique visitors', value: data?.totals.uniqueVisitors || 0, icon: Users }, { label: 'Pages accessed', value: data?.pages.length || 0, icon: Activity }].map(({ label, value, icon: Icon }) => <div className="card" key={label}><div className="flex items-center gap-3"><div className="rounded-lg bg-indigo-50 p-2 text-indigo-600"><Icon size={20}/></div><div><p className="text-xs font-semibold uppercase tracking-wide text-slate-400">{label}</p><p className="text-2xl font-bold text-slate-800">{loading ? '—' : value}</p></div></div></div>)}
    </div>
    <div className="card overflow-hidden p-0"><div className="border-b border-slate-100 px-5 py-4"><h2 className="font-semibold text-slate-800">Views by page</h2></div><div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-5 py-3">Page</th><th className="px-5 py-3">Views</th><th className="px-5 py-3">Visitors</th><th className="px-5 py-3">Last viewed</th></tr></thead><tbody className="divide-y divide-slate-100">{data?.pages.map((row) => <tr key={row.path}><td className="px-5 py-3"><p className="font-medium text-slate-800">{PAGE_NAMES[row.path] || row.path}</p><p className="text-xs text-slate-400">{row.path}</p></td><td className="px-5 py-3 font-semibold">{row.views}</td><td className="px-5 py-3">{row.uniqueVisitors}</td><td className="whitespace-nowrap px-5 py-3 text-slate-500">{dateTime(row.lastViewedAt)}</td></tr>)}{!loading && !data?.pages.length && <tr><td colSpan="4" className="px-5 py-10 text-center text-slate-400">No page views recorded in this period.</td></tr>}</tbody></table></div></div>
    <div className="card overflow-hidden p-0"><div className="border-b border-slate-100 px-5 py-4"><h2 className="font-semibold text-slate-800">Recent access</h2><p className="text-xs text-slate-400">Latest 50 page views</p></div><div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-5 py-3">Time</th><th className="px-5 py-3">Page</th><th className="px-5 py-3">User</th><th className="px-5 py-3">IP address</th></tr></thead><tbody className="divide-y divide-slate-100">{data?.recent.map((row) => <tr key={row._id}><td className="whitespace-nowrap px-5 py-3 text-slate-500">{dateTime(row.createdAt)}</td><td className="px-5 py-3 font-medium">{PAGE_NAMES[row.path] || row.path}</td><td className="px-5 py-3"><p>{row.userId?.name || 'Unknown'}</p><p className="text-xs text-slate-400">{row.userId?.email}</p></td><td className="px-5 py-3 font-mono text-xs">{row.ipAddress || '—'}</td></tr>)}</tbody></table></div></div>
    <p className="text-xs text-slate-400">Analytics records, including IP addresses, are automatically deleted after 90 days by default.</p>
  </div>;
}
