import path from "node:path";
import { FFIType, ptr } from "bun:ffi";
import { PermanentIOError } from "@flowscripter/pluggable-io-framework-api";
import {
  getLibPath,
  loadLibrary,
  type LoadLibraryOptions,
} from "@flowscripter/bun-ffi-loader";
import packageJson from "../package.json";

const LIB_NAME = "flowscripter_io_plugin_filesystem_native";

/**
 * The package's own release build is used before the installed or downloaded copy. A download is
 * installed only if its Sigstore provenance bundle (`<asset>.sigstore.json`) verifies, was signed
 * by the org's shared `release-bun-rust-library.yml` workflow for this repository, and attests the
 * library's sha256 digest. The installed copy is checked against that stored digest. `moduleDir` lets the loader
 * install the library into `<root>/lib` when this package is installed under
 * `<root>/plugins/node_modules/`, and into `~/.flowscripter/lib` otherwise, in a
 * `<LIB_NAME>/<version>/` folder for this package version. An installed copy's `version()` must
 * return the package version.
 */
export const loaderOptions: LoadLibraryOptions = {
  baseUri: packageJson.ffiLibBaseUri,
  releaseDir: path.join(import.meta.dir, "..", "target", "release"),
  moduleDir: import.meta.dir,
  verifyProvenance: {
    repository: "flowscripter/io-plugin-filesystem-native",
    workflow:
      "flowscripter/.github/.github/workflows/release-bun-rust-library.yml",
  },
  version: packageJson.version,
};

const libPath = await getLibPath(LIB_NAME, loaderOptions);

export const { symbols: native } = await loadLibrary(
  LIB_NAME,
  {
    reader_open: {
      args: [
        FFIType.ptr,
        FFIType.u64,
        FFIType.u64,
        FFIType.u64,
        FFIType.u64,
        FFIType.u64,
        FFIType.u32,
      ],
      returns: FFIType.u32,
    },
    reader_try_next: {
      args: [FFIType.u32, FFIType.ptr, FFIType.ptr, FFIType.ptr],
      returns: FFIType.i32,
    },
    reader_submit_into: {
      args: [FFIType.u32, FFIType.ptr, FFIType.u64],
      returns: FFIType.i32,
    },
    reader_try_complete: {
      args: [FFIType.u32, FFIType.ptr],
      returns: FFIType.i32,
    },
    reader_close: { args: [FFIType.u32], returns: FFIType.void },
    buffer_free: { args: [FFIType.ptr, FFIType.u64], returns: FFIType.void },
    buffer_gc_deallocator: {
      args: [FFIType.ptr, FFIType.u64],
      returns: FFIType.void,
    },
    writer_open: {
      args: [FFIType.ptr, FFIType.u64, FFIType.u64, FFIType.u64, FFIType.u32],
      returns: FFIType.u32,
    },
    writer_try_acquire: {
      args: [FFIType.u32, FFIType.ptr, FFIType.ptr],
      returns: FFIType.i32,
    },
    writer_commit: {
      args: [FFIType.u32, FFIType.ptr, FFIType.u64],
      returns: FFIType.i32,
    },
    writer_release: { args: [FFIType.u32, FFIType.ptr], returns: FFIType.void },
    writer_write: {
      args: [FFIType.u32, FFIType.ptr, FFIType.u64],
      returns: FFIType.i32,
    },
    writer_committed: { args: [FFIType.u32], returns: FFIType.u64_fast },
    writer_close: { args: [FFIType.u32], returns: FFIType.i32 },
    writer_abort: { args: [FFIType.u32], returns: FFIType.void },
    writer_free: { args: [FFIType.u32], returns: FFIType.void },
    file_delete: { args: [FFIType.ptr, FFIType.u64], returns: FFIType.i32 },
    set_ready_callback: { args: [FFIType.ptr], returns: FFIType.void },
    wait_any: { args: [], returns: FFIType.u32 },
    waker_shutdown: { args: [], returns: FFIType.void },
    last_error: { args: [FFIType.ptr, FFIType.u64], returns: FFIType.u64_fast },
    last_error_not_found: { args: [], returns: FFIType.u32 },
    version: { args: [], returns: FFIType.cstring },
  },
  loaderOptions,
);

export { libPath };

/** Result codes shared by the non-blocking entry points. */
export const EOF = 0;
export const OK = 1;
export const WOULD_BLOCK = 2;
export const ERROR = -1;

/** Passed as the end of a read to read to the end of the file. */
export const READ_TO_END = 0xffffffffffffffffn;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** A UTF-8 encoded path, kept alive alongside its length. */
export function encodePath(path: string): {
  bytes: Uint8Array;
  ptr: number;
  length: number;
} {
  const bytes = encoder.encode(path);
  return {
    bytes,
    ptr: ptr(bytes.length === 0 ? new Uint8Array(1) : bytes),
    length: bytes.length,
  };
}

/** The message of the last error reported by the native library. */
export function lastError(): string {
  const length = Number(native.last_error(null, 0n));
  if (length === 0) {
    return "unknown native error";
  }
  const buffer = new Uint8Array(length);
  native.last_error(ptr(buffer), BigInt(length));
  return decoder.decode(buffer);
}

/**
 * An error for the last failed open or delete: a `PermanentIOError` when the
 * file does not exist, with the native error as its `cause`, otherwise the
 * native error itself.
 */
export function lastOpenError(): Error {
  const error = new Error(lastError());
  if (native.last_error_not_found() === 1) {
    return new PermanentIOError(error.message, { cause: error });
  }
  return error;
}
