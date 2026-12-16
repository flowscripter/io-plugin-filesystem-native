# 0002: Native Locators Are Unrestricted Local Paths

- **Status:** Accepted
- **Date:** 2026-12-16

## Context

flowscripter/io-plugin-filesystem-native#49 implements the optional `IOProvider.getNativeLocator`, and asks for paths escaping the provider root to be rejected as in the other provider methods. Unlike io-plugin-filesystem, this provider has no `rootPath`: its config has only `chunkSize`, `depth` and `waker`, and every method accepts any path and passes it through `resolve`.

## Decision

`getNativeLocator` returns `resolve(path)`, the same path the other methods open, and rejects nothing. No root setting is added. With `write: true` it creates the parent directory, as `getWritableStream` does.

The API peer range stays as it is. The method is optional and the plugin imports nothing new from the API, so hosts older than 3.2.0 still work and never call it.

## Consequences

- A locator and a stream for the same key always address the same file.
- A caller that needs to confine paths uses io-plugin-filesystem with a `rootPath`.
- If a root is added to this provider later, it must apply to every method, including this one.
