# io-plugin-filesystem-native notes

- Rust cdylib (`src/*.rs`, std only) loaded by `src/lib.ts` with `getLibPath`/`loadLibrary` from `@flowscripter/bun-ffi-loader`. Lookup order: the package's own `target/release` (relative to `src/`, not the cwd), `~/.flowscripter/lib`, download from `package.json` `ffiLibBaseUri`. `verifySha256: true`: downloads are checked against the release's `<asset>.shasum` (published by the shared release workflow) before install; an installed copy is hashed once, then trusted while its `.verified` stat stamp (size, mtime, inode) matches; the release build is not verified. Run `cargo build --release` before `bun test`. Do not add a local copy of the lookup/download code; change the loader package instead. `WorkerWaker` `dlopen`s the resolved `libPath` again inside its worker.
- Checks: `bunx tsc --noEmit`, `bunx oxlint index.ts src/ tests/ bench/`, `bunx oxfmt --check`, `cargo test`, `bun test`.
- Handle ids are u32. One waker kind (callback or worker) per process: they share one native notification channel.
- A reader opened for `readInto` must be opened in fill mode, otherwise the thread prefetches a chunk first.
- The writable stream tracks queued items through its queuing strategy's `size()` (called on each `write`) so `finish(true)` can release items the stream discards on abort or error.
