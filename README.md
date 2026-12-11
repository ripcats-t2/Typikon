# Typikon Protocol

![Typikon Protocol](assets/cover.png)

[![Версия](https://img.shields.io/badge/%D0%92%D0%B5%D1%80%D1%81%D0%B8%D1%8F-0.4.2%20Beta-5865F2?style=for-the-badge&logo=github&logoColor=white)](#что-реально-проверено)
[![Тесты](https://img.shields.io/badge/%D0%A2%D0%B5%D1%81%D1%82%D1%8B-101%20Rust%20%2B%2012%20TS-3FB950?style=for-the-badge&logo=githubactions&logoColor=white)](#что-реально-проверено)
[![Evgeny Gerber](https://img.shields.io/badge/Evgeny%20Gerber-2AABEE?style=for-the-badge&logo=telegram&logoColor=white)](https://ripcats.t.me)
[![Спецификация](https://img.shields.io/badge/%D0%A1%D0%BF%D0%B5%D1%86%D0%B8%D1%84%D0%B8%D0%BA%D0%B0%D1%86%D0%B8%D1%8F-Wire%20Codec-0969DA?style=for-the-badge&logo=gitbook&logoColor=white)](SPEC.md)
[![English](https://img.shields.io/badge/English-2D333B?style=for-the-badge&logo=libretranslate&logoColor=white)](README.en.md)

**Typikon — язык схем и компилятор для типизированного бинарного wire-протокола.**

Опишите контракт в человекочитаемой схеме `.typ` — Typikon проверит её семантику и выпустит эталонный schema-specific Rust wire core, публичную схему с вычисленными **Constructor ID (C-ID)** и официальные адаптеры для Python, Go и TypeScript.

Rust core поддерживает zero-copy borrowed views для строк, байтов и lazy-коллекций; Go и TypeScript генерируют собственные нативные wire-кодеки с packet-backed lazy-коллекциями и owner-preserving обёртками, а Python кодирует и декодирует через эталонный Rust wire core (PyO3 + `pythonize`) с owner-backed `memoryview`.

> **Beta-версия (0.4.2).** Проект собирается, тестируется в CI и генерирует рабочие артефакты, но формат протокола и правила вычисления C-ID ещё могут измениться.

## Документация

- **[Спецификация Wire Codec (`SPEC.md`)](SPEC.md)** — эталонный бинарный формат, канонический VarInt, расчёт C-ID (BLAKE3), лимиты декодера, коды `WireError` и golden vector.
- **[Гайд по написанию схем `.typ` (`SCHEMA_GUIDE.md`)](SCHEMA_GUIDE.md)** — практическое руководство для разработчиков: типы, флаги, `#[guard]`, блок `functions` и правила совместимости Layer.
- **[Гайд по схемам для AI-агентов (`AGENTS_SCHEMA_GUIDE.md`)](AGENTS_SCHEMA_GUIDE.md)** — формальная EBNF-грамматика, строгие инварианты валидатора, шаблон и цикл проверки для LLM-агентов.

## Зачем нужен Typikon

Вместо ручной поддержки бинарного формата, сериализации и нескольких языковых реализаций контракт описывается один раз:

~~~text
schema.typ
    │
    ├── parser + semantic validation
    ├── canonical form + BLAKE3 C-ID
    ├── generated Rust wire core (reference)
    └── generated Python / Go / TypeScript adapters
~~~

На wire остаются бинарные данные. JSON не участвует в typed Go и TypeScript codec paths и не является форматом Typikon; Python binding также передаёт значения через PyO3/`pythonize` без JSON-сериализации.

Typikon задуман как кроссплатформенный протокол. На текущем этапе проект официально предоставляет адаптеры для **Python**, **Go** и **TypeScript**; в дальнейшем список реализаций может расширяться сообществом и новыми официальными bindings.

## Возможности

| Возможность | Что даёт |
| --- | --- |
| Декларативные `.typ`-схемы | Один источник истины для типов и wire-контракта |
| `struct` и data-bearing `enum` | Конструкторы с проверяемыми C-ID |
| Flags и `#[guard(...)]` | Условные поля без неявной nullable-семантики |
| `Optional<T>` и ограничения | Локальная optional-семантика, `bytes[N]` и `#[exact_len(N)]` |
| VarInt, коллекции и Map | Компактное и детерминированное кодирование |
| Layer negotiation | Явная проверка совместимости схем |
| Rust code generation | Эталонный wire-кодек с zero-copy borrowed views |
| Языковые адаптеры | Python (PyO3 поверх Rust core), Go (нативный Go wire-кодек + cgo-валидация), TypeScript (нативный TS wire-кодек + Node-API addon) |
| Строгая валидация и лимиты | Предсказуемое поведение на повреждённом вводе |

## Быстрый старт

~~~bash
cargo run -- check examples/messenger.typ
# valid Layer 10: messenger.typ

cargo run -- --help
cargo run -- --version
cargo run -- generate --help

cargo run -- generate all examples/messenger.typ \
  --out-dir ./generated/messenger \
  --target python,golang,typescript

# только backend-файлы
cargo run -- generate backend examples/messenger.typ \
  --out-dir ./generated/backend \
  --target python,golang,typescript

# только public.typ
cargo run -- generate public examples/messenger.typ \
  --out-dir ./generated/public

# public.typ можно повторно скомпилировать
cargo run -- generate all examples/messenger-10.public.typ \
  --out-dir ./generated/from-public

# компактный public.typ при необходимости
cargo run -- generate public examples/messenger.typ \
  --out-dir ./generated/public-compact \
  --public-format compact
~~~

Проверки репозитория (совпадают с `.github/workflows/checks.yml`):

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

# Python (сборка PyO3-расширения)
cargo build --manifest-path bindings/python/Cargo.toml --locked

# Fuzz target (локальная проверка компиляции)
cargo check --manifest-path fuzz/Cargo.toml
~~~

## Язык схем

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

### Синтаксис и типы

Файл начинается с обязательного Layer, после которого идут объявления type alias, flags, структур, enum и опционального блока `functions`:

Значение `#[version(...)]` хранится как `u16` и поддерживает диапазон от `0` до `65 535` включительно.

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

Поддерживаемые типы:

| Категория | Типы |
| --- | --- |
| Логика | `bool` |
| Беззнаковые числа | `u8`, `u16`, `u32`, `u64`, `u128` |
| Знаковые числа | `i8`, `i16`, `i32`, `i64`, `i128` |
| Числа с плавающей точкой | `f32`, `f64` |
| Текст и байты | `String`, `Vec<u8>`, `bytes[N]` |
| Опциональность и пустой payload | `Optional<T>`, `Empty` (для RPC-функций) |
| Коллекции | `Vec<T>`, `Map<K, V>` |
| Пользовательские типы | имена `struct`, `enum`, flags и `type`-алиасов |

Фиксированные байты и ограничения длины задаются явно: `bytes[N]` кодируется как `[u8; N]` без length-prefix, а `Vec<u8> #[exact_len(N)]` проверяется при encode/decode. Для повторного использования можно объявить алиас: `type ConnectionId = bytes[16];`.

`Vec<T>` может быть вложенным: `Vec<Vec<u8>>`, `Map<String, Vec<Message>>`. Ключ `Map<K, V>` должен быть primitive-типом, кроме `f32` и `f64`; пары кодируются в отсортированном порядке. Нарушение этого правила даёт semantic-validation error на этапе `parse_schema`, без паники.

Комментарии в `.typ` работают как в Rust и полностью игнорируются:

```rust
// короткий комментарий
/* многострочный
   комментарий */
```

Для transport-level framing `Encoder` также предоставляет `write_vectored`: header, packet и trailer можно отправить через один vectored write без промежуточной конкатенации. API не привязан к TCP и подходит для TCP+TLS-адаптеров; QUIC, WebSocket и WebTransport могут использовать тот же готовый packet buffer и собственные message/frame boundaries.

### Flags и Guard-биты

Flags — это enum с атрибутом `#[flags(u8)]`, `#[flags(u16)]`, `#[flags(u32)]`, `#[flags(u64)]` или `#[flags(u128)]`. Значение после `=` — номер бита от `0` до последнего бита underlying-типа:

```rust
#[flags(u16)]
enum UserFlags {
    IsBot = 0,
    IsVerified = 1,
    HasAvatar = 2,
}
```

`#[guard(flags.bit_name)]` связывает поле с ранее объявленным flags-полем:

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

Механика guard на wire простая:

1. flags-поле кодируется в обычной позиции;
2. для каждого guarded-поля проверяется указанный бит;
3. бит `1` — поле кодируется сразу после предыдущего поля;
4. бит `0` — поле полностью пропускается и не занимает ни одного байта.

Поэтому flags-поле обязано физически идти раньше всех полей, которые от него зависят. В Rust API guarded-поля представлены как `Option<T>`: `Some(value)` при установленном бите и `None` при сброшенном. Flags сами по себе не являются constructor'ами и не получают Constructor ID.

При encode наличие guarded-поля — источник истины: генераторы Rust, Go, TypeScript и Python автоматически выставляют связанный бит для непустого значения и сбрасывают его для отсутствующего. Вручную синхронизировать `flags` не требуется; при decode wire-бит по-прежнему определяет, читать ли поле.

Для обычной локальной optional-семантики используется `Optional<T>`:

```rust
struct Profile {
    bio: Optional<String>,
    answers: Vec<Optional<String>>,
}
```

`Optional<T>` кодируется непосредственно перед значением: `0` означает `None`, `1` — `Some(T)`, после чего идёт обычное wire-представление `T`. Он композируется внутри `Vec` и `Map`; `Optional<Optional<T>>` запрещён. Для битовой компактности и именованных условий по-прежнему используются `flags` и `#[guard]`.

Ограничения можно закреплять на type alias и тогда они действуют во всех полях этого alias:

```rust
type SealedSession = Vec<u8> #[exact_len(49)];

struct Packet {
    session: SealedSession,
}
```

`#[exact_len(49)]` проверяет длину после обычного length-prefix wire-кодирования `Vec<u8>`; это не `bytes[49]`. Ограничение входит в expanded public schema, fingerprint/C-ID и compatibility checks.

Комментарии исходной схемы по умолчанию не попадают в public schema. Для их явного переноса используйте флаг `--preserve-comments`:

```rust
// User profile
struct User { id: u64 }
```

```bash
typikon generate public schema.typ --preserve-comments
```

Без флага генератор выводит короткое предупреждение на английском.

### Декларативные функции

Source schema может содержать отдельный блок `functions`. Каждая функция задаёт canonical method name, request type и result type. `Empty` — встроенный тип с нулевым payload.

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

Функции не входят в обычный wire payload и не меняют C-ID или fingerprint структур. `#[deprecated("...")]` помечает поле или функцию как устаревшие, сохраняя совместимость и передавая SDK подсказку для миграции. Functions и атрибуты переносятся в public schema в том же порядке.

Как и для полей `struct`, завершающий `;` у последней функции перед `}` можно не писать.

Генераторы также выпускают typed API-фасады: Rust получает `methods::Api`, Go — `NewAPI(call)`, TypeScript — `createApi(call)`, а Python — `create_api(call)`. Фасад сам берёт method constant из схемы, кодирует request и декодирует typed result; transport callback остаётся единственной точкой интеграции с сетью.

```rust
let api = methods::Api::new(&client);
let status = api.health.check(&Empty).await?;
let doc = api.document.get(&GetDocumentRequest { id: 1 }).await?;
```

### Struct, enum и unit enum

`struct` описывает один constructor:

```rust
struct User {
    id: u64,
    name: String,
}
```

Data-bearing `enum` описывает несколько вариантов, каждый со своим Constructor ID:

```rust
enum Update {
    NewMessage { message: Message },
    MessageEdited { id: u64, text: String },
}
```

Enum без полей — integer enum без Constructor ID. Значения должны быть явными и уникальными:

```rust
enum Presence {
    Offline = 0,
    Online = 1,
}
```

Trailing comma разрешена. Имена типов, полей и вариантов должны быть уникальными в своей области схемы. Generated-файлы не редактируются вручную.

### Wire-правила

- числа кодируются fixed-width в little-endian;
- строки и коллекции используют VarInt для длины или count;
- `Map<K, V>` принимает primitive-ключи, сортирует пары и отклоняет несортированные и дублирующиеся ключи;
- лимит пакета runtime — 4 MiB, максимальная глубина типов — 100;
- trailing bytes, malformed и truncated values отклоняются.

### Constructor ID (C-ID)

Constructor — это конкретный тип сообщения, который умеет кодироваться и декодироваться. Каждый `struct` и каждый data-bearing `enum` получает Constructor ID автоматически:

~~~text
AST constructor → canonical form (с раскрытием type alias) → BLAKE3
              → первые 16 hex-символов → 8 raw bytes на wire
~~~

Canonical form учитывает имя constructor'а, порядок полей, раскрытые типы и guard-условия. Форматирование, комментарии и имена type alias (если итоговый wire-тип и ограничения не меняются) не влияют на C-ID; Layer в него не входит, чтобы identity constructor'а оставалась общей между независимыми Layer. C-ID сейчас занимает 64 бита: для beta и локальной схемы этого достаточно, но публичный глобальный registry при росте экосистемы потребует namespace или расширенного формата.

~~~text
[8 raw C-ID bytes][encoded fields]
~~~

Артефакт `{name}-{layer}.public.typ` — read-only паспорт схемы с вычисленными `#[cid(...)]` и развёрнутым форматированием структур и data-bearing enum. Его можно повторно распарсить и сравнить с результатом компиляции.

## Demo: messenger

Основной пример — [`examples/messenger.typ`](examples/messenger.typ), схема Layer 10 для мессенджера с flags, presence, пользователями, вложениями, сообщениями и update-событиями. Рядом лежит воспроизводимый [`messenger-10.public.typ`](examples/messenger-10.public.typ).

CLI создаёт:

~~~text
messenger-10.rs              эталонный Rust wire core
messenger-10.public.typ      public schema с C-ID
python.messenger-10.rs       PyO3-мост к Rust wire core
messenger_10.py              Python-фасад поверх typikon_python
golang.messenger-10.rs       Rust cgo-мост для borrowed-валидации
messenger-10.go / .h         нативный Go wire-кодек и C header
typescript.messenger-10.rs   Rust Node-API addon для валидации
messenger-10.ts              нативный TypeScript wire-кодек
~~~

`fixtures/` содержит небольшие regression-схемы, а не готовые приложения.

## Runtime и bindings

Эталонная schema-specific реализация binary encode/decode и zero-copy borrowed views генерируется в Rust (`{name}-{layer}.rs`), а общий Rust runtime находится в [`src/wire.rs`](src/wire.rs), [`src/codec.rs`](src/codec.rs), [`src/constructor.rs`](src/constructor.rs) и связанных модулях. Языковые адаптеры устроены по-разному с учётом моделей памяти их runtime:

- **Python** — единственный адаптер, который кодирует и декодирует напрямую через эталонный Rust wire core: `python.{name}-{layer}.rs` компилируется в PyO3-расширение (`python -m pip install -e bindings/python`, схема задаётся через `TYPIKON_SCHEMA`), значения конвертируются через `pythonize` без JSON, а `BorrowedPacket` хранит owner-backed `memoryview`. Typed borrowed views для Python `str`/`list`/`dict` намеренно не обещаются, так как их lifetime контролируется Python object model.
- **Go** — генерирует самостоятельный нативный Go wire-кодек (`{name}-{layer}.go`) с borrowed и lazy views (`Borrow<Type>Lazy`); cgo-мост (`golang.{name}-{layer}.rs` + `.h`) используется только для ABI negotiation и borrowed-валидации (`Validate<Type>`).
- **TypeScript** — генерирует самостоятельный типизированный TypeScript wire-кодек (`{name}-{layer}.ts`) с borrowed views (`BorrowedPacket`) и packet-backed lazy-коллекциями (`LazyCollection`); нативный Node-API addon (`typescript.{name}-{layer}.rs`) используется для ABI negotiation и нативной валидации/заимствования (`encodeBinary`/`decodeBinary`/`validateBinary`/`borrowBinary`, `borrowTyped`).

Все реализации используют один бинарный wire-контракт и сверяются на общих golden-векторах.

## Layer и совместимость

Layer — самостоятельная версия схемы, а не наследуемый набор изменений:

~~~rust
let support = LayerSupport::new([6, 8, 10]);
assert_eq!(support.negotiate(8), Ok(8));
assert!(support.negotiate(9).is_err());
~~~

Поддержан только Layer, для которого реально собран backend. Иначе runtime возвращает `LayerVersionNotSupported`. Наследования Layer, `extends`, `@since` и неявного диапазона версий нет. Отдельная `is_backward_compatible(old, new)` — opt-in developer-проверка миграции схем; она не превращает Layer в наследуемую цепочку и не участвует в Layer negotiation.

## Идея и область применения

Typikon — собственная schema-driven реализация бинарного протокола, вдохновлённая **[TL](https://github.com/gotd/td)** и **[Protocol Buffers](https://github.com/protocolbuffers/protobuf)**. Проект рассчитан прежде всего на messenger-подобные системы, где важны компактные сообщения, явные версии Layer, стабильные Constructor ID, условные поля и один wire-контракт для нескольких языков.

Транспорт и прикладная логика в Typikon намеренно остаются отдельным уровнем. Здесь — схема, wire-кодирование, совместимость Layer и генерация адаптеров. Python binding устанавливается через `python -m pip install -e bindings/python`; native crates Go и TypeScript собираются отдельно.

## Что реально проверено

CI (`.github/workflows/checks.yml`) автоматически проверяет:

- **Rust** — `cargo fmt --check`, `cargo clippy --all-targets --all-features -- -D warnings` и **101 тест: 95 unit и 6 integration** (`4` в `tests/artifacts_and_cli.rs` и `2` в `tests/flatbuffers_comparison.rs`) через `cargo test --locked`. Покрыты парсер, семантическая валидация, кодогенерация, CLI, Layer/C-ID (включая раскрытие alias), wire round-trip, фиксированные массивы байтов и `#[exact_len]`, комментарии, `functions`, лимиты, повреждённый ввод, строгая сортировка и уникальность ключей `Map`, VarInt, `Optional<T>`, borrowed views, vectored writes, randomized inputs и сравнение с FlatBuffers.
- **TypeScript** — `npm ci && npm test && npm run build` в `bindings/typescript`: typecheck (`tsc --noEmit`), **12 unit и wire-тестов** (`node:test`) для фасада `src/index.ts` и сгенерированного кодека `messenger-10.ts` (golden wire vector, 64-bit `bigint`, авто-вычисление guard-битов, zero-copy aliasing в borrowed/lazy views, вложенные `Message`/`Update`, отклонение truncated/trailing/bad C-ID и несортированных/дублирующихся ключей `Map`), а также сборка `dist/`.
- **Go** — сборка `libtypikon` и `bindings/go/native` + `go test ./...` в `bindings/go`.
- **Python** — сборка PyO3-расширения через `cargo build --manifest-path bindings/python/Cargo.toml --locked`.

Дополнительные локальные проверки и бенчмарки:

- кросс-языковой round-trip и проверка сгенерированных Go views: `./tests/cross_language_roundtrip.sh`, `./tests/generated_go_views.sh`;
- компиляция fuzz-цели: `cargo check --manifest-path fuzz/Cargo.toml`;
- микробенчмарки wire и сравнение с FlatBuffers (не сетевые): `cargo bench --bench wire`, `cargo bench --bench compare`;
- сравнение runtime-языков на одном messenger payload: `TYPIKON_BENCH_ITERATIONS=10000 ./tests/language_benchmark.sh`;
- длительный стресс-тест: `TYPIKON_STRESS_SECONDS=172800 ./tests/long_validation.sh`.

## Структура

~~~text
.github/workflows/    CI-проверки (Rust, TypeScript, Go, Python)
src/                  parser, validator, runtime, compiler, codegen
examples/             messenger schema и public artifact
fixtures/             regression-схемы
bindings/python/      PyO3 binding (Rust wire core для Python)
bindings/go/          нативный Go-кодек, cgo binding и native crate
bindings/typescript/  TS-фасад, тесты (node:test) и Node-API native crate
tests/                CLI, artifact, FlatBuffers и cross-language проверки
CHANGELOG.md          история изменений с initial beta
~~~

История изменений и текущие ограничения beta ведутся в [`CHANGELOG.md`](CHANGELOG.md).

## Лицензия

Typikon распространяется по лицензии [MIT](LICENSE). Copyright © 2026 [ripcats](https://ripcats.t.me).
