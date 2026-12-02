import { CreateBucketCommand, GetObjectCommand, HeadBucketCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { config } from './config';

const make = (endpoint: string) => new S3Client({
  region: config.S3_REGION, endpoint, forcePathStyle: true,
  credentials: { accessKeyId: config.S3_ACCESS_KEY, secretAccessKey: config.S3_SECRET_KEY },
});
const s3 = make(config.S3_ENDPOINT);
const signer = make(config.S3_PUBLIC_ENDPOINT || config.S3_ENDPOINT); // presigning is offline; host must be reachable by the browser

export async function ensureBucket() {
  try { await s3.send(new HeadBucketCommand({ Bucket: config.S3_BUCKET })); }
  catch { await s3.send(new CreateBucketCommand({ Bucket: config.S3_BUCKET })); }
}
export const putObject = (key: string, body: Buffer, contentType: string) =>
  s3.send(new PutObjectCommand({ Bucket: config.S3_BUCKET, Key: key, Body: body, ContentType: contentType }));
export async function getObjectBytes(key: string): Promise<Buffer> {
  const r = await s3.send(new GetObjectCommand({ Bucket: config.S3_BUCKET, Key: key }));
  return Buffer.from(await r.Body!.transformToByteArray());
}
export const presignGet = (key: string, expiresIn = 3600) => getSignedUrl(signer, new GetObjectCommand({ Bucket: config.S3_BUCKET, Key: key }), { expiresIn });

/** For server-side consumers (the Remotion browser) that reach storage via the internal endpoint. */
export const presignGetInternal = (key: string, expiresIn = 7200) => getSignedUrl(s3, new GetObjectCommand({ Bucket: config.S3_BUCKET, Key: key }), { expiresIn });
