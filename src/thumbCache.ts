// Compressed preview bytes only. Object URLs are owned by the mounted thumbnail.
export class PreviewCache {
  entries = new Map<string, Blob>();
  bytes = 0;
  constructor(
    readonly budget = 12 * 1024 * 1024,
    readonly limit = 96,
  ) {}
  get(key: string) {
    const hit = this.entries.get(key);
    if (hit) {
      this.entries.delete(key);
      this.entries.set(key, hit);
    }
    return hit;
  }
  remove(key: string) {
    const value = this.entries.get(key);
    if (value) this.bytes -= value.size;
    this.entries.delete(key);
  }
  put(key: string, value: Blob) {
    if (value.size > this.budget || this.limit < 1) return;
    const old = this.entries.get(key);
    if (old) {
      this.bytes -= old.size;
      this.entries.delete(key);
    }
    this.entries.set(key, value);
    this.bytes += value.size;
    while (this.bytes > this.budget || this.entries.size > this.limit) {
      const first = this.entries.keys().next().value!;
      this.bytes -= this.entries.get(first)!.size;
      this.entries.delete(first);
    }
  }
}
