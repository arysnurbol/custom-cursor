import { app, BrowserWindow, dialog, ipcMain } from 'electron';
import path from 'node:path';
import fs from 'node:fs/promises';
import dotenv from 'dotenv';

dotenv.config();

type FileNode = {
  name: string;
  path: string;
  type: 'file' | 'folder';
  children?: FileNode[];
};

type ProposedFileChange = {
  type: 'modify' | 'create' | 'delete';
  path: string;
  content?: string;
};

type HydratedFileChange = ProposedFileChange & {
  path: string;
  relativePath: string;
  content: string;
  originalContent: string;
  exists: boolean;
};

const IGNORED_DIRS = new Set(['node_modules', '.git', 'dist', 'dist-electron', '.next', '.turbo', 'coverage', '.cache']);
const IGNORED_FILES = new Set(['package-lock.json', 'pnpm-lock.yaml', 'yarn.lock']);
const TEXT_EXTENSIONS = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.json', '.css', '.scss', '.html', '.md', '.txt', '.yaml', '.yml', '.env', '.example',
  '.py', '.go', '.rs', '.java', '.kt', '.swift', '.php', '.rb', '.c', '.cpp', '.h', '.hpp', '.cs', '.sql', '.xml'
]);
const MAX_TREE_DEPTH = 5;
const MAX_CONTEXT_FILES = 45;
const MAX_CONTEXT_BYTES = 90000;
const MAX_SINGLE_FILE_BYTES = 18000;

async function buildFileTree(dirPath: string, depth = 0): Promise<FileNode[]> {
  if (depth > MAX_TREE_DEPTH) return [];

  const entries = await fs.readdir(dirPath, { withFileTypes: true });
  const nodes = await Promise.all(
    entries
      .filter((entry) => !entry.name.startsWith('.') || entry.name === '.env.example')
      .filter((entry) => !(entry.isDirectory() && IGNORED_DIRS.has(entry.name)))
      .sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name))
      .map(async (entry) => {
        const fullPath = path.join(dirPath, entry.name);
        if (entry.isDirectory()) {
          return {
            name: entry.name,
            path: fullPath,
            type: 'folder' as const,
            children: await buildFileTree(fullPath, depth + 1)
          };
        }
        return { name: entry.name, path: fullPath, type: 'file' as const };
      })
  );

  return nodes;
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1500,
    height: 930,
    minWidth: 1150,
    minHeight: 700,
    title: 'My Cursor MVP',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  const devServerUrl = process.env.VITE_DEV_SERVER_URL;
  if (devServerUrl) {
    win.loadURL(devServerUrl);
    // Need DevTools? Open it manually with Ctrl+Shift+I.
    // win.webContents.openDevTools({ mode: 'detach' });
  } else {
    win.loadFile(path.join(__dirname, '../dist/index.html'));
  }
}

function extractJsonObject(text: string) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  const source = fenced?.[1] ?? text;
  const start = source.indexOf('{');
  const end = source.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) throw new Error('AI JSON жауабы табылмады.');
  return JSON.parse(source.slice(start, end + 1));
}

function resolveProjectPath(rootPath: string, filePath: string) {
  const absolute = path.isAbsolute(filePath) ? path.resolve(filePath) : path.resolve(rootPath, filePath);
  const root = path.resolve(rootPath);
  const relative = path.relative(root, absolute);
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error(`Project сыртындағы файлға жазуға болмайды: ${filePath}`);
  }
  return absolute;
}

function toRelativePath(rootPath: string, filePath: string) {
  return path.relative(path.resolve(rootPath), path.resolve(filePath)).replace(/\\/g, '/');
}

function looksTextFile(filePath: string) {
  const name = path.basename(filePath);
  if (IGNORED_FILES.has(name)) return false;
  const ext = path.extname(name).toLowerCase();
  return TEXT_EXTENSIONS.has(ext) || name.startsWith('.env') || name.includes('.env.');
}

async function fileExists(filePath: string) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function listTextFiles(dirPath: string, rootPath: string, output: string[] = []) {
  const entries = await fs.readdir(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name.startsWith('.') && entry.name !== '.env.example') continue;
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      if (!IGNORED_DIRS.has(entry.name)) await listTextFiles(fullPath, rootPath, output);
      continue;
    }
    if (!looksTextFile(fullPath)) continue;
    const stat = await fs.stat(fullPath);
    if (stat.size > MAX_SINGLE_FILE_BYTES) continue;
    output.push(toRelativePath(rootPath, fullPath));
  }
  return output.sort();
}

async function buildProjectSnapshot(rootPath: string, currentFile?: string) {
  if (!rootPath) return '';

  const files = await listTextFiles(rootPath, rootPath);
  const prioritized = files.sort((a, b) => {
    if (currentFile) {
      const currentRelative = toRelativePath(rootPath, currentFile);
      if (a === currentRelative) return -1;
      if (b === currentRelative) return 1;
    }
    const score = (file: string) => {
      if (/package\.json$/.test(file)) return 0;
      if (/src\//.test(file)) return 1;
      if (/README\.md$/i.test(file)) return 2;
      return 3;
    };
    return score(a) - score(b) || a.localeCompare(b);
  });

  let used = 0;
  const chunks: string[] = [];
  for (const relative of prioritized.slice(0, MAX_CONTEXT_FILES)) {
    const absolute = resolveProjectPath(rootPath, relative);
    const content = await fs.readFile(absolute, 'utf8');
    const chunk = `FILE: ${relative}\n\`\`\`\n${content}\n\`\`\``;
    const bytes = Buffer.byteLength(chunk, 'utf8');
    if (used + bytes > MAX_CONTEXT_BYTES) break;
    used += bytes;
    chunks.push(chunk);
  }

  return [`Project text file list:\n${files.join('\n')}`, `Included file contents:\n${chunks.join('\n\n')}`].join('\n\n');
}

async function hydrateChange(rootPath: string, change: ProposedFileChange): Promise<HydratedFileChange> {
  const absolutePath = resolveProjectPath(rootPath, change.path);
  const exists = await fileExists(absolutePath);
  const originalContent = exists ? await fs.readFile(absolutePath, 'utf8') : '';
  const relativePath = toRelativePath(rootPath, absolutePath);
  return {
    type: change.type === 'create' ? 'create' : change.type === 'delete' ? 'delete' : 'modify',
    path: absolutePath,
    relativePath,
    content: change.type === 'delete' ? '' : String(change.content ?? ''),
    originalContent,
    exists
  };
}

async function askOpenAI(messages: Array<{ role: 'system' | 'user'; content: string }>, responseFormatJson = false) {
  const apiKey = process.env.OPENAI_API_KEY;
  const model = process.env.OPENAI_MODEL || 'gpt-4.1-mini';

  if (!apiKey) {
    return {
      ok: false as const,
      error: 'OPENAI_API_KEY табылмады. .env файлын жасап, API key қойыңыз.'
    };
  }

  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model,
      messages,
      temperature: 0.2,
      ...(responseFormatJson ? { response_format: { type: 'json_object' } } : {})
    })
  });

  if (!response.ok) {
    const text = await response.text();
    return { ok: false as const, error: `AI request failed: ${response.status} ${text}` };
  }

  const data = await response.json();
  return {
    ok: true as const,
    answer: data.choices?.[0]?.message?.content ?? ''
  };
}

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});

ipcMain.handle('dialog:choose-folder', async () => {
  const result = await dialog.showOpenDialog({ properties: ['openDirectory'] });
  if (result.canceled || result.filePaths.length === 0) return null;
  const rootPath = result.filePaths[0];
  return {
    rootPath,
    tree: await buildFileTree(rootPath)
  };
});

ipcMain.handle('file:read', async (_event, filePath: string) => {
  const content = await fs.readFile(filePath, 'utf8');
  return { path: filePath, content };
});

ipcMain.handle('file:write', async (_event, filePath: string, content: string) => {
  await fs.writeFile(filePath, content, 'utf8');
  return { ok: true };
});

ipcMain.handle('file:apply-changes', async (_event, payload: { rootPath: string; changes: ProposedFileChange[] }) => {
  if (!payload.rootPath) return { ok: false, error: 'Project folder ашылмаған.' };
  if (!Array.isArray(payload.changes) || payload.changes.length === 0) {
    return { ok: false, error: 'Қолданатын өзгеріс жоқ.' };
  }

  try {
    const applied: HydratedFileChange[] = [];

    for (const change of payload.changes) {
      if (!change.path) continue;
      const hydrated = await hydrateChange(payload.rootPath, change);
      if (hydrated.type === 'delete') {
        if (hydrated.exists) await fs.unlink(hydrated.path);
      } else {
        await fs.mkdir(path.dirname(hydrated.path), { recursive: true });
        await fs.writeFile(hydrated.path, hydrated.content, 'utf8');
      }
      applied.push(hydrated);
    }

    return {
      ok: true,
      applied,
      tree: await buildFileTree(payload.rootPath)
    };
  } catch (error) {
    return { ok: false, error: String(error) };
  }
});

ipcMain.handle('ai:ask', async (_event, payload: { prompt: string; selectedCode?: string; currentFile?: string; currentFileContent?: string }) => {
  const context = [
    payload.currentFile ? `Current file: ${payload.currentFile}` : '',
    payload.selectedCode ? `Selected code:\n\`\`\`\n${payload.selectedCode}\n\`\`\`` : '',
    payload.currentFileContent ? `Current file content:\n\`\`\`\n${payload.currentFileContent.slice(0, 16000)}\n\`\`\`` : ''
  ]
    .filter(Boolean)
    .join('\n\n');

  return askOpenAI([
    {
      role: 'system',
      content:
        'You are an expert coding assistant inside a Cursor-like IDE. Answer clearly. When suggesting edits, explain exact changes first. Do not claim you changed files unless the user accepted a patch.'
    },
    {
      role: 'user',
      content: `${context}\n\nUser request:\n${payload.prompt}`
    }
  ]);
});

ipcMain.handle(
  'ai:propose-edits',
  async (
    _event,
    payload: { rootPath: string; prompt: string; selectedCode?: string; currentFile?: string; currentFileContent?: string }
  ) => {
    try {
      const projectSnapshot = await buildProjectSnapshot(payload.rootPath, payload.currentFile);
      const context = [
        payload.rootPath ? `Project root: ${payload.rootPath}` : '',
        payload.currentFile ? `Current file: ${payload.currentFile}` : '',
        payload.selectedCode ? `Selected code:\n\`\`\`\n${payload.selectedCode}\n\`\`\`` : '',
        payload.currentFileContent ? `Current file content:\n\`\`\`\n${payload.currentFileContent.slice(0, 22000)}\n\`\`\`` : '',
        projectSnapshot ? `Project context snapshot:\n${projectSnapshot}` : ''
      ]
        .filter(Boolean)
        .join('\n\n');

      const result = await askOpenAI(
        [
          {
            role: 'system',
            content: `You are an expert coding agent inside a Cursor-like IDE. Return ONLY valid JSON.
The JSON schema must be:
{
  "message": "short explanation for the user",
  "changes": [
    { "type": "modify" | "create" | "delete", "path": "relative/path/from/project/root", "content": "FULL final file content for create/modify; empty for delete" }
  ]
}
Rules:
- You may modify/create/delete multiple files when the request requires it.
- Use project-root-relative paths whenever possible.
- For every create/modify change, include the complete final file content, not a diff.
- For delete changes, set content to an empty string.
- Prefer minimal, coherent changes.
- Never include markdown fences outside the JSON.
- Do not write outside the project root.`
          },
          {
            role: 'user',
            content: `${context}\n\nUser edit request:\n${payload.prompt}`
          }
        ],
        true
      );

      if (!result.ok) return result;

      const parsed = extractJsonObject(result.answer);
      const rawChanges = Array.isArray(parsed.changes) ? parsed.changes : [];
      const hydratedChanges = await Promise.all(
        rawChanges
          .filter((change: ProposedFileChange) => change && change.path && (change.type === 'delete' || typeof change.content === 'string'))
          .map((change: ProposedFileChange) => hydrateChange(payload.rootPath, change))
      );

      return {
        ok: true,
        message: String(parsed.message ?? 'AI өзгеріс ұсынды.'),
        changes: hydratedChanges
      };
    } catch (error) {
      return {
        ok: false,
        error: `AI edit қатесі: ${String(error)}`
      };
    }
  }
);
