import { createServer } from 'node:http';
import assert from 'node:assert/strict';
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
for (const [engine, device] of [[webkit, 'iPhone 13'], [chromium, 'Pixel 5']]) {
  const browser = await engine.launch(engine === chromium ? { args: ['--disable-gpu', '--in-process-gpu'] } : {});
  try {
    const page = await browser.newPage(devices[device]);
    page.setDefaultTimeout(20000);
    await page.route('https://**/*', route => route.abort());
    let posted = false;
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
        if (path.endsWith('/stats')) return reply({json:{image:1, video:1, bytes:100}});
        if (path.endsWith('/download')) return reply({json:{url:origin+'/original'}});
        const video = url.searchParams.get('type') === 'video' || url.searchParams.get('cursor');
        return reply({json:{items:[{id:'fixture', kind:video?'video':'image',
          name:url.searchParams.get('event') + (video?'.mov':'.jpg'), bytes:100, modified:'2026-12-13'}],
          next:video?null:'more'}});
      }
      if (path === '/original') {
        assert.equal(request.headers.authorization, undefined);
        response.setHeader('Content-Disposition','attachment; filename="fixture.jpg"');
        return reply({body:original,contentType:'application/octet-stream'});
      }
      if (path === '/api/config') return reply({json:{
        maxImageBytes:25000000, maxVideoBytes:500000000, maxBatchSize:5,
        maxConcurrentUploads:2, presignTtlSeconds:900, uploadsOpen:true,
        uploadDeadline:'2099-01-01T00:00:00Z', acceptedContentTypes:['video/mp4'],
      }});
      if (path === '/api/uploads') {
        const [file] = JSON.parse(body.toString()).files;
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
    await page.goto(origin + '/#invite=' + token);
    await page.getByText(/Videos up to/).waitFor();
    assert.equal(page.url(), origin + '/');
    await page.reload();
    await page.getByText(/Videos up to/).waitFor();
    await page.locator('input[type=file]').setInputFiles({name:'video.mp4',mimeType:'video/mp4',buffer:original});
    await page.getByRole('button', {name:'Share memories'}).click();
    await page.getByText(/Thank you for sharing/).waitFor().catch(async error => {
      console.error(await page.locator('body').innerText());
      throw error;
    });
    assert.ok(posted);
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
    await page.selectOption('select', 'wedding');
    await page.getByText('wedding.jpg').waitFor();
    const download = page.waitForEvent('download');
    await page.getByText('Download original').click();
    assert.equal((await download).suggestedFilename(), 'fixture.jpg');
    await page.getByText('Next', {exact:true}).click();
    await page.getByText('wedding.mov').waitFor();
    await page.getByRole('button', {name:'Videos', exact:true}).click();
    await page.getByText('Page 1').waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.clock.fastForward(1801000);
    await page.getByText('Open album').waitFor();
    await login('a'.repeat(43));
    await page.getByText('Sign out').click();
    await page.getByText('Open album').waitFor();
    console.log(device, 'emulation passed');
  } finally {
    await browser.close();
  }
}

server.close();
