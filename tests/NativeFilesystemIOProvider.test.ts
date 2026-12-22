import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdir, readFile, symlink, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { copy } from "@flowscripter/pluggable-io-framework";
import { filesystemIOProviderFactory } from "@flowscripter/io-plugin-filesystem";
import {
  type Item,
  PayloadKind,
  PermanentIOError,
} from "@flowscripter/pluggable-io-framework-api";
import { NativeFilesystemIOProvider } from "../src/NativeFilesystemIOProvider.ts";
import { nativeFilesystemConfigSchema } from "../src/schema/nativeFilesystemConfigSchema.ts";
import { nativeToJsPayloadConverter } from "../src/nativePayloadConverter.ts";
import { createTempDir, sampleBytes } from "./fixtures/files.ts";

const context = {
  resolver: {
    createProviderForLocation: () => Promise.reject(new Error("unused")),
  },
};

async function readFirstItem(
  provider: NativeFilesystemIOProvider,
  path: string,
): Promise<void> {
  const handle = await provider.getReadableStream(path);
  const reader = (
    handle.stream as ReadableStream<Item<PayloadKind.Native>>
  ).getReader();
  const { value } = await reader.read();
  value?.payload.release();
  await reader.cancel();
}

describe("NativeFilesystemIOProvider", () => {
  let dir: string;
  let cleanup: () => Promise<void>;
  const data = sampleBytes(3 * 1024 * 1024 + 123);

  beforeAll(async () => {
    ({ dir, cleanup } = await createTempDir());
    await writeFile(join(dir, "source.bin"), data);
  });

  afterAll(async () => {
    await cleanup();
  });

  test("reports properties and joins keys", async () => {
    const provider = new NativeFilesystemIOProvider(
      nativeFilesystemConfigSchema.parse({}),
    );
    expect(provider.kind).toBe(PayloadKind.Native);
    expect((await provider.getProperties(join(dir, "source.bin"))).size).toBe(
      data.length,
    );
    expect((await provider.getProperties(dir)).isContainer).toBe(true);
    expect(provider.joinKey("/a", "b")).toBe(join("/a", "b"));
    await provider[Symbol.asyncDispose]();
  });

  test("delete removes a file and a following read fails as not found", async () => {
    const provider = new NativeFilesystemIOProvider(
      nativeFilesystemConfigSchema.parse({}),
    );
    const path = join(dir, "to-delete.bin");
    await writeFile(path, sampleBytes(1024));
    await provider.delete(path);
    expect(existsSync(path)).toBe(false);
    const readError = await readFirstItem(provider, path).catch(
      (error: unknown) => error,
    );
    expect(readError).toBeInstanceOf(PermanentIOError);
    expect((readError as Error).message).toContain(path);
  });

  test("read of a missing file fails with PermanentIOError caused by the native error", async () => {
    const provider = new NativeFilesystemIOProvider(
      nativeFilesystemConfigSchema.parse({}),
    );
    const path = join(dir, "missing-read.bin");
    const readError = await readFirstItem(provider, path).catch(
      (error: unknown) => error,
    );
    expect(readError).toBeInstanceOf(PermanentIOError);
    const cause = (readError as Error).cause;
    expect(cause).toBeInstanceOf(Error);
    expect(cause).not.toBeInstanceOf(PermanentIOError);
    expect((cause as Error).message).toBe((readError as Error).message);
    expect((readError as Error).message).toContain(path);
  });

  test("range read and readInto of a missing file fail with PermanentIOError", async () => {
    const provider = new NativeFilesystemIOProvider(
      nativeFilesystemConfigSchema.parse({}),
    );
    const handle = await provider.getReadableStream(
      join(dir, "missing-range.bin"),
    );
    const range = await handle.readRange(0, 16);
    const rangeError = await range
      .getReader()
      .read()
      .catch((error: unknown) => error);
    expect(rangeError).toBeInstanceOf(PermanentIOError);
    const lease = { ptr: 0, length: 0 } as never;
    const fillError = await handle
      .readInto(lease)
      .catch((error: unknown) => error);
    expect(fillError).toBeInstanceOf(PermanentIOError);
  });

  test("delete of a missing file fails with PermanentIOError, the same error as a read", async () => {
    const provider = new NativeFilesystemIOProvider(
      nativeFilesystemConfigSchema.parse({}),
    );
    const path = join(dir, "missing.bin");
    const readError = await readFirstItem(provider, path).catch(
      (error: unknown) => error,
    );
    const deleteError = await provider
      .delete(path)
      .catch((error: unknown) => error);
    expect(deleteError).toBeInstanceOf(PermanentIOError);
    expect((deleteError as Error).cause).toBeInstanceOf(Error);
    expect((deleteError as Error).cause).not.toBeInstanceOf(PermanentIOError);
    expect((deleteError as Error).message).toBe((readError as Error).message);
    expect((deleteError as Error).message).toContain(path);
  });

  test("getProperties of a missing path fails with PermanentIOError caused by the stat error", async () => {
    const provider = new NativeFilesystemIOProvider(
      nativeFilesystemConfigSchema.parse({}),
    );
    const error = await provider
      .getProperties(join(dir, "missing-props.bin"))
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(PermanentIOError);
    expect(((error as Error).cause as NodeJS.ErrnoException).code).toBe(
      "ENOENT",
    );
  });

  test("other open and delete errors are not PermanentIOError", async () => {
    const provider = new NativeFilesystemIOProvider(
      nativeFilesystemConfigSchema.parse({}),
    );
    const readError = await readFirstItem(provider, dir).catch(
      (error: unknown) => error,
    );
    expect(readError).toBeInstanceOf(Error);
    expect(readError).not.toBeInstanceOf(PermanentIOError);
    const deleteError = await provider
      .delete(dir)
      .catch((error: unknown) => error);
    expect(deleteError).toBeInstanceOf(Error);
    expect(deleteError).not.toBeInstanceOf(PermanentIOError);
  });

  test("getNativeLocator returns the absolute path of an existing entry for reading", async () => {
    const provider = new NativeFilesystemIOProvider(
      nativeFilesystemConfigSchema.parse({}),
    );
    const path = join(dir, "source.bin");
    const locator = await provider.getNativeLocator(path);
    expect(locator).toBe(path);
    expect(new Uint8Array(await readFile(locator!))).toEqual(data);
  });

  test("getNativeLocator for reading creates nothing", async () => {
    const provider = new NativeFilesystemIOProvider(
      nativeFilesystemConfigSchema.parse({}),
    );
    const path = join(dir, "locator-read", "missing.bin");
    expect(await provider.getNativeLocator(path)).toBe(path);
    expect(existsSync(join(dir, "locator-read"))).toBe(false);
  });

  test("getNativeLocator with write creates the parent directory and returns a writable path", async () => {
    const provider = new NativeFilesystemIOProvider(
      nativeFilesystemConfigSchema.parse({}),
    );
    const path = join(dir, "locator-write", "sub", "out.bin");
    const locator = await provider.getNativeLocator(path, { write: true });
    expect(locator).toBe(path);
    expect(existsSync(path)).toBe(false);
    await writeFile(locator!, "written");
    expect((await provider.getProperties(path)).size).toBe(7);
  });

  test("getNativeLocator resolves relative paths and parent segments like the other methods", async () => {
    const provider = new NativeFilesystemIOProvider(
      nativeFilesystemConfigSchema.parse({}),
    );
    const path = join(dir, "source.bin");
    for (const key of [
      relative(process.cwd(), path),
      `${dir}/sub/../source.bin`,
    ]) {
      expect(await provider.getNativeLocator(key)).toBe(path);
      expect((await provider.getProperties(key)).size).toBe(data.length);
    }
  });

  describe("with a rootPath", () => {
    let root: string;
    let outsideFile: string;
    let provider: NativeFilesystemIOProvider;

    beforeAll(async () => {
      root = join(dir, "root");
      outsideFile = join(dir, "outside", "secret.bin");
      await mkdir(root);
      await mkdir(join(dir, "outside"));
      await writeFile(outsideFile, "secret");
      await symlink(
        join(dir, "outside"),
        join(root, "link"),
        process.platform === "win32" ? "junction" : undefined,
      );
      provider = new NativeFilesystemIOProvider(
        nativeFilesystemConfigSchema.parse({ rootPath: root }),
      );
    });

    test("resolves relative and absolute paths within the root in every method", async () => {
      const path = join(root, "sub", "a.bin");
      expect(
        await provider.getNativeLocator("sub/a.bin", { write: true }),
      ).toBe(path);
      const source = await new NativeFilesystemIOProvider(
        nativeFilesystemConfigSchema.parse({}),
      ).getReadableStream(join(dir, "source.bin"));
      const sink = await provider.getWritableStream("sub/a.bin");
      await (source.stream as ReadableStream<Item<PayloadKind.Native>>).pipeTo(
        sink.stream as WritableStream<Item<PayloadKind.Native>>,
      );
      expect(new Uint8Array(await readFile(path))).toEqual(data);
      expect(await provider.getNativeLocator(path)).toBe(path);
      expect((await provider.getProperties("sub/a.bin")).size).toBe(
        data.length,
      );
      await readFirstItem(provider, "sub/a.bin");
      await provider.delete("sub/a.bin");
      expect(existsSync(path)).toBe(false);
    });

    for (const [name, escape] of [
      ["a parent segment", () => "../outside/secret.bin"],
      ["an absolute path", () => outsideFile],
      ["a symlink", () => "link/secret.bin"],
    ] as const) {
      test(`rejects ${name} that escapes the root in every method`, async () => {
        const path = escape();
        for (const call of [
          () => provider.getProperties(path),
          () => provider.delete(path),
          () => provider.getReadableStream(path),
          () => provider.getWritableStream(path),
          () => provider.getNativeLocator(path),
          () => provider.getNativeLocator(path, { write: true }),
        ] as (() => Promise<unknown>)[]) {
          await expect(call()).rejects.toThrow(/outside provider root/);
        }
        expect(await readFile(outsideFile, "utf8")).toBe("secret");
      });
    }

    test("a rejected write locator creates no directory outside the root", async () => {
      await expect(
        provider.getNativeLocator("../new/out.bin", { write: true }),
      ).rejects.toThrow(/outside provider root/);
      expect(existsSync(join(dir, "new"))).toBe(false);
    });
  });

  test("does not implement listing, setting properties or multipart", () => {
    const provider = new NativeFilesystemIOProvider(
      nativeFilesystemConfigSchema.parse({}),
    );
    const optional = provider as unknown as Record<string, unknown>;
    for (const name of [
      "list",
      "setProperties",
      "createContainer",
      "getMultipartWriter",
      "canDirectTransfer",
    ]) {
      expect(optional[name]).toBeUndefined();
    }
  });

  for (const waker of ["callback", "worker"] as const) {
    test(`copies native to native through the lease path (waker ${waker})`, async () => {
      const provider = new NativeFilesystemIOProvider(
        nativeFilesystemConfigSchema.parse({ chunkSize: 65536, waker }),
      );
      const result = await copy(
        provider,
        { kind: "entry", key: join(dir, "source.bin") },
        provider,
        { kind: "entry", key: join(dir, `lease-${waker}.bin`) },
        { directTransfer: false },
      );
      expect(result.bytes).toBe(data.length);
      expect(result.path).toContain("lease");
      expect(
        new Uint8Array(await readFile(join(dir, `lease-${waker}.bin`))),
      ).toEqual(data);
    });

    test(`copies native to native by pushing items (waker ${waker})`, async () => {
      const provider = new NativeFilesystemIOProvider(
        nativeFilesystemConfigSchema.parse({ chunkSize: 65536, waker }),
      );
      const source = await provider.getReadableStream(join(dir, "source.bin"));
      const sink = await provider.getWritableStream(
        join(dir, `push-${waker}.bin`),
      );
      await (source.stream as ReadableStream<Item<PayloadKind.Native>>).pipeTo(
        sink.stream as WritableStream<Item<PayloadKind.Native>>,
      );
      expect(
        new Uint8Array(await readFile(join(dir, `push-${waker}.bin`))),
      ).toEqual(data);
    });
  }

  test("cancelling a read stream with a pending read ends it cleanly", async () => {
    const provider = new NativeFilesystemIOProvider(
      nativeFilesystemConfigSchema.parse({ chunkSize: 65536 }),
    );
    const source = await provider.getReadableStream(join(dir, "source.bin"));
    const reader = (
      source.stream as ReadableStream<Item<PayloadKind.Native>>
    ).getReader();
    const first = await reader.read();
    first.value?.payload.release();
    const pending = reader.read();
    await reader.cancel();
    const result = await pending;
    if (!result.done) {
      result.value.payload.release();
    }
    await provider[Symbol.asyncDispose]();
  });

  test("copies native to js with the converter", async () => {
    const native = new NativeFilesystemIOProvider(
      nativeFilesystemConfigSchema.parse({}),
    );
    const js = await filesystemIOProviderFactory.createProvider(
      filesystemIOProviderFactory.configSchema.parse({}),
      context,
    );
    const result = await copy(
      native,
      { kind: "entry", key: join(dir, "source.bin") },
      js,
      { kind: "entry", key: join(dir, "native-to-js.bin") },
      { directTransfer: false, converter: nativeToJsPayloadConverter },
    );
    expect(result.bytes).toBe(data.length);
    expect(
      new Uint8Array(await readFile(join(dir, "native-to-js.bin"))),
    ).toEqual(data);
  });

  test("keeps the event loop responsive during a large copy", async () => {
    const big = join(dir, "big.bin");
    await writeFile(big, new Uint8Array(128 * 1024 * 1024));
    const provider = new NativeFilesystemIOProvider(
      nativeFilesystemConfigSchema.parse({}),
    );
    let ticks = 0;
    const timer = setInterval(() => (ticks += 1), 5);
    const started = performance.now();
    await copy(
      provider,
      { kind: "entry", key: big },
      provider,
      { kind: "entry", key: join(dir, "big-copy.bin") },
      { directTransfer: false },
    );
    clearInterval(timer);
    const elapsed = performance.now() - started;
    expect(ticks).toBeGreaterThan(Math.min(5, elapsed / 5 / 4));
  });
});
