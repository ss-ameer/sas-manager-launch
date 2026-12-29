import assert from 'node:assert/strict';
import {
  escapeHtml,
  sanitizePrintUrl,
  printSafeHtmlDocument
} from '../utils/safePrintHtml';

let passed = 0;
let failed = 0;

function test(name: string, fn: () => void) {
  try {
    fn();
    passed += 1;
    console.log(`  PASS: ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  FAIL: ${name}`);
    console.error(err);
  }
}

console.log('Running printSanitizer unit tests...');

test('escapeHtml neutralizes <script>, quotes, ampersands, and angle brackets safely', () => {
  assert.equal(
    escapeHtml('<script>alert("xss")</script>'),
    '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;'
  );
  assert.equal(
    escapeHtml(`" onfocus='alert(1)' & <img>`),
    '&quot; onfocus=&#39;alert(1)&#39; &amp; &lt;img&gt;'
  );
  assert.equal(escapeHtml('& < > " \''), '&amp; &lt; &gt; &quot; &#39;');
});

test('escapeHtml handles null, undefined, numbers, and preserves UAE/Arabic text', () => {
  assert.equal(escapeHtml(null), '');
  assert.equal(escapeHtml(undefined), '');
  assert.equal(escapeHtml(42), '42');
  assert.equal(escapeHtml('شركة الإمارات للمياه ذ.م.م — +971 50 123 4567'), 'شركة الإمارات للمياه ذ.م.م — +971 50 123 4567');
  assert.equal(escapeHtml('Al Futtaim & Sons LLC'), 'Al Futtaim &amp; Sons LLC');
});

test('sanitizePrintUrl allows http, https, mailto, and tel URLs with whitespace trimming', () => {
  assert.equal(sanitizePrintUrl('https://example.com/docs/report.pdf?id=1'), 'https://example.com/docs/report.pdf?id=1');
  assert.equal(sanitizePrintUrl('  http://intranet.local/files/spec.pdf  '), 'http://intranet.local/files/spec.pdf');
  assert.equal(sanitizePrintUrl('HTTPS://DRIVE.GOOGLE.COM/file/d/123'), 'https://drive.google.com/file/d/123');
  assert.equal(sanitizePrintUrl('mailto:sales@example.ae'), 'mailto:sales@example.ae');
  assert.equal(sanitizePrintUrl('tel:+971501234567'), 'tel:+971501234567');
});

test('sanitizePrintUrl rejects javascript:, uppercase JAVASCRIPT:, data:, vbscript:, control-char smuggling, and invalid URLs', () => {
  const blocked = [
    'javascript:alert(1)',
    'JAVASCRIPT:void(0)',
    '  JaVaScRiPt:alert(document.cookie) ',
    'java\tscript:alert(1)',
    'java\nscript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==',
    'vbscript:msgbox(1)',
    'file:///etc/passwd',
    'not-a-valid-url',
    '',
    '   ',
    null,
    undefined
  ];

  for (const input of blocked) {
    assert.equal(
      sanitizePrintUrl(input),
      null,
      `Expected sanitizePrintUrl(${JSON.stringify(input)}) to return null`
    );
  }
});

test('printSafeHtmlDocument prints via hidden iframe, injects print-color-adjust, and cleans up after afterprint', () => {
  const originalWindow = (globalThis as any).window;
  const originalDocument = (globalThis as any).document;

  let printed = false;
  let focused = false;
  let appendedNode: any = null;
  let removedNode: any = null;
  const afterprintListeners: Array<() => void> = [];

  const mockIframe: any = {
    style: {},
    className: '',
    srcdoc: '',
    attrs: {} as Record<string, string>,
    parentNode: null as any,
    setAttribute(k: string, v: string) {
      this.attrs[k] = v;
    },
    contentWindow: {
      focus() {
        focused = true;
      },
      print() {
        printed = true;
      },
      addEventListener(type: string, fn: () => void) {
        if (type === 'afterprint') afterprintListeners.push(fn);
      }
    }
  };

  const mockBody = {
    appendChild(node: any) {
      appendedNode = node;
      node.parentNode = mockBody;
      if (typeof node.onload === 'function') {
        node.onload();
      }
    },
    removeChild(node: any) {
      removedNode = node;
      node.parentNode = null;
    }
  };

  const mockDocument = {
    title: 'Original App Title',
    body: mockBody,
    createElement(tag: string) {
      assert.equal(tag, 'iframe');
      return mockIframe;
    }
  };

  (globalThis as any).window = {};
  (globalThis as any).document = mockDocument;

  try {
    let errorMsg: string | null = null;
    printSafeHtmlDocument('<!DOCTYPE html><html><head><title>R</title></head><body>Hi</body></html>', {
      title: 'Safe_Print_Report',
      onError: (m) => {
        errorMsg = m;
      }
    });

    assert.equal(errorMsg, null);
    assert.equal(appendedNode, mockIframe);
    assert.equal(mockIframe.className, 'print:hidden');
    assert.equal(mockIframe.srcdoc.includes('print-color-adjust: exact'), true);
    assert.equal(focused, true);
    assert.equal(printed, true);
    assert.equal(mockDocument.title, 'Safe_Print_Report');

    // Simulate print dialog closing
    assert.equal(afterprintListeners.length, 1);
    afterprintListeners[0]();

    assert.equal(removedNode, mockIframe);
    assert.equal(mockDocument.title, 'Original App Title');
  } finally {
    if (originalWindow === undefined) delete (globalThis as any).window;
    else (globalThis as any).window = originalWindow;
    if (originalDocument === undefined) delete (globalThis as any).document;
    else (globalThis as any).document = originalDocument;
  }
});

console.log(`printSanitizer tests complete: ${passed} passed, ${failed} failed`);
if (failed > 0) {
  process.exit(1);
}
