import { useMemo, useState } from 'react';
import FileTree from './components/FileTree';
import EditorPane from './components/EditorPane';
import AIChat from './components/AIChat';
import type { AppliedFileChange, FileNode } from './types/electron';

type OpenFile = {
  path: string;
  content: string;
  savedContent: string;
};

export default function App() {
  const [rootPath, setRootPath] = useState<string>('');
  const [tree, setTree] = useState<FileNode[]>([]);
  const [openFile, setOpenFile] = useState<OpenFile | null>(null);
  const [selectedCode, setSelectedCode] = useState('');
  const [status, setStatus] = useState('Folder таңдаңыз');

  const dirty = useMemo(() => openFile && openFile.content !== openFile.savedContent, [openFile]);

  async function chooseFolder() {
    const result = await window.ide.chooseFolder();
    if (!result) return;
    setRootPath(result.rootPath);
    setTree(result.tree);
    setOpenFile(null);
    setSelectedCode('');
    setStatus(`Opened: ${result.rootPath}`);
  }

  async function openFileByPath(filePath: string) {
    try {
      const result = await window.ide.readFile(filePath);
      setOpenFile({ path: result.path, content: result.content, savedContent: result.content });
      setSelectedCode('');
      setStatus(`Opened file: ${result.path}`);
    } catch (error) {
      setStatus(`Файл ашылмады: ${String(error)}`);
    }
  }

  async function saveFile() {
    if (!openFile) return;
    try {
      await window.ide.writeFile(openFile.path, openFile.content);
      setOpenFile({ ...openFile, savedContent: openFile.content });
      setStatus(`Saved: ${openFile.path}`);
    } catch (error) {
      setStatus(`Сақтау қатесі: ${String(error)}`);
    }
  }

  function handleAppliedChanges(applied: AppliedFileChange[], nextTree?: FileNode[]) {
    if (nextTree) setTree(nextTree);

    setOpenFile((current) => {
      if (!current) return current;
      const appliedCurrentFile = applied.find((change) => change.path === current.path);
      if (!appliedCurrentFile) return current;
      if (appliedCurrentFile.type === 'delete') return null;
      return {
        path: current.path,
        content: appliedCurrentFile.content,
        savedContent: appliedCurrentFile.content
      };
    });

    setSelectedCode('');
    setStatus(`Applied ${applied.length} AI change(s)`);
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="brand">
          <span className="logo">⌁</span>
          <div>
            <h1>My Cursor MVP</h1>
            <p>{rootPath || 'No project opened'}</p>
          </div>
        </div>
        <div className="topbar-actions">
          <button onClick={chooseFolder}>Open Folder</button>
          <button onClick={saveFile} disabled={!openFile || !dirty}>
            Save {dirty ? '•' : ''}
          </button>
        </div>
      </header>

      <section className="workspace">
        <aside className="sidebar">
          <div className="sidebar-title">Explorer</div>
          {tree.length > 0 ? (
            <FileTree tree={tree} activeFile={openFile?.path} onOpenFile={openFileByPath} />
          ) : (
            <div className="empty-state">Open Folder басып project таңдаңыз.</div>
          )}
        </aside>

        <section className="editor-section">
          <div className="editor-tab">
            {openFile ? (
              <span title={openFile.path}>
                {openFile.path.split(/[\\/]/).pop()} {dirty ? '•' : ''}
              </span>
            ) : (
              <span>Welcome</span>
            )}
          </div>
          <div className="editor-wrap">
            {openFile ? (
              <EditorPane
                filePath={openFile.path}
                content={openFile.content}
                onChange={(content) => setOpenFile({ ...openFile, content })}
                onSelectionChange={setSelectedCode}
              />
            ) : (
              <div className="welcome">
                <h2>Cursor-like IDE MVP</h2>
                <p>Сол жақтан folder ашыңыз. Файл таңдағанда Monaco Editor іске қосылады.</p>
                <p>Оң жақтағы AI Chat current file және selected code context-пен жұмыс істейді.</p>
                <p>Multi-file edit арқылы AI бірнеше файлға өзгеріс ұсынып, proper diff preview көрсетеді.</p>
              </div>
            )}
          </div>
          <footer className="statusbar">{status}</footer>
        </section>

        <AIChat
          rootPath={rootPath}
          currentFile={openFile?.path}
          currentFileContent={openFile?.content ?? ''}
          selectedCode={selectedCode}
          onAppliedChanges={handleAppliedChanges}
        />
      </section>
    </main>
  );
}
