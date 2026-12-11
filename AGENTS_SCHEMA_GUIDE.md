# Typikon `.typ` Schema Guide for AI Agents (v0.4.3)

[![README (RU)](https://img.shields.io/badge/README%20(RU)-5865F2?style=for-the-badge&logo=bookstack&logoColor=white)](README.md)
[![README (EN)](https://img.shields.io/badge/README%20(EN)-5865F2?style=for-the-badge&logo=bookstack&logoColor=white)](README.en.md)
[![Wire Spec](https://img.shields.io/badge/Wire%20Spec-0969DA?style=for-the-badge&logo=gitbook&logoColor=white)](SPEC.en.md)
[![Human Guide](https://img.shields.io/badge/Human%20Guide-3FB950?style=for-the-badge&logo=readthedocs&logoColor=white)](SCHEMA_GUIDE.en.md)

> **Purpose:** Concise, zero-ambiguity reference for LLM coding agents generating, editing, or auditing Typikon `.typ` schemas. Follow every rule below literally; always verify output with `cargo run -- check <file>.typ`.

---

## 1. Exact Grammar (EBNF)

```ebnf
schema        ::= "#[version(" uint16 ")]" item* functions_blk? EOF
item          ::= alias | flags | struct | enum

alias         ::= "type" IDENT "=" type exact_len? ";"?
flags         ::= "#[flags(" flags_width ")]" "enum" IDENT "{" flag_bit* "}"
flags_width   ::= "u8" | "u16" | "u32" | "u64" | "u128"
flag_bit      ::= IDENT "=" uint64 ","?

struct        ::= cid_attr? "struct" IDENT "{" field_list? "}"
enum          ::= "enum" IDENT "{" enum_variant* "}"
enum_variant  ::= cid_attr? IDENT ( "{" field_list? "}" )? ( "=" uint64 )? ","?

field_list    ::= field ( "," field )* ","?
field         ::= guard_attr? deprecated? IDENT ":" type exact_len?

functions_blk ::= "functions" "{" function* "}"
function      ::= deprecated? IDENT "." IDENT ":" IDENT "->" IDENT ";"?

cid_attr      ::= "#[cid(" HEX16 ")]"
guard_attr    ::= "#[guard(" IDENT "." IDENT ")]"
deprecated    ::= "#[deprecated(\"" CHAR* "\")]"
exact_len     ::= "#[exact_len(" usize ")]"

type          ::= primitive
                | IDENT
                | "bytes[" usize "]"
                | "Optional<" type ">"
                | "Vec<" type ">"
                | "Map<" map_key "," type ">"

primitive     ::= "bool" | "u8" | "u16" | "u32" | "u64" | "u128"
                | "i8" | "i16" | "i32" | "i64" | "i128"
                | "f32" | "f64" | "String"
map_key       ::= "bool" | "u8" | "u16" | "u32" | "u64" | "u128"
                | "i8" | "i16" | "i32" | "i64" | "i128" | "String"

IDENT         ::= [A-Za-z_][A-Za-z0-9_]*
```

Comments: `// ...` to EOL, `/* ... */` non-nested (unterminated `/*` is a parse error).

---

## 2. Hard Compiler & Validator Invariants

Violating any rule below causes `parse_schema` / `typikon check` to fail:

1. **Header first:** `#[version(N)]` MUST be the first non-trivia token; `N` must fit `u16` (`0..=65535`).
2. **`functions` block last:** If present, `functions { ... }` MUST be the final section before EOF. No items may follow it.
3. **Unique top-level names & reserved `Empty`:** All `type`, `struct`, `enum`, and `#[flags]` names must be unique. Never declare an item named `Empty` — `Empty` is reserved exclusively for `functions` request/result types.
4. **Strict attribute order on fields:**
   - **VALID:** `#[guard(flags.bit)] #[deprecated("msg")] name: Vec<u8> #[exact_len(32)],`
   - **INVALID:** `#[deprecated("msg")] #[guard(flags.bit)] ...` (parser expects `guard` BEFORE `deprecated`, and `exact_len` AFTER the type).
5. **Never invent `#[cid(...)]`:** Omit `#[cid(...)]` in source schemas. Only `public.typ` contains computed BLAKE3 C-IDs; any manual mismatch fails validation (`C-ID does not match its canonical form`).
6. **`bytes[N]` constraint:** `N` MUST be `> 0`. Never combine `bytes[N]` with `#[exact_len(...)]`.
7. **`#[exact_len(N)]` constraint:** Allowed ONLY on `Vec<u8>` (on a field or `type` alias). Rejected on `String`, `bytes[N]`, or `Vec<T>` where `T != u8`.
8. **`Optional<T>` constraint:** `Optional<Optional<T>>` is forbidden.
9. **`Map<K, V>` key constraint:** `K` MUST be a literal orderable primitive (`bool`, `u8..u128`, `i8..i128`, `String`). **Never** use `f32`, `f64`, a `type` alias, `bytes[N]`, `struct`, `enum`, `flags`, `Vec`, `Optional`, or `Map` as `K`.
10. **Unit vs. data-bearing `enum`:**
    - If **all** variants have no `{ ... }` fields → **unit enum**: every variant MUST have a unique `= <u64>` value and MUST NOT have `#[cid(...)]`.
    - If **any** variant has `{ ... }` fields → **data-bearing enum**: variants with fields carry C-IDs.
11. **`#[flags(W)]` constraints:**
    - `W` ∈ `{u8, u16, u32, u64, u128}` (`width` = 8, 16, 32, 64, 128).
    - Every bit index `v` MUST satisfy `0 <= v < width`.
    - Bit indices must be unique; bit names must be unique after normalization (lowercase, `_` removed).
12. **`#[guard(owner.bit)]` constraints:**
    - `owner` MUST be a field declared **earlier** in the same `struct` or `enum` variant.
    - `owner`'s type MUST be a `#[flags(...)]` enum (not a `type` alias to flags).
    - `bit` must match a bit in that flags enum after normalization (`HasAvatar` == `has_avatar`).
13. **`functions` constraints:**
    - Method name MUST be `service.method` (dot-separated, non-empty parts, unique).
    - Request and result MUST be either `Empty` or a declared top-level item name (not raw primitives like `u64` or `String` directly — wrap in a `struct` or `type` alias).
14. **Nesting limit:** Type nesting depth (`Vec<Optional<Map<...>>>`) MUST NOT exceed `100`.
15. **No unsupported syntax:** Do NOT emit `use`, `import`, `pub`, `mod`, generics (`struct Foo<T>`), default field values (`x: u32 = 0`), tuple structs (`struct Foo(u32)`), `Option<T>` (must be `Optional<T>`), `HashMap` (must be `Map`), or `usize`/`isize`.

---

## 3. Design Heuristics for Agents

- **Binary IDs / hashes / signatures:** Use `bytes[N]` (zero length-prefix overhead) unless the wire contract specifically requires a length prefix (`Vec<u8> #[exact_len(N)]`).
- **2+ optional fields in a struct:** Declare a `#[flags(u8|u16|u32)]` enum and place the `flags` field **before** the guarded fields using `#[guard(flags.has_foo)]`. Use `Optional<T>` only for isolated optional fields or inside containers (`Vec<Optional<T>>`).
- **Timestamps / IDs:** Prefer `u64` or `i64` (never `usize`).
- **RPC payloads:** Wrap primitives in named request/response structs (`struct PingRequest { nonce: u64, }`) because `functions` only accepts top-level item names or `Empty`.
- **Backward-compatible schema edits:**
  - **Safe:** Add new top-level items, append new `enum` variants, add new bits to existing `#[flags(...)]` (same width).
  - **Breaking (changes C-ID / wire layout):** Reordering, renaming, adding, removing, or retyping fields in an existing `struct` or `enum` variant; changing `#[flags]` width; changing `type` alias target or `#[exact_len]`. When making breaking changes, bump `#[version(N + 1)]` or add a new versioned constructor.

---

## 4. Reference Template

```rust
#[version(1)]

type TraceId = bytes[16];
type SessionToken = Vec<u8> #[exact_len(32)];

#[flags(u16)]
enum ItemFlags {
    HasDescription = 0,
    HasThumbnail = 1,
    IsArchived = 2,
}

enum ItemState {
    Draft = 0,
    Published = 1,
}

struct Item {
    id: u64,
    trace_id: TraceId,
    flags: ItemFlags,
    #[guard(flags.has_description)]
    description: String,
    #[guard(flags.has_thumbnail)]
    thumbnail: Vec<u8>,
    state: ItemState,
    tags: Vec<String>,
    attributes: Map<String, String>,
}

enum Event {
    ItemCreated { item: Item },
    ItemDeleted { item_id: u64, reason: Optional<String> },
}

struct GetItemRequest {
    item_id: u64,
    token: SessionToken,
}

functions {
    items.get: GetItemRequest -> Item;
    items.health: Empty -> ItemState;
}
```

---

## 5. Mandatory Agent Verification Loop

After writing or editing any `.typ` file, ALWAYS run:

```bash
# 1. Parse + semantic validation
cargo run -- check <path/to/schema.typ>

# 2. Full codegen smoke test (Rust + public.typ + selected targets)
cargo run -- generate all <path/to/schema.typ> \
  --out-dir <out_dir> \
  --target python,golang,typescript

# 3. Verify public.typ round-trip (recompiles cleanly with verified C-IDs)
cargo run -- check <out_dir>/<stem>-<version>.public.typ
```

Common error messages and immediate fixes:

| Compiler Error | Cause & Fix |
| --- | --- |
| `expected #[version(` | Missing or misplaced `#[version(N)]` at top of file |
| `functions block must be the final schema section` | Move `functions { ... }` to the bottom of the file |
| `duplicate item name` | Duplicate top-level name or an item named `Empty` |
| `guard must reference an earlier field` | Move the `flags` field above all `#[guard(flags.*)]` fields |
| `guard owner must be a flags type` | Guard owner must be a `#[flags(...)]` enum directly (not an alias) |
| `guard references an unknown flag bit` | Check spelling against the `#[flags]` enum bits |
| `exact_len is only valid for Vec<u8>` | Remove `#[exact_len]` or switch type to `Vec<u8>` |
| `map key must be an orderable primitive type` | Replace `Map` key with `String`, `bool`, or an integer primitive |
| `nested Optional is not supported` | Flatten `Optional<Optional<T>>` to `Optional<T>` or use a wrapper `struct` |
| `unit enum variant must have an integer value` | Add `= 0`, `= 1`, ... to every variant in a fieldless enum |
| `function references an unknown type` | Use `Empty` or a declared top-level item name for request/result |
