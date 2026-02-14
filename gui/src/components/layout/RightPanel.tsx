import { useState, useCallback } from 'react';
import { FileTree } from '../filesystem/FileTree';
import { CodePreview } from '../preview/CodePreview';
import { AppPreview } from '../preview/AppPreview';
import { PreviewModal } from '../preview/PreviewModal';
import { TodoList } from '../todos/TodoList';
import { Icon } from '../ui/Icon';
import { useResizable } from '../../hooks/useResizable';
import { useVercelDeploy } from '../../hooks/useVercelDeploy';
import { downloadProjectAsZip } from '../../utils/zipDownload';
import type { FileNode, PreviewMode, RightPanelTab, TodoItem } from '../../types';

interface RightPanelProps {
  fileTree: FileNode[];
  files: Record<string, string>;
  selectedNode: FileNode | null;
  streamingFileId: string | null;
  todos: TodoItem[];
  threadId: string | null;
  onSelectNode: (node: FileNode) => void;
  /** File ID currently being animated (for typewriter effect) */
  animatingFilePath?: string | null;
  /** Previous content of the animating file (for diff-based animation) */
  animatingPreviousContent?: string;
  /** Callback to send deployment error to chat for fixing */
  onAskToFix?: (error: string) => void;
}

export function RightPanel({
  fileTree,
  files,
  selectedNode,
  streamingFileId,
  todos,
  threadId,
  onSelectNode,
  animatingFilePath,
  animatingPreviousContent = '',
  onAskToFix,
}: RightPanelProps): JSX.Element {
  const [activeTab, setActiveTab] = useState<RightPanelTab>('filesystem');
  const [previewMode, setPreviewMode] = useState<PreviewMode>('code');
  const [previewExpanded, setPreviewExpanded] = useState(false);
  const [hasGeneratedContent, setHasGeneratedContent] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);

  // Vercel deploy hook - lifted here so auto-deploy runs regardless of active tab/view
  const vercelDeploy = useVercelDeploy(threadId, files, !!streamingFileId);

  const hasAppFiles = Object.keys(files).some(
    (p) => !p.startsWith('/memory/') && !p.startsWith('memory/')
  );

  const handleDownloadZip = useCallback(async () => {
    setIsDownloading(true);
    try {
      await downloadProjectAsZip(files);
    } finally {
      setIsDownloading(false);
    }
  }, [files]);

  const { width, isDragging, handleMouseDown } = useResizable({
    initialWidth: 450,
    minWidth: 300,
    maxWidth: 800,
  });

  const handleNodeSelect = (node: FileNode) => {
    onSelectNode(node);
    setPreviewMode('code');
    if (node.content) {
      setHasGeneratedContent(true);
    }
  };

  return (
    <>
      <div
        className="flex flex-col bg-luxury-850/80 backdrop-blur-2xl border-l border-luxury-500/20 relative"
        style={{ width, cursor: isDragging ? 'col-resize' : 'default' }}
      >
        {/* Drag Handle */}
        <div
          className="absolute left-0 top-0 bottom-0 w-1 cursor-col-resize z-50 resizer-handle"
          onMouseDown={handleMouseDown}
        />

        {/* Header */}
        <div className="h-18 flex items-center px-5 border-b border-luxury-500/20 bg-luxury-800/40 shrink-0 justify-between">
          {previewMode !== 'app' ? (
            <div className="flex bg-luxury-900/60 p-1 rounded-xl border border-luxury-600/20">
              <button
                type="button"
                onClick={() => setActiveTab('todos')}
                className={`px-4 py-2 rounded-lg text-xs font-semibold transition-all duration-300 flex items-center gap-1.5 ${
                  activeTab === 'todos'
                    ? 'bg-gradient-to-br from-luxury-700 to-luxury-750 text-luxury-50 shadow-lg border border-luxury-500/30'
                    : 'text-luxury-400 hover:text-luxury-200 hover:bg-luxury-800/50'
                }`}
              >
                Tasks
                {todos.filter((t) => t.status !== 'completed').length > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-violet-500/20 text-violet-400 text-[9px] font-bold tabular-nums">
                    {todos.filter((t) => t.status !== 'completed').length}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('filesystem')}
                className={`px-4 py-2 rounded-lg text-xs font-semibold transition-all duration-300 ${
                  activeTab === 'filesystem'
                    ? 'bg-gradient-to-br from-luxury-700 to-luxury-750 text-luxury-50 shadow-lg border border-luxury-500/30'
                    : 'text-luxury-400 hover:text-luxury-200 hover:bg-luxury-800/50'
                }`}
              >
                Filesystem
              </button>
            </div>
          ) : (
            <div className="text-xs font-display font-bold text-luxury-400 uppercase tracking-widest ml-2">
              Live Preview
            </div>
          )}

          {activeTab === 'filesystem' && (
            <div className="flex items-center gap-2">
              {hasAppFiles && (
                <button
                  type="button"
                  onClick={handleDownloadZip}
                  disabled={isDownloading}
                  className="p-2 rounded-lg bg-luxury-900/60 border border-luxury-600/20 text-luxury-400 hover:text-luxury-200 transition-all duration-300 disabled:opacity-50"
                  title="Download as ZIP"
                >
                  <Icon name={isDownloading ? 'Loader2' : 'Download'} size={14} />
                </button>
              )}
              {/* Vercel Deploy Status Indicator */}
              {vercelDeploy.isConfigured && hasAppFiles && (
                <>
                  {vercelDeploy.state === 'idle' && (
                    <button
                      type="button"
                      onClick={() => vercelDeploy.deploy(files)}
                      className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-all duration-300 bg-gradient-to-r from-blue-500/20 to-violet-500/20 border border-blue-500/30 text-blue-300 hover:text-blue-200 hover:from-blue-500/30 hover:to-violet-500/30"
                      title="Deploy to Vercel"
                    >
                      <Icon name="Upload" size={12} />
                      Deploy
                    </button>
                  )}
                  {vercelDeploy.state === 'waiting' && (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={vercelDeploy.deployNow}
                        className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-blue-500/20 border border-blue-500/30 text-blue-300 hover:text-blue-200 transition-all"
                        title="Deploy now"
                      >
                        <span className="font-mono tabular-nums w-3 text-center">{vercelDeploy.countdown}</span>
                        Deploy
                      </button>
                      <button
                        type="button"
                        onClick={vercelDeploy.cancelAutoDeploy}
                        className="p-1 rounded-lg text-luxury-500 hover:text-luxury-300 transition-all"
                        title="Cancel auto-deploy"
                      >
                        <Icon name="X" size={12} />
                      </button>
                    </div>
                  )}
                  {(vercelDeploy.state === 'preparing' || vercelDeploy.state === 'deploying' || vercelDeploy.state === 'building') && (
                    <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-blue-500/10 border border-blue-500/20 text-blue-300">
                      <Icon name="Loader2" size={12} />
                      <span>{vercelDeploy.state === 'building' ? 'Building' : 'Deploying'}</span>
                    </div>
                  )}
                  {vercelDeploy.state === 'ready' && vercelDeploy.deploymentUrl && (
                    <button
                      type="button"
                      onClick={() => window.open(vercelDeploy.deploymentUrl!, '_blank')}
                      className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 hover:text-emerald-200 hover:bg-emerald-500/25 transition-all duration-300"
                      title={`Open ${vercelDeploy.deploymentUrl}`}
                    >
                      <span className="relative flex h-2 w-2">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                        <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-400" />
                      </span>
                      Live
                      <Icon name="ExternalLink" size={10} />
                    </button>
                  )}
                  {vercelDeploy.state === 'error' && (
                    <button
                      type="button"
                      onClick={() => vercelDeploy.deploy(files)}
                      className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-red-500/15 border border-red-500/30 text-red-300 hover:text-red-200 hover:bg-red-500/25 transition-all duration-300"
                      title="Retry deployment"
                    >
                      <Icon name="RefreshCw" size={12} />
                      Retry
                    </button>
                  )}
                </>
              )}
              <div className="flex bg-luxury-900/60 p-1 rounded-xl border border-luxury-600/20">
                <button
                  type="button"
                  onClick={() => setPreviewMode('code')}
                  className={`p-2 rounded-lg transition-all duration-300 ${
                    previewMode === 'code'
                      ? 'bg-luxury-700 text-luxury-50 shadow-md'
                      : 'text-luxury-400 hover:text-luxury-200'
                  }`}
                  title="Code View"
                >
                  <Icon name="Code" size={14} />
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewMode('app')}
                  className={`p-2 rounded-lg transition-all duration-300 ${
                    previewMode === 'app'
                      ? 'bg-luxury-700 text-luxury-50 shadow-md'
                      : 'text-luxury-400 hover:text-luxury-200'
                  }`}
                  title="Live App Preview"
                >
                  <Icon name="Eye" size={14} />
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Content */}
        <div className="flex-1 flex flex-col overflow-hidden relative">
          {activeTab === 'filesystem' && previewMode === 'app' ? (
            <div className="flex-1 bg-white animate-fade-in overflow-hidden">
              <AppPreview
                files={files}
                isStreaming={!!streamingFileId}
                hasNavbar={hasGeneratedContent}
                threadId={threadId}
                onAskToFix={onAskToFix}
                deployState={vercelDeploy}
              />
            </div>
          ) : (
            <>
              {/* File List */}
              <div className="flex-1 overflow-y-auto p-3 mac-scrollbar min-h-0">
                {activeTab === 'filesystem' && (
                  <FileTree
                    nodes={fileTree}
                    selectedNode={selectedNode}
                    streamingFileId={streamingFileId}
                    onSelectNode={handleNodeSelect}
                  />
                )}
                {activeTab === 'todos' && (
                  <TodoList todos={todos} />
                )}
              </div>

              {/* Code Preview Pane */}
              {activeTab === 'filesystem' && (
                <CodePreview
                  selectedNode={selectedNode}
                  streamingFileId={streamingFileId}
                  onExpand={() => setPreviewExpanded(true)}
                  animatingFilePath={animatingFilePath ?? null}
                  animatingPreviousContent={animatingPreviousContent}
                />
              )}
            </>
          )}
        </div>
      </div>

      {/* Preview Modal */}
      {previewExpanded && selectedNode && selectedNode.content && (
        <PreviewModal
          file={selectedNode}
          content={selectedNode.content}
          isStreaming={streamingFileId === selectedNode.id}
          onClose={() => setPreviewExpanded(false)}
          animateTypewriter={animatingFilePath === selectedNode.id}
          previousContent={animatingFilePath === selectedNode.id ? animatingPreviousContent : ''}
        />
      )}
    </>
  );
}
