import { useState } from 'react';
import { describeError } from '../api/client';
import { formatRelativeTime, hostnameOf } from '../lib/format';
import type { ItemStatus, ItemSummary } from '../types';
import { Card, ErrorMessage } from './Card';

interface ItemListProps {
  items: ItemSummary[];
  loading: boolean;
  error: string | null;
  onDelete: (id: string) => Promise<void>;
}

export function ItemList({ items, loading, error, onDelete }: ItemListProps) {
  return (
    <Card title="Saved items" action={<span className="text-xs text-slate-400">{items.length} total</span>}>
      {error && <ErrorMessage>{error}</ErrorMessage>}
      {loading ? (
        <p className="text-sm text-slate-500">Loading…</p>
      ) : items.length === 0 ? (
        <p className="text-sm text-slate-500">Nothing saved yet. Add a note or a URL to get started.</p>
      ) : (
        <ul className="-my-3 divide-y divide-slate-100">
          {items.map((item) => (
            <ItemRow key={item.id} item={item} onDelete={onDelete} />
          ))}
        </ul>
      )}
    </Card>
  );
}

function ItemRow({ item, onDelete }: { item: ItemSummary; onDelete: (id: string) => Promise<void> }) {
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  async function handleDelete() {
    setDeleting(true);
    setDeleteError(null);
    try {
      await onDelete(item.id);
    } catch (err) {
      setDeleteError(describeError(err));
      setDeleting(false);
    }
  }

  return (
    <li className="py-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-slate-500">{item.sourceType}</span>
            <h3 className="truncate text-sm font-medium text-slate-900" title={item.title}>
              {item.title}
            </h3>
          </div>
          {item.sourceUrl && (
            <a href={item.sourceUrl} target="_blank" rel="noreferrer" className="mt-0.5 block truncate text-xs text-indigo-600 hover:underline">
              {hostnameOf(item.sourceUrl)}
            </a>
          )}
          {item.status === 'ready' && <p className="mt-1 line-clamp-2 text-xs text-slate-500">{item.preview}</p>}
          {item.status === 'failed' && item.error && <p className="mt-1 text-xs text-red-600">{item.error}</p>}
          {deleteError && <p className="mt-1 text-xs text-red-600">{deleteError}</p>}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <StatusBadge status={item.status} />
          <span className="text-[11px] text-slate-400" title={new Date(item.createdAt).toLocaleString()}>
            {formatRelativeTime(item.createdAt)}
          </span>
          <button
            type="button"
            onClick={handleDelete}
            disabled={deleting}
            className="text-[11px] text-slate-400 hover:text-red-600 disabled:opacity-50"
          >
            {deleting ? 'Deleting…' : 'Delete'}
          </button>
        </div>
      </div>
    </li>
  );
}

const STATUS_STYLES: Record<ItemStatus, string> = {
  pending: 'bg-amber-50 text-amber-700 ring-amber-200',
  processing: 'bg-blue-50 text-blue-700 ring-blue-200 animate-pulse',
  ready: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  failed: 'bg-red-50 text-red-700 ring-red-200',
};

function StatusBadge({ status }: { status: ItemStatus }) {
  return <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ${STATUS_STYLES[status]}`}>{status}</span>;
}
