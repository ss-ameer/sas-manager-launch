import { UTF8_BOM } from './csvExport';

const REVOKE_DELAY_MS = 1000;

function triggerBlobDownload(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  // Defer revocation to avoid Safari/Firefox download race conditions while preventing leaks
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, REVOKE_DELAY_MS);
}

/**
 * Utility function to trigger browser download of JSON objects as a file.
 */
export function downloadJsonFile(filename: string, data: unknown): void {
  const jsonStr = JSON.stringify(data, null, 2);
  const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8;' });
  triggerBlobDownload(filename, blob);
}

/**
 * Utility function to trigger browser download of UTF-8 BOM CSV text as a file.
 */
export function downloadCsvFile(filename: string, csvContent: string): void {
  const payload = csvContent.startsWith(UTF8_BOM) ? csvContent : UTF8_BOM + csvContent;
  const blob = new Blob([payload], { type: 'text/csv;charset=utf-8;' });
  triggerBlobDownload(filename, blob);
}
