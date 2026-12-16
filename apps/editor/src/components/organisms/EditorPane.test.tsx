import { cleanup, fireEvent, render } from "@solidjs/testing-library";
import { EditorView } from "codemirror";
import { createSignal, flush } from "solid-js";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { EditorPane } from "./EditorPane.tsx";

const updateBufferMock = vi.fn();
const setCursorPositionMock = vi.fn();
const flushUrlPersistenceMock = vi.fn();
const [mockIsTrustRequired, setMockIsTrustRequired] = createSignal(false);
const [mockResolvedTheme, setMockResolvedTheme] = createSignal<
  "light" | "dark"
>("light");

vi.mock("../../core/context", () => ({
  useEditor: () => ({
    commands: { updateBuffer: updateBufferMock },
    engine: { activeLanguage: () => "javascript" },
    session: {
      code: () => "",
      flushUrlPersistence: flushUrlPersistenceMock,
      isTrustRequired: () => mockIsTrustRequired(),
      setCursorPosition: setCursorPositionMock,
    },
    settings: {
      resolvedTheme: () => mockResolvedTheme(),
      settings: { isWordWrapEnabled: false, theme: "system" },
    },
  }),
}));

beforeAll(() => {
  if (typeof window !== "undefined" && typeof window.Range !== "undefined") {
    window.Range.prototype.getBoundingClientRect = () => ({
      bottom: 0,
      height: 0,
      left: 0,
      right: 0,
      toJSON: () => {
        /* mock */
      },
      top: 0,
      width: 0,
      x: 0,
      y: 0,
    });
    window.Range.prototype.getClientRects = () =>
      ({
        item: () => null,
        *[Symbol.iterator]() {
          /* mock */
        },
      }) as unknown as DOMRectList;
  }
});

describe("EditorPane", () => {
  beforeEach(() => {
    flushUrlPersistenceMock.mockClear();
    setMockIsTrustRequired(false);
    setMockResolvedTheme("light");
  });

  afterEach(() => {
    cleanup();
  });

  it("when rendered, displays the CodeField editor", () => {
    const { container } = render(() => <EditorPane />);
    expect(container.querySelector(".cm-editor")).not.toBeNull();
  });

  it("when custom class is provided, merges it", () => {
    const { container } = render(() => <EditorPane class="hidden" />);
    expect(container.firstElementChild?.className).toContain("hidden");
    expect(container.firstElementChild?.className).toContain("flex-1");
  });

  it("when trust is required, editor is read-only", () => {
    setMockIsTrustRequired(true);
    const { container } = render(() => <EditorPane />);
    const editor = container.querySelector(".cm-editor");
    expect(editor).not.toBeNull();
    // CodeMirror sets contenteditable="false" when read-only
    const content = editor?.querySelector(".cm-content");
    expect(content?.getAttribute("contenteditable")).toBe("false");
    setMockIsTrustRequired(false);
  });

  it("when trust is not required, editor is editable", () => {
    setMockIsTrustRequired(false);
    const { container } = render(() => <EditorPane />);
    const editor = container.querySelector(".cm-editor");
    expect(editor).not.toBeNull();
    const content = editor?.querySelector(".cm-content");
    expect(content?.getAttribute("contenteditable")).toBe("true");
  });

  it("updates CodeField dark theme when resolvedTheme changes", () => {
    const { container } = render(() => <EditorPane />);
    const cmElement = container.querySelector(".cm-editor");
    expect(cmElement).not.toBeNull();
    const view = EditorView.findFromDOM(cmElement as HTMLElement);
    expect(view).not.toBeNull();

    expect(view?.state.facet(EditorView.darkTheme)).toBe(false);

    setMockResolvedTheme("dark");
    flush();
    expect(view?.state.facet(EditorView.darkTheme)).toBe(true);

    setMockResolvedTheme("light");
    flush();
    expect(view?.state.facet(EditorView.darkTheme)).toBe(false);
  });

  it("flushes pending URL persistence when the editor loses focus", () => {
    const { container } = render(() => <EditorPane />);
    const content = container.querySelector(".cm-content") as HTMLElement;
    expect(content).not.toBeNull();

    fireEvent.blur(content);

    expect(flushUrlPersistenceMock).toHaveBeenCalledTimes(1);
  });
});
