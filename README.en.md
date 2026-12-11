# Typikon Protocol

![Typikon Protocol](assets/cover.png)

[![Version](https://img.shields.io/badge/Version-0.4.3%20Beta-5865F2?style=for-the-badge&logo=github&logoColor=white)](#what-is-actually-tested)
[![Tests](https://img.shields.io/badge/Tests-101%20Rust%20%2B%2012%20TS-3FB950?style=for-the-badge&logo=githubactions&logoColor=white)](#what-is-actually-tested)
[![Evgeny Gerber](https://img.shields.io/badge/Evgeny%20Gerber-2AABEE?style=for-the-badge&logo=telegram&logoColor=white)](https://ripcats.t.me)
[![Specification](https://img.shields.io/badge/Specification-Wire%20Codec-0969DA?style=for-the-badge&logo=gitbook&logoColor=white)](SPEC.en.md)
[![Русский](https://img.shields.io/badge/%D0%A0%D1%83%D1%81%D1%81%D0%BA%D0%B8%D0%B9-2D333B?style=for-the-badge&logo=libretranslate&logoColor=white)](README.md)

**Typikon is a schema language and compiler for a typed binary wire protocol.**

Define the contract in a human-readable `.typ` schema — Typikon validates its semantics and produces a reference schema-specific Rust wire core, a public schema with computed **Constructor ID (C-ID)** values, and official adapters for Python, Go, and TypeScript.

The Rust core supports zero-copy borrowed views for strings, bytes, and lazy collections; Go and TypeScript generate their own native wire codecs with packet-backed lazy collections and owner-preserving wrappers, while Python encodes and decodes through the reference Rust wire core (PyO3 + `pythonize`) with an owner-backed packet `memoryview`.

> **Beta release (0.4.3).** The project builds, runs CI checks, and generates working artifacts, but the protocol format and C-ID rules may still change.

## Documentation

- **[Wire Codec Specification (`SPEC.en.md`)](SPEC.en.md)** — reference binary format, canonical VarInt, BLAKE3 C-ID derivation, decode limits, `WireError` codes, and golden vector.
- **[`.typ` Schema Authoring Guide (`SCHEMA_GUIDE.en.md`)](SCHEMA_GUIDE.en.md)** — practical developer guide covering types, flags, `#[guard]`, `functions`, and Layer evolution.
- **[AI-Agent Schema Guide (`AGENTS_SCHEMA_GUIDE.md`)](AGENTS_SCHEMA_GUIDE.md)** — formal EBNF grammar, strict validator invariants, reference template, and verification loop for LLM coding agents.

## Why Typikon

Instead of maintaining a binary format, serializers, and several language implementations by hand, you describe the contract once:

~~~text
schema.typ
    │
    ├── parser + semantic validation
    ├── canonical form + BLAKE3 C-ID
    ├── generated Rust wire core (reference)
    └── generated Python / Go / TypeScript adapters
~~~

The wire format remains binary. JSON is not part of Typikon's public wire or typed Go/TypeScript codec APIs; Python crosses the PyO3/`pythonize` boundary directly without JSON serialization.

Typikon is designed as a cross-platform protocol. The project currently provides official adapters for **Python**, **Go**, and **TypeScript**; the set of implementations can grow over time through the community and future official bindings.

## Capabilities

| Capability | What it provides |
| --- | --- |
| Declarative `.typ` schemas | One source of truth for types and wire contracts |
| `struct` and data-bearing `enum` | Constructors with verifiable C-IDs |
| Flags and `#[guard(...)]` | Conditional fields without implicit nullable semantics |
| `Optional<T>` and constraints | Local optionality, fixed `bytes[N]`, and `#[exact_len(N)]` |
| VarInt, collections, and maps | Compact and deterministic encoding |
| Layer negotiation | Explicit schema compatibility checks |
| Rust code generation | Reference wire codec with zero-copy borrowed views |
| Language adapters | Python (PyO3 over Rust core), Go (native Go wire codec + cgo validation), TypeScript (native TS wire codec + Node-API addon) |
| Strict validation and limits | Predictable behavior on malformed input |

## Quick start

~~~bash
cargo run -- check examples/messenger.typ
# valid Layer 10: messenger.typ

cargo run -- --help
cargo run -- --version
cargo run -- generate --help

cargo run -- generate all examples/messenger.typ \
  --out-dir ./generated/messenger \
  --target python,golang,typescript

# backend files only
cargo run -- generate backend examples/messenger.typ \
  --out-dir ./generated/backend \
  --target python,golang,typescript

# public.typ only
cargo run -- generate public examples/messenger.typ \
  --out-dir ./generated/public

# recompile a public.typ file
cargo run -- generate all examples/messenger-10.public.typ \
  --out-dir ./generated/from-public

# compact public.typ when needed
cargo run -- generate public examples/messenger.typ \
  --out-dir ./generated/public-compact \
  --public-format compact
~~~

Repository checks (matching `.github/workflows/checks.yml`):

~~~bash
# Rust
cargo fmt --check
cargo clippy --all-targets --all-features -- -D warnings
cargo test --locked

# TypeScript
(cd bindings/typescript && npm ci && npm test && npm run build)

# Go
cargo build --lib
cargo build --manifest-path bindings/go/native/Cargo.toml
(cd bindings/go && go test ./...)

# Python (PyO3 extension build)
cargo build --manifest-path bindings/python/Cargo.toml --locked

# Fuzz target (local compile check)
cargo check --manifest-path fuzz/Cargo.toml
~~~

## The schema language

~~~rust
#[version(10)]

// Message flags are part of the wire schema.

#[flags(u16)]
enum UserFlags {
    IsBot = 0,
    HasAvatar = 1,
}

struct User {
    id: u64,
    name: String,
    flags: UserFlags,

    #[guard(flags.has_avatar)]
    avatar_url: String,
}

enum Message {
    Text { text: String },
    Image { data: Vec<u8> },
}
~~~

### Syntax and types

Every file starts with a required Layer, followed by type aliases, flags, structs, enums, and an optional `functions` block:

The `#[version(...)]` value is stored as `u16` and supports the inclusive range `0` to `65,535`.

```rust
#[version(10)]

#[flags(u8)]
enum MessageFlags {
    IsPinned = 0,
    HasReply = 1,
}

struct Message {
    id: u64,
    text: String,
    flags: MessageFlags,
    attachments: Vec<Attachment>,
}

struct Attachment {
    /* Fixed-size identifiers are encoded without a length prefix. */
    name: String,
    connection_id: bytes[16],
    app_hash: Vec<u8> #[exact_len(32)],
    data: Vec<u8>,
}
```

Supported types:

| Category | Types |
| --- | --- |
| Boolean | `bool` |
| Unsigned integers | `u8`, `u16`, `u32`, `u64`, `u128` |
| Signed integers | `i8`, `i16`, `i32`, `i64`, `i128` |
| Floating point | `f32`, `f64` |
| Text and bytes | `String`, `Vec<u8>`, `bytes[N]` |
| Optionality and empty payload | `Optional<T>`, `Empty` (for RPC functions) |
| Collections | `Vec<T>`, `Map<K, V>` |
| User-defined types | `struct`, `enum`, flags, and `type` alias names |

Fixed bytes and length constraints are explicit: `bytes[N]` is encoded as `[u8; N]` without a length prefix, while `Vec<u8> #[exact_len(N)]` is checked during encode/decode. Reusable aliases use `type ConnectionId = bytes[16];`.

`Vec<T>` can be nested: `Vec<Vec<u8>>`, `Map<String, Vec<Message>>`. A `Map<K, V>` key must be primitive, except `f32` and `f64`; pairs are encoded in sorted order. Violating this rule produces a semantic-validation error during `parse_schema`, never a parser panic.

Comments in `.typ` files work like Rust comments and are ignored completely:

```rust
// short comment
/* multiline
   comment */
```

For transport-level framing, `Encoder` also provides `write_vectored`: a header, packet, and trailer can be sent with one vectored write without an intermediate concatenation. The API is transport-neutral and works for TCP+TLS adapters; QUIC, WebSocket, and WebTransport can use the same packet buffer with their own message/frame boundaries.

### Flags and guard bits

Flags are enums annotated with `#[flags(u8)]`, `#[flags(u16)]`, `#[flags(u32)]`, `#[flags(u64)]`, or `#[flags(u128)]`. The value after `=` is a bit index:

```rust
#[flags(u16)]
enum UserFlags {
    IsBot = 0,
    IsVerified = 1,
    HasAvatar = 2,
}
```

`#[guard(flags.bit_name)]` connects a field to a previously declared flags field:

```rust
struct User {
    id: u64,
    flags: UserFlags,

    #[guard(flags.is_verified)]
    verified_at: u64,

    #[guard(flags.has_avatar)]
    avatar_url: String,
}
```

On the wire, a guard works as follows:

1. the flags field is encoded in its normal position;
2. the referenced bit is checked for each guarded field;
3. bit `1` — the field is encoded;
4. bit `0` — the field is omitted completely and occupies zero bytes.

The flags field must therefore appear before every field that depends on it. In generated Rust, guarded fields are `Option<T>`: `Some(value)` when the bit is set and `None` otherwise. Flags are not constructors and do not receive a Constructor ID.

During encoding, guarded-field presence is the source of truth: Rust, Go, TypeScript, and Python generators automatically set the linked bit for a present value and clear it when the value is absent. Callers do not need to synchronize `flags` manually; during decoding, the wire bit still determines whether the field is read.

For local optional values, Typikon provides `Optional<T>`:

```rust
struct Profile {
    bio: Optional<String>,
    answers: Vec<Optional<String>>,
}
```

`Optional<T>` is encoded locally before its value: `0` means `None`, `1` means `Some(T)`, followed by the normal wire representation of `T`. It composes inside `Vec` and `Map`; `Optional<Optional<T>>` is rejected. Use `flags` and `#[guard]` when bit-level compactness or named conditions are required.

Constraints can be attached to a type alias and then apply to every field using that alias:

```rust
type SealedSession = Vec<u8> #[exact_len(49)];

struct Packet {
    session: SealedSession,
}
```

`#[exact_len(49)]` validates the payload after normal length-prefixed `Vec<u8>` wire encoding; it is not `bytes[49]`. The constraint is included in the expanded public schema, fingerprint/C-ID, and compatibility checks.

Comments from the source schema are omitted from the public schema by default. To copy them explicitly, use `--preserve-comments`:

```rust
// User profile
struct User { id: u64 }
```

```bash
typikon generate public schema.typ --preserve-comments
```

Without the flag, the generator emits a short warning in English.

### Declarative functions

A source schema may contain a separate `functions` block. Each function declares a canonical method name, request type, and result type. `Empty` is a built-in type with a zero-byte payload.

```rust
struct Document {
    id: u64,
    #[deprecated("use title")]
    label: String,
    title: String,
}

struct GetDocumentRequest {
    id: u64,
}

struct HealthStatus {
    ok: bool,
}

functions {
    health.check: Empty -> HealthStatus;
    document.get: GetDocumentRequest -> Document;

    #[deprecated("use document.get")]
    document.fetchLegacy: GetDocumentRequest -> Document;
}
```

Functions are not part of ordinary wire payloads and do not change structure C-IDs or fingerprints. `#[deprecated("...")]` marks a field or function as supported but discouraged for new code; SDKs can use the message as a migration hint. Functions and attributes are copied to the public schema in the same order.

As with struct fields, the trailing `;` on the last function before `}` is optional.

Generators also emit typed API facades: Rust gets `methods::Api`, Go gets `NewAPI(call)`, TypeScript gets `createApi(call)`, and Python gets `create_api(call)`. The facade takes the schema method constant, encodes the request, and decodes the typed result; the transport callback is the only network integration point.

```rust
let api = methods::Api::new(&client);
let status = api.health.check(&Empty).await?;
let doc = api.document.get(&GetDocumentRequest { id: 1 }).await?;
```

### Structs, enums, and unit enums

A `struct` describes one constructor:

```rust
struct User {
    id: u64,
    name: String,
}
```

A data-bearing `enum` describes multiple variants, each with its own Constructor ID:

```rust
enum Update {
    NewMessage { message: Message },
    MessageEdited { id: u64, text: String },
}
```

An enum without fields is an integer enum without a Constructor ID. Its values must be explicit and unique:

```rust
enum Presence {
    Offline = 0,
    Online = 1,
}
```

Trailing commas are allowed. Type, field, and variant names must be unique within their schema scope. Generated files must not be edited manually.

### Wire rules

- numbers use fixed-width little-endian encoding;
- strings and collections use VarInt for lengths or counts;
- `Map<K, V>` accepts primitive keys, sorts pairs, and rejects unsorted and duplicate keys;
- the runtime packet limit is 4 MiB and the type nesting limit is 100;
- trailing bytes, malformed values, and truncated values are rejected.

### Constructor ID (C-ID)

In Typikon, a constructor is a concrete message type that can be encoded and decoded. Every `struct` and every data-bearing `enum` variant receives a Constructor ID automatically:

~~~text
AST constructor → canonical form (with type aliases expanded) → BLAKE3
              → first 16 hex characters → 8 raw bytes on the wire
~~~

The canonical form includes the constructor name, field order, expanded field types, and guard conditions. Source formatting, comments, and type alias names (when the underlying wire type and constraints match) do not affect the C-ID; the Layer is not part of it so constructor identity remains shared across independent Layers. C-IDs currently occupy 64 bits: sufficient for beta and local schemas, but a public global registry would eventually need a namespace or an expanded format.

~~~text
[8 raw C-ID bytes][encoded fields]
~~~

The compiler emits `{name}-{layer}.public.typ`, a read-only schema passport with computed `#[cid(...)]` values and expanded formatting for structs and data-bearing enums. It can be parsed again and compared with the compiler output.

## Demo: messenger

The main example is [`examples/messenger.typ`](examples/messenger.typ): a Layer 10 messenger schema with flags, presence, users, attachments, messages, and update events. The reproducible public artifact is [`messenger-10.public.typ`](examples/messenger-10.public.typ).

The CLI creates:

~~~text
messenger-10.rs              reference Rust wire core
messenger-10.public.typ      public schema with C-IDs
python.messenger-10.rs       PyO3 bridge to the Rust wire core
messenger_10.py              Python facade over typikon_python
golang.messenger-10.rs       Rust cgo bridge for borrowed validation
messenger-10.go / .h         native Go wire codec and C header
typescript.messenger-10.rs   Rust Node-API validation addon
messenger-10.ts              native TypeScript wire codec
~~~

`fixtures/` contains small regression schemas, not standalone applications.

## Runtime and bindings

The reference schema-specific binary encode/decode and zero-copy borrowed views implementation is generated in Rust (`{name}-{layer}.rs`), backed by the shared runtime in [`src/wire.rs`](src/wire.rs), [`src/codec.rs`](src/codec.rs), [`src/constructor.rs`](src/constructor.rs), and related modules. Each language binding fits its runtime's memory model:

- **Python** — the only adapter that encodes and decodes directly through the reference Rust wire core: `python.{name}-{layer}.rs` compiles into a PyO3 extension (`python -m pip install -e bindings/python`, with the schema selected via `TYPIKON_SCHEMA`), converting values through `pythonize` without JSON and exposing packet ownership via `BorrowedPacket` (`memoryview`). Typed borrowed views for Python `str`/`list`/`dict` are intentionally not promised because Python's object model controls their lifetime.
- **Go** — generates a standalone native Go wire codec (`{name}-{layer}.go`) with borrowed and lazy views (`Borrow<Type>Lazy`); the cgo bridge (`golang.{name}-{layer}.rs` + `.h`) is used only for ABI negotiation and borrowed validation (`Validate<Type>`).
- **TypeScript** — generates a standalone typed TypeScript wire codec (`{name}-{layer}.ts`) with borrowed views (`BorrowedPacket`) and packet-backed lazy collections (`LazyCollection`); the native Node-API addon (`typescript.{name}-{layer}.rs`) is used for ABI negotiation and native binary validation/borrowing (`encodeBinary`/`decodeBinary`/`validateBinary`/`borrowBinary`, `borrowTyped`).

All implementations share one binary wire contract and are verified against common golden vectors.

## Layers and compatibility

A Layer is an independent schema version, not an inherited set of changes:

~~~rust
let support = LayerSupport::new([6, 8, 10]);
assert_eq!(support.negotiate(8), Ok(8));
assert!(support.negotiate(9).is_err());
~~~

Only a Layer with a compiled backend is supported. Otherwise the runtime returns `LayerVersionNotSupported`. There is no Layer inheritance, `extends`, `@since`, or implicit version range. The separate `is_backward_compatible(old, new)` function is an opt-in developer migration audit; it does not make Layers an inheritance chain and is not part of Layer negotiation.

## Idea and intended scope

Typikon is an original schema-driven binary protocol implementation, inspired by **[TL](https://github.com/gotd/td)** and **[Protocol Buffers](https://github.com/protocolbuffers/protobuf)**. It is primarily aimed at messenger-like systems where compact messages, explicit Layer versions, stable Constructor IDs, conditional fields, and one wire contract across several languages matter.

Transport and application logic intentionally remain a separate layer. Typikon focuses on schemas, wire encoding, Layer compatibility, and generated adapters. The Python binding installs through `python -m pip install -e bindings/python`; the Go and TypeScript native crates build separately.

## What is actually tested

CI (`.github/workflows/checks.yml`) automatically runs:

- **Rust** — `cargo fmt --check`, `cargo clippy --all-targets --all-features -- -D warnings`, and **101 tests: 95 unit tests and 6 integration tests** (`4` in `tests/artifacts_and_cli.rs` and `2` in `tests/flatbuffers_comparison.rs`) via `cargo test --locked`. Coverage includes parsing and semantic validation, code generation, the CLI, Layer/C-ID handling (including alias expansion), wire round-trips, fixed byte arrays and `#[exact_len]`, comments, `functions`, limits, malformed input, strict sorted/unique `Map` keys, VarInt, `Optional<T>`, borrowed views, vectored writes, randomized inputs, and FlatBuffers round-trip comparison.
- **TypeScript** — `npm ci && npm test && npm run build` in `bindings/typescript`: typechecking (`tsc --noEmit`), **12 unit and wire codec tests** (`node:test`) covering the `src/index.ts` facade and the generated `messenger-10.ts` codec (golden wire vector, 64-bit `bigint` precision, automatic guard-bit derivation, zero-copy aliasing in borrowed/lazy views, nested `Message`/`Update` views, and rejection of truncated/trailing/bad-C-ID packets and unsorted/duplicate `Map` keys), plus the `dist/` build.
- **Go** — `libtypikon` and `bindings/go/native` builds plus `go test ./...` in `bindings/go`.
- **Python** — PyO3 extension build via `cargo build --manifest-path bindings/python/Cargo.toml --locked`.

Additional local checks and benchmarks:

- cross-language round-trip and generated Go views: `./tests/cross_language_roundtrip.sh`, `./tests/generated_go_views.sh`;
- fuzz target compile check: `cargo check --manifest-path fuzz/Cargo.toml`;
- wire microbenchmarks and FlatBuffers comparison (not network benchmarks): `cargo bench --bench wire`, `cargo bench --bench compare`;
- runtime-language comparison on the same messenger payload: `TYPIKON_BENCH_ITERATIONS=10000 ./tests/language_benchmark.sh`;
- long-running stress validation: `TYPIKON_STRESS_SECONDS=172800 ./tests/long_validation.sh`.

## Repository layout

~~~text
.github/workflows/    CI checks (Rust, TypeScript, Go, Python)
src/                  parser, validator, runtime, compiler, codegen
examples/             messenger schema and public artifact
fixtures/             regression schemas
bindings/python/      PyO3 binding (Rust wire core for Python)
bindings/go/          native Go codec, cgo binding, and native crate
bindings/typescript/  TS facade, tests (node:test), and Node-API native crate
tests/                CLI, artifact, FlatBuffers, and cross-language checks
CHANGELOG.md          history since the initial beta
~~~

Release history and current beta limitations are tracked in [`CHANGELOG.md`](CHANGELOG.md).

## License

Typikon is released under the [MIT License](LICENSE). Copyright © 2026 [ripcats](https://ripcats.t.me).
