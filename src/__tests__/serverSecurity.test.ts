import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  extractBearerToken,
  verifyFirebaseIdTokenWithCerts,
  shouldAllowFaultSimulation,
  createSlidingWindowRateLimiter,
  createFirebaseAuthMiddleware,
  createGeminiRateLimitMiddleware,
  FirebaseAuthError,
  type AuthenticatedRequest,
} from '../utils/serverAuth';
import {
  getExtractionSystemPrompt,
  buildCompatibleGenerationConfig,
  AVAILABLE_GEMINI_MODELS,
  DEFAULT_MODEL_CASCADE,
  DEEP_MODEL_CASCADE,
} from '../utils/aiExtractionPrompt';
import {
  createProtectedGeminiHandler,
  handleExtractEnquiry,
  handleQuickAssist,
  handleExtractCatalogProducts,
  handleHealthCheck,
  resolveFirebaseProjectId,
  resolveGeminiApiKey,
  parseJsonBody,
  retryWithBackoffAndFallback,
  GeminiDeadlineError,
  resolveModelAttemptTimeoutMs,
  DEFAULT_PER_ATTEMPT_TIMEOUT_MS,
  DEFAULT_DEEP_MODEL_TIMEOUT_MS,
  DEFAULT_OVERALL_DEADLINE_MS,
  FALLBACK_RESERVE_MS,
} from '../../api/_lib/geminiHandlers';
import vercelExtractEnquiry from '../../api/gemini/extract-enquiry';
import vercelQuickAssist from '../../api/gemini/quick-assist';
import vercelExtractCatalogProducts from '../../api/gemini/extract-catalog-products';
import vercelHealthCheck from '../../api/gemini/health-check';
import { parseAndRepairGeminiJson } from '../utils/aiJsonRepair';

let passed = 0;
let failed = 0;

function test(name: string, fn: () => void | Promise<void>) {
  return Promise.resolve()
    .then(fn)
    .then(() => {
      passed++;
      console.log(`  PASS  ${name}`);
    })
    .catch((err: any) => {
      failed++;
      console.error(`  FAIL  ${name}`);
      console.error(`        ${err?.message || err}`);
    });
}

// Generate two ephemeral RSA-2048 key pairs for RS256 JWT tests
const primaryKeys = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

const rogueKeys = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

const TEST_PROJECT_ID = 'gen-lang-client-0374443245';
const TEST_KID = 'test-key-1';
const TEST_CERTS: Record<string, string> = {
  [TEST_KID]: primaryKeys.publicKey,
};

function signTestJwt(
  payload: Record<string, any>,
  options?: {
    header?: Record<string, any>;
    privateKeyPem?: string;
  }
): string {
  const header = options?.header ?? { alg: 'RS256', typ: 'JWT', kid: TEST_KID };
  const headerB64 = Buffer.from(JSON.stringify(header), 'utf8').toString('base64url');
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signingInput = `${headerB64}.${payloadB64}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(signingInput);
  signer.end();
  const signature = signer.sign(options?.privateKeyPem ?? primaryKeys.privateKey).toString('base64url');
  return `${signingInput}.${signature}`;
}

function makeValidPayload(nowSec: number, overrides?: Record<string, any>): Record<string, any> {
  return {
    iss: `https://securetoken.google.com/${TEST_PROJECT_ID}`,
    aud: TEST_PROJECT_ID,
    sub: 'firebase-uid-12345',
    email: 'engineer@example.com',
    email_verified: true,
    iat: nowSec - 60,
    auth_time: nowSec - 60,
    exp: nowSec + 3600,
    ...overrides,
  };
}

function createMockResponse() {
  const headers: Record<string, string> = {};
  const res: any = {
    statusCode: 200,
    body: undefined as any,
    headers,
    setHeader(name: string, value: string) {
      headers[name.toLowerCase()] = String(value);
      return res;
    },
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    json(payload: any) {
      res.body = payload;
      return res;
    },
  };
  return res;
}

async function runAllTests() {
  console.log('\nRunning serverSecurity tests...\n');

  await test('extractBearerToken handles missing, malformed, and valid Authorization headers', () => {
    assert.equal(extractBearerToken(undefined), null);
    assert.equal(extractBearerToken(''), null);
    assert.equal(extractBearerToken('Basic abc123'), null);
    assert.equal(extractBearerToken('Bearer'), null);
    assert.equal(extractBearerToken('Bearer   '), null);
    assert.equal(extractBearerToken('Bearer token extra'), null);
    assert.equal(extractBearerToken('Bearer my.jwt.token'), 'my.jwt.token');
    assert.equal(extractBearerToken('bearer my.jwt.token'), 'my.jwt.token');
    assert.equal(extractBearerToken(['Bearer first.jwt.token', 'Bearer second']), 'first.jwt.token');
  });

  await test('verifyFirebaseIdTokenWithCerts accepts a valid RS256 Firebase ID token', () => {
    const nowSec = 1_750_000_000;
    const token = signTestJwt(makeValidPayload(nowSec));
    const user = verifyFirebaseIdTokenWithCerts(token, TEST_PROJECT_ID, TEST_CERTS, nowSec);
    assert.equal(user.uid, 'firebase-uid-12345');
    assert.equal(user.email, 'engineer@example.com');
    assert.equal(user.emailVerified, true);
  });

  await test('verifyFirebaseIdTokenWithCerts rejects malformed tokens and unsupported algorithms', () => {
    const nowSec = 1_750_000_000;
    assert.throws(
      () => verifyFirebaseIdTokenWithCerts('not-a-jwt', TEST_PROJECT_ID, TEST_CERTS, nowSec),
      (err: any) => err instanceof FirebaseAuthError && err.code === 'MALFORMED_TOKEN'
    );

    const hs256Token = signTestJwt(makeValidPayload(nowSec), {
      header: { alg: 'HS256', typ: 'JWT', kid: TEST_KID },
    });
    assert.throws(
      () => verifyFirebaseIdTokenWithCerts(hs256Token, TEST_PROJECT_ID, TEST_CERTS, nowSec),
      (err: any) => err instanceof FirebaseAuthError && err.code === 'UNSUPPORTED_ALG'
    );

    const noneAlgToken = signTestJwt(makeValidPayload(nowSec), {
      header: { alg: 'none', typ: 'JWT', kid: TEST_KID },
    });
    assert.throws(
      () => verifyFirebaseIdTokenWithCerts(noneAlgToken, TEST_PROJECT_ID, TEST_CERTS, nowSec),
      (err: any) => err instanceof FirebaseAuthError && err.code === 'UNSUPPORTED_ALG'
    );
  });

  await test('verifyFirebaseIdTokenWithCerts rejects unknown kid, rogue signature, and tampered payload', () => {
    const nowSec = 1_750_000_000;

    const unknownKidToken = signTestJwt(makeValidPayload(nowSec), {
      header: { alg: 'RS256', typ: 'JWT', kid: 'rotated-key-999' },
    });
    assert.throws(
      () => verifyFirebaseIdTokenWithCerts(unknownKidToken, TEST_PROJECT_ID, TEST_CERTS, nowSec),
      (err: any) => err instanceof FirebaseAuthError && err.code === 'UNKNOWN_KID'
    );

    const rogueSignedToken = signTestJwt(makeValidPayload(nowSec), {
      privateKeyPem: rogueKeys.privateKey,
    });
    assert.throws(
      () => verifyFirebaseIdTokenWithCerts(rogueSignedToken, TEST_PROJECT_ID, TEST_CERTS, nowSec),
      (err: any) => err instanceof FirebaseAuthError && err.code === 'INVALID_SIGNATURE'
    );

    // Tamper with payload segment after signing
    const validToken = signTestJwt(makeValidPayload(nowSec));
    const [h, , s] = validToken.split('.');
    const tamperedPayload = Buffer.from(
      JSON.stringify(makeValidPayload(nowSec, { sub: 'admin-impersonator' })),
      'utf8'
    ).toString('base64url');
    assert.throws(
      () =>
        verifyFirebaseIdTokenWithCerts(
          `${h}.${tamperedPayload}.${s}`,
          TEST_PROJECT_ID,
          TEST_CERTS,
          nowSec
        ),
      (err: any) => err instanceof FirebaseAuthError && err.code === 'INVALID_SIGNATURE'
    );
  });

  await test('verifyFirebaseIdTokenWithCerts rejects expired tokens, future iat, wrong aud, wrong iss, and empty sub', () => {
    const nowSec = 1_750_000_000;

    const expiredToken = signTestJwt(makeValidPayload(nowSec, { exp: nowSec - 1 }));
    assert.throws(
      () => verifyFirebaseIdTokenWithCerts(expiredToken, TEST_PROJECT_ID, TEST_CERTS, nowSec),
      (err: any) => err instanceof FirebaseAuthError && err.code === 'TOKEN_EXPIRED'
    );

    const futureIatToken = signTestJwt(makeValidPayload(nowSec, { iat: nowSec + 600 }));
    assert.throws(
      () => verifyFirebaseIdTokenWithCerts(futureIatToken, TEST_PROJECT_ID, TEST_CERTS, nowSec),
      (err: any) => err instanceof FirebaseAuthError && err.code === 'INVALID_IAT'
    );

    const wrongAudToken = signTestJwt(makeValidPayload(nowSec, { aud: 'other-firebase-project' }));
    assert.throws(
      () => verifyFirebaseIdTokenWithCerts(wrongAudToken, TEST_PROJECT_ID, TEST_CERTS, nowSec),
      (err: any) => err instanceof FirebaseAuthError && err.code === 'INVALID_AUD'
    );

    const wrongIssToken = signTestJwt(
      makeValidPayload(nowSec, { iss: 'https://securetoken.google.com/other-firebase-project' })
    );
    assert.throws(
      () => verifyFirebaseIdTokenWithCerts(wrongIssToken, TEST_PROJECT_ID, TEST_CERTS, nowSec),
      (err: any) => err instanceof FirebaseAuthError && err.code === 'INVALID_ISS'
    );

    const emptySubToken = signTestJwt(makeValidPayload(nowSec, { sub: '   ' }));
    assert.throws(
      () => verifyFirebaseIdTokenWithCerts(emptySubToken, TEST_PROJECT_ID, TEST_CERTS, nowSec),
      (err: any) => err instanceof FirebaseAuthError && err.code === 'INVALID_SUB'
    );
  });

  await test('shouldAllowFaultSimulation blocks fault injection in production and allows dev/test', () => {
    assert.equal(shouldAllowFaultSimulation('production'), false);
    assert.equal(shouldAllowFaultSimulation('PRODUCTION'), false);
    assert.equal(shouldAllowFaultSimulation('  production  '), false);
    assert.equal(shouldAllowFaultSimulation('development'), true);
    assert.equal(shouldAllowFaultSimulation('test'), true);
    assert.equal(shouldAllowFaultSimulation(undefined), true);
  });

  await test('createSlidingWindowRateLimiter allows 20 requests/min, blocks 21st with Retry-After, isolates users, and resets after window', () => {
    const limiter = createSlidingWindowRateLimiter({ maxRequests: 20, windowMs: 60_000 });
    const t0 = 1_750_000_000_000;

    for (let i = 1; i <= 20; i++) {
      const res = limiter.check('uid:userA', t0 + i * 100);
      assert.equal(res.allowed, true, `Request #${i} should be allowed`);
      assert.equal(res.remaining, 20 - i);
      assert.equal(res.retryAfterSec, 0);
    }

    // 21st request within the 60s window must be rejected
    const blocked = limiter.check('uid:userA', t0 + 5_000);
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.remaining, 0);
    assert.ok(blocked.retryAfterSec > 0 && blocked.retryAfterSec <= 60);

    // Distinct user must remain unaffected
    const userB = limiter.check('uid:userB', t0 + 5_000);
    assert.equal(userB.allowed, true);
    assert.equal(userB.remaining, 19);

    // After the 60s sliding window advances past the earliest timestamp, userA is allowed again
    const recovered = limiter.check('uid:userA', t0 + 60_200);
    assert.equal(recovered.allowed, true);
  });

  await test('createFirebaseAuthMiddleware rejects missing/invalid tokens with 401 and attaches req.authUser on valid token', async () => {
    const nowSec = Math.floor(Date.now() / 1000);
    const middleware = createFirebaseAuthMiddleware(TEST_PROJECT_ID, async (token, projectId) =>
      verifyFirebaseIdTokenWithCerts(token, projectId, TEST_CERTS, nowSec)
    );

    // 1. Missing Authorization header -> 401
    {
      let nextCalled = false;
      const req = { headers: {} } as unknown as AuthenticatedRequest;
      const res = createMockResponse();
      await middleware(req, res, () => {
        nextCalled = true;
      });
      assert.equal(nextCalled, false);
      assert.equal(res.statusCode, 401);
      assert.equal(res.body?.isFirebaseAuthError, true);
    }

    // 2. Invalid token -> 401
    {
      let nextCalled = false;
      const req = { headers: { authorization: 'Bearer invalid.jwt.token' } } as unknown as AuthenticatedRequest;
      const res = createMockResponse();
      await middleware(req, res, () => {
        nextCalled = true;
      });
      assert.equal(nextCalled, false);
      assert.equal(res.statusCode, 401);
      assert.equal(res.body?.isFirebaseAuthError, true);
    }

    // 3. Valid token -> calls next() and attaches req.authUser
    {
      let nextCalled = false;
      const validJwt = signTestJwt(makeValidPayload(nowSec));
      const req = { headers: { authorization: `Bearer ${validJwt}` } } as unknown as AuthenticatedRequest;
      const res = createMockResponse();
      await middleware(req, res, () => {
        nextCalled = true;
      });
      assert.equal(nextCalled, true);
      assert.equal(req.authUser?.uid, 'firebase-uid-12345');
      assert.equal(req.authUser?.email, 'engineer@example.com');
    }
  });

  await test('createGeminiRateLimitMiddleware returns 429 with Retry-After after limit exceeded', () => {
    const rateMiddleware = createGeminiRateLimitMiddleware({ maxRequests: 2, windowMs: 60_000 });
    const req = { authUser: { uid: 'uid-rate-test' }, ip: '127.0.0.1' } as unknown as AuthenticatedRequest;

    for (let i = 0; i < 2; i++) {
      let nextCalled = false;
      const res = createMockResponse();
      rateMiddleware(req, res, () => {
        nextCalled = true;
      });
      assert.equal(nextCalled, true);
      assert.equal(res.headers['x-ratelimit-limit'], '2');
    }

    let nextCalled = false;
    const res3 = createMockResponse();
    rateMiddleware(req, res3, () => {
      nextCalled = true;
    });
    assert.equal(nextCalled, false);
    assert.equal(res3.statusCode, 429);
    assert.equal(res3.body?.isRateLimited, true);
    assert.ok(parseInt(res3.headers['retry-after'], 10) > 0);
  });

  await test('Track S2 shared extraction prompt and generationConfig match server/client parity', () => {
    const prompt = getExtractionSystemPrompt([
      { full_name: 'Nitin Srivastava', initials: 'NS', email: 'nitin@company.com' },
    ]);
    assert.ok(prompt.includes('is_composite_set'));
    assert.ok(prompt.includes('sub_components'));
    assert.ok(prompt.includes('Flow Rate'));
    assert.ok(prompt.includes('USA ASME'));
    assert.ok(prompt.includes('lead_time_note'));
    assert.ok(prompt.includes('Nitin Srivastava'));

    const heliumCfg = buildCompatibleGenerationConfig('gemini-helium', 'fast');
    assert.equal(heliumCfg.maxOutputTokens, 65536);
    assert.equal(heliumCfg.responseMimeType, 'application/json');
    assert.equal('temperature' in heliumCfg, false);
    assert.equal(heliumCfg.thinkingConfig?.thinkingLevel, 'LOW');

    const modernCfg = buildCompatibleGenerationConfig('gemini-4-hydrogen', 'deep');
    assert.equal(modernCfg.maxOutputTokens, 65536);
    assert.equal(modernCfg.responseMimeType, 'application/json');
    assert.equal('temperature' in modernCfg, false);
    assert.equal(modernCfg.thinkingConfig?.thinkingLevel, 'MEDIUM');

    const liteCfg = buildCompatibleGenerationConfig('gemini-3.5-flash-lite', 'fast');
    assert.equal(liteCfg.maxOutputTokens, 65536);
    assert.equal('temperature' in liteCfg, false);
    assert.equal('thinkingConfig' in liteCfg, false);

    assert.ok(DEFAULT_MODEL_CASCADE.length >= 3);
    assert.ok(DEEP_MODEL_CASCADE.length >= 3);
  });

  await test('Track U15D: all 4 shared & Vercel /api/gemini/* handlers reject non-POST with 405 and Allow: POST', async () => {
    const endpoints = [
      { name: 'extract-enquiry', fn: vercelExtractEnquiry },
      { name: 'quick-assist', fn: vercelQuickAssist },
      { name: 'extract-catalog-products', fn: vercelExtractCatalogProducts },
      { name: 'health-check', fn: vercelHealthCheck },
    ];

    for (const ep of endpoints) {
      const req = { method: 'GET', headers: {} };
      const res = createMockResponse();
      await ep.fn(req, res);
      assert.equal(res.statusCode, 405, `${ep.name} should return 405 for GET`);
      assert.equal(res.headers['allow'], 'POST', `${ep.name} should set Allow: POST`);
      assert.ok(String(res.body?.error || '').includes('Not Allowed'));
    }
  });

  await test('Track U15D: all 4 protected shared handlers reject unauthenticated POST requests with 401', async () => {
    const nowSec = Math.floor(Date.now() / 1000);
    const verifyStub = async (token: string, projectId: string) =>
      verifyFirebaseIdTokenWithCerts(token, projectId, TEST_CERTS, nowSec);

    const handlers = [
      { name: 'extract-enquiry', fn: handleExtractEnquiry },
      { name: 'quick-assist', fn: handleQuickAssist },
      { name: 'extract-catalog-products', fn: handleExtractCatalogProducts },
      { name: 'health-check', fn: handleHealthCheck },
    ];

    for (const h of handlers) {
      const wrapped = createProtectedGeminiHandler(h.fn, {
        expectedProjectId: TEST_PROJECT_ID,
        verifyFn: verifyStub,
      });

      // Missing token
      const reqMissing = { method: 'POST', headers: {}, body: {} };
      const resMissing = createMockResponse();
      await wrapped(reqMissing, resMissing);
      assert.equal(resMissing.statusCode, 401, `${h.name} should return 401 without Authorization header`);
      assert.equal(resMissing.body?.isFirebaseAuthError, true);

      // Invalid token
      const reqBad = {
        method: 'POST',
        headers: { authorization: 'Bearer bogus.jwt.token' },
        body: {},
      };
      const resBad = createMockResponse();
      await wrapped(reqBad, resBad);
      assert.equal(resBad.statusCode, 401, `${h.name} should return 401 for invalid token`);
      assert.equal(resBad.body?.isFirebaseAuthError, true);
    }
  });

  await test('Track U15D: resolveGeminiApiKey preserves BYOK precedence, GEMINI_API_KEY fallback, and rejects placeholders', () => {
    assert.equal(resolveGeminiApiKey('AIzaByokKey123', 'AIzaServerEnv456'), 'AIzaByokKey123');
    assert.equal(resolveGeminiApiKey('   ', 'AIzaServerEnv456'), 'AIzaServerEnv456');
    assert.equal(resolveGeminiApiKey(undefined, 'AIzaServerEnv456'), 'AIzaServerEnv456');
    assert.equal(resolveGeminiApiKey(undefined, 'MY_GEMINI_API_KEY'), null);
    assert.equal(resolveGeminiApiKey('placeholder', 'YOUR_GEMINI_API_KEY'), null);
    assert.equal(resolveGeminiApiKey('', ''), null);
  });

  await test('Track U15D: parseJsonBody handles Express object, Vercel JSON string, and Buffer payloads', async () => {
    const fromObj = await parseJsonBody({ headers: {}, body: { content: 'abc', scanMode: 'fast' } });
    assert.deepEqual(fromObj, { content: 'abc', scanMode: 'fast' });

    const fromStr = await parseJsonBody({
      headers: {},
      body: JSON.stringify({ action: 'summarize_notes', notes: 'test' }),
    });
    assert.deepEqual(fromStr, { action: 'summarize_notes', notes: 'test' });

    const fromBuf = await parseJsonBody({
      headers: {},
      body: Buffer.from(JSON.stringify({ ok: true }), 'utf8'),
    });
    assert.deepEqual(fromBuf, { ok: true });
  });

  await test('Track U15D: retryWithBackoffAndFallback halts cascade immediately when client aborts', async () => {
    let calls = 0;
    let aborted = false;
    await assert.rejects(
      () =>
        retryWithBackoffAndFallback(
          async () => {
            calls++;
            aborted = true;
            const err: any = new Error('503 UNAVAILABLE');
            err.status = 503;
            throw err;
          },
          ['gemini-helium', 'gemini-4-hydrogen', 'gemini-3.5-flash-lite'],
          3,
          10,
          () => aborted
        ),
      (err: any) => err?.name === 'AbortError'
    );
    assert.equal(calls, 1, 'Cascade should stop immediately after client abort without trying fallback models');
  });

  await test('Active Gemini cascades exclude retired models (gemini-4-argon, gemini-2.5-flash, gemini-3.8/3.6) and resolveFirebaseProjectId reads config safely', () => {
    assert.deepEqual(DEFAULT_MODEL_CASCADE, [
      'gemini-helium',
      'gemini-4-hydrogen',
      'gemini-3.5-flash-lite',
    ]);
    assert.deepEqual(DEEP_MODEL_CASCADE, [
      'gemini-4-hydrogen',
      'gemini-helium',
      'gemini-3.5-flash-lite',
    ]);
    for (const retired of ['gemini-4-argon', 'gemini-2.5-flash', 'gemini-3.8-flash', 'gemini-3.6-flash']) {
      assert.equal(DEFAULT_MODEL_CASCADE.includes(retired), false);
      assert.equal(DEEP_MODEL_CASCADE.includes(retired), false);
      assert.equal(
        AVAILABLE_GEMINI_MODELS.some((m) => m.id === retired),
        false
      );
    }
    assert.equal(resolveFirebaseProjectId({ FIREBASE_PROJECT_ID: 'custom-env-proj' }), 'custom-env-proj');
    assert.ok(resolveFirebaseProjectId({}).length > 0, 'Should resolve projectId safely from firebase-applet-config.json');
  });

  await test('parseAndRepairGeminiJson recovers unterminated strings, unescaped newlines, and truncated arrays cleanly', () => {
    // 1. Valid JSON fast path
    const clean = parseAndRepairGeminiJson('{"company_name":"ACME","line_items":[{"item_name":"Pump","quantity":2}]}');
    assert.equal(clean.repaired, false);
    assert.equal(clean.data.company_name, 'ACME');

    // 2. Truncated mid-string (exact failure mode: Unterminated string in JSON)
    const truncatedMidString =
      '```json\n{"company_name":"Veolia","line_items":[{"item_name":"MMF Tank","quantity":2},{"item_name":"Booster Pump","description":"Stainless steel 316L vertical multistage';
    const repaired1 = parseAndRepairGeminiJson(truncatedMidString);
    assert.equal(repaired1.repaired, true);
    assert.equal(repaired1.data.company_name, 'Veolia');
    assert.equal(repaired1.data.line_items.length, 2);
    assert.equal(repaired1.data.line_items[0].item_name, 'MMF Tank');
    assert.equal(repaired1.data.line_items[1].item_name, 'Booster Pump');

    // 3. Unescaped literal newline inside a string + trailing comma
    const unescapedNewline = '{"company_name":"Gulf\nWater","line_items":[{"item_name":"Valve",},]}';
    const repaired2 = parseAndRepairGeminiJson(unescapedNewline);
    assert.equal(repaired2.repaired, true);
    assert.equal(repaired2.data.company_name, 'Gulf\nWater');
    assert.equal(repaired2.data.line_items[0].item_name, 'Valve');

    // 4. Truncated right after key colon
    const truncatedAfterColon = '{"company_name":"Hydro","line_items":[{"item_name":"Filter","unit_price":';
    const repaired3 = parseAndRepairGeminiJson(truncatedAfterColon);
    assert.equal(repaired3.repaired, true);
    assert.equal(repaired3.data.line_items[0].item_name, 'Filter');
  });

  await test('retryWithBackoffAndFallback falls back to next model when primary throws SyntaxError', async () => {
    const tried: string[] = [];
    const result = await retryWithBackoffAndFallback(
      async (modelName) => {
        tried.push(modelName);
        if (tried.length === 1) {
          throw new SyntaxError('Empty JSON response from Gemini');
        }
        return { ok: true, modelName };
      },
      ['gemini-helium', 'gemini-4-hydrogen'],
      2,
      10
    );
    assert.deepEqual(tried, ['gemini-helium', 'gemini-4-hydrogen']);
    assert.equal(result.modelName, 'gemini-4-hydrogen');
  });

  await test('Fast 503 failover: switches immediately to next model with zero backoff and caps retries on overloaded models', async () => {
    const calls: string[] = [];
    const t0 = Date.now();
    const result = await retryWithBackoffAndFallback(
      async (modelName) => {
        calls.push(modelName);
        if (modelName === 'gemini-helium') {
          const err: any = new Error('503 UNAVAILABLE: This model is currently experiencing high demand');
          err.status = 503;
          throw err;
        }
        return { ok: true, modelName };
      },
      ['gemini-helium', 'gemini-4-hydrogen', 'gemini-3.5-flash-lite'],
      4,
      2000, // Large backoff should NOT be waited on 503 model switch
      undefined,
      { perAttemptTimeoutMs: 5000, overallDeadlineMs: 10000 }
    );
    const elapsed = Date.now() - t0;
    assert.equal(result.modelName, 'gemini-4-hydrogen');
    assert.deepEqual(
      calls,
      ['gemini-helium', 'gemini-4-hydrogen'],
      'Should immediately fail over to next model after first 503 without burning retries on overloaded model'
    );
    assert.ok(elapsed < 500, `Expected immediate zero-backoff failover (<500ms), took ${elapsed}ms`);
  });

  await test('Per-attempt timeout fails over immediately and overall deadline rejects with 504 GeminiDeadlineError', async () => {
    // 1. Per-attempt timeout fails over immediately to fast fallback model
    const tried: string[] = [];
    const recovered = await retryWithBackoffAndFallback<{ ok: boolean; modelName: string }>(
      async (modelName, signal) => {
        tried.push(modelName);
        if (modelName === 'gemini-helium') {
          return await new Promise<{ ok: boolean; modelName: string }>((_resolve, reject) => {
            signal?.addEventListener('abort', () => reject(new Error('aborted by timeout')));
          });
        }
        return { ok: true, modelName };
      },
      ['gemini-helium', 'gemini-4-hydrogen'],
      2,
      10,
      undefined,
      { perAttemptTimeoutMs: 60, overallDeadlineMs: 2000 }
    );
    assert.equal(recovered.modelName, 'gemini-4-hydrogen');
    assert.deepEqual(tried, ['gemini-helium', 'gemini-4-hydrogen']);

    // 2. Overall deadline rejects cleanly with GeminiDeadlineError (status 504)
    await assert.rejects(
      () =>
        retryWithBackoffAndFallback(
          async (_modelName, signal) => {
            return await new Promise((_resolve, reject) => {
              signal?.addEventListener('abort', () => reject(new Error('aborted by deadline')));
            });
          },
          ['gemini-helium', 'gemini-4-hydrogen'],
          2,
          10,
          undefined,
          { perAttemptTimeoutMs: 500, overallDeadlineMs: 80 }
        ),
      (err: any) => err instanceof GeminiDeadlineError && err.status === 504
    );
  });

  await test('resolveModelAttemptTimeoutMs grants deep-reasoning models up to 28s while reserving 18s fallback time under 52s deadline', () => {
    assert.equal(DEFAULT_OVERALL_DEADLINE_MS, 52_000);
    assert.equal(DEFAULT_DEEP_MODEL_TIMEOUT_MS, 28_000);
    assert.equal(FALLBACK_RESERVE_MS, 18_000);

    // Fast model stays capped at 22s
    assert.equal(
      resolveModelAttemptTimeoutMs('gemini-helium', DEFAULT_PER_ATTEMPT_TIMEOUT_MS, 51_000, true),
      22_000
    );
    // Deep model gets full 28s when 51s remain (leaving 23s >= 18s reserve for fast fallback)
    assert.equal(
      resolveModelAttemptTimeoutMs('gemini-4-hydrogen', DEFAULT_PER_ATTEMPT_TIMEOUT_MS, 51_000, true),
      DEFAULT_DEEP_MODEL_TIMEOUT_MS
    );
    // Deep model trims to remaining - 18s reserve when primary hung for 22s (30s left -> 12s for hydrogen, 18s for flash-lite)
    assert.equal(
      resolveModelAttemptTimeoutMs('gemini-4-hydrogen', DEFAULT_PER_ATTEMPT_TIMEOUT_MS, 30_000, true),
      12_000
    );
    // When no fallback remains, deep model can use full remaining budget up to 28s
    assert.equal(
      resolveModelAttemptTimeoutMs('gemini-4-hydrogen', DEFAULT_PER_ATTEMPT_TIMEOUT_MS, 28_000, false),
      28_000
    );
  });

  await test('resolveModelAttemptTimeoutMs: after 4.5s gemini-helium failure, gemini-4-hydrogen caps at 28s and leaves >= 18s for flash-lite fallback', () => {
    const remainingAfterHeliumMs = DEFAULT_OVERALL_DEADLINE_MS - 4_500; // 47,500ms
    const hydrogenTimeoutMs = resolveModelAttemptTimeoutMs(
      'gemini-4-hydrogen',
      DEFAULT_PER_ATTEMPT_TIMEOUT_MS,
      remainingAfterHeliumMs,
      true
    );
    assert.equal(hydrogenTimeoutMs, 28_000);

    const remainingForFlashLiteMs = remainingAfterHeliumMs - hydrogenTimeoutMs;
    assert.ok(
      remainingForFlashLiteMs >= 18_000,
      `Expected >= 18,000ms reserved for flash-lite fallback, got ${remainingForFlashLiteMs}ms`
    );
    assert.equal(remainingForFlashLiteMs, 19_500);

    const flashLiteTimeoutMs = resolveModelAttemptTimeoutMs(
      'gemini-3.5-flash-lite',
      DEFAULT_PER_ATTEMPT_TIMEOUT_MS,
      remainingForFlashLiteMs,
      false
    );
    assert.equal(flashLiteTimeoutMs, 19_500);
  });

  console.log(`\nResults: ${passed} passed, ${failed} failed\n`);
  if (failed > 0) {
    process.exit(1);
  }
}

runAllTests();
