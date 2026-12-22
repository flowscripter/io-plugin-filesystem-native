import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  DefaultPluginManager,
  LocalFolderPluginRepository,
  NpmPluginRepository,
  registerSharedModules,
} from "@flowscripter/dynamic-plugin-framework";
import { copy, ProviderRegistry } from "@flowscripter/pluggable-io-framework";
import * as api from "@flowscripter/pluggable-io-framework-api";
import {
  PLUGGABLE_IO_FRAMEWORK_PAYLOAD_CONVERTER_EXTENSION_POINT,
  PLUGGABLE_IO_FRAMEWORK_PROVIDER_FACTORY_EXTENSION_POINT,
  PayloadKind,
} from "@flowscripter/pluggable-io-framework-api";
import packageJson from "../package.json";
import nativeFilesystemPlugin from "../src/NativeFilesystemPlugin.ts";
import { nativeFilesystemIOProviderFactory } from "../src/NativeFilesystemIOProviderFactory.ts";
import { nativePayloadConverters } from "../src/nativePayloadConverter.ts";
import { memoryStore } from "./fixtures/jsOnlyPlugin.ts";
import { sampleBytes } from "./fixtures/files.ts";

const packageRoot = resolve(import.meta.dir, "..");
const PACKAGE_JSON_NAMESPACE = "pluggable-io-framework";
const API_PACKAGE = "@flowscripter/pluggable-io-framework-api";

const apiPackageJson = (await Bun.file(
  join(packageRoot, "node_modules", API_PACKAGE, "package.json"),
).json()) as { version: string };
registerSharedModules({
  [API_PACKAGE]: { version: apiPackageJson.version, exports: api },
});

describe("nativeFilesystemPlugin", () => {
  test("registers the factory and both converters on their extension points", async () => {
    const descriptors = nativeFilesystemPlugin.extensionDescriptors;
    expect(descriptors.map((descriptor) => descriptor.extensionPoint)).toEqual([
      PLUGGABLE_IO_FRAMEWORK_PROVIDER_FACTORY_EXTENSION_POINT,
      PLUGGABLE_IO_FRAMEWORK_PAYLOAD_CONVERTER_EXTENSION_POINT,
      PLUGGABLE_IO_FRAMEWORK_PAYLOAD_CONVERTER_EXTENSION_POINT,
    ]);
    expect(await descriptors[0]?.factory.create()).toBe(
      nativeFilesystemIOProviderFactory,
    );
    expect(await descriptors[1]?.factory.create()).toBe(
      nativePayloadConverters[0],
    );
    expect(await descriptors[2]?.factory.create()).toBe(
      nativePayloadConverters[1],
    );
  });

  test("declares the API package as a shared module with the peer dependency range", () => {
    expect(nativeFilesystemPlugin.sharedModules).toEqual({
      [API_PACKAGE]: packageJson.peerDependencies[API_PACKAGE],
    });
  });
});

describe("dynamic loading and registry negotiation", () => {
  const nativeBundle = join(packageRoot, "dist", "index.js");
  const jsFilesystemBundle = join(
    packageRoot,
    "node_modules",
    "@flowscripter",
    "io-plugin-filesystem",
    "dist",
    "index.js",
  );
  const memoryPlugin = join(
    packageRoot,
    "tests",
    "fixtures",
    "jsOnlyPlugin.ts",
  );
  const data = sampleBytes(500_000);
  const memory = { protocol: "mem", location: { path: "target" } };
  const file = (path: string, filename: string) => ({
    protocol: "file",
    location: { path, filename },
  });
  let dataDir = "";
  let pluginFolder = "";

  async function createRegistry(plugins: string[]): Promise<ProviderRegistry> {
    const repository = new LocalFolderPluginRepository(
      pluginFolder,
      "manifest.json",
    );
    const all: Record<
      string,
      { bundlePath: string; extensionPoints: string[] }
    > = {
      native: {
        bundlePath: nativeBundle,
        extensionPoints: [
          PLUGGABLE_IO_FRAMEWORK_PROVIDER_FACTORY_EXTENSION_POINT,
          PLUGGABLE_IO_FRAMEWORK_PAYLOAD_CONVERTER_EXTENSION_POINT,
        ],
      },
      js: {
        bundlePath: jsFilesystemBundle,
        extensionPoints: [
          PLUGGABLE_IO_FRAMEWORK_PROVIDER_FACTORY_EXTENSION_POINT,
        ],
      },
      mem: {
        bundlePath: memoryPlugin,
        extensionPoints: [
          PLUGGABLE_IO_FRAMEWORK_PROVIDER_FACTORY_EXTENSION_POINT,
        ],
      },
    };
    await repository.writeManifest(
      plugins.map((id) => ({
        pluginId: id,
        ...all[id]!,
        name: id,
        version: "0.1.0",
      })),
    );
    const registry = new ProviderRegistry(
      new DefaultPluginManager([repository]),
    );
    await registry.discover();
    return registry;
  }

  // The tsc build can take well over Bun's default 5 s hook timeout on slow CI runners. The built
  // lib.js looks for the release build under dist/, so it loads the installed library or downloads
  // the release one; importing it here keeps that download inside this hook's timeout too.
  beforeAll(async () => {
    const build = Bun.spawnSync(["bun", "run", "build"], { cwd: packageRoot });
    if (build.exitCode !== 0) {
      throw new Error(
        `Plugin build failed: ${build.stdout.toString()}${build.stderr.toString()}`,
      );
    }
    await import(join(packageRoot, "dist", "src", "lib.js"));
    dataDir = await mkdtemp(join(tmpdir(), "native-fs-plugin-data-"));
    pluginFolder = await mkdtemp(join(tmpdir(), "native-fs-plugin-repo-"));
    await writeFile(join(dataDir, "source.bin"), data);
  }, 120_000);

  afterAll(async () => {
    if (dataDir) {
      await rm(dataDir, { recursive: true, force: true });
    }
    if (pluginFolder) {
      await rm(pluginFolder, { recursive: true, force: true });
    }
  });

  test("the built plugin keeps the API package as a bare import", async () => {
    const built = await readFile(
      join(packageRoot, "dist", "src", "NativeFilesystemPlugin.js"),
      "utf8",
    );
    expect(built).toContain(`from "${API_PACKAGE}"`);
  });

  test("the built plugin declares the API range from the peer dependency", async () => {
    const builtPlugin = (
      await import(
        join(packageRoot, "dist", "src", "NativeFilesystemPlugin.js")
      )
    ).default;
    expect(builtPlugin.sharedModules).toEqual({
      [API_PACKAGE]: packageJson.peerDependencies[API_PACKAGE],
    });
  });

  test("the loaded plugin registers the native factory and converters", async () => {
    const registry = await createRegistry(["native"]);
    expect(registry.getKinds("file")).toEqual([PayloadKind.Native]);
    expect(registry.getConverters().length).toBe(2);
  });

  test("with both file factories installed, auto picks js and native picks this plugin", async () => {
    const registry = await createRegistry(["js", "native"]);
    expect(registry.getKinds("file").sort()).toEqual([
      PayloadKind.Js,
      PayloadKind.Native,
    ]);

    const auto = await registry.createProvidersForTransfer(
      file(dataDir, "source.bin"),
      file(dataDir, "auto.bin"),
    );
    expect(auto.source.provider.kind).toBe(PayloadKind.Js);
    await auto.source.provider[Symbol.asyncDispose]();
    await auto.dest.provider[Symbol.asyncDispose]();

    const native = await registry.createProvidersForTransfer(
      file(dataDir, "source.bin"),
      file(dataDir, "native.bin"),
      { kind: PayloadKind.Native },
    );
    expect(native.source.provider.kind).toBe(PayloadKind.Native);
    expect(native.dest.provider.kind).toBe(PayloadKind.Native);
    const result = await copy(
      native.source.provider,
      native.source.target,
      native.dest.provider,
      native.dest.target,
      { ...native.options, directTransfer: false },
    );
    expect(result.bytes).toBe(data.length);
    expect(new Uint8Array(await readFile(join(dataDir, "native.bin")))).toEqual(
      data,
    );
  });

  test("an explicit native kind with a protocol that has no native factory fails", async () => {
    const registry = await createRegistry(["native", "mem"]);
    await expect(
      registry.createProvidersForTransfer(file(dataDir, "source.bin"), memory, {
        kind: PayloadKind.Native,
      }),
    ).rejects.toThrow();
  });

  test("with only this plugin native, the registered converter bridges to a js protocol", async () => {
    const registry = await createRegistry(["native", "mem"]);
    const transfer = await registry.createProvidersForTransfer(
      file(dataDir, "source.bin"),
      memory,
    );
    expect(transfer.source.provider.kind).toBe(PayloadKind.Native);
    expect(transfer.dest.provider.kind).toBe(PayloadKind.Js);
    expect(transfer.options.converter).toBeDefined();
    const result = await copy(
      transfer.source.provider,
      transfer.source.target,
      transfer.dest.provider,
      transfer.dest.target,
      { ...transfer.options, directTransfer: false },
    );
    expect(result.bytes).toBe(data.length);
    expect(memoryStore.get("target")).toEqual(data);
  });
});

describe("NpmPluginRepository discovery", () => {
  let nodeModulesPath: string;

  beforeAll(async () => {
    nodeModulesPath = await mkdtemp(
      join(tmpdir(), "io-plugin-filesystem-native-npm-repo-"),
    );
    await mkdir(join(nodeModulesPath, "@flowscripter"), { recursive: true });
    await symlink(
      packageRoot,
      join(nodeModulesPath, "@flowscripter", "io-plugin-filesystem-native"),
      "junction",
    );
  });

  afterAll(async () => {
    await rm(nodeModulesPath, { recursive: true, force: true });
  });

  test("finds the factory and converters via the packageJsonNamespace field", async () => {
    const repository = new NpmPluginRepository({
      nodeModulesPath,
      packageJsonNamespace: PACKAGE_JSON_NAMESPACE,
    });
    const registry = new ProviderRegistry(
      new DefaultPluginManager([repository]),
    );
    await registry.discover();
    expect(registry.getKinds("file")).toEqual([PayloadKind.Native]);
    expect(registry.getConverters().length).toBe(2);
  });
});

describe("npm package contents", () => {
  test("ships the compiled entry point and declarations and no bundle", () => {
    const build = Bun.spawnSync(["bun", "run", "build"], { cwd: packageRoot });
    expect(build.exitCode).toBe(0);
    const pack = Bun.spawnSync(["npm", "pack", "--dry-run", "--json"], {
      cwd: packageRoot,
    });
    expect(pack.exitCode).toBe(0);
    const [result] = JSON.parse(pack.stdout.toString()) as [
      { files: { path: string }[] },
    ];
    const paths = result.files.map((entry) => entry.path);
    expect(paths).toContain("dist/index.js");
    expect(paths).toContain("dist/index.d.ts");
    expect(paths).toContain("dist/src/NativeFilesystemPlugin.d.ts");
    expect(paths).toContain("index.ts");
    expect(paths).not.toContain("dist/bundle.js");
  }, 120_000);

  test("declares the API package as a peer dependency", () => {
    const manifest = packageJson as unknown as Record<
      string,
      Record<string, string> | undefined
    >;
    expect(manifest["peerDependencies"]?.[API_PACKAGE]).toBeDefined();
    expect(manifest["dependencies"]?.[API_PACKAGE]).toBeUndefined();
  });
});

describe("package.json plugin discovery metadata", () => {
  test("keywords includes the packageJsonNamespace", () => {
    expect(packageJson.keywords).toContain(PACKAGE_JSON_NAMESPACE);
  });

  test("declares both extension points under the packageJsonNamespace field", () => {
    const namespaceData = (
      packageJson as unknown as Record<string, { extensionPoints?: string[] }>
    )[PACKAGE_JSON_NAMESPACE];
    expect(namespaceData?.extensionPoints).toEqual([
      PLUGGABLE_IO_FRAMEWORK_PROVIDER_FACTORY_EXTENSION_POINT,
      PLUGGABLE_IO_FRAMEWORK_PAYLOAD_CONVERTER_EXTENSION_POINT,
    ]);
  });
});
