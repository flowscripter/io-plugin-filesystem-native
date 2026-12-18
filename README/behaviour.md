# Behaviour

## I/O Model

Each reader or writer handle owns one Rust thread and a bounded ring of
buffers. JS calls only non-blocking entry points that return a buffer, end of
file, an error or [`WOULD_BLOCK`](https://docs.rs/flowscripter_io_plugin_filesystem_native/latest/flowscripter_io_plugin_filesystem_native/fs/constant.WOULD_BLOCK.html). On [`WOULD_BLOCK`](https://docs.rs/flowscripter_io_plugin_filesystem_native/latest/flowscripter_io_plugin_filesystem_native/fs/constant.WOULD_BLOCK.html) the native side records that
a JS waiter exists, and the JS side awaits the waker until the I/O thread
reports the handle ready.

```mermaid
sequenceDiagram
    participant JS as JS thread
    participant Ring as Handle ring
    participant IO as Rust I/O thread
    JS->>Ring: reader_try_next
    Ring-->>JS: WOULD_BLOCK (waiter registered)
    JS->>JS: await waker.ready(handle)
    IO->>Ring: push buffer
    IO-->>JS: ready notification
    JS->>Ring: reader_try_next
    Ring-->>JS: buffer pointer, length, capacity
```

## Reading

- The stream yields [`NativePayload`](https://flowscripter.github.io/pluggable-io-framework-api/interfaces/NativePayload.html) items on the `host` domain. Each item is
  one buffer read from the file, which costs one copy from the page cache.
- `release()` returns the buffer to the Rust allocator and is idempotent.
- `readRange(start, end)` opens an independent reader over the range with an
  exclusive `end` clamped to the end of the file.
- `readInto(lease)` has the reader thread read directly into the lease buffer.

## Writing

- The stream copies each item into the writer's queue and then releases it, so
  a writer applies backpressure by waiting when the queue is full.
- Aborting the stream, or a failed write, releases every item still waiting in
  the stream's queue as well, so the stream owns each item once it is written.
- `acquire()` leases one of the writer's own buffers. Committing queues it for
  writing, and releasing without committing returns it to the pool.
- `resumeToken()` reports the bytes written, plus the start offset. Resuming
  reopens the file for append from its current size, reported as `startOffset`.

## Deleting

- `delete(path)` removes the file synchronously through the native library;
  it needs no I/O thread or waker.
- A failure throws with the message `<path>: <OS error>`, the same message a
  read of that path fails with.
- A missing file, on `delete` or when a read opens the file (stream,
  `readRange` or `readInto`), throws [`PermanentIOError`](https://flowscripter.github.io/pluggable-io-framework-api/classes/PermanentIOError.html) from
  `@flowscripter/pluggable-io-framework-api`, with the native `Error` as its
  `cause`. Any other failure throws a plain `Error`.
- Directories are not removed: deleting one fails with the OS error.

## Properties

- `getProperties(path)` stats the path with `node:fs`. A missing path
  (`ENOENT`) throws [`PermanentIOError`](https://flowscripter.github.io/pluggable-io-framework-api/classes/PermanentIOError.html) with the `stat` error as its `cause`,
  as io-plugin-filesystem does. Any other failure throws the `stat` error
  unchanged.

## Native Locators

- `getNativeLocator(path)` returns the absolute local path, resolved exactly
  as the other methods resolve it. It doesn't check that the file exists.
- With `write: true` the parent directory is created first, as for a writable
  stream, and the returned path is where the tool should write.
- `expiresInSec` is ignored, since a local path does not expire.
- With a `rootPath`, a path that escapes the root is rejected, as in every
  other method. The native tool itself is not confined to the root.

## Payload Converters

- `native[host]` to `js` views a buffer from this plugin in place, and
  ownership moves to the garbage collector, which frees it through a native
  deallocator. The source payload is not released again. A payload from another
  source is copied and released.
- `js` to `native[host]` points at the bytes of the existing `Uint8Array` and
  keeps it referenced until `release()`.
