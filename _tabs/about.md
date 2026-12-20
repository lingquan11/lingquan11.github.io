---
layout: page
title: 关于
permalink: /about/
---

我是Justin Yan，网名零醛。东南大学电子信息类大一。

方向切换为AI Infra，落点CUDA+算子优化。理由很简单：反馈快、结果能公开验证，开源生态好。

目前走软硬两条线打底：软件侧做C++与CUDA性能工程并参与上游开源项目，硬件侧把数字IC前端（RTL、仿真、综合）、开源SKY130后端和FPGA上板走了一遍。

## 做过的事

**C++矩阵乘法性能分析与优化**（2026年10月起，SIMD已收尾，余下v1.0总结）

仓库`cpp-matmul-performance`公开。已完成正确性验证、计时口径、循环顺序对比、分块、编译选项对照与AVX2 SIMD实验。只换循环顺序，128阶快8.45倍、256阶快9.38倍，各尺寸跑5次全过。分块实验75条全过，分块64在分块组最快，但128阶和256阶还是慢于`ikj`。SIMD阶段（2026年12月9日合入）手写AVX2比`/O2`版快1.20倍（`n = 512`）、1.18倍（`1024`）、1.12倍（`2048`），远低于朴素预期的8倍，且三档均慢于编译器自动向量化的`ikj (/O2 /arch:AVX2)`。负结果照实记，不拿耗时反推未经硬件计数器验证的缓存结论；余下第6章v1.0总结与Release收尾。

**AI Infra 上游开源贡献**（2026年12月起，持续推进）

已有8个上游PR合入主干：[NVIDIA/cccl #13180](https://github.com/NVIDIA/cccl/pull/13180)（修复Thrust与libcudacxx在宿主机`std::pointer_traits::rebind`特化下的`const`/`volatile`限定符丢失）、[jax-ml/jax #43471](https://github.com/jax-ml/jax/pull/43471)（将Megablox分组矩阵乘tile调度中的`float32`直方图替换为`jnp.bincount`）、[deepspeedai/DeepSpeed #9303](https://github.com/deepspeedai/DeepSpeed/pull/9303)（将Triton `layer_norm`行偏移拓宽为`int64`以消除大张量`int32`指针溢出）、[deepspeedai/DeepSpeed #9312](https://github.com/deepspeedai/DeepSpeed/pull/9312)（修复AutoTP集合通信与其fake kernel在非连续输入下的输出步幅不一致）、[sgl-project/sglang #57264](https://github.com/sgl-project/sglang/pull/57264)（在软链共享FlashInfer JIT源码缓存前校验打包文件完整性）、[openxla/xla #55641](https://github.com/openxla/xla/pull/55641)（XLA:GPU中对非字节对齐的亚字节动态切片返回`nullopt`）、[flashinfer-ai/flashinfer #10790](https://github.com/flashinfer-ai/flashinfer/pull/10790)（将`quantization_cute_dsl_utils`纳入SM107 `mm_mxfp8`缓存键指纹）、[ggml-org/llama.cpp #34276](https://github.com/ggml-org/llama.cpp/pull/34276)（router模式下`/v1/models`的`context_length`改为报告实际分配的每请求可用`n_ctx`，而非训练最大值`n_ctx_train`）。另有29个在审PR覆盖vLLM、FlashInfer（其中[#10818](https://github.com/flashinfer-ai/flashinfer/pull/10818)已获维护者批准待合入）、Triton、Apache TVM、TensorRT-LLM、Megatron-LM、OpenXLA/XLA等项目，并参与了50个上游PR的代码审阅。

**1×4脉动阵列乘加单元**（独立完成）

从定规格起手：权重固定、无符号8位输入、24位累加、部分和双级寄存器对齐。Verilog写RTL、Python写金标准模型独立对拍、自检testbench、Yosys综合一条龙跑通。综合出1859个单元、227个触发器，无锁存器、无组合环、无警告，触发器数和RTL寄存器位宽逐位对得上。4个定向用例含满量程，功能仿真全过。边界也写明：只是通用综合，没做工艺库映射、时序分析和布局布线（后续另在`systolic2x2-asic-backend`用开源EDA与SKY130跑通了2×2阵列的RTL到GDS流程）。

**FPGA上板验证**（2026年11月14日完成）

板子用正点原子达芬奇Pro，XC7A100T。Vivado综合实现全过，时序收敛，Setup WNS=+0.049ns、违例终点0；比特流烧录成功，板上4个内置用例实测4/4全过。中间卡过下载器：Vivado自带的Digilent Adept运行库和Win11不兼容，层层排查到驱动层才定位。

**RoboMaster 3SE战队电控组·机械爪分组**

GM6020已独立驱动。DM4310接进战队工程当天跑通CAN收发、使能+反馈解析、位置闭环和自动开合循环。PID在电机内置串级PI上调，单变量对照依次过完基线、速度上限、位置KP、位置KI，定案KP=94、KI=2、速度上限4rad/s。

## 现在在做的

- `AI-Infra-Learning`：在一张RTX 5060 Laptop GPU上推进CUDA SGEMM阶梯优化（已完成设备参数与384 GB/s带宽、50W功耗墙下9.68 TFLOPS FP32峰值手算核对及工程骨架），同时持续推进AI Infra上游开源贡献与`cpp-matmul` v1.0收尾
- SRTP：拓扑光子晶体热辐射调控，我负责文献整理、基础计算+数据复核
- ICM美国大学生交叉学科建模大赛：我负责资料库、工作库、skills库整理与维护，还有工作流设计

## 这个站

2026年11月21日建。只发技术文，每篇硬标准：代码、公式、数据、原理拆解至少占两样。只写真做过的；没想通就把卡点坦白；数字复现不了的不写。
