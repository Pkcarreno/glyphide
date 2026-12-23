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

  var numberIsFinite = Number.isFinite;
  var numberIsNaN = Number.isNaN;

  function truncateString(value) {
    if (value.length <= MAX_STRING_LENGTH) return value;
    var end = MAX_STRING_LENGTH;
    var code = value.charCodeAt(end - 1);
    // Avoid leaving an unpaired high surrogate at the truncation boundary.
    if (code >= 0xD800 && code <= 0xDBFF) end -= 1;
    return value.slice(0, end) + STRING_TRUNCATION_SUFFIX;
  }

  function tokenize(value, seen, depth) {
    if (value === null) return { type: "null" };
    if (value === undefined) return { type: "undefined" };

    var t = typeof value;

    if (t === "string") return { type: "string", value: truncateString(value) };
    if (t === "number") {
      return {
        type: "number",
        value: numberIsFinite(value) ? value : String(value)
      };
    }
    if (t === "boolean") return { type: "boolean", value: value };
    if (t === "bigint") {
      var bigintText = String(value);
      if (bigintText.length > MAX_STRING_LENGTH) {
        return { type: "string", value: truncateString(bigintText) };
      }
      return { type: "bigint", value: bigintText };
    }
    if (t === "function") {
      var src = "";
      try { src = String(value); } catch(e) {}
      return {
        type: "function",
        name: truncateString(value.name || ""),
        source: truncateString(src)
      };
    }
    if (t === "symbol") {
      return { type: "symbol", description: truncateString(String(value)) };
    }

    if (seen.has(value)) return { type: "circular" };
    seen.add(value);

    var classTag = Object.prototype.toString.call(value);

    if (classTag === "[object Date]") {
      seen.delete(value);
      try {
        if (typeof value.getTime !== "function" || !numberIsNaN(value.getTime())) {
          return {
            type: "date",
            value: typeof value.toISOString === "function" ? value.toISOString() : String(value)
          };
        }
      } catch (error) {
        // Fall through to emit "Invalid Date" when Date getters throw.
      }
      return { type: "date", value: "Invalid Date" };
    }
    if (classTag === "[object RegExp]") {
      seen.delete(value);
      return { type: "regexp", source: truncateString(value.source), flags: value.flags };
    }
    if (
      classTag === "[object Error]" ||
      classTag === "[object DOMException]" ||
      value instanceof Error
    ) {
      seen.delete(value);
      return {
        type: "error",
        name: truncateString(String(value.name || "")),
        message: truncateString(String(value.message || "")),
        stack: typeof value.stack === "string" ? truncateString(value.stack) : value.stack
      };
    }
    if (classTag === "[object Promise]") {
      seen.delete(value);
      return { type: "promise" };
    }

    if (depth >= MAX_TOKENIZE_DEPTH) {
      seen.delete(value);
      return { type: "string", value: "[Truncated: max depth]" };
    }

    if (classTag === "[object Map]") {
      var entries = [];
      var mapIterator = value.entries();
      var mapStep;
      var mapCount = 0;
      while (!(mapStep = mapIterator.next()).done && mapCount < MAX_COLLECTION_ENTRIES) {
        entries.push([
          tokenize(mapStep.value[0], seen, depth + 1),
          tokenize(mapStep.value[1], seen, depth + 1)
        ]);
        mapCount++;
      }
      if (value.size > MAX_COLLECTION_ENTRIES) {
        entries.push([
          { type: "string", value: "[Truncated]" },
          { type: "string", value: "[Truncated: " + (value.size - MAX_COLLECTION_ENTRIES) + " more entries]" }
        ]);
      }
      seen.delete(value);
      return { type: "map", entries: entries, size: value.size };
    }
    if (classTag === "[object Set]") {
      var elements = [];
      var setIterator = value.values();
      var setStep;
      var setCount = 0;
      while (!(setStep = setIterator.next()).done && setCount < MAX_COLLECTION_ENTRIES) {
        elements.push(tokenize(setStep.value, seen, depth + 1));
        setCount++;
      }
      if (value.size > MAX_COLLECTION_ENTRIES) {
        elements.push({
          type: "string",
          value: "[Truncated: " + (value.size - MAX_COLLECTION_ENTRIES) + " more items]"
        });
      }
      seen.delete(value);
      return { type: "set", elements: elements, size: value.size };
    }

    if (Array.isArray(value)) {
      var arrayElements = [];
      var arrayLimit = value.length < MAX_COLLECTION_ENTRIES ? value.length : MAX_COLLECTION_ENTRIES;
      for (var i = 0; i < arrayLimit; i++) {
        arrayElements.push(tokenize(value[i], seen, depth + 1));
      }
      if (value.length > MAX_COLLECTION_ENTRIES) {
        arrayElements.push({
          type: "string",
          value: "[Truncated: " + (value.length - MAX_COLLECTION_ENTRIES) + " more items]"
        });
      }
      seen.delete(value);
      return { type: "array", elements: arrayElements, length: value.length };
    }

    // Use a null-prototype map so frozen Object.prototype properties cannot throw.
    var properties = Object.create(null);
    var keys = Object.keys(value);
    var keyLimit = keys.length < MAX_COLLECTION_ENTRIES ? keys.length : MAX_COLLECTION_ENTRIES;
    for (var k = 0; k < keyLimit; k++) {
      var key = keys[k];
      try {
        properties[key] = tokenize(value[key], seen, depth + 1);
      } catch (e) {
        properties[key] = { type: "string", value: "[Accessor Error]" };
      }
    }
    if (keys.length > MAX_COLLECTION_ENTRIES) {
      properties["[Truncated]"] = {
        type: "string",
        value: "[Truncated: " + (keys.length - MAX_COLLECTION_ENTRIES) + " more properties]"
      };
    }
    seen.delete(value);
    return { type: "object", properties: properties };
  }

  function applyFormatting(args) {
    if (args.length <= 1 || typeof args[0] !== "string" || args[0].indexOf("%") === -1) {
      return args;
    }

    var template = args[0];
    var substitutions = args.slice(1);
    var result = [];
    var subIndex = 0;
    var i = 0;
    var current = "";

    while (i < template.length) {
      if (template[i] === "%" && i + 1 < template.length && subIndex < substitutions.length) {
        var spec = template[i + 1];
        if (spec === "s") {
          current += String(substitutions[subIndex]);
          subIndex++;
          i += 2;
          continue;
        }
        if (spec === "d" || spec === "i") {
          current += String(parseInt(substitutions[subIndex], 10));
          subIndex++;
          i += 2;
          continue;
        }
        if (spec === "f") {
          current += String(parseFloat(substitutions[subIndex]));
          subIndex++;
          i += 2;
          continue;
        }
        if (spec === "o" || spec === "O") {
          if (current.length > 0) {
            result.push(current);
            current = "";
          }
          result.push(substitutions[subIndex]);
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
      result.push(current);
    }

    while (subIndex < substitutions.length) {
      result.push(substitutions[subIndex]);
      subIndex++;
    }

    return result;
  }

  function emitFormatted(method, formatted) {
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
            values.push(item);
          } else if (itemType === "string") {
            tags += "s";
            values.push(truncateString(item));
          } else if (itemType === "bigint") {
            var bigintText = String(item);
            if (bigintText.length > MAX_STRING_LENGTH) {
              tags += "s";
              values.push(truncateString(bigintText));
            } else {
              tags += "b";
              values.push(bigintText);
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
          default:
            emitPrimitives.apply(null, [method, tags].concat(values));
            return;
        }
      }
    }

    var tokens = [];
    var seen = new WeakSet();
    for (var j = 0; j < formatted.length; j++) {
      tokens.push(tokenize(formatted[j], seen, 0));
    }
    emitJson(method, JSON.stringify(tokens));
  }

  function emitArgs(method, args) {
    emitFormatted(method, applyFormatting(args));
  }

  function createLogger(method) {
    return function() {
      var args = [];
      for (var a = 0; a < arguments.length; a++) {
        args.push(arguments[a]);
      }
      emitArgs(method, args);
    };
  }

  var timers = new Map();
  var counters = new Map();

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
      label = label === undefined ? "default" : String(label);
      if (timers.has(label)) {
        emitArgs("warn", ["Timer '" + label + "' already exists"]);
        return;
      }
      timers.set(label, Date.now());
    },
    timeLog: function(label) {
      label = label === undefined ? "default" : String(label);
      if (!timers.has(label)) {
        emitArgs("warn", ["Timer '" + label + "' does not exist"]);
        return;
      }
      var duration = Date.now() - timers.get(label);
      var args = [label + ": " + duration + " ms"];
      for (var a = 1; a < arguments.length; a++) args.push(arguments[a]);
      emitArgs("timeLog", args);
    },
    timeEnd: function(label) {
      label = label === undefined ? "default" : String(label);
      if (!timers.has(label)) {
        emitArgs("warn", ["Timer '" + label + "' does not exist"]);
        return;
      }
      var duration = Date.now() - timers.get(label);
      timers.delete(label);
      emitArgs("timeEnd", [label + ": " + duration + " ms"]);
    },
    count: function(label) {
      label = label === undefined ? "default" : String(label);
      var current = (counters.get(label) || 0) + 1;
      counters.set(label, current);
      emitArgs("count", [label + ": " + current]);
    },
    countReset: function(label) {
      label = label === undefined ? "default" : String(label);
      if (!counters.has(label)) {
        emitArgs("warn", ["Count for '" + label + "' does not exist"]);
        return;
      }
      counters.delete(label);
    },
    assert: function(condition) {
      if (condition) return;
      var args = ["Assertion failed"];
      if (arguments.length > 1) {
        var first = arguments[1];
        if (typeof first !== "string") {
          for (var a = 1; a < arguments.length; a++) args.push(arguments[a]);
        } else {
          args[0] += ": " + first;
          for (var a = 2; a < arguments.length; a++) args.push(arguments[a]);
        }
      }
      emitArgs("assert", args);
    },
    trace: function() {
      var args = [];
      for (var a = 0; a < arguments.length; a++) args.push(arguments[a]);
      var err = new Error();
      if (args.length === 0) args.push("console.trace");

      var stack = err.stack || "";
      var lines = stack.split("\\n");
      if (lines.length > 0 && lines[0].indexOf("at trace") !== -1) {
        lines.shift();
      }
      stack = lines.join("\\n").trimEnd();

      console.groupCollapsed.apply(console, args);
      emitArgs("trace", [stack]);
      console.groupEnd();
    },
  };

  globalThis.console = console;
})();
`;
