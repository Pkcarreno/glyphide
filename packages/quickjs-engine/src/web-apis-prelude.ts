import { FETCH_APIS_PRELUDE_BODY } from "./fetch-apis-prelude.ts";
import { buildUtilityApisPreludeBody } from "./utility-apis-prelude.ts";

/**
 * Builds the guest JavaScript prelude that installs timers, microtasks,
 * HTTP/abort primitives, `fetch`, `URL`, `URLSearchParams`, `TextEncoder`,
 * `TextDecoder`, `atob`, `btoa`, `performance`, `crypto`, `structuredClone`,
 * and unhandled promise rejection tracking inside a QuickJS context.
 *
 * The adapter binds all `__glyphide_*__` Host Bridge functions on `globalThis`
 * before evaluating this source. The prelude captures and deletes every binding
 * before guest code runs. It returns internal hooks directly to the host
 * without adding private properties to `globalThis`.
 */
export function buildWebApisPreludeSource(
  maxTimers: number,
  contextTimeOrigin: number
): string {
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
  var NumberConstructor = Number;
  var NumberIsFinite = Number.isFinite;
  var MathTrunc = Math.trunc;
  var NativeTypeError = TypeError;
  var NativeRangeError = RangeError;
  var NativeWeakSet = WeakSet;
  var NativeMap = Map;
  var weakSetAdd = NativeWeakSet.prototype.add;
  var weakSetHas = NativeWeakSet.prototype.has;
  var mapSet = NativeMap.prototype.set;
  var mapDelete = NativeMap.prototype.delete;
  var mapClear = NativeMap.prototype.clear;
  var mapForEach = NativeMap.prototype.forEach;
  var ObjectSetPrototypeOf = Object.setPrototypeOf;
  var ObjectDefineProperty = Object.defineProperty;
  var SpeciesSymbol = Symbol.species;

  var NativePromise = globalThis.Promise;
  var nativeThen = NativePromise.prototype.then;
  var nativeResolve = NativePromise.resolve;
  var nativeReject = NativePromise.reject;
  var nativeAll = NativePromise.all;
  var nativeRace = NativePromise.race;
  var nativeAllSettled = NativePromise.allSettled;
  var nativeAny = NativePromise.any;
  var nativeWithResolvers = NativePromise.withResolvers;

  var observedPromises = new NativeWeakSet();
  var handledPromises = new NativeWeakSet();
  var unhandledRejections = new NativeMap();
  var isAttachingObserver = false;

  function markHandled(promise) {
    if (promise && typeof promise === "object") {
      ReflectApply(weakSetAdd, handledPromises, [promise]);
      ReflectApply(mapDelete, unhandledRejections, [promise]);
    }
  }

  function trackPromise(promise) {
    if (isAttachingObserver || !promise || typeof promise !== "object") {
      return promise;
    }
    if (ReflectApply(weakSetHas, observedPromises, [promise])) {
      return promise;
    }
    ReflectApply(weakSetAdd, observedPromises, [promise]);
    isAttachingObserver = true;
    try {
      ReflectApply(nativeThen, promise, [
        undefined,
        function(reason) {
          if (!ReflectApply(weakSetHas, handledPromises, [promise])) {
            ReflectApply(mapSet, unhandledRejections, [promise, reason]);
          }
        },
      ]);
    } finally {
      isAttachingObserver = false;
    }
    return promise;
  }

  NativePromise.prototype.then = function then(onFulfilled, onRejected) {
    var derived = ReflectApply(nativeThen, this, arguments);
    markHandled(this);
    return trackPromise(derived);
  };

  function TrackedPromise(executor) {
    if (!(this instanceof TrackedPromise)) {
      throw new NativeTypeError("Use new to call the Promise constructor.");
    }
    var target = new.target === TrackedPromise ? NativePromise : new.target;
    var instance = ReflectConstruct(NativePromise, [executor], target);
    return trackPromise(instance);
  }

  ObjectDefineProperty(TrackedPromise, "name", {
    configurable: true,
    enumerable: false,
    value: "Promise",
    writable: false,
  });
  ObjectSetPrototypeOf(TrackedPromise, NativePromise);
  ObjectDefineProperty(TrackedPromise, "prototype", {
    configurable: false,
    enumerable: false,
    value: NativePromise.prototype,
    writable: false,
  });
  // Pointing Promise.prototype.constructor at the wrapper makes sure QuickJS await
  // calls Promise.prototype.then so caught awaited rejections are marked handled.
  ObjectDefineProperty(NativePromise.prototype, "constructor", {
    configurable: true,
    enumerable: false,
    value: TrackedPromise,
    writable: true,
  });
  // Returning NativePromise during observer attachment prevents recursive
  // re-entry on user Promise subclasses with custom Symbol.species.
  ObjectDefineProperty(TrackedPromise, SpeciesSymbol, {
    configurable: true,
    get: function() {
      return isAttachingObserver || this === TrackedPromise ? NativePromise : this;
    },
  });

  function wrapStaticPromiseMethod(method) {
    return function() {
      var receiver = this === TrackedPromise ? NativePromise : this;
      return trackPromise(ReflectApply(method, receiver, arguments));
    };
  }

  TrackedPromise.resolve = wrapStaticPromiseMethod(nativeResolve);
  TrackedPromise.reject = wrapStaticPromiseMethod(nativeReject);
  TrackedPromise.all = wrapStaticPromiseMethod(nativeAll);
  TrackedPromise.race = wrapStaticPromiseMethod(nativeRace);
  if (typeof nativeAllSettled === "function") {
    TrackedPromise.allSettled = wrapStaticPromiseMethod(nativeAllSettled);
  }
  if (typeof nativeAny === "function") {
    TrackedPromise.any = wrapStaticPromiseMethod(nativeAny);
  }
  if (typeof nativeWithResolvers === "function") {
    TrackedPromise.withResolvers = function withResolvers() {
      var receiver = this === TrackedPromise ? NativePromise : this;
      var result = ReflectApply(nativeWithResolvers, receiver, arguments);
      trackPromise(result.promise);
      return result;
    };
  }

  globalThis.Promise = TrackedPromise;

  function emitError(args) {
    try {
      ReflectApply(emitConsoleError, undefined, args);
    } catch (_ignored) {}
  }

  function reportError(error) {
    emitError([error]);
  }

  function flushUnhandledRejections() {
    if (unhandledRejections.size === 0) {
      return;
    }
    var pending = [];
    ReflectApply(mapForEach, unhandledRejections, [
      function(reason) {
        pending[pending.length] = reason;
      },
    ]);
    ReflectApply(mapClear, unhandledRejections, []);
    for (var i = 0; i < pending.length; i++) {
      emitError(["Uncaught (in promise):", pending[i]]);
    }
  }

  function collectExtraArgs(args) {
    var extraArgs = [];
    for (var i = 2; i < args.length; i++) {
      extraArgs[extraArgs.length] = args[i];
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

  var resolvedMicrotask = ReflectApply(nativeResolve, NativePromise, [
    undefined,
  ]);

  globalThis.queueMicrotask = function queueMicrotask(callback) {
    if (typeof callback !== "function") {
      throw new NativeTypeError("queueMicrotask requires a function callback.");
    }
    isAttachingObserver = true;
    try {
      ReflectApply(nativeThen, resolvedMicrotask, [
        function() {
          try {
            var callbackResult = ReflectApply(callback, undefined, []);
            if (
              callbackResult &&
              typeof callbackResult === "object" &&
              callbackResult instanceof NativePromise
            ) {
              trackPromise(callbackResult);
            }
          } catch (error) {
            reportError(error);
          }
        },
      ]);
    } finally {
      isAttachingObserver = false;
    }
  };

  ${FETCH_APIS_PRELUDE_BODY}

  ${buildUtilityApisPreludeBody(contextTimeOrigin)}

  return {
    flushUnhandledRejections: flushUnhandledRejections,
    reportError: reportError,
    trackPromise: trackPromise,
  };
})();
`;
}
