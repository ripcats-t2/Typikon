export interface TypikonNative { encodeBinary(layer: number, typeName: string, input: Uint8Array): Uint8Array; decodeBinary(layer: number, typeName: string, input: Uint8Array): Uint8Array; validateBinary(layer: number, typeName: string, input: Uint8Array): void; borrowBinary(layer: number, typeName: string, input: Uint8Array): Uint8Array; }

const __textEncoder = new TextEncoder();
const __textDecoder = new TextDecoder('utf-8', { fatal: true });
const __scratch = new ArrayBuffer(8);
const __scratchView = new DataView(__scratch);
const __scratchBytes = new Uint8Array(__scratch);

export class WireEncoder { private b = new Uint8Array(256); private p = 0; reset(): void { this.p = 0; } private grow(extra: number): void { const need = this.p + extra; if (need > 4 * 1024 * 1024) throw new Error('packet exceeds limit'); if (need <= this.b.length) return; let cap = this.b.length * 2; while (cap < need) cap *= 2; if (cap > 4 * 1024 * 1024) cap = 4 * 1024 * 1024; const next = new Uint8Array(cap); next.set(this.b.subarray(0, this.p)); this.b = next; } raw(v: Uint8Array): void { this.grow(v.length); this.b.set(v, this.p); this.p += v.length; } u8(v: number): void { this.grow(1); this.b[this.p++] = v & 255; } u16(v: number): void { this.grow(2); this.b[this.p++] = v & 255; this.b[this.p++] = (v >>> 8) & 255; } u32(v: number): void { this.grow(4); this.b[this.p++] = v & 255; this.b[this.p++] = (v >>> 8) & 255; this.b[this.p++] = (v >>> 16) & 255; this.b[this.p++] = (v >>> 24) & 255; } u64(v: bigint | number): void { const n = BigInt.asUintN(64, BigInt(v)); this.u32(Number(n & 0xffffffffn)); this.u32(Number(n >> 32n)); } i8(v: number): void { this.u8(v); } i16(v: number): void { this.u16(v); } i32(v: number): void { this.u32(v); } i64(v: bigint | number): void { this.u64(v); } f32(v: number): void { this.grow(4); __scratchView.setFloat32(0, v, true); this.b.set(__scratchBytes.subarray(0, 4), this.p); this.p += 4; } f64(v: number): void { this.grow(8); __scratchView.setFloat64(0, v, true); this.b.set(__scratchBytes, this.p); this.p += 8; } bool(v: boolean): void { this.u8(v ? 1 : 0); } varint(v: number): void { let n = v >>> 0; this.grow(5); while (n >= 128) { this.b[this.p++] = (n & 127) | 128; n >>>= 7; } this.b[this.p++] = n; } bytes(v: Uint8Array): void { this.varint(v.length); this.raw(v); } string(v: string): void { const len = v.length; if (len < 128) { this.grow(1 + len); const start = this.p; this.b[start] = len; let p = start + 1; let ascii = true; for (let i = 0; i < len; i++) { const c = v.charCodeAt(i); if (c >= 128) { ascii = false; break; } this.b[p++] = c; } if (ascii) { this.p = p; return; } } const encoded = __textEncoder.encode(v); this.varint(encoded.length); this.raw(encoded); } finish(): Uint8Array { return this.b.subarray(0, this.p); } finishCopy(): Uint8Array { return this.b.slice(0, this.p); } }
export class WireDecoder { private p = 0; constructor(private readonly b: Uint8Array, p = 0) { this.p = p; } position(): number { return this.p; } take(n: number): Uint8Array { if (n < 0 || this.p > this.b.length - n) throw new Error('truncated wire'); const v = this.b.subarray(this.p, this.p + n); this.p += n; return v; } skipBytes(): void { const n = this.varint(); if (n < 0 || this.p > this.b.length - n) throw new Error('truncated wire'); this.p += n; } u8(): number { if (this.p >= this.b.length) throw new Error('truncated wire'); return this.b[this.p++]; } u16(): number { if (this.p + 2 > this.b.length) throw new Error('truncated wire'); const v = this.b[this.p] | (this.b[this.p + 1] << 8); this.p += 2; return v; } u32(): number { if (this.p + 4 > this.b.length) throw new Error('truncated wire'); const v = (this.b[this.p] | (this.b[this.p + 1] << 8) | (this.b[this.p + 2] << 16) | (this.b[this.p + 3] << 24)) >>> 0; this.p += 4; return v; } u64(): bigint { const lo = this.u32(); const hi = this.u32(); return (BigInt(hi) << 32n) | BigInt(lo); } i8(): number { return (this.u8() << 24) >> 24; } i16(): number { const n = this.u16(); return (n << 16) >> 16; } i32(): number { return this.u32() | 0; } i64(): bigint { return BigInt.asIntN(64, this.u64()); } f32(): number { const s = this.take(4); return new DataView(s.buffer, s.byteOffset, 4).getFloat32(0, true); } f64(): number { const s = this.take(8); return new DataView(s.buffer, s.byteOffset, 8).getFloat64(0, true); } bool(): boolean { return this.u8() !== 0; } varint(): number { let n = 0; let shift = 0; for (let i = 0; i < 5; i++) { const b = this.u8(); if (i > 0 && b === 0) throw new Error('non-canonical varint'); if (i === 4 && b > 15) throw new Error('varint overflow'); n |= (b & 127) << shift; if (b < 128) return n >>> 0; shift += 7; } throw new Error('varint overflow'); } bytes(): Uint8Array { const n = this.varint(); return this.take(n); } string(): string { const n = this.varint(); if (n < 0 || this.p > this.b.length - n) throw new Error('truncated wire'); const start = this.p; this.p += n; if (n === 0) return ''; if (n <= 48) { let out = ''; let ascii = true; for (let i = 0; i < n; i++) { const c = this.b[start + i]; if (c >= 128) { ascii = false; break; } out += String.fromCharCode(c); } if (ascii) return out; } return __textDecoder.decode(this.b.subarray(start, start + n)); } seek(position: number): void { if (position < 0 || position > this.b.length) throw new Error('invalid decoder position'); this.p = position; } done(): void { if (this.p !== this.b.length) throw new Error('trailing bytes'); } }
const cidEq = (a: Uint8Array, b: Uint8Array): boolean => a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3] && a[4] === b[4] && a[5] === b[5] && a[6] === b[6] && a[7] === b[7];
const cid = (d: WireDecoder, want: Uint8Array): void => { if (!cidEq(d.take(8), want)) throw new Error('invalid constructor ID'); };
const hex = (s: string): Uint8Array => Uint8Array.from(s.match(/.{2}/g)!.map(x => parseInt(x, 16)));

export class LazyCollection<T> { constructor(private readonly wire: Uint8Array, private readonly start: number, readonly length: number, private readonly decode: (decoder: WireDecoder) => T) {} at(index: number): T { if (!Number.isInteger(index) || index < 0 || index >= this.length) throw new RangeError('collection index out of range'); const decoder = new WireDecoder(this.wire, this.start); let value!: T; for (let i = 0; i <= index; i++) value = this.decode(decoder); return value; } *[Symbol.iterator](): IterableIterator<T> { const decoder = new WireDecoder(this.wire, this.start); for (let i = 0; i < this.length; i++) yield this.decode(decoder); } }
export class BorrowedPacket<T> { constructor(readonly wire: Uint8Array, readonly view: T) {} }

const wireBytesCompare = (a: Uint8Array, b: Uint8Array): number => { for (let i = 0; i < Math.min(a.length, b.length); i++) { if (a[i] < b[i]) return -1; if (a[i] > b[i]) return 1; } return a.length - b.length; };

export type UserFlags = number;

export function encodeBinaryUserFlags(native: TypikonNative, wire: Uint8Array): Uint8Array { return native.encodeBinary(10, "userflags", wire); }
export function decodeBinaryUserFlags(native: TypikonNative, wire: Uint8Array): Uint8Array { return native.decodeBinary(10, "userflags", wire); }
export function validateBinaryUserFlags(native: TypikonNative, wire: Uint8Array): void { native.validateBinary(10, "userflags", wire); }

function write_userflags(e: WireEncoder, value: UserFlags): void { e.u16(value); }
function read_userflags(d: WireDecoder): UserFlags { return d.u16(); }
export function encodeUserFlagsInto(value: UserFlags, encoder: WireEncoder): Uint8Array { encoder.reset(); write_userflags(encoder, value); return encoder.finish(); }
export function encodeUserFlags(value: UserFlags): Uint8Array { const e = new WireEncoder(); write_userflags(e, value); return e.finish(); }
export function decodeUserFlags(wire: Uint8Array): UserFlags { const d = new WireDecoder(wire); const value = read_userflags(d); d.done(); return value; }

export type Presence = "Online" | "Away" | "Offline";

export function encodeBinaryPresence(native: TypikonNative, wire: Uint8Array): Uint8Array { return native.encodeBinary(10, "presence", wire); }
export function decodeBinaryPresence(native: TypikonNative, wire: Uint8Array): Uint8Array { return native.decodeBinary(10, "presence", wire); }
export function validateBinaryPresence(native: TypikonNative, wire: Uint8Array): void { native.validateBinary(10, "presence", wire); }

function write_presence(e: WireEncoder, value: Presence): void { switch (value) { case "Online": e.u64(0n); break; case "Away": e.u64(1n); break; case "Offline": e.u64(2n); break; } }
function read_presence(d: WireDecoder): Presence { switch (d.u64()) { case 0n: return "Online"; case 1n: return "Away"; case 2n: return "Offline"; default: throw new Error('invalid enum'); } }
export function encodePresenceInto(value: Presence, encoder: WireEncoder): Uint8Array { encoder.reset(); write_presence(encoder, value); return encoder.finish(); }
export function encodePresence(value: Presence): Uint8Array { const e = new WireEncoder(); write_presence(e, value); return e.finish(); }
export function decodePresence(wire: Uint8Array): Presence { const d = new WireDecoder(wire); const value = read_presence(d); d.done(); return value; }

export interface User {
  id: bigint;
  username: string;
  display_name: string;
  flags: UserFlags;
  avatar_url?: string;
  presence: Presence;
  roles: Array<string>;
}

export function encodeBinaryUser(native: TypikonNative, wire: Uint8Array): Uint8Array { return native.encodeBinary(10, "user", wire); }
export function decodeBinaryUser(native: TypikonNative, wire: Uint8Array): Uint8Array { return native.decodeBinary(10, "user", wire); }
export function validateBinaryUser(native: TypikonNative, wire: Uint8Array): void { native.validateBinary(10, "user", wire); }

const UserCID = hex("acb38da67a712058");
function write_user(e: WireEncoder, value: User): void { e.raw(UserCID); let effective_flags = value.flags; if (value.avatar_url !== undefined) effective_flags |= (1 << 2); else effective_flags &= ~(1 << 2); e.u64(value.id); e.string(value.username); e.string(value.display_name); write_userflags(e, effective_flags); if ((effective_flags & (1 << 2)) !== 0) { e.string(value.avatar_url!); } write_presence(e, value.presence); e.varint(value.roles.length); for (const item of value.roles) { e.string(item); } }
function read_user(d: WireDecoder): User { cid(d, UserCID); const value = {} as User; value.id = d.u64(); value.username = d.string(); value.display_name = d.string(); value.flags = read_userflags(d); if ((value.flags & (1 << 2)) !== 0) { value.avatar_url = d.string(); } value.presence = read_presence(d); value.roles = []; for (let i = d.varint(); i > 0; i--) { value.roles[value.roles.length] = d.string(); } return value; }
export function encodeUserInto(value: User, encoder: WireEncoder): Uint8Array { encoder.reset(); write_user(encoder, value); return encoder.finish(); }
export function encodeUser(value: User): Uint8Array { const e = new WireEncoder(); write_user(e, value); return e.finish(); }
export function decodeUser(wire: Uint8Array): User { const d = new WireDecoder(wire); const value = read_user(d); d.done(); return value; }

export interface UserView { id: bigint; username: Uint8Array; display_name: Uint8Array; flags: UserFlags; avatar_url?: Uint8Array; presence: Presence; roles: Array<Uint8Array>; }
function read_user_view(d: WireDecoder): UserView { cid(d, UserCID); const value = {} as UserView; value.id = d.u64(); value.username = d.bytes(); value.display_name = d.bytes(); value.flags = read_userflags(d); if ((value.flags & (1 << 2)) !== 0) { value.avatar_url = d.bytes(); } value.presence = read_presence(d); value.roles = Array.from({ length: d.varint() }, () => d.bytes()); return value; }
export function decodeUserView(wire: Uint8Array): UserView { const d = new WireDecoder(wire); const value = read_user_view(d); d.done(); return value; }
export function borrowUserView(wire: Uint8Array): BorrowedPacket<UserView> { return new BorrowedPacket(wire, decodeUserView(wire)); }

export interface UserLazyView { id: bigint; username: Uint8Array; display_name: Uint8Array; flags: UserFlags; avatar_url?: Uint8Array; presence: Presence; roles: LazyCollection<Uint8Array>; }
function read_user_lazy_view(d: WireDecoder, wire: Uint8Array): UserLazyView { const value = {} as UserLazyView; cid(d, UserCID); value.id = d.u64(); value.username = d.bytes(); value.display_name = d.bytes(); value.flags = read_userflags(d); if ((value.flags & (1 << 2)) !== 0) { value.avatar_url = d.bytes(); } value.presence = read_presence(d); const rolesCount = d.varint(); const rolesStart = d.position(); for (let i = 0; i < rolesCount; i++) { d.skipBytes() } value.roles = new LazyCollection(wire, rolesStart, rolesCount, (itemDecoder: WireDecoder) => itemDecoder.bytes()); return value; }
export function decodeUserLazyView(wire: Uint8Array): UserLazyView { const d = new WireDecoder(wire); const value = read_user_lazy_view(d, wire); d.done(); return value; }
export function borrowUserLazyView(wire: Uint8Array): BorrowedPacket<UserLazyView> { return new BorrowedPacket(wire, decodeUserLazyView(wire)); }

export interface Attachment {
  id: bigint;
  name: string;
  mime_type: string;
  size: bigint;
}

export function encodeBinaryAttachment(native: TypikonNative, wire: Uint8Array): Uint8Array { return native.encodeBinary(10, "attachment", wire); }
export function decodeBinaryAttachment(native: TypikonNative, wire: Uint8Array): Uint8Array { return native.decodeBinary(10, "attachment", wire); }
export function validateBinaryAttachment(native: TypikonNative, wire: Uint8Array): void { native.validateBinary(10, "attachment", wire); }

const AttachmentCID = hex("646565b1d9535b06");
function write_attachment(e: WireEncoder, value: Attachment): void { e.raw(AttachmentCID); e.u64(value.id); e.string(value.name); e.string(value.mime_type); e.u64(value.size); }
function read_attachment(d: WireDecoder): Attachment { cid(d, AttachmentCID); const value = {} as Attachment; value.id = d.u64(); value.name = d.string(); value.mime_type = d.string(); value.size = d.u64(); return value; }
export function encodeAttachmentInto(value: Attachment, encoder: WireEncoder): Uint8Array { encoder.reset(); write_attachment(encoder, value); return encoder.finish(); }
export function encodeAttachment(value: Attachment): Uint8Array { const e = new WireEncoder(); write_attachment(e, value); return e.finish(); }
export function decodeAttachment(wire: Uint8Array): Attachment { const d = new WireDecoder(wire); const value = read_attachment(d); d.done(); return value; }

export interface AttachmentView { id: bigint; name: Uint8Array; mime_type: Uint8Array; size: bigint; }
function read_attachment_view(d: WireDecoder): AttachmentView { cid(d, AttachmentCID); const value = {} as AttachmentView; value.id = d.u64(); value.name = d.bytes(); value.mime_type = d.bytes(); value.size = d.u64(); return value; }
export function decodeAttachmentView(wire: Uint8Array): AttachmentView { const d = new WireDecoder(wire); const value = read_attachment_view(d); d.done(); return value; }
export function borrowAttachmentView(wire: Uint8Array): BorrowedPacket<AttachmentView> { return new BorrowedPacket(wire, decodeAttachmentView(wire)); }

export interface Message {
  id: bigint;
  chat_id: bigint;
  sender: User;
  text: string;
  attachments: Array<Attachment>;
  metadata: Record<string, string>;
}

export function encodeBinaryMessage(native: TypikonNative, wire: Uint8Array): Uint8Array { return native.encodeBinary(10, "message", wire); }
export function decodeBinaryMessage(native: TypikonNative, wire: Uint8Array): Uint8Array { return native.decodeBinary(10, "message", wire); }
export function validateBinaryMessage(native: TypikonNative, wire: Uint8Array): void { native.validateBinary(10, "message", wire); }

const MessageCID = hex("dfe829a551861ef4");
function write_message(e: WireEncoder, value: Message): void { e.raw(MessageCID); e.u64(value.id); e.u64(value.chat_id); write_user(e, value.sender); e.string(value.text); e.varint(value.attachments.length); for (const item of value.attachments) { write_attachment(e, item); } const keys = Object.keys(value.metadata).sort(); e.varint(keys.length); for (const key of keys) { e.string(key); e.string(value.metadata[key]); } }
function read_message(d: WireDecoder): Message { cid(d, MessageCID); const value = {} as Message; value.id = d.u64(); value.chat_id = d.u64(); value.sender = read_user(d); value.text = d.string(); value.attachments = []; for (let i = d.varint(); i > 0; i--) { value.attachments[value.attachments.length] = read_attachment(d); } value.metadata = {}; for (let i = d.varint(); i > 0; i--) { const key = d.string(); value.metadata[key] = d.string(); } return value; }
export function encodeMessageInto(value: Message, encoder: WireEncoder): Uint8Array { encoder.reset(); write_message(encoder, value); return encoder.finish(); }
export function encodeMessage(value: Message): Uint8Array { const e = new WireEncoder(); write_message(e, value); return e.finish(); }
export function decodeMessage(wire: Uint8Array): Message { const d = new WireDecoder(wire); const value = read_message(d); d.done(); return value; }

export interface MessageView { id: bigint; chat_id: bigint; sender: UserView; text: Uint8Array; attachments: Array<AttachmentView>; metadata: Array<{ key: Uint8Array; value: Uint8Array }>; }
function read_message_view(d: WireDecoder): MessageView { cid(d, MessageCID); const value = {} as MessageView; value.id = d.u64(); value.chat_id = d.u64(); value.sender = read_user_view(d); value.text = d.bytes(); value.attachments = Array.from({ length: d.varint() }, () => read_attachment_view(d)); { const count = d.varint(); let previousKey: Uint8Array | undefined; value.metadata = Array.from({ length: count }, () => { const key = d.bytes(); if (previousKey !== undefined && wireBytesCompare(previousKey, key) >= 0) throw new Error('map keys are not strictly sorted'); previousKey = key; return { key, value: d.bytes() }; }); } return value; }
export function decodeMessageView(wire: Uint8Array): MessageView { const d = new WireDecoder(wire); const value = read_message_view(d); d.done(); return value; }
export function borrowMessageView(wire: Uint8Array): BorrowedPacket<MessageView> { return new BorrowedPacket(wire, decodeMessageView(wire)); }

export interface MessageLazyView { id: bigint; chat_id: bigint; sender: UserLazyView; text: Uint8Array; attachments: LazyCollection<AttachmentView>; metadata: LazyCollection<{ key: Uint8Array; value: Uint8Array }>; }
function read_message_lazy_view(d: WireDecoder, wire: Uint8Array): MessageLazyView { const value = {} as MessageLazyView; cid(d, MessageCID); value.id = d.u64(); value.chat_id = d.u64(); value.sender = read_user_lazy_view(d, wire); value.text = d.bytes(); const attachmentsCount = d.varint(); const attachmentsStart = d.position(); for (let i = 0; i < attachmentsCount; i++) { read_attachment_view(d) } value.attachments = new LazyCollection(wire, attachmentsStart, attachmentsCount, (itemDecoder: WireDecoder) => read_attachment_view(itemDecoder)); const metadataCount = d.varint(); let previousKey: Uint8Array | undefined; const metadataStart = d.position(); for (let i = 0; i < metadataCount; i++) { const key = d.bytes(); if (previousKey !== undefined && wireBytesCompare(previousKey, key) >= 0) throw new Error('map keys are not strictly sorted'); previousKey = key; d.skipBytes(); } value.metadata = new LazyCollection(wire, metadataStart, metadataCount, (itemDecoder: WireDecoder) => ({ key: itemDecoder.bytes(), value: itemDecoder.bytes() })); return value; }
export function decodeMessageLazyView(wire: Uint8Array): MessageLazyView { const d = new WireDecoder(wire); const value = read_message_lazy_view(d, wire); d.done(); return value; }
export function borrowMessageLazyView(wire: Uint8Array): BorrowedPacket<MessageLazyView> { return new BorrowedPacket(wire, decodeMessageLazyView(wire)); }

export type Update = { MessageCreated: { message: Message } } | { MessageEdited: { chat_id: bigint; message_id: bigint; text: string } } | { UserJoined: { chat_id: bigint; user: User } };

export function encodeBinaryUpdate(native: TypikonNative, wire: Uint8Array): Uint8Array { return native.encodeBinary(10, "update", wire); }
export function decodeBinaryUpdate(native: TypikonNative, wire: Uint8Array): Uint8Array { return native.decodeBinary(10, "update", wire); }
export function validateBinaryUpdate(native: TypikonNative, wire: Uint8Array): void { native.validateBinary(10, "update", wire); }

const Update_MessageCreatedCID = hex("2050ae79c1932b3a");
const Update_MessageEditedCID = hex("0360fb29958db346");
const Update_UserJoinedCID = hex("7581f3d0bf4067a2");
function write_update(e: WireEncoder, value: Update): void { if ("MessageCreated" in value) { e.raw(Update_MessageCreatedCID); write_message(e, value.MessageCreated.message); return; } if ("MessageEdited" in value) { e.raw(Update_MessageEditedCID); e.u64(value.MessageEdited.chat_id); e.u64(value.MessageEdited.message_id); e.string(value.MessageEdited.text); return; } if ("UserJoined" in value) { e.raw(Update_UserJoinedCID); e.u64(value.UserJoined.chat_id); write_user(e, value.UserJoined.user); return; } throw new Error('unknown variant'); }
function read_update(d: WireDecoder): Update { const c = d.take(8); if (cidEq(c, Update_MessageCreatedCID)) { return { MessageCreated: { message: read_message(d), } }; } if (cidEq(c, Update_MessageEditedCID)) { return { MessageEdited: { chat_id: d.u64(), message_id: d.u64(), text: d.string(), } }; } if (cidEq(c, Update_UserJoinedCID)) { return { UserJoined: { chat_id: d.u64(), user: read_user(d), } }; } throw new Error('unknown constructor'); }
export function encodeUpdateInto(value: Update, encoder: WireEncoder): Uint8Array { encoder.reset(); write_update(encoder, value); return encoder.finish(); }
export function encodeUpdate(value: Update): Uint8Array { const e = new WireEncoder(); write_update(e, value); return e.finish(); }
export function decodeUpdate(wire: Uint8Array): Update { const d = new WireDecoder(wire); const value = read_update(d); d.done(); return value; }

export type UpdateView = { MessageCreated: { message: MessageView } } | { MessageEdited: { chat_id: bigint; message_id: bigint; text: Uint8Array } } | { UserJoined: { chat_id: bigint; user: UserView } };
function read_update_view(d: WireDecoder): UpdateView { const c = d.take(8); if (cidEq(c, Update_MessageCreatedCID)) return { MessageCreated: { message: read_message_view(d), } }; if (cidEq(c, Update_MessageEditedCID)) return { MessageEdited: { chat_id: d.u64(), message_id: d.u64(), text: d.bytes(), } }; if (cidEq(c, Update_UserJoinedCID)) return { UserJoined: { chat_id: d.u64(), user: read_user_view(d), } }; throw new Error('unknown constructor'); }
export function decodeUpdateView(wire: Uint8Array): UpdateView { const d = new WireDecoder(wire); const value = read_update_view(d); d.done(); return value; }
export function borrowUpdateView(wire: Uint8Array): BorrowedPacket<UpdateView> { return new BorrowedPacket(wire, decodeUpdateView(wire)); }

export type UpdateLazyView = { MessageCreated: { message: MessageLazyView } } | { MessageEdited: { chat_id: bigint; message_id: bigint; text: Uint8Array } } | { UserJoined: { chat_id: bigint; user: UserLazyView } };
function read_update_lazy_view(d: WireDecoder, wire: Uint8Array): UpdateLazyView { const c = d.take(8); if (cidEq(c, Update_MessageCreatedCID)) return { MessageCreated: { message: read_message_lazy_view(d, wire), } }; if (cidEq(c, Update_MessageEditedCID)) return { MessageEdited: { chat_id: d.u64(), message_id: d.u64(), text: d.bytes(), } }; if (cidEq(c, Update_UserJoinedCID)) return { UserJoined: { chat_id: d.u64(), user: read_user_lazy_view(d, wire), } }; throw new Error('unknown constructor'); }
export function decodeUpdateLazyView(wire: Uint8Array): UpdateLazyView { const d = new WireDecoder(wire); const value = read_update_lazy_view(d, wire); d.done(); return value; }
export function borrowUpdateLazyView(wire: Uint8Array): BorrowedPacket<UpdateLazyView> { return new BorrowedPacket(wire, decodeUpdateLazyView(wire)); }

