---
title: "Chasing a 10.95% False Positive: Is One-Step Replay Enough for GEMM Autotuning?"
date: 2026-12-20 12:00:00 +0800
layout: post
categories: [Engineering, Performance]
tags: [cuda, gemm, autotuning, l2-cache]
description: "A negative-result postmortem. Stage 2 showed 10.95% noise-deducted selection regret; an equal-length control reduced it to zero, and the late-stage probe missed its own admission gate, so the conclusion covers only the tested shapes and candidates."
math: true
lang: en
permalink: /en/2026/12/20/gemm-one-step-replay/
---

Between the early hours of December 19 and the morning of December 20, 2026, I ran a GEMM autotuning pre-experiment on a local RTX 5060. Wall-clock time was about 35 hours, most of it waiting, host sleep, and debugging; actual GPU compute was minutes. I stopped the line, not because one-step replay is proven sufficient in general, but because two things stacked up: the effect that looked real in Stage 2 disappeared under an equal-length control for the shapes and candidates I tested, and the late-stage measurement probe missed the admission gate I had set for it, leaving the mechanism undecidable.

The question was concrete. Inference compilers usually autotune a GEMM callsite by replaying only the immediately preceding operator. If the operator that last read the same input is not adjacent, as with gate and up in an unfused SwiGLU block separated by an activation, does one-step replay miss the input's L2 residency and pick the wrong kernel? Would replaying one step further reduce the loss?

Two hypotheses matter. H1: context changes which kernel is optimal. H2: one-step replay is not enough and longer history is needed. This experiment mostly tested H2; H1 already had strong precedent.

## Prior work

Prior work covered most of the space: Ansor allocates tuning budget by latency share, Together AI and Li et al. showed isolated benchmarking picks wrong kernels, Helion ships adjacent one-step replay, Inductor re-tests near ties, and FlashInfer uses rotating-weight chained timing.

After that sweep, the only uncovered piece was non-adjacent shared input. I marked the risk orange and approved a two-week pre-experiment on one local card, with cross-GPU checks capped at 100 CU.

The gates were written before running anything. Continue only if noise-deducted regret reached 2 to 3 percent, shared and copy diverged significantly, and unfused patterns survived in real paths; the kickoff audit verified four surviving categories. Stop on any of: deducted regret below 1 percent, candidates clustered in a flat optimum within 1 percent, or the difference vanishing under controlled comparison. Gates may only change before results arrive. That rule is what made stopping easy later.

## Experimental design

The core control was an equal-value, distinct-address copy. Two inputs X and X' with identical shape, values, and layout sit at different addresses, with no copying inside the timed region. In the shared group the prelude reads X; in the copy group it reads X'; the target always reads X. Compute, bytes, and operator order match. Only address sharing differs. If flips are caused by residency, the groups should diverge. If both shift together, the prelude structure itself is perturbing timing.

Four modes: solo runs only the target; one runs the adjacent SiLU then the target; shared runs gate, SiLU, target; copy runs a gate reading the copy, then SiLU, then the target.

There were two generations of tooling. The first was a PyTorch, Triton, and CUDA Graph prototype at Qwen2.5-0.5B FFN dimensions, K=896 and N=4864, M swept over 8, 32, 128, and 512, FP16 operands with FP32 accumulation, eight rotating weight banks near 133 MiB, comparing torch.mm against four Triton tile configs. Selection, reference, and scoring used disjoint sample partitions, and buffer roles were swapped to rule out allocator alignment.

The second generation stripped framework dispatch and Windows driver preemption noise: ctypes bindings to the CUDA Driver API plus hand-written PTX, reduced to a single projection at M=16, N=16, K=65536, with X and W at 4 MiB each and a 1.5-times-L2 intermediate weight in the two-step group. Two candidates: unroll1 with no unrolling, cheap when data sits warm in L2 but short on memory-level parallelism when it misses; unroll4 with four-way unrolling that hides latency with in-flight loads. An unroll2 anchor ran alongside, excluded from selection, purely to measure drift.

The Stage 2 sweep used an expanded set of eight candidates across four FFN shapes. That is a different configuration from the two-candidate pilot, which the first draft of this post failed to state.

External validity deserves a plain statement. The pilot prelude is not a real gate projection. It is a streaming read of X with no compute and no writeback, so the experiment measures touching X early, not replaying a real predecessor. In a real SwiGLU block gate and up are parallel projections, so the serial order is constructed. The target also reads W, whose residency was never independently controlled.

## Measurement guardrails

Guardrail one was an L2 bandwidth probe. Sweeping a large buffer does not prove a cold cache. The program queries L2 size dynamically, allocates a half-L2 warm working set, a four-times-L2 cold ring in eight rotating slices, and a three-times-L2 flush buffer, then measures warm, cold, and flushed bandwidth with a dead-code-proof streaming kernel. Admission required a dynamic ratio of at least 2.0 and flush error within 3 percent.

Guardrail two was anchor normalization with randomized interleaving and telemetry. Candidate order was shuffled each round, an anchor inserted every two candidates, and latencies normalized by interpolated neighboring anchors. Segments whose anchors drifted over 3 percent were discarded, with an explicitly logged 8 percent fallback only if driver jitter rejected everything. NVML thermal slowdown bits also voided a segment.

Guardrail three covered dual wall-clock accounting and cheap baselines, implemented but never reported. That is a debt.

Guardrail four was the regret definition. Each candidate got a median latency and CI95 half-width; the combined noise floor of chosen and best was deducted from raw loss, and weighted relative loss below 1 percent triggered the stop. The method itself leans toward smaller regret: medians with t-intervals, root-sum-square noise, and truncation at zero each shrink the number. Readers should know that.

Guardrail five was cross-GPU admission: failing the probe gate voids the dataset. Guardrail six was minimal shapes first.

## Stage 2 results

Kickoff acceptance finished on the morning of December 19. All 15 pilot checks passed, probe ratio 3.40, flush error 2.01 percent. The local 5060 has 32 MiB of L2. The pilot was packaged into a single notebook for cross-GPU checks.

Stage 2 ran through the afternoon and evening, losing time to permission errors with zero output and a host sleep interruption. Data landed at 23:21. Raw regret 13.3 percent, 10.95 percent after noise deduction, 10.83 percent on a same-protocol repeat, 8.34 percent shared-versus-copy divergence, probe ratio 2.08, flush error 2.15 percent. Two shapes flipped winners; the other two contributed zero deducted loss. All loss came from the M32 and M128 shapes.

Two details were off. The copy group itself showed 2.1 percent regret, even though its prelude reads an unrelated copy and the target reads cold X. If flips were purely residency-driven, copy should not shift. Its shift meant changing the prelude structure perturbed timing through channels other than address sharing. And the probe ratio had fallen from 3.40 to 2.08 on the same card with the same probe, barely clearing the gate. The baseline was drifting.

At that point a paper story was available. The copy anomaly and probe decay blocked expanding it. Confounders first.

## Cross-GPU checks

The cross-GPU runs were executed by a friend on his own Colab quota, capped at 100 CU. I never logged into his account. Both results returned between 23:36 and 23:47.

The Tesla T4, with 4 MiB of L2, came back with a probe ratio of 1.04 and 123.86 percent flush error. Warm bandwidth was 86.12 GB/s, cold ring 83.17 GB/s, nearly indistinguishable, and reads after flushing ran faster still at 186.18 GB/s. In one context unroll4 took 0.5506 ms, 4.89 times the anchor, with a 436.4 percent shared-versus-copy gap. Under guardrail five the dataset was discarded. Without the probe, those numbers could easily have become a microarchitecture story about small-L2 thrashing. That is what the probe is for.

The A100 rerun, with 40 MiB of L2, showed 0.0 percent flush error, cold and flushed medians both 0.022528 ms, warm reads at 1365.33 GB/s, dynamic ratio 1.47. Isolated-warm picked unroll1 at 0.04403 ms versus 0.05325 ms. Every other context picked unroll4. In the two-step group unroll1 took 0.06093 ms against unroll4 at 0.04045 ms. Shared and copy picked the same winner at the same 0.04198 ms median, mean gap 0.60 percent. Several 4 MiB buffers fit inside 40 MiB of L2 without eviction, so no separation was expected.

Two honest caveats. First, the A100 ratio of 1.47 also misses the 2.0 gate. The first draft explained it away with HBM bandwidth and treated the run as validation. That was a post-hoc exception. By my own rule the A100 data is directional reference only. Second, the table has soft spots: in isolated-flushed the raw median favors unroll1 while the normalized ratio picks unroll4; several medians repeat exactly, suggesting timer quantization; anchor-drift rejection left some contexts with one or two segments. Isolated-warm picking unroll1 while cold and replay contexts pick unroll4 matches prior work, and that is all it shows.

## Equal-length control

Stage 3 audited confounders. The bug was visible in the stream submission structure. Isolated-flushed queued flush then target, two launches. One-step groups queued flush, touch, target, three launches. The two-step group queued flush, two touches, target, four launches. Replay depths differed by one kernel launch in the prelude.

These kernels last tens of microseconds. Prelude and target were submitted back to back in one stream burst to prevent driver preemption, so one extra queued launch shifts queue behavior and event boundaries. The copy anomaly in Stage 2 and the 10.95 percent cross-depth regret were plausibly launch-count disturbance billed to execution-history depth.

Padding every group to four launches collapsed regret to 1.72 percent raw and 0.68 percent after deduction, with the original three-launch group at 1.52 percent and copy at equal length at 1.94 percent. A strict equal-length final round showed 0 percent regret and zero winner flips.

Two caveats stay on the record. The padding dummy touch reads memory, so launch count was not isolated as a single variable; root-cause attribution cannot be stated at full strength. And the final round's probe ratio was 1.36, below the gate. The probe decayed from 3.40 through 2.08 and 1.41 to 1.36 with no hardware-counter evidence for why. Environment drift could also explain the collapse. The two explanations were never separated. The first draft wrote this section as a reveal. That was overclaiming.

The accurate conclusion is narrow. Under equal-length control the effect disappeared. The original claim is unsupported for the tested shapes, candidates, and protocol. The mechanism is undecidable at this probe sensitivity. Nothing here shows one-step replay is universally sufficient, and multi-step history is not falsified in general either.

| Stage | Probe ratio | Flush error | Result |
|---|---|---|---|
| Pilot | 3.40 | 2.01% | Accepted |
| Stage 2 | 2.08 | 2.15% | 10.95% deducted regret, 2.1% copy anomaly |
| T4 | 1.04 | 123.86% | Discarded |
| A100 | 1.47 | 0.0% | Below probe gate, reference only |
| Stage 3 | 1.41 | 0.06% | Equal length: 1.72% raw, 0.68% deducted |
| Equal-length final | 1.36 | 2.13% | 0% regret, zero flips, below probe gate |

## Stopping and disclosure

After the final round I sent the evidence pack to GPT for an adjudication pass. It recommended STOP and I accepted. The first draft presented the decision as mine alone; that omission is corrected here. The research question, hypothesis priorities, guardrail thresholds, and the decision to accept were mine. Experiment orchestration, cross-GPU packaging, and the PTX harness were co-developed with an AI assistant, Muse. This line had no academic advisor.

Three lessons. Lock prelude launch counts in microsecond-scale comparisons, pad shorter groups, but remember a dummy touch has its own memory traffic; prefer a true no-op launch and run a dose-response over padding counts. Probe bandwidth before trusting any cache flush, and apply the gate to every GPU, including the ones whose results you like; the T4's 436 percent and the A100's 1.47 are two sides of one rule. Write the stop line into code before the sweep. The expensive outcome is not 35 wall-clock hours; it is months spent on a false positive.


The restart condition is explicit: a reproducible measurement failure in a real upstream path with an independently computable decision loss. Until then, code and raw data stay archived. No wider matrix, no added cloud compute, no probe tweaks to rescue the hypothesis.





## Appendix

The Stage 2 sweep covered 8 candidates, 4 shapes, and 5 rounds per shape with seed 20261219. Shapes were decode-like M16/N64/K32768 and M32/N128/K32768, and prefill-like M128/N128/K32768 and M256/N128/K16384. Regret was latency-weighted with summed oracle time of 1.501 ms as denominator; raw absolute regret was 0.200 ms and 0.164 ms after noise deduction. All deducted loss came from two shapes, 0.044 ms at M32 and 0.121 ms at M128, with zero from the other two. Equal weighting gives 11.05 percent deducted regret versus 10.95 percent latency-weighted, so weighting does not drive the result. The equal-length final ran at commit 0642aa9e9feede80e6e06b4e79ef9768556a92ba with a dirty working tree, recorded in the raw JSON. That is not ideal.
