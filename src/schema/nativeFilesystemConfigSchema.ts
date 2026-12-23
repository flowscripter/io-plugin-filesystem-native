import { z } from "zod";

/**
 * Provider config. `chunkSize` is the size in bytes of each buffer the native
 * reader produces and each lease buffer the native writer hands out, `depth`
 * the number of buffers in flight per handle, and `waker` how the native I/O
 * threads notify the JS thread. `rootPath` sandboxes every path the provider
 * touches; omitted or `""` means unrestricted access (see `resolvePath`).
 */
export const nativeFilesystemConfigSchema = z.object({
  chunkSize: z
    .number()
    .int()
    .positive()
    .default(1024 * 1024),
  depth: z.number().int().positive().default(4),
  waker: z.enum(["callback", "worker"]).default("callback"),
  rootPath: z.string().optional(),
});

export type NativeFilesystemConfig = z.infer<
  typeof nativeFilesystemConfigSchema
>;
