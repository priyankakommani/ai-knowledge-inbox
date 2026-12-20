import { type FormEvent, useState } from 'react';
import { Card } from './Card';

interface AskPanelProps {
  onAsk: (question: string) => void;
  busy: boolean;
  hasContent: boolean;
}

export function AskPanel({ onAsk, busy, hasContent }: AskPanelProps) {
  const [question, setQuestion] = useState('');
  const trimmed = question.trim();
  const canAsk = !busy && hasContent && trimmed.length >= 3;

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (canAsk) onAsk(trimmed);
  }

  return (
    <Card title="Ask your inbox">
      <form onSubmit={handleSubmit} className="flex gap-2">
        <input
          className="flex-1 rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
          placeholder={hasContent ? 'e.g. What did I save about pricing?' : 'Save something first, then ask about it'}
          value={question}
          maxLength={1000}
          onChange={(e) => setQuestion(e.target.value)}
        />
        <button
          type="submit"
          disabled={!canAsk}
          className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {busy ? 'Thinking…' : 'Ask'}
        </button>
      </form>
    </Card>
  );
}
