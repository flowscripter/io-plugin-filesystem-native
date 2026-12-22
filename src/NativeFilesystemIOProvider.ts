import { mkdir } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import {
  type EntryProperties,
  type IOProvider,
  PayloadKind,
  type ResumeToken,
} from "@flowscripter/pluggable-io-framework-api";
import type { NativeFilesystemConfig } from "./schema/nativeFilesystemConfigSchema.ts";
import { encodePath, lastOpenError, native, OK } from "./lib.ts";
import { resolvePath } from "./resolvePath.ts";
import { createNativeReadableHandle } from "./stream/createNativeReadableHandle.ts";
import { createNativeWritableHandle } from "./stream/createNativeWritableHandle.ts";
import { statToProperties } from "./util/statToProperties.ts";
import { getNativeWaker } from "./waker/getNativeWaker.ts";

/**
 * Local filesystem provider whose reads and writes run on native threads and
 * carry `native` `host` payloads. Files can be read, written and deleted:
 * there is no listing, so container and pattern targets are not available.
 * Every path is resolved and sandboxed against `config.rootPath` via
 * {@link resolvePath}; omitted or `""` means no restriction.
 */
export class NativeFilesystemIOProvider implements IOProvider<PayloadKind.Native> {
  public readonly kind = PayloadKind.Native;

  public readonly rootPath: string;

  public constructor(private readonly config: NativeFilesystemConfig) {
    this.rootPath = config.rootPath ? resolve(config.rootPath) : "";
  }

  public async [Symbol.asyncDispose](): Promise<void> {}

  public joinKey(containerKey: string, name: string): string {
    return join(containerKey, name);
  }

  public async getProperties(path: string): Promise<EntryProperties> {
    return statToProperties(resolvePath(this.rootPath, path));
  }

  /**
   * Removes the file at `path`. A missing file fails with a
   * `PermanentIOError`, the same error a read of it gives.
   */
  public async delete(path: string): Promise<void> {
    const encoded = encodePath(resolvePath(this.rootPath, path));
    if (
      native.file_delete(encoded.ptr as never, BigInt(encoded.length)) !== OK
    ) {
      throw lastOpenError();
    }
  }

  public async getReadableStream(path: string) {
    return createNativeReadableHandle(
      resolvePath(this.rootPath, path),
      this.config,
      getNativeWaker(this.config.waker),
    );
  }

  public async getWritableStream(
    path: string,
    opts?: { resume?: ResumeToken },
  ) {
    return createNativeWritableHandle(
      resolvePath(this.rootPath, path),
      this.config,
      getNativeWaker(this.config.waker),
      opts?.resume,
    );
  }

  /**
   * The absolute local path of the entry, sandboxed like every other method.
   * With `write: true` the parent directory is created, as
   * `getWritableStream` does, so a native tool can create the file.
   * `expiresInSec` is ignored: a local path does not expire.
   */
  public async getNativeLocator(
    path: string,
    opts?: { write?: boolean; expiresInSec?: number },
  ): Promise<string | undefined> {
    const fullPath = resolvePath(this.rootPath, path);
    if (opts?.write) {
      await mkdir(dirname(fullPath), { recursive: true });
    }
    return fullPath;
  }
}
