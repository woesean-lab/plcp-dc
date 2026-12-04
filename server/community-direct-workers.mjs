import { directJoinConcurrency } from "../shared/community-direct-concurrency.mjs";

// A finished Directly job immediately frees a thread. Live limit changes
// affect new work without interrupting accepted tasks. There is no join delay.
export async function runCommunityDirectWorkers({ count, run, control,
  sleep = ms => new Promise(resolve => setTimeout(resolve, ms)) }) {
  const tasks = new Set();
  let next = 0, stopped = false, failure;
  try {
    while (next < count && !stopped) {
      const current = await control(next);
      if (!current.active) { stopped = true; break; }
      const limit = directJoinConcurrency(current.concurrency);
      while (next < count && tasks.size < limit) {
        const index = next++;
        const task = Promise.resolve().then(() => run(index)).then(result => {
          if (!result) stopped = true;
        }, error => { failure ||= error; stopped = true; }).finally(() => {
          tasks.delete(task);
        });
        tasks.add(task);
      }
      if (next >= count || stopped) break;
      await Promise.race([...tasks, sleep(1000)]);
    }
  } finally {
    // Accepted/in-flight work settles before the order can become terminal.
    await Promise.allSettled([...tasks]);
  }
  if (failure) throw failure;
  return !stopped && next === count;
}
