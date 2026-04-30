import type { FileNode } from '../types/electron';

type Props = {
  tree: FileNode[];
  activeFile?: string;
  onOpenFile: (path: string) => void;
};

function FileTreeNode({ node, activeFile, onOpenFile }: { node: FileNode; activeFile?: string; onOpenFile: (path: string) => void }) {
  if (node.type === 'folder') {
    return (
      <details open className="tree-folder">
        <summary>📁 {node.name}</summary>
        <div className="tree-children">
          {node.children?.map((child) => (
            <FileTreeNode key={child.path} node={child} activeFile={activeFile} onOpenFile={onOpenFile} />
          ))}
        </div>
      </details>
    );
  }

  return (
    <button
      className={`tree-file ${activeFile === node.path ? 'active' : ''}`}
      onClick={() => onOpenFile(node.path)}
      title={node.path}
    >
      📄 {node.name}
    </button>
  );
}

export default function FileTree({ tree, activeFile, onOpenFile }: Props) {
  return (
    <div className="file-tree">
      {tree.map((node) => (
        <FileTreeNode key={node.path} node={node} activeFile={activeFile} onOpenFile={onOpenFile} />
      ))}
    </div>
  );
}
