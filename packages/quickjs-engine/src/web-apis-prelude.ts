import { FETCH_APIS_PRELUDE_BODY } from "./fetch-apis-prelude.ts";
import { buildUtilityApisPreludeBody } from "./utility-apis-prelude.ts";

/**
 * Builds the guest prelude that installs timers, microtasks, fetch APIs,
 * Web utility globals, and `structuredClone`.
 *
 * The adapter binds all `__glyphide_*__` Host Bridge functions on `globalThis`
 * before evaluating this source. The prelude captures and deletes every binding
 * and captures built-in primordials before guest code runs. It returns internal
 * hooks directly to the host without adding private properties to `globalThis`.
 */
export function buildWebApisPreludeSource(maxTimers: number): string {
  return `
(function() {
  "use strict";

  var MAX_TIMERS = ${maxTimers};

  var scheduleTimerBridge = globalThis.__glyphide_schedule_timer__;
  var clearTimerBridge = globalThis.__glyphide_clear_timer__;
  delete globalThis.__glyphide_schedule_timer__;
  delete globalThis.__glyphide_clear_timer__;

  var emitConsoleError = globalThis.console.error;
  var ReflectApply = Reflect.apply;
  var ReflectConstruct = Reflect.construct;
  var NativeObject = Object;
  var ObjectCreate = NativeObject.create;
  var ObjectKeys = NativeObject.keys;
  var ObjectHasOwn = NativeObject.hasOwn;
  var ObjectGetPrototypeOf = NativeObject.getPrototypeOf;
  var ObjectSetPrototypeOf = NativeObject.setPrototypeOf;
  var ObjectDefineProperty = NativeObject.defineProperty;
  var ObjectGetOwnPropertyDescriptor = NativeObject.getOwnPropertyDescriptor;
  var objectIsPrototypeOf = NativeObject.prototype.isPrototypeOf;
  var NativeArray = Array;
  var arrayIsArray = NativeArray.isArray;
  var arrayFrom = NativeArray.from;
  var arraySort = NativeArray.prototype.sort;
  var arrayIndexOf = NativeArray.prototype.indexOf;
  var NativeBoolean = Boolean;
  var NativeString = String;
  var NativeFromCharCode = NativeString.fromCharCode;
  var stringCharCodeAt = NativeString.prototype.charCodeAt;
  var stringSlice = NativeString.prototype.slice;
  var stringIndexOf = NativeString.prototype.indexOf;
  var stringSplit = NativeString.prototype.split;
  var stringToLowerCase = NativeString.prototype.toLowerCase;
  var stringToUpperCase = NativeString.prototype.toUpperCase;
  var NumberConstructor = Number;
  var NumberIsFinite = NumberConstructor.isFinite;
  var MAX_SAFE_INTEGER = NumberConstructor.MAX_SAFE_INTEGER;
  var MathTrunc = Math.trunc;
  var NativeSymbol = Symbol;
  var SpeciesSymbol = NativeSymbol.species;
  var NativeToStringTag = NativeSymbol.toStringTag;
  var NativeIterator = NativeSymbol.iterator;
  var NativeError = globalThis.Error;
  var NativeTypeError = TypeError;
  var NativeRangeError = RangeError;
  var NativeWeakSet = WeakSet;
  var NativeWeakMap = WeakMap;
  var NativeMap = Map;
  var NativeSet = Set;
  var weakSetAdd = NativeWeakSet.prototype.add;
  var weakSetHas = NativeWeakSet.prototype.has;
  var weakMapGet = NativeWeakMap.prototype.get;
  var weakMapSet = NativeWeakMap.prototype.set;
  var weakMapHas = NativeWeakMap.prototype.has;
  var mapGet = NativeMap.prototype.get;
  var mapHas = NativeMap.prototype.has;
  var mapSet = NativeMap.prototype.set;
  var mapDelete = NativeMap.prototype.delete;
  var mapClear = NativeMap.prototype.clear;
  var mapForEach = NativeMap.prototype.forEach;
  var mapSizeGetter = ObjectGetOwnPropertyDescriptor(
    NativeMap.prototype,
    "size"
  ).get;
  var NativeArrayBuffer = ArrayBuffer;
  var arrayBufferIsView = NativeArrayBuffer.isView;
  var arrayBufferByteLengthGetter = ObjectGetOwnPropertyDescriptor(
    NativeArrayBuffer.prototype,
    "byteLength"
  ).get;
  var NativeDataView = DataView;
  var dataViewBufferGetter = ObjectGetOwnPropertyDescriptor(
    NativeDataView.prototype,
    "buffer"
  ).get;
  var dataViewByteOffsetGetter = ObjectGetOwnPropertyDescriptor(
    NativeDataView.prototype,
    "byteOffset"
  ).get;
  var dataViewByteLengthGetter = ObjectGetOwnPropertyDescriptor(
    NativeDataView.prototype,
    "byteLength"
  ).get;
  var NativeUint8Array = Uint8Array;
  var NativeUint16Array = Uint16Array;
  var TypedArrayPrototype = ObjectGetPrototypeOf(NativeUint8Array.prototype);
  var typedArraySet = TypedArrayPrototype.set;
  var typedArrayBufferGetter = ObjectGetOwnPropertyDescriptor(
    TypedArrayPrototype,
    "buffer"
  ).get;
  var typedArrayByteOffsetGetter = ObjectGetOwnPropertyDescriptor(
    TypedArrayPrototype,
    "byteOffset"
  ).get;
  var typedArrayByteLengthGetter = ObjectGetOwnPropertyDescriptor(
    TypedArrayPrototype,
    "byteLength"
  ).get;
  var typedArrayLengthGetter = ObjectGetOwnPropertyDescriptor(
    TypedArrayPrototype,
    "length"
  ).get;
  var NativeRegExp = RegExp;
  var regExpExec = NativeRegExp.prototype.exec;
  var NativeJSONParse = JSON.parse;
  var NativeJSONStringify = JSON.stringify;

  function defineDataProperty(
    target,
    key,
    value,
    enumerable,
    writable,
    configurable
  ) {
    var descriptor = ObjectCreate(null);
    descriptor.configurable = configurable;
    descriptor.enumerable = enumerable;
    descriptor.value = value;
    descriptor.writable = writable;
    ObjectDefineProperty(target, key, descriptor);
  }

  function defineEnumerableProperty(target, key, value) {
    defineDataProperty(target, key, value, true, true, true);
  }

  function defineHiddenWritableProperty(target, key, value) {
    defineDataProperty(target, key, value, false, true, true);
  }

  function defineHiddenReadOnlyProperty(target, key, value) {
    defineDataProperty(target, key, value, false, false, true);
  }

  function defineSealedConstantProperty(target, key, value) {
    defineDataProperty(target, key, value, true, false, false);
  }

  function pushArrayItem(array, item) {
    defineEnumerableProperty(array, array.length, item);
  }

  function setArrayItem(array, index, item) {
    defineEnumerableProperty(array, index, item);
  }

  function cloneArray(source) {
    var copy = [];
    for (var i = 0; i < source.length; i++) {
      setArrayItem(copy, i, source[i]);
    }
    return copy;
  }

  function removeArrayItemAt(array, index) {
    if (index < 0 || index >= array.length) {
      return;
    }
    for (var i = index; i + 1 < array.length; i++) {
      setArrayItem(array, i, array[i + 1]);
    }
    array.length = array.length - 1;
  }

  function hasInternalSlot(getter, value) {
    if (typeof getter !== "function") {
      return false;
    }
    try {
      ReflectApply(getter, value, []);
      return true;
    } catch (_ignored) {
      return false;
    }
  }

  function isArrayBuffer(value) {
    return hasInternalSlot(arrayBufferByteLengthGetter, value);
  }

  function hasPrototypeInChain(value, prototype) {
    return (
      value !== null &&
      (typeof value === "object" || typeof value === "function") &&
      ReflectApply(objectIsPrototypeOf, prototype, [value])
    );
  }

  var NativePromise = globalThis.Promise;
  var nativeThen = NativePromise.prototype.then;
  var nativeResolve = NativePromise.resolve;
  var nativeReject = NativePromise.reject;

  function bypassPromiseSpecies(promise) {
    // Setting own constructor to undefined makes SpeciesConstructor return the
    // intrinsic %Promise% directly without reading Promise.prototype.constructor.
    defineHiddenWritableProperty(promise, "constructor", undefined);
    return promise;
  }

  function createNullObject() {
    return ObjectCreate(null);
  }

  function emitError(args) {
    try {
      ReflectApply(emitConsoleError, undefined, args);
    } catch (_ignored) {}
  }

  function reportError(error) {
    emitError([error]);
  }

  function reportUnhandledRejection(reason) {
    emitError(["Uncaught (in promise):", reason]);
  }

  function collectExtraArgs(args) {
    var extraArgs = [];
    for (var i = 2; i < args.length; i++) {
      pushArrayItem(extraArgs, args[i]);
    }
    return extraArgs;
  }

  function scheduleTimer(callback, delay, isInterval, extraArgs, apiName) {
    if (typeof callback !== "function") {
      throw new NativeTypeError(apiName + " requires a function callback.");
    }
    var rawDelay = NumberConstructor(delay);
    var normalizedDelay =
      NumberIsFinite(rawDelay) && rawDelay > 0 ? rawDelay : 0;
    var scheduledCallback =
      extraArgs.length === 0
        ? callback
        : function() {
            return ReflectApply(callback, globalThis, extraArgs);
          };
    var timerId = scheduleTimerBridge(
      scheduledCallback,
      normalizedDelay,
      isInterval
    );
    if (timerId === -1) {
      throw new NativeRangeError(
        "You reached the timer limit (" + MAX_TIMERS + ")."
      );
    }
    return timerId;
  }

  function clearTimer(id) {
    var numericId = NumberConstructor(id);
    if (!NumberIsFinite(numericId)) {
      return;
    }
    var normalizedId = MathTrunc(numericId);
    if (normalizedId <= 0) {
      return;
    }
    clearTimerBridge(normalizedId);
  }

  globalThis.setTimeout = function setTimeout(callback, delay) {
    return scheduleTimer(
      callback,
      delay,
      false,
      collectExtraArgs(arguments),
      "setTimeout"
    );
  };

  globalThis.setInterval = function setInterval(callback, delay) {
    return scheduleTimer(
      callback,
      delay,
      true,
      collectExtraArgs(arguments),
      "setInterval"
    );
  };

  globalThis.clearTimeout = function clearTimeout(id) {
    clearTimer(id);
  };

  globalThis.clearInterval = function clearInterval(id) {
    clearTimer(id);
  };

  var resolvedMicrotask = bypassPromiseSpecies(
    ReflectApply(nativeResolve, NativePromise, [undefined])
  );

  globalThis.queueMicrotask = function queueMicrotask(callback) {
    if (typeof callback !== "function") {
      throw new NativeTypeError("queueMicrotask requires a function callback.");
    }
    ReflectApply(nativeThen, resolvedMicrotask, [
      function() {
        try {
          ReflectApply(callback, undefined, []);
        } catch (error) {
          reportError(error);
        }
      },
    ]);
  };

  ${FETCH_APIS_PRELUDE_BODY}

  ${buildUtilityApisPreludeBody()}

  return {
    createNullObject: createNullObject,
    reportError: reportError,
    reportUnhandledRejection: reportUnhandledRejection,
  };
})();
`;
}
