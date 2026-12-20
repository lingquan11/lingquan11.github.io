---
title: "Did One-Step Replay Pick the Wrong GEMM Kernel?"
date: 2026-12-20 12:00:00 +0800
layout: post
categories: [Engineering, Performance]
tags: [cuda, gemm, autotuning, l2-cache]
description: "GEMM autotuning showed 10.95% selection regret that vanished under an equal-length control. The culprit was unequal kernel launch counts in the timing prelude."
math: true
lang: en
permalink: /en/2026/12/20/gemm-one-step-replay/
---

Inference frameworks autotune a GEMM by replaying only the immediately preceding operator, to mimic the cache state at runtime. If the last operator that read the same input is not adjacent, does one step of replay pick the wrong kernel?

I tested this on an RTX 5060. The first round looked convincing: kernels chosen by one-step replay ran 10.95% slower than kernels chosen with longer history. Once the control was made clean, the gap went to zero. The problem was in the timing method.

## Background

In an unfused SwiGLU block, the gate and up projections read the same input X, with an activation between them. Tuning up by replaying only the adjacent activation misses the fact that gate just pulled X into L2. Whether X sits in L2 changes which kernel wins: with warm data, a low-unroll kernel has less overhead; with data coming from DRAM, a high-unroll kernel hides latency with more requests in flight.

Adjacent one-step replay already ships in frameworks, and isolated benchmarking picking wrong kernels is established. The untested case was non-adjacent shared input. I wanted to know whether replaying one step further reduces the loss from picking wrong.

## Method

The core control was two equal-value inputs at different addresses. X and X' have identical shape, values, and layout, with no copying inside the timed region. One group's prelude reads X, the other reads X', and the target always reads X. Compute and bytes match; only address sharing differs. If ranking flips come from L2 residency, the groups should diverge. If both shift together, the prelude structure itself is disturbing the timing.

Two generations of tooling. First a PyTorch and Triton prototype at Qwen2.5-0.5B FFN dimensions. Then, to remove framework dispatch and driver preemption noise, a ctypes harness over the CUDA Driver API with hand-written PTX, two candidates at different unroll factors, and an anchor kernel excluded from selection to measure drift. The main sweep used eight candidates across four FFN shapes.

Two measurement rules. Cache state had to be verified: a streaming kernel measured warm, cold, and flushed bandwidth, and the cache control counted as valid only with a warm-to-cold ratio of at least 2.0 and flush error within 3 percent. And anchor normalization: candidate order was randomized, and segments whose anchors drifted over 3 percent were discarded.

One built-in limitation deserves a plain statement. The prelude is not a real gate projection. It is a streaming read of X with no compute and no writeback, so the experiment measures touching X early, not replaying a real predecessor. In a real SwiGLU block gate and up are parallel projections, so the serial order is constructed.

## First results

The first sweep showed 13.3 percent raw selection regret, 10.95 percent after noise deduction, 10.83 percent on a repeat. Shared and copy diverged by 8.34 percent. Two shapes flipped winners.

Two details did not fit. The copy group itself showed 2.1 percent regret, even though its prelude reads an unrelated copy and the target reads cold X. If flips were purely residency-driven, copy should not shift. Its shift meant changing the prelude structure perturbed timing through channels other than address sharing. And the cache probe ratio had fallen from 3.40 to 2.08 on the same card with the same probe. The baseline was drifting.

Cross-GPU checks did not rescue it. On a T4 the probe ratio was 1.04 with 123.86 percent flush error, so that dataset was discarded. On an A100 the ratio was 1.47, also below the 2.0 gate, usable only as a reference. Both cards make the same point: without verified cache state, the numbers can support any story.

## Equal-length control

Auditing the measurement code, the bug was in the stream submission structure. Replay depths queued different numbers of kernel launches in the prelude: two for the isolated group, three for one-step, four for two-step.

These kernels last tens of microseconds. Prelude and target were submitted back to back in one stream, so one extra queued launch shifts queue behavior and event boundaries. The copy anomaly and the 10.95 percent cross-depth regret were plausibly launch-count disturbance billed to execution-history depth.

Padding every group to four launches dropped regret to 1.72 percent raw and 0.68 percent after deduction. A strict equal-length final round showed 0 percent regret and zero winner flips.

Two caveats. The padding kernel reads memory, so launch count was not isolated as a single variable; root-cause attribution cannot be stated at full strength. And the final round's probe ratio was 1.36, below the gate. The probe decayed from 3.40 to 1.36 with no hardware-counter evidence for why, and environment drift could also explain the collapse. The two explanations were never separated.

Only one conclusion holds up. Under equal-length control the effect disappeared, and the claim is unsupported for the tested shapes and candidates. Nothing here shows one-step replay is universally sufficient, and multi-step history is not falsified in general either.

| Round | Probe ratio | Flush error | Result |
|---|---|---|---|
| Initial acceptance | 3.40 | 2.01% | Passed |
| First sweep | 2.08 | 2.15% | 10.95% deducted regret, 2.1% copy anomaly |
| T4 check | 1.04 | 123.86% | Discarded |
| A100 check | 1.47 | 0.0% | Below gate, reference only |
| Equal-length control | 1.41 | 0.06% | 1.72% raw, 0.68% deducted |
| Equal-length final | 1.36 | 2.13% | 0% regret, zero flips, below probe gate |

## Conclusion

Lock prelude launch counts in microsecond-scale comparisons. Pad shorter groups, but remember a padding kernel has its own memory traffic; prefer a true no-op launch and measure the padding dose separately.

Probe bandwidth before trusting any cache flush, and apply the gate to every GPU, including the ones whose results you like. The T4's 436 percent fake divergence and the A100's 1.47 are two sides of one rule.

Write the stop line before the sweep. Continuing required deducted regret above 2 percent under a clean control; below 1 percent meant stop. With the line drawn early, stopping needed no further debate.

Experiment orchestration and the PTX harness were co-developed with an AI assistant, Muse, and the stop decision took in an adjudication pass from GPT. Code and raw data are archived. The restart condition is a reproducible measurement failure in a real framework path with an independently computable decision loss.
