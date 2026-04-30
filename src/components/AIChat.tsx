import { useMemo, useState } from 'react';
import type { AppliedFileChange, FileNode, ProposedFileChange } from '../types/electron';

type Message = {
  role: 'user' | 'assistant';
  content: string;
  changes?: ProposedFileChange[];
  applied?: boolean;
};

type Props = {
  rootPath: string;
  currentFile?: string;
  currentFileContent: string;
  selectedCode: string;
  onAppliedChanges: (applied: AppliedFileChange[], tree?: FileNode[]) => void;
};

type DiffRow =
  | { kind: 'same'; oldLine?: number; newLine?: number; text: string }
  | { kind: 'remove'; oldLine?: number; newLine?: number; text: string }
  | { kind: 'add'; oldLine?: number; newLine?: number; text: string };

function shortPath(filePath: string, rootPath: string) {
  if (!rootPath) return filePath;
  return filePath.replace(rootPath, '').replace(/^[\\/]/, '') || filePath;
}

function displayPath(change: ProposedFileChange, rootPath: string) {
  return change.relativePath || shortPath(change.path, rootPath);
}

function lineCount(content: string) {
  if (!content) return 0;
  return content.split('\n').length;
}

function buildLineDiff(oldText: string, newText: string): DiffRow[] {
  const oldLines = oldText.length ? oldText.split('\n') : [];
  const newLines = newText.length ? newText.split('\n') : [];
  const m = oldLines.length;
  const n = newLines.length;
  const dp = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));

  for (let i = m - 1; i >= 0; i -= 1) {
    for (let j = n - 1; j >= 0; j -= 1) {
      dp[i][j] = oldLines[i] === newLines[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  const rows: DiffRow[] = [];
  let i = 0;
  let j = 0;
  let oldLine = 1;
  let newLine = 1;

  while (i < m && j < n) {
    if (oldLines[i] === newLines[j]) {
      rows.push({ kind: 'same', oldLine, newLine, text: oldLines[i] });
      i += 1;
      j += 1;
      oldLine += 1;
      newLine += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      rows.push({ kind: 'remove', oldLine, text: oldLines[i] });
      i += 1;
      oldLine += 1;
    } else {
      rows.push({ kind: 'add', newLine, text: newLines[j] });
      j += 1;
      newLine += 1;
    }
  }

  while (i < m) {
    rows.push({ kind: 'remove', oldLine, text: oldLines[i] });
    i += 1;
    oldLine += 1;
  }

  while (j < n) {
    rows.push({ kind: 'add', newLine, text: newLines[j] });
    j += 1;
    newLine += 1;
  }

  return rows;
}

function compactDiff(rows: DiffRow[], contextLines = 3): Array<DiffRow | { kind: 'skip'; text: string }> {
  const changedIndexes = rows
    .map((row, index) => (row.kind === 'add' || row.kind === 'remove' ? index : -1))
    .filter((index) => index >= 0);

  if (changedIndexes.length === 0) return rows.slice(0, 80);

  const keep = new Set<number>();
  changedIndexes.forEach((index) => {
    for (let i = Math.max(0, index - contextLines); i <= Math.min(rows.length - 1, index + contextLines); i += 1) {
      keep.add(i);
    }
  });

  const output: Array<DiffRow | { kind: 'skip'; text: string }> = [];
  let skipped = 0;
  rows.forEach((row, index) => {
    if (keep.has(index)) {
      if (skipped > 0) {
        output.push({ kind: 'skip', text: `… ${skipped} unchanged line${skipped === 1 ? '' : 's'} …` });
        skipped = 0;
      }
      output.push(row);
    } else {
      skipped += 1;
    }
  });
  if (skipped > 0) output.push({ kind: 'skip', text: `… ${skipped} unchanged line${skipped === 1 ? '' : 's'} …` });
  return output;
}

function DiffViewer({ change }: { change: ProposedFileChange }) {
  const rows = useMemo(() => compactDiff(buildLineDiff(change.originalContent ?? '', change.content ?? '')), [change]);
  const added = rows.filter((row) => row.kind === 'add').length;
  const removed = rows.filter((row) => row.kind === 'remove').length;

  return (
    <div className="diff-viewer">
      <div className="diff-toolbar">
        <span>Diff preview</span>
        <span className="diff-stats">+{added} / -{removed}</span>
      </div>
      <div className="diff-table" role="table">
        {rows.map((row, index) => {
          if (row.kind === 'skip') {
            return (
              <div className="diff-row skip" key={`skip-${index}`}>
                <span />
                <span />
                <code>{row.text}</code>
              </div>
            );
          }

          return (
            <div className={`diff-row ${row.kind}`} key={`${row.kind}-${index}`}>
              <span className="line-no">{row.oldLine ?? ''}</span>
              <span className="line-no">{row.newLine ?? ''}</span>
              <code>{row.kind === 'add' ? '+' : row.kind === 'remove' ? '-' : ' '} {row.text || ' '}</code>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function AIChat({ rootPath, currentFile, currentFileContent, selectedCode, onAppliedChanges }: Props) {
  const [messages, setMessages] = useState<Message[]>([
    {
      role: 'assistant',
      content:
        'Сәлем! Файл ашып, код таңдаңыз да: “түсіндір”, “bug тап”, “refactor ұсын” деп сұраңыз. Multi-file өзгеріс керек болса “Propose Multi-file Edit” басыңыз.'
    }
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);

  async function send(mode: 'chat' | 'edit') {
    const prompt = input.trim();
    if (!prompt || loading) return;

    if (mode === 'edit' && !rootPath) {
      setMessages((prev) => [...prev, { role: 'assistant', content: 'Алдымен Open Folder арқылы project ашыңыз.' }]);
      return;
    }

    setInput('');
    setLoading(true);
    setMessages((prev) => [...prev, { role: 'user', content: `${mode === 'edit' ? '[Multi-file edit request] ' : ''}${prompt}` }]);

    try {
      if (mode === 'chat') {
        const result = await window.ide.askAI({
          prompt,
          selectedCode,
          currentFile,
          currentFileContent
        });

        setMessages((prev) => [
          ...prev,
          {
            role: 'assistant',
            content: result.ok ? result.answer ?? '' : `Қате: ${result.error}`
          }
        ]);
      } else {
        const result = await window.ide.proposeEdits({
          rootPath,
          prompt,
          selectedCode,
          currentFile,
          currentFileContent
        });

        setMessages((prev) => [
          ...prev,
          {
            role: 'assistant',
            content: result.ok ? result.message ?? 'AI өзгеріс ұсынды.' : `Қате: ${result.error}`,
            changes: result.ok ? result.changes ?? [] : undefined
          }
        ]);
      }
    } catch (error) {
      setMessages((prev) => [...prev, { role: 'assistant', content: `Қате: ${String(error)}` }]);
    } finally {
      setLoading(false);
    }
  }

  async function applyChanges(messageIndex: number, changes: ProposedFileChange[]) {
    if (!changes.length || loading) return;
    setLoading(true);

    try {
      const result = await window.ide.applyFileChanges({ rootPath, changes });
      if (!result.ok) {
        setMessages((prev) => [...prev, { role: 'assistant', content: `Apply қатесі: ${result.error}` }]);
        return;
      }

      const applied = result.applied ?? [];
      onAppliedChanges(applied, result.tree);
      setMessages((prev) =>
        prev.map((message, index) => (index === messageIndex ? { ...message, applied: true } : message)).concat({
          role: 'assistant',
          content: `Қолданылды: ${applied.map((change) => displayPath(change, rootPath)).join(', ')}`
        })
      );
    } catch (error) {
      setMessages((prev) => [...prev, { role: 'assistant', content: `Apply қатесі: ${String(error)}` }]);
    } finally {
      setLoading(false);
    }
  }

  return (
    <aside className="ai-panel">
      <div className="ai-header">
        <div>
          <strong>AI Chat</strong>
          <p>{selectedCode ? 'Selected code context қосылды' : rootPath ? 'Project snapshot + current file context қолданылады' : 'Folder ашылмаған'}</p>
        </div>
      </div>

      <div className="messages">
        {messages.map((message, index) => (
          <div key={index} className={`message ${message.role}`}>
            <div className="message-role">{message.role === 'user' ? 'You' : 'AI'}</div>
            <pre>{message.content}</pre>

            {message.changes && message.changes.length > 0 && (
              <div className="change-list">
                <div className="change-list-title">Proposed multi-file changes</div>
                {message.changes.map((change, changeIndex) => (
                  <details className="change-card" key={`${change.path}-${changeIndex}`} open={changeIndex === 0}>
                    <summary>
                      <span className={`change-badge ${change.type}`}>{change.type}</span>
                      <span title={change.path}>{displayPath(change, rootPath)}</span>
                      <small>{change.type === 'delete' ? 'delete file' : `${lineCount(change.content)} lines`}</small>
                    </summary>
                    <DiffViewer change={change} />
                  </details>
                ))}
                <div className="change-actions">
                  <button onClick={() => applyChanges(index, message.changes ?? [])} disabled={loading || message.applied}>
                    {message.applied ? 'Applied' : `Accept ${message.changes.length} file change${message.changes.length === 1 ? '' : 's'}`}
                  </button>
                  <button
                    onClick={() =>
                      setMessages((prev) =>
                        prev.map((item, itemIndex) => (itemIndex === index ? { ...item, changes: [], content: `${item.content}\n\nRejected.` } : item))
                      )
                    }
                    disabled={loading || message.applied}
                  >
                    Reject
                  </button>
                </div>
              </div>
            )}
          </div>
        ))}
        {loading && <div className="loading">AI ойланып жатыр...</div>}
      </div>

      <div className="chat-input">
        <textarea
          value={input}
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) send('chat');
          }}
          placeholder="Мысалы: auth логикасын бөлек service файлына шығар"
        />
        <div className="chat-buttons">
          <button onClick={() => send('chat')} disabled={loading || !input.trim()}>
            Send ⌘/Ctrl+Enter
          </button>
          <button className="edit-button" onClick={() => send('edit')} disabled={loading || !input.trim()}>
            Propose Multi-file Edit
          </button>
        </div>
      </div>
    </aside>
  );
}
