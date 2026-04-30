export type FileNode = {
  name: string;
  path: string;
  type: 'file' | 'folder';
  children?: FileNode[];
};

export type ProposedFileChange = {
  type: 'modify' | 'create' | 'delete';
  path: string;
  relativePath?: string;
  content: string;
  originalContent?: string;
  exists?: boolean;
};

export type AppliedFileChange = ProposedFileChange & {
  path: string;
};

declare global {
  interface Window {
    ide: {
      chooseFolder: () => Promise<{ rootPath: string; tree: FileNode[] } | null>;
      readFile: (filePath: string) => Promise<{ path: string; content: string }>;
      writeFile: (filePath: string, content: string) => Promise<{ ok: boolean }>;
      applyFileChanges: (payload: {
        rootPath: string;
        changes: ProposedFileChange[];
      }) => Promise<{ ok: boolean; applied?: AppliedFileChange[]; tree?: FileNode[]; error?: string }>;
      askAI: (payload: {
        prompt: string;
        selectedCode?: string;
        currentFile?: string;
        currentFileContent?: string;
      }) => Promise<{ ok: boolean; answer?: string; error?: string }>;
      proposeEdits: (payload: {
        rootPath: string;
        prompt: string;
        selectedCode?: string;
        currentFile?: string;
        currentFileContent?: string;
      }) => Promise<{ ok: boolean; message?: string; changes?: ProposedFileChange[]; error?: string }>;
    };
  }
}
