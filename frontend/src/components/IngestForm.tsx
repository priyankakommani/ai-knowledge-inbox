import { type FormEvent, useState } from 'react';
import { describeError } from '../api/client';
import type { IngestRequest } from '../types';
import { Card, ErrorMessage } from './Card';

type Mode = 'note' | 'url';

const MAX_NOTE_CHARS = 50_000;
const inputClass =
  'w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200';

interface IngestFormProps {
  onSubmit: (input: IngestRequest) => Promise<unknown>;
}

export function IngestForm({ onSubmit }: IngestFormProps) {
  const [mode, setMode] = useState<Mode>('note');
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [url, setUrl] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const value = mode === 'note' ? content : url;
  const canSubmit = !submitting && value.trim().length > 0;

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!canSubmit) return;
    setSubmitting(true);
    setError(null);
    try {
      if (mode === 'note') {
        await onSubmit({ type: 'note', content: content.trim(), ...(title.trim() && { title: title.trim() }) });
        setContent('');
        setTitle('');
      } else {
        await onSubmit({ type: 'url', url: url.trim() });
        setUrl('');
      }
    } catch (err) {
      setError(describeError(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Card title="Add to inbox">
      <form onSubmit={handleSubmit} className="space-y-3">
        <div role="tablist" aria-label="Content type" className="inline-flex rounded-md bg-slate-100 p-1 text-sm">
          {(['note', 'url'] as const).map((option) => (
            <button
              key={option}
              type="button"
              role="tab"
              aria-selected={mode === option}
              onClick={() => {
                setMode(option);
                setError(null);
              }}
              className={`rounded px-3 py-1 font-medium ${mode === option ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
            >
              {option === 'note' ? 'Note' : 'URL'}
            </button>
          ))}
        </div>

        {mode === 'note' ? (
          <>
            <input
              className={inputClass}
              placeholder="Title (optional — defaults to the first line)"
              value={title}
              maxLength={200}
              onChange={(e) => setTitle(e.target.value)}
            />
            <textarea
              className={`${inputClass} min-h-32 resize-y`}
              placeholder="Write or paste a note…"
              value={content}
              maxLength={MAX_NOTE_CHARS}
              onChange={(e) => setContent(e.target.value)}
            />
          </>
        ) : (
          <input
            className={inputClass}
            type="url"
            placeholder="https://example.com/article"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
          />
        )}

        {error && <ErrorMessage>{error}</ErrorMessage>}

        <div className="flex items-center justify-between">
          <span className="text-xs text-slate-400">
            {mode === 'url' ? 'The page is fetched and indexed on the server.' : `${content.length.toLocaleString()} / ${MAX_NOTE_CHARS.toLocaleString()}`}
          </span>
          <button
            type="submit"
            disabled={!canSubmit}
            className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submitting ? 'Saving…' : 'Save'}
          </button>
        </div>
      </form>
    </Card>
  );
}
