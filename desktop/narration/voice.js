/**
 * The read-aloud voice, main-process side: owns the voice pack on disk and the
 * worker process that turns text into audio.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { utilityProcess } = require('electron');
const { VOICE_FILES, VOICE_PACK_BYTES, VOICE_PACK_URL } = require('./core');

function createVoice({ directory, fetch, onProgress }) {
  let worker = null;
  let nextId = 0;
  let download = null;
  const pending = new Map();

  const target = (file) => path.join(directory, ...file.path.split('/'));
  // Files are only renamed into place once verified, so size is enough here.
  const has = (file) => {
    try {
      return fs.statSync(target(file)).size === file.bytes;
    } catch {
      return false;
    }
  };

  function status() {
    return { ready: VOICE_FILES.every(has), downloading: Boolean(download), bytes: VOICE_PACK_BYTES };
  }

  async function fetchFile(file, signal, onBytes) {
    const destination = target(file);
    const partial = `${destination}.part`;
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    const response = await fetch(VOICE_PACK_URL + file.path, { signal });
    if (!response.ok || !response.body) throw new Error(`Download failed (HTTP ${response.status})`);
    const hash = crypto.createHash('sha256');
    const handle = await fs.promises.open(partial, 'w');
    try {
      const reader = response.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        signal.throwIfAborted();
        hash.update(value);
        await handle.write(value);
        onBytes(value.length);
      }
    } finally {
      await handle.close();
    }
    if (hash.digest('hex') !== file.sha256) {
      fs.rmSync(partial, { force: true });
      throw new Error('The voice download was damaged. Please try again.');
    }
    fs.renameSync(partial, destination);
  }

  /** Finished files are kept, so a cancelled download picks up where it was. */
  async function run(signal) {
    let received = 0;
    let reported = 0;
    const report = (bytes) => {
      received += bytes;
      if (received - reported < VOICE_PACK_BYTES / 200 && received < VOICE_PACK_BYTES) return;
      reported = received;
      onProgress(received / VOICE_PACK_BYTES);
    };
    for (const file of VOICE_FILES) {
      if (has(file)) report(file.bytes);
      else await fetchFile(file, signal, report);
    }
  }

  function startDownload() {
    if (!download) {
      const controller = new AbortController();
      const promise = run(controller.signal)
        .then(() => ({ ok: true }))
        .catch((error) =>
          controller.signal.aborted
            ? { ok: false, canceled: true }
            : { ok: false, error: String(error.message ?? error) }
        )
        .finally(() => {
          download = null;
        });
      download = { controller, promise };
    }
    return download.promise;
  }

  async function cancel() {
    const current = download;
    current?.controller.abort();
    await current?.promise;
    return status();
  }

  function release() {
    worker?.kill();
    worker = null;
  }

  async function remove() {
    await cancel();
    if (worker) {
      // Windows cannot delete the model while the worker has it open.
      const gone = new Promise((resolve) => worker.once('exit', resolve));
      release();
      await gone;
    }
    fs.rmSync(directory, { recursive: true, force: true });
    return status();
  }

  function getWorker() {
    if (worker) return worker;
    const child = utilityProcess.fork(path.join(__dirname, 'worker.js'), [directory], {
      serviceName: 'Shelf voice',
    });
    child.on('message', ({ id, result, error }) => {
      const entry = pending.get(id);
      pending.delete(id);
      if (error) entry?.resolve({ ok: false, error });
      else entry?.resolve({ ok: true, ...result });
    });
    child.on('exit', () => {
      if (worker === child) worker = null;
      for (const [id, entry] of pending) {
        if (entry.child !== child) continue;
        pending.delete(id);
        entry.resolve({ ok: false, error: 'The voice stopped unexpectedly. Press play to try again.' });
      }
    });
    worker = child;
    return child;
  }

  function speak(request) {
    if (!status().ready) return { ok: false, error: 'Download the voice first.' };
    return new Promise((resolve) => {
      const child = getWorker();
      nextId += 1;
      pending.set(nextId, { resolve, child });
      child.postMessage({ id: nextId, request });
    });
  }

  return { status, download: startDownload, cancel, remove, speak, release };
}

module.exports = { createVoice };
