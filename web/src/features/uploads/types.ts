export type Settings = {
  maxImageBytes: number;
  maxVideoBytes: number;
  maxBatchSize: number;
  maxConcurrentUploads: number;
  presignTtlSeconds: number;
  uploadDeadline: string;
  uploadsOpen: boolean;
  acceptedContentTypes: string[];
};

export type Guest = { senderName: string; message: string };
export type Item = { id: string; file: File; previewUrl?: string };
export type Progress = {
  state: 'Preparing' | 'Ready' | 'Uploading' | 'Retrying' | 'Uploaded' | 'Failed';
  percent?: number;
  message?: string;
};
export type Form = { url: string; fields: Record<string, string>; expiresAt: string };
export type Result = { index: number; uploadId: string } & (
  | { status: 'authorized'; upload: Form }
  | { status: 'rejected'; error: { message: string; code: string } }
);
export type Prepared = Item & { checksumSha256: string };
