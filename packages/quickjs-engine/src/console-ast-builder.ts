/** Maximum object, array, Map, or Set nesting depth serialized per console log. */
export const MAX_TOKENIZE_DEPTH = 8;

/** Maximum entries serialized per array, object, Map, or Set in a console log. */
export const MAX_COLLECTION_ENTRIES = 1000;

/** Maximum string length in UTF-16 code units before truncation. */
export const MAX_STRING_LENGTH = 65_536;

/** Suffix appended to strings that exceed `MAX_STRING_LENGTH`. */
export const STRING_TRUNCATION_SUFFIX = "… [Truncated]";

/** Maximum primitive arguments dispatched on the stack-safe binary fast path. */
export const MAX_FAST_PRIMITIVE_ARGS = 256;

/**
 * JavaScript source injected into the QuickJS runtime to serialize
 * console arguments into compact primitive calls or bounded AST JSON.
 *
 * Runs inside the sandboxed WASM context, not in Node/browser.
 * Captures every built-in primordial before user code runs so guest
 * prototype mutations cannot corrupt console Output Entry serialization.
 * The adapter binds `__glyphide_emit_primitives__` and `__glyphide_emit_json__`
 * before it runs this script. The script stores both globals and deletes them immediately.
 */
export const consoleAstSource = `
(function() {
  "use strict";

  var MAX_TOKENIZE_DEPTH = ${MAX_TOKENIZE_DEPTH};
  var MAX_COLLECTION_ENTRIES = ${MAX_COLLECTION_ENTRIES};
  var MAX_STRING_LENGTH = ${MAX_STRING_LENGTH};
  var STRING_TRUNCATION_SUFFIX = ${JSON.stringify(STRING_TRUNCATION_SUFFIX)};
  var MAX_FAST_PRIMITIVE_ARGS = ${MAX_FAST_PRIMITIVE_ARGS};

  var emitPrimitives = globalThis.__glyphide_emit_primitives__;
  var emitJson = globalThis.__glyphide_emit_json__;
  delete globalThis.__glyphide_emit_primitives__;
  delete globalThis.__glyphide_emit_json__;

  var ReflectApply = Reflect.apply;
  var NativeObjectPrototype = Object.prototype;
  var ObjectCreate = Object.create;
  var ObjectKeys = Object.keys;
  var ObjectDefineProperty = Object.defineProperty;
  var ObjectGetOwnPropertyDescriptor = Object.getOwnPropertyDescriptor;
  var ObjectGetPrototypeOf = Object.getPrototypeOf;
  var objectIsPrototypeOf = NativeObjectPrototype.isPrototypeOf;
  var objectToString = NativeObjectPrototype.toString;
  var arrayIsArray = Array.isArray;
  var NativeString = String;
  var stringCharCodeAt = NativeString.prototype.charCodeAt;
  var stringSlice = NativeString.prototype.slice;
  var stringIndexOf = NativeString.prototype.indexOf;
  var stringSplit = NativeString.prototype.split;
  var stringTrimEnd = NativeString.prototype.trimEnd;
  var numberIsFinite = Number.isFinite;
  var numberIsNaN = Number.isNaN;
  var NativeParseInt = parseInt;
  var NativeParseFloat = parseFloat;
  var NativeJSONStringify = JSON.stringify;
  var NativeDate = Date;
  var NativeDatePrototype = NativeDate.prototype;
  var dateNow = NativeDate.now;
  var dateGetTime = NativeDatePrototype.getTime;
  var dateToISOString = NativeDatePrototype.toISOString;
  var NativeRegExp = RegExp;
  var NativeRegExpPrototype = NativeRegExp.prototype;
  var regExpHasIndicesDescriptor = ObjectGetOwnPropertyDescriptor(
    NativeRegExpPrototype,
    "hasIndices"
  );
  var regExpHasIndicesGetter =
    regExpHasIndicesDescriptor && regExpHasIndicesDescriptor.get;
  var regExpGlobalGetter = ObjectGetOwnPropertyDescriptor(
    NativeRegExpPrototype,
    "global"
  ).get;
  var regExpIgnoreCaseGetter = ObjectGetOwnPropertyDescriptor(
    NativeRegExpPrototype,
    "ignoreCase"
  ).get;
  var regExpMultilineGetter = ObjectGetOwnPropertyDescriptor(
    NativeRegExpPrototype,
    "multiline"
  ).get;
  var regExpDotAllDescriptor = ObjectGetOwnPropertyDescriptor(
    NativeRegExpPrototype,
    "dotAll"
  );
  var regExpDotAllGetter = regExpDotAllDescriptor && regExpDotAllDescriptor.get;
  var regExpUnicodeGetter = ObjectGetOwnPropertyDescriptor(
    NativeRegExpPrototype,
    "unicode"
  ).get;
  var regExpUnicodeSetsDescriptor = ObjectGetOwnPropertyDescriptor(
    NativeRegExpPrototype,
    "unicodeSets"
  );
  var regExpUnicodeSetsGetter =
    regExpUnicodeSetsDescriptor && regExpUnicodeSetsDescriptor.get;
  var regExpStickyGetter = ObjectGetOwnPropertyDescriptor(
    NativeRegExpPrototype,
    "sticky"
  ).get;
  var regExpSourceGetter = ObjectGetOwnPropertyDescriptor(
    NativeRegExpPrototype,
    "source"
  ).get;
  var NativeError = Error;
  var NativeErrorPrototype = NativeError.prototype;
  var NativePromise = Promise;
  var NativePromisePrototype = NativePromise.prototype;
  var functionToString = Function.prototype.toString;
  var NativeWeakSet = WeakSet;
  var weakSetHas = NativeWeakSet.prototype.has;
  var weakSetAdd = NativeWeakSet.prototype.add;
  var weakSetDelete = NativeWeakSet.prototype.delete;
  var NativeMap = Map;
  var NativeMapPrototype = NativeMap.prototype;
  var mapSizeGetter = ObjectGetOwnPropertyDescriptor(
    NativeMapPrototype,
    "size"
  ).get;
  var mapEntries = NativeMapPrototype.entries;
  var mapIteratorNext = ObjectGetPrototypeOf(
    ReflectApply(mapEntries, new NativeMap(), [])
  ).next;
  var NativeSet = Set;
  var NativeSetPrototype = NativeSet.prototype;
  var setSizeGetter = ObjectGetOwnPropertyDescriptor(
    NativeSetPrototype,
    "size"
  ).get;
  var setValues = NativeSetPrototype.values;
  var setIteratorNext = ObjectGetPrototypeOf(
    ReflectApply(setValues, new NativeSet(), [])
  ).next;

  var dataDescriptor = ObjectCreate(null);
  dataDescriptor.configurable = true;
  dataDescriptor.enumerable = true;
  dataDescriptor.writable = true;

  function pushItem(array, item) {
    dataDescriptor.value = item;
    ObjectDefineProperty(array, array.length, dataDescriptor);
    dataDescriptor.value = undefined;
  }

  function truncateString(value) {
    if (value.length <= MAX_STRING_LENGTH) return value;
    var end = MAX_STRING_LENGTH;
    var code = ReflectApply(stringCharCodeAt, value, [end - 1]);
    // Avoid leaving an unpaired high surrogate at the truncation boundary.
    if (code >= 0xD800 && code <= 0xDBFF) end -= 1;
    return ReflectApply(stringSlice, value, [0, end]) + STRING_TRUNCATION_SUFFIX;
  }

  function readRegExpFlags(value) {
    var flags = "";
    if (regExpHasIndicesGetter && ReflectApply(regExpHasIndicesGetter, value, [])) {
      flags += "d";
    }
    if (ReflectApply(regExpGlobalGetter, value, [])) {
      flags += "g";
    }
    if (ReflectApply(regExpIgnoreCaseGetter, value, [])) {
      flags += "i";
    }
    if (ReflectApply(regExpMultilineGetter, value, [])) {
      flags += "m";
    }
    if (regExpDotAllGetter && ReflectApply(regExpDotAllGetter, value, [])) {
      flags += "s";
    }
    if (ReflectApply(regExpUnicodeGetter, value, [])) {
      flags += "u";
    }
    if (regExpUnicodeSetsGetter && ReflectApply(regExpUnicodeSetsGetter, value, [])) {
      flags += "v";
    }
    if (ReflectApply(regExpStickyGetter, value, [])) {
      flags += "y";
    }
    return flags;
  }

  function safeToString(value) {
    if (typeof value === "string") {
      return value;
    }
    try {
      return NativeString(value);
    } catch (_ignored) {
      try {
        return ReflectApply(objectToString, value, []);
      } catch (_ignored2) {
        return "[Unprintable]";
      }
    }
  }

  function trySerializeDateToJson(value, seen) {
    var timestamp;
    try {
      timestamp = ReflectApply(dateGetTime, value, []);
    } catch (_ignored) {
      return null;
    }
    ReflectApply(weakSetDelete, seen, [value]);
    var dateValue = "Invalid Date";
    if (!numberIsNaN(timestamp)) {
      try {
        dateValue = ReflectApply(dateToISOString, value, []);
      } catch (_ignored) {
        // Fall through to emit "Invalid Date" when toISOString throws.
      }
    }
    return '{"type":"date","value":' + NativeJSONStringify(dateValue) + "}";
  }

  function trySerializeRegExpToJson(value, seen) {
    if (value === NativeRegExpPrototype) {
      return null;
    }
    try {
      ReflectApply(regExpGlobalGetter, value, []);
    } catch (_ignored) {
      return null;
    }
    ReflectApply(weakSetDelete, seen, [value]);
    var regExpSource = "";
    try {
      regExpSource = ReflectApply(regExpSourceGetter, value, []);
    } catch (_ignored) {}
    return (
      '{"type":"regexp","source":' +
      NativeJSONStringify(truncateString(regExpSource)) +
      ',"flags":' +
      NativeJSONStringify(readRegExpFlags(value)) +
      "}"
    );
  }

  function serializeErrorToJson(value, seen) {
    ReflectApply(weakSetDelete, seen, [value]);
    var errorName = "";
    var errorMessage = "";
    var errorStack;
    try {
      errorName = value.name ? safeToString(value.name) : "";
    } catch (_ignored) {}
    try {
      errorMessage = value.message ? safeToString(value.message) : "";
    } catch (_ignored) {}
    try {
      errorStack =
        typeof value.stack === "string" ? truncateString(value.stack) : undefined;
    } catch (_ignored) {}
    return (
      '{"type":"error","name":' +
      NativeJSONStringify(truncateString(errorName)) +
      ',"message":' +
      NativeJSONStringify(truncateString(errorMessage)) +
      (errorStack !== undefined
        ? ',"stack":' + NativeJSONStringify(errorStack)
        : "") +
      "}"
    );
  }

  function trySerializeMapToJson(value, seen, depth) {
    var mapSize;
    try {
      mapSize = ReflectApply(mapSizeGetter, value, []);
    } catch (_ignored) {
      return null;
    }
    var mapOut = '{"type":"map","entries":[';
    var mapIterator = ReflectApply(mapEntries, value, []);
    var mapStep;
    var mapCount = 0;
    while (
      !(mapStep = ReflectApply(mapIteratorNext, mapIterator, [])).done &&
      mapCount < MAX_COLLECTION_ENTRIES
    ) {
      if (mapCount > 0) {
        mapOut += ",";
      }
      mapOut +=
        "[" +
        tokenizeToJson(mapStep.value[0], seen, depth + 1) +
        "," +
        tokenizeToJson(mapStep.value[1], seen, depth + 1) +
        "]";
      mapCount++;
    }
    if (mapSize > MAX_COLLECTION_ENTRIES) {
      if (mapCount > 0) {
        mapOut += ",";
      }
      mapOut +=
        '[{"type":"string","value":"[Truncated]"},{"type":"string","value":"[Truncated: ' +
        (mapSize - MAX_COLLECTION_ENTRIES) +
        ' more entries]"}]';
    }
    ReflectApply(weakSetDelete, seen, [value]);
    return mapOut + '],"size":' + mapSize + "}";
  }

  function trySerializeSetToJson(value, seen, depth) {
    var setSize;
    try {
      setSize = ReflectApply(setSizeGetter, value, []);
    } catch (_ignored) {
      return null;
    }
    var setOut = '{"type":"set","elements":[';
    var setIterator = ReflectApply(setValues, value, []);
    var setStep;
    var setCount = 0;
    while (
      !(setStep = ReflectApply(setIteratorNext, setIterator, [])).done &&
      setCount < MAX_COLLECTION_ENTRIES
    ) {
      if (setCount > 0) {
        setOut += ",";
      }
      setOut += tokenizeToJson(setStep.value, seen, depth + 1);
      setCount++;
    }
    if (setSize > MAX_COLLECTION_ENTRIES) {
      if (setCount > 0) {
        setOut += ",";
      }
      setOut +=
        '{"type":"string","value":"[Truncated: ' +
        (setSize - MAX_COLLECTION_ENTRIES) +
        ' more items]"}';
    }
    ReflectApply(weakSetDelete, seen, [value]);
    return setOut + '],"size":' + setSize + "}";
  }

  function serializeMaxDepthToJson(value, seen) {
    ReflectApply(weakSetDelete, seen, [value]);
    return '{"type":"string","value":"[Truncated: max depth]"}';
  }

  function serializeArrayToJson(value, seen, depth) {
    if (depth >= MAX_TOKENIZE_DEPTH) {
      return serializeMaxDepthToJson(value, seen);
    }
    var arrayOut = '{"type":"array","elements":[';
    var arrayLimit =
      value.length < MAX_COLLECTION_ENTRIES
        ? value.length
        : MAX_COLLECTION_ENTRIES;
    for (var i = 0; i < arrayLimit; i++) {
      if (i > 0) {
        arrayOut += ",";
      }
      arrayOut += tokenizeToJson(value[i], seen, depth + 1);
    }
    if (value.length > MAX_COLLECTION_ENTRIES) {
      if (arrayLimit > 0) {
        arrayOut += ",";
      }
      arrayOut +=
        '{"type":"string","value":"[Truncated: ' +
        (value.length - MAX_COLLECTION_ENTRIES) +
        ' more items]"}';
    }
    ReflectApply(weakSetDelete, seen, [value]);
    return arrayOut + '],"length":' + value.length + "}";
  }

  function serializePlainObjectToJson(value, seen, depth) {
    if (depth >= MAX_TOKENIZE_DEPTH) {
      return serializeMaxDepthToJson(value, seen);
    }
    var objectOut = '{"type":"object","properties":{';
    var keys = ObjectKeys(value);
    var keyLimit =
      keys.length < MAX_COLLECTION_ENTRIES ? keys.length : MAX_COLLECTION_ENTRIES;
    for (var k = 0; k < keyLimit; k++) {
      if (k > 0) {
        objectOut += ",";
      }
      var key = keys[k];
      var serializedValue;
      try {
        serializedValue = tokenizeToJson(value[key], seen, depth + 1);
      } catch (_ignored) {
        serializedValue = '{"type":"string","value":"[Accessor Error]"}';
      }
      objectOut += NativeJSONStringify(key) + ":" + serializedValue;
    }
    if (keys.length > MAX_COLLECTION_ENTRIES) {
      if (keyLimit > 0) {
        objectOut += ",";
      }
      objectOut +=
        '"[Truncated]":{"type":"string","value":"[Truncated: ' +
        (keys.length - MAX_COLLECTION_ENTRIES) +
        ' more properties]"}';
    }
    ReflectApply(weakSetDelete, seen, [value]);
    return objectOut + "}}";
  }

  function tokenizeToJson(value, seen, depth) {
    if (value === null) return '{"type":"null"}';
    if (value === undefined) return '{"type":"undefined"}';

    var t = typeof value;

    if (t === "string") {
      return '{"type":"string","value":' + NativeJSONStringify(truncateString(value)) + "}";
    }
    if (t === "number") {
      return (
        '{"type":"number","value":' +
        (numberIsFinite(value)
          ? NativeString(value)
          : NativeJSONStringify(NativeString(value))) +
        "}"
      );
    }
    if (t === "boolean") {
      return value ? '{"type":"boolean","value":true}' : '{"type":"boolean","value":false}';
    }
    if (t === "bigint") {
      var bigintText = NativeString(value);
      if (bigintText.length > MAX_STRING_LENGTH) {
        return '{"type":"string","value":' + NativeJSONStringify(truncateString(bigintText)) + "}";
      }
      return '{"type":"bigint","value":' + NativeJSONStringify(bigintText) + "}";
    }
    if (t === "function") {
      var src = "";
      var functionName = "";
      try {
        src = ReflectApply(functionToString, value, []);
      } catch (_ignored) {}
      try {
        functionName = typeof value.name === "string" ? value.name : "";
      } catch (_ignored) {}
      return (
        '{"type":"function","name":' +
        NativeJSONStringify(truncateString(functionName)) +
        ',"source":' +
        NativeJSONStringify(truncateString(src)) +
        "}"
      );
    }
    if (t === "symbol") {
      return (
        '{"type":"symbol","description":' +
        NativeJSONStringify(truncateString(NativeString(value))) +
        "}"
      );
    }

    if (ReflectApply(weakSetHas, seen, [value])) return '{"type":"circular"}';
    ReflectApply(weakSetAdd, seen, [value]);

    // Check Arrays and exact builtin/plain prototypes first so plain objects
    // avoid throwing internal-slot TypeErrors during QuickJS-NG stack capture.
    if (arrayIsArray(value)) {
      return serializeArrayToJson(value, seen, depth);
    }

    var proto = ObjectGetPrototypeOf(value);
    if (proto === NativeObjectPrototype || proto === null) {
      return serializePlainObjectToJson(value, seen, depth);
    }

    var builtinJson;
    if (proto === NativeDatePrototype) {
      builtinJson = trySerializeDateToJson(value, seen);
      if (builtinJson !== null) return builtinJson;
      return serializePlainObjectToJson(value, seen, depth);
    }
    if (proto === NativeRegExpPrototype) {
      builtinJson = trySerializeRegExpToJson(value, seen);
      if (builtinJson !== null) return builtinJson;
      return serializePlainObjectToJson(value, seen, depth);
    }
    if (proto === NativeMapPrototype) {
      if (depth >= MAX_TOKENIZE_DEPTH) {
        return serializeMaxDepthToJson(value, seen);
      }
      builtinJson = trySerializeMapToJson(value, seen, depth);
      if (builtinJson !== null) return builtinJson;
      return serializePlainObjectToJson(value, seen, depth);
    }
    if (proto === NativeSetPrototype) {
      if (depth >= MAX_TOKENIZE_DEPTH) {
        return serializeMaxDepthToJson(value, seen);
      }
      builtinJson = trySerializeSetToJson(value, seen, depth);
      if (builtinJson !== null) return builtinJson;
      return serializePlainObjectToJson(value, seen, depth);
    }

    if (ReflectApply(objectIsPrototypeOf, NativeErrorPrototype, [value])) {
      return serializeErrorToJson(value, seen);
    }
    if (ReflectApply(objectIsPrototypeOf, NativePromisePrototype, [value])) {
      ReflectApply(weakSetDelete, seen, [value]);
      return '{"type":"promise"}';
    }

    builtinJson = trySerializeDateToJson(value, seen);
    if (builtinJson !== null) return builtinJson;
    builtinJson = trySerializeRegExpToJson(value, seen);
    if (builtinJson !== null) return builtinJson;

    if (depth >= MAX_TOKENIZE_DEPTH) {
      return serializeMaxDepthToJson(value, seen);
    }

    builtinJson = trySerializeMapToJson(value, seen, depth);
    if (builtinJson !== null) return builtinJson;
    builtinJson = trySerializeSetToJson(value, seen, depth);
    if (builtinJson !== null) return builtinJson;

    return serializePlainObjectToJson(value, seen, depth);
  }

  function applyFormatting(args) {
    if (
      args.length <= 1 ||
      typeof args[0] !== "string" ||
      ReflectApply(stringIndexOf, args[0], ["%"]) === -1
    ) {
      return args;
    }

    var template = args[0];
    var result = [];
    var subIndex = 1;
    var i = 0;
    var current = "";

    while (i < template.length) {
      if (template[i] === "%" && i + 1 < template.length && subIndex < args.length) {
        var spec = template[i + 1];
        if (spec === "s") {
          current += safeToString(args[subIndex]);
          subIndex++;
          i += 2;
          continue;
        }
        if (spec === "d" || spec === "i") {
          current += NativeString(NativeParseInt(args[subIndex], 10));
          subIndex++;
          i += 2;
          continue;
        }
        if (spec === "f") {
          current += NativeString(NativeParseFloat(args[subIndex]));
          subIndex++;
          i += 2;
          continue;
        }
        if (spec === "o" || spec === "O") {
          if (current.length > 0) {
            pushItem(result, current);
            current = "";
          }
          pushItem(result, args[subIndex]);
          subIndex++;
          i += 2;
          continue;
        }
        if (spec === "c") {
          subIndex++;
          i += 2;
          continue;
        }
        if (spec === "%") {
          current += "%";
          i += 2;
          continue;
        }
      }
      current += template[i];
      i++;
    }

    if (current.length > 0) {
      pushItem(result, current);
    }

    while (subIndex < args.length) {
      pushItem(result, args[subIndex]);
      subIndex++;
    }

    return result;
  }

  function emitFormatted(method, formatted) {
    if (formatted.length === 1) {
      var single = formatted[0];
      if (single === null) {
        emitPrimitives(method, "n");
        return;
      }
      if (single === undefined) {
        emitPrimitives(method, "u");
        return;
      }
      var singleType = typeof single;
      if (singleType === "number") {
        emitPrimitives(method, "d", single);
        return;
      }
      if (singleType === "string") {
        emitPrimitives(method, "s", truncateString(single));
        return;
      }
      if (singleType === "boolean") {
        emitPrimitives(method, single ? "t" : "f");
        return;
      }
    }

    if (formatted.length <= MAX_FAST_PRIMITIVE_ARGS) {
      var tags = "";
      var values = [];
      var isAllPrimitive = true;

      for (var i = 0; i < formatted.length; i++) {
        var item = formatted[i];
        if (item === null) {
          tags += "n";
        } else if (item === undefined) {
          tags += "u";
        } else {
          var itemType = typeof item;
          if (itemType === "boolean") {
            tags += item ? "t" : "f";
          } else if (itemType === "number") {
            tags += "d";
            pushItem(values, item);
          } else if (itemType === "string") {
            tags += "s";
            pushItem(values, truncateString(item));
          } else if (itemType === "bigint") {
            var bigintText = NativeString(item);
            if (bigintText.length > MAX_STRING_LENGTH) {
              tags += "s";
              pushItem(values, truncateString(bigintText));
            } else {
              tags += "b";
              pushItem(values, bigintText);
            }
          } else {
            isAllPrimitive = false;
            break;
          }
        }
      }

      if (isAllPrimitive) {
        switch (values.length) {
          case 0:
            emitPrimitives(method, tags);
            return;
          case 1:
            emitPrimitives(method, tags, values[0]);
            return;
          case 2:
            emitPrimitives(method, tags, values[0], values[1]);
            return;
          case 3:
            emitPrimitives(method, tags, values[0], values[1], values[2]);
            return;
          case 4:
            emitPrimitives(method, tags, values[0], values[1], values[2], values[3]);
            return;
          default: {
            var callArgs = [method, tags];
            for (var v = 0; v < values.length; v++) {
              pushItem(callArgs, values[v]);
            }
            ReflectApply(emitPrimitives, undefined, callArgs);
            return;
          }
        }
      }
    }

    var seen = new NativeWeakSet();
    var json = "[";
    for (var j = 0; j < formatted.length; j++) {
      if (j > 0) {
        json += ",";
      }
      json += tokenizeToJson(formatted[j], seen, 0);
    }
    json += "]";
    emitJson(method, json);
  }

  function emitArgs(method, args) {
    emitFormatted(method, applyFormatting(args));
  }

  function createLogger(method) {
    return function() {
      emitArgs(method, arguments);
    };
  }

  var timers = ObjectCreate(null);
  var counters = ObjectCreate(null);

  var console = {
    log: createLogger("log"),
    warn: createLogger("warn"),
    error: createLogger("error"),
    info: createLogger("info"),
    debug: createLogger("debug"),
    dir: function(value) {
      emitFormatted("log", [value]);
    },
    table: createLogger("table"),
    group: createLogger("group"),
    groupCollapsed: createLogger("groupCollapsed"),
    groupEnd: function() {
      emitFormatted("groupEnd", []);
    },
    time: function(label) {
      label = label === undefined ? "default" : safeToString(label);
      if (timers[label] !== undefined) {
        emitArgs("warn", ["Timer '" + label + "' already exists"]);
        return;
      }
      timers[label] = dateNow();
    },
    timeLog: function(label) {
      label = label === undefined ? "default" : safeToString(label);
      if (timers[label] === undefined) {
        emitArgs("warn", ["Timer '" + label + "' does not exist"]);
        return;
      }
      var duration = dateNow() - timers[label];
      var args = [label + ": " + duration + " ms"];
      for (var a = 1; a < arguments.length; a++) {
        pushItem(args, arguments[a]);
      }
      emitArgs("timeLog", args);
    },
    timeEnd: function(label) {
      label = label === undefined ? "default" : safeToString(label);
      if (timers[label] === undefined) {
        emitArgs("warn", ["Timer '" + label + "' does not exist"]);
        return;
      }
      var duration = dateNow() - timers[label];
      delete timers[label];
      emitArgs("timeEnd", [label + ": " + duration + " ms"]);
    },
    count: function(label) {
      label = label === undefined ? "default" : safeToString(label);
      var current = (counters[label] || 0) + 1;
      counters[label] = current;
      emitArgs("count", [label + ": " + current]);
    },
    countReset: function(label) {
      label = label === undefined ? "default" : safeToString(label);
      if (counters[label] === undefined) {
        emitArgs("warn", ["Count for '" + label + "' does not exist"]);
        return;
      }
      delete counters[label];
    },
    assert: function(condition) {
      if (condition) return;
      var args = ["Assertion failed"];
      if (arguments.length > 1) {
        var first = arguments[1];
        if (typeof first !== "string") {
          for (var a = 1; a < arguments.length; a++) {
            pushItem(args, arguments[a]);
          }
        } else {
          args[0] += ": " + first;
          for (var a = 2; a < arguments.length; a++) {
            pushItem(args, arguments[a]);
          }
        }
      }
      emitArgs("assert", args);
    },
    trace: function() {
      var args = [];
      for (var a = 0; a < arguments.length; a++) {
        pushItem(args, arguments[a]);
      }
      var err = new NativeError();
      if (args.length === 0) {
        pushItem(args, "console.trace");
      }

      var rawStack = typeof err.stack === "string" ? err.stack : "";
      var lines = ReflectApply(stringSplit, rawStack, ["\\n"]);
      var startIndex =
        lines.length > 0 && ReflectApply(stringIndexOf, lines[0], ["at trace"]) !== -1
          ? 1
          : 0;
      var joined = "";
      for (var l = startIndex; l < lines.length; l++) {
        if (l > startIndex) {
          joined += "\\n";
        }
        joined += lines[l];
      }
      var stack = ReflectApply(stringTrimEnd, joined, []);

      emitArgs("groupCollapsed", args);
      emitArgs("trace", [stack]);
      emitFormatted("groupEnd", []);
    },
  };

  globalThis.console = console;
})();
`;
