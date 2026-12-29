// A fixed seed colour bounds the fill. A smooth gradient cannot leak across the image.
export function connected(
  rgba: Uint8ClampedArray,
  w: number,
  h: number,
  x: number,
  y: number,
  tolerance: number,
) {
  const n = w * h,
    start = Math.floor(y) * w + Math.floor(x);
  if (
    !Number.isInteger(n) ||
    n > 1048576 ||
    rgba.length !== n * 4 ||
    x < 0 ||
    y < 0 ||
    x >= w ||
    y >= h
  )
    throw Error("请点在画面内");
  const marked = new Uint8Array(n),
    todo = new Uint32Array(n);
  let end = 1;
  marked[start] = 1;
  todo[0] = start;
  function add(i: number) {
    if (marked[i]) return;
    for (let c = 0; c < 4; c++)
      if (Math.abs(rgba[i * 4 + c] - rgba[start * 4 + c]) > tolerance) {
        marked[i] = 2;
        return;
      }
    marked[i] = 1;
    todo[end++] = i;
  }
  for (let k = 0; k < end; k++) {
    const i = todo[k];
    if (i % w > 0) add(i - 1);
    if (i % w < w - 1) add(i + 1);
    if (i >= w) add(i - w);
    if (i < n - w) add(i + w);
  }
  const spans: number[][] = [];
  for (let i = 0; i < n; i++)
    if (marked[i] === 1) {
      const from = i;
      while (i % w < w - 1 && marked[i + 1] === 1) i++;
      spans.push([from % w, Math.floor(from / w), i - from + 1]);
      if (spans.length > 60000)
        throw Error("选区过于零散，请降低容差或改用画笔");
    }
  return spans;
}
