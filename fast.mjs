// Fastest Phone Normalizer, v2: a single pass over the input bytes.
// No per-line strings, no second scan for line ends: digits and flags are
// collected while walking the buffer, and each answer is written straight
// into a preallocated output buffer. Reads the one .in file in the input
// directory and writes the matching .out file, as the brief requires.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";

const inDir = process.env.MAKEFUN_INPUT_DIR || "/input";
const outDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
const name = readdirSync(inDir).find((f) => f.endsWith(".in"));
const buf = readFileSync(inDir + "/" + name);

// The brief's table of 46 calling codes: code, trunk-0 flag, and the
// national-number lengths allowed. Packed into arrays keyed by the first
// 1, 2 or 3 digits; bit 15 is the trunk flag, bit L means length L is ok.
// The table is prefix-free, so at most one code can match a digit run.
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
const L1 = new Int32Array(10), L2 = new Int32Array(100), L3 = new Int32Array(1000);
for (const [code, trunk, lens] of TABLE) {
  let mask = 0;
  for (const L of lens) mask |= 1 << L;
  const packed = (trunk << 15) | mask;
  if (code < 10) L1[code] = packed;
  else if (code < 100) L2[code] = packed;
  else L3[code] = packed;
}

const out = new Uint8Array(buf.length * 2 + 65536);
let op = 0;
const digits = new Uint8Array(64); // digit values of the current line

function invalid() {
  out[op++] = 73; out[op++] = 78; out[op++] = 86; out[op++] = 65;
  out[op++] = 76; out[op++] = 73; out[op++] = 68; out[op++] = 10;
}

// Extension tail buf[s..e): a marker (x, ext, ext., extension or #,
// letters in any case), blanks, 1 to 6 digits, blanks, end of line.
const MARKERS = ["extension", "ext.", "ext", "x", "#"];
function validTail(s, e) {
  for (const m of MARKERS) {
    if (s + m.length > e) continue;
    let ok = true;
    for (let i = 0; i < m.length; i++) {
      let c = buf[s + i];
      if (c >= 65 && c <= 90) c += 32;
      if (c !== m.charCodeAt(i)) { ok = false; break; }
    }
    if (!ok) continue;
    let i = s + m.length;
    while (i < e && (buf[i] === 32 || buf[i] === 9)) i++;
    let nd = 0;
    while (i < e && buf[i] >= 48 && buf[i] <= 57) { i++; nd++; }
    if (nd < 1 || nd > 6) continue;
    while (i < e && (buf[i] === 32 || buf[i] === 9)) i++;
    if (i === e) return true;
  }
  return false;
}

// Decide the collected line: n digits in digits[], plus flag, bad flag.
function decide(n, plus, bad) {
  if (bad || n === 0) return invalid();
  // International prefix: +, 00, 011, a lone trunk 0 (INVALID), the
  // ten-digit North American national form, or a bare calling code.
  let start = 0;
  if (!plus) {
    if (n >= 2 && digits[0] === 0 && digits[1] === 0) start = 2;
    else if (n >= 3 && digits[0] === 0 && digits[1] === 1 && digits[2] === 1) start = 3;
    else if (digits[0] === 0) return invalid();
    else if (n === 10 && digits[0] >= 2) {
      out[op++] = 43; out[op++] = 49;
      for (let i = 0; i < 10; i++) out[op++] = digits[i] + 48;
      out[op++] = 10;
      return;
    }
  }
  const m = n - start;
  if (m < 2) return invalid();
  let packed = 0, codeLen = 0;
  if (m >= 3) { packed = L3[digits[start] * 100 + digits[start + 1] * 10 + digits[start + 2]]; if (packed) codeLen = 3; }
  if (!packed && m >= 2) { packed = L2[digits[start] * 10 + digits[start + 1]]; if (packed) codeLen = 2; }
  if (!packed) { packed = L1[digits[start]]; if (packed) codeLen = 1; }
  if (!packed) return invalid();
  // Drop one trunk 0 where the table gives the country one.
  let nat = start + codeLen;
  if ((packed & 32768) && nat < n && digits[nat] === 0) nat++;
  const natLen = n - nat;
  if (natLen > 11 || !(packed & (1 << natLen))) return invalid();
  const first = digits[nat];
  const italy = codeLen === 2 && digits[start] === 3 && digits[start + 1] === 9;
  if (first === 0 && !italy) return invalid(); // Italy keeps its 0
  if (codeLen === 1 && first < 2) return invalid(); // +1 begins 2-9
  out[op++] = 43;
  for (let i = start; i < start + codeLen; i++) out[op++] = digits[i] + 48;
  for (let i = nat; i < n; i++) out[op++] = digits[i] + 48;
  out[op++] = 10;
}

// One walk over the buffer. State per line: digit count, plus seen, bad.
let n = 0, plus = 0, bad = 0, dirty = 0;
for (let i = 0; i < buf.length; i++) {
  const c = buf[i];
  if (c >= 48 && c <= 57) { digits[n++] = c - 48; dirty = 1; }
  else if (c === 10) { decide(n, plus, bad); n = 0; plus = 0; bad = 0; dirty = 0; }
  else if (c === 13) { /* CR of a CR LF line end: not part of the line */ }
  else if (c === 43) { if (plus || n > 0) bad = 1; plus = 1; dirty = 1; }
  else if (c === 32 || c === 9 || c === 45 || c === 46 || c === 47 || c === 40 || c === 41) dirty = 1;
  else if ((c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 35) {
    // First letter or #: the rest of the line must be an extension tail.
    let e = i;
    while (e < buf.length && buf[e] !== 10) e++;
    let tailEnd = e;
    if (tailEnd > i && buf[tailEnd - 1] === 13) tailEnd--;
    if (!validTail(i, tailEnd)) bad = 1;
    decide(n, plus, bad);
    n = 0; plus = 0; bad = 0; dirty = 0;
    i = e; // loop step moves past the LF (or ends the walk)
  } else { bad = 1; dirty = 1; }
}
if (dirty) decide(n, plus, bad); // last line without its LF
writeFileSync(outDir + "/" + name.slice(0, -3) + ".out", out.subarray(0, op));
