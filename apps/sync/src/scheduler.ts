type Work = {
  run: () => Promise<unknown>;
  resolve: (value: any) => void;
  reject: (error: unknown) => void;
};
// Each board submits at most one outstanding batch; FIFO grants then rotate across boards.
export class WorkScheduler {
  private active = 0;
  private pending: Work[] = [];
  constructor(readonly concurrency: number) {
    if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 64)
      throw new Error('Worker concurrency must be between 1 and 64');
  }
  run<T>(run: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      this.pending.push({ run, resolve, reject });
      this.dispatch();
    });
  }
  private dispatch() {
    while (this.active < this.concurrency && this.pending.length) {
      const work = this.pending.shift()!;
      this.active++;
      void work
        .run()
        .then(work.resolve, work.reject)
        .finally(() => {
          this.active--;
          this.dispatch();
        });
    }
  }
}
