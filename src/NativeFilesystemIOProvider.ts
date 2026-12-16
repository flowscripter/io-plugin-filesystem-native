import { mkdir } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import {
  type EntryProperties,
  type IOProvider,
  PayloadKind,
  type ResumeToken,
} from "@flowscripter/pluggable-io-framework-api";
import type { NativeFilesystemConfig } from "./schema/nativeFilesystemConfigSchema.ts";
import { encodePath, lastError, native, OK } from "./lib.ts";
import { createNativeReadableHandle } from "./stream/createNativeReadableHandle.ts";
import { createNativeWritableHandle } from "./stream/createNativeWritableHandle.ts";
import { statToProperties } from "./util/statToProperties.ts";
import { getNativeWaker } from "./waker/getNativeWaker.ts";

/**
 * Local filesystem provider whose reads and writes run on native threads and
 * carry `native` `host` payloads. Files can be read, written and deleted:
 * there is no listing, so container and pattern targets are not available.
 */
export class NativeFilesystemIOProvider implements IOProvider<PayloadKind.Native> {
  public readonly kind = PayloadKind.Native;

  public constructor(private readonly config: NativeFilesystemConfig) {}

  public async [Symbol.asyncDispose](): Promise<void> {}

  public joinKey(containerKey: string, name: string): string {
    return join(containerKey, name);
  }

  public async getProperties(path: string): Promise<EntryProperties> {
    return statToProperties(resolve(path));
  }

  /**
   * Removes the file at `path`. A missing file fails with the same error a
   * read of it gives.
   */
  public async delete(path: string): Promise<void> {
    const encoded = encodePath(resolve(path));
    if (native.file_delete(encoded.ptr as never, BigInt(encoded.length)) !== OK) {
      throw new Error(lastError());
    }
  }

  public async getReadableStream(path: string) {
    return createNativeReadableHandle(
      resolve(path),
      this.config,
      getNativeWaker(this.config.waker),
    );
  }

  public async getWritableStream(path: string, opts?: { resume?: ResumeToken }) {
    return createNativeWritableHandle(
      resolve(path),
      this.config,
      getNativeWaker(this.config.waker),
      opts?.resume,
    );
  }

  /**
   * The absolute local path of the entry, resolved like in every other method.
   * With `write: true` the parent directory is created, as
   * `getWritableStream` does, so a native tool can create the file.
   * `expiresInSec` is ignored: a local path does not expire.
   */
  public async getNativeLocator(
    path: string,
    opts?: { write?: boolean; expiresInSec?: number },
  ): Promise<string | undefined> {
    const fullPath = resolve(path);
    if (opts?.write) {
      await mkdir(dirname(fullPath), { recursive: true });
    }
    return fullPath;
  }
}
