import type { Form, SelectedFile, Prepared, Progress, Result, Settings } from './types';
import { backoff, Failure, pause } from './api';
import { fileError } from './validation';

type Operations = {
  checksum(file: File): Promise<string>;
  authorize(batch: Prepared[]): Promise<Result[]>;
  transfer(file: File, form: Form, progress: (percent: number) => void): Promise<void>;
  update(id: string, progress: Progress): void;
};

type Job = Prepared & { attempts: number; form?: Form };

export async function runQueue(items: SelectedFile[], config: Settings, ops: Operations) {
  const pending: Job[] = [];
  const ready: Job[] = [];
  const tasks = new Set<Promise<void>>();
  let hashing = 0;
  let signing = false;
  let active = 0;
  let fatal: Failure | undefined;
  let cursor = 0;

  function launch(task: Promise<void>) {
    const running = task.finally(() => tasks.delete(running));
    tasks.add(running);
  }

  function fail(item: SelectedFile, message: string) {
    ops.update(item.id, { state: 'Failed', message });
  }

  async function prepare(item: SelectedFile) {
    hashing++;
    try {
      const problem = fileError(item.file, config);
      if (problem) return fail(item, problem);
      ops.update(item.id, { state: 'Preparing' });
      const checksumSha256 = await ops.checksum(item.file);
      pending.push({ ...item, checksumSha256, attempts: 0 });
    } catch {
      fail(item, 'Unable to read file. Select it again.');
    } finally {
      hashing--;
    }
  }

  async function sign(batch: Job[]) {
    signing = true;
    try {
      const results = await ops.authorize(batch);
      results.forEach((result, index) => {
        const job = batch[index];
        if (result.status === 'rejected') return fail(job, result.error.message);
        job.form = result.upload;
        ready.push(job);
        ops.update(job.id, { state: 'Ready' });
      });
    } catch (error) {
      if (error instanceof Failure && [401, 410].includes(error.status)) fatal = error;
      batch.forEach((job) => fail(job, 'Could not authorize. Please retry.'));
    } finally {
      signing = false;
    }
  }

  async function send(job: Job) {
    active++;
    try {
      const form = job.form!;
      if (!(Date.parse(form.expiresAt) > Date.now())) throw new Failure('Form expired.', 403);
      const progress = (percent: number) => ops.update(job.id, { state: 'Uploading', percent });
      progress(0);
      await ops.transfer(job.file, form, progress);
      ops.update(job.id, { state: 'Uploaded', percent: 100 });
    } catch (error) {
      const status = error instanceof Failure ? error.status : 0;
      if (job.attempts >= 2 || (status && status < 500 && ![403, 429, 408].includes(status))) {
        return fail(job, error instanceof Failure ? error.message : 'Please retry.');
      }
      ops.update(job.id, { state: 'Retrying' });
      const delay = backoff(job.attempts++, error instanceof Failure ? error.delay : 0);
      launch(
        pause(delay).then(() => {
          pending.push(job);
        })
      );
    } finally {
      active--;
    }
  }

  // Authorize at most one batch ahead. Retrying files release their transfer slot.
  do {
    if (!fatal) {
      while (ready.length && active < config.maxConcurrentUploads) launch(send(ready.shift()!));
      while (
        cursor < items.length &&
        hashing < config.maxConcurrentUploads &&
        pending.length + hashing < config.maxBatchSize
      )
        launch(prepare(items[cursor++]));
      if (
        !signing &&
        pending.length &&
        ready.length < config.maxConcurrentUploads &&
        (active < config.maxConcurrentUploads || pending.length >= config.maxBatchSize || !hashing)
      ) {
        launch(sign(pending.splice(0, config.maxBatchSize)));
      }
    }
    if (tasks.size) await Promise.race(tasks);
  } while (tasks.size || (!fatal && (cursor < items.length || ready.length || pending.length)));
  if (fatal) throw fatal;
}
