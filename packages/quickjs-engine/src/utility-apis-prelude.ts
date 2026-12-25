/**
 * Builds the utility fragment for `buildWebApisPreludeSource`.
 * It installs `URL`, `URLSearchParams`, `TextEncoder`, `TextDecoder`, `atob`,
 * `btoa`, `performance`, `crypto`, and `structuredClone`.
 * It captures and deletes each temporary Host Bridge global before user code runs.
 */
export function buildUtilityApisPreludeBody(contextTimeOrigin: number): string {
  return `
  var urlParseBridge = globalThis.__glyphide_url_parse__;
  var urlUpdateBridge = globalThis.__glyphide_url_update__;
  var utf8EncodeIntoBridge = globalThis.__glyphide_utf8_encode_into__;
  var textDecoderInitBridge = globalThis.__glyphide_text_decoder_init__;
  var btoaBytesBridge = globalThis.__glyphide_btoa_bytes__;
  var atobBytesBridge = globalThis.__glyphide_atob_bytes__;
  var performanceNowBridge = globalThis.__glyphide_performance_now__;
  var cryptoRandomUuidBridge = globalThis.__glyphide_crypto_random_uuid__;
  var cryptoRandomBytesBridge = globalThis.__glyphide_crypto_random_bytes__;
  delete globalThis.__glyphide_url_parse__;
  delete globalThis.__glyphide_url_update__;
  delete globalThis.__glyphide_utf8_encode_into__;
  delete globalThis.__glyphide_text_decoder_init__;
  delete globalThis.__glyphide_btoa_bytes__;
  delete globalThis.__glyphide_atob_bytes__;
  delete globalThis.__glyphide_performance_now__;
  delete globalThis.__glyphide_crypto_random_uuid__;
  delete globalThis.__glyphide_crypto_random_bytes__;

  var CONTEXT_TIME_ORIGIN = ${contextTimeOrigin};
  var MAX_CRYPTO_RANDOM_BYTES = 65536;
  var BINARY_STRING_CHUNK_SIZE = 8192;
  var HEX_DIGITS = "0123456789ABCDEF";
  var URL_PART_HREF = 0;
  var URL_PART_ORIGIN = 1;
  var URL_PART_PROTOCOL = 2;
  var URL_PART_USERNAME = 3;
  var URL_PART_PASSWORD = 4;
  var URL_PART_HOST = 5;
  var URL_PART_HOSTNAME = 6;
  var URL_PART_PORT = 7;
  var URL_PART_PATHNAME = 8;
  var URL_PART_SEARCH = 9;
  var URL_PART_HASH = 10;

  var NativeDate = Date;
  var dateGetTime = NativeDate.prototype.getTime;
  var regExpHasIndicesDescriptor = ObjectGetOwnPropertyDescriptor(
    NativeRegExp.prototype,
    "hasIndices"
  );
  var regExpHasIndicesGetter =
    regExpHasIndicesDescriptor && regExpHasIndicesDescriptor.get;
  var regExpGlobalGetter = ObjectGetOwnPropertyDescriptor(
    NativeRegExp.prototype,
    "global"
  ).get;
  var regExpIgnoreCaseGetter = ObjectGetOwnPropertyDescriptor(
    NativeRegExp.prototype,
    "ignoreCase"
  ).get;
  var regExpMultilineGetter = ObjectGetOwnPropertyDescriptor(
    NativeRegExp.prototype,
    "multiline"
  ).get;
  var regExpDotAllDescriptor = ObjectGetOwnPropertyDescriptor(
    NativeRegExp.prototype,
    "dotAll"
  );
  var regExpDotAllGetter = regExpDotAllDescriptor && regExpDotAllDescriptor.get;
  var regExpUnicodeGetter = ObjectGetOwnPropertyDescriptor(
    NativeRegExp.prototype,
    "unicode"
  ).get;
  var regExpUnicodeSetsDescriptor = ObjectGetOwnPropertyDescriptor(
    NativeRegExp.prototype,
    "unicodeSets"
  );
  var regExpUnicodeSetsGetter =
    regExpUnicodeSetsDescriptor && regExpUnicodeSetsDescriptor.get;
  var regExpStickyGetter = ObjectGetOwnPropertyDescriptor(
    NativeRegExp.prototype,
    "sticky"
  ).get;
  var regExpSourceGetter = ObjectGetOwnPropertyDescriptor(
    NativeRegExp.prototype,
    "source"
  ).get;
  var setSizeGetter = ObjectGetOwnPropertyDescriptor(
    NativeSet.prototype,
    "size"
  ).get;
  var setAdd = NativeSet.prototype.add;
  var setForEach = NativeSet.prototype.forEach;
  var typedArrayTagDescriptor = ObjectGetOwnPropertyDescriptor(
    TypedArrayPrototype,
    NativeToStringTag
  );
  var typedArrayTagGetter =
    typedArrayTagDescriptor && typedArrayTagDescriptor.get;
  var NativeEvalError = EvalError;
  var NativeReferenceError = ReferenceError;
  var NativeSyntaxError = SyntaxError;
  var NativeURIError = URIError;
  var NativeAggregateError =
    typeof AggregateError === "function" ? AggregateError : undefined;
  var NativeAggregateErrorPrototype = NativeAggregateError
    ? NativeAggregateError.prototype
    : undefined;
  var NativeWeakRef = typeof WeakRef === "function" ? WeakRef : undefined;
  var NativeWeakRefPrototype = NativeWeakRef
    ? NativeWeakRef.prototype
    : undefined;
  var NativeFinalizationRegistry =
    typeof FinalizationRegistry === "function"
      ? FinalizationRegistry
      : undefined;
  var NativeFinalizationRegistryPrototype = NativeFinalizationRegistry
    ? NativeFinalizationRegistry.prototype
    : undefined;
  var NativeBigInt = BigInt;
  var booleanValueOf = NativeBoolean.prototype.valueOf;
  var numberValueOf = NumberConstructor.prototype.valueOf;
  var stringValueOf = NativeString.prototype.valueOf;
  var bigIntValueOf = NativeBigInt.prototype.valueOf;
  var symbolValueOf = NativeSymbol.prototype.valueOf;

  function toDOMString(value) {
    if (typeof value === "symbol") {
      throw new NativeTypeError("Cannot convert a Symbol value to a string.");
    }
    return NativeString(value);
  }

  function toUSVString(value) {
    var text = toDOMString(value);
    var result = "";
    var copyStart = 0;
    for (var i = 0; i < text.length; i++) {
      var code = ReflectApply(stringCharCodeAt, text, [i]);
      if (code >= 0xd800 && code <= 0xdbff) {
        var nextCode =
          i + 1 < text.length
            ? ReflectApply(stringCharCodeAt, text, [i + 1])
            : 0;
        if (nextCode >= 0xdc00 && nextCode <= 0xdfff) {
          i += 1;
        } else {
          result += ReflectApply(stringSlice, text, [copyStart, i]) + "\\uFFFD";
          copyStart = i + 1;
        }
      } else if (code >= 0xdc00 && code <= 0xdfff) {
        result += ReflectApply(stringSlice, text, [copyStart, i]) + "\\uFFFD";
        copyStart = i + 1;
      }
    }
    if (copyStart === 0) {
      return text;
    }
    return result + ReflectApply(stringSlice, text, [copyStart]);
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

  function serializeStringTupleJson() {
    var out = "[";
    for (var i = 0; i < arguments.length; i++) {
      if (i > 0) {
        out += ",";
      }
      out += NativeJSONStringify(arguments[i]);
    }
    return out + "]";
  }

  function assertOptionsObject(options, message) {
    if (
      options !== undefined &&
      options !== null &&
      typeof options !== "object"
    ) {
      throw new NativeTypeError(message);
    }
  }

  function assertSingletonReceiver(receiver, expected) {
    if (receiver !== expected) {
      throw new NativeTypeError("Illegal invocation.");
    }
  }

  // QTS_GetString truncates C strings at NUL and replaces lone surrogates,
  // so pass UTF-16 code units in an ArrayBuffer when either is present.
  function encodeTextBridgeInput(text) {
    var needsUtf16 = false;
    for (var i = 0; i < text.length; i++) {
      var code = ReflectApply(stringCharCodeAt, text, [i]);
      if (code === 0) {
        needsUtf16 = true;
        break;
      }
      if (code >= 0xd800 && code <= 0xdbff) {
        var nextCode =
          i + 1 < text.length
            ? ReflectApply(stringCharCodeAt, text, [i + 1])
            : 0;
        if (nextCode >= 0xdc00 && nextCode <= 0xdfff) {
          i += 1;
        } else {
          needsUtf16 = true;
          break;
        }
      } else if (code >= 0xdc00 && code <= 0xdfff) {
        needsUtf16 = true;
        break;
      }
    }
    if (!needsUtf16) {
      return text;
    }
    var units = new NativeUint16Array(text.length);
    for (var u = 0; u < text.length; u++) {
      units[u] = ReflectApply(stringCharCodeAt, text, [u]);
    }
    return ReflectApply(typedArrayBufferGetter, units, []);
  }

  function codeUnitsToString(units) {
    var totalLength = ReflectApply(typedArrayLengthGetter, units, []);
    var result = "";
    for (var offset = 0; offset < totalLength; offset += BINARY_STRING_CHUNK_SIZE) {
      var remaining = totalLength - offset;
      var chunkLength =
        remaining < BINARY_STRING_CHUNK_SIZE ? remaining : BINARY_STRING_CHUNK_SIZE;
      var chunk = new NativeArray(chunkLength);
      for (var c = 0; c < chunkLength; c++) {
        setArrayItem(chunk, c, units[offset + c]);
      }
      result += ReflectApply(NativeFromCharCode, null, chunk);
    }
    return result;
  }

  function decodeUtf16Buffer(buffer) {
    if (!buffer) {
      return "";
    }
    var byteLength = ReflectApply(arrayBufferByteLengthGetter, buffer, []);
    if (byteLength === 0) {
      return "";
    }
    var evenByteLength = byteLength - (byteLength % 2);
    return codeUnitsToString(
      new NativeUint16Array(buffer, 0, evenByteLength / 2)
    );
  }

  function getTypedArrayTag(value) {
    if (!arrayBufferIsView(value) || typeof typedArrayTagGetter !== "function") {
      return undefined;
    }
    return ReflectApply(typedArrayTagGetter, value, []);
  }

  function isFormUnescapedByte(byte) {
    return (
      byte === 0x2a ||
      byte === 0x2d ||
      byte === 0x2e ||
      (byte >= 0x30 && byte <= 0x39) ||
      (byte >= 0x41 && byte <= 0x5a) ||
      byte === 0x5f ||
      (byte >= 0x61 && byte <= 0x7a)
    );
  }

  function getHexDigitValue(byte) {
    if (byte >= 0x30 && byte <= 0x39) {
      return byte - 0x30;
    }
    if (byte >= 0x41 && byte <= 0x46) {
      return byte - 0x37;
    }
    if (byte >= 0x61 && byte <= 0x66) {
      return byte - 0x57;
    }
    return -1;
  }

  function encodeFormUrlComponent(value) {
    if (value.length === 0) {
      return "";
    }
    var buffer = encodeUtf8ToBuffer(value);
    if (!buffer) {
      return "";
    }
    var bytes = new NativeUint8Array(buffer);
    var byteCount = ReflectApply(typedArrayLengthGetter, bytes, []);
    var encoded = "";
    for (var i = 0; i < byteCount; i++) {
      var byte = bytes[i];
      if (byte === 0x20) {
        encoded += "+";
      } else if (isFormUnescapedByte(byte)) {
        encoded += NativeFromCharCode(byte);
      } else {
        encoded += "%" + HEX_DIGITS[byte >> 4] + HEX_DIGITS[byte & 0x0f];
      }
    }
    return encoded;
  }

  function decodeFormUrlComponent(value) {
    if (value.length === 0) {
      return "";
    }
    var encodedBuffer = encodeUtf8ToBuffer(value);
    if (!encodedBuffer) {
      return "";
    }
    var inputBytes = new NativeUint8Array(encodedBuffer);
    var inputLength = ReflectApply(typedArrayLengthGetter, inputBytes, []);
    var outputBytes = new NativeUint8Array(inputLength);
    var outputIndex = 0;
    for (var i = 0; i < inputLength; i++) {
      var byte = inputBytes[i];
      if (byte === 0x2b) {
        outputBytes[outputIndex] = 0x20;
        outputIndex += 1;
      } else if (byte === 0x25 && i + 2 < inputLength) {
        var high = getHexDigitValue(inputBytes[i + 1]);
        var low = getHexDigitValue(inputBytes[i + 2]);
        if (high !== -1 && low !== -1) {
          outputBytes[outputIndex] = (high << 4) | low;
          outputIndex += 1;
          i += 2;
        } else {
          outputBytes[outputIndex] = byte;
          outputIndex += 1;
        }
      } else {
        outputBytes[outputIndex] = byte;
        outputIndex += 1;
      }
    }
    if (outputIndex === 0) {
      return "";
    }
    var trimmed = new NativeUint8Array(outputIndex);
    var prefixView = new NativeUint8Array(
      ReflectApply(typedArrayBufferGetter, outputBytes, []),
      0,
      outputIndex
    );
    ReflectApply(typedArraySet, trimmed, [prefixView]);
    return decodeBufferToUtf8(ReflectApply(typedArrayBufferGetter, trimmed, []));
  }

  function parseFormUrlEncoded(raw) {
    var query =
      raw.length > 0 && ReflectApply(stringCharCodeAt, raw, [0]) === 0x3f
        ? ReflectApply(stringSlice, raw, [1])
        : raw;
    var entries = [];
    if (query.length === 0) {
      return entries;
    }
    var parts = ReflectApply(stringSplit, query, ["&"]);
    for (var i = 0; i < parts.length; i++) {
      var segment = parts[i];
      if (segment.length === 0) {
        continue;
      }
      var equalsIndex = ReflectApply(stringIndexOf, segment, ["="]);
      var rawName =
        equalsIndex === -1
          ? segment
          : ReflectApply(stringSlice, segment, [0, equalsIndex]);
      var rawValue =
        equalsIndex === -1
          ? ""
          : ReflectApply(stringSlice, segment, [equalsIndex + 1]);
      pushArrayItem(entries, [
        decodeFormUrlComponent(rawName),
        decodeFormUrlComponent(rawValue),
      ]);
    }
    return entries;
  }

  function serializeFormUrlEncoded(entries) {
    var serialized = "";
    for (var i = 0; i < entries.length; i++) {
      if (i > 0) {
        serialized += "&";
      }
      serialized +=
        encodeFormUrlComponent(entries[i][0]) +
        "=" +
        encodeFormUrlComponent(entries[i][1]);
    }
    return serialized;
  }

  var searchParamsToken = NativeSymbol("URLSearchParamsToken");
  var searchParamsStateMap = new NativeWeakMap();
  var urlStateMap = new NativeWeakMap();

  function isURLSearchParams(value) {
    return NativeBoolean(
      value &&
        typeof value === "object" &&
        ReflectApply(weakMapHas, searchParamsStateMap, [value])
    );
  }

  function serializeURLSearchParams(value) {
    var state = ReflectApply(weakMapGet, searchParamsStateMap, [value]);
    return state ? serializeFormUrlEncoded(state.entries) : "";
  }

  function getSearchParamsState(instance) {
    var state = ReflectApply(weakMapGet, searchParamsStateMap, [instance]);
    if (!state) {
      throw new NativeTypeError("Illegal invocation.");
    }
    return state;
  }

  function syncUrlFromParams(paramsState) {
    var urlState = paramsState.urlState;
    if (!urlState) {
      return;
    }
    var serialized = serializeFormUrlEncoded(paramsState.entries);
    var nextSearch = serialized.length > 0 ? "?" + serialized : "";
    var updatedJson = urlUpdateBridge(
      serializeStringTupleJson(
        urlState.parts[URL_PART_HREF],
        "search",
        nextSearch
      )
    );
    if (updatedJson !== null) {
      urlState.parts = NativeJSONParse(updatedJson);
    }
  }

  function syncParamsFromUrl(urlState) {
    var paramsState = ReflectApply(weakMapGet, searchParamsStateMap, [
      urlState.searchParams,
    ]);
    if (!paramsState) {
      return;
    }
    var nextEntries = parseFormUrlEncoded(urlState.parts[URL_PART_SEARCH]);
    paramsState.entries.length = 0;
    for (var i = 0; i < nextEntries.length; i++) {
      setArrayItem(paramsState.entries, i, nextEntries[i]);
    }
    for (var c = 0; c < paramsState.cursors.length; c++) {
      paramsState.cursors[c].index = 0;
    }
  }

  function adjustSearchParamsCursors(state, removedIndex) {
    for (var c = 0; c < state.cursors.length; c++) {
      if (state.cursors[c].index > removedIndex) {
        state.cursors[c].index -= 1;
      }
    }
  }

  function detachSearchParamsCursor(state, cursor) {
    var cursorIndex = ReflectApply(arrayIndexOf, state.cursors, [cursor]);
    if (cursorIndex !== -1) {
      removeArrayItemAt(state.cursors, cursorIndex);
    }
  }

  function createLiveSearchParamsIterator(state, kind) {
    var cursor = { index: 0 };
    pushArrayItem(state.cursors, cursor);
    var iterator = {
      next: function() {
        if (cursor.index >= state.entries.length) {
          detachSearchParamsCursor(state, cursor);
          return { done: true, value: undefined };
        }
        var entry = state.entries[cursor.index];
        cursor.index += 1;
        if (kind === "keys") {
          return { done: false, value: entry[0] };
        }
        if (kind === "values") {
          return { done: false, value: entry[1] };
        }
        return { done: false, value: [entry[0], entry[1]] };
      },
    };
    defineEnumerableProperty(iterator, NativeIterator, function() {
      return iterator;
    });
    return iterator;
  }

  function populateSearchParams(entries, init) {
    if (init === undefined || init === "") {
      return;
    }
    if (init !== null && (typeof init === "object" || typeof init === "function")) {
      if (ReflectApply(weakMapHas, searchParamsStateMap, [init])) {
        var sourceState = ReflectApply(weakMapGet, searchParamsStateMap, [init]);
        for (var s = 0; s < sourceState.entries.length; s++) {
          pushArrayItem(entries, [
            sourceState.entries[s][0],
            sourceState.entries[s][1],
          ]);
        }
        return;
      }
      var iteratorMethod = init[NativeIterator];
      if (typeof iteratorMethod === "function") {
        var iterator = ReflectApply(iteratorMethod, init, []);
        var step;
        while (!(step = iterator.next()).done) {
          var item = step.value;
          if (!item || (typeof item !== "object" && typeof item !== "function")) {
            throw new NativeTypeError(
              "Failed to construct 'URLSearchParams': parameter entry must be a sequence."
            );
          }
          var pair = arrayIsArray(item) ? item : arrayFrom(item);
          if (pair.length !== 2) {
            throw new NativeTypeError(
              "Failed to construct 'URLSearchParams': each entry must have 2 elements."
            );
          }
          pushArrayItem(entries, [toUSVString(pair[0]), toUSVString(pair[1])]);
        }
        return;
      }
      var keys = ObjectKeys(init);
      for (var k = 0; k < keys.length; k++) {
        pushArrayItem(entries, [
          toUSVString(keys[k]),
          toUSVString(init[keys[k]]),
        ]);
      }
      return;
    }
    var parsed = parseFormUrlEncoded(toUSVString(init));
    for (var p = 0; p < parsed.length; p++) {
      pushArrayItem(entries, parsed[p]);
    }
  }

  function createLinkedSearchParams(urlState) {
    var instance = new URLSearchParams(searchParamsToken);
    ReflectApply(weakMapSet, searchParamsStateMap, [
      instance,
      {
        cursors: [],
        entries: parseFormUrlEncoded(urlState.parts[URL_PART_SEARCH]),
        urlState: urlState,
      },
    ]);
    return instance;
  }

  class URLSearchParams {
    constructor(init) {
      if (init === searchParamsToken) {
        return;
      }
      var entries = [];
      populateSearchParams(entries, init);
      ReflectApply(weakMapSet, searchParamsStateMap, [
        this,
        { cursors: [], entries: entries, urlState: null },
      ]);
    }

    get size() {
      return getSearchParamsState(this).entries.length;
    }

    append(name, value) {
      if (arguments.length < 2) {
        throw new NativeTypeError(
          "Failed to execute 'append' on 'URLSearchParams': 2 arguments required."
        );
      }
      var state = getSearchParamsState(this);
      pushArrayItem(state.entries, [toUSVString(name), toUSVString(value)]);
      syncUrlFromParams(state);
    }

    delete(name, value) {
      if (arguments.length < 1) {
        throw new NativeTypeError(
          "Failed to execute 'delete' on 'URLSearchParams': 1 argument required."
        );
      }
      var state = getSearchParamsState(this);
      var key = toUSVString(name);
      var shouldMatchValue = arguments.length >= 2 && value !== undefined;
      var targetValue = shouldMatchValue ? toUSVString(value) : "";
      var writeIndex = 0;
      for (var i = 0; i < state.entries.length; i++) {
        var entry = state.entries[i];
        var isMatch =
          entry[0] === key && (!shouldMatchValue || entry[1] === targetValue);
        if (isMatch) {
          adjustSearchParamsCursors(state, writeIndex);
        } else {
          setArrayItem(state.entries, writeIndex, entry);
          writeIndex += 1;
        }
      }
      state.entries.length = writeIndex;
      syncUrlFromParams(state);
    }

    get(name) {
      if (arguments.length < 1) {
        throw new NativeTypeError(
          "Failed to execute 'get' on 'URLSearchParams': 1 argument required."
        );
      }
      var state = getSearchParamsState(this);
      var key = toUSVString(name);
      for (var i = 0; i < state.entries.length; i++) {
        if (state.entries[i][0] === key) {
          return state.entries[i][1];
        }
      }
      return null;
    }

    getAll(name) {
      if (arguments.length < 1) {
        throw new NativeTypeError(
          "Failed to execute 'getAll' on 'URLSearchParams': 1 argument required."
        );
      }
      var state = getSearchParamsState(this);
      var key = toUSVString(name);
      var values = [];
      for (var i = 0; i < state.entries.length; i++) {
        if (state.entries[i][0] === key) {
          pushArrayItem(values, state.entries[i][1]);
        }
      }
      return values;
    }

    has(name, value) {
      if (arguments.length < 1) {
        throw new NativeTypeError(
          "Failed to execute 'has' on 'URLSearchParams': 1 argument required."
        );
      }
      var state = getSearchParamsState(this);
      var key = toUSVString(name);
      var shouldMatchValue = arguments.length >= 2 && value !== undefined;
      var targetValue = shouldMatchValue ? toUSVString(value) : "";
      for (var i = 0; i < state.entries.length; i++) {
        if (
          state.entries[i][0] === key &&
          (!shouldMatchValue || state.entries[i][1] === targetValue)
        ) {
          return true;
        }
      }
      return false;
    }

    set(name, value) {
      if (arguments.length < 2) {
        throw new NativeTypeError(
          "Failed to execute 'set' on 'URLSearchParams': 2 arguments required."
        );
      }
      var state = getSearchParamsState(this);
      var key = toUSVString(name);
      var normalizedValue = toUSVString(value);
      var found = false;
      var writeIndex = 0;
      for (var i = 0; i < state.entries.length; i++) {
        var entry = state.entries[i];
        if (entry[0] === key) {
          if (found) {
            adjustSearchParamsCursors(state, writeIndex);
          } else {
            setArrayItem(entry, 1, normalizedValue);
            setArrayItem(state.entries, writeIndex, entry);
            writeIndex += 1;
            found = true;
          }
        } else {
          setArrayItem(state.entries, writeIndex, entry);
          writeIndex += 1;
        }
      }
      state.entries.length = writeIndex;
      if (!found) {
        pushArrayItem(state.entries, [key, normalizedValue]);
      }
      syncUrlFromParams(state);
    }

    sort() {
      var state = getSearchParamsState(this);
      var indexed = [];
      for (var i = 0; i < state.entries.length; i++) {
        setArrayItem(indexed, i, { entry: state.entries[i], index: i });
      }
      ReflectApply(arraySort, indexed, [
        function(left, right) {
          if (left.entry[0] < right.entry[0]) {
            return -1;
          }
          if (left.entry[0] > right.entry[0]) {
            return 1;
          }
          return left.index - right.index;
        },
      ]);
      for (var j = 0; j < indexed.length; j++) {
        setArrayItem(state.entries, j, indexed[j].entry);
      }
      syncUrlFromParams(state);
    }

    entries() {
      return createLiveSearchParamsIterator(getSearchParamsState(this), "entries");
    }

    keys() {
      return createLiveSearchParamsIterator(getSearchParamsState(this), "keys");
    }

    values() {
      return createLiveSearchParamsIterator(getSearchParamsState(this), "values");
    }

    forEach(callback, thisArg) {
      if (typeof callback !== "function") {
        throw new NativeTypeError(
          "Failed to execute 'forEach' on 'URLSearchParams': callback must be a function."
        );
      }
      var state = getSearchParamsState(this);
      var cursor = { index: 0 };
      pushArrayItem(state.cursors, cursor);
      try {
        while (cursor.index < state.entries.length) {
          var entry = state.entries[cursor.index];
          cursor.index += 1;
          ReflectApply(callback, thisArg, [entry[1], entry[0], this]);
        }
      } finally {
        detachSearchParamsCursor(state, cursor);
      }
    }

    toString() {
      return serializeFormUrlEncoded(getSearchParamsState(this).entries);
    }
  }

  defineHiddenWritableProperty(
    URLSearchParams.prototype,
    NativeIterator,
    URLSearchParams.prototype.entries
  );
  defineHiddenReadOnlyProperty(
    URLSearchParams.prototype,
    NativeToStringTag,
    "URLSearchParams"
  );

  function getUrlState(instance) {
    var state = ReflectApply(weakMapGet, urlStateMap, [instance]);
    if (!state) {
      throw new NativeTypeError("Illegal invocation.");
    }
    return state;
  }

  function updateUrlComponent(instance, propertyName, rawValue, shouldThrow) {
    var state = getUrlState(instance);
    var previousSearch = state.parts[URL_PART_SEARCH];
    var value = toUSVString(rawValue);
    var updatedJson = urlUpdateBridge(
      serializeStringTupleJson(
        state.parts[URL_PART_HREF],
        propertyName,
        value
      )
    );
    if (updatedJson === null) {
      if (shouldThrow) {
        throw new NativeTypeError("Invalid URL");
      }
      return;
    }
    state.parts = NativeJSONParse(updatedJson);
    if (state.parts[URL_PART_SEARCH] !== previousSearch) {
      syncParamsFromUrl(state);
    }
  }

  function serializeUrlParseArguments(url, base, argumentCount) {
    var urlText = toUSVString(url);
    if (argumentCount >= 2 && base !== undefined) {
      return serializeStringTupleJson(urlText, toUSVString(base));
    }
    return serializeStringTupleJson(urlText);
  }

  class URL {
    constructor(url, base) {
      if (arguments.length < 1) {
        throw new NativeTypeError(
          "Failed to construct 'URL': 1 argument required, but only 0 present."
        );
      }
      var parsedJson = urlParseBridge(
        serializeUrlParseArguments(url, base, arguments.length)
      );
      if (parsedJson === null) {
        throw new NativeTypeError("Invalid URL");
      }
      var state = {
        parts: NativeJSONParse(parsedJson),
        searchParams: null,
      };
      state.searchParams = createLinkedSearchParams(state);
      ReflectApply(weakMapSet, urlStateMap, [this, state]);
    }

    get href() {
      return getUrlState(this).parts[URL_PART_HREF];
    }

    set href(value) {
      updateUrlComponent(this, "href", value, true);
    }

    get origin() {
      return getUrlState(this).parts[URL_PART_ORIGIN];
    }

    get protocol() {
      return getUrlState(this).parts[URL_PART_PROTOCOL];
    }

    set protocol(value) {
      updateUrlComponent(this, "protocol", value, false);
    }

    get username() {
      return getUrlState(this).parts[URL_PART_USERNAME];
    }

    set username(value) {
      updateUrlComponent(this, "username", value, false);
    }

    get password() {
      return getUrlState(this).parts[URL_PART_PASSWORD];
    }

    set password(value) {
      updateUrlComponent(this, "password", value, false);
    }

    get host() {
      return getUrlState(this).parts[URL_PART_HOST];
    }

    set host(value) {
      updateUrlComponent(this, "host", value, false);
    }

    get hostname() {
      return getUrlState(this).parts[URL_PART_HOSTNAME];
    }

    set hostname(value) {
      updateUrlComponent(this, "hostname", value, false);
    }

    get port() {
      return getUrlState(this).parts[URL_PART_PORT];
    }

    set port(value) {
      updateUrlComponent(this, "port", value, false);
    }

    get pathname() {
      return getUrlState(this).parts[URL_PART_PATHNAME];
    }

    set pathname(value) {
      updateUrlComponent(this, "pathname", value, false);
    }

    get search() {
      return getUrlState(this).parts[URL_PART_SEARCH];
    }

    set search(value) {
      updateUrlComponent(this, "search", value, false);
    }

    get searchParams() {
      return getUrlState(this).searchParams;
    }

    get hash() {
      return getUrlState(this).parts[URL_PART_HASH];
    }

    set hash(value) {
      updateUrlComponent(this, "hash", value, false);
    }

    toString() {
      return getUrlState(this).parts[URL_PART_HREF];
    }

    toJSON() {
      return getUrlState(this).parts[URL_PART_HREF];
    }

    static canParse(url, base) {
      if (arguments.length < 1) {
        throw new NativeTypeError(
          "Failed to execute 'canParse' on 'URL': 1 argument required, but only 0 present."
        );
      }
      return (
        urlParseBridge(
          serializeUrlParseArguments(url, base, arguments.length)
        ) !== null
      );
    }
  }

  defineHiddenReadOnlyProperty(URL.prototype, NativeToStringTag, "URL");

  var textEncoderStateMap = new NativeWeakMap();

  function assertTextEncoderInstance(instance) {
    if (!ReflectApply(weakMapHas, textEncoderStateMap, [instance])) {
      throw new NativeTypeError("Illegal invocation.");
    }
  }

  class TextEncoder {
    constructor() {
      ReflectApply(weakMapSet, textEncoderStateMap, [this, true]);
    }

    get encoding() {
      assertTextEncoderInstance(this);
      return "utf-8";
    }

    encode(input) {
      assertTextEncoderInstance(this);
      var text = input === undefined ? "" : toUSVString(input);
      if (text.length === 0) {
        return new NativeUint8Array(0);
      }
      var buffer = encodeUtf8ToBuffer(text);
      return buffer ? new NativeUint8Array(buffer) : new NativeUint8Array(0);
    }

    encodeInto(source, destination) {
      assertTextEncoderInstance(this);
      if (getTypedArrayTag(destination) !== "Uint8Array") {
        throw new NativeTypeError(
          "Failed to execute 'encodeInto' on 'TextEncoder': parameter 2 is not of type 'Uint8Array'."
        );
      }
      var text = source === undefined ? "" : toUSVString(source);
      var destinationLength = ReflectApply(
        typedArrayByteLengthGetter,
        destination,
        []
      );
      if (text.length === 0 || destinationLength === 0) {
        return { read: 0, written: 0 };
      }
      var result = utf8EncodeIntoBridge(
        encodeTextBridgeInput(text),
        destinationLength
      );
      if (result.written > 0 && isArrayBuffer(result.buffer)) {
        ReflectApply(typedArraySet, destination, [
          new NativeUint8Array(result.buffer),
        ]);
      }
      return { read: result.read, written: result.written };
    }
  }

  defineHiddenReadOnlyProperty(
    TextEncoder.prototype,
    NativeToStringTag,
    "TextEncoder"
  );

  var textDecoderStateMap = new NativeWeakMap();

  function getTextDecoderState(instance) {
    var state = ReflectApply(weakMapGet, textDecoderStateMap, [instance]);
    if (!state) {
      throw new NativeTypeError("Illegal invocation.");
    }
    return state;
  }

  class TextDecoder {
    constructor(label, options) {
      var normalizedLabel = label === undefined ? "utf-8" : toDOMString(label);
      assertOptionsObject(
        options,
        "Failed to construct 'TextDecoder': options must be an object."
      );
      var fatal = NativeBoolean(options && options.fatal);
      var ignoreBOM = NativeBoolean(options && options.ignoreBOM);
      if (ReflectApply(stringIndexOf, normalizedLabel, ["\\0"]) !== -1) {
        throw new NativeRangeError(
          "The encoding label provided ('" + normalizedLabel + "') is invalid."
        );
      }
      var resolvedEncoding = textDecoderInitBridge(
        normalizedLabel,
        fatal,
        ignoreBOM
      );
      if (resolvedEncoding === null) {
        throw new NativeRangeError(
          "The encoding label provided ('" + normalizedLabel + "') is invalid."
        );
      }
      ReflectApply(weakMapSet, textDecoderStateMap, [
        this,
        {
          encoding: resolvedEncoding,
          fatal: fatal,
          ignoreBOM: ignoreBOM,
        },
      ]);
    }

    get encoding() {
      return getTextDecoderState(this).encoding;
    }

    get fatal() {
      return getTextDecoderState(this).fatal;
    }

    get ignoreBOM() {
      return getTextDecoderState(this).ignoreBOM;
    }

    decode(input, options) {
      var state = getTextDecoderState(this);
      assertOptionsObject(
        options,
        "Failed to execute 'decode' on 'TextDecoder': options must be an object."
      );
      if (input === undefined) {
        return "";
      }
      var buffer;
      if (isArrayBuffer(input)) {
        buffer = copyArrayBuffer(input);
      } else if (arrayBufferIsView(input)) {
        buffer = copyArrayBufferView(input);
      } else {
        throw new NativeTypeError(
          "Failed to execute 'decode' on 'TextDecoder': The provided value is not of type '(ArrayBuffer or ArrayBufferView)'."
        );
      }
      if (buffer === null) {
        return "";
      }
      var decoded = textDecodeBridge(
        state.encoding,
        state.fatal,
        state.ignoreBOM,
        buffer
      );
      if (decoded === null) {
        throw new NativeTypeError(
          "The encoded data was not valid for encoding " + state.encoding
        );
      }
      if (isArrayBuffer(decoded)) {
        return decodeUtf16Buffer(decoded);
      }
      return decoded;
    }
  }

  defineHiddenReadOnlyProperty(
    TextDecoder.prototype,
    NativeToStringTag,
    "TextDecoder"
  );

  function btoa(data) {
    if (arguments.length < 1) {
      throw new NativeTypeError(
        "Failed to execute 'btoa': 1 argument required, but only 0 present."
      );
    }
    var text = toDOMString(data);
    if (text.length === 0) {
      return "";
    }
    var bytes = new NativeUint8Array(text.length);
    for (var i = 0; i < text.length; i++) {
      var code = ReflectApply(stringCharCodeAt, text, [i]);
      if (code > 0xff) {
        throw new DOMException(
          "The string to be encoded contains characters outside of the Latin1 range.",
          "InvalidCharacterError"
        );
      }
      bytes[i] = code;
    }
    var encoded = btoaBytesBridge(ReflectApply(typedArrayBufferGetter, bytes, []));
    if (encoded === null) {
      throw new DOMException(
        "The string to be encoded contains invalid characters.",
        "InvalidCharacterError"
      );
    }
    return encoded;
  }

  function atob(encodedData) {
    if (arguments.length < 1) {
      throw new NativeTypeError(
        "Failed to execute 'atob': 1 argument required, but only 0 present."
      );
    }
    var text = toDOMString(encodedData);
    if (ReflectApply(stringIndexOf, text, ["\\0"]) !== -1) {
      throw new DOMException(
        "The string to be decoded is not correctly encoded.",
        "InvalidCharacterError"
      );
    }
    var decoded = atobBytesBridge(text);
    if (decoded === null) {
      throw new DOMException(
        "The string to be decoded is not correctly encoded.",
        "InvalidCharacterError"
      );
    }
    if (decoded === undefined) {
      return "";
    }
    return codeUnitsToString(new NativeUint8Array(decoded));
  }

  var performanceToken = NativeSymbol("PerformanceToken");

  class Performance {
    constructor(token) {
      if (token !== performanceToken) {
        throw new NativeTypeError("Illegal constructor.");
      }
    }

    get timeOrigin() {
      assertSingletonReceiver(this, performanceInstance);
      return CONTEXT_TIME_ORIGIN;
    }

    now() {
      assertSingletonReceiver(this, performanceInstance);
      return performanceNowBridge();
    }

    toJSON() {
      assertSingletonReceiver(this, performanceInstance);
      return { timeOrigin: CONTEXT_TIME_ORIGIN };
    }
  }

  defineHiddenReadOnlyProperty(
    Performance.prototype,
    NativeToStringTag,
    "Performance"
  );

  var performanceInstance = new Performance(performanceToken);

  var cryptoToken = NativeSymbol("CryptoToken");
  var INTEGER_TYPED_ARRAY_TAGS = ObjectCreate(null);
  INTEGER_TYPED_ARRAY_TAGS.Int8Array = true;
  INTEGER_TYPED_ARRAY_TAGS.Uint8Array = true;
  INTEGER_TYPED_ARRAY_TAGS.Uint8ClampedArray = true;
  INTEGER_TYPED_ARRAY_TAGS.Int16Array = true;
  INTEGER_TYPED_ARRAY_TAGS.Uint16Array = true;
  INTEGER_TYPED_ARRAY_TAGS.Int32Array = true;
  INTEGER_TYPED_ARRAY_TAGS.Uint32Array = true;
  INTEGER_TYPED_ARRAY_TAGS.BigInt64Array = true;
  INTEGER_TYPED_ARRAY_TAGS.BigUint64Array = true;

  class Crypto {
    constructor(token) {
      if (token !== cryptoToken) {
        throw new NativeTypeError("Illegal constructor.");
      }
    }

    randomUUID() {
      assertSingletonReceiver(this, cryptoInstance);
      return cryptoRandomUuidBridge();
    }

    getRandomValues(typedArray) {
      assertSingletonReceiver(this, cryptoInstance);
      if (arguments.length < 1) {
        throw new NativeTypeError(
          "Failed to execute 'getRandomValues': 1 argument required, but only 0 present."
        );
      }
      var tag = getTypedArrayTag(typedArray);
      if (!tag || !INTEGER_TYPED_ARRAY_TAGS[tag]) {
        throw new NativeTypeError(
          "Failed to execute 'getRandomValues' on 'Crypto': parameter 1 is not of type 'ArrayBufferView' with an integer element type."
        );
      }
      var byteLength = ReflectApply(typedArrayByteLengthGetter, typedArray, []);
      if (byteLength > MAX_CRYPTO_RANDOM_BYTES) {
        throw new DOMException(
          "The ArrayBufferView's byte length (" +
            byteLength +
            ") exceeds the number of bytes of entropy available via this API (65536).",
          "QuotaExceededError"
        );
      }
      if (byteLength === 0) {
        return typedArray;
      }
      var randomBuffer = cryptoRandomBytesBridge(byteLength);
      if (!isArrayBuffer(randomBuffer)) {
        throw new NativeTypeError("Failed to generate random bytes.");
      }
      var buffer = ReflectApply(typedArrayBufferGetter, typedArray, []);
      var byteOffset = ReflectApply(typedArrayByteOffsetGetter, typedArray, []);
      ReflectApply(
        typedArraySet,
        new NativeUint8Array(buffer, byteOffset, byteLength),
        [new NativeUint8Array(randomBuffer)]
      );
      return typedArray;
    }
  }

  defineHiddenReadOnlyProperty(
    Crypto.prototype,
    NativeToStringTag,
    "Crypto"
  );

  var cryptoInstance = new Crypto(cryptoToken);

  var TYPED_ARRAY_CONSTRUCTORS = ObjectCreate(null);
  TYPED_ARRAY_CONSTRUCTORS.Int8Array = Int8Array;
  TYPED_ARRAY_CONSTRUCTORS.Uint8Array = NativeUint8Array;
  TYPED_ARRAY_CONSTRUCTORS.Uint8ClampedArray = Uint8ClampedArray;
  TYPED_ARRAY_CONSTRUCTORS.Int16Array = Int16Array;
  TYPED_ARRAY_CONSTRUCTORS.Uint16Array = NativeUint16Array;
  TYPED_ARRAY_CONSTRUCTORS.Int32Array = Int32Array;
  TYPED_ARRAY_CONSTRUCTORS.Uint32Array = Uint32Array;
  TYPED_ARRAY_CONSTRUCTORS.Float32Array = Float32Array;
  TYPED_ARRAY_CONSTRUCTORS.Float64Array = Float64Array;
  TYPED_ARRAY_CONSTRUCTORS.BigInt64Array = BigInt64Array;
  TYPED_ARRAY_CONSTRUCTORS.BigUint64Array = BigUint64Array;
  if (typeof Float16Array === "function") {
    TYPED_ARRAY_CONSTRUCTORS.Float16Array = Float16Array;
  }

  function hasNonCloneableWebApiSlot(value) {
    return (
      value === performanceInstance ||
      value === cryptoInstance ||
      ReflectApply(weakMapHas, urlStateMap, [value]) ||
      ReflectApply(weakMapHas, searchParamsStateMap, [value]) ||
      ReflectApply(weakMapHas, headerStoreMap, [value]) ||
      ReflectApply(weakMapHas, abortSignalStateMap, [value]) ||
      ReflectApply(weakMapHas, abortControllerSignalMap, [value]) ||
      ReflectApply(weakMapHas, responseStateMap, [value]) ||
      ReflectApply(weakMapHas, textEncoderStateMap, [value]) ||
      ReflectApply(weakMapHas, textDecoderStateMap, [value])
    );
  }

  function hasNonCloneableRuntimeSlot(value) {
    if (hasPrototypeInChain(value, NativePromise.prototype)) {
      return true;
    }
    if (
      (NativeWeakRefPrototype &&
        hasPrototypeInChain(value, NativeWeakRefPrototype)) ||
      (NativeFinalizationRegistryPrototype &&
        hasPrototypeInChain(value, NativeFinalizationRegistryPrototype))
    ) {
      return true;
    }
    try {
      ReflectApply(weakMapHas, value, [value]);
      return true;
    } catch (_ignored) {}
    try {
      ReflectApply(weakSetHas, value, [value]);
      return true;
    } catch (_ignored) {}
    return hasInternalSlot(symbolValueOf, value);
  }

  function defineClonedProperty(target, key, value) {
    defineEnumerableProperty(target, key, value);
  }

  function createClonedErrorShell(value, message) {
    if (hasPrototypeInChain(value, DOMException.prototype)) {
      var domName = value.name === undefined ? "Error" : NativeString(value.name);
      return new DOMException(message, domName);
    }
    if (
      NativeAggregateError &&
      NativeAggregateErrorPrototype &&
      hasPrototypeInChain(value, NativeAggregateErrorPrototype)
    ) {
      return new NativeAggregateError([], message);
    }
    if (hasPrototypeInChain(value, NativeEvalError.prototype)) {
      return new NativeEvalError(message);
    }
    if (hasPrototypeInChain(value, NativeRangeError.prototype)) {
      return new NativeRangeError(message);
    }
    if (hasPrototypeInChain(value, NativeReferenceError.prototype)) {
      return new NativeReferenceError(message);
    }
    if (hasPrototypeInChain(value, NativeSyntaxError.prototype)) {
      return new NativeSyntaxError(message);
    }
    if (hasPrototypeInChain(value, NativeTypeError.prototype)) {
      return new NativeTypeError(message);
    }
    if (hasPrototypeInChain(value, NativeURIError.prototype)) {
      return new NativeURIError(message);
    }
    return new NativeError(message);
  }

  function cloneErrorObject(value, seen) {
    var message =
      value.message === undefined ? "" : NativeString(value.message);
    var clone = createClonedErrorShell(value, message);
    if (ObjectHasOwn(value, "name")) {
      var errorName =
        value.name === undefined ? "Error" : NativeString(value.name);
      if (clone.name !== errorName) {
        defineHiddenWritableProperty(clone, "name", errorName);
      }
    }
    ReflectApply(mapSet, seen, [value, clone]);
    if (
      NativeAggregateError &&
      NativeAggregateErrorPrototype &&
      hasPrototypeInChain(value, NativeAggregateErrorPrototype)
    ) {
      var clonedErrors = cloneValue(value.errors, seen);
      defineHiddenWritableProperty(clone, "errors", clonedErrors);
    }
    if (typeof value.stack === "string") {
      defineHiddenWritableProperty(clone, "stack", value.stack);
    }
    if (ObjectHasOwn(value, "cause")) {
      defineHiddenWritableProperty(clone, "cause", cloneValue(value.cause, seen));
    }
    return clone;
  }

  function cloneValue(value, seen) {
    if (value === null || value === undefined) {
      return value;
    }
    var valueType = typeof value;
    if (
      valueType === "boolean" ||
      valueType === "number" ||
      valueType === "string" ||
      valueType === "bigint"
    ) {
      return value;
    }
    if (valueType === "function") {
      throw new DOMException(
        "Failed to execute 'structuredClone': function could not be cloned.",
        "DataCloneError"
      );
    }
    if (valueType === "symbol") {
      throw new DOMException(
        "Failed to execute 'structuredClone': Symbol could not be cloned.",
        "DataCloneError"
      );
    }

    if (ReflectApply(mapHas, seen, [value])) {
      return ReflectApply(mapGet, seen, [value]);
    }

    if (hasNonCloneableWebApiSlot(value) || hasNonCloneableRuntimeSlot(value)) {
      throw new DOMException(
        "Failed to execute 'structuredClone': object could not be cloned.",
        "DataCloneError"
      );
    }

    if (hasInternalSlot(booleanValueOf, value)) {
      var booleanClone = new NativeBoolean(
        ReflectApply(booleanValueOf, value, [])
      );
      ReflectApply(mapSet, seen, [value, booleanClone]);
      return booleanClone;
    }
    if (hasInternalSlot(numberValueOf, value)) {
      var numberClone = new NumberConstructor(
        ReflectApply(numberValueOf, value, [])
      );
      ReflectApply(mapSet, seen, [value, numberClone]);
      return numberClone;
    }
    if (hasInternalSlot(stringValueOf, value)) {
      var stringClone = new NativeString(
        ReflectApply(stringValueOf, value, [])
      );
      ReflectApply(mapSet, seen, [value, stringClone]);
      return stringClone;
    }
    if (hasInternalSlot(bigIntValueOf, value)) {
      var bigIntClone = NativeObject(
        NativeBigInt(ReflectApply(bigIntValueOf, value, []))
      );
      ReflectApply(mapSet, seen, [value, bigIntClone]);
      return bigIntClone;
    }
    if (hasInternalSlot(dateGetTime, value)) {
      var dateClone = new NativeDate(ReflectApply(dateGetTime, value, []));
      ReflectApply(mapSet, seen, [value, dateClone]);
      return dateClone;
    }
    if (
      value !== NativeRegExp.prototype &&
      hasInternalSlot(regExpGlobalGetter, value)
    ) {
      var regExpClone = new NativeRegExp(
        ReflectApply(regExpSourceGetter, value, []),
        readRegExpFlags(value)
      );
      regExpClone.lastIndex = 0;
      ReflectApply(mapSet, seen, [value, regExpClone]);
      return regExpClone;
    }
    if (hasInternalSlot(arrayBufferByteLengthGetter, value)) {
      var bufferClone = copyArrayBuffer(value) || new NativeArrayBuffer(0);
      ReflectApply(mapSet, seen, [value, bufferClone]);
      return bufferClone;
    }
    if (hasInternalSlot(dataViewByteLengthGetter, value)) {
      var viewBuffer = ReflectApply(dataViewBufferGetter, value, []);
      var viewOffset = ReflectApply(dataViewByteOffsetGetter, value, []);
      var viewLength = ReflectApply(dataViewByteLengthGetter, value, []);
      var viewClone = new NativeDataView(
        cloneValue(viewBuffer, seen),
        viewOffset,
        viewLength
      );
      ReflectApply(mapSet, seen, [value, viewClone]);
      return viewClone;
    }

    var typedTag = getTypedArrayTag(value);
    if (typedTag && TYPED_ARRAY_CONSTRUCTORS[typedTag]) {
      var typedArrayBuffer = ReflectApply(typedArrayBufferGetter, value, []);
      var typedArrayOffset = ReflectApply(typedArrayByteOffsetGetter, value, []);
      var typedArrayLength = ReflectApply(typedArrayLengthGetter, value, []);
      var TypedArrayConstructor = TYPED_ARRAY_CONSTRUCTORS[typedTag];
      var typedArrayClone = new TypedArrayConstructor(
        cloneValue(typedArrayBuffer, seen),
        typedArrayOffset,
        typedArrayLength
      );
      ReflectApply(mapSet, seen, [value, typedArrayClone]);
      return typedArrayClone;
    }

    if (hasInternalSlot(mapSizeGetter, value)) {
      var mapClone = new NativeMap();
      ReflectApply(mapSet, seen, [value, mapClone]);
      ReflectApply(mapForEach, value, [
        function(entryValue, entryKey) {
          ReflectApply(mapSet, mapClone, [
            cloneValue(entryKey, seen),
            cloneValue(entryValue, seen),
          ]);
        },
      ]);
      return mapClone;
    }
    if (hasInternalSlot(setSizeGetter, value)) {
      var setClone = new NativeSet();
      ReflectApply(mapSet, seen, [value, setClone]);
      ReflectApply(setForEach, value, [
        function(entryValue) {
          ReflectApply(setAdd, setClone, [cloneValue(entryValue, seen)]);
        },
      ]);
      return setClone;
    }
    if (hasPrototypeInChain(value, NativeError.prototype)) {
      return cloneErrorObject(value, seen);
    }
    if (arrayIsArray(value)) {
      var arrayClone = new NativeArray(value.length);
      ReflectApply(mapSet, seen, [value, arrayClone]);
      var arrayKeys = ObjectKeys(value);
      for (var arrayIndex = 0; arrayIndex < arrayKeys.length; arrayIndex++) {
        var arrayKey = arrayKeys[arrayIndex];
        defineClonedProperty(
          arrayClone,
          arrayKey,
          cloneValue(value[arrayKey], seen)
        );
      }
      return arrayClone;
    }

    var objectClone = ObjectGetPrototypeOf(value) === null ? ObjectCreate(null) : {};
    ReflectApply(mapSet, seen, [value, objectClone]);
    var objectKeys = ObjectKeys(value);
    for (var o = 0; o < objectKeys.length; o++) {
      var objectKey = objectKeys[o];
      defineClonedProperty(
        objectClone,
        objectKey,
        cloneValue(value[objectKey], seen)
      );
    }
    return objectClone;
  }

  function structuredClone(value, options) {
    if (arguments.length < 1) {
      throw new NativeTypeError(
        "Failed to execute 'structuredClone': 1 argument required, but only 0 present."
      );
    }
    assertOptionsObject(
      options,
      "Failed to execute 'structuredClone': options must be an object."
    );
    return cloneValue(value, new NativeMap());
  }

  globalThis.URLSearchParams = URLSearchParams;
  globalThis.URL = URL;
  globalThis.TextEncoder = TextEncoder;
  globalThis.TextDecoder = TextDecoder;
  globalThis.atob = atob;
  globalThis.btoa = btoa;
  globalThis.performance = performanceInstance;
  globalThis.crypto = cryptoInstance;
  globalThis.structuredClone = structuredClone;
`;
}
