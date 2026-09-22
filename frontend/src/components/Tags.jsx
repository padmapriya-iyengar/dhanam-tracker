import { useEffect, useId, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { tagsApi } from '../services/api';

const normalize = (value) => value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
export function useTags(refreshKey) {
  const [tags, setTags] = useState([]);
  const [error, setError] = useState(false);
  useEffect(() => {
    let active = true;
    tagsApi.getAll().then(({ data }) => { if (active) { setTags(data); setError(false); } }).catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [refreshKey]);
  return { tags, error };
}

export function TagChips({ tags = [] }) {
  if (!tags.length) return null;
  return <div className="mt-2 flex flex-wrap gap-1">{tags.map((tag) => <span key={tag} className="max-w-full break-words rounded-md bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-700">#{tag}</span>)}</div>;
}

export function TagFilter({ value, onChange, tags }) {
  const id = useId();
  return <div className="min-w-0"><label className="label" htmlFor={id}>Tag</label><select id={id} className="input" value={value} onChange={(event) => onChange(event.target.value)}><option value="">All tags</option>{[...new Set([...tags, value].filter(Boolean))].sort().map((tag) => <option key={tag} value={tag}>#{tag}</option>)}</select></div>;
}

export default function TagInput({ value = [], onChange, suggestions = [], suggestionsError = false }) {
  const id = useId();
  const [draft, setDraft] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [error, setError] = useState('');
  const normalized = normalize(draft);
  const matches = suggestions.filter((tag) => !value.includes(tag) && tag.includes(normalized)).slice(0, 6);
  const add = (text) => {
    const tag = normalize(text);
    if (!tag) return;
    if (tag.length > 40 || (!value.includes(tag) && value.length >= 20)) { setError('Use up to 20 tags, with 40 characters or fewer each.'); return; }
    if (!value.includes(tag)) onChange([...value, tag]);
    setDraft(''); setError(''); setActive(-1); setOpen(false);
  };
  return <div className="relative" onBlur={(event) => {
    if (!event.currentTarget.contains(event.relatedTarget)) { add(draft); setOpen(false); }
  }}>
    <label className="label" htmlFor={id}>Tags <span className="font-normal normal-case text-slate-400">(optional)</span></label>
    <div className="rounded-lg border border-slate-200 bg-white p-2 focus-within:border-indigo-400 focus-within:ring-2 focus-within:ring-indigo-100">
      {value.length > 0 && <div className="mb-2 flex flex-wrap gap-1.5">{value.map((tag) => <span key={tag} className="inline-flex max-w-full items-center gap-1 rounded-md bg-indigo-50 py-1 pl-2 pr-1 text-xs font-medium text-indigo-700"><span className="break-words">#{tag}</span><button type="button" aria-label={`Remove tag ${tag}`} className="rounded p-1 hover:bg-indigo-100 focus:ring-2 focus:ring-indigo-400" onClick={() => onChange(value.filter((item) => item !== tag))}><X size={14} /></button></span>)}</div>}
      <div className="flex items-center gap-2">
        <input id={id} role="combobox" aria-autocomplete="list" aria-expanded={open && matches.length > 0} aria-controls={`${id}-suggestions`} aria-activedescendant={active >= 0 && open ? `${id}-${active}` : undefined} aria-describedby={`${id}-help`} className="min-w-0 flex-1 bg-transparent px-1 py-1 text-sm text-slate-700 outline-none" value={draft} placeholder="Find or create a tag" autoComplete="off" maxLength={40} disabled={value.length >= 20} onFocus={() => setOpen(true)} onChange={(event) => { setDraft(event.target.value); setOpen(true); setActive(-1); setError(''); }} onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'ArrowDown') { event.preventDefault(); setOpen(true); setActive((current) => Math.min(current + 1, matches.length - 1)); }
          if (event.key === 'ArrowUp') { event.preventDefault(); setActive((current) => Math.max(current - 1, -1)); }
          if (event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); add(open && active >= 0 ? matches[active] : draft); }
          if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setOpen(false); setActive(-1); }
        }} />
        <button type="button" className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-sm font-medium text-indigo-600 hover:bg-indigo-50 disabled:opacity-40" disabled={!normalized} onClick={() => add(draft)}><Plus size={14} />Add</button>
      </div>
    </div>
    {open && matches.length > 0 && <ul id={`${id}-suggestions`} role="listbox" aria-label="Existing tags" className="absolute z-30 mt-1 max-h-48 w-full overflow-auto rounded-lg border border-slate-200 bg-white p-1 shadow-lg">{matches.map((tag, index) => <li id={`${id}-${index}`} key={tag} role="option" aria-selected={active === index}><button type="button" tabIndex={-1} className={`w-full rounded px-3 py-2 text-left text-sm text-slate-700 hover:bg-indigo-50 ${active === index ? 'bg-indigo-50' : ''}`} onMouseDown={(event) => event.preventDefault()} onClick={() => add(tag)}>#{tag}</button></li>)}</ul>}
    <p id={`${id}-help`} className="mt-1.5 text-xs text-slate-400">Choose an existing tag or type a new one and press Enter. Remove tags with the X button; changes apply when you save.</p>
    {suggestionsError && <p className="mt-1 text-xs text-amber-700">Suggestions are unavailable. You can still enter tags.</p>}
    {error && <p role="alert" className="mt-1 text-xs text-rose-600">{error}</p>}
  </div>;
}
