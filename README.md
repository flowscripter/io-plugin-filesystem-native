# io-plugin-filesystem-native

[![version](https://raw.githubusercontent.com/flowscripter/io-plugin-filesystem-native/badges/version.svg)](https://github.com/flowscripter/io-plugin-filesystem-native/releases)
[![build](https://github.com/flowscripter/io-plugin-filesystem-native/actions/workflows/release-bun-rust-library.yml/badge.svg?branch=main)](https://github.com/flowscripter/io-plugin-filesystem-native/actions/workflows/release-bun-rust-library.yml?query=branch%3Amain+is%3Asuccess)
[![coverage](https://raw.githubusercontent.com/flowscripter/io-plugin-filesystem-native/badges/coverage.svg)](https://github.com/flowscripter/io-plugin-filesystem-native/blob/badges/coverage.md)
[![docs](https://raw.githubusercontent.com/flowscripter/io-plugin-filesystem-native/badges/docs.svg)](https://flowscripter.github.io/io-plugin-filesystem-native/index.html)
[![license](https://raw.githubusercontent.com/flowscripter/io-plugin-filesystem-native/badges/license.svg)](https://github.com/flowscripter/io-plugin-filesystem-native/blob/main/LICENSE)

> Native (Rust) local filesystem source/sink plugin for [pluggable-io-framework](https://github.com/flowscripter/pluggable-io-framework)

## Key Features

- A second `file` provider factory with the `native` payload kind and the
  `host` memory domain. It coexists with
  [io-plugin-filesystem](https://github.com/flowscripter/io-plugin-filesystem)
  (`file` with the `js` kind): both use the same `file:///...` locations and
  the caller picks the implementation by payload kind.
- Reads and writes run on Rust threads. Each reader or writer handle owns one
  I/O thread feeding or draining a bounded ring of buffers, and the JS side
  only calls non-blocking entry points, so the event loop is never blocked.
- Items carry [`NativePayload`](https://flowscripter.github.io/pluggable-io-framework-api/interfaces/NativePayload.html) buffers allocated by Rust. They reach a native
  sink without being copied into the JS heap.
- Readable handles are [`RangeReadable`](https://flowscripter.github.io/pluggable-io-framework-api/interfaces/RangeReadable.html) and [`FillReadable`](https://flowscripter.github.io/pluggable-io-framework-api/interfaces/FillReadable.html); writable handles
  are [`BufferProvider`](https://flowscripter.github.io/pluggable-io-framework-api/interfaces/BufferProvider.html) and [`ResumableWritable`](https://flowscripter.github.io/pluggable-io-framework-api/interfaces/ResumableWritable.html), so a native to native copy
  takes the engine's lease path and the reader fills the writer's buffers
  directly.
- Registers two zero-cost payload converters, `native[host]` to `js` and
  `js` to `native[host]`, so the registry can bridge this plugin to any `js`
  provider when no common kind exists.
- Locations, `getProperties` and `joinKey` behave exactly as in
  io-plugin-filesystem. `delete` removes a file natively. A read, `delete`
  or `getProperties` of a missing path fails with [`PermanentIOError`](https://flowscripter.github.io/pluggable-io-framework-api/classes/PermanentIOError.html), whose
  `cause` is the original error; other I/O errors are plain `Error`s. There is no listing,
  `setProperties`, container creation, multipart or direct transfer, so
  container and pattern targets are not supported.
- An optional `rootPath` in the provider config confines every method to a
  folder: a path that escapes it, also through a symlink, is rejected. See
  [Configuration](./README/configuration.md#provider-config).
- `getNativeLocator(path, { write? })` returns the entry's absolute local
  path, so a native tool (ffprobe, mediainfo, exiftool, ...) can open the file
  itself. See [Behaviour](./README/behaviour.md#native-locators).
- The native library for the platform is downloaded from the release on
  first use and installed only after its Sigstore provenance bundle is
  verified: it must be signed by this repository's release workflow and attest
  the library's sha256 digest. When the plugin is installed under
  `<root>/plugins/node_modules/` (as `flowscripter-io-cli plugin:add` does,
  into `~/.flowscripter-io-cli/plugins/node_modules`), the library goes to
  `<root>/lib` (`~/.flowscripter-io-cli/lib`); otherwise it goes to
  `~/.flowscripter/lib`, in a
  `flowscripter_io_plugin_filesystem_native/<version>/` folder for the plugin
  version. Later starts only compare the
  file's size, mtime and inode with those recorded at verification, and hash
  it again only when they differ.
- Upgrading the plugin downloads the new release's library even when an older
  one is installed. Once it is installed, the older version folders and any
  unversioned copy are removed (best effort), and the library's `version()`
  must match the plugin version or loading fails with an error naming both.
- The reference template for native providers: the ring, waker and handle
  model is generic and independent of the filesystem.

## Usage

Install the plugin from npm where a
[pluggable-io-framework](https://github.com/flowscripter/pluggable-io-framework)
host discovers plugins. `@flowscripter/pluggable-io-framework-api` is a peer
dependency: the host supplies it with [`registerSharedModules`](https://flowscripter.github.io/dynamic-plugin-framework/functions/registerSharedModules.html), and the plugin
declares that peer range in `sharedModules` (read at build time from
`package.json`), so errors such as
[`PermanentIOError`](https://flowscripter.github.io/pluggable-io-framework-api/classes/PermanentIOError.html) pass `instanceof` checks across the plugin boundary. With both filesystem plugins installed, the payload
kind selects the implementation (`registry` is a discovered
[`ProviderRegistry`](https://flowscripter.github.io/pluggable-io-framework/classes/ProviderRegistry.html)):

```typescript
const { source, dest, options } = await registry.createProvidersForTransfer(
  { protocol: "file", location: { path: "/data", filename: "in.bin" } },
  { protocol: "file", location: { path: "/data", filename: "out.bin" } },
  { kind: PayloadKind.Native },
);
await copy(source.provider, source.target, dest.provider, dest.target, options);
```

## Further Details

- [Configuration](./README/configuration.md)
- [Behaviour](./README/behaviour.md)
- [Development](./README/development.md)
- [API Documentation](https://flowscripter.github.io/io-plugin-filesystem-native/index.html)

## Design Records

- [Architecture decision records](design/adr/) for decisions specific to this repo
- [Change specs and plans](design/changes/) from the agentic development workflow

## License

MIT © Flowscripter
