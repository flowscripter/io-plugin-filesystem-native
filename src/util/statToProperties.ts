import { stat } from "node:fs/promises";
import {
  type EntryProperties,
  PermanentIOError,
} from "@flowscripter/pluggable-io-framework-api";

/**
 * Stats `fullPath`. A missing entry (`ENOENT`) fails with a
 * `PermanentIOError` whose `cause` is the original error; any other error is
 * rethrown unchanged.
 */
export async function statToProperties(
  fullPath: string,
): Promise<EntryProperties> {
  let stats;
  try {
    stats = await stat(fullPath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      throw new PermanentIOError(`No such file or directory: ${fullPath}`, {
        cause: error,
      });
    }
    throw error;
  }
  const isContainer = stats.isDirectory();
  return {
    size: isContainer ? undefined : stats.size,
    lastModified: stats.mtime,
    isContainer,
    properties: { mode: stats.mode },
  };
}
