/**
 * Safe HTML escaping, URL protocol allowlisting, and popup-free iframe printing
 * for generated printable HTML reports.
 *
 * Pure TypeScript module (zero React imports) so sanitization helpers can be
 * tested directly in Node and shared across all printable report generators.
 */

const HTML_ESCAPE_MAP: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
};

const ALLOWED_PRINT_URL_PROTOCOLS = new Set(['http:', 'https:', 'mailto:', 'tel:']);

const PRINT_COLOR_ADJUST_STYLE =
  '<style data-safe-print-color-adjust="true">* { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }</style>';

/**
 * Escapes untrusted text for safe interpolation into HTML text nodes and quoted attributes.
 * Returns empty string for `null` or `undefined`.
 */
export function escapeHtml(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).replace(/[&<>"']/g, (ch) => HTML_ESCAPE_MAP[ch] ?? ch);
}

/**
 * Validates and sanitizes an external URL before embedding it in a printable `<a href="...">`.
 * Allows ONLY `http:`, `https:`, `mailto:`, and `tel:` schemes.
 * Rejects `javascript:`, `data:`, `vbscript:`, control-character smuggling, and malformed URLs.
 */
export function sanitizePrintUrl(raw?: string | null): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Reject embedded ASCII control characters (prevents whitespace/control scheme smuggling)
  if (/[\x00-\x1f\x7f]/.test(trimmed)) return null;

  try {
    const parsed = new URL(trimmed);
    const protocol = parsed.protocol.toLowerCase();
    if (!ALLOWED_PRINT_URL_PROTOCOLS.has(protocol)) {
      return null;
    }
    return parsed.href;
  } catch {
    return null;
  }
}

export interface PrintSafeHtmlOptions {
  /** Optional document title applied during printing (used as default PDF filename). */
  title?: string;
  /** Non-blocking error callback (replaces native window.alert). */
  onError?: (msg: string) => void;
}

function injectPrintColorAdjust(html: string): string {
  if (html.includes('data-safe-print-color-adjust')) return html;
  if (/<\/head>/i.test(html)) {
    return html.replace(/<\/head>/i, `${PRINT_COLOR_ADJUST_STYLE}</head>`);
  }
  return `${PRINT_COLOR_ADJUST_STYLE}${html}`;
}

/**
 * Prints a self-contained HTML document via a temporary hidden same-origin `<iframe>`
 * (`srcdoc`), avoiding `window.open` popup blockers and native `alert()` prompts.
 * Cleans up the iframe and restores `document.title` on `afterprint` plus a safe fallback timer.
 */
export function printSafeHtmlDocument(
  html: string,
  options?: PrintSafeHtmlOptions
): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    options?.onError?.('Printing is only available in a browser environment.');
    return;
  }

  let iframe: HTMLIFrameElement | null = null;
  let cleanedUp = false;
  let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
  const previousTitle = document.title;
  const customTitle = options?.title?.trim();

  const cleanup = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    if (fallbackTimer !== null) {
      clearTimeout(fallbackTimer);
      fallbackTimer = null;
    }
    if (customTitle && document.title === customTitle) {
      document.title = previousTitle;
    }
    if (iframe && iframe.parentNode) {
      iframe.parentNode.removeChild(iframe);
    }
    iframe = null;
  };

  try {
    iframe = document.createElement('iframe');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.setAttribute('tabindex', '-1');
    iframe.className = 'print:hidden';
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.style.opacity = '0';
    iframe.style.pointerEvents = 'none';

    const preparedHtml = injectPrintColorAdjust(html);

    iframe.onload = () => {
      const frameWin = iframe?.contentWindow;
      if (!frameWin) {
        cleanup();
        options?.onError?.('Unable to initialize the printable report frame.');
        return;
      }

      try {
        if (customTitle) {
          document.title = customTitle;
        }
        frameWin.addEventListener('afterprint', cleanup, { once: true });
        // Fallback cleanup timer for browsers that omit afterprint on cancel
        fallbackTimer = setTimeout(cleanup, 60_000);
        frameWin.focus();
        frameWin.print();
      } catch (printErr: any) {
        cleanup();
        options?.onError?.(
          printErr?.message
            ? `Failed to open print dialog: ${printErr.message}`
            : 'Failed to open the print dialog.'
        );
      }
    };

    iframe.srcdoc = preparedHtml;
    document.body.appendChild(iframe);
  } catch (err: any) {
    cleanup();
    options?.onError?.(
      err?.message
        ? `Failed to prepare printable report: ${err.message}`
        : 'Failed to prepare printable report.'
    );
  }
}
