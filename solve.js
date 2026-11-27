// Fast drop-in for makefun-diff 1.0.0.
//
// run(input) returns exactly makefun-diff 1.0.0's patch of { old, new }, as one string.
// Same rule, stated in the reference's header and followed here line for line:
// lines are cut after every "\n" (a "\r" is part of its line); a last line with no "\n"
// is a line too; two lines are equal only when the same code units, newline or its
// absence included. The common prefix is kept, then the common suffix of the lines
// left; between them Myers's greedy search from the first lines, keeping on each
// diagonal the path reaching furthest into the old text, the deletion's when a
// deletion and an insertion reach the same point, never past either text's end,
// pruning no edge diagonal, following every run of equal lines as far as it goes;
// the first path to reach both ends is the script. The patch is the header line
// "makefun-diff/1 old=N new=M hunks=H deleted=D inserted=I", then per hunk "@ os ol
// ns nl" and one line per line it covers ("=" kept, "-" deleted, "+" inserted;
// deletions before insertions in each change run; up to 3 kept lines before and
// after each run; runs at most 6 kept lines apart share a hunk; a line with no
// trailing newline is written with one and followed by a "%" line; identical texts
// are the header line alone).
//
// Speed comes from how the search touches memory, not from a different algorithm:
// the reference builds a linked list of path objects (one allocation per edit step,
// O(D^2) of them); this one keeps the furthest x per diagonal in Int32Arrays,
// stores one snapshot per edit depth for the backtrack, and compares interned line
// ids (small ints) instead of strings. No allocation happens inside the search loop.

/** The patch's first word. */
const FORMAT = 'makefun-diff/1';

/** The kept lines a hunk shows before and after each change run. */
const CONTEXT = 3;

/** A diagonal with no path yet (no valid x is ever this low). */
const NEG = -1000000000;

/** Run kinds. */
const KEEP = 0;
const DELETE = 1;
const INSERT = 2;

/** How many lines a text cut after every "\n" has (the reference's tokenize). */
function lineCount(parts) {
  return parts.length - 1 + (parts[parts.length - 1] !== '' ? 1 : 0);
}

/**
 * Intern a text's lines as small integer ids: one id per (line text, has-newline)
 * pair, so equal lines share an id and different lines never do. A fresh Map is
 * built per run() call, shared by the two texts, and dropped with it: nothing is
 * cached from one case to the next. The id packs the part's base (one per distinct
 * part string) with the newline bit, so no concatenated key string is allocated.
 */
function intern(parts, count, ids, map) {
  const last = parts.length - 1;
  for (let i = 0; i < count; i++) {
    const part = parts[i];
    let base = map.get(part);
    if (base === undefined) {
      base = map.size;
      map.set(part, base);
    }
    ids[i] = (base << 1) + (i < last ? 0 : 1);
  }
}

/**
 * The middle edit runs of a[alo..ahi) into b[blo..bhi), as [{ kind, count }] in
 * order, by the reference's search: the same d/k order, the same guards, the same
 * deletion-preferred tie-break, the same immediate return on the first path to
 * reach both ends. The forward pass keeps V snapshots (one Int32Array per d);
 * the backtrack recomputes each step's decision from V[d-1], which is the same
 * comparison the forward pass made, so it recovers the same path. The search runs
 * on subarray views of the middle ranges, so its indices are 0-based and no
 * offset arithmetic sits in the hot loop.
 */
function myersForward(A, B) {
  const n = A.length;
  const m = B.length;
  const trace = [];
  // d = 0: the path from (-1, -1) along diagonal 0, snaking as far as it can.
  let v = new Int32Array(1);
  let x = -1;
  let y = -1;
  while (x + 1 < n && y + 1 < m && A[x + 1] === B[y + 1]) {
    x++;
    y++;
  }
  v[0] = x;
  trace[0] = v;
  if (x + 1 >= n && y + 1 >= m) return { trace, dEnd: 0, kEnd: 0 };
  for (let d = 1; d <= n + m; d++) {
    const prev = trace[d - 1];
    const cur = new Int32Array(2 * d + 1);
    const off = d - 1;
    for (let k = -d; k <= d; k += 2) {
      // The deletion candidate (from diagonal k-1) and the insertion candidate
      // (from diagonal k+1), each only when the reference allows that move:
      // a deletion needs an old line left; an insertion needs the new line
      // it lands on to exist (x - k < m, where x is the insertion's old line).
      let byDel = -2;
      let byIns = -2;
      if (k > -d) {
        const xp = prev[k - 1 + off];
        if (xp !== NEG && xp + 1 < n) byDel = xp + 1;
      }
      if (k < d) {
        const xp = prev[k + 1 + off];
        if (xp !== NEG && xp - k < m) byIns = xp;
      }
      if (byDel === -2 && byIns === -2) {
        cur[k + d] = NEG;
        continue;
      }
      // The deletion when both reach the same point into the old text.
      x = byDel >= byIns ? byDel : byIns;
      y = x - k;
      while (x + 1 < n && y + 1 < m && A[x + 1] === B[y + 1]) {
        x++;
        y++;
      }
      cur[k + d] = x;
      if (x + 1 >= n && y + 1 >= m) {
        trace[d] = cur;
        return { trace, dEnd: d, kEnd: k };
      }
    }
    trace[d] = cur;
  }
  throw new Error('makefun-diff: the search ended without reaching both ends');
}

/** The backtrack: from the end point, undo one edit depth at a time. */
function myersBacktrack(trace, dEnd, kEnd, n, m) {
  const rk = [];
  const rc = [];
  const push = (kind, count) => {
    if (count <= 0) return;
    if (rk.length > 0 && rk[rk.length - 1] === kind) rc[rc.length - 1] += count;
    else {
      rk.push(kind);
      rc.push(count);
    }
  };
  let x = n - 1;
  let y = m - 1;
  let k = kEnd;
  for (let d = dEnd; d > 0; d--) {
    const prev = trace[d - 1];
    const off = d - 1;
    let byDel = -2;
    let byIns = -2;
    if (k > -d) {
      const xp = prev[k - 1 + off];
      if (xp !== NEG && xp + 1 < n) byDel = xp + 1;
    }
    if (k < d) {
      const xp = prev[k + 1 + off];
      if (xp !== NEG && xp - k < m) byIns = xp;
    }
    let xe;
    let ye;
    let del;
    if (byDel >= byIns) {
      del = true;
      xe = byDel;
      ye = xe - k;
    } else {
      del = false;
      xe = byIns;
      ye = xe - k;
    }
    push(KEEP, x - xe);
    if (del) {
      push(DELETE, 1);
      x = xe - 1;
      y = ye;
      k = k - 1;
    } else {
      push(INSERT, 1);
      x = xe;
      y = ye - 1;
      k = k + 1;
    }
  }
  push(KEEP, x + 1);
  // The runs were collected from the end; reverse them into order.
  const runs = [];
  for (let i = rk.length - 1; i >= 0; i--) runs.push({ kind: rk[i], count: rc[i] });
  return runs;
}

function myersRuns(a, alo, ahi, b, blo, bhi) {
  const A = a.subarray(alo, ahi);
  const B = b.subarray(blo, bhi);
  const { trace, dEnd, kEnd } = myersForward(A, B);
  return myersBacktrack(trace, dEnd, kEnd, A.length, B.length);
}

/** A line as the patch writes it: its op, the line, a newline, and "%" on a line of its own when it had none. */
function written(op, part, hasNL) {
  return hasNL ? `${op}${part}\n` : `${op}${part}\n%\n`;
}

/** make.fun's own patch of input.old into input.new. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const oldParts = input.old.split('\n');
  const newParts = input.new.split('\n');
  const n = lineCount(oldParts);
  const m = lineCount(newParts);
  const map = new Map();
  const a = new Int32Array(n);
  const b = new Int32Array(m);
  intern(oldParts, n, a, map);
  intern(newParts, m, b, map);
  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && a[n - 1 - suffix] === b[m - 1 - suffix]) suffix++;
  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  runs.push(...myersRuns(a, prefix, n - suffix, b, prefix, m - suffix));
  if (suffix > 0) {
    const last = runs[runs.length - 1];
    if (last !== undefined && last.kind === KEEP) last.count += suffix;
    else runs.push({ kind: KEEP, count: suffix });
  }
  return buildPatch(runs, oldParts, newParts, n, m);
}

/**
 * The patch text for an edit script: the header line, then one hunk per group of
 * change runs at most 2 * CONTEXT kept lines apart, each with up to CONTEXT kept
 * lines before and after it. `oldParts`/`newParts` are the texts cut after every
 * "\n" (a line has a newline exactly when its index is below parts.length - 1).
 */
function buildPatch(runs, oldParts, newParts, n, m) {
  // The change runs: each a stretch of deletions and insertions between two kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const r of runs) {
    if (r.kind === KEEP) {
      o += r.count;
      p += r.count;
      continue;
    }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === DELETE) {
      c.dels += r.count;
      o += r.count;
      deleted += r.count;
    } else {
      c.ins += r.count;
      p += r.count;
      inserted += r.count;
    }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }
  const out = [`${FORMAT} old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  const oldLast = oldParts.length - 1;
  const newLast = newParts.length - 1;
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written('=', oldParts[at], at < oldLast));
      for (let i = 0; i < c.dels; i++) out.push(written('-', oldParts[c.o + i], c.o + i < oldLast));
      for (let i = 0; i < c.ins; i++) out.push(written('+', newParts[c.p + i], c.p + i < newLast));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written('=', oldParts[at], at < oldLast));
  }
  return out.join('');
}
