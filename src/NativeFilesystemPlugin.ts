import {
  PLUGGABLE_IO_FRAMEWORK_PAYLOAD_CONVERTER_EXTENSION_POINT,
  PLUGGABLE_IO_FRAMEWORK_PROVIDER_FACTORY_EXTENSION_POINT,
} from "@flowscripter/pluggable-io-framework-api";
import type { ExtensionDescriptor, Plugin } from "@flowscripter/dynamic-plugin-framework/plugin";
import { nativeFilesystemIOProviderFactory } from "./NativeFilesystemIOProviderFactory.ts";
import { nativePayloadConverters } from "./nativePayloadConverter.ts";

const factoryDescriptor: ExtensionDescriptor = {
  extensionPoint: PLUGGABLE_IO_FRAMEWORK_PROVIDER_FACTORY_EXTENSION_POINT,
  factory: { create: () => Promise.resolve(nativeFilesystemIOProviderFactory) },
};

const converterDescriptors: ExtensionDescriptor[] = nativePayloadConverters.map((converter) => ({
  extensionPoint: PLUGGABLE_IO_FRAMEWORK_PAYLOAD_CONVERTER_EXTENSION_POINT,
  factory: { create: () => Promise.resolve(converter) },
}));

/**
 * Registers the native `file` provider factory and its two payload converters. The API package is
 * supplied by the host, so the plugin declares the version range it supports.
 */
const nativeFilesystemPlugin: Plugin = {
  extensionDescriptors: [factoryDescriptor, ...converterDescriptors],
  sharedModules: { "@flowscripter/pluggable-io-framework-api": "^3.1.18" },
};

export default nativeFilesystemPlugin;
