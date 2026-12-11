# Руководство по написанию схем Typikon (`.typ`)

[![README](https://img.shields.io/badge/README-5865F2?style=for-the-badge&logo=bookstack&logoColor=white)](README.md)
[![Спецификация](https://img.shields.io/badge/%D0%A1%D0%BF%D0%B5%D1%86%D0%B8%D1%84%D0%B8%D0%BA%D0%B0%D1%86%D0%B8%D1%8F-Wire%20Codec-0969DA?style=for-the-badge&logo=gitbook&logoColor=white)](SPEC.md)
[![AI-Agents Guide](https://img.shields.io/badge/AI--Agents%20Guide-8957E5?style=for-the-badge&logo=openai&logoColor=white)](AGENTS_SCHEMA_GUIDE.md)
[![English](https://img.shields.io/badge/English-2D333B?style=for-the-badge&logo=libretranslate&logoColor=white)](SCHEMA_GUIDE.en.md)

Это практическое руководство для разработчиков: как проектировать, писать, проверять и развивать схемы `.typ` для **Typikon v0.4.3**. Если вам нужны побайтовые детали сериализации и расчёта C-ID, откройте [Спецификацию Wire Codec](SPEC.md); если схему пишет LLM-агент, передайте ему [AGENTS_SCHEMA_GUIDE.md](AGENTS_SCHEMA_GUIDE.md).

---

## 1. Из чего состоит файл `.typ`

Каждая схема — это один текстовый файл с расширением `.typ`:

1. **Обязательный заголовок версии Layer** в самом начале файла: `#[version(N)]` (`0..=65535`).
2. **Объявления типов** в любом порядке: `type` (алиасы), `#[flags(...)] enum`, `enum` (unit или с полями), `struct`.
3. **Опциональный блок RPC-методов** `functions { ... }` — если он есть, он **обязательно** должен идти последним в файле.

Поддерживаются однострочные комментарии `// ...` и блочные `/* ... */`. По умолчанию комментарии не попадают в `public.typ`, но их можно сохранить флагом `--preserve-comments`.

### Минимальный рабочий пример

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

## 2. Типы данных

### Примитивы

| Тип | Описание | На wire |
| --- | --- | --- |
| `bool` | Логическое значение | 1 байт (`0x00` или `0x01`) |
| `u8`, `u16`, `u32`, `u64`, `u128` | Беззнаковые целые | Little-endian (1..16 байт) |
| `i8`, `i16`, `i32`, `i64`, `i128` | Знаковые целые (two's complement) | Little-endian (1..16 байт) |
| `f32`, `f64` | IEEE-754 с плавающей точкой | Little-endian (4 / 8 байт) |
| `String` | Валидная UTF-8 строка | `varint(len) + utf8_bytes` |

### Байты и ограничения длины

У вас есть три способа описать бинарные данные — выбирайте по задаче:

- **`bytes[N]`** (`N > 0`) — фиксированный массив байт. На wire длина **не пишется**, сразу идут `N` байт. Идеально для хэшей (`bytes[32]`), UUID (`bytes[16]`), подписей (`bytes[64]`). Значение `bytes[0]` запрещено.
- **`Vec<u8>`** — произвольный буфер байт переменной длины (`varint(len) + bytes`).
- **`Vec<u8> #[exact_len(N)]`** — буфер с префиксом длины на wire, но валидатор кодека гарантирует `len == N` при кодировании и декодировании.

```rust
type DeviceId = bytes[16];                  // 16 байт без префикса длины
type Token = Vec<u8> #[exact_len(48)];      // varint(48) + 48 байт, строгая проверка

struct Packet {
    device: DeviceId,
    payload: Vec<u8>,
    signature: Vec<u8> #[exact_len(64)],
}
```

> `#[exact_len(N)]` разрешён **только** для `Vec<u8>` (напрямую на поле или в `type`-алиасе) и **запрещён** для `bytes[N]`, `String` или `Vec<T>` с `T != u8`.

### Составные типы

- **`Optional<T>`** — опциональное значение (`0x00` для `None`, `0x01 + value` для `Some`). Вложенный `Optional<Optional<T>>` запрещён.
- **`Vec<T>`** — список элементов (`varint(count) + items`).
- **`Map<K, V>`** — словарь (`varint(count) + entries`).
  - Ключом `K` может быть **только** упорядочиваемый примитив: `bool`, `u8..u128`, `i8..i128`, `String`.
  - **Запрещены в качестве ключа**: `f32`, `f64`, структуры, enum'ы, алиасы, `bytes[N]`, `Vec`, `Optional`, `Map`.
  - На wire ключи всегда идут в строго возрастающем порядке; дубликаты отклоняются декодером.

Максимальная глубина вложенности типов (`Vec<Map<String, Vec<...>>>`) — **100**.

---

## 3. Конструкторы: `struct`, `enum`, `#[flags]`

### Структуры (`struct`)

Каждая структура — это конструктор с автоматически вычисляемым 8-байтным **C-ID** (BLAKE3 от канонической сигнатуры). Поля сериализуются строго в порядке объявления.

```rust
struct Attachment {
    id: u64,
    name: String,
    mime_type: String,
    size: u64,
}
```

> Не пишите `#[cid(...)]` вручную в исходной схеме. Атрибут `#[cid(...)]` генерируется компилятором в `public.typ`. Если указать его вручную, компилятор проверит совпадение с каноническим C-ID и отвергнет неверный хэш.

### Перечисления (`enum`)

Typikon различает два вида `enum`:

1. **Unit enum** (все варианты без полей) — кодируется как `u64` little-endian без C-ID. **Каждый** вариант обязан иметь явное целое значение `= N`, все значения должны быть уникальны:

```rust
enum Presence {
    Online = 0,
    Away = 1,
    Offline = 2,
}
```

2. **Data-bearing enum** (хотя бы один вариант с `{ ... }`) — тегированное объединение (сумма-тип). Варианты с полями получают собственный 8-байтный C-ID и записываются как `C-ID + поля`:

```rust
enum Update {
    MessageCreated { message: Message },
    MessageEdited { chat_id: u64, message_id: u64, text: String },
    UserJoined { chat_id: u64, user: User },
}
```

### Битовые флаги (`#[flags(...)]`) и `#[guard(...)]`

Битовая маска объявляется с базовым беззнаковым типом: `u8`, `u16`, `u32`, `u64` или `u128`. Индексы битов должны быть строго меньше разрядности типа (`0..7` для `u8`, `0..15` для `u16` и т. д.).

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

**Правила для `#[guard(owner.bit)]`:**
- Поле `owner` обязано быть объявлено **раньше** в той же структуре или варианте enum.
- Поле `owner` должно иметь тип `#[flags(...)]`.
- Имя бита сравнивается без учёта регистра и подчёркиваний: `HasReply` в `MessageFlags` соответствует `flags.has_reply`, `flags.HasReply` и `flags.hasreply`.
- Если бит не выставлен — поле **вообще не попадает на wire** (экономия 1 байта по сравнению с `Optional<T>`).

**Когда выбрать `#[guard]` вместо `Optional<T>`?**
- Используйте `#[guard]`, если в структуре 2 и более опциональных/булевых признака — всё упакуется в одну компактную маску флагов.
- Используйте `Optional<T>` для одиночного опционального поля или внутри `Vec<Optional<T>>` / `Map<K, Optional<V>>`.

### Пометка устаревших полей и методов (`#[deprecated]`)

```rust
struct Profile {
    flags: UserFlags,

    #[guard(flags.has_avatar)]
    #[deprecated("use avatar_hash instead")]
    avatar_url: String,
}
```

> **Важно про порядок атрибутов поля:** если у поля есть и `#[guard(...)]`, и `#[deprecated("...")]`, то `#[guard(...)]` **всегда идёт первым**, затем `#[deprecated("...")]`, затем `имя: Тип`, и только после типа — `#[exact_len(N)]`.

---

## 4. Блок `functions` (RPC-контракты)

Если протокол описывает RPC-методы, добавьте блок `functions` **в самом конце файла**:

```rust
functions {
    auth.login: LoginRequest -> LoginResponse;
    #[deprecated("use auth.logout_v2")]
    auth.logout: Empty -> Empty;
}
```

Правила:
- Имя метода имеет строго формат `service.method` (две непустые части через точку).
- Имена методов уникальны в рамках схемы.
- В качестве типа запроса или ответа можно указать любой объявленный в схеме тип (`struct`, `enum`, `flags`, `type`) или встроенный тип `Empty`.
- Объявлять собственный тип с именем `Empty` запрещено — имя зарезервировано.

---

## 5. Проверка и генерация кода

Проверьте схему без записи файлов:

```bash
cargo run -- check path/to/schema.typ
```

Сгенерируйте эталонный Rust-кодек, `public.typ` (с вычисленными C-ID) и нужные языковые адаптеры:

```bash
cargo run -- generate all path/to/schema.typ \
  --out-dir ./generated \
  --target python,golang,typescript
```

Полезные опции `generate`:
- `backend` — только кодеки без `public.typ`.
- `public` — только `public.typ` (можно перекомпилировать повторно для проверки неизменности C-ID).
- `--public-format compact` — компактный вывод `public.typ`.
- `--preserve-comments` — перенести комментарии из исходной схемы в `public.typ`.

---

## 6. Эволюция схем и обратная совместимость

В Typikon каждый `#[version(N)]` (**Layer**) — это независимый снимок схемы. Клиент и сервер согласуют точную версию Layer до обмена данными.

Если вы развиваете схему и хотите, чтобы новый Layer мог читать пакеты старого (аудит через `is_backward_compatible`):

| Изменение | Совместимость | Почему |
| --- | --- | --- |
| Добавить новый `struct`, `enum`, `flags`, `type` | Безопасно | Не затрагивает существующие C-ID |
| Добавить новый вариант в `enum` | Безопасно | Старые варианты сохраняют свои C-ID / значения |
| Добавить новый бит в `#[flags(...)]` (той же ширины) | Безопасно | Старые биты остаются на прежних позициях |
| Изменить тип, имя, порядок или `#[guard]` существующего поля | Ломает совместимость | Меняется каноническая строка и 8-байтный C-ID |
| Добавить или удалить поле в существующем `struct` | Ломает совместимость | Поля позиционные, C-ID меняется |
| Изменить ширину `#[flags(u16 -> u32)]` | Ломает совместимость | Меняется размер поля маски на wire |
| Изменить `#[exact_len(N)]` или целевой тип `type`-алиаса | Ломает совместимость | Алиас раскрывается в C-ID конструкторов |

**Практический совет:** если нужно расширить существующую структуру без ломки старых клиентов, создайте новую структуру (например, `MessageV2`) или новый вариант в `enum`, а старую пометьте `#[deprecated("...")]` и поднимите `#[version(N + 1)]`.
