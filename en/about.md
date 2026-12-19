---
layout: page
title: About
permalink: /en/about/
lang: en
---

I'm Justin Yan (Lingquan / 零醛 online), a first-year Electronic Information undergraduate at Southeast University.

I'm focusing on AI infrastructure, specifically CUDA and operator optimization: feedback loops are fast, results can be verified in public, and the open-source ecosystem is strong.

Right now I'm building foundations along two tracks: C++ and CUDA performance engineering alongside upstream open-source contributions on the software side, and a complete pass through digital IC design (RTL, simulation, synthesis, and an open-source SKY130 backend run) plus FPGA bring-up on the hardware side.

## What I've built

**C++ matrix multiplication performance analysis and optimization** (since Oct 2026; SIMD completed, v1.0 wrap-up remaining)

Public repository: `cpp-matmul-performance`. Completed correctness checks, timing methodology, loop-order comparisons, tiling (blocking), compiler-flag comparisons, and AVX2 SIMD benchmarks. Changing loop order alone sped up `n = 128` by 8.45× and `n = 256` by 9.38× (5 runs per size, all passing correctness checks). All 75 tiled runs passed as well; block size 64 was the fastest tiled configuration, yet still ran slower than plain `ikj` at `n = 128` and `n = 256`. In the SIMD stage (merged Dec 9, 2026), hand-written AVX2 reached 1.20× (`n = 512`), 1.18× (`1024`), and 1.12× (`2048`) over `/O2`: well short of the naive 8× ceiling, and slower at all three sizes than compiler-vectorized `ikj (/O2 /arch:AVX2)`. I record negative results as they are and don't infer cache hit rates from wall-clock timings alone; the remaining step is the Chapter 6 v1.0 release summary.

**Upstream open-source AI infrastructure contributions** (since Dec 2026, ongoing)

Eight upstream PRs merged into `main`: [NVIDIA/cccl #13180](https://github.com/NVIDIA/cccl/pull/13180) (preserving cv-qualifiers across host `std::pointer_traits` specializations in Thrust and libcudacxx), [jax-ml/jax #43471](https://github.com/jax-ml/jax/pull/43471) (replacing a `float32` histogram with `jnp.bincount` in Megablox grouped matmul tile scheduling), [deepspeedai/DeepSpeed #9303](https://github.com/deepspeedai/DeepSpeed/pull/9303) (widening Triton `layer_norm` row offsets to `int64` to prevent `int32` pointer overflow on large tensors), [deepspeedai/DeepSpeed #9312](https://github.com/deepspeedai/DeepSpeed/pull/9312) (fixing the output-stride mismatch between the AutoTP collectives and their fake kernels on non-contiguous inputs), [sgl-project/sglang #57264](https://github.com/sgl-project/sglang/pull/57264) (validating packaged file completeness before symlinking the shared FlashInfer JIT source cache), and [openxla/xla #55641](https://github.com/openxla/xla/pull/55641) (returning `nullopt` for non-byte-aligned sub-byte dynamic slices in XLA:GPU); [FlashInfer #10790](https://github.com/flashinfer-ai/flashinfer/pull/10790) (fingerprint `quantization_cute_dsl_utils` in the SM107 `mm_mxfp8` cache key), and [ggml-org/llama.cpp #34276](https://github.com/ggml-org/llama.cpp/pull/34276) (reporting the allocated per-request usable `n_ctx` as `context_length` in router `/v1/models` instead of the training maximum `n_ctx_train`). Twenty-nine additional upstream PRs are under review across vLLM, FlashInfer (with [#10818](https://github.com/flashinfer-ai/flashinfer/pull/10818) maintainer-approved), Triton, Apache TVM, TensorRT-LLM, Megatron-LM, OpenXLA/XLA, and related projects, alongside 50 upstream peer PR reviews.

**1×4 systolic array MAC unit** (completed independently)

Started by defining the hardware spec: weight-stationary dataflow, unsigned 8-bit inputs, 24-bit accumulation, and two pipeline register stages to align partial sums. Took it from Verilog RTL through an independent Python golden model, a self-checking testbench, and Yosys synthesis. Synthesis produced 1859 cells and 227 flip-flops with zero latches, combinational loops, or warnings, and the flip-flop count matches the RTL register widths bit for bit. All 4 directed test cases (including full-scale inputs) passed functional simulation. Scope limit: generic synthesis only, without technology mapping, static timing analysis, or place-and-route (later explored end to end from RTL to GDS on SKY130 for a 2×2 array in `systolic2x2-asic-backend`).

**FPGA on-board verification** (completed Nov 14, 2026)

Target board: ALIENTEK DaVinci Pro (`XC7A100T`). Vivado synthesis and implementation both passed, closing timing with Setup WNS = `+0.049 ns` and 0 failing endpoints. After programming the bitstream, all 4 built-in hardware test cases passed on the board (4/4). Hit a JTAG programmer failure along the way: the Digilent Adept runtime bundled with Vivado is incompatible with Windows 11, which took layer-by-layer debugging down to the USB/JTAG driver stack to isolate.

**RoboMaster 3SE team · Embedded Controls Group (Gripper Subteam)**

Wrote a standalone driver for the GM6020 motor. Integrated the DM4310 motor into the team codebase and got CAN TX/RX, motor enable, feedback parsing, closed-loop position control, and automated open-close cycling running the same day. Tuned the motor's built-in cascaded PI controller one variable at a time (baseline, speed limit, position `KP`, then position `KI`), settling on `KP = 94`, `KI = 2`, and a `4 rad/s` speed cap.

## What I'm working on now

- Step-by-step CUDA SGEMM optimization on an RTX 5060 Laptop GPU (`AI-Infra-Learning`, Campaign C1: hardware roofline checked at 384 GB/s bandwidth and 9.68 TFLOPS FP32 peak under the 50 W cap, harness built), alongside upstream AI infrastructure contributions and the `cpp-matmul-performance` v1.0 release wrap-up
- SRTP (undergraduate research): thermal radiation control in topological photonic crystals; handling literature review, baseline calculations, and data verification
- ICM (Interdisciplinary Contest in Modeling): maintaining our reference library, project workspace, and agent skills library, plus workflow design

## This site

Launched Nov 21, 2026. Technical posts only, with one hard rule: every post must contain at least two of code, math, measured data, and first-principles breakdowns. I write only about work I've actually done, state openly where I'm stuck, and leave out any number I can't reproduce.
