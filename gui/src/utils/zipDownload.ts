import JSZip from 'jszip';

/**
 * Create a ZIP blob from the project files.
 * - Filters out /memory/ files (same as flatFilesToTree in fileTree.ts)
 * - Strips /app/ prefix (same as _build_app_impl in agent/src/tools.py)
 */
export async function createProjectZip(
  files: Record<string, string>
): Promise<Blob> {
  const zip = new JSZip();

  for (const [filePath, content] of Object.entries(files)) {
    // Skip memory files
    if (filePath.startsWith('/memory/') || filePath.startsWith('memory/')) {
      continue;
    }

    // Strip /app/ prefix to match deployed structure
    let cleanPath = filePath;
    if (cleanPath.startsWith('/app/')) {
      cleanPath = cleanPath.slice(5);
    } else if (cleanPath.startsWith('/')) {
      cleanPath = cleanPath.slice(1);
    }

    if (cleanPath) {
      zip.file(cleanPath, content);
    }
  }

  return zip.generateAsync({ type: 'blob' });
}

/**
 * Trigger a browser download for a Blob.
 */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Download all project files as a ZIP archive.
 */
export async function downloadProjectAsZip(
  files: Record<string, string>,
  name = 'project'
): Promise<void> {
  const blob = await createProjectZip(files);
  downloadBlob(blob, `${name}.zip`);
}
