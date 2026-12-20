---
layout: post
title: "Matrix Multiplication Retrospective (2): From Timing to Diagnosis"
description: "Total time ranks who is faster; it cannot say whether cache misses rose or fell. This part covers the metric definitions to audit before moving from timing to microarchitecture diagnosis."
date: 2026-11-24 22:00:00 +0800
categories: 项目实录
tags: [C++, 矩阵乘法, 性能优化]
lang: en
permalink: /en/2026/11/24/cpp-matmul-retrospective-2/
---

Part 1 ended awkwardly: ijk to ikj was 9.38 times faster at n=256, and three blocking variants almost all lost to ikj. With only total time, who is faster is clear; whether cache misses rose or fell is not.

This part measures nothing new. It covers diagnostic method: turning a phenomenon into testable hypotheses, auditing metric definitions before trusting numbers, and designing experiments that separate correlation from causation. All worked tables are teaching examples, not measurements.

## Problem

Wall-clock time mixes everything. Attribution starts by splitting it into three measurable quantities:

$$T \approx \frac{I}{IPC \times F}, \qquad CPI = \frac{1}{IPC}$$

I is dynamic instruction count, IPC instructions completed per cycle, F effective frequency. The formula kills a common attribution: faster does not necessarily mean better cache reuse or higher IPC; fewer instructions or higher frequency also cut time. Two premises cannot be dropped: same target, same measurement interval; and model-derived numbers never pose as wall-clock measurements.

Teaching example: instructions drop from 1,000,000 to 800,000 and IPC rises from 2.0 to 2.1, predicted time falls from 125μs to about 95.2μs. Split apart, fewer instructions contribute about 84% of the gain, IPC about 16%. "24% faster, mostly better caching" is false in this example.

## Metric definitions

Miss count and miss rate are the easiest pair to confuse: an absolute number versus a ratio. A miss rate falling from 5% to 4.5% with total accesses rising can still mean more misses. Audit counters before reading numbers: what is the denominator, what does the hardware event actually count, is the scope one process, one thread, one core, or the whole system, and did event multiplexing occur.

Bandwidth is similar. Average utilization of 55% is far from the ceiling and still allows bursts, local contention, and queueing. Saturation and contention are different things. Bandwidth utilization says how much data the bus moved; Memory Bound says how many pipeline slots stalled on memory. They can move in opposite directions without contradiction.

Concurrency is MLP, the number of outstanding memory requests. The hardware maximum is not what a program actually issues, data dependencies cap independent requests, and doubling MLP does not proportionally double speed.

Top-down analysis accounts by pipeline slots, TotalSlots equals cycles times slots per cycle. Two traps: pipeline slots are not CPU cycles and must not be called stall cycles, since slots in one cycle can belong to different categories and cannot be reassembled into fully stalled cycles; and IPC counts architectural instructions while Retiring Slots count retired uops, so check whether a percentage's denominator is total slots or Backend Bound alone.

Core-side contention matters too: LLC miss rate and MLP flat while IPC drops clearly shifts suspicion from the last-level cache into the core. SMT siblings share execution ports, ROB, scheduler, and front end; different physical cores share LLC, memory controller, and power budget.

## Experiment design

Alternating order defeats run-order bias, not background load, dynamic frequency, or microarchitecture contention. Isolate explicitly: warm up thoroughly, randomize or alternate order, record effective frequency, temperature, and scheduling metrics alongside. Separate cache contention from bandwidth contention with dose response: vary the background working set, watch whether LLC miss rate and time follow, then remove it and check performance falls back. For SMT and cross-core interference, pin and record thread affinity and compare in graded steps.

When memory pressure and compute pressure coexist, single-factor comparisons cannot see coupling; a 2×2 factorial design splits main effects and interaction. Interaction size depends on the analysis scale chosen in advance, additive or multiplicative. Picking the model that flatters the data afterward is self-deception.

Counter troubleshooting in four steps: counting scope and multiplexing first, then user versus kernel split, then context switches, CPU migrations, and page faults, and only then the program's own path. A single 100μs interval is too short and noisy; warm up, batch repetitions, and read instructions and cycles in the same event group so counters and timing cover the same object and interval.


Performance reports in three layers, never writing correlation as sole causation: confirmed facts are directly observed or strictly computed metric changes; supported explanations are mechanism inferences consistent across metrics, labeled as not final; unknown factors are uncollected or unisolated variables.

Boundary, plainly: real perf hardware-counter collection has not been done yet, and this part's acceptance came from guided Q&A, not independent collection. Teaching numbers never enter formal results; examples and real data stay physically separate. That rule carries into CUDA kernel tuning.

Part 1 answered who is faster, loop order or blocking. This part supplies the ruler for diagnosis. Compiler-flag comparison and SIMD follow in part 3 under the same definitions.

Repository: https://github.com/lingquan11/cpp-matmul-performance
