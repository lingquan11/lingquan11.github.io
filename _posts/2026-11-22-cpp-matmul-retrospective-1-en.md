---
layout: post
title: "Matrix Multiplication Retrospective (1): Loop Order Alone Gave a 9.38× Speedup; Blocking Didn't Win"
description: "Loop order alone makes integer matmul 6.85 to 9.38 times faster at n=64 to 256. Three blocking variants almost all lose to ikj, and smaller blocks lose more."
date: 2026-11-22 20:34:00 +0800
categories: 项目实录
tags: [C++, 矩阵乘法, 性能优化]
lang: en
permalink: /en/2026/11/22/cpp-matmul-retrospective-1/
---

Two questions: how much can loop order alone change, and can blocking speed things up further? Answers first. ijk to ikj is 9.38 times faster at n=256. Three blocking variants almost all lose to ikj; only blocked_64 at n=64 wins by 2.1%, essentially a tie.

All runs on one machine: Windows, Intel Core Ultra 7 255HX, Visual Studio 2026, Release/x64. Timing wraps only zeroing C plus multiplication, initialization and verification outside, five runs per configuration, median reported, the two orders alternating to avoid order bias.

## Problem

C++ 2D arrays are row-major. ijk sweeps k innermost, so B[k][j] strides a full row every step. ikj sweeps j innermost with A[i][k] hoisted into a scalar, and B and C both walk contiguously along their rows.

Blocking only reorganizes the computation, not the math. The hope is small blocks staying close and being reused; the cost is three loops becoming six, plus boundary checks, all loop-control overhead.

One ikj trap: C must be zeroed once before the three loops. Zero it inside the k loop and every k iteration wipes the partial sums.

Blocking boundaries likewise: clamp the upper bound when n is not divisible. Logical out-of-bounds is not array out-of-bounds; with a fixed oversized static array, indices past n may not crash while reading garbage. Not crashing is not safety.

Every experiment passed three checks: expected C[0][0], checksum, and element-wise comparison. All 105 formal records passed. Source and raw CSVs are in the cpp-matmul-performance repository.

## Data

Loop order, median time in ms:

| n | ijk | ikj | ijk/ikj |
|---|---|---|---|
| 64 | 0.140724 | 0.020545 | 6.85× |
| 128 | 1.375541 | 0.162732 | 8.45× |
| 256 | 11.333944 | 1.207955 | 9.38× |

The gap widens with n. The ratio is not a constant; conclusions hold for this implementation, this machine, and n from 64 to 256.

Blocking versus ikj, positive means slower:

| n | blocked_16 | blocked_32 | blocked_64 |
|---|---|---|---|
| 64 | +41.4% | +15.7% | -2.1% |
| 128 | +54.3% | +29.4% | +11.0% |
| 256 | +59.6% | +36.2% | +14.0% |

On this implementation and machine, blocking does not beat plain ikj, and finer blocks lose more. At these sizes ikj already makes B and C contiguous; six loops plus boundary checks eat the reuse gain.

One boundary holds: total time proves who is faster, not whether cache misses rose or fell. Hardware mechanism claims need performance counters, which this round did not collect, so no invented hardware attribution.


Loop order was the valuable change. The blocking negative result stays in print: at this scale the algorithmic gain does not cover loop-control cost. That does not generalize to "blocking is useless"; at thousands of rows, with register blocking or SIMD, locality gains can well overtake the overhead.

One record gap: only the IDE version and Release/x64 were logged, not the MSVC toolset version, and it is not backfilled. Compiler-flag comparison and SIMD are in part 3; diagnostic method is in part 2.

Repository: https://github.com/lingquan11/cpp-matmul-performance
