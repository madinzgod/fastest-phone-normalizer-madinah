// Fastest Phone Normalizer, v4: one pass over the input bytes.
//
// What changed from v2, each step measured on the 52,000-line practice
// case before it was kept (in-process, best of repeated rounds):
//   - digits are stored as their ASCII codes, so writing an answer is
//     a plain copy with no +48 per digit;
//   - a run of digits is consumed by a tight inner loop instead of
//     falling back through the byte-class chain for every digit;
//   - the extension tail is recognised by its first letter (x, e for
//     ext/ext./extension, #) instead of trying five marker strings;
//   - the calling-code table is folded into one lookup keyed by the
//     first three digits (the table is prefix-free, so a shorter code
//     fills every key under it) instead of probing 3-, 2- and 1-digit
//     tables in turn;
//   - no per-byte "line has content" flag: the last line, if it lacks
//     its LF, is found from the position of the final LF.
// Together those took the scan from about 15.5 ms to about 12.0 ms a
// run locally. Things measured and rejected: a 256-entry byte-class
// table, writing digits straight into the output buffer, Uint8Array
// .set copies, and inlining the per-line decision into the LF branch
// all came out slower than this shape.
//
// v4 adds a few more measured steps. A space is the most common
// non-digit byte in the practice input (about 121,000 of them, ahead
// of LF's 52,000), so the space branch now sits directly after the
// digit branch instead of behind the LF, CR and plus tests and inside
// the seven-way separator chain; the rarer separators keep their own
// shorter chain after LF. The output buffer is allocated without
// zeroing it (see run()): every byte that is returned is written
// first, so paying to clear a megabyte up front is pure waste. The
// output position is passed into decide() and invalid() and returned
// instead of being a variable they capture and mutate, and the input
// length is hoisted out of the walk. Digit runs average three digits
// in the practice input, so the inner loop takes up to three digits
// per turn. Measured together on the practice case, separate
// processes, best of repeated batches, five sittings: about 12.5 ms
// a run against v3's about 12.9 ms on the same machine at the same
// sitting (roughly 3% faster, ahead in every sitting). An earlier
// sitting seemed to show a much larger gain for the space branch and
// the unzeroed buffer alone; it did not reproduce once the machine
// was quiet, so those two are kept as principled but unproven, and
// the claim rests on the whole set measured together.
// Measured and rejected this round: unsigned digit comparisons,
// removing the last-LF tracking, an early length range in decide(),
// a shifted mask test, a separator range test, a folded letter test,
// while-loop answer copies on their own, finding each line end with
// indexOf, and fusing the digit run into the following spaces or LF
// (no gain over the changes above, and more edge cases to get wrong).
//
// The program reads the one .in file in the input directory and
// writes the matching .out file, as the brief requires.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";

const inDir = process.env.MAKEFUN_INPUT_DIR || "/input";
const outDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
const name = readdirSync(inDir).find((f) => f.endsWith(".in"));
const buf = readFileSync(inDir + "/" + name);

// The brief's table of 46 calling codes: code, trunk-0 flag, and the
// national-number lengths allowed.
const TABLE = [
  [1, 0, [10]], [20, 1, [8, 9, 10]], [27, 1, [9]], [30, 0, [10]],
  [31, 1, [9]], [32, 1, [8, 9]], [33, 1, [9]], [34, 0, [9]],
  [39, 0, [6, 7, 8, 9, 10, 11]], [40, 1, [9]], [41, 1, [9]],
  [44, 1, [9, 10]], [45, 0, [8]], [46, 1, [7, 8, 9]], [47, 0, [8]],
  [48, 0, [9]], [49, 1, [6, 7, 8, 9, 10, 11]], [51, 1, [8, 9]],
  [52, 0, [10]], [55, 1, [10, 11]], [56, 0, [9]], [60, 1, [8, 9, 10]],
  [61, 1, [9]], [64, 1, [8, 9, 10]], [65, 0, [8]], [66, 1, [8, 9]],
  [81, 1, [9, 10]], [82, 1, [8, 9, 10]], [84, 1, [9, 10]],
  [86, 1, [10, 11]], [90, 1, [10]], [91, 1, [10]], [92, 1, [9, 10]],
  [94, 1, [9]], [212, 1, [9]], [234, 1, [8, 10]], [254, 1, [9]],
  [351, 0, [9]], [353, 1, [7, 8, 9]], [380, 1, [9]], [420, 0, [9]],
  [852, 0, [8]], [886, 1, [8, 9]], [966, 1, [9]], [971, 1, [8, 9]],
  [972, 1, [8, 9]],
];

// Packed lookup: bit 15 is the trunk flag, bits 13-14 the code
// length, and bit L means a national number of length L is allowed.
// T3 is keyed by the first three digits of the number (a 1- or
// 2-digit code fills every key under it, which prefix-freedom makes
// unambiguous); T2 covers the rare two-digit remainder.
const T3 = new Int32Array(1000), T2 = new Int32Array(100);
for (const [code, trunk, lens] of TABLE) {
  let mask = 0;
  for (const L of lens) mask |= 1 << L;
  if (code < 10) {
    const packed = (trunk << 15) | (1 << 13) | mask;
    for (let k = code * 100; k < code * 100 + 100; k++) T3[k] = packed;
    for (let k = code * 10; k < code * 10 + 10; k++) T2[k] = packed;
  } else if (code < 100) {
    const packed = (trunk << 15) | (2 << 13) | mask;
    for (let k = code * 10; k < code * 10 + 10; k++) T3[k] = packed;
    T2[code] = packed;
  } else {
    T3[code] = (trunk << 15) | (3 << 13) | mask;
  }
}

// Scan the whole input once and return the answer bytes. The output
// buffer is sized by the caller; if a pathological input (many empty
// lines, each answering INVALID) would overflow it, decide() throws
// and the caller retries with a buffer no input can overflow: an
// empty line answers 8 bytes for 1 input byte, and no answer is
// longer than 16 bytes, so 8x the input always fits.
function run(outSize) {
  // Unzeroed on purpose: op only ever advances over bytes written
  // below, and the returned subarray ends at op, so no stale byte
  // can reach the output file.
  const out = Buffer.allocUnsafe(outSize);
  let op = 0;
  const digits = new Uint8Array(64); // ASCII digits of the current line

  // op travels by value in and out of decide()/invalid() so the walk
  // keeps it in a local instead of a captured, mutated variable.
  function invalid(op) {
    out[op] = 73; out[op + 1] = 78; out[op + 2] = 86; out[op + 3] = 65;
    out[op + 4] = 76; out[op + 5] = 73; out[op + 6] = 68; out[op + 7] = 10;
    return op + 8;
  }

  // Extension tail buf[s..e): a marker (x, ext, ext., extension or #,
  // letters in any case), blanks, 1 to 6 digits, blanks, end of line.
  // The first byte already says which marker it can be.
  function validTail(s, e) {
    let i;
    const c0 = buf[s];
    if (c0 === 35) i = s + 1;                        // #
    else if ((c0 | 32) === 120) i = s + 1;           // x
    else if ((c0 | 32) === 101) {                    // e: ext family
      if (s + 2 >= e || (buf[s + 1] | 32) !== 120 || (buf[s + 2] | 32) !== 116)
        return false;
      i = s + 3;
      if (i < e && buf[i] === 46) i++;               // ext.
      else if (s + 8 < e &&
        (buf[s + 3] | 32) === 101 && (buf[s + 4] | 32) === 110 &&
        (buf[s + 5] | 32) === 115 && (buf[s + 6] | 32) === 105 &&
        (buf[s + 7] | 32) === 111 && (buf[s + 8] | 32) === 110)
        i = s + 9;                                   // extension
    } else return false;
    while (i < e && (buf[i] === 32 || buf[i] === 9)) i++;
    let nd = 0;
    while (i < e && buf[i] >= 48 && buf[i] <= 57) { i++; nd++; }
    if (nd < 1 || nd > 6) return false;
    while (i < e && (buf[i] === 32 || buf[i] === 9)) i++;
    return i === e;
  }

  // Decide the collected line: n digits in digits[], plus flag, bad flag.
  function decide(n, plus, bad, op) {
    if (op + 16 > out.length) throw 0; // caller retries, bigger buffer
    if (bad || n === 0) return invalid(op);
    // International prefix: +, 00, 011, a lone trunk 0 (INVALID), the
    // ten-digit North American national form, or a bare calling code.
    let start = 0;
    if (!plus) {
      if (n >= 2 && digits[0] === 48 && digits[1] === 48) start = 2;
      else if (n >= 3 && digits[0] === 48 && digits[1] === 49 && digits[2] === 49) start = 3;
      else if (digits[0] === 48) return invalid(op);
      else if (n === 10 && digits[0] >= 50) {
        out[op++] = 43; out[op++] = 49;
        for (let i = 0; i < 10; i++) out[op++] = digits[i];
        out[op++] = 10;
        return op;
      }
    }
    const m = n - start;
    if (m < 2) return invalid(op);
    // ASCII digits to a table key: d0*100 + d1*10 + d2 - 5328, since
    // 48*100 + 48*10 + 48 = 5328; likewise -528 for two digits.
    const packed = m >= 3
      ? T3[digits[start] * 100 + digits[start + 1] * 10 + digits[start + 2] - 5328]
      : T2[digits[start] * 10 + digits[start + 1] - 528];
    if (!packed) return invalid(op);
    const codeLen = (packed >> 13) & 3;
    // Drop one trunk 0 where the table gives the country one.
    let nat = start + codeLen;
    if ((packed & 32768) && nat < n && digits[nat] === 48) nat++;
    const natLen = n - nat;
    if (natLen > 11 || !(packed & (1 << natLen))) return invalid(op);
    const first = digits[nat];
    if (first === 48 &&
        !(codeLen === 2 && digits[start] === 51 && digits[start + 1] === 57))
      return invalid(op); // national part begins 0; Italy (+39) keeps its 0
    if (codeLen === 1 && first < 50) return invalid(op); // +1 begins 2-9
    out[op++] = 43;
    for (let i = start; i < start + codeLen; i++) out[op++] = digits[i];
    for (let i = nat; i < n; i++) out[op++] = digits[i];
    out[op++] = 10;
    return op;
  }

  // One walk over the buffer. State per line: digit count, plus, bad.
  // Branch order follows byte frequency in real input: digits first
  // (inner run), then space, then LF, then the rarer separators.
  let n = 0, plus = 0, bad = 0, lastLF = -1;
  const len = buf.length;
  for (let i = 0; i < len; i++) {
    let c = buf[i];
    if (c >= 48 && c <= 57) {
      // A digit run: stay in this tight loop until a non-digit.
      // Past the end of the buffer buf[i] is undefined, which ends
      // the run; the i-- then lets the outer step finish the walk.
      do { digits[n++] = c; c = buf[++i];
        if (c >= 48 && c <= 57) { digits[n++] = c; c = buf[++i];
          if (c >= 48 && c <= 57) { digits[n++] = c; c = buf[++i]; } }
      } while (c >= 48 && c <= 57);
      i--;
    }
    else if (c === 32) { /* space, the commonest separator */ }
    else if (c === 10) { op = decide(n, plus, bad, op); n = 0; plus = 0; bad = 0; lastLF = i; }
    else if (c === 45 || c === 40 || c === 41 || c === 46 || c === 47 || c === 9) { /* rarer separator noise */ }
    else if (c === 43) { if (plus || n > 0) bad = 1; plus = 1; }
    else if (c === 13) { /* CR of a CR LF line end: not part of the line */ }
    else if ((c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 35) {
      // First letter or #: the rest of the line must be an extension tail.
      let e = i;
      while (e < len && buf[e] !== 10) e++;
      let tailEnd = e;
      if (tailEnd > i && buf[tailEnd - 1] === 13) tailEnd--;
      if (!validTail(i, tailEnd)) bad = 1;
      op = decide(n, plus, bad, op);
      n = 0; plus = 0; bad = 0; lastLF = e;
      i = e; // loop step moves past the LF (or ends the walk)
    } else bad = 1;
  }
  // Last line without its LF, if it holds anything but CRs.
  for (let i = lastLF + 1; i < len; i++) {
    if (buf[i] !== 13) { op = decide(n, plus, bad, op); break; }
  }
  return out.subarray(0, op);
}

let answer;
try {
  answer = run(buf.length + 65536);
} catch {
  answer = run(buf.length * 8 + 65536);
}
writeFileSync(outDir + "/" + name.slice(0, -3) + ".out", answer);
