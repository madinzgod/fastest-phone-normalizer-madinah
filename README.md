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
pass over the input bytes with no per-line strings: it collects the
digits of each line, drops a valid extension tail, applies the brief's
seven steps (international prefix, the table of 46 calling codes packed
into lookup arrays, one trunk 0, national length and first-digit rules),
and writes answers straight into a preallocated output buffer.

Verified locally against all four public examples in the kit, including
the 52,000-line practice case, byte for byte.
