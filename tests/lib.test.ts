import { describe, expect, test } from "bun:test";
import { suffix } from "bun:ffi";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import packageJson from "../package.json";
import {
  encodePath,
  EOF,
  ERROR,
  lastError,
  libPath,
  loaderOptions,
  native,
  OK,
  READ_TO_END,
  WOULD_BLOCK,
} from "../src/lib.ts";

describe("lib", () => {
  test("exposes the result codes", () => {
    expect([EOF, OK, WOULD_BLOCK, ERROR]).toEqual([0, 1, 2, -1]);
    expect(READ_TO_END).toBe(2n ** 64n - 1n);
  });

  test("loads the package's own release build when present, else this version's installed copy", () => {
    const name = "flowscripter_io_plugin_filesystem_native";
    const libName = buildLocalLibName(name, suffix);
    const releasePath = join(
      import.meta.dir,
      "..",
      "target",
      "release",
      libName,
    );
    expect(libPath).toBe(
      existsSync(releasePath)
        ? releasePath
        : join(
            homedir(),
            ".flowscripter",
            "lib",
            name,
            packageJson.version,
            libName,
          ),
    );
    expect(typeof native.reader_open).toBe("function");
  });

  test("passes the package's own folder as moduleDir", () => {
    expect(loaderOptions.moduleDir).toBe(join(import.meta.dir, "..", "src"));
  });

  test("verifies the installed and downloaded library", () => {
    expect(loaderOptions.verifyProvenance).toEqual({
      repository: "flowscripter/io-plugin-filesystem-native",
      workflow:
        "flowscripter/.github/.github/workflows/release-bun-rust-library.yml",
    });
    expect(loaderOptions.verifySha256).toBeUndefined();
  });

  test("expects the package version", () => {
    expect(loaderOptions.version).toBe(packageJson.version);
  });

  test("the library's version() returns the package version", () => {
    expect(String(native.version())).toBe(packageJson.version);
  });

  test("encodePath encodes UTF-8 and reports the byte length", () => {
    const encoded = encodePath("/tmp/é");
    expect(encoded.length).toBe(Buffer.byteLength("/tmp/é"));
    expect(new TextDecoder().decode(encoded.bytes)).toBe("/tmp/é");
  });

  test("encodePath accepts an empty path", () => {
    expect(encodePath("").length).toBe(0);
  });

  test("lastError describes a failed open", () => {
    const path = encodePath("/nonexistent/native-test");
    expect(
      native.reader_open(
        path.ptr as never,
        BigInt(path.length),
        0n,
        READ_TO_END,
        16n,
        2n,
        0,
      ),
    ).toBe(0);
    expect(lastError()).toContain("/nonexistent/native-test");
  });
});

function buildLocalLibName(libName: string, libSuffix: string): string {
  return libSuffix === "dll" ? `${libName}.dll` : `lib${libName}.${libSuffix}`;
}
