// Shared memory between the page and a running program.
// ctl[0] = input ready, ctl[1] = input length (-1 means end of input), ctl[2] = messages not yet shown
export const DATA_BYTES = 65536;

export function workerSide(getShared) {
  const enc = new TextDecoder();
  const post = (type, extra) => self.postMessage({ type, ...extra });
  return {
    post,
    write(stream, text) {
      const s = getShared();
      if (s) {
        // Let the page catch up, so a runaway print loop can't freeze the Stop button.
        while (Atomics.load(s.ctl, 2) > 100) Atomics.wait(s.ctl, 2, Atomics.load(s.ctl, 2), 50);
        Atomics.add(s.ctl, 2, 1);
      }
      post('out', { stream, text });
    },
    readLine() {
      const s = getShared();
      if (!s) throw new Error('Input is not available yet. Reload the page once and try again.');
      Atomics.store(s.ctl, 0, 0);
      post('ask');
      Atomics.wait(s.ctl, 0, 0);
      const n = s.ctl[1];
      return n < 0 ? null : enc.decode(s.data.slice(0, n));
    },
  };
}
