---
layout: post
title: "Counting integers in float32, and getting it wrong"
description: "Megablox scheduling counted integer tile ids with a float32 histogram. At a few thousand tiles the bin boundary rounded onto the integer itself, a shared tile was undercounted, and whole rows were silently skipped. The fix is the integer primitive bincount."
date: 2026-12-15 10:30:00 +0800
categories: Project Records
tags: [开源]
lang: en
permalink: /en/2026/12/15/jax-megablox-bincount/
---

The production change is one line: a float32 jnp.histogram becomes jnp.bincount. The bug is the instructive part. Small inputs hide it completely. At a few thousand tiles, floating-point bin-boundary rounding pushes a discrete integer id into the neighboring bin, and the underlying matmul silently skips whole rows of data. No exception, no shape error.

The fix merged into jax-ml/jax as PR #43471, closing Issue #43465.

## Problem

Pallas Megablox grouped matmul first builds a schedule: the input is cut into tiles_m tiles, and group boundaries need not align with tile boundaries. Every tile is visited at least once by default. If a group starts inside a tile rather than at its first row, that tile is shared by two groups and needs one extra visit.

At large tiles_m, a shared tile near the end was undercounted by one. That group had no schedule entry for its starting tile, and every row it owned inside the tile was silently skipped. On CPU with tiles_m of 6000, 7000, and 10000, the missed visit reproduced 100% of the time.

## Root cause

The extra visits were counted with a float32 histogram. With bins=tiles_m and range=(0, tiles_m-1), an interval of length tiles_m-1 is split into tiles_m bins, so each bin is 1 minus 1/tiles_m wide, not 1. Near the end, a bin's right boundary sits only 1/tiles_m from the integer id.

At tiles_m=6000 that offset is 1/6000, smaller than half a float32 ULP at that magnitude, so the right boundary rounds onto the integer itself. Under the left-closed, right-open rule the id is no longer strictly below the boundary, the current bin rejects it, and it lands in the next bin. The shared tile loses one visit, the last tile gains one. Which way the boundary rounds also implicitly depends on how the compiler generates floating-point code, adding compile fragility to discrete scheduling.

## Fix

The input was always non-negative integers, so the thorough fix is not more floating-point precision but the integer-domain primitive bincount: the integer value itself is the bucket index, with no float conversion or boundary comparison, and no drift at any tiles_m. The sentinel value tiles_m is dropped by the length bound, exactly equivalent to the original range filtering, so the upstream mask stays untouched. A comment guards against regression; no unrelated refactoring mixed in.

## Verification

The existing tests need a TPU and skip without one, which is part of why the bug survived. But the schedule is just tensor arithmetic and runs on CPU. The new CPU test parameterizes 6000, 7000, and 10000 with three assertions: the missed tile appears in the schedule set, total steps are conserved, and the global tile multiset equals all ids plus one extra shared tile. Total steps alone cannot catch the shift, since minus one and plus one cancel. Together the three lock the contract.

All three sizes failed before the fix and passed after, on local CPU. TPU kernel tests were not run, stated plainly. AI assistance was disclosed in the PR and checked by me.

## Conclusion

Match the type domain to the problem domain: never count discrete integer ids with a floating-point interval operator; bounded non-negative integer counting belongs to bincount. When swapping primitives, verify sentinel paths for equivalence, not just normal inputs. Split scheduling logic into CPU unit tests so extreme sizes are covered without a TPU. Regression tests should lock global invariants, not only the point that broke.

PR: https://github.com/jax-ml/jax/pull/43471
Issue: https://github.com/jax-ml/jax/issues/43465
