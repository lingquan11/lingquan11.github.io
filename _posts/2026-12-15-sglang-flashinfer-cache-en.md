---
layout: post
title: "Why SGLang CI deleted the FlashInfer it had just installed"
description: "A same-version shared cache was checked for directory existence and version only, never file completeness. Once accepted, the freshly installed tree was deleted and replaced with a symlink to the incomplete cache, and the JIT template vanished at startup."
date: 2026-12-15 10:40:00 +0800
categories: Project Records
tags: [开源]
lang: en
permalink: /en/2026/12/15/sglang-flashinfer-cache/
---

Dependency logs showed flashinfer-python installed successfully, then service startup threw FileNotFoundError loading a JIT template, csrc/batch_prefill_sm90_customize_config.jinja. The official wheel contains that template and the installed tree was complete. The file disappeared in the post-install path stabilization step.

The fix merged into sgl-project/sglang as PR #57264, closing Issue #57256. One file, 17 added lines.

## Root cause

After installing the package, the CI script switches its data directory to a cross-job shared stable source cache, fixing the JIT access path and reusing it across jobs. Whether to rebuild the cache depended on two checks: the cache directory exists, and the recorded version matches. Directory present plus version match meant the cache was accepted as intact.

Accepting an existing cache is destructive: the freshly installed tree is deleted and replaced with a symlink to the shared cache. A same-version cache missing one packaged file still has its directory and version file, so the check passes, the good install is deleted, and template loading explodes at startup.

Why the cache lost a file in the first place has no host-side forensic log in the public record, so no speculation. The deterministic defect is in the script: no packaged-file completeness check before the destructive replacement.

## Fix

No separate file manifest is needed. At that point in the script, the freshly installed tree is the complete truth set for the current version. Check every file in it exists in the cache; one missing file rebuilds the whole cache. FlashInfer upgrades adding or removing templates adapt automatically.

Details in the 17 lines: a single status flag converges control flow so rebuild has one exit. Process substitution avoids the pipeline subshell trap, where the loop would modify a child copy of the flag and validation would silently do nothing. find matches both regular files and symlinks so packaged links are not skipped. The first missing file is logged by relative path and short-circuits, since the cache rebuilds anyway. An intact cache pays one existence traversal, no delete or copy, and the check runs only at CI install time, never on the inference path.

Boundary: this is file-existence validation, not per-file hashing, and it does not clean orphan files out of the cache. The failure mode it targets is file loss.

## Verification

The install script has no unit test framework and external contributors cannot trigger upstream CUDA CI, so verification ran locally in four layers: bash syntax parsing; an isolated reproduction with a fresh tree and a same-version cache missing the template, losing the template through the symlink before the fix and reporting the missing file and rebuilding after; four-scenario regression covering intact cache fast path, version mismatch rebuild, first-time copy, and incomplete same-version cache intercepted; and AI assistance plus local test runs disclosed in the PR. CI ran 55 checks: 13 passed, 41 skipped, 1 failed. Not reported as all green.

## Conclusion

A cache whose acceptance deletes a good local directory and redirects to a shared one cannot be validated by version and existence alone. A matching version only proves a same-version job once wrote that directory, not that the tree is complete now. With the fresh install in hand, existence-checking against it is the cheapest sound guard.

Shell glue needs exact process-scope and file-type boundaries: pipeline subshells void assignments, find without symlink matching skips links, and read without the right flags mangles paths. All silent failures in a few lines.

PR: https://github.com/sgl-project/sglang/pull/57264
Issue: https://github.com/sgl-project/sglang/issues/57256
