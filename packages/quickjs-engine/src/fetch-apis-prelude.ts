/**
 * Guest JavaScript source fragment composed into `buildWebApisPreludeSource`.
 * Installs `DOMException`, `Headers`, `AbortSignal`, `AbortController`,
 * `Response`, and `fetch` inside the same IIFE scope as timers and
 * `TrackedPromise`, capturing and deleting all temporary Host Bridge globals.
 */
export const FETCH_APIS_PRELUDE_BODY = `
  var setTimerRefBridge = globalThis.__glyphide_set_timer_ref__;
  var fetchBridge = globalThis.__glyphide_fetch__;
  var abortFetchBridge = globalThis.__glyphide_abort_fetch__;
  var utf8EncodeBridge = globalThis.__glyphide_utf8_encode__;
  var textDecodeBridge = globalThis.__glyphide_text_decode__;
  delete globalThis.__glyphide_set_timer_ref__;
  delete globalThis.__glyphide_fetch__;
  delete globalThis.__glyphide_abort_fetch__;
  delete globalThis.__glyphide_utf8_encode__;
  delete globalThis.__glyphide_text_decode__;

  var HEADER_NAME_REGEX = /^[!#$%&'*+\\-.^_\`|~0-9A-Za-z]+$/;
  var HEADER_INVALID_VALUE_REGEX = /[\\0\\r\\n]/;
  var FORM_URL_ENCODED_CONTENT_TYPE =
    "application/x-www-form-urlencoded;charset=UTF-8";
  var STANDARD_HTTP_METHODS = ObjectCreate(null);
  STANDARD_HTTP_METHODS.DELETE = true;
  STANDARD_HTTP_METHODS.GET = true;
  STANDARD_HTTP_METHODS.HEAD = true;
  STANDARD_HTTP_METHODS.OPTIONS = true;
  STANDARD_HTTP_METHODS.POST = true;
  STANDARD_HTTP_METHODS.PUT = true;

  var DOM_EXCEPTION_CODES = ObjectCreate(null);
  var DOM_EXCEPTION_ENTRIES = [
    ["INDEX_SIZE_ERR", "IndexSizeError", 1],
    ["DOMSTRING_SIZE_ERR", null, 2],
    ["HIERARCHY_REQUEST_ERR", "HierarchyRequestError", 3],
    ["WRONG_DOCUMENT_ERR", "WrongDocumentError", 4],
    ["INVALID_CHARACTER_ERR", "InvalidCharacterError", 5],
    ["NO_DATA_ALLOWED_ERR", null, 6],
    ["NO_MODIFICATION_ALLOWED_ERR", "NoModificationAllowedError", 7],
    ["NOT_FOUND_ERR", "NotFoundError", 8],
    ["NOT_SUPPORTED_ERR", "NotSupportedError", 9],
    ["INUSE_ATTRIBUTE_ERR", "InUseAttributeError", 10],
    ["INVALID_STATE_ERR", "InvalidStateError", 11],
    ["SYNTAX_ERR", "SyntaxError", 12],
    ["INVALID_MODIFICATION_ERR", "InvalidModificationError", 13],
    ["NAMESPACE_ERR", "NamespaceError", 14],
    ["INVALID_ACCESS_ERR", "InvalidAccessError", 15],
    ["VALIDATION_ERR", null, 16],
    ["TYPE_MISMATCH_ERR", "TypeMismatchError", 17],
    ["SECURITY_ERR", "SecurityError", 18],
    ["NETWORK_ERR", "NetworkError", 19],
    ["ABORT_ERR", "AbortError", 20],
    ["URL_MISMATCH_ERR", "URLMismatchError", 21],
    ["QUOTA_EXCEEDED_ERR", "QuotaExceededError", 22],
    ["TIMEOUT_ERR", "TimeoutError", 23],
    ["INVALID_NODE_TYPE_ERR", "InvalidNodeTypeError", 24],
    ["DATA_CLONE_ERR", "DataCloneError", 25],
  ];

  for (var entryIndex = 0; entryIndex < DOM_EXCEPTION_ENTRIES.length; entryIndex++) {
    var domEntry = DOM_EXCEPTION_ENTRIES[entryIndex];
    if (domEntry[1] !== null) {
      DOM_EXCEPTION_CODES[domEntry[1]] = domEntry[2];
    }
  }

  class DOMException extends NativeError {
    constructor(message, name) {
      var normalizedMessage = message === undefined ? "" : NativeString(message);
      var normalizedName = name === undefined ? "Error" : NativeString(name);
      super(normalizedMessage);
      defineHiddenWritableProperty(this, "name", normalizedName);
      defineHiddenWritableProperty(this, "message", normalizedMessage);
      var legacyCode = DOM_EXCEPTION_CODES[normalizedName];
      defineDataProperty(
        this,
        "code",
        legacyCode === undefined ? 0 : legacyCode,
        true,
        false,
        true
      );
    }
  }

  for (var c = 0; c < DOM_EXCEPTION_ENTRIES.length; c++) {
    var constantEntry = DOM_EXCEPTION_ENTRIES[c];
    defineSealedConstantProperty(DOMException, constantEntry[0], constantEntry[2]);
    defineSealedConstantProperty(
      DOMException.prototype,
      constantEntry[0],
      constantEntry[2]
    );
  }
  defineHiddenReadOnlyProperty(
    DOMException.prototype,
    NativeToStringTag,
    "DOMException"
  );

  function copyArrayBuffer(buffer) {
    if (!buffer) {
      return null;
    }
    var byteLength = ReflectApply(arrayBufferByteLengthGetter, buffer, []);
    if (byteLength === 0) {
      return null;
    }
    var copy = new NativeUint8Array(byteLength);
    ReflectApply(typedArraySet, copy, [new NativeUint8Array(buffer)]);
    return ReflectApply(typedArrayBufferGetter, copy, []);
  }

  function copyArrayBufferView(view) {
    if (!view) {
      return null;
    }
    var viewBuffer;
    var viewOffset;
    var viewLength;
    if (hasInternalSlot(dataViewByteLengthGetter, view)) {
      viewBuffer = ReflectApply(dataViewBufferGetter, view, []);
      viewOffset = ReflectApply(dataViewByteOffsetGetter, view, []);
      viewLength = ReflectApply(dataViewByteLengthGetter, view, []);
    } else if (hasInternalSlot(typedArrayByteLengthGetter, view)) {
      viewBuffer = ReflectApply(typedArrayBufferGetter, view, []);
      viewOffset = ReflectApply(typedArrayByteOffsetGetter, view, []);
      viewLength = ReflectApply(typedArrayByteLengthGetter, view, []);
    } else {
      return null;
    }
    if (viewLength === 0) {
      return null;
    }
    var bytes = new NativeUint8Array(viewBuffer, viewOffset, viewLength);
    var copy = new NativeUint8Array(viewLength);
    ReflectApply(typedArraySet, copy, [bytes]);
    return ReflectApply(typedArrayBufferGetter, copy, []);
  }

  function encodeUtf8ToBuffer(text) {
    if (text.length === 0) {
      return null;
    }
    var encoded = utf8EncodeBridge(encodeTextBridgeInput(text));
    return isArrayBuffer(encoded) ? encoded : null;
  }

  function decodeBufferToUtf8(buffer) {
    if (!buffer || ReflectApply(arrayBufferByteLengthGetter, buffer, []) === 0) {
      return "";
    }
    var decoded = textDecodeBridge("utf-8", false, false, buffer);
    if (isArrayBuffer(decoded)) {
      return decodeUtf16Buffer(decoded);
    }
    return decoded === null ? "" : decoded;
  }

  function rejectedPromise(error) {
    return trackPromise(ReflectApply(nativeReject, NativePromise, [error]));
  }

  function resolvedPromise(value) {
    return trackPromise(ReflectApply(nativeResolve, NativePromise, [value]));
  }

  function isHeaderTrimCode(code) {
    return code === 0x09 || code === 0x0a || code === 0x0d || code === 0x20;
  }

  function trimHeaderWhitespace(text) {
    var start = 0;
    var end = text.length;
    while (start < end && isHeaderTrimCode(ReflectApply(stringCharCodeAt, text, [start]))) {
      start += 1;
    }
    while (end > start && isHeaderTrimCode(ReflectApply(stringCharCodeAt, text, [end - 1]))) {
      end -= 1;
    }
    if (start === 0 && end === text.length) {
      return text;
    }
    return ReflectApply(stringSlice, text, [start, end]);
  }

  function normalizeHeaderName(name) {
    var normalized = NativeString(name);
    if (ReflectApply(regExpExec, HEADER_NAME_REGEX, [normalized]) === null) {
      throw new NativeTypeError("Invalid header name: '" + normalized + "'.");
    }
    return ReflectApply(stringToLowerCase, normalized, []);
  }

  function normalizeHeaderValue(value) {
    var normalized = trimHeaderWhitespace(NativeString(value));
    if (ReflectApply(regExpExec, HEADER_INVALID_VALUE_REGEX, [normalized]) !== null) {
      throw new NativeTypeError("Invalid header value.");
    }
    return normalized;
  }

  function serializeHeaderPairsJson(pairs) {
    var out = "[";
    for (var i = 0; i < pairs.length; i++) {
      if (i > 0) {
        out += ",";
      }
      out +=
        "[" +
        NativeJSONStringify(pairs[i][0]) +
        "," +
        NativeJSONStringify(pairs[i][1]) +
        "]";
    }
    return out + "]";
  }

  var headerStoreMap = new NativeWeakMap();

  function getHeaderMap(instance) {
    var store = ReflectApply(weakMapGet, headerStoreMap, [instance]);
    if (!store) {
      throw new NativeTypeError("Illegal invocation.");
    }
    return store;
  }

  function getSortedHeaderEntries(store) {
    var pairs = [];
    ReflectApply(mapForEach, store, [
      function(value, key) {
        pushArrayItem(pairs, [key, value]);
      },
    ]);
    ReflectApply(arraySort, pairs, [
      function(left, right) {
        if (left[0] < right[0]) {
          return -1;
        }
        if (left[0] > right[0]) {
          return 1;
        }
        return 0;
      },
    ]);
    return pairs;
  }

  function appendHeaderPair(store, rawName, rawValue) {
    var name = normalizeHeaderName(rawName);
    var value = normalizeHeaderValue(rawValue);
    if (ReflectApply(mapHas, store, [name])) {
      var existing = ReflectApply(mapGet, store, [name]);
      ReflectApply(mapSet, store, [name, existing + ", " + value]);
    } else {
      ReflectApply(mapSet, store, [name, value]);
    }
  }

  function populateHeaders(store, init) {
    if (init === undefined) {
      return;
    }
    if (init === null || (typeof init !== "object" && typeof init !== "function")) {
      throw new NativeTypeError("Failed to construct 'Headers': invalid init value.");
    }
    if (ReflectApply(weakMapHas, headerStoreMap, [init])) {
      var sourceStore = ReflectApply(weakMapGet, headerStoreMap, [init]);
      ReflectApply(mapForEach, sourceStore, [
        function(value, key) {
          appendHeaderPair(store, key, value);
        },
      ]);
      return;
    }
    var iteratorMethod = init[NativeIterator];
    if (typeof iteratorMethod === "function") {
      var iterator = ReflectApply(iteratorMethod, init, []);
      var step;
      while (!(step = iterator.next()).done) {
        var entry = step.value;
        if (!entry || (typeof entry !== "object" && typeof entry !== "function")) {
          throw new NativeTypeError("Failed to construct 'Headers': header entry must be a sequence.");
        }
        var entryArray = arrayIsArray(entry) ? entry : arrayFrom(entry);
        if (entryArray.length !== 2) {
          throw new NativeTypeError("Failed to construct 'Headers': header entry must have 2 elements.");
        }
        appendHeaderPair(store, entryArray[0], entryArray[1]);
      }
      return;
    }
    var keys = ObjectKeys(init);
    for (var i = 0; i < keys.length; i++) {
      appendHeaderPair(store, keys[i], init[keys[i]]);
    }
  }

  function createArrayIterator(items) {
    var index = 0;
    var iterator = {
      next: function() {
        if (index < items.length) {
          var value = items[index];
          index += 1;
          return { done: false, value: value };
        }
        return { done: true, value: undefined };
      },
    };
    defineEnumerableProperty(iterator, NativeIterator, function() {
      return iterator;
    });
    return iterator;
  }

  class Headers {
    constructor(init) {
      var store = new NativeMap();
      ReflectApply(weakMapSet, headerStoreMap, [this, store]);
      populateHeaders(store, init);
    }

    append(name, value) {
      if (arguments.length < 2) {
        throw new NativeTypeError("Failed to execute 'append' on 'Headers': 2 arguments required.");
      }
      appendHeaderPair(getHeaderMap(this), name, value);
    }

    delete(name) {
      if (arguments.length < 1) {
        throw new NativeTypeError("Failed to execute 'delete' on 'Headers': 1 argument required.");
      }
      var store = getHeaderMap(this);
      ReflectApply(mapDelete, store, [normalizeHeaderName(name)]);
    }

    get(name) {
      if (arguments.length < 1) {
        throw new NativeTypeError("Failed to execute 'get' on 'Headers': 1 argument required.");
      }
      var store = getHeaderMap(this);
      var key = normalizeHeaderName(name);
      return ReflectApply(mapHas, store, [key])
        ? ReflectApply(mapGet, store, [key])
        : null;
    }

    has(name) {
      if (arguments.length < 1) {
        throw new NativeTypeError("Failed to execute 'has' on 'Headers': 1 argument required.");
      }
      var store = getHeaderMap(this);
      return ReflectApply(mapHas, store, [normalizeHeaderName(name)]);
    }

    set(name, value) {
      if (arguments.length < 2) {
        throw new NativeTypeError("Failed to execute 'set' on 'Headers': 2 arguments required.");
      }
      var store = getHeaderMap(this);
      ReflectApply(mapSet, store, [
        normalizeHeaderName(name),
        normalizeHeaderValue(value),
      ]);
    }

    entries() {
      return createArrayIterator(getSortedHeaderEntries(getHeaderMap(this)));
    }

    keys() {
      var pairs = getSortedHeaderEntries(getHeaderMap(this));
      var names = [];
      for (var i = 0; i < pairs.length; i++) {
        setArrayItem(names, i, pairs[i][0]);
      }
      return createArrayIterator(names);
    }

    values() {
      var pairs = getSortedHeaderEntries(getHeaderMap(this));
      var values = [];
      for (var i = 0; i < pairs.length; i++) {
        setArrayItem(values, i, pairs[i][1]);
      }
      return createArrayIterator(values);
    }

    forEach(callback, thisArg) {
      if (typeof callback !== "function") {
        throw new NativeTypeError("Failed to execute 'forEach' on 'Headers': callback must be a function.");
      }
      var pairs = getSortedHeaderEntries(getHeaderMap(this));
      for (var i = 0; i < pairs.length; i++) {
        ReflectApply(callback, thisArg, [pairs[i][1], pairs[i][0], this]);
      }
    }
  }

  defineHiddenWritableProperty(
    Headers.prototype,
    NativeIterator,
    Headers.prototype.entries
  );
  defineHiddenReadOnlyProperty(
    Headers.prototype,
    NativeToStringTag,
    "Headers"
  );

  var abortSignalToken = NativeSymbol("AbortSignalToken");
  var abortSignalStateMap = new NativeWeakMap();
  var abortControllerSignalMap = new NativeWeakMap();

  function getAbortSignalState(signal) {
    var state = ReflectApply(weakMapGet, abortSignalStateMap, [signal]);
    if (!state) {
      throw new NativeTypeError("Illegal invocation.");
    }
    return state;
  }

  function updateTimeoutTimerRef(state) {
    if (state.timeoutTimerId === null) {
      return;
    }
    var hasUserListener = state.onabort !== null || state.listeners.length > 0;
    setTimerRefBridge(state.timeoutTimerId, hasUserListener);
  }

  function invokeAbortListener(listener, signal, event) {
    try {
      if (typeof listener === "function") {
        ReflectApply(listener, signal, [event]);
      } else if (listener && typeof listener.handleEvent === "function") {
        ReflectApply(listener.handleEvent, listener, [event]);
      }
    } catch (error) {
      reportError(error);
    }
  }

  function triggerSignalAbort(signal, reason) {
    var state = getAbortSignalState(signal);
    if (state.aborted) {
      return;
    }
    state.aborted = true;
    state.reason =
      reason !== undefined
        ? reason
        : new DOMException("This operation was aborted", "AbortError");
    if (state.timeoutTimerId !== null) {
      clearTimerBridge(state.timeoutTimerId);
      state.timeoutTimerId = null;
    }

    var hooks = cloneArray(state.internalHooks);
    state.internalHooks.length = 0;
    for (var h = 0; h < hooks.length; h++) {
      try {
        hooks[h]();
      } catch (_ignored) {}
    }

    var event = {
      currentTarget: signal,
      target: signal,
      type: "abort",
    };

    if (typeof state.onabort === "function") {
      invokeAbortListener(state.onabort, signal, event);
    }

    var snapshot = cloneArray(state.listeners);
    for (var i = 0; i < snapshot.length; i++) {
      var entry = snapshot[i];
      if (entry.once) {
        var removeIndex = ReflectApply(arrayIndexOf, state.listeners, [entry]);
        if (removeIndex !== -1) {
          removeArrayItemAt(state.listeners, removeIndex);
        }
      }
      invokeAbortListener(entry.listener, signal, event);
    }
  }

  function createInternalAbortSignal() {
    var signal = new AbortSignal(abortSignalToken);
    ReflectApply(weakMapSet, abortSignalStateMap, [
      signal,
      {
        aborted: false,
        internalHooks: [],
        listeners: [],
        onabort: null,
        reason: undefined,
        timeoutTimerId: null,
      },
    ]);
    return signal;
  }

  function attachInternalAbortHook(signal, hook) {
    var state = getAbortSignalState(signal);
    pushArrayItem(state.internalHooks, hook);
    return function detachInternalAbortHook() {
      var index = ReflectApply(arrayIndexOf, state.internalHooks, [hook]);
      if (index !== -1) {
        removeArrayItemAt(state.internalHooks, index);
      }
    };
  }

  class AbortSignal {
    constructor(token) {
      if (token !== abortSignalToken) {
        throw new NativeTypeError("Illegal constructor.");
      }
    }

    get aborted() {
      return getAbortSignalState(this).aborted;
    }

    get reason() {
      return getAbortSignalState(this).reason;
    }

    get onabort() {
      return getAbortSignalState(this).onabort;
    }

    set onabort(handler) {
      var state = getAbortSignalState(this);
      state.onabort = typeof handler === "function" ? handler : null;
      updateTimeoutTimerRef(state);
    }

    throwIfAborted() {
      var state = getAbortSignalState(this);
      if (state.aborted) {
        throw state.reason;
      }
    }

    addEventListener(type, listener, options) {
      var state = getAbortSignalState(this);
      if (type !== "abort" || listener === null || listener === undefined) {
        return;
      }
      if (typeof listener !== "function" && typeof listener !== "object") {
        throw new NativeTypeError("addEventListener requires a function or EventListener object.");
      }
      for (var i = 0; i < state.listeners.length; i++) {
        if (state.listeners[i].listener === listener) {
          return;
        }
      }
      var isOnce = NativeBoolean(
        options && typeof options === "object" && options.once
      );
      pushArrayItem(state.listeners, {
        listener: listener,
        once: isOnce,
      });
      updateTimeoutTimerRef(state);
    }

    removeEventListener(type, listener) {
      var state = getAbortSignalState(this);
      if (type !== "abort") {
        return;
      }
      for (var i = 0; i < state.listeners.length; i++) {
        if (state.listeners[i].listener === listener) {
          removeArrayItemAt(state.listeners, i);
          updateTimeoutTimerRef(state);
          return;
        }
      }
    }

    static abort(reason) {
      var signal = createInternalAbortSignal();
      triggerSignalAbort(signal, reason);
      return signal;
    }

    static timeout(milliseconds) {
      if (arguments.length < 1) {
        throw new NativeTypeError("Failed to execute 'timeout' on 'AbortSignal': 1 argument required.");
      }
      var numeric = NumberConstructor(milliseconds);
      if (
        !NumberIsFinite(numeric) ||
        numeric < 0 ||
        numeric > MAX_SAFE_INTEGER
      ) {
        throw new NativeTypeError("Failed to execute 'timeout' on 'AbortSignal': value out of range.");
      }
      var delayMs = MathTrunc(numeric);
      var signal = createInternalAbortSignal();
      var state = getAbortSignalState(signal);
      var timerId = scheduleTimerBridge(
        function() {
          state.timeoutTimerId = null;
          triggerSignalAbort(
            signal,
            new DOMException("The operation was aborted due to timeout", "TimeoutError")
          );
        },
        delayMs,
        false
      );
      if (timerId === -1) {
        throw new NativeRangeError(
          "You reached the timer limit (" + MAX_TIMERS + ")."
        );
      }
      state.timeoutTimerId = timerId;
      // Keep the timeout timer unreferenced until user code attaches an abort listener
      // so fast fetch calls finish without waiting for an unused timeout window.
      setTimerRefBridge(timerId, false);
      return signal;
    }
  }

  defineHiddenReadOnlyProperty(
    AbortSignal.prototype,
    NativeToStringTag,
    "AbortSignal"
  );

  class AbortController {
    constructor() {
      ReflectApply(weakMapSet, abortControllerSignalMap, [
        this,
        createInternalAbortSignal(),
      ]);
    }

    get signal() {
      var signal = ReflectApply(weakMapGet, abortControllerSignalMap, [this]);
      if (!signal) {
        throw new NativeTypeError("Illegal invocation.");
      }
      return signal;
    }

    abort(reason) {
      var signal = ReflectApply(weakMapGet, abortControllerSignalMap, [this]);
      if (!signal) {
        throw new NativeTypeError("Illegal invocation.");
      }
      triggerSignalAbort(signal, reason);
    }
  }

  defineHiddenReadOnlyProperty(
    AbortController.prototype,
    NativeToStringTag,
    "AbortController"
  );

  var responseToken = NativeSymbol("ResponseToken");
  var responseStateMap = new NativeWeakMap();

  function getResponseState(response) {
    var state = ReflectApply(weakMapGet, responseStateMap, [response]);
    if (!state) {
      throw new NativeTypeError("Illegal invocation.");
    }
    return state;
  }

  function createResponseInstance(state) {
    var response = new Response(responseToken);
    ReflectApply(weakMapSet, responseStateMap, [response, state]);
    return response;
  }

  function createResponseFromFetchPayload(payload) {
    var headerPairs =
      typeof payload.headersJson === "string"
        ? NativeJSONParse(payload.headersJson)
        : [];
    var headers = new Headers();
    var store = getHeaderMap(headers);
    for (var i = 0; i < headerPairs.length; i++) {
      appendHeaderPair(store, headerPairs[i][0], headerPairs[i][1]);
    }
    var bodyBuffer = isArrayBuffer(payload.body) ? payload.body : null;
    return createResponseInstance({
      bodyBuffer: bodyBuffer,
      bodyUsed: false,
      headers: headers,
      redirected: NativeBoolean(payload.redirected),
      status: payload.status,
      statusText: payload.statusText || "",
      type: payload.type || "default",
      url: payload.url || "",
    });
  }

  function consumeResponseBody(response) {
    var state = getResponseState(response);
    if (state.bodyUsed) {
      return {
        error: new NativeTypeError("Body is unusable: Body has already been read"),
        ok: false,
      };
    }
    state.bodyUsed = true;
    return { bodyBuffer: state.bodyBuffer, ok: true };
  }

  class Response {
    constructor(body, init) {
      if (body === responseToken) {
        return;
      }
      if (init !== undefined && init !== null && typeof init !== "object") {
        throw new NativeTypeError("Failed to construct 'Response': init must be an object.");
      }
      var status = init && init.status !== undefined ? NumberConstructor(init.status) : 200;
      if (!NumberIsFinite(status) || status < 200 || status > 599) {
        throw new NativeRangeError("Failed to construct 'Response': status must be in range 200 to 599.");
      }
      status = MathTrunc(status);
      var statusText = init && init.statusText !== undefined ? NativeString(init.statusText) : "";
      var headers = new Headers(init && init.headers !== undefined ? init.headers : undefined);
      var headerStore = getHeaderMap(headers);
      var bodyBuffer = null;

      if (body !== undefined && body !== null) {
        if (isArrayBuffer(body)) {
          bodyBuffer = copyArrayBuffer(body);
        } else if (arrayBufferIsView(body)) {
          bodyBuffer = copyArrayBufferView(body);
        } else if (isURLSearchParams(body)) {
          bodyBuffer = encodeUtf8ToBuffer(serializeURLSearchParams(body));
          if (!ReflectApply(mapHas, headerStore, ["content-type"])) {
            ReflectApply(mapSet, headerStore, [
              "content-type",
              FORM_URL_ENCODED_CONTENT_TYPE,
            ]);
          }
        } else {
          bodyBuffer = encodeUtf8ToBuffer(typeof body === "string" ? body : NativeString(body));
          if (!ReflectApply(mapHas, headerStore, ["content-type"])) {
            ReflectApply(mapSet, headerStore, [
              "content-type",
              "text/plain;charset=UTF-8",
            ]);
          }
        }
      }

      ReflectApply(weakMapSet, responseStateMap, [
        this,
        {
          bodyBuffer: bodyBuffer,
          bodyUsed: false,
          headers: headers,
          redirected: false,
          status: status,
          statusText: statusText,
          type: "default",
          url: "",
        },
      ]);
    }

    get ok() {
      var status = getResponseState(this).status;
      return status >= 200 && status <= 299;
    }

    get status() {
      return getResponseState(this).status;
    }

    get statusText() {
      return getResponseState(this).statusText;
    }

    get url() {
      return getResponseState(this).url;
    }

    get redirected() {
      return getResponseState(this).redirected;
    }

    get type() {
      return getResponseState(this).type;
    }

    get headers() {
      return getResponseState(this).headers;
    }

    get bodyUsed() {
      return getResponseState(this).bodyUsed;
    }

    arrayBuffer() {
      var consumed = consumeResponseBody(this);
      if (!consumed.ok) {
        return rejectedPromise(consumed.error);
      }
      var bufferCopy = copyArrayBuffer(consumed.bodyBuffer);
      return resolvedPromise(bufferCopy || new NativeArrayBuffer(0));
    }

    text() {
      var consumed = consumeResponseBody(this);
      if (!consumed.ok) {
        return rejectedPromise(consumed.error);
      }
      try {
        return resolvedPromise(decodeBufferToUtf8(consumed.bodyBuffer));
      } catch (error) {
        return rejectedPromise(error);
      }
    }

    json() {
      var consumed = consumeResponseBody(this);
      if (!consumed.ok) {
        return rejectedPromise(consumed.error);
      }
      try {
        var text = decodeBufferToUtf8(consumed.bodyBuffer);
        return resolvedPromise(NativeJSONParse(text));
      } catch (error) {
        return rejectedPromise(error);
      }
    }

    clone() {
      var state = getResponseState(this);
      if (state.bodyUsed) {
        throw new NativeTypeError("Failed to execute 'clone' on 'Response': Response body is already used.");
      }
      return createResponseInstance({
        bodyBuffer: state.bodyBuffer,
        bodyUsed: false,
        headers: new Headers(state.headers),
        redirected: state.redirected,
        status: state.status,
        statusText: state.statusText,
        type: state.type,
        url: state.url,
      });
    }
  }

  defineHiddenReadOnlyProperty(
    Response.prototype,
    NativeToStringTag,
    "Response"
  );

  var nextFetchRequestId = 1;

  function normalizeFetchInput(input) {
    if (typeof input === "string") {
      return input;
    }
    if (typeof input === "symbol") {
      throw new NativeTypeError("Failed to execute 'fetch': cannot convert Symbol to URL.");
    }
    if (input && typeof input === "object" && typeof input.href === "string") {
      return input.href;
    }
    return NativeString(input);
  }

  function normalizeFetchMethod(rawMethod) {
    if (rawMethod === undefined) {
      return "GET";
    }
    var method = NativeString(rawMethod);
    if (ReflectApply(regExpExec, HEADER_NAME_REGEX, [method]) === null) {
      throw new NativeTypeError("Failed to execute 'fetch': '" + method + "' is not a valid HTTP method.");
    }
    var upper = ReflectApply(stringToUpperCase, method, []);
    return STANDARD_HTTP_METHODS[upper] ? upper : method;
  }

  function normalizeFetchBody(rawBody, method) {
    if (rawBody === undefined || rawBody === null) {
      return { bodyKind: "none", bodyPayload: undefined, defaultContentType: null };
    }
    if (method === "GET" || method === "HEAD") {
      throw new NativeTypeError("Failed to execute 'fetch': Request with GET/HEAD method cannot have body.");
    }
    if (typeof rawBody === "string") {
      return { bodyKind: "text", bodyPayload: rawBody, defaultContentType: null };
    }
    if (isURLSearchParams(rawBody)) {
      return {
        bodyKind: "text",
        bodyPayload: serializeURLSearchParams(rawBody),
        defaultContentType: FORM_URL_ENCODED_CONTENT_TYPE,
      };
    }
    if (isArrayBuffer(rawBody)) {
      return {
        bodyKind: "bytes",
        bodyPayload: copyArrayBuffer(rawBody) || undefined,
        defaultContentType: null,
      };
    }
    if (arrayBufferIsView(rawBody)) {
      return {
        bodyKind: "bytes",
        bodyPayload: copyArrayBufferView(rawBody) || undefined,
        defaultContentType: null,
      };
    }
    return { bodyKind: "text", bodyPayload: NativeString(rawBody), defaultContentType: null };
  }

  function mapFetchRejectionError(errorDescriptor, signalState) {
    if (errorDescriptor && typeof errorDescriptor === "object") {
      var message =
        typeof errorDescriptor.message === "string"
          ? errorDescriptor.message
          : "Failed to fetch";
      if (errorDescriptor.errorKind === "AbortError") {
        if (signalState && signalState.aborted) {
          return signalState.reason;
        }
        return new DOMException(message, "AbortError");
      }
      if (errorDescriptor.errorKind === "TypeError") {
        return new NativeTypeError(message);
      }
      return new NativeError(message);
    }
    return new NativeError(NativeString(errorDescriptor));
  }

  globalThis.DOMException = DOMException;
  globalThis.Headers = Headers;
  globalThis.AbortSignal = AbortSignal;
  globalThis.AbortController = AbortController;
  globalThis.Response = Response;

  globalThis.fetch = function fetch(input, init) {
    if (arguments.length === 0) {
      return rejectedPromise(
        new NativeTypeError("Failed to execute 'fetch': 1 argument required, but only 0 present.")
      );
    }

    var urlString;
    var method;
    var headerPairs;
    var normalizedBody;
    var signal = null;
    var signalState = null;

    try {
      urlString = normalizeFetchInput(input);
      if (init !== undefined && init !== null && typeof init !== "object") {
        throw new NativeTypeError("Failed to execute 'fetch': init must be an object.");
      }
      method = normalizeFetchMethod(init ? init.method : undefined);
      var headers = new Headers(
        init && init.headers !== undefined ? init.headers : undefined
      );
      var headerStore = getHeaderMap(headers);
      normalizedBody = normalizeFetchBody(init ? init.body : undefined, method);
      if (
        normalizedBody.defaultContentType &&
        !ReflectApply(mapHas, headerStore, ["content-type"])
      ) {
        ReflectApply(mapSet, headerStore, [
          "content-type",
          normalizedBody.defaultContentType,
        ]);
      }
      headerPairs = getSortedHeaderEntries(headerStore);
      if (init && init.signal !== undefined && init.signal !== null) {
        signalState = ReflectApply(weakMapGet, abortSignalStateMap, [init.signal]);
        if (!signalState) {
          throw new NativeTypeError("Failed to execute 'fetch': member signal is not of type AbortSignal.");
        }
        signal = init.signal;
      }
    } catch (error) {
      return rejectedPromise(error);
    }

    if (signalState && signalState.aborted) {
      return rejectedPromise(signalState.reason);
    }

    var requestId = nextFetchRequestId;
    nextFetchRequestId += 1;

    var rawPromise = bypassPromiseSpecies(
      fetchBridge(
        requestId,
        urlString,
        method,
        serializeHeaderPairsJson(headerPairs),
        normalizedBody.bodyKind,
        normalizedBody.bodyPayload
      )
    );

    var detachAbortHook = null;
    if (signal) {
      detachAbortHook = attachInternalAbortHook(signal, function() {
        abortFetchBridge(requestId);
      });
    }

    isAttachingObserver = true;
    var resultPromise;
    try {
      resultPromise = ReflectApply(nativeThen, rawPromise, [
        function(payload) {
          if (detachAbortHook) {
            detachAbortHook();
            detachAbortHook = null;
          }
          if (signalState && signalState.aborted) {
            throw signalState.reason;
          }
          return createResponseFromFetchPayload(payload);
        },
        function(errorDescriptor) {
          if (detachAbortHook) {
            detachAbortHook();
            detachAbortHook = null;
          }
          throw mapFetchRejectionError(errorDescriptor, signalState);
        },
      ]);
    } finally {
      isAttachingObserver = false;
    }

    return trackPromise(resultPromise);
  };
`;
