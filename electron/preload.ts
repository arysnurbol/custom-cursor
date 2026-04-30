import { contextBridge, ipcRenderer } from 'electron';

type AIEditPayload = {
  rootPath: string;
  prompt: string;
  selectedCode?: string;
  currentFile?: string;
  currentFileContent?: string;
};

type ProposedFileChange = {
  type: 'modify' | 'create' | 'delete';
  path: string;
  content?: string;
};

contextBridge.exposeInMainWorld('ide', {
  chooseFolder: () => ipcRenderer.invoke('dialog:choose-folder'),
  readFile: (filePath: string) => ipcRenderer.invoke('file:read', filePath),
  writeFile: (filePath: string, content: string) => ipcRenderer.invoke('file:write', filePath, content),
  applyFileChanges: (payload: { rootPath: string; changes: ProposedFileChange[] }) =>
    ipcRenderer.invoke('file:apply-changes', payload),
  askAI: (payload: { prompt: string; selectedCode?: string; currentFile?: string; currentFileContent?: string }) =>
    ipcRenderer.invoke('ai:ask', payload),
  proposeEdits: (payload: AIEditPayload) => ipcRenderer.invoke('ai:propose-edits', payload)
});
