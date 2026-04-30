# My Cursor MVP — Multi-file Edit + Diff Viewer

Electron + React + TypeScript + Monaco based Cursor-like IDE starter.

## Features

- Open a project folder
- File explorer
- Monaco editor
- Save files
- AI chat with current file / selected code context
- Multi-file AI edit proposals
- Create / modify / delete file changes
- Proper unified diff viewer with line numbers
- Accept / Reject all proposed changes
- Project-root write safety check

## Run

```bash
npm install
cp .env.example .env
npm run dev
```

Put your API key in `.env`:

```bash
OPENAI_API_KEY=your_api_key_here
OPENAI_MODEL=gpt-4.1-mini
```

## How to test multi-file edits

1. Click **Open Folder**.
2. Open any source file.
3. Ask something like:
   - `Move this component logic into a new helper file and update imports`
   - `Create a small utils module and refactor this file to use it`
   - `Split this auth logic into service and types files`
4. Click **Propose Multi-file Edit**.
5. Review each file's diff.
6. Click **Accept file changes** or **Reject**.

## Notes

The app sends a limited text snapshot of the project to the AI so it can propose multi-file edits. Large folders, binary files, lock files, `node_modules`, `.git`, `dist`, and similar directories are skipped.
