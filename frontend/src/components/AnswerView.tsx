import { Fragment, useState } from 'react';
import type { AskState } from '../hooks/useAsk';
import { hostnameOf } from '../lib/format';
import type { QuerySource } from '../types';
import { Card, ErrorMessage } from './Card';

export function AnswerView({ state }: { state: AskState }) {
  if (state.status === 'idle') return null;

  return (
    <Card title="Answer">
      <p className="mb-3 text-sm italic text-slate-500">“{state.question}”</p>
      {state.status === 'loading' && <LoadingAnswer />}
      {state.status === 'error' && <ErrorMessage>{state.error}</ErrorMessage>}
      {state.status === 'success' && (
        <div className="space-y-5">
          <AnswerText text={state.result.answer} sources={state.result.sources} />
          {state.result.sources.length > 0 && (
            <div>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Sources</h3>
              <ol className="space-y-2">
                {state.result.sources.map((source) => (
                  <SourceCard key={source.chunkId} source={source} />
                ))}
              </ol>
            </div>
          )}
          <p className="text-[11px] text-slate-400">
            {state.result.meta.retrievedChunks} chunks retrieved · {state.result.meta.latencyMs} ms
            {state.result.meta.chatModel && ` · ${state.result.meta.chatModel}`}
          </p>
        </div>
      )}
    </Card>
  );
}

function LoadingAnswer() {
  return (
    <div className="animate-pulse space-y-2" aria-label="Loading answer">
      <div className="h-3 w-full rounded bg-slate-200" />
      <div className="h-3 w-5/6 rounded bg-slate-200" />
      <div className="h-3 w-2/3 rounded bg-slate-200" />
    </div>
  );
}

const BULLET = /^\s*[-*•]\s+/;

type Block = { kind: 'paragraph'; line: string } | { kind: 'list'; lines: string[] };

/** Groups answer lines into paragraphs and bullet lists (LLMs often reply in light Markdown). */
function toBlocks(text: string): Block[] {
  const blocks: Block[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    if (BULLET.test(line)) {
      const item = line.replace(BULLET, '');
      const last = blocks.at(-1);
      if (last?.kind === 'list') last.lines.push(item);
      else blocks.push({ kind: 'list', lines: [item] });
    } else {
      blocks.push({ kind: 'paragraph', line });
    }
  }
  return blocks;
}

/** Renders the answer: paragraphs, bullet lists, **bold**, and citation markers like [2] as links to source cards. */
function AnswerText({ text, sources }: { text: string; sources: QuerySource[] }) {
  const refs = new Set(sources.map((source) => source.ref));
  return (
    <div className="space-y-2 text-sm leading-relaxed text-slate-800">
      {toBlocks(text).map((block, index) =>
        block.kind === 'paragraph' ? (
          <p key={index}>
            <InlineText text={block.line} refs={refs} />
          </p>
        ) : (
          <ul key={index} className="list-disc space-y-1 pl-5">
            {block.lines.map((line, lineIndex) => (
              <li key={lineIndex}>
                <InlineText text={line} refs={refs} />
              </li>
            ))}
          </ul>
        ),
      )}
    </div>
  );
}

function InlineText({ text, refs }: { text: string; refs: Set<number> }) {
  return (
    <>
      {text.split(/(\[\d+\]|\*\*[^*]+\*\*)/g).map((part, index) => {
        const bold = /^\*\*([^*]+)\*\*$/.exec(part)?.[1];
        if (bold) return <strong key={index} className="font-semibold">{bold}</strong>;
        const ref = /^\[(\d+)\]$/.exec(part)?.[1];
        if (!ref || !refs.has(Number(ref))) return <Fragment key={index}>{part}</Fragment>;
        return (
          <a
            key={index}
            href={`#source-${ref}`}
            className="mx-0.5 rounded bg-indigo-50 px-1 align-super text-[10px] font-semibold text-indigo-700 hover:bg-indigo-100"
          >
            {ref}
          </a>
        );
      })}
    </>
  );
}

function SourceCard({ source }: { source: QuerySource }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <li
      id={`source-${source.ref}`}
      className={`scroll-mt-4 rounded-lg border p-3 target:ring-2 target:ring-indigo-300 ${
        source.cited ? 'border-slate-200 bg-white' : 'border-dashed border-slate-200 bg-slate-50 opacity-75'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded bg-indigo-600 text-[10px] font-bold text-white">
            {source.ref}
          </span>
          {source.sourceUrl ? (
            <a href={source.sourceUrl} target="_blank" rel="noreferrer" className="truncate text-sm font-medium text-indigo-700 hover:underline">
              {source.title}
            </a>
          ) : (
            <span className="truncate text-sm font-medium text-slate-900">{source.title}</span>
          )}
        </div>
        <span className="shrink-0 text-[11px] text-slate-400" title="Cosine similarity to your question">
          {source.sourceUrl ? `${hostnameOf(source.sourceUrl)} · ` : ''}
          {(source.score * 100).toFixed(0)}% match{!source.cited && ' · not cited'}
        </span>
      </div>
      <p className={`mt-2 text-xs leading-relaxed text-slate-600 ${expanded ? '' : 'line-clamp-3'}`}>{source.snippet}</p>
      <button type="button" onClick={() => setExpanded((value) => !value)} className="mt-1 text-[11px] text-indigo-600 hover:underline">
        {expanded ? 'Show less' : 'Show more'}
      </button>
    </li>
  );
}
