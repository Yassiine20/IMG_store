import { createServer } from 'node:http';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import jsQR from 'jsqr';
import { createHash } from 'node:crypto';
import { build } from 'vite';
import { chromium, webkit, devices } from 'playwright';

// Serve real worker assets on loopback, with a local mock signer and storage target.
const server = createServer();
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
server.unref();
const origin = 'http://127.0.0.1:' + server.address().port;
const bundle = await build({
  root: 'web',
  build: { write: false },
  envDir: false,
  define: { 'import.meta.env.VITE_API_BASE_URL': JSON.stringify(origin + '/api') },
});
const files = new Map(bundle.output.map((asset) => ['/' + asset.fileName, asset.code ?? asset.source]));
const token = 'z'.repeat(43);
const original = Buffer.from('local video fixture');
const checksum = createHash('sha256').update(original).digest('base64');
const invitation = origin + '/#invite=' + token;

async function decodeExport(page, format) {
  const pending = page.waitForEvent('download');
  await page.getByText('Download ' + format.toUpperCase()).click();
  const file = await pending;
  assert.equal(file.suggestedFilename(), 'rehearsal-invitation.' + format);
  const base64 = await readFile(await file.path(), 'base64');
  const pixels = await page.evaluate(
    async (src) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 400;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, 400, 400);
      return Array.from(ctx.getImageData(0, 0, 400, 400).data);
    },
    'data:image/' + (format === 'svg' ? 'svg+xml' : 'png') + ';base64,' + base64
  );
  return jsQR(new Uint8ClampedArray(pixels), 400, 400)?.data;
}
for (const [engine, device] of [
  [webkit, 'iPhone 13'],
  [chromium, 'Pixel 5'],
]) {
  const browser = await engine.launch(
    engine === chromium ? { args: ['--disable-gpu', '--in-process-gpu'] } : {}
  );
  try {
    const page = await browser.newPage(devices[device]);
    page.setDefaultTimeout(20000);
    let settingsReads = 0;
    let silentAttempts = 0;
    let cookieActive = false;
    let account = 'organizer';
    let accountChecks = 0;
    const provider = {
      origin: 'https://wedding-album-00000000000000000000.auth.eu-west-3.amazoncognito.com',
      issuer: 'https://cognito-idp.eu-west-3.amazonaws.com/eu-west-3_fixture',
      clientId: 'fixtureclient',
      scope: 'album/admin',
    };
    let challenge,
      nonce,
      accessToken,
      exchanges = 0,
      refreshes = 0,
      revocations = 0;
    const encoded = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const redirect = (route, target) =>
      route.fulfill({
        contentType: 'text/html',
        body: '<script>location.replace(' + JSON.stringify(target) + ')</script>',
      });
    await page.route('https://**/*', (route) => {
      const req = route.request();
      const url = new URL(req.url());
      if (url.origin !== provider.origin) return route.abort();
      const params = url.searchParams;
      const form = new URLSearchParams(req.postData());
      const headers = { 'Access-Control-Allow-Origin': origin };
      if (url.pathname === '/oauth2/authorize') {
        assert.equal(params.get('client_id'), provider.clientId);
        assert.equal(params.get('response_type'), 'code');
        assert.equal(params.get('redirect_uri'), origin + '/admin');
        assert.equal(params.get('code_challenge_method'), 'S256');
        if (params.get('prompt') === 'none') {
          silentAttempts++;
          if (!cookieActive)
            return redirect(
              route,
              origin + '/admin?error=login_required&state=' + encodeURIComponent(params.get('state'))
            );
        } else {
          assert.equal(params.get('prompt'), 'login');
          cookieActive = true;
        }
        assert.ok(params.get('scope').split(' ').includes('album/admin'));
        challenge = params.get('code_challenge');
        nonce = params.get('nonce');
        assert.ok(nonce && params.get('state'));
        return redirect(
          route,
          origin + '/admin?code=fixture&state=' + encodeURIComponent(params.get('state'))
        );
      }
      if (url.pathname === '/oauth2/token') {
        assert.equal(form.get('client_id'), provider.clientId);
        assert.equal(form.has('client_secret'), false);
        if (form.get('grant_type') === 'authorization_code') {
          assert.equal(form.get('code'), 'fixture');
          assert.equal(createHash('sha256').update(form.get('code_verifier')).digest('base64url'), challenge);
          exchanges++;
        } else {
          assert.equal(form.get('grant_type'), 'refresh_token');
          assert.equal(form.get('refresh_token'), 'refresh-fixture');
          refreshes++;
        }
        accessToken = 'access-fixture-' + exchanges + '-' + refreshes;
        const claims = {
          sub: account,
          email: 'admin@example.invalid',
          iss: provider.issuer,
          aud: provider.clientId,
          nonce,
        };
        return route.fulfill({
          headers,
          json: {
            token_type: 'Bearer',
            access_token: accessToken,
            expires_in: 900,
            refresh_token: 'refresh-fixture',
            id_token: encoded({ alg: 'RS256' }) + '.' + encoded(claims) + '.fixture',
          },
        });
      }
      if (url.pathname === '/oauth2/revoke') {
        assert.equal(form.get('token'), 'refresh-fixture');
        revocations++;
        return route.fulfill({ headers, json: {} });
      }
      assert.equal(url.pathname, '/logout');
      cookieActive = false;
      assert.equal(params.get('logout_uri'), origin + '/admin');
      return redirect(route, origin + '/admin');
    });
    const senderName = 'إيـا';
    const message = 'Félicitations 💛\nمبروك';
    let submitted;
    let posted = false;
    let checks = 0;
    let closed = false;
    let mismatch = false;
    let rejectIdentity = false;
    const defaults = {
      opensAt: null,
      paused: false,
      countdown: true,
      photosOnly: false,
      maxImageBytes: 25000000,
      maxVideoBytes: 500000000,
      messages: {
        welcome: 'Welcome',
        scheduled: 'Soon',
        closed: 'The wedding collection is closed.',
        paused: 'Paused for now',
        thanks: 'Thanks',
      },
    };
    let controls = { ...defaults, uploadDeadline: '2099-01-01T00:00:00Z' };
    let revision = 0;
    let rejectBatch = false;
    page.on('pageerror', (error) => console.error(error.message));
    server.removeAllListeners('request');
    server.on('request', async (request, response) => {
      const url = new URL(request.url, origin);
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      const body = Buffer.concat(chunks);
      function reply({ json, status = 200, body, contentType }) {
        response.writeHead(status, { 'Content-Type': contentType || 'application/json' });
        response.end(json ? JSON.stringify(json) : body);
      }
      const path = ['/', '/admin'].includes(url.pathname) ? '/index.html' : url.pathname;
      if (path === '/api/auth/config') return reply({ json: provider });
      if (path.startsWith('/api/admin/')) {
        if (!accessToken || request.headers.authorization !== 'Bearer ' + accessToken)
          return reply({ status: 401 });
        if (path.endsWith('/me') && rejectIdentity)
          return reply({
            status: 401,
            json: { code: 'ORGANIZER_CONTEXT_REJECTED', error: 'private-fixture-error' },
          });
        if (path.endsWith('/me')) {
          accountChecks++;
          return reply({ json: { alias: account } });
        }
        if (path.endsWith('/invitation') && mismatch)
          return reply({ status: 409, json: { error: 'Invitation does not match the rehearsal' } });
        if (path.endsWith('/invitation')) return reply({ json: { event: 'rehearsal', url: invitation } });
        if (path.endsWith('/settings')) {
          if (request.method === 'GET') settingsReads++;
          if (request.method === 'POST') {
            const data = JSON.parse(body.toString());
            assert.equal(data.revision, revision++);
            assert.equal(data.event, 'rehearsal');
            controls = data.values;
          }
          return reply({
            json: {
              event: 'rehearsal',
              defaults,
              values: controls,
              revision,
              serverTime: new Date().toISOString(),
            },
          });
        }
        if (path.endsWith('/stats'))
          return reply({
            json: url.searchParams.has('count')
              ? { notes: 1, next: null }
              : { image: 1, video: 1, bytes: 100, latest: '2026-12-13T12:00:00Z' },
          });
        if (path.endsWith('/download')) return reply({ json: { url: origin + '/original' } });
        const video = url.searchParams.get('type') === 'video' || url.searchParams.get('cursor');
        return reply({
          json: {
            items: [
              {
                id: 'fixture',
                kind: video ? 'video' : 'image',
                ...(video ? {} : { senderName: submitted.senderName, message: submitted.message }),
                name: url.searchParams.get('event') + (video ? '.mov' : '.jpg'),
                bytes: 100,
                modified: '2026-12-13',
              },
            ],
            next: video ? null : 'more',
          },
        });
      }
      if (path === '/original') {
        assert.equal(request.headers.authorization, undefined);
        response.setHeader('Content-Disposition', 'attachment; filename="fixture.jpg"');
        return reply({ body: original, contentType: 'application/octet-stream' });
      }
      if (path === '/api/invite/verify') {
        assert.equal(request.method, 'POST');
        checks++;
        if (request.headers.authorization !== 'Bearer ' + token) return reply({ status: 401 });
        if (closed || controls.paused) return reply({ status: 410 });
        return reply({
          json: { verified: true, event: 'rehearsal', uploadDeadline: '2099-01-01T00:00:00Z' },
        });
      }
      if (path === '/api/config')
        return reply({
          json: {
            ...controls,
            maxBatchSize: 5,
            serverTime: new Date().toISOString(),
            status: closed ? 'closed' : controls.paused ? 'paused' : 'open',
            maxConcurrentUploads: 2,
            presignTtlSeconds: 900,
            uploadsOpen: !closed && !controls.paused,
            acceptedContentTypes: controls.photosOnly ? ['image/jpeg'] : ['video/mp4'],
          },
        });
      if (path === '/api/uploads') {
        if (rejectBatch) return reply({ status: 401 });
        submitted = JSON.parse(body.toString());
        const [file] = submitted.files;
        assert.equal(request.headers.authorization, 'Bearer ' + token);
        assert.equal(file.checksumSha256, checksum);
        return reply({
          json: {
            results: [
              {
                index: 0,
                uploadId: file.uploadId,
                status: 'authorized',
                upload: {
                  url: origin + '/upload',
                  fields: { key: 'test' },
                  expiresAt: '2099-01-01T00:00:00Z',
                },
              },
            ],
          },
        });
      }
      if (path === '/upload') {
        assert.equal(request.headers.authorization, undefined);
        assert.match(request.headers['content-type'], /^multipart\/form-data/);
        assert.ok(body.includes(original));
        posted = true;
        return reply({ status: 204 });
      }
      if (!files.has(path)) return reply({ status: 404 });
      const contentType = path.endsWith('.js')
        ? 'text/javascript'
        : path.endsWith('.css')
          ? 'text/css'
          : 'text/html';
      return reply({ body: files.get(path), contentType });
    });
    await page.goto(origin);
    await page.getByText(/Scan the wedding QR/).waitFor();
    assert.ok(await page.locator('input[type=file]').isDisabled());
    for (const bad of ['short', 'b'.repeat(43)]) {
      await page.goto(origin + '/#invite=' + bad);
      await page.getByText(/invitation is invalid/).waitFor();
      assert.ok(await page.locator('input[type=file]').isDisabled());
    }
    closed = true;
    await page.goto(invitation);
    await page.getByText(/collection is closed/).waitFor();
    closed = false;
    await page.getByText('Retry').click();
    await page.getByText(/Videos up to/).waitFor();
    assert.equal(page.url(), origin + '/');
    const beforeReload = checks;
    await page.reload();
    await page.getByText(/Videos up to/).waitFor();
    assert.ok(checks > beforeReload);
    assert.equal(await page.locator('a[href*="/admin"]').count(), 0);
    await page.evaluate(() => {
      const revoke = URL.revokeObjectURL.bind(URL);
      window.released = [];
      URL.revokeObjectURL = (url) => {
        window.released.push(url);
        revoke(url);
      };
    });
    const picker = page.locator('input[type=file]');
    const photo = { name: 'memory.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('fixture') };
    await picker.setInputFiles([photo, { ...photo, name: 'second.jpg' }]);
    const previews = await page
      .locator('.memory-card img')
      .evaluateAll((images) => images.map((img) => img.src));
    assert.equal(previews.length, 2);
    await page.getByLabel('Remove memory.jpg').click();
    assert.deepEqual(await page.evaluate(() => window.released), previews.slice(0, 1));
    await page.getByText('Clear all').click();
    assert.deepEqual(await page.evaluate(() => window.released), previews);
    rejectBatch = true;
    await page
      .locator('input[type=file]')
      .setInputFiles({ name: 'video.mp4', mimeType: 'video/mp4', buffer: original });
    const share = page.getByRole('button', { name: 'Share memories' });
    assert.ok(await share.isDisabled());
    await page.fill('#sender-name', '   ');
    assert.ok(await share.isDisabled());
    await page.fill('#sender-name', senderName);
    await page.fill('#guest-note', '💛'.repeat(201));
    assert.ok(await share.isDisabled());
    await page.fill('#guest-note', message);
    controls.paused = true;
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await page.getByText(/Paused for now/).waitFor();
    assert.ok(await share.isDisabled());
    controls.paused = false;
    await page.getByText('Retry').click();
    await page.getByText(/Paused for now/).waitFor({ state: 'hidden' });
    assert.equal(await page.inputValue('#guest-note'), message);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await share.click();
    await page.getByText(/invitation is invalid/).waitFor();
    assert.equal(posted, false);
    assert.equal(await page.evaluate(() => sessionStorage.getItem('wedding-invite')), null);
    rejectBatch = false;
    await page.goto(invitation);
    await page.getByRole('button', { name: 'Share memories' }).click();
    await page
      .getByText(/Thank you for sharing/)
      .waitFor()
      .catch(async (error) => {
        console.error(await page.locator('body').innerText());
        throw error;
      });
    assert.ok(posted);
    assert.equal(submitted.senderName, senderName);
    assert.equal(submitted.message, message);
    assert.equal(await page.locator('a[href="/admin"]').count(), 0);
    await page.goto(origin + '/admin?code=untrusted&state=unknown');
    await page.getByText(/LOGIN-STATE/).waitFor();
    assert.equal(exchanges, 0);
    assert.equal(page.url(), origin + '/admin');
    assert.equal(await page.locator('input[type=password]').count(), 0);
    rejectIdentity = true;
    await page.getByText('Sign in securely', { exact: true }).click();
    await page.getByText(/ADMIN-CLAIMS/).waitFor();
    assert.doesNotMatch(
      await page.locator('body').innerText(),
      /private-fixture-error|access-fixture|refresh-fixture/
    );
    rejectIdentity = false;
    const expectGallery = async () => {
      await page.getByText('rehearsal.jpg').waitFor();
      assert.equal(page.url(), origin + '/admin');
      const storage = await page.evaluate(() => JSON.stringify([sessionStorage, localStorage]));
      assert.doesNotMatch(storage, /access-fixture|refresh-fixture|code_verifier|id_token|admin@example/);
    };
    const login = async () => {
      await page.getByText('Sign in securely', { exact: true }).click();
      await expectGallery();
    };
    const hint = () => page.evaluate(() => sessionStorage.getItem('album.admin.resume'));
    assert.equal(await hint(), null);
    await login();
    const beforeRefresh = await hint();
    assert.ok(beforeRefresh);
    await page.reload();
    await expectGallery();
    assert.equal(silentAttempts, 1);
    assert.equal(accountChecks, 2);
    assert.equal(await hint(), beforeRefresh);

    // A different managed-login account must never replace the original organizer on refresh.
    account = 'other-organizer';
    await page.reload();
    await page.getByText(/previous session is no longer available/).waitFor();
    assert.equal(await hint(), null);
    assert.equal(accountChecks, 2);
    account = 'organizer';
    await login();
    cookieActive = false;
    await page.reload();
    await page.getByText(/LOGIN-EXPIRED/).waitFor();
    assert.equal(await hint(), null);
    await page.reload();
    await page.getByText('Sign in securely', { exact: true }).waitFor();
    assert.equal(silentAttempts, 3);

    await login();
    await page.clock.install();
    await page.clock.fastForward(855000);
    await page.getByText('Refresh', { exact: true }).click();
    await page.getByText('rehearsal.jpg').waitFor();
    assert.equal(refreshes, 1);
    await page.getByText('Settings', { exact: true }).click();
    await page.getByText('Album settings').waitFor();
    await page.getByLabel('Welcome message').fill('Unsaved draft');
    revision++;
    const requestsBefore = settingsReads;
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { value: true, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.clock.fastForward(60001);
    assert.equal(settingsReads, requestsBefore);
    await page.evaluate(() => {
      delete document.hidden;
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.getByText(/Settings changed elsewhere/).waitFor();
    assert.equal(await page.getByLabel('Welcome message').inputValue(), 'Unsaved draft');
    await page.getByText('Reload settings').click();
    await page.getByLabel('Opening time').fill('2099-02-01T12:00');
    await page.getByText('Opening must come before closing.').waitFor();
    assert.ok(await page.getByText('Save changes').isDisabled());
    await page.getByText('Cancel', { exact: true }).click();
    await page.getByLabel('Welcome message').fill('أهلاً وسهلاً 💛');
    await page.getByLabel('Photos only').check();
    await page.getByLabel('Photo limit (MB)').fill('12');
    await page.getByText('Save changes').click();
    await page.getByText('Settings saved.').waitFor();
    assert.equal(controls.maxImageBytes, 12000000);
    assert.equal(controls.photosOnly, true);
    assert.equal(
      await page
        .getByLabel('Closing deadline')
        .inputValue()
        .then((x) => x.slice(0, 16)),
      '2099-01-01T01:00'
    );
    assert.equal(controls.messages.welcome, 'أهلاً وسهلاً 💛');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    page.once('dialog', (dialog) => dialog.accept());
    await page.getByText('Pause uploads').click();
    await page.getByText('Resume uploads').click();
    await page.getByText('Pause uploads').waitFor();
    await page.getByText('+24 hours').click();
    await page.getByText(/2099-01-02/).waitFor();
    assert.equal(controls.paused, false);
    await page.getByLabel('Photos only').uncheck();
    await page.getByText('Save changes').click();
    await page.getByText('Settings saved.').waitFor();
    await page.getByText('Gallery', { exact: true }).click();
    await page.selectOption('select', 'wedding');
    await page.getByText('wedding.jpg').waitFor();
    await page.getByText(senderName).waitFor();
    assert.equal(await page.locator('blockquote').textContent(), message);
    const download = page.waitForEvent('download');
    await page.getByText('Download original').click();
    assert.equal((await download).suggestedFilename(), 'fixture.jpg');
    await page.getByText('Next', { exact: true }).click();
    await page.getByText('wedding.mov').waitFor();
    await page.getByText('Unknown sender').waitFor();
    assert.equal(await page.locator('blockquote').count(), 0);
    await page.getByRole('button', { name: 'Videos', exact: true }).click();
    await page.getByText('Page 1').waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.clock.fastForward(1801000);
    await page.getByText('Sign in securely', { exact: true }).waitFor();
    assert.equal(revocations, 1);
    assert.equal(await hint(), null);
    await login();
    mismatch = true;
    await page.getByText('Invitation', { exact: true }).click();
    await page.getByText(/saved QR code does not match/).waitFor();
    assert.equal(await page.locator('.qr-panel svg').count(), 0);
    mismatch = false;
    await page.getByText('Retry').click();
    await page.locator('.qr-panel svg').waitFor();
    const decoded = await decodeExport(page, 'png');
    assert.equal(decoded, invitation);
    assert.equal(await decodeExport(page, 'svg'), invitation);
    await page.getByText('Gallery', { exact: true }).click();
    await page.getByText('Sign out').click();
    await page.getByText('Sign in securely', { exact: true }).waitFor();
    assert.equal(revocations, 2);
    assert.equal(await hint(), null);
    await page.reload();
    await page.getByText('Sign in securely', { exact: true }).waitFor();
    assert.equal(silentAttempts, 3);
    posted = false;
    await page.goto(decoded);
    await page.getByText(/Videos up to/).waitFor();
    await page
      .locator('input[type=file]')
      .setInputFiles({ name: 'video.mp4', mimeType: 'video/mp4', buffer: original });
    await page.fill('#sender-name', senderName);
    await page.getByRole('button', { name: 'Share memories' }).click();
    await page.getByText(/Thank you for sharing/).waitFor();
    assert.ok(posted);
    assert.equal(submitted.message, '');
    console.log(device, 'emulation passed');
  } finally {
    await browser.close();
  }
}

server.close();
