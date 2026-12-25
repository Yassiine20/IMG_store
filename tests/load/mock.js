import { digest } from './workload.js';

// Offline smoke only. Never forward a request to an external host.
export function mockService(api, bucket) {
  const url = 'https://' + bucket + '.s3.eu-west-3.amazonaws.com/';
  const uploadDeadline = new Date(Date.now() + 3600000).toISOString();
  return async (endpoint, { body }) => {
    await new Promise((resolve) => setTimeout(resolve, 75));
    if (endpoint === url) {
      const file = body.get('file');
      const ok =
        file.size > 0 &&
        digest(Buffer.from(await file.arrayBuffer()), 'base64') === body.get('x-amz-checksum-sha256');
      return new Response(null, { status: ok ? 204 : 400 });
    }
    if (endpoint === api + '/config')
      return Response.json({
        uploadDeadline,
        serverTime: new Date().toISOString(),
        uploadsOpen: true,
        maxImageBytes: 25000000,
        maxVideoBytes: 500000000,
        maxBatchSize: 5,
        maxConcurrentUploads: 2,
        presignTtlSeconds: 900,
        acceptedContentTypes: ['image/jpeg', 'video/mp4'],
      });
    if (endpoint === api + '/invite/verify')
      return Response.json({ verified: true, event: 'testing', uploadDeadline });
    if (endpoint !== api + '/uploads') throw Error('Unexpected mock route');
    return Response.json({
      results: JSON.parse(body).files.map(({ uploadId, checksumSha256, filename }, index) => ({
        uploadId,
        index,
        status: 'authorized',
        upload: {
          url,
          expiresAt: uploadDeadline,
          fields: {
            key:
              'originals/testing/' +
              digest(uploadId + ':' + checksumSha256) +
              '.' +
              filename.split('.').pop(),
            'x-amz-checksum-sha256': checksumSha256,
          },
        },
      })),
    });
  };
}
