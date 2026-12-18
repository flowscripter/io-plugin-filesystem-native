# Configuration

## Provider Config

- `chunkSize`: the size in bytes of each buffer the native reader produces and
  each lease buffer the native writer hands out. Defaults to 1 MiB.
- `depth`: the number of buffers in flight per handle, which is the size of
  the ring. Defaults to 4. It is also the writer's `maxOutstanding`.
- `waker`: how the native I/O threads notify the JS thread, `"callback"`
  (default) or `"worker"`.
- `rootPath`: optional folder that confines the provider, as in
  io-plugin-filesystem. Every path passed to a provider method is resolved
  against it, and a path that escapes it, through `..`, an absolute path or a
  symlink, is rejected. Omitted or `""` means no restriction.

Locations parsed from strings, and the CLI, use the defaults, so they are
unrestricted.

## Location

The location schema has exactly the fields of the io-plugin-filesystem
location, as the registry requires of every factory sharing a protocol:

- `path`: defaults to `/`.
- `filename`: addresses a single entry. Mutually exclusive with `pattern`.
- `pattern`: a glob, which this plugin cannot serve because it has no listing.

## Wakers

- [`CallbackWaker`](https://flowscripter.github.io/io-plugin-filesystem-native/classes/CallbackWaker.html) registers one thread-safe `JSCallback` per library. The Rust
  thread calls it with the handle id when a handle goes from empty or full to
  ready, but only when a JS waiter is registered for that handle. Thread-safe
  callbacks are marked experimental by Bun.
- [`WorkerWaker`](https://flowscripter.github.io/io-plugin-filesystem-native/classes/WorkerWaker.html) runs one shared Worker per library, parked in a blocking
  native [`wait_any`](https://docs.rs/flowscripter_io_plugin_filesystem_native/latest/flowscripter_io_plugin_filesystem_native/fn.wait_any.html) call and posting back the id of each ready handle. It does
  not depend on experimental Bun features.

Use one waker kind at a time within a process: both share the library's single
notification channel.
