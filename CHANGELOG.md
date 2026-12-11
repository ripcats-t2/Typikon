# Changelog

All notable changes to Typikon since its initial public beta are documented here.

## 0.4.3 — 2026-12-10

### Documentation & Release Automation
- Added reference **Typikon Wire Codec Specification** in Russian (`SPEC.md`) and English (`SPEC.en.md`) with cross-language badges and top-of-README navigation links.
- Added `.typ` schema authoring guides for developers (`SCHEMA_GUIDE.md`, `SCHEMA_GUIDE.en.md`) and LLM coding agents (`AGENTS_SCHEMA_GUIDE.md`).
- Added `.github/workflows/release.yml` to automatically build and publish raw 3-platform CLI binaries (`typikon-linux`, `typikon-macos`, `typikon.exe`) and `SHA256SUMS.txt` on push to `main`/`beta` or PR merge to `main` whenever the `Cargo.toml` version is not yet published as a GitHub Release, with Rust build caching via `Swatinem/rust-cache`.

## 0.4.2 — 2026-12-10

### Changed
- **TypeScript wire codec generator (`src/bridge.rs`)**:
  - Cached module-level `TextEncoder`, `TextDecoder('utf-8', { fatal: true })`, and scratch `DataView` buffer.
  - Switched `WireEncoder` from `number[]` to a growing `Uint8Array` with `reset()` and `finishCopy()`, and added `encode<Name>Into(value, encoder)` for zero-allocation batch encoding.
  - Added ASCII fast-paths for string encoding/decoding, direct 32-bit `varint` with canonical representation checks, direct `u64` writes, hoisted enum variant C-IDs with `cidEq`, and `WireDecoder.skipBytes()` in `LazyView` scanning loops.
- **CI (`.github/workflows/checks.yml`)**: streamlined workflow into four jobs (`rust`, `typescript`, `go-bindings`, `python-bindings`) with `--locked` Rust checks and TypeScript unit/wire tests.
- **Documentation (`README.md`, `README.en.md`, `bindings/typescript/README.md`)**: aligned version, test counts (`101 Rust + 12 TS`), runtime architecture descriptions, and RPC examples with the actual codebase.

### Added
- **TypeScript tests (`bindings/typescript/test/`)**: added 12 `node:test` unit and wire codec tests covering `src/index.ts`, golden wire vectors, 64-bit `bigint` precision, guard-bit derivation, zero-copy borrowed/lazy views, `WireEncoder` reuse, non-ASCII UTF-8 round-trip, and rejection of invalid UTF-8, non-canonical VarInt, truncated/trailing bytes, bad C-IDs, and unsorted/duplicate `Map` keys.

### Fixed
- **CLI version test (`tests/artifacts_and_cli.rs`)**: assert `env!("CARGO_PKG_VERSION")` instead of a hardcoded version string.
- **Clippy & formatting**: replaced `chunks_exact(2)` with `as_chunks::<2>()` in `src/constructor.rs` and formatted `src/fingerprint.rs`.

## 0.4.1 — 2026-12-10

### Fixed
- **Map decoding (`src/wire.rs`)**: the owned `BTreeMap` decoder accepted keys that were not in strictly ascending order. Only duplicates were rejected. Unsorted keys now return `MalformedConstructor`, matching the borrowed map iterator. Added `map_rejects_unsorted_keys_and_accepts_sorted`.
- **Constructor ID (`src/fingerprint.rs`)**: removed the schema-less `canonical_form`, `constructor_cid` and `variant_cid` functions. They did not expand type aliases, so the same wire layout could produce a different C-ID depending on the alias name. Generation and validation already used the schema-aware versions, so generated C-IDs are unchanged. Added tests that alias expansion does not affect the C-ID.

### Added
- **CI (`.github/workflows/checks.yml`)**: rustfmt, clippy, `cargo test` on Linux, macOS and Windows, fuzz target compilation, TypeScript typecheck and build, Go binding tests, Python binding build, and the cross-language round trip (`tests/cross_language_roundtrip.sh`, `tests/generated_go_views.sh`).

### Breaking Changes (API)
- `typikon::canonical_form`, `typikon::struct_constructor_cid` and `typikon::variant_cid` are replaced by `canonical_form_with_schema`, `constructor_cid_with_schema` and `variant_cid_with_schema`. These take the `Schema` as a second argument.

## 0.4.0 — 2026-08-27

### Added

- Added schema-driven typed RPC API facades and ordered function catalogs for Rust, Python, Go, and TypeScript.
- Added transport-neutral typed request/response helpers with built-in zero-payload `Empty` handling.
- Added cross-language API generation and transport error coverage.

## 0.3.3 — 2026-08-27

### Added

- Added declarative RPC function definitions with typed Rust method catalogs, request/response mappings, auth metadata, built-in `Empty`, public-schema functions sections, and dispatch coverage validation.

- Added alias-level `#[exact_len(N)]` constraints for length-prefixed `Vec<u8>` aliases, including schema fingerprints, public artifacts, compatibility checks, and generated backends.
- Added opt-in source-comment transfer to public schemas via `--preserve-comments`, with an English warning when comments are omitted.

- Added schema-level `Optional<T>` with local `0/1` presence markers, collection composition, and Rust/Go/TypeScript/Python backend generation.

- Added intuitive CLI help at global and command levels (`--help`/`-h`), plus `--version` and clearer usage errors.
- Added explicit `generate backend`, `generate public`, and `generate all` commands; removed the ambiguous legacy `compile` alias.
- Public `.typ` artifacts can now be recompiled using their original Layer-based artifact names without selecting language backends.
- Public schema generation now supports `expanded` (default) and `compact` formats through the CLI.
- Public schema artifacts now render structs in expanded form with `#[cid(...)]` directly above each struct; enum variant C-IDs remain inline.
- Added fixed `bytes[N]` arrays, reusable `type Name = bytes[N]` aliases, and `#[exact_len(N)]` validation for `Vec<u8>` across the Rust core and generated adapters.
- Expanded data-bearing enum variants in generated public schemas while keeping compact output available.
- Added Rust-style `//` and `/* ... */` comments to source schemas; comments are ignored and never emitted into generated artifacts.
- Expanded flags enums in expanded public schemas; compact public output remains single-line.
- Updated both README files with the current Rust test count: 78 total (72 unit and 6 integration).
- TypeScript `u64` and `i64` values now use `bigint` end-to-end, preserving all 64-bit wire values beyond `2^53`.
- Updated generated Rust `encoded_len` guard conditions to use Clippy-clean let chains.
- Applied the same Clippy-clean guard condition to generated byte-vector lengths.
- Documented the `u16` Layer version range (`0..=65,535`) in both README files.
- Guard bits are now derived automatically from guarded-field presence across the Rust, Go, TypeScript, and Python APIs during encoding.
- Fixed Python generation for fixed-byte aliases, including serde support for arrays longer than 32 bytes and layer-independent module registration.
- Added an optional-aware serde helper for guarded fixed-byte aliases such as `Option<Token>`.
- Fixed guard-bit accumulation so multiple guarded fields sharing one flags field update a single effective accumulator in Rust, Go, and TypeScript encoders.

- Public `BorrowedWireCodec<'a>` and `decode_borrowed_value` APIs.
- Generated `TypeRef<'a>` Rust views for zero-copy decoding of direct `String` and `Vec<u8>` fields.
- Borrowed views now propagate through direct named-struct fields, so nested `UserRef<'a>` values keep pointing into the original packet.
- Lazy `BorrowedVec` and `BorrowedMap` views now cover repeated fields, nested structures, and map entries without materializing owned collections; enum payloads also have generated borrowed views.
- Added transport-neutral `Encoder::write_vectored` for sending framing segments around a packet without an intermediate concatenation.
- The checked-in benchmark now includes a collection-heavy messenger path with owned decode, borrowed decode, and lazy iteration measurements.
- Added a reproducible Typikon/FlatBuffers comparison harness with wire size, encode/decode, iteration, and allocation metrics.
- Expanded the comparison harness with 64 KiB and 1 MiB binary-payload cases.
- Added backward-compatible Layer transition checks for existing constructors, enum variants, and flags.
- Generated Rust codecs can now decode with caller-supplied packet, collection, and byte-field limits.
- Added `tests/long_validation.sh` for repeatable multi-hour or multi-day validation runs.
- FlatBuffers comparison now reports verified and unchecked view decoding separately, making validation overhead explicit.
- Borrowed collection boundary scans now use structural skip paths for length-delimited values and generated nested views.
- Documented the crate-root zero-copy API and the separate ownership contract still required for language-binding view handles.
- Reusable encoder buffers, exact generated size hints, borrowed string/byte decoding, and binary TypeScript bridge entry points.
- Reproducible `cargo bench --bench wire` benchmark for message and 64 KiB payload paths.
- Python, TypeScript, and Go golden wire round-trip checks.
- Expanded malformed-input, collection preflight, canonical VarInt, borrowed-storage, and fuzz coverage.
- Added runtime coverage for freshly generated Go borrowed views, including nested values, enum payloads, aliasing, and truncated wire.
- Added an owner-preserving TypeScript native `borrowBinary` entry point and Python `BorrowedPacket` wrappers for validated packet-backed access.
- Added generated Go `*LazyView` and TypeScript `decode*LazyView` collection APIs that rescan packet-backed ranges instead of allocating element metadata.
- Updated the checked-in Go Layer 10 artifact with lazy views and Map ordering/duplicate-key validation in borrowed and lazy paths.
- Added Map ordering and duplicate-key rejection checks to generated Go and TypeScript borrowed/lazy views.
- Propagated Go lazy views through nested named structs, so nested collections remain packet-backed instead of falling back to materialized views.
- Propagated TypeScript lazy views through nested named structs with owner-aware decoder callbacks.
- Added Go lazy `Iter` and TypeScript lazy `[Symbol.iterator]` APIs, plus native TypeScript and Python owner/aliasing regression checks.
- Added recursive lazy handling across enum payloads (`BorrowUpdateLazy` / `decodeUpdateLazyView`).
- Added packet-backed Go lazy collection views for direct `Vec`/`Map` enum payloads, including iteration.
- Added matching packet-backed TypeScript `LazyCollection` views for direct enum collection payloads.
- Added strict sorted/unique key validation while scanning Go lazy enum maps.
- Made Go and TypeScript lazy iterators decode collections sequentially in O(n) instead of rescanning from the beginning for every element.
- Added owner-preserving TypeScript `BorrowedPacket` views and a native `borrowTyped` facade helper.
- Expanded cross-language regressions for typed packet ownership, aliasing, duplicate map keys, and malformed collection input.
- Clarified the Python zero-copy boundary: packet ownership is exposed safely, while typed Python objects remain materialized.
- Added integration tests comparing Typikon and FlatBuffers round-trips, borrowed/view checks, sizes, and truncated-input rejection.
- Added installable Python package metadata and a safe generic `BorrowedPacket` facade.
- Documented Layer migration audits, 64-bit C-ID scope, and explicit Map key validation errors.
- Added schema-level regression tests proving invalid Map keys return validation errors without panics.
- Added a repeatable Rust/Go/Python/TypeScript language benchmark harness for the same messenger payload profile.

### Changed

- Generated codecs write Constructor IDs and fields directly into one preallocated buffer.
- Constructor IDs are emitted as ready-to-use `[u8; 8]` constants instead of being parsed from hexadecimal strings per packet.
- Generated `Vec<u8>` fields use bulk length-delimited copies instead of per-byte codec dispatch.
- Fixed-width collection size calculation is O(1), and decode validates required bytes before allocation.
- VarInt encoding is batched through a stack buffer; decoding now requires canonical representations.
- README documentation is mirrored in Russian and English and includes reproducible performance/test commands.

### Fixed

- Failed length-delimited writes no longer leave a partial length prefix in an encoder.
- Collection counts use checked `u64` to `usize` conversion for 32-bit correctness.
- Truncated fixed-width collections are rejected before allocation and iteration.
- The stale cross-language script and Go facade were updated to the current messenger Layer 10 schema.
- TypeScript package typechecking is available through `npm test`.

### Current zero-copy scope

- Zero-copy: direct Rust `String` → `&str`, `Vec<u8>` → `&[u8]`, nested named structs, lazy repeated/map views, and enum payloads.
- Still owned: language-bridge values that materialize JSON/application objects.
- Transport integration remains adapter-owned: TCP+TLS can use vectored writes, while QUIC/WebSocket/WebTransport keep their own framing and message boundaries.

## 0.2.0 — initial public beta

- Introduced the `.typ` schema parser, semantic validation, BLAKE3 Constructor IDs, Guard bits, Layer negotiation, Rust wire generation, public schema artifacts, CLI compilation, and native adapters for Python, Go, and TypeScript.
