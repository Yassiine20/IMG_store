import type { Controls, EventStatus } from '../../shared/schedule';

export type Settings = Controls & {
  status: EventStatus;
  serverTime: string;
  clockOffset: number;
  maxBatchSize: number;
  maxConcurrentUploads: number;
  presignTtlSeconds: number;
  uploadsOpen: boolean;
  acceptedContentTypes: string[];
};

export type Guest = { senderName: string; message: string };
export type SelectedFile = { id: string; file: File; previewUrl?: string };
export type Progress = {
  state: 'Preparing' | 'Ready' | 'Uploading' | 'Retrying' | 'Uploaded' | 'Failed';
  percent?: number;
  message?: string;
};
export type Form = { url: string; fields: Record<string, string>; expiresAt: string };
export type Result = { index: number; uploadId: string } & (
  { status: 'authorized'; upload: Form } | { status: 'rejected'; error: { message: string; code: string } }
);
export type Prepared = SelectedFile & { checksumSha256: string };
