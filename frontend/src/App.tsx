import { AnswerView } from './components/AnswerView';
import { AskPanel } from './components/AskPanel';
import { IngestForm } from './components/IngestForm';
import { ItemList } from './components/ItemList';
import { useAsk } from './hooks/useAsk';
import { useItems } from './hooks/useItems';

export default function App() {
  const { items, loading, error, addItem, removeItem } = useItems();
  const { state, ask } = useAsk();
  const hasReadyItems = items.some((item) => item.status === 'ready');

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto max-w-6xl px-6 py-4">
          <h1 className="text-lg font-semibold">AI Knowledge Inbox</h1>
          <p className="text-sm text-slate-500">Save notes and links, then ask questions answered from your own content.</p>
        </div>
      </header>

      <main className="mx-auto grid max-w-6xl gap-6 p-6 lg:grid-cols-2">
        <div className="space-y-6">
          <IngestForm onSubmit={addItem} />
          <ItemList items={items} loading={loading} error={error} onDelete={removeItem} />
        </div>
        <div className="space-y-6 lg:sticky lg:top-6 lg:self-start">
          <AskPanel onAsk={ask} busy={state.status === 'loading'} hasContent={hasReadyItems} />
          <AnswerView state={state} />
        </div>
      </main>
    </div>
  );
}
