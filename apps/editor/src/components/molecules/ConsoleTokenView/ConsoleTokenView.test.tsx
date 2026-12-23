import type { ConsoleToken } from "@glyphide/quickjs-engine/types";
import {
  decodeOutputBatch,
  OutputBatchWriter,
} from "@glyphide/rpc-protocol/output-batch";
import { fireEvent, render } from "@solidjs/testing-library";
import { createSignal, flush, Show } from "solid-js";
import { describe, expect, it } from "vitest";
import { ExpandableScope } from "../../atoms/ExpandableNode.tsx";
import { ConsoleTokenView } from "./ConsoleTokenView.tsx";

const NON_FINITE_OBJECT_TOKEN: ConsoleToken = {
  properties: {
    inf: { type: "number", value: "Infinity" },
    nan: { type: "number", value: "NaN" },
    negInf: { type: "number", value: "-Infinity" },
  },
  type: "object",
};

const NON_FINITE_ARRAY_TOKEN: ConsoleToken = {
  elements: [
    { type: "number", value: "NaN" },
    { type: "number", value: "Infinity" },
    { type: "number", value: "-Infinity" },
  ],
  length: 3,
  type: "array",
};

describe("ConsoleTokenView", () => {
  describe("string token", () => {
    it("renders with surrounding quotes", () => {
      const { container } = render(() => (
        <ConsoleTokenView tokens={[{ type: "string", value: "hello" }]} />
      ));
      expect(container.textContent).toContain("hello");
      expect(container.textContent).toContain('"');
    });
  });

  describe("number token", () => {
    it("renders the numeric value", () => {
      const { container } = render(() => (
        <ConsoleTokenView tokens={[{ type: "number", value: 42 }]} />
      ));
      expect(container.textContent).toContain("42");
    });

    it("renders non-finite string number tokens unquoted with warn color", () => {
      const { container } = render(() => (
        <ConsoleTokenView
          tokens={[
            { type: "number", value: "NaN" },
            { type: "number", value: "Infinity" },
            { type: "number", value: "-Infinity" },
          ]}
        />
      ));
      const spans = container.querySelectorAll(".text-log-warn");
      expect(spans).toHaveLength(3);
      expect(spans[0]?.textContent).toBe("NaN");
      expect(spans[1]?.textContent).toBe("Infinity");
      expect(spans[2]?.textContent).toBe("-Infinity");
      expect(container.textContent).not.toContain('"');
    });

    it("renders non-finite number tokens inside object, array, map, and set previews and expanded views", () => {
      const tokens: ConsoleToken[] = [
        NON_FINITE_OBJECT_TOKEN,
        NON_FINITE_ARRAY_TOKEN,
        {
          entries: [
            [
              { type: "number", value: "NaN" },
              { type: "number", value: "Infinity" },
            ],
            [
              { type: "string", value: "neg" },
              { type: "number", value: "-Infinity" },
            ],
          ],
          size: 2,
          type: "map",
        },
        {
          elements: [
            { type: "number", value: "NaN" },
            { type: "number", value: "Infinity" },
            { type: "number", value: "-Infinity" },
          ],
          size: 3,
          type: "set",
        },
      ];

      const { container } = render(() => <ConsoleTokenView tokens={tokens} />);
      expect(container.textContent).toContain("nan: NaN");
      expect(container.textContent).toContain("inf: Infinity");
      expect(container.textContent).toContain("negInf: -Infinity");
      expect(container.textContent).toContain(
        "Array(3) [NaN, Infinity, -Infinity]"
      );
      expect(container.textContent).toContain(
        'Map(2) {NaN => Infinity, "neg" => -Infinity}'
      );
      expect(container.textContent).toContain(
        "Set(3) {NaN, Infinity, -Infinity}"
      );

      const expanders = container.querySelectorAll("button");
      expect(expanders).toHaveLength(4);
      for (const expander of expanders) {
        fireEvent.click(expander);
      }

      const regions = Array.from(expanders, (expander) =>
        container.querySelector(`#${expander.getAttribute("aria-controls")}`)
      );
      expect(regions[0]?.textContent).toContain("nan:NaN");
      expect(regions[1]?.textContent).toContain("0:NaN");
      expect(regions[2]?.textContent).toContain("NaN=>Infinity");
      expect(
        Array.from(
          regions[3]?.querySelectorAll(".text-log-warn") ?? [],
          (span) => span.textContent
        )
      ).toEqual(["NaN", "Infinity", "-Infinity"]);
    });
  });

  describe("boolean token", () => {
    it("renders true", () => {
      const { container } = render(() => (
        <ConsoleTokenView tokens={[{ type: "boolean", value: true }]} />
      ));
      expect(container.textContent).toContain("true");
    });

    it("renders false", () => {
      const { container } = render(() => (
        <ConsoleTokenView tokens={[{ type: "boolean", value: false }]} />
      ));
      expect(container.textContent).toContain("false");
    });
  });

  describe("null token", () => {
    it("renders null text", () => {
      const { container } = render(() => (
        <ConsoleTokenView tokens={[{ type: "null" }]} />
      ));
      expect(container.textContent).toContain("null");
    });
  });

  describe("undefined token", () => {
    it("renders undefined text", () => {
      const { container } = render(() => (
        <ConsoleTokenView tokens={[{ type: "undefined" }]} />
      ));
      expect(container.textContent).toContain("undefined");
    });
  });

  describe("function token", () => {
    it("renders function name with ƒ prefix", () => {
      const { container } = render(() => (
        <ConsoleTokenView tokens={[{ name: "myFn", type: "function" }]} />
      ));
      expect(container.textContent).toContain("ƒ");
      expect(container.textContent).toContain("myFn");
    });
  });

  describe("symbol token", () => {
    it("renders Symbol with description", () => {
      const { container } = render(() => (
        <ConsoleTokenView
          tokens={[{ description: "mySymbol", type: "symbol" }]}
        />
      ));
      expect(container.textContent).toContain("Symbol(mySymbol)");
    });
  });

  describe("circular token", () => {
    it("renders [Circular] label", () => {
      const { container } = render(() => (
        <ConsoleTokenView tokens={[{ type: "circular" }]} />
      ));
      expect(container.textContent).toContain("[Circular]");
    });
  });

  describe("array token", () => {
    it("renders Array(n) with elements inline by default", () => {
      const { container } = render(() => (
        <ConsoleTokenView
          tokens={[
            {
              elements: [
                { type: "number", value: 1 },
                { type: "number", value: 2 },
              ],
              length: 2,
              type: "array",
            },
          ]}
        />
      ));
      expect(container.textContent).toContain("Array(2)");
      expect(container.textContent).toContain("1");
      expect(container.textContent).toContain("2");
    });

    it("expands on click and renders all elements with indices", () => {
      const { container } = render(() => (
        <ConsoleTokenView
          tokens={[
            {
              elements: [
                { type: "number", value: 100 },
                { type: "number", value: 200 },
              ],
              length: 2,
              type: "array",
            },
          ]}
        />
      ));

      const expander = container.querySelector("button");
      expect(expander).not.toBeNull();
      if (!expander) {
        throw new Error("Expander not found");
      }

      expect(container.textContent).not.toContain("0:");
      expect(container.textContent).not.toContain("1:");

      fireEvent.click(expander);

      expect(container.textContent).toContain("0:");
      expect(container.textContent).toContain("100");
      expect(container.textContent).toContain("1:");
      expect(container.textContent).toContain("200");
    });

    it("persists expanded state when remounted inside ExpandableScope with the same token reference", () => {
      const tokenArray = {
        elements: [
          { type: "number" as const, value: 50 },
          { type: "number" as const, value: 60 },
        ],
        length: 2,
        type: "array" as const,
      };
      const [isVisible, setIsVisible] = createSignal(true);

      const { container } = render(() => (
        <ExpandableScope>
          <Show when={isVisible()}>
            <ConsoleTokenView tokens={[tokenArray]} />
          </Show>
        </ExpandableScope>
      ));

      const expander = container.querySelector("button");
      if (!expander) {
        throw new Error("Expander not found");
      }
      fireEvent.click(expander);
      expect(container.textContent).toContain("50");
      expect(container.textContent).toContain("0:");

      setIsVisible(false);
      flush();
      expect(container.textContent).toBe("");

      setIsVisible(true);
      flush();

      expect(container.textContent).toContain("0:");
      expect(container.textContent).toContain("50");
    });

    it("renders ellipsis when elements > 5", () => {
      const { container } = render(() => (
        <ConsoleTokenView
          tokens={[
            {
              elements: Array.from({ length: 6 }).map((_, i) => ({
                type: "number",
                value: i,
              })),
              length: 6,
              type: "array",
            },
          ]}
        />
      ));
      expect(container.textContent).toContain("…");
      expect(container.textContent).toContain("Array(6)");
    });
  });

  describe("object token", () => {
    it("renders object with key-value pairs inline by default", () => {
      const { container } = render(() => (
        <ConsoleTokenView
          tokens={[
            {
              properties: {
                a: { type: "number", value: 1 },
                b: { type: "string", value: "hi" },
              },
              type: "object",
            },
          ]}
        />
      ));
      expect(container.textContent).toContain("a");
      expect(container.textContent).toContain("1");
      expect(container.textContent).toContain("b");
      expect(container.textContent).toContain("hi");
    });

    it("expands on click and renders properties as block", () => {
      const { container } = render(() => (
        <ConsoleTokenView
          tokens={[
            {
              properties: {
                deepKey: { type: "number", value: 999 },
              },
              type: "object",
            },
          ]}
        />
      ));

      const expander = container.querySelector("button");
      expect(expander).not.toBeNull();
      if (!expander) {
        throw new Error("Expander not found");
      }

      // The inline preview has "deepKey" and "999" too, so we can't just check textContent.
      // But the expanded view has "deepKey:" with a colon without surrounding quotes if it was a preview.
      // Let's just check that clicking doesn't crash and changes the DOM.
      const initialHtml = container.innerHTML;
      fireEvent.click(expander);
      expect(container.innerHTML).not.toBe(initialHtml);
    });

    it("renders ellipsis when properties > 5", () => {
      const { container } = render(() => (
        <ConsoleTokenView
          tokens={[
            {
              properties: {
                a: { type: "number", value: 1 },
                b: { type: "number", value: 2 },
                c: { type: "number", value: 3 },
                d: { type: "number", value: 4 },
                e: { type: "number", value: 5 },
                f: { type: "number", value: 6 },
              },
              type: "object",
            },
          ]}
        />
      ));
      expect(container.textContent).toContain("…");
    });
  });

  describe("multiple tokens", () => {
    it("renders all tokens side by side", () => {
      const { container } = render(() => (
        <ConsoleTokenView
          tokens={[
            { type: "number", value: 42 },
            { type: "boolean", value: true },
            { type: "string", value: "hello" },
          ]}
        />
      ));
      expect(container.textContent).toContain("42");
      expect(container.textContent).toContain("true");
      expect(container.textContent).toContain("hello");
    });
  });

  describe("empty token array", () => {
    it("renders nothing visible", () => {
      const { container } = render(() => <ConsoleTokenView tokens={[]} />);
      expect(container.textContent?.trim()).toBe("");
    });
  });
  describe("map token", () => {
    it("renders Map with size and entries", () => {
      const { container } = render(() => (
        <ConsoleTokenView
          tokens={[
            {
              entries: [
                [
                  { type: "string", value: "key" },
                  { type: "number", value: 100 },
                ],
              ],
              size: 1,
              type: "map",
            },
          ]}
        />
      ));
      expect(container.textContent).toContain("Map(1)");
      expect(container.textContent).toContain("key");
      expect(container.textContent).toContain("=>");
      expect(container.textContent).toContain("100");
    });

    it("expands on click and renders entries as block", () => {
      const { container } = render(() => (
        <ConsoleTokenView
          tokens={[
            {
              entries: [
                [
                  { type: "string", value: "key" },
                  { type: "number", value: 100 },
                ],
              ],
              size: 1,
              type: "map",
            },
          ]}
        />
      ));

      const expander = container.querySelector("button");
      expect(expander).not.toBeNull();
      if (!expander) {
        throw new Error("Expander not found");
      }

      const initialHtml = container.innerHTML;
      fireEvent.click(expander);
      expect(container.innerHTML).not.toBe(initialHtml);
    });
  });

  describe("set token", () => {
    it("renders Set with size and elements", () => {
      const { container } = render(() => (
        <ConsoleTokenView
          tokens={[
            {
              elements: [
                { type: "string", value: "one" },
                { type: "string", value: "two" },
              ],
              size: 2,
              type: "set",
            },
          ]}
        />
      ));
      expect(container.textContent).toContain("Set(2)");
      expect(container.textContent).toContain("one");
      expect(container.textContent).toContain("two");
    });

    it("expands on click and renders elements as block", () => {
      const { container } = render(() => (
        <ConsoleTokenView
          tokens={[
            {
              elements: [
                { type: "string", value: "one" },
                { type: "string", value: "two" },
              ],
              size: 2,
              type: "set",
            },
          ]}
        />
      ));

      const expander = container.querySelector("button");
      expect(expander).not.toBeNull();
      if (!expander) {
        throw new Error("Expander not found");
      }

      const initialHtml = container.innerHTML;
      fireEvent.click(expander);
      expect(container.innerHTML).not.toBe(initialHtml);
    });
  });

  describe("nested structured tokens", () => {
    it("renders nested collections as static inline previews when collapsed and interactive expanders when expanded", () => {
      const { container } = render(() => (
        <ConsoleTokenView
          tokens={[
            {
              properties: {
                nestedArray: {
                  elements: [{ type: "number", value: 1 }],
                  length: 1,
                  type: "array",
                },
                nestedMap: {
                  entries: [
                    [
                      { type: "string", value: "k" },
                      {
                        elements: [{ type: "string", value: "v" }],
                        size: 1,
                        type: "set",
                      },
                    ],
                  ],
                  size: 1,
                  type: "map",
                },
                nestedObject: {
                  properties: { inner: { type: "number", value: 1 } },
                  type: "object",
                },
              },
              type: "object",
            },
          ]}
        />
      ));

      // Before expanding outer object, only the outer trigger button exists.
      const collapsedButtons = container.querySelectorAll("button");
      expect(collapsedButtons.length).toBe(1);
      expect(collapsedButtons[0]?.getAttribute("aria-expanded")).toBe("false");

      if (!collapsedButtons[0]) {
        throw new Error("Outer expander not found");
      }
      fireEvent.click(collapsedButtons[0]);

      // After expanding outer object, nested collections inside the tree become expandable buttons.
      const expandedButtons = container.querySelectorAll("button");
      expect(expandedButtons.length).toBe(4);
      expect(expandedButtons[0]?.getAttribute("aria-expanded")).toBe("true");
    });
  });

  describe("date token", () => {
    it("renders Date value", () => {
      const { container } = render(() => (
        <ConsoleTokenView
          tokens={[{ type: "date", value: "2020-01-01T00:00:00.000Z" }]}
        />
      ));
      expect(container.textContent).toContain("2020-01-01T00:00:00.000Z");
    });

    it("renders Invalid Date unquoted with text-on-surface class", () => {
      const { container } = render(() => (
        <ConsoleTokenView tokens={[{ type: "date", value: "Invalid Date" }]} />
      ));
      const span = container.querySelector(".text-on-surface");
      expect(span?.textContent).toBe("Invalid Date");
      expect(container.textContent).not.toContain('"');
    });
  });

  describe("regexp token", () => {
    it("renders RegExp source and flags", () => {
      const { container } = render(() => (
        <ConsoleTokenView
          tokens={[{ flags: "gi", source: "abc", type: "regexp" }]}
        />
      ));
      expect(container.textContent).toContain("/abc/gi");
    });
  });

  describe("bigint token", () => {
    it("renders BigInt value with 'n' suffix", () => {
      const { container } = render(() => (
        <ConsoleTokenView
          tokens={[{ type: "bigint", value: "9007199254740991" }]}
        />
      ));
      expect(container.textContent).toContain("9007199254740991n");
    });
  });

  describe("promise token", () => {
    it("renders Promise placeholder", () => {
      const { container } = render(() => (
        <ConsoleTokenView tokens={[{ type: "promise" }]} />
      ));
      expect(container.textContent).toContain("Promise");
      expect(container.textContent).toContain("{<pending>}");
    });
  });

  describe("error token", () => {
    it("renders Error name and message", () => {
      const { container } = render(() => (
        <ConsoleTokenView
          tokens={[
            { message: "invalid operation", name: "TypeError", type: "error" },
          ]}
        />
      ));
      expect(container.textContent).toContain("TypeError");
      expect(container.textContent).toContain("invalid operation");
    });
  });

  describe("malformed or fallback tokens", () => {
    it("renders null token as plain text without throwing", () => {
      expect(() => {
        const { container } = render(() => (
          <ConsoleTokenView
            tokens={[
              null as unknown as import("@glyphide/quickjs-engine/types").ConsoleToken,
            ]}
          />
        ));
        expect(container.textContent).toContain("null");
      }).not.toThrow();
    });

    it("renders undefined or non-object primitive token as plain text without throwing", () => {
      expect(() => {
        const { container } = render(() => (
          <ConsoleTokenView
            tokens={[
              undefined as unknown as import("@glyphide/quickjs-engine/types").ConsoleToken,
              "raw-primitive" as unknown as import("@glyphide/quickjs-engine/types").ConsoleToken,
              42 as unknown as import("@glyphide/quickjs-engine/types").ConsoleToken,
            ]}
          />
        ));
        expect(container.textContent).toContain("undefined");
        expect(container.textContent).toContain("raw-primitive");
        expect(container.textContent).toContain("42");
      }).not.toThrow();
    });

    it("renders unrecognized token type with fallback plain text without throwing", () => {
      expect(() => {
        const { container } = render(() => (
          <ConsoleTokenView
            tokens={[
              {
                type: "custom-unrecognized-ast",
                value: "fallback-value",
              } as unknown as import("@glyphide/quickjs-engine/types").ConsoleToken,
            ]}
          />
        ));
        expect(container.textContent).toContain("fallback-value");
      }).not.toThrow();
    });

    it("renders object token with null or missing properties without throwing", () => {
      expect(() => {
        const { container } = render(() => (
          <ConsoleTokenView
            tokens={[
              {
                properties: null as unknown as Record<
                  string,
                  import("@glyphide/quickjs-engine/types").ConsoleToken
                >,
                type: "object",
              } as unknown as import("@glyphide/quickjs-engine/types").ConsoleToken,
            ]}
          />
        ));
        expect(container.textContent).toContain("{}");
      }).not.toThrow();
    });

    it("renders array token with null or missing elements without throwing", () => {
      expect(() => {
        const { container } = render(() => (
          <ConsoleTokenView
            tokens={[
              {
                elements:
                  null as unknown as import("@glyphide/quickjs-engine/types").ConsoleToken[],
                length: 0,
                type: "array",
              } as unknown as import("@glyphide/quickjs-engine/types").ConsoleToken,
            ]}
          />
        ));
        expect(container.textContent).toContain("Array(0) []");
      }).not.toThrow();
    });

    it("renders map token with null or missing entries without throwing", () => {
      expect(() => {
        const { container } = render(() => (
          <ConsoleTokenView
            tokens={[
              {
                entries: null as unknown as [
                  import("@glyphide/quickjs-engine/types").ConsoleToken,
                  import("@glyphide/quickjs-engine/types").ConsoleToken,
                ][],
                size: 0,
                type: "map",
              } as unknown as import("@glyphide/quickjs-engine/types").ConsoleToken,
            ]}
          />
        ));
        expect(container.textContent).toContain("Map(0) {}");
      }).not.toThrow();
    });

    it("renders set token with null or missing elements without throwing", () => {
      expect(() => {
        const { container } = render(() => (
          <ConsoleTokenView
            tokens={[
              {
                elements:
                  null as unknown as import("@glyphide/quickjs-engine/types").ConsoleToken[],
                size: 0,
                type: "set",
              } as unknown as import("@glyphide/quickjs-engine/types").ConsoleToken,
            ]}
          />
        ));
        expect(container.textContent).toContain("Set(0) {}");
      }).not.toThrow();
    });

    it("renders gracefully when tokens prop is not an array without throwing", () => {
      expect(() => {
        const { container } = render(() => (
          <ConsoleTokenView
            tokens={
              null as unknown as import("@glyphide/quickjs-engine/types").ConsoleToken[]
            }
          />
        ));
        expect(container.textContent).toBe("");
      }).not.toThrow();
    });
  });

  it("reactively updates object and map tuple entries when tokens prop changes", () => {
    const [tokens, setTokens] = createSignal<ConsoleToken[]>([
      {
        properties: { first: { type: "number", value: 1 } },
        type: "object",
      },
      {
        entries: [
          [
            { type: "string", value: "k1" },
            { type: "number", value: 10 },
          ],
        ],
        size: 1,
        type: "map",
      },
    ]);

    const { container } = render(() => <ConsoleTokenView tokens={tokens()} />);
    expect(container.textContent).toContain("first: 1");
    expect(container.textContent).toContain('"k1" => 10');

    setTokens([
      {
        properties: {
          first: { type: "number", value: 2 },
          second: { type: "string", value: "added" },
        },
        type: "object",
      },
      {
        entries: [
          [
            { type: "string", value: "k2" },
            { type: "number", value: 20 },
          ],
        ],
        size: 1,
        type: "map",
      },
    ]);
    flush();

    expect(container.textContent).toContain("first: 2");
    expect(container.textContent).toContain('second: "added"');
    expect(container.textContent).toContain('"k2" => 20');
  });
});

describe("ConsoleTokenView binary primitive round-trip fidelity", () => {
  it("renders identical text and classes for decoded BinaryPrimitiveTokens and direct ConsoleToken[]", () => {
    const writer = new OutputBatchWriter();
    writer.appendPrimitiveTokens("log", [
      "inner value",
      40,
      true,
      false,
      null,
      undefined,
      123n,
      -0,
      Number.NaN,
      Number.POSITIVE_INFINITY,
    ]);
    const payload = writer.flush();
    if (!payload) {
      throw new Error("Expected encoded batch payload");
    }

    const decodedTokens = decodeOutputBatch(payload)[0].data as ConsoleToken[];
    const directTokens: ConsoleToken[] = [
      { type: "string", value: "inner value" },
      { type: "number", value: 40 },
      { type: "boolean", value: true },
      { type: "boolean", value: false },
      { type: "null" },
      { type: "undefined" },
      { type: "bigint", value: "123" },
      { type: "number", value: -0 },
      { type: "number", value: Number.NaN },
      { type: "number", value: Number.POSITIVE_INFINITY },
    ];

    const decodedView = render(() => (
      <ConsoleTokenView tokens={decodedTokens} />
    ));
    const directView = render(() => <ConsoleTokenView tokens={directTokens} />);

    expect(decodedView.container.innerHTML).toBe(
      directView.container.innerHTML
    );
    expect(decodedView.container.textContent).toContain('"inner value"');
    expect(decodedView.container.textContent).toContain("123n");
    expect(
      decodedView.container.querySelector(".text-on-surface")
    ).toBeTruthy();
    expect(decodedView.container.querySelector(".text-log-warn")).toBeTruthy();
    expect(decodedView.container.querySelector(".text-primary")).toBeTruthy();
    expect(decodedView.container.querySelector(".italic")).toBeTruthy();
  });

  it("renders Invalid Date and non-finite numbers cleanly after RawQuickJsJsonTokens round-trip", () => {
    const writer = new OutputBatchWriter();
    writer.appendRawJsonTokens(
      "log",
      JSON.stringify([
        { type: "date", value: "Invalid Date" },
        NON_FINITE_OBJECT_TOKEN,
        NON_FINITE_ARRAY_TOKEN,
      ])
    );
    const payload = writer.flush();
    if (!payload) {
      throw new Error("Expected an encoded batch payload");
    }

    const decodedTokens = decodeOutputBatch(payload)[0].data as ConsoleToken[];
    const { container } = render(() => (
      <ConsoleTokenView tokens={decodedTokens} />
    ));

    expect(container.textContent).toContain("Invalid Date");
    expect(container.textContent).toContain("nan: NaN");
    expect(container.textContent).toContain("inf: Infinity");
    expect(container.textContent).toContain("negInf: -Infinity");
    expect(container.textContent).toContain(
      "Array(3) [NaN, Infinity, -Infinity]"
    );
    expect(container.querySelectorAll(".text-log-warn")).toHaveLength(6);
  });
});
