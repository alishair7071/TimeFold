# 4. Python for capture, for now

**Status:** accepted (phase 1); a Rust rewrite is expected after 1.0

## Context

Capture calls Win32 APIs, will later do screen capture and OCR, and runs 24/7, so its CPU and memory cost is the one the user feels most. Node is a poor fit for the native-API and imaging work.

## Decision

Write capture in Python, using `ctypes` for Win32. It's a separate process that speaks only JSON Lines on stdout. Ship it as a PyInstaller one-folder exe (see ADR 6).

## Why

- **Fastest path to a working capture loop.** Python is already familiar, and `ctypes` reaches every Win32 function with no compiler.
- **Phase 2 libraries exist.** Screen capture (`mss`), image hashing and ONNX OCR are all one `pip install` away.
- **The boundary makes it disposable.** Core never sees Python. It sees a stream of contract-valid lines. A Rust capture that emits the same lines is a drop-in replacement, with the Python version as its test oracle.

## Alternatives considered

- **Rust now:** the best end state (small binary, low overhead), but learning Rust while also designing the capture layer is two hard problems at once.
- **C#:** first-class Win32 and built-in OCR. A strong option if shipping matters more than learning Rust.

## Consequences

- About 15–25 MB of bundled Python in the installer.
- `ctypes` needs care: four classic pitfalls are documented in the code where they apply.
