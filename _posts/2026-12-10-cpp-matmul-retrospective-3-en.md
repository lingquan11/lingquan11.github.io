---
layout: post
title: "Matrix Multiplication Retrospective (3): From Measurement Methodology to AVX2 Assembly Analysis"
description: "Loop order, blocking, compiler flags, and SIMD, changed one at a time on one machine. ikj is 6.85 to 9.38 times faster, blocking hurts at small sizes, and hand-written AVX2 loses to auto-vectorization."
date: 2026-12-10 11:05:00 +0800
categories: 项目实录
tags: [C++, 矩阵乘法, 性能优化]
lang: en
permalink: /en/2026/12/10/cpp-matmul-retrospective-3/
---

Integer matrix multiplication, one variable at a time: loop order, then blocking, then compiler flags, then SIMD. Three results up front. Switching loop order from ijk to ikj is 6.85 to 9.38 times faster. When the working set fits in L2, blocking is 11% to 60% slower. Hand-written 8-wide AVX2 is only 1.12 to 1.20 times faster than default optimization, and slower than the compiler's auto-vectorization.

All numbers come from one machine: Windows, Intel Core Ultra 7 255HX, MSVC 19.51, L2 of 3 to 4MB, L3 of 30MB, 64-byte cache lines. Another machine may differ. Code is in the cpp-matmul-performance repository.

## Problem

Two things come before speed: the changed version must match the baseline element by element, and the time difference must come from the change itself, not measurement error or the compiler deleting unused work.

Correctness is checked in three layers: zero and identity matrices for the accumulation logic, a checksum to screen obvious errors, and element-wise comparison after timing as the final word. I also inject faults on purpose, breaking a blocking boundary or deleting the SIMD tail loop, confirm the test reports FAIL, then restore. That tests the test itself.

Timing uses a monotonic clock and wraps only zeroing and multiplication. Initialization and verification sit outside. Each configuration is warmed up, measured 5 times, and reported as the median. Core functions are marked noinline and the result matrix is read after timing to block dead-code elimination. Outliers stay in the data.

## Loop order

Same arithmetic, middle and inner loops swapped: ijk becomes ikj. C++ 2D arrays are row-major. The ijk inner loop reads B[k][j], striding a full row each step, so a cache line is fetched for one element. ikj hoists A[i][k] into a local and walks B and C contiguously.

| n | ijk median (ms) | ikj median (ms) | ijk/ikj |
|---|---|---|---|
| 64 | 0.140724 | 0.020545 | 6.85× |
| 128 | 1.375541 | 0.162732 | 8.45× |
| 256 | 11.333944 | 1.207955 | 9.38× |

ikj wins at all three sizes, and the gap grows with n. The two orders alternated during measurement to avoid order bias.

One boundary: ikj being faster does not by itself prove fewer cache misses. Wall-clock time also includes hardware prefetching and auto-vectorization. Without hardware counters, cache locality is an explanation consistent with theory, not direct evidence.

## Blocking

Six-deep blocking on top of ikj, to bound the working set and improve temporal locality. Positive numbers mean slower than plain ikj:

| n | ikj median (ms) | b=16 vs ikj | b=32 vs ikj | b=64 vs ikj |
|---|---|---|---|---|
| 64 | 0.021578 | +41.4% | +15.7% | -2.1% |
| 128 | 0.150144 | +54.3% | +29.4% | +11.0% |
| 256 | 1.154853 | +59.6% | +36.2% | +14.0% |

Except n=64, b=64, which degenerates to a single block and ties ikj, everything is slower, and smaller blocks are worse. The arithmetic explains it: at n=256 one matrix is 256KB and all three total 768KB, fully resident in L2. With no capacity misses, blocking buys no reuse and only adds loop control overhead while shortening the inner loop.

One implementation trap: when n is not divisible by the block size, all three dimensions need clamped bounds. Miss the clamp and indices may stay inside the allocated array, so nothing crashes, while reading and writing outside the valid matrix. Not crashing is not safety. Non-divisible sizes need boundary tests.

Compiler flags, briefly: with optimization off, ijk slows about 2.5 to 2.7 times, ikj about 17 to 19 times, and the gap shrinks from nearly 9x to about 1.3x. Optimization does far more work for ikj. The assembly section shows what.

## SIMD

Sizes go up to n=512, 1024, and 2048. Hand-written 8-wide 32-bit AVX2 broadcasts A[i][k] across 8 lanes, steps the inner loop by 8 with unaligned loads, multiply, add, and store, and finishes the tail with scalar code. Runs are pinned to a P-core, one process per configuration, one warmup and five timed runs, median reported. Throughput is GOPS, not GFLOPS, because the type is int.

| n | ikj (/O2) GOPS (ms) | ikj (/O2 /arch:AVX2) GOPS (ms) | hand AVX2 GOPS (ms) | hand / /O2 |
|---|---|---|---|---|
| 512 | 27.953 (9.603) | 42.861 (6.263) | 33.454 (8.024) | 1.20× |
| 1024 | 20.763 (103.430) | 26.281 (81.711) | 24.488 (87.695) | 1.18× |
| 2048 | 8.138 (2110.949) | 11.490 (1495.190) | 9.108 (1886.271) | 1.12× |

Hand AVX2 beats default optimization by only 1.12 to 1.20 times, nowhere near 8. At all three sizes it loses to auto-vectorization.

My pre-measurement predictions were 2.0 to 3.5x at n=512, 1.5 to 2.5x at n=1024, and 1.1 to 1.6x at n=2048. The first two were too high, the third hit. The assembly explains the miss.

## Assembly evidence

At default optimization the compiler inserts a runtime pointer-overlap check, then runs a 128-bit SSE main loop unrolled 4 ways, 16 ints per iteration. With the AVX2 flag it is 256-bit unrolled 4 ways, 32 ints per iteration, with memory operands fused into the multiply and add.

Three things line up. The baseline was never scalar: default optimization already auto-vectorizes, so the width advantage of 256-bit over it caps at 2x, not 8x. The hand version has no unrolling, handles 8 ints per iteration, and always does two loads and one store, so it loses on load-store port pressure. At n=2048 the three matrices total 48MB against 30MB of L3, nothing is blocked, every row of C rescans all of B, and all three versions fall to 8 to 11 GOPS on memory bandwidth, where vector width stops mattering.


Loop order was the valuable change: ikj turns strided access into contiguous access, gains 6.85 to 9.38 times, and makes auto-vectorization easier. Blocking below L2 size is pure overhead. Hand AVX2 without unrolling, register micro-kernels, and cache blocking cannot approach its theoretical width and loses to the compiler.

Boundaries: only wall-clock time and GOPS were collected, no hardware counters, so the cache-capacity and bandwidth explanations are inference from specs and working-set sizes. Samples at n=2048 spread widely; the median contained the extremes, but system and thermal noise remain.

The core kernels, overflow derivation, correctness tests, pre-measurement predictions, and assembly analysis are mine; the timing harness and plotting scripts were AI-assisted. Next is CUDA SGEMM, carrying the locality, blocking, and vectorization logic validated on CPU into shared-memory tiling and float4 vectorization on GPU.

Repository: https://github.com/lingquan11/cpp-matmul-performance
