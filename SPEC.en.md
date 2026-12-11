# Typikon Wire Codec Specification (v0.4.3)

[![README](https://img.shields.io/badge/README-5865F2?style=for-the-badge&logo=bookstack&logoColor=white)](README.en.md)
[![Schema Guide](https://img.shields.io/badge/Schema%20Guide-3FB950?style=for-the-badge&logo=readthedocs&logoColor=white)](SCHEMA_GUIDE.en.md)
[![AI-Agents Guide](https://img.shields.io/badge/AI--Agents%20Guide-8957E5?style=for-the-badge&logo=openai&logoColor=white)](AGENTS_SCHEMA_GUIDE.md)
[![Русский](https://img.shields.io/badge/%D0%A0%D1%83%D1%81%D1%81%D0%BA%D0%B8%D0%B9-2D333B?style=for-the-badge&logo=libretranslate&logoColor=white)](SPEC.md)

This document specifies the reference binary **wire format**, **Constructor ID (C-ID)** derivation rules, decoding limits, validation requirements, and **Layer** versioning model for the Typikon protocol (`0.4.3`).

Any codec implementation (Rust, Go, TypeScript, Python, or third-party) is conformant with Typikon if it produces and accepts byte-for-byte identical packets and rejects the same classes of malformed input as the reference Rust wire core (`src/wire.rs`, `src/codec.rs`, `src/constructor.rs`, `src/fingerprint.rs`, `src/limits.rs`).

## 1. Scope and Design Principles

- **Schema-driven**: packet layout is fully determined by the `.typ` schema. Field names are never transmitted on the wire; positions and types are fixed by the schema.
- **Self-identifying constructors**: every `struct` and every data-bearing `enum` variant begins with an 8-byte **Constructor ID (C-ID)**.
- **Deterministic encoding**: a given logical value always serializes to a single canonical byte sequence (fixed field order, canonical VarInt, strictly sorted `Map` keys, deterministic guard bits).
- **Transport-neutral**: Typikon defines only the packet payload format. Stream framing, encryption, compression, and routing belong to the transport layer (TCP+TLS, QUIC, WebSocket, WebTransport, etc.).
- **No JSON on the wire**: all types encode directly into a binary buffer without an intermediate text representation.

## 2. Byte Order, Boundaries, and Limits

### 2.1 Endianness

- All fixed-width integers and IEEE-754 floating-point values are encoded in **little-endian**.
- **Constructor IDs (C-ID)**, raw byte sequences (`bytes[N]`, `Vec<u8>`), and UTF-8 strings are transmitted in natural left-to-right byte order.

### 2.2 Exact Consumption Rule

A top-level decoder **MUST** verify that decoding the root value consumes the entire input buffer (`position == bytes.len()`). Any trailing bytes **MUST** be rejected with `MalformedConstructor`.

### 2.3 Encoder Atomicity on Limit Errors

When encoding would exceed `max_packet_size`, the encoder **MUST** return `PacketTooLarge` without leaving a partial length prefix or partial field written into its buffer.

### 2.4 Default Limits (`DecodeLimits`)

| Constant | Default Value | Purpose |
| --- | --- | --- |
| `MAX_PACKET_SIZE` | `4,194,304` (4 MiB) | Maximum encoded/decoded packet size |
| `MAX_COLLECTION_ITEMS` | `1,000,000` | Maximum element count in a single `Vec<T>` or entry count in `Map<K, V>` |
| `MAX_BYTES_FIELD_SIZE` | `4,194,304` (4 MiB) | Maximum byte length of a single `Vec<u8>` or `String` field |
| `MAX_NESTING_DEPTH` | `100` | Maximum type nesting depth in a schema |

Callers may supply stricter `DecodeLimits` (`max_packet_size`, `max_collection_items`, `max_bytes_field_size`). Exceeding any limit **MUST** fail with `PacketTooLarge` **before** allocating collection or field storage.

## 3. VarInt Encoding

`VarInt` is used for string/byte lengths and collection item counts (`Vec`, `Map`).

- Format: unsigned **LEB128** for a 64-bit unsigned integer (`u64`), occupying `1` to `10` bytes (`MAX_VARINT_BYTES = 10`).
- Each byte carries 7 payload bits (`byte & 0x7f`, least-significant group first) and a continuation bit (`byte & 0x80`: `1` = more bytes follow, `0` = final byte).
- **64-bit overflow**: for the 10th byte (`index == 9`, shift 63), only bit 0 is valid; if `(byte & 0x7e) != 0`, the decoder **MUST** return `IntegerOverflow`. If the 10th byte has the continuation bit `0x80` set, return `InvalidVarInt`.
- **Canonical representation (mandatory)**: a multi-byte `VarInt` (`len > 1`) **MUST NOT** terminate with a `0x00` byte. For example, `80 00` (non-canonical `0`) or `83 00` (non-canonical `3`) **MUST** fail with `InvalidVarInt`.

Reference VarInt vectors:

| Value (`u64`) | Bytes (hex) |
| --- | --- |
| `0` | `00` |
| `127` | `7f` |
| `128` | `80 01` |
| `300` | `ac 02` |
| `16,384` | `80 80 01` |
| `18,446,744,073,709,551,615` (`u64::MAX`) | `ff ff ff ff ff ff ff ff ff 01` |

## 4. Primitive Types and Bytes

| Schema Type | Wire Size | Representation | Validation Rules |
| --- | --- | --- | --- |
| `Empty` | 0 bytes | Absent | Used for RPC requests/results; buffer must be empty |
| `bool` | 1 byte | `0x00` (`false`) or `0x01` (`true`) | Any byte other than `0x00`/`0x01` → `MalformedConstructor` |
| `u8` / `i8` | 1 byte | Unsigned / two's complement | — |
| `u16` / `i16` | 2 bytes | Little-endian | — |
| `u32` / `i32` | 4 bytes | Little-endian | — |
| `u64` / `i64` | 8 bytes | Little-endian | — |
| `u128` / `i128` | 16 bytes | Little-endian | — |
| `f32` | 4 bytes | IEEE-754 binary32, little-endian | — |
| `f64` | 8 bytes | IEEE-754 binary64, little-endian | — |
| `bytes[N]` | `N` bytes | Exactly `N` raw bytes, **no** length prefix | Fewer than `N` bytes remaining → `UnexpectedEof` |
| `Vec<u8>` | `varint(L) + L` | `varint(len) \|\| raw_bytes` | `len > max_bytes_field_size` → `PacketTooLarge` |
| `Vec<u8> #[exact_len(N)]` | `varint(N) + N` | `varint(len) \|\| raw_bytes` | On encode and decode, `len != N` → `MalformedConstructor` |
| `String` | `varint(L) + L` | `varint(utf8_byte_len) \|\| utf8_bytes` | Must be valid UTF-8 (else `InvalidUtf8`); `L ≤ max_bytes_field_size` |

> **Note**: `bytes[N]` and `Vec<u8> #[exact_len(N)]` are NOT wire-compatible. `bytes[N]` has no length prefix, whereas `Vec<u8> #[exact_len(N)]` always includes `varint(N)`.

## 5. Composite Types

### 5.1 `Optional<T>`

Local optionality is encoded with a 1-byte presence tag immediately before the value:

- `None`: `[0x00]` (1 byte).
- `Some(v)`: `[0x01] || encode(v)`.
- Any tag other than `0x00` or `0x01` → `MalformedConstructor`.
- Nested `Optional<Optional<T>>` is rejected during schema validation.
- `Optional<T>` composes freely inside `Vec<T>` and `Map<K, V>`.

### 5.2 `Vec<T>`

```text
[varint(count)] [encode(item_0)] [encode(item_1)] ... [encode(item_{count-1})]
```

- `count` is converted to `usize` (overflow → `IntegerOverflow`) and checked against `count <= max_collection_items` (exceeded → `PacketTooLarge`).
- For fixed-width elements (`FIXED_ENCODED_LEN = Some(S)`), decoders must preflight `remaining >= count * S` before allocating element storage.
- `Vec<u8>` uses a single length-delimited byte slice (`varint(len) || raw_bytes`) rather than per-element `u8` dispatch.

### 5.3 `Map<K, V>`

```text
[varint(count)] [encode(key_0)] [encode(val_0)] ... [encode(key_{count-1})] [encode(val_{count-1})]
```

- **Allowed key types `K`**: primitive types only (`bool`, integers, `String`, `bytes[N]`, `Vec<u8>`), **excluding** `f32` and `f64`. Violating this rule is a schema validation error.
- **Strict ordering and uniqueness**:
  - On encode, entries **MUST** be emitted in strictly ascending key order (`key_0 < key_1 < ... < key_{count-1}`). For `String` and byte keys, ordering is lexicographical over raw UTF-8 / byte values.
  - On decode (both owned and borrowed/lazy paths), decoders **MUST** verify `previous_key < current_key` for every entry. Duplicate (`==`) or unsorted (`>`) keys **MUST** fail with `MalformedConstructor`.
- Limit: `count <= max_collection_items`.

## 6. User-Defined Types, Flags, and Guard Bits

### 6.1 Type Aliases (`type Name = Target`)

Type aliases are completely transparent on the wire: values encode identically to `Target`. If an alias carries `#[exact_len(N)]`, the constraint applies to every field using that alias and is included in the canonical C-ID form.

### 6.2 Flags (`#[flags(U)]`)

- Supported underlying types `U`: `u8`, `u16`, `u32`, `u64`, `u128`.
- Encoded as the underlying unsigned integer `U` in little-endian.
- **No Constructor ID**.
- Bit index `k` (`BitName = k`) corresponds to mask `1 << k`, where `0 <= k < bit_width(U)`.

### 6.3 Unit `enum` (Fieldless Enum)

```rust
enum Presence {
    Offline = 0,
    Online = 1,
}
```

- Every variant must declare an explicit, unique integer discriminant.
- Encoded as **`u64` little-endian** (8 bytes).
- **No Constructor ID**.
- Unknown discriminants during decoding **MUST** return `InvalidEnum`.

### 6.4 `struct` (Constructor)

```text
[8 raw bytes: Struct C-ID] [field_0] [field_1] ... [field_{k-1}]
```

- Fields are encoded strictly in schema declaration order.
- During decoding, the leading 8 bytes are compared against the expected struct C-ID; mismatch → `UnknownCId`.

### 6.5 Data-Bearing `enum` (Tagged Constructor)

```text
[8 raw bytes: Variant C-ID] [variant_field_0] [variant_field_1] ...
```

- Each data-bearing variant receives its own 8-byte C-ID.
- During decoding, the leading 8 bytes are matched against the enum's variant C-IDs; unknown C-ID → `UnknownCId`.

### 6.6 Guard Bits (`#[guard(flags_field.bit_name)]`)

Guarded fields allow absent fields to occupy zero bytes on the wire:

1. The referenced `flags_field` **MUST** be declared physically before every field guarded by it.
2. On **encode**, guarded-field presence is the source of truth:
   - if any field guarded by `bit_name` is present (`Some`), the encoder **automatically sets** that bit in the encoded `flags_field`;
   - if all fields guarded by `bit_name` are absent (`None`), the encoder **automatically clears** that bit;
   - when multiple guarded fields share one `flags_field`, all derived bits are accumulated into one effective flags value before `flags_field` is written.
3. On **decode**, the wire bit in `flags_field` governs whether the field is read:
   - bit `1` — read the field in its declared position;
   - bit `0` — skip the field (0 bytes on the wire) and yield `None` / `undefined`.

## 7. Constructor ID (C-ID) Derivation

### 7.1 Canonical Form

Each constructor produces a UTF-8 canonical form string:

- For a `struct`:
  ```text
  <StructName>|<field_0>|<field_1>|...
  ```
- For a data-bearing `enum` variant:
  ```text
  <EnumName>|<VariantName>|<field_0>|<field_1>|...
  ```
- Field format `<field_i>`:
  ```text
  <guard><field_name>:<canonical_type><exact_len>
  ```
  where:
  - `<guard>` is `[<bit_name>]` (the segment after the final `.` in `#[guard(flags.bit_name)]`) or empty;
  - `<exact_len>` is `{exact_len=<N>}` when `#[exact_len(N)]` is present on the field, or empty.
- `<canonical_type>` canonicalization:
  - `type` aliases are **recursively expanded** to their underlying wire type while preserving alias `{exact_len=<N>}` constraints (alias names are excluded from the C-ID);
  - `bytes[N]` → `bytes[<N>]`;
  - `Optional<T>` → `Optional<<T>>`;
  - `Vec<T>` → `Vec<<T>>`;
  - `Map<K, V>` → `Map<<K>,<V>>` (no space after the comma).

### 7.2 Hashing and Wire Representation

```text
hash_hex = lowercase_hex(BLAKE3(canonical_form.as_bytes()))
cid_hex  = hash_hex[0..16]       // first 16 hex characters (64 bits)
cid_wire = hex_decode(cid_hex)   // 8 raw bytes in hex-pair order
```

Excluded from C-ID computation:
- `#[version(...)]` (Layer number);
- whitespace, newlines, comments, and trailing commas;
- `type` alias names (when underlying wire type and constraints match);
- `#[deprecated("...")]` attributes;
- declarations inside `functions { ... }`.

## 8. Layer Versioning and Negotiation

- Every schema must begin with `#[version(N)]`, where `N` is a `u16` in `0..=65,535`.
- Each Layer is an independent schema snapshot. There is no Layer inheritance, `extends`, `@since`, or implicit version range.
- Negotiation (`LayerSupport::negotiate(requested)`):
  - succeeds with `Ok(requested)` if and only if `requested` is in the compiled supported Layer set;
  - otherwise returns `LayerVersionNotSupported { requested }`.
- `is_backward_compatible(old, new)` is an opt-in developer migration audit and does not participate in runtime Layer negotiation.

## 9. Declarative RPC Functions and Transport Contract

A `functions { service.method: RequestType -> ResultType; }` block defines a method catalog and typed API facades (`methods::Api`, `NewAPI`, `createApi`, `create_api`).

- On the wire, a request is simply `encode(RequestType)` (or 0 bytes for `Empty`) and a response is `encode(ResultType)` (or 0 bytes for `Empty`).
- The method name is passed to the transport callback (`call(method, request_bytes) -> response_bytes`), never injected into the struct wire payload.
- Stream transports (TCP+TLS) own framing (`Encoder::write_vectored` in Rust allows writing frame header, packet body, and trailer in one vectored write without concatenation). Message-framed transports (QUIC streams, WebSocket binary frames, WebTransport) use their native message boundaries.

## 10. Borrowed / Lazy Views and Error Model

### 10.1 Zero-Copy / Lazy Decoder Requirements

Borrowed and lazy views (`TypeRef<'a>` in Rust, `*LazyView` in Go and TypeScript, `BorrowedPacket` in Python) **MUST** preserve full validation safety:
- enforce `max_packet_size`, C-IDs, field bounds, absence of trailing bytes, collection limits, and strict `Map` key ordering/uniqueness;
- prevent out-of-bounds reads during lazy element access (`.at(i)` / iteration);
- retain ownership of the backing packet buffer for the lifetime of the view (or enforce it statically via lifetimes such as `&'a [u8]` in Rust).

### 10.2 Standard Error Codes (`WireError`)

| Error | Condition |
| --- | --- |
| `UnexpectedEof` | Input ended before the required bytes were available |
| `InvalidVarInt` | Non-canonical VarInt (trailing `0x00` byte) or >10 bytes |
| `IntegerOverflow` | 64-bit VarInt overflow or length conversion overflow into `usize` |
| `PacketTooLarge` | Exceeds `max_packet_size`, `max_bytes_field_size`, or `max_collection_items` |
| `InvalidUtf8` | `String` payload is not valid UTF-8 |
| `MalformedConstructor` | Trailing bytes, `bool`/`Optional` tag not in `{0, 1}`, `exact_len` mismatch, unsorted/duplicate `Map` keys |
| `InvalidCId` | Malformed C-ID hex string (not 16 hex digits) |
| `UnknownCId` | Leading 8 C-ID bytes do not match the expected struct or enum variant |
| `InvalidEnum` | Unknown numeric discriminant for a unit `enum` |

## 11. Reference Golden Vector

Schema: `examples/messenger.typ` (`#[version(10)]`), struct `User`:

```rust
struct User {
    id: u64,
    username: String,
    display_name: String,
    flags: UserFlags,          // #[flags(u16)], HasAvatar = 2
    #[guard(flags.has_avatar)]
    avatar_url: String,
    presence: Presence,        // Online = 0
    roles: Vec<String>,
}
```

Value:
- `id = 7`, `username = "ada"`, `display_name = "Ada"`, `flags = 0`, `avatar_url = None`, `presence = Online (0)`, `roles = []`.

Canonical form of `User`:
```text
User|id:u64|username:String|display_name:String|flags:UserFlags|[has_avatar]avatar_url:String|presence:Presence|roles:Vec<String>
```

Computed C-ID: `acb38da67a712058`.

Encoded packet (35 bytes, hex):
```text
acb38da67a712058070000000000000003616461034164610000000000000000000000
```

Byte-by-byte breakdown:

| Offset | Bytes (hex) | Meaning |
| --- | --- | --- |
| `0..8` | `ac b3 8d a6 7a 71 20 58` | `User` Constructor ID |
| `8..16` | `07 00 00 00 00 00 00 00` | `id: u64 = 7` (LE) |
| `16..20` | `03 61 64 61` | `username: String = "ada"` (`varint(3)` + UTF-8) |
| `20..24` | `03 41 64 61` | `display_name: String = "Ada"` (`varint(3)` + UTF-8) |
| `24..26` | `00 00` | `flags: UserFlags (u16) = 0` (`HasAvatar` bit clear → `avatar_url` occupies 0 bytes) |
| `26..34` | `00 00 00 00 00 00 00 00` | `presence: Presence (u64) = 0` (`Online`, LE) |
| `34..35` | `00` | `roles: Vec<String>` (`varint(0)` — empty vector) |
