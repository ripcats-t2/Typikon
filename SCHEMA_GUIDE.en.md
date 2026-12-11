# Typikon Schema Authoring Guide (`.typ`)

[![README](https://img.shields.io/badge/README-5865F2?style=for-the-badge&logo=bookstack&logoColor=white)](README.en.md)
[![Specification](https://img.shields.io/badge/Specification-Wire%20Codec-0969DA?style=for-the-badge&logo=gitbook&logoColor=white)](SPEC.en.md)
[![AI-Agents Guide](https://img.shields.io/badge/AI--Agents%20Guide-8957E5?style=for-the-badge&logo=openai&logoColor=white)](AGENTS_SCHEMA_GUIDE.md)
[![Русский](https://img.shields.io/badge/%D0%A0%D1%83%D1%81%D1%81%D0%BA%D0%B8%D0%B9-2D333B?style=for-the-badge&logo=libretranslate&logoColor=white)](SCHEMA_GUIDE.md)

This practical guide explains how to design, write, validate, and evolve `.typ` schemas for **Typikon v0.4.2**. For byte-level encoding rules and C-ID hashing, see the [Wire Codec Specification](SPEC.en.md). If an LLM coding agent is writing schemas for you, hand it [AGENTS_SCHEMA_GUIDE.md](AGENTS_SCHEMA_GUIDE.md).

---

## 1. Anatomy of a `.typ` File

Every schema is a single `.typ` text file with three parts:

1. **Mandatory Layer version header** at the very top: `#[version(N)]` (`0..=65535`).
2. **Type declarations** in any order: `type` aliases, `#[flags(...)] enum`, `enum` (unit or data-bearing), and `struct`.
3. **Optional `functions { ... }` block** for RPC methods — if present, it **must** be the final section of the file.

Both `// line` and `/* block */` comments are supported. Comments are stripped from `public.typ` by default unless `--preserve-comments` is passed.

### Minimal Complete Example

```rust
#[version(1)]

#[flags(u16)]
enum UserFlags {
    IsBot = 0,
    HasAvatar = 1,
}

enum Presence {
    Online = 0,
    Offline = 1,
}

type Sha256 = bytes[32];

struct User {
    id: u64,
    username: String,
    flags: UserFlags,

    #[guard(flags.has_avatar)]
    avatar_hash: Sha256,

    presence: Presence,
}

struct GetUserRequest {
    user_id: u64,
}

functions {
    users.get: GetUserRequest -> User;
    system.ping: Empty -> User;
}
```

---

## 2. Data Types

### Primitives

| Type | Meaning | On the wire |
| --- | --- | --- |
| `bool` | Boolean | 1 byte (`0x00` or `0x01`) |
| `u8`, `u16`, `u32`, `u64`, `u128` | Unsigned integers | Little-endian (1..16 bytes) |
| `i8`, `i16`, `i32`, `i64`, `i128` | Signed two's-complement integers | Little-endian (1..16 bytes) |
| `f32`, `f64` | IEEE-754 floating-point | Little-endian (4 / 8 bytes) |
| `String` | Strict UTF-8 string | `varint(len) + utf8_bytes` |

### Byte Sequences and Length Constraints

Choose between three binary representations:

- **`bytes[N]`** (`N > 0`) — fixed-length raw byte array. No length prefix is written on the wire, only `N` raw bytes. Ideal for hashes (`bytes[32]`), UUIDs (`bytes[16]`), or signatures (`bytes[64]`). `bytes[0]` is rejected.
- **`Vec<u8>`** — variable-length byte buffer (`varint(len) + raw_bytes`).
- **`Vec<u8> #[exact_len(N)]`** — length-prefixed byte buffer where the codec strictly enforces `len == N` on both encode and decode.

```rust
type DeviceId = bytes[16];                  // 16 raw bytes, no length prefix
type Token = Vec<u8> #[exact_len(48)];      // varint(48) + 48 bytes, strictly checked

struct Packet {
    device: DeviceId,
    payload: Vec<u8>,
    signature: Vec<u8> #[exact_len(64)],
}
```

> `#[exact_len(N)]` is valid **only** on `Vec<u8>` (directly on a field or in a `type` alias) and is **rejected** on `bytes[N]`, `String`, or `Vec<T>` where `T != u8`.

### Composite Types

- **`Optional<T>`** — optional value (`0x00` for `None`, `0x01 + value` for `Some`). Nested `Optional<Optional<T>>` is rejected.
- **`Vec<T>`** — sequence (`varint(count) + elements`).
- **`Map<K, V>`** — ordered map (`varint(count) + key/value pairs`).
  - `K` **must** be an orderable primitive: `bool`, `u8..u128`, `i8..i128`, or `String`.
  - **Forbidden as keys**: `f32`, `f64`, structs, enums, aliases, `bytes[N]`, `Vec`, `Optional`, `Map`.
  - Keys must appear in strictly ascending order on the wire; duplicates or unsorted entries are rejected.

Maximum type nesting depth (`Vec<Map<String, Vec<...>>>`) is **100**.

---

## 3. Constructors: `struct`, `enum`, `#[flags]`

### Structs (`struct`)

Every `struct` is a constructor with an automatically computed 8-byte **C-ID** (BLAKE3 of its canonical signature). Fields are serialized strictly in declaration order.

```rust
struct Attachment {
    id: u64,
    name: String,
    mime_type: String,
    size: u64,
}
```

> Do not hand-write `#[cid(...)]` in source schemas. The compiler emits `#[cid(...)]` into `public.typ`. If present in input, the validator verifies it against the canonical hash and rejects mismatches.

### Enums (`enum`)

Typikon supports two enum kinds:

1. **Unit enum** (no variant has fields) — encoded as little-endian `u64` with no C-ID. **Every** variant must specify a unique integer discriminant `= N`:

```rust
enum Presence {
    Online = 0,
    Away = 1,
    Offline = 2,
}
```

2. **Data-bearing enum** (at least one variant has `{ ... }` fields) — tagged union. Each field-bearing variant gets its own 8-byte C-ID and encodes as `C-ID + fields`:

```rust
enum Update {
    MessageCreated { message: Message },
    MessageEdited { chat_id: u64, message_id: u64, text: String },
    UserJoined { chat_id: u64, user: User },
}
```

### Bit Flags (`#[flags(...)]`) and `#[guard(...)]`

Declare a bitmask over `u8`, `u16`, `u32`, `u64`, or `u128`. Bit indices must be strictly less than the bit width (`0..7` for `u8`, `0..15` for `u16`, etc.).

```rust
#[flags(u16)]
enum MessageFlags {
    HasReply = 0,
    HasEditDate = 1,
    Silent = 2,
}

struct Message {
    id: u64,
    flags: MessageFlags,

    #[guard(flags.has_reply)]
    reply_to_id: u64,

    #[guard(flags.has_edit_date)]
    edited_at: u64,
}
```

**Rules for `#[guard(owner.bit)]`:**
- `owner` must be declared **earlier** in the same struct or enum variant.
- `owner` must have a `#[flags(...)]` type.
- Bit names are matched case-insensitively with underscores ignored (`HasReply` matches `flags.has_reply`, `flags.HasReply`, or `flags.hasreply`).
- When a bit is `0`, the guarded field is **omitted completely from the wire** (saving 1 byte per absent field compared to `Optional<T>`).

**When to pick `#[guard]` vs. `Optional<T>`?**
- Prefer `#[guard]` when a struct has 2+ optional fields or boolean flags — presence packs into a single bitmask.
- Use `Optional<T>` for a single standalone optional field or inside `Vec<Optional<T>>` / `Map<K, Optional<V>>`.

### Deprecations (`#[deprecated]`)

```rust
struct Profile {
    flags: UserFlags,

    #[guard(flags.has_avatar)]
    #[deprecated("use avatar_hash instead")]
    avatar_url: String,
}
```

> **Attribute ordering matters:** on a field, `#[guard(...)]` **must** come first, followed by `#[deprecated("...")]`, then `name: Type`, and finally `#[exact_len(N)]` after the type.

---

## 4. The `functions` Block (RPC Contracts)

To declare RPC endpoints, add a `functions` block at the **very end** of the schema:

```rust
functions {
    auth.login: LoginRequest -> LoginResponse;
    #[deprecated("use auth.logout_v2")]
    auth.logout: Empty -> Empty;
}
```

Rules:
- Method names must use `service.method` format (two non-empty dot-separated identifiers) and be unique.
- Request and result types must reference any top-level schema item (`struct`, `enum`, `flags`, `type`) or the built-in `Empty` type.
- `Empty` is reserved and cannot be declared as a user type name.

---

## 5. Validating and Generating Code

Validate a schema without writing files:

```bash
cargo run -- check path/to/schema.typ
```

Generate the reference Rust wire core, `public.typ` (with computed C-IDs), and language adapters:

```bash
cargo run -- generate all path/to/schema.typ \
  --out-dir ./generated \
  --target python,golang,typescript
```

Useful `generate` options:
- `backend` — generate only language backends (no `public.typ`).
- `public` — generate only `public.typ` (can be recompiled later to verify C-ID stability).
- `--public-format compact` — compact `public.typ` formatting.
- `--preserve-comments` — keep source comments in `public.typ`.

---

## 6. Schema Evolution & Backward Compatibility

Each `#[version(N)]` (**Layer**) is an independent schema snapshot; peers negotiate an exact Layer before exchanging packets.

When evolving a schema while preserving compatibility with older packets (`is_backward_compatible` audit):

| Change | Compatibility | Why |
| --- | --- | --- |
| Add a new `struct`, `enum`, `flags`, or `type` | Safe | Existing C-IDs are untouched |
| Add a new variant to an `enum` | Safe | Existing variants keep their C-IDs / discriminants |
| Add a new bit to `#[flags(...)]` (same width) | Safe | Existing bit positions remain unchanged |
| Change type, name, order, or `#[guard]` of an existing field | Breaking | Changes canonical signature and 8-byte C-ID |
| Add or remove a field in an existing `struct` | Breaking | Fields are positional; C-ID changes |
| Change `#[flags(u16 -> u32)]` underlying width | Breaking | Changes bitmask wire size |
| Change an alias target or `#[exact_len(N)]` | Breaking | Aliases expand into constructor C-IDs |

**Best practice:** to evolve a message without breaking older consumers, introduce a new constructor (e.g., `MessageV2`) or a new `enum` variant, mark the old one `#[deprecated("...")]`, and bump `#[version(N + 1)]`.
