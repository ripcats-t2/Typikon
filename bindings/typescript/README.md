# TypeScript bridge

The TypeScript backend has two parts:

- Generated `<schema>-<layer>.ts` — a standalone, Web- and Node-compatible typed wire codec with zero Node.js runtime dependencies (`Uint8Array`, `DataView`, `TextEncoder`/`TextDecoder` with `fatal: true`, `BigInt`). It exposes `encode<Name>(value)`, reusable `WireEncoder` + `encode<Name>Into(value, encoder)`, `decode<Name>(wire)`, `decode<Name>View(wire)`, owner-preserving `borrow<Name>View(wire)`, and packet-backed `decode<Name>LazyView(wire)` / `LazyCollection`.
- `src/` + `native/` — optional Node.js facade and `napi-rs` Rust addon exposing `encodeBinary`, `decodeBinary`, `validateBinary`, `borrowBinary`, and `borrowTyped`.

```bash
# Typecheck, run the 12 node:test unit & wire codec tests, and build dist/
npm ci
npm test
npm run build

# Optional: build the Node-API native addon
cargo build --manifest-path native/Cargo.toml
```

JSON is not used on either the pure TypeScript or Node-API path.
