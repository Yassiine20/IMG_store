import { createServer } from 'node:http';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import jsQR from 'jsqr';
import { createHash } from 'node:crypto';
import { build } from 'vite';
import { chromium, webkit, devices } from 'playwright';

// Serve real worker assets on loopback, with a local mock signer and storage target.
const server = createServer();
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
server.unref();
const origin = 'http://127.0.0.1:' + server.address().port;
const bundle = await build({
  root: 'web', build: { write: false },
  define: { 'import.meta.env.VITE_API_BASE_URL': JSON.stringify(origin + '/api') },
});
const files = new Map(bundle.output.map(asset => ['/' + asset.fileName, asset.code ?? asset.source]));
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
  const pixels = await page.evaluate(async src => {
    const img = new Image();
    img.src = src;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 400;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, 400, 400);
    return Array.from(ctx.getImageData(0, 0, 400, 400).data);
  }, 'data:image/' + (format === 'svg' ? 'svg+xml' : 'png') + ';base64,' + base64);
  return jsQR(new Uint8ClampedArray(pixels), 400, 400)?.data;
}
for (const [engine, device] of [[webkit, 'iPhone 13'], [chromium, 'Pixel 5']]) {
  const browser = await engine.launch(engine === chromium ? { args: ['--disable-gpu', '--in-process-gpu'] } : {});
  try {
    const page = await browser.newPage(devices[device]);
    page.setDefaultTimeout(20000);
    await page.route('https://**/*', route => route.abort());
    const senderName = 'إيـا';
    const message = 'Félicitations 💛\nمبروك';
    let submitted;
    let posted = false;
    let checks = 0;
    let closed = false;
    const defaults = { opensAt:null, paused:false, countdown:true, photosOnly:false,
      maxImageBytes:25000000, maxVideoBytes:500000000,
      messages:{ welcome:'Welcome', scheduled:'Soon', closed:'The wedding collection is closed.',
        paused:'Paused for now', thanks:'Thanks' } };
    let controls = { ...defaults, uploadDeadline:'2099-01-01T00:00:00Z' };
    let revision = 0;
    let rejectBatch = false;
    page.on('pageerror', error => console.error(error.message));
    server.removeAllListeners('request');
    server.on('request', async (request, response) => {
      const url = new URL(request.url, origin);
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      const body = Buffer.concat(chunks);
      function reply({json, status = 200, body, contentType}) {
        response.writeHead(status, {'Content-Type': contentType || 'application/json'});
        response.end(json ? JSON.stringify(json) : body);
      }
      const path = ['/', '/admin'].includes(url.pathname) ? '/index.html' : url.pathname;
      if (path.startsWith('/api/admin/')) {
        if (request.headers.authorization !== 'Bearer ' + 'a'.repeat(43)) return reply({status:401});
        if (path.endsWith('/me')) return reply({json:{alias:'organizer'}});
        if (path.endsWith('/invitation')) return reply({json:{event:'rehearsal',url:invitation}});
        if (path.endsWith('/settings')) {
          if (request.method === 'POST') {
            const data = JSON.parse(body.toString());
            assert.equal(data.revision, revision++);
            assert.equal(data.event, 'rehearsal');
            controls = data.values;
          }
          return reply({json:{event:'rehearsal', defaults, values:controls, revision, serverTime:new Date().toISOString()}});
        }
        if (path.endsWith('/stats')) return reply({json:url.searchParams.has('count') ?
          {notes:1,next:null} : {image:1, video:1, bytes:100, latest:'2026-12-13T12:00:00Z'}});
        if (path.endsWith('/download')) return reply({json:{url:origin+'/original'}});
        const video = url.searchParams.get('type') === 'video' || url.searchParams.get('cursor');
        return reply({json:{items:[{id:'fixture', kind:video?'video':'image',
          ...(video ? {} : { senderName: submitted.senderName, message: submitted.message }),
          name:url.searchParams.get('event') + (video?'.mov':'.jpg'), bytes:100, modified:'2026-12-13'}],
          next:video?null:'more'}});
      }
      if (path === '/original') {
        assert.equal(request.headers.authorization, undefined);
        response.setHeader('Content-Disposition','attachment; filename="fixture.jpg"');
        return reply({body:original,contentType:'application/octet-stream'});
      }
      if (path === '/api/invite/verify') {
        assert.equal(request.method, 'POST');
        checks++;
        if (request.headers.authorization !== 'Bearer ' + token) return reply({status:401});
        if (closed || controls.paused) return reply({status:410});
        return reply({json:{verified:true,event:'rehearsal',uploadDeadline:'2099-01-01T00:00:00Z'}});
      }
      if (path === '/api/config') return reply({json:{
        ...controls, maxBatchSize:5, serverTime:new Date().toISOString(),
        status:closed?'closed':controls.paused?'paused':'open',
        maxConcurrentUploads:2, presignTtlSeconds:900, uploadsOpen:!closed && !controls.paused,
        acceptedContentTypes:controls.photosOnly?['image/jpeg']:['video/mp4'],
      }});
      if (path === '/api/uploads') {
        if (rejectBatch) return reply({status:401});
        submitted = JSON.parse(body.toString());
        const [file] = submitted.files;
        assert.equal(request.headers.authorization, 'Bearer ' + token);
        assert.equal(file.checksumSha256, checksum);
        return reply({json:{results:[{index:0, uploadId:file.uploadId, status:'authorized',
          upload:{url:origin + '/upload',fields:{key:'test'},expiresAt:'2099-01-01T00:00:00Z'}}]}});
      }
      if (path === '/upload') {
        assert.equal(request.headers.authorization, undefined);
        assert.match(request.headers['content-type'], /^multipart\/form-data/);
        assert.ok(body.includes(original));
        posted = true;
        return reply({status:204});
      }
      if (!files.has(path)) return reply({status:404});
      const contentType = path.endsWith('.js') ? 'text/javascript' : path.endsWith('.css') ? 'text/css' : 'text/html';
      return reply({body:files.get(path), contentType});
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
    rejectBatch = true;
    await page.locator('input[type=file]').setInputFiles({name:'video.mp4',mimeType:'video/mp4',buffer:original});
    const share = page.getByRole('button', {name:'Share memories'});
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
    await page.getByText(/Paused for now/).waitFor({state:'hidden'});
    assert.equal(await page.inputValue('#guest-note'), message);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await share.click();
    await page.getByText(/invitation is invalid/).waitFor();
    assert.equal(posted, false);
    assert.equal(await page.evaluate(() => sessionStorage.getItem('wedding-invite')), null);
    rejectBatch = false;
    await page.goto(invitation);
    await page.getByRole('button', {name:'Share memories'}).click();
    await page.getByText(/Thank you for sharing/).waitFor().catch(async error => {
      console.error(await page.locator('body').innerText());
      throw error;
    });
    assert.ok(posted);
    assert.equal(submitted.senderName, senderName);
    assert.equal(submitted.message, message);
    await page.goto(origin + '/admin');
    await page.clock.install();
    const login = async key => {
      await page.fill('input[type=password]', key);
      await page.getByText('Open album').click();
    };
    await login(token);
    await page.getByText('Check your organizer key.').waitFor();
    await login('a'.repeat(43));
    await page.getByText('rehearsal.jpg').waitFor();
    await page.getByText('Settings', {exact:true}).click();
    await page.getByText('Album settings').waitFor();
    await page.getByLabel('Opening time').fill('2099-02-01T12:00');
    await page.getByText('Opening must come before closing.').waitFor();
    assert.ok(await page.getByText('Save changes').isDisabled());
    await page.getByText('Cancel', {exact:true}).click();
    await page.getByLabel('Welcome message').fill('أهلاً وسهلاً 💛');
    await page.getByLabel('Photos only').check();
    await page.getByLabel('Photo limit (MB)').fill('12');
    await page.getByText('Save changes').click();
    await page.getByText('Settings saved.').waitFor();
    assert.equal(controls.maxImageBytes, 12000000);
    assert.equal(controls.photosOnly, true);
    assert.equal(await page.getByLabel('Closing deadline').inputValue().then(x => x.slice(0,16)), '2099-01-01T01:00');
    assert.equal(controls.messages.welcome, 'أهلاً وسهلاً 💛');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    page.once('dialog', dialog => dialog.accept());
    await page.getByText('Pause uploads').click();
    await page.getByText('Resume uploads').click();
    await page.getByText('Pause uploads').waitFor();
    await page.getByText('+24 hours').click();
    await page.getByText(/2099-01-02/).waitFor();
    assert.equal(controls.paused, false);
    await page.getByLabel('Photos only').uncheck();
    await page.getByText('Save changes').click();
    await page.getByText('Settings saved.').waitFor();
    await page.getByText('Gallery', {exact:true}).click();
    await page.selectOption('select', 'wedding');
    await page.getByText('wedding.jpg').waitFor();
    await page.getByText(senderName).waitFor();
    assert.equal(await page.locator('blockquote').textContent(), message);
    const download = page.waitForEvent('download');
    await page.getByText('Download original').click();
    assert.equal((await download).suggestedFilename(), 'fixture.jpg');
    await page.getByText('Next', {exact:true}).click();
    await page.getByText('wedding.mov').waitFor();
    await page.getByText('Unknown sender').waitFor();
    assert.equal(await page.locator('blockquote').count(), 0);
    await page.getByRole('button', {name:'Videos', exact:true}).click();
    await page.getByText('Page 1').waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.clock.fastForward(1801000);
    await page.getByText('Open album').waitFor();
    await login('a'.repeat(43));
    await page.getByText('Invitation', {exact:true}).click();
    await page.locator('.qr-panel svg').waitFor();
    const decoded = await decodeExport(page, 'png');
    assert.equal(decoded, invitation);
    assert.equal(await decodeExport(page, 'svg'), invitation);
    await page.getByText('Gallery', {exact:true}).click();
    await page.getByText('Sign out').click();
    await page.getByText('Open album').waitFor();
    posted = false;
    await page.goto(decoded);
    await page.getByText(/Videos up to/).waitFor();
    await page.locator('input[type=file]').setInputFiles({name:'video.mp4',mimeType:'video/mp4',buffer:original});
    await page.fill('#sender-name', senderName);
    await page.getByRole('button', {name:'Share memories'}).click();
    await page.getByText(/Thank you for sharing/).waitFor();
    assert.ok(posted);
    assert.equal(submitted.message, '');
    console.log(device, 'emulation passed');
  } finally {
    await browser.close();
  }
}

server.close();
