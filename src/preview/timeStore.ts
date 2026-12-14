// Tiny external store for the playhead so only the timeline/clock re-render
// on every animation frame.
export class TimeStore {
  private t = 0;
  private listeners = new Set<() => void>();
  get = () => this.t;
  set = (t: number) => {
    if (t === this.t) return;
    this.t = t;
    this.listeners.forEach((l) => l());
  };
  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  };
}
