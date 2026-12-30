// YPaseo fork: see YPASEO.md. The line in front of the one voice of this host.

/** What waits for the voice, the most urgent first. */
export const URGENCY = { pressed: 0, slow: 1, natural: 2 } as const;
export type Urgency = (typeof URGENCY)[keyof typeof URGENCY];

export interface Job {
  urgency: Urgency;
}

/** Runs one job at a time: two texts at once would slow down the one somebody waits for. */
export function createSpeechQueue() {
  const waiting: { job: Job; start: () => Promise<void> }[] = [];
  let running = false;

  /** Of several presses the last one counts, since each stops the sound before it. */
  function takeNext() {
    let best = 0;
    for (const [index, { job }] of waiting.entries()) {
      const before = waiting[best]!.job.urgency;
      if (job.urgency < before || (job.urgency === URGENCY.pressed && before === URGENCY.pressed)) {
        best = index;
      }
    }
    return waiting.splice(best, 1)[0];
  }

  async function runAll() {
    if (running) return;
    running = true;
    for (let next = takeNext(); next; next = takeNext()) await next.start();
    running = false;
  }

  /** `job` can become more urgent while it waits. */
  return function run<T>(job: Job, work: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      waiting.push({ job, start: () => work().then(resolve, reject) });
      void runAll();
    });
  };
}
