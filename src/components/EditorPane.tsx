import Editor from '@monaco-editor/react';

function languageFromPath(filePath?: string) {
  if (!filePath) return 'plaintext';
  const ext = filePath.split('.').pop()?.toLowerCase();
  const map: Record<string, string> = {
    ts: 'typescript',
    tsx: 'typescript',
    js: 'javascript',
    jsx: 'javascript',
    json: 'json',
    css: 'css',
    html: 'html',
    md: 'markdown',
    py: 'python',
    java: 'java',
    go: 'go',
    rs: 'rust',
    php: 'php',
    yml: 'yaml',
    yaml: 'yaml',
    sql: 'sql'
  };
  return ext ? map[ext] ?? 'plaintext' : 'plaintext';
}

type Props = {
  filePath?: string;
  content: string;
  onChange: (value: string) => void;
  onSelectionChange: (value: string) => void;
};

export default function EditorPane({ filePath, content, onChange, onSelectionChange }: Props) {
  return (
    <Editor
      height="100%"
      path={filePath}
      language={languageFromPath(filePath)}
      value={content}
      theme="vs-dark"
      options={{
        fontSize: 14,
        minimap: { enabled: true },
        wordWrap: 'on',
        smoothScrolling: true,
        automaticLayout: true,
        tabSize: 2
      }}
      onChange={(value) => onChange(value ?? '')}
      onMount={(editor) => {
        editor.onDidChangeCursorSelection(() => {
          const selection = editor.getSelection();
          const model = editor.getModel();
          if (!selection || !model || selection.isEmpty()) {
            onSelectionChange('');
            return;
          }
          onSelectionChange(model.getValueInRange(selection));
        });
      }}
    />
  );
}
