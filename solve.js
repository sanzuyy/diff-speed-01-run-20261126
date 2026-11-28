// A faster drop-in for makefun-diff 1.0.0, written from scratch in this session.
//
// Same answer, same rule, less work:
//  - every distinct line is interned to a small integer once, so the search
//    compares integers instead of strings;
//  - Myers's greedy search runs on flat Int32Array V-rows, one row per edit
//    depth, with no object allocated inside the search loop (the reference
//    builds a linked path object for every diagonal of every depth);
//  - the edit script is recovered by walking those V-rows backwards from
//    the first point that reaches both ends, using the same tie-break the
//    reference uses (deletion wins when both moves reach the same point,
//    and a move past either text's end is no candidate);
//  - the patch is then printed exactly the way makefun-diff prints it.
//
// The texts here are line lists: a text is cut after every "\n" (the only
// separator; a "\r" stays part of its line), and a last line with no "\n" is
// a line too. Two lines are equal only when they are the same code units,
// newline or its absence included.

/** Split a text into its lines, each carrying its "\n" except a bare last one. */
function splitLines(text) {
  const parts = text.split('\n');
  const lines = new Array(parts.length);
  const last = parts.length - 1;
  for (let i = 0; i < last; i++) lines[i] = parts[i] + '\n';
  if (parts[last] !== '') {
    lines[last] = parts[last];
  } else {
    lines.length = last;
  }
  return lines;
}

/** Intern every line of both texts to an integer id, shared across the two. */
function intern(aLines, bLines) {
  const ids = new Map();
  const a = new Int32Array(aLines.length);
  const b = new Int32Array(bLines.length);
  let next = 0;
  for (let i = 0; i < aLines.length; i++) {
    const s = aLines[i];
    let id = ids.get(s);
    if (id === undefined) {
      id = next++;
      ids.set(s, id);
    }
    a[i] = id;
  }
  for (let i = 0; i < bLines.length; i++) {
    const s = bLines[i];
    let id = ids.get(s);
    if (id === undefined) {
      id = next++;
      ids.set(s, id);
    }
    b[i] = id;
  }
  return { a, b };
}

// ---------------------------------------------------------------- the search

/**
 * The edit runs of the middle slices a[0..n) into b[0..m), as forward
 * [kind, count] pairs with kind 0 = keep, 1 = delete, 2 = insert.
 * Replicates makefun-diff's greedy Myers search exactly: depths grow from
 * 0, diagonals run from -d to d, the deletion wins every tie, no edge
 * diagonal is pruned, and the first path to reach both ends is the script.
 */
function myersRuns(a, n, b, m) {
  // V-rows in one flat buffer: row d starts at offset d*d (the rows
  // before it hold d*d entries together) and is 2d+1 wide, so rows[d][k+d]
  // is the old lines consumed after the snake on diagonal k at depth d,
  // or -1 when no path reached that diagonal. One buffer instead of a
  // fresh typed array per depth keeps the search off the allocator.
  let buf = new Int32Array(1 << 20);
  const rowAt = (d) => d * d;
  // Depth 0: the snake from the very start.
  let x = 0;
  let y = 0;
  while (x < n && y < m && a[x] === b[y]) {
    x++;
    y++;
  }
  buf[0] = x;
  if (x >= n && y >= m) return [];

  let finalD = -1;
  let finalK = 0;
  outer: for (let d = 1; d <= n + m; d++) {
    const need = (d + 1) * (d + 1);
    if (need > buf.length) {
      const grown = new Int32Array(Math.max(need, buf.length * 2));
      grown.set(buf);
      buf = grown;
    }
    const prevOff = (d - 1) * (d - 1);
    const off = d * d;
    // The two edge diagonals have one candidate each, so they are handled
    // apart; every interior diagonal's two reads land inside the previous
    // row, which keeps the bounds checks out of the hot loop.
    // k = -d: insertion only, from diagonal -d + 1 at depth d - 1.
    {
      const px = buf[prevOff];
      const insX = px >= 0 && px - (-d + 1) < m ? px : -1;
      if (insX < 0) {
        buf[off] = -1;
      } else {
        x = insX;
        y = x + d;
        while (x < n && y < m && a[x] === b[y]) {
          x++;
          y++;
        }
        buf[off] = x;
        if (x >= n && y >= m) {
          finalD = d;
          finalK = -d;
          break outer;
        }
      }
    }
    for (let k = -d + 2; k <= d - 2; k += 2) {
      // Deletion candidate: one old line past the (d-1)-point on k - 1.
      const pxDel = buf[prevOff + k + d - 2];
      const delX = pxDel >= 0 && pxDel < n ? pxDel + 1 : -1;
      // Insertion candidate: the (d-1)-point on k + 1, old lines unchanged.
      const pxIns = buf[prevOff + k + d];
      const insX = pxIns >= 0 && pxIns - (k + 1) < m ? pxIns : -1;
      if (delX < 0 && insX < 0) {
        buf[off + k + d] = -1;
        continue;
      }
      // Further into the old text wins; the deletion wins a tie.
      x = delX >= insX ? delX : insX;
      y = x - k;
      while (x < n && y < m && a[x] === b[y]) {
        x++;
        y++;
      }
      buf[off + k + d] = x;
      if (x >= n && y >= m) {
        finalD = d;
        finalK = k;
        break outer;
      }
    }
    // k = d: deletion only, from diagonal d - 1 at depth d - 1.
    {
      const px = buf[prevOff + 2 * d - 2];
      const delX = px >= 0 && px < n ? px + 1 : -1;
      if (delX < 0) {
        buf[off + 2 * d] = -1;
      } else {
        x = delX;
        y = x - d;
        while (x < n && y < m && a[x] === b[y]) {
          x++;
          y++;
        }
        buf[off + 2 * d] = x;
        if (x >= n && y >= m) {
          finalD = d;
          finalK = d;
          break outer;
        }
      }
    }
  }
  if (finalD < 0) throw new Error('diff-speed: the search ended without reaching both ends');

  // Walk the V-rows backwards from the first reaching point, rebuilding
  // the script in reverse: each depth contributes one move (a deletion or
  // an insertion) preceded by the snake that followed it.
  const rev = []; // [kind, count] in reverse order, single moves and snakes
  let k = finalK;
  x = n;
  y = m;
  for (let d = finalD; d >= 1; d--) {
    const prevOff = rowAt(d - 1);
    const prevLen = 2 * d - 1;
    const delIdx = k - 1 + (d - 1);
    const pxDel = delIdx >= 0 && delIdx < prevLen ? buf[prevOff + delIdx] : -1;
    const delX = pxDel >= 0 && pxDel < n ? pxDel + 1 : -1;
    const insIdx = k + 1 + (d - 1);
    const pxIns = insIdx >= 0 && insIdx < prevLen ? buf[prevOff + insIdx] : -1;
    const insX = pxIns >= 0 && pxIns - (k + 1) < m ? pxIns : -1;
    let moveX;
    let kind;
    let prevX;
    if (delX >= insX) {
      moveX = delX;
      kind = 1;
      prevX = pxDel;
      k = k - 1;
    } else {
      moveX = insX;
      kind = 2;
      prevX = pxIns;
      k = k + 1;
    }
    // The snake that followed this move, from moveX up to the current x.
    if (x > moveX) rev.push([0, x - moveX]);
    rev.push([kind, 1]);
    x = prevX;
    y = x - k;
  }
  // The opening snake at depth 0.
  if (x > 0) rev.push([0, x]);

  // Reverse and merge neighbours of the same kind.
  const runs = [];
  for (let i = rev.length - 1; i >= 0; i--) {
    const [kind, count] = rev[i];
    const last = runs[runs.length - 1];
    if (last !== undefined && last[0] === kind) last[1] += count;
    else runs.push([kind, count]);
  }
  return runs;
}

// ---------------------------------------------------------------- the patch

/** Push a line as the patch writes it: op, the line, and "%" when it had no newline. */
function pushWritten(out, op, line) {
  out.push(op, line);
  if (!line.endsWith('\n')) out.push('\n%\n');
}

/** make.fun's own patch of input.old into input.new, as one string. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const aLines = splitLines(input.old);
  const bLines = splitLines(input.new);
  const n = aLines.length;
  const m = bLines.length;
  const { a, b } = intern(aLines, bLines);

  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && a[n - 1 - suffix] === b[m - 1 - suffix]) suffix++;

  // The runs: kept prefix, the middle's script, kept suffix.
  const runs = [];
  if (prefix > 0) runs.push([0, prefix]);
  const mid = myersRuns(
    a.subarray(prefix, n - suffix), n - prefix - suffix,
    b.subarray(prefix, m - suffix), m - prefix - suffix,
  );
  for (const r of mid) runs.push(r);
  if (suffix > 0) runs.push([0, suffix]);

  // The change runs: each a stretch of deletions and insertions between
  // two kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const [kind, count] of runs) {
    if (kind === 0) {
      o += count;
      p += count;
      continue;
    }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (kind === 1) {
      c.dels += count;
      o += count;
      deleted += count;
    } else {
      c.ins += count;
      p += count;
      inserted += count;
    }
  }

  // The hunks: change runs at most 6 kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 6) h.push(c);
    else hunks.push([c]);
  }

  const out = [`makefun-diff/1 old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - 3);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(3, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) pushWritten(out, '=', aLines[at]);
      for (let i = 0; i < c.dels; i++) pushWritten(out, '-', aLines[c.o + i]);
      for (let i = 0; i < c.ins; i++) pushWritten(out, '+', bLines[c.p + i]);
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) pushWritten(out, '=', aLines[at]);
  }
  return out.join('');
}
