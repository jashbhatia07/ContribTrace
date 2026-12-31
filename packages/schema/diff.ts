// Line-level longest common subsequence with a bounded fallback for large pastes.
export function diff(before = "", after = "") {
  const lines = (s: string) => (s ? s.replace(/\r\n/g, "\n").split("\n") : []);
  const a = lines(before),
    b = lines(after);
  const rows: { kind: "+" | "-" | " "; text: string }[] = [];
  let i = 0,
    j = 0,
    n = a.length,
    m = b.length;
  while (i < n && j < m && a[i] === b[j]) {
    rows.push({ kind: " ", text: a[i++] });
    j++;
  }
  while (n > i && m > j && a[n - 1] === b[m - 1]) {
    n--;
    m--;
  }
  const w = m - j + 1,
    start = i,
    col = j;
  if (w * (n - i + 1) <= 2000000) {
    const lcs = new Uint32Array(w * (n - i + 1));
    for (let x = n - 1; x >= i; x--)
      for (let y = m - 1; y >= j; y--) {
        const k = (x - start) * w + y - col;
        lcs[k] = a[x] === b[y] ? lcs[k + w + 1] + 1 : Math.max(lcs[k + 1], lcs[k + w]);
      }
    while (i < n && j < m) {
      const k = (i - start) * w + j - col;
      if (a[i] === b[j]) {
        rows.push({ kind: " ", text: a[i++] });
        j++;
      } else if (lcs[k + w] >= lcs[k + 1]) rows.push({ kind: "-", text: a[i++] });
      else rows.push({ kind: "+", text: b[j++] });
    }
  }
  while (i < n) rows.push({ kind: "-", text: a[i++] });
  while (j < m) rows.push({ kind: "+", text: b[j++] });
  while (n < a.length) rows.push({ kind: " ", text: a[n++] });
  return {
    rows,
    diffStats: {
      linesAdded: rows.filter((r) => r.kind === "+").length,
      linesRemoved: rows.filter((r) => r.kind === "-").length,
    },
  };
}
