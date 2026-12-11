import { test } from "node:test";
import * as assert from "node:assert/strict";
import * as path from "node:path";
import {
  NativeBorrowedPacket,
  TypikonNative,
  borrowTyped,
  createTypikon,
  loadNative,
} from "../src/index";
import {
  borrowUserView,
  decodeMessage,
  decodeMessageLazyView,
  decodeMessageView,
  decodeUpdate,
  decodeUpdateLazyView,
  decodeUser,
  decodeUserLazyView,
  decodeUserView,
  encodeMessage,
  encodeUpdate,
  WireEncoder,
  encodeUser,
  encodeUserInto,
} from "./messenger-10";

const GOLDEN_USER_HEX =
  "acb38da67a712058070000000000000003616461034164610000000000000000000000";

function toHex(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("hex");
}

function makeMockNative(overrides: Partial<TypikonNative> = {}): TypikonNative {
  return {
    abiVersion: () => 1,
    negotiateLayer: (requested, supported) => {
      if (!supported.includes(requested)) {
        throw new Error(`unsupported Layer ${requested}`);
      }
      return requested;
    },
    encodeBinary: (_layer, _typeName, input) => Uint8Array.from(input),
    decodeBinary: (_layer, _typeName, input) => Uint8Array.from(input),
    validateBinary: () => undefined,
    borrowBinary: (_layer, _typeName, input) => input,
    ...overrides,
  };
}

test("createTypikon delegates all native bridge calls", () => {
  const calls: string[] = [];
  const native = makeMockNative({
    abiVersion: () => {
      calls.push("abiVersion");
      return 2;
    },
    negotiateLayer: (requested, supported) => {
      calls.push(`negotiateLayer:${requested}:${supported.join(",")}`);
      return requested;
    },
    encodeBinary: (layer, typeName, input) => {
      calls.push(`encodeBinary:${layer}:${typeName}`);
      return input;
    },
    decodeBinary: (layer, typeName, input) => {
      calls.push(`decodeBinary:${layer}:${typeName}`);
      return input;
    },
    validateBinary: (layer, typeName) => {
      calls.push(`validateBinary:${layer}:${typeName}`);
    },
    borrowBinary: (layer, typeName, input) => {
      calls.push(`borrowBinary:${layer}:${typeName}`);
      return input;
    },
  });

  const api = createTypikon(native);
  const payload = Uint8Array.from([1, 2, 3]);

  assert.equal(api.abiVersion(), 2);
  assert.equal(api.negotiateLayer(10, [6, 8, 10]), 10);
  assert.deepEqual(api.encodeBinary(10, "user", payload), payload);
  assert.deepEqual(api.decodeBinary(10, "user", payload), payload);
  api.validateBinary(10, "user", payload);
  assert.equal(api.borrowBinary(10, "user", payload), payload);

  assert.deepEqual(calls, [
    "abiVersion",
    "negotiateLayer:10:6,8,10",
    "encodeBinary:10:user",
    "decodeBinary:10:user",
    "validateBinary:10:user",
    "borrowBinary:10:user",
  ]);
});

test("borrowTyped preserves wire ownership and decodes typed view", () => {
  const wire = encodeUser({
    id: 7n,
    username: "ada",
    display_name: "Ada",
    flags: 0,
    presence: "Online",
    roles: ["admin"],
  });
  const native = makeMockNative();

  const packet = borrowTyped(native, 10, "user", wire, decodeUserView);
  assert.ok(packet instanceof NativeBorrowedPacket);
  assert.equal(packet.wire, wire);
  assert.equal(new TextDecoder().decode(packet.view.username), "ada");
});

test("borrowTyped propagates native validation failures", () => {
  const native = makeMockNative({
    borrowBinary: () => {
      throw new Error("invalid wire");
    },
  });
  assert.throws(
    () => borrowTyped(native, 10, "user", new Uint8Array([0]), decodeUserView),
    /invalid wire/,
  );
});

test("loadNative loads CommonJS module and rejects missing path", () => {
  const loaded = loadNative(path.resolve(__dirname, "../src/index.js"));
  assert.equal(typeof loaded, "object");
  assert.throws(() => loadNative("./does-not-exist.node"));
});

test("generated User codec matches golden wire vector and round-trips", () => {
  const user = {
    id: 7n,
    username: "ada",
    display_name: "Ada",
    flags: 0,
    presence: "Online" as const,
    roles: [] as string[],
  };
  const wire = encodeUser(user);
  assert.equal(toHex(wire), GOLDEN_USER_HEX);

  const decoded = decodeUser(wire);
  assert.deepEqual(decoded, user);
});

test("generated User codec preserves 64-bit bigint precision beyond 2^53", () => {
  const largeId = (1n << 63n) + 123456789n;
  const wire = encodeUser({
    id: largeId,
    username: "max",
    display_name: "Max",
    flags: 0,
    presence: "Away",
    roles: [],
  });
  const decoded = decodeUser(wire);
  assert.equal(decoded.id, largeId);
});

test("guard bits are derived automatically from guarded-field presence", () => {
  const withAvatar = decodeUser(
    encodeUser({
      id: 7n,
      username: "ada",
      display_name: "Ada",
      flags: 0,
      avatar_url: "https://example.test/a.png",
      presence: "Online",
      roles: [],
    }),
  );
  assert.equal(withAvatar.flags, 4);
  assert.equal(withAvatar.avatar_url, "https://example.test/a.png");

  const withoutAvatar = decodeUser(
    encodeUser({
      id: 7n,
      username: "ada",
      display_name: "Ada",
      flags: 4,
      presence: "Offline",
      roles: [],
    }),
  );
  assert.equal(withoutAvatar.flags, 0);
  assert.equal(withoutAvatar.avatar_url, undefined);
});

test("borrowed and lazy views share packet storage without copying", () => {
  const wire = encodeUser({
    id: 7n,
    username: "ada",
    display_name: "Ada",
    flags: 0,
    presence: "Online",
    roles: ["admin", "mod"],
  });

  const view = decodeUserView(wire);
  assert.ok(view.username instanceof Uint8Array);
  assert.equal(new TextDecoder().decode(view.username), "ada");

  const owned = borrowUserView(wire);
  assert.equal(owned.wire, wire);
  assert.equal(new TextDecoder().decode(owned.view.username), "ada");

  // Mutate wire in place to prove zero-copy aliasing
  const idx = wire.indexOf(97); // 'a'
  assert.ok(idx >= 0);
  wire[idx] = 122; // 'z'
  assert.equal(new TextDecoder().decode(view.username), "zda");

  const lazy = decodeUserLazyView(wire);
  assert.equal(lazy.roles.length, 2);
  assert.equal(new TextDecoder().decode(lazy.roles.at(0)), "admin");
  assert.equal(new TextDecoder().decode(lazy.roles.at(1)), "mod");
  assert.throws(() => lazy.roles.at(2), RangeError);
  assert.deepEqual(
    [...lazy.roles].map((role) => new TextDecoder().decode(role)),
    ["admin", "mod"],
  );
});

test("nested lazy views work across Message and Update enum payloads", () => {
  const msg = {
    id: 1n,
    chat_id: 2n,
    sender: {
      id: 7n,
      username: "ada",
      display_name: "Ada",
      flags: 0,
      presence: "Online" as const,
      roles: ["admin"],
    },
    text: "hello",
    attachments: [
      { id: 3n, name: "file.bin", mime_type: "application/octet-stream", size: 42n },
    ],
    metadata: { b: "2", a: "1" },
  };
  const msgWire = encodeMessage(msg);
  const decodedMsg = decodeMessage(msgWire);
  assert.equal(decodedMsg.text, "hello");
  assert.deepEqual(decodedMsg.metadata, { a: "1", b: "2" });

  const lazyMsg = decodeMessageLazyView(msgWire);
  assert.equal(lazyMsg.sender.roles.length, 1);
  assert.equal(new TextDecoder().decode(lazyMsg.sender.roles.at(0)), "admin");
  assert.equal(lazyMsg.attachments.length, 1);
  assert.equal(new TextDecoder().decode(lazyMsg.attachments.at(0).name), "file.bin");

  const updateWire = encodeUpdate({ MessageCreated: { message: msg } });
  const decodedUpdate = decodeUpdate(updateWire);
  assert.ok("MessageCreated" in decodedUpdate);
  const lazyUpdate = decodeUpdateLazyView(updateWire);
  if (!("MessageCreated" in lazyUpdate)) {
    assert.fail("expected MessageCreated variant");
  }
  assert.equal(lazyUpdate.MessageCreated.message.attachments.length, 1);
});

test("rejects truncated packets, trailing bytes, bad C-ID, and unsorted/duplicate map keys", () => {
  const userWire = encodeUser({
    id: 7n,
    username: "ada",
    display_name: "Ada",
    flags: 0,
    presence: "Online",
    roles: [],
  });

  assert.throws(() => decodeUser(userWire.slice(0, -1)), /truncated/);
  assert.throws(() => decodeUserView(userWire.slice(0, -1)), /truncated/);

  const withTrailing = Uint8Array.from([...userWire, 0x00]);
  assert.throws(() => decodeUser(withTrailing), /trailing bytes/);

  const badCid = userWire.slice();
  badCid[0] ^= 0xff;
  assert.throws(() => decodeUser(badCid), /invalid constructor ID/);

  const mapWire = encodeMessage({
    id: 1n,
    chat_id: 2n,
    sender: {
      id: 7n,
      username: "",
      display_name: "",
      flags: 0,
      presence: "Online",
      roles: [],
    },
    text: "",
    attachments: [],
    metadata: { a: "1", b: "2" },
  });

  const unsorted = mapWire.slice();
  const keyA = unsorted.lastIndexOf(97); // 'a'
  assert.ok(keyA >= 0);
  unsorted[keyA] = 122; // 'z' > 'b'
  assert.throws(() => decodeMessageView(unsorted));
  assert.throws(() => decodeMessageLazyView(unsorted));

  const duplicate = mapWire.slice();
  const keyB = duplicate.lastIndexOf(98); // 'b'
  assert.ok(keyB >= 0);
  duplicate[keyB] = 97; // 'a' == 'a'
  assert.throws(() => decodeMessageView(duplicate));
  assert.throws(() => decodeMessageLazyView(duplicate));
});

test("rejects invalid UTF-8 and non-canonical VarInt", () => {
  const userWire = encodeUser({
    id: 7n,
    username: "ada",
    display_name: "Ada",
    flags: 0,
    presence: "Online",
    roles: [],
  });

  // Corrupt UTF-8 bytes of "ada" (offset 17..20)
  const badUtf8 = userWire.slice();
  const idx = badUtf8.indexOf(97); // 'a'
  assert.ok(idx >= 0);
  badUtf8[idx] = 0xff;
  assert.throws(() => decodeUser(badUtf8));

  // Non-canonical VarInt for username length: 0x83 0x00 instead of 0x03
  const nonCanonical = new Uint8Array(userWire.length + 1);
  nonCanonical.set(userWire.subarray(0, 16), 0);
  nonCanonical[16] = 0x83;
  nonCanonical[17] = 0x00;
  nonCanonical.set(userWire.subarray(17), 18);
  assert.throws(() => decodeUser(nonCanonical), /non-canonical varint/);
});

test("WireEncoder reuse (encodeInto) and non-ASCII UTF-8 round-trip", () => {
  const encoder = new WireEncoder();
  const u1 = {
    id: 1n,
    username: "ada",
    display_name: "Привет 🚀",
    flags: 0,
    presence: "Online" as const,
    roles: ["админ"],
  };
  const first = encodeUserInto(u1, encoder).slice();
  assert.deepEqual(decodeUser(first), u1);

  const u2 = {
    id: 2n,
    username: "bob",
    display_name: "Bob",
    flags: 0,
    presence: "Offline" as const,
    roles: [],
  };
  const second = encodeUserInto(u2, encoder);
  assert.deepEqual(decodeUser(second), u2);
  assert.deepEqual(decodeUser(first), u1);
});
