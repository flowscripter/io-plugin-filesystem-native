# Development

Install dependencies:

`bun install`

Build the native library:

`cargo build --release`

Test the native library:

`cargo test`

Test the plugin, which loads the release build of the native library (or, without a release build,
the installed or downloaded copy):

`bun test`

Build for usage as an npm based
[dynamic-plugin-framework](https://github.com/flowscripter/dynamic-plugin-framework)
plugin. `tsc -p tsconfig.build.json` writes `dist/index.js` and the `.d.ts`
declarations (Bun itself loads `index.ts` through the `bun` export condition):

`bun run build`

Format:

`bun fmt && cargo fmt`

Format check:

`bun fmt --check && cargo fmt -- --check`

Lint (warnings fail the check):

`bun lint --max-warnings=0 index.ts src/ tests/ bench/`

Formatting and linting use Bun's built-in `bun fmt` and `bun lint` with their default style and rules. Lint warnings fail the check, as they do in CI.

Generate HTML API documentation:

`bunx typedoc index.ts`

## Native Library Loading

`src/lib.ts` finds and opens the native library with
[@flowscripter/bun-ffi-loader](https://github.com/flowscripter/bun-ffi-loader),
which uses the first of:

1. the package's own release build in `target/release`
2. the installed copy in the install folder
3. a download from the `ffiLibBaseUri` in `package.json` into the install
   folder

`loaderOptions` passes `moduleDir: import.meta.dir`, so the install folder
follows where the package is installed: `<root>/lib` when it is under
`<root>/plugins/node_modules/` (for example `~/.flowscripter-io-cli/lib` or
`~/.examplecli/lib`), and `~/.flowscripter/lib` anywhere else, including a
checkout or a project's own `node_modules`.

`loaderOptions` also passes `version: packageJson.version`, so the library is
installed to `<install folder>/flowscripter_io_plugin_filesystem_native/<version>/`.
After a download the loader removes the library's other version folders and
any unversioned copy, as a best effort. The Rust library exports `version()`
(no arguments, a pointer to the static NUL-terminated `CARGO_PKG_VERSION`),
and the loader checks it against the package version on an installed copy and
throws an error naming both on a mismatch. The release build is not checked.
The release workflow bumps `Cargo.toml` and `package.json` together, so keep
the two versions equal.

`loaderOptions` passes `verifyProvenance` with this repository and the org's
shared `flowscripter/.github/.github/workflows/release-bun-rust-library.yml`,
which signs the release. A download fetches the `<asset>.sigstore.json` bundle
the release publishes next to each library and checks it against Sigstore's
public-good trusted root bundled in the loader: the signature, certificate
chain and transparency log entry, the GitHub Actions issuer, the source
repository and the signer workflow. The library is installed only if its
sha256 digest is one the bundle attests, and that digest is stored beside it.
A missing or invalid bundle fails the download. An installed copy is checked
offline against the stored digest: it is hashed once, then trusted while its
size, mtime and inode match the `<lib>.verified` stamp written after that
check; when they differ it is hashed again, and a copy that no longer matches
is downloaded again once. A copy that still fails is never loaded. The local
release build is not verified. See the loader's Provenance Verification
section for what is not checked.

If none works it throws a [`LibraryNotFoundError`](https://flowscripter.github.io/bun-ffi-loader/classes/LibraryNotFoundError.html) listing the candidates it
tried.

## Benchmark

`bun run bench/copy_bench.ts`

The benchmark copies generated 64 MiB and 1 GiB files between providers
created directly from each factory, in `/dev/shm` so the run is memory-bound.
Every case runs five times and reports the median throughput, the item count,
the average payload size, the waker wake-ups per item and the peak
`arrayBuffers` memory. Each destination is verified against the source with a
sha256 comparison outside the timed region.

- A: `file`/js to `file`/js.
- B: `file`/native to `file`/native by plain streaming, with each waker.
- C: `file`/native to `file`/js through the native to js converter.
- D: `file`/js to `file`/native through the js to native converter.
- F: `file`/native to `file`/native through the lease path, with each waker.
- E: `file`/js to `file`/js with `directTransfer`, as the kernel copy ceiling.

Set `BENCH_SIZES_MIB` (for example `32`) to run smaller files.
