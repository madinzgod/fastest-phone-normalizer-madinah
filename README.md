# Fastest Phone Normalizer

![make.fun](https://make.fun/badge/u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984.svg)
![rank](https://make.fun/badge/u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984/madinzgod/fastest-phone-normalizer-madinah/rank.svg)
![reward](https://make.fun/badge/u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984/madinzgod/fastest-phone-normalizer-madinah/reward.svg)

Entry for the make.fun bounty
[Fastest Phone Normalizer](https://make.fun/bounty/u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984).

A Node 22 program that reads messy international phone numbers, one per
line, from the single `.in` file in the input directory, and writes each
number in E.164 form (or `INVALID`) to the matching `.out` file.

How it works: `main.ts` is a one-line entry that imports `fast.mjs`, so
Node's type-stripping cost stays near zero. `fast.mjs` makes a single
pass over the input bytes with no per-line strings: digit runs are
consumed by a tight inner loop and stored as ASCII codes, a valid
extension tail is recognised by its first letter and dropped, and each
line is decided by the brief's seven steps (international prefix, the
table of 46 calling codes folded into one lookup keyed by the first
three digits, one trunk 0, national length and first-digit rules),
with answers written straight into a preallocated output buffer.

v3 measured about 23% faster than v2 on the 52,000-line practice case
(scan only, in-process, best of repeated rounds: roughly 12.0 ms
against 15.5 ms a run). v4 adds a space-first branch order (space is
the commonest non-digit byte), an unzeroed output buffer, the output
position passed by value instead of captured, a hoisted input length,
and a three-digit inner loop; measured in separate processes over
five sittings it ran about 12.5 ms against v3's about 12.9 ms a run
on the practice case (roughly 3% faster, ahead in every sitting).
Verified locally against all four public examples in the kit, byte
for byte, and against v3 on 60,000 fuzzed messy lines with identical
output.
