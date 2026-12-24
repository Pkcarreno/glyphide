import type { Extension } from "@codemirror/state";
import { Compartment, EditorState } from "@codemirror/state";
import { basicSetup, EditorView } from "codemirror";
import type { Accessor, VoidProps } from "solid-js";
import {
  createEffect,
  createMemo,
  createSignal,
  merge,
  onCleanup,
  onSettled,
} from "solid-js";
import { createVirtualKeyboardOpen } from "../../../helpers/create-virtual-keyboard-open.ts";
import {
  createIsMobileViewport,
  readMobileDockClearancePx,
} from "../../../helpers/mobile-dock-clearance.ts";
import { loadLanguageExtension } from "./language.ts";
import { getEditorAppearance, glyphideSyntaxHighlight } from "./theme.ts";

export interface CodeFieldProps {
  /** Whether the dark theme should be enforced in CodeMirror internals */
  isDark?: boolean;
  /** Whether the editor is read-only (no edits allowed) */
  isReadOnly?: boolean;
  /** Whether lines should wrap when they exceed the editor width */
  isWordWrapEnabled?: boolean;
  /** Programming language for syntax highlighting */
  language?: "javascript" | "python" | "plaintext" | string;
  /** Callback fired when the editor loses focus */
  onBlur?: () => void;
  /** Callback fired when the cursor position changes */
  onCursorChange?: (
    line: number,
    column: number,
    selectionLength: number,
    selectionLines: number
  ) => void;
  /** Callback fired when the document changes */
  onValueChange?: (value: string) => void;
  /** Default or current value of the editor */
  value?: string;
}

function getWordWrapExtension(isWordWrapEnabled: boolean): Extension {
  return isWordWrapEnabled ? EditorView.lineWrapping : [];
}

function getReadOnlyExtension(isReadOnly: boolean): Extension {
  return isReadOnly
    ? [EditorState.readOnly.of(true), EditorView.editable.of(false)]
    : [];
}

function createCompartmentEffect(
  view: Accessor<EditorView | undefined>,
  compartment: Compartment,
  getExtension: () => Extension
): void {
  createEffect(
    () => ({ currentView: view(), extension: getExtension() }),
    ({ currentView, extension }) => {
      if (currentView) {
        currentView.dispatch({
          effects: compartment.reconfigure(extension),
        });
      }
    }
  );
}

/**
 * CodeField Component
 *
 * An atomic code editor input powered by CodeMirror.
 * It behaves like a standard controlled or uncontrolled input field.
 */
export function CodeField(rawProps: VoidProps<CodeFieldProps>) {
  const props = merge(
    {
      isDark: false,
      isReadOnly: false,
      isWordWrapEnabled: false,
    },
    rawProps
  );
  let containerRef: HTMLDivElement | undefined;
  const [view, setView] = createSignal<EditorView>();
  let isProgrammaticSync = false;
  let lastSyncedValue: string | undefined;

  const languageCompartment = new Compartment();
  const appearanceCompartment = new Compartment();
  const wordWrapCompartment = new Compartment();
  const readOnlyCompartment = new Compartment();
  const isMobileViewport = createIsMobileViewport();
  const isVirtualKeyboardOpen = createVirtualKeyboardOpen();

  onSettled(() => {
    const updateListener = EditorView.updateListener.of((update) => {
      if (update.docChanged && !isProgrammaticSync) {
        if (props.onValueChange) {
          const nextValue = update.state.doc.toString();
          lastSyncedValue = nextValue;
          props.onValueChange(nextValue);
        } else {
          lastSyncedValue = undefined;
        }
      }
      if ((update.docChanged || update.selectionSet) && props.onCursorChange) {
        const { main } = update.state.selection;
        const line = update.state.doc.lineAt(main.head);
        const column = main.head - line.from + 1;
        const selectionLength = Math.abs(main.to - main.from);
        const selectionLines = main.empty
          ? 1
          : update.state.doc.lineAt(main.to).number -
            update.state.doc.lineAt(main.from).number +
            1;
        props.onCursorChange(
          line.number,
          column,
          selectionLength,
          selectionLines
        );
      }
    });

    const blurHandler = EditorView.domEventHandlers({
      blur: () => {
        props.onBlur?.();
      },
    });

    const scrollMargins = EditorView.scrollMargins.of((currentView) => {
      if (!isMobileViewport() || isVirtualKeyboardOpen()) {
        return { bottom: 0 };
      }
      return { bottom: readMobileDockClearancePx(currentView.contentDOM) };
    });

    const initialValue = props.value ?? "";
    const state = EditorState.create({
      doc: initialValue,
      extensions: [
        basicSetup,
        updateListener,
        blurHandler,
        scrollMargins,
        glyphideSyntaxHighlight,
        appearanceCompartment.of(getEditorAppearance(props.isDark)),
        languageCompartment.of([]),
        wordWrapCompartment.of(getWordWrapExtension(props.isWordWrapEnabled)),
        readOnlyCompartment.of(getReadOnlyExtension(props.isReadOnly)),
      ],
    });

    const editorView = new EditorView({ parent: containerRef, state });
    lastSyncedValue = initialValue;
    setView(editorView);

    const { scrollDOM } = editorView;
    let savedScrollTop = 0;
    let savedScrollLeft = 0;
    let wasHidden = false;

    const handleScroll = () => {
      if (scrollDOM.clientHeight > 0) {
        savedScrollTop = scrollDOM.scrollTop;
        savedScrollLeft = scrollDOM.scrollLeft;
      }
    };

    scrollDOM.addEventListener("scroll", handleScroll, { passive: true });

    // Recalculate CodeMirror layout and restore scroll offsets after display: none switches.
    let resizeObserver: ResizeObserver | undefined;
    if (containerRef && typeof ResizeObserver === "function") {
      const observedContainer = containerRef;
      resizeObserver = new ResizeObserver(() => {
        if (observedContainer.clientHeight === 0) {
          wasHidden = true;
          return;
        }
        if (wasHidden) {
          wasHidden = false;
          editorView.requestMeasure();
          if (savedScrollTop !== 0) {
            scrollDOM.scrollTop = savedScrollTop;
          }
          if (savedScrollLeft !== 0) {
            scrollDOM.scrollLeft = savedScrollLeft;
          }
        }
      });
      resizeObserver.observe(observedContainer);
    }

    return () => {
      scrollDOM.removeEventListener("scroll", handleScroll);
      resizeObserver?.disconnect();
      editorView.destroy();
      lastSyncedValue = undefined;
      setView(undefined);
    };
  });

  const languageExtension = createMemo(async (): Promise<Extension> => {
    const { language } = props;
    let isCancelled = false;
    onCleanup(() => {
      isCancelled = true;
    });

    try {
      const extension = await loadLanguageExtension(language);
      return isCancelled ? [] : extension;
    } catch (error) {
      if (!isCancelled) {
        console.error(`Error loading language engine for ${language}:`, error);
      }
      return [];
    }
  });

  createCompartmentEffect(view, appearanceCompartment, () =>
    getEditorAppearance(props.isDark)
  );
  createCompartmentEffect(view, wordWrapCompartment, () =>
    getWordWrapExtension(props.isWordWrapEnabled)
  );
  createCompartmentEffect(view, readOnlyCompartment, () =>
    getReadOnlyExtension(props.isReadOnly)
  );
  createCompartmentEffect(view, languageCompartment, languageExtension);

  createEffect(
    () => ({
      currentView: view(),
      isMobile: isMobileViewport(),
      isKeyboardOpen: isVirtualKeyboardOpen(),
    }),
    ({ currentView }) => {
      currentView?.requestMeasure();
    }
  );

  createEffect(
    () => ({ currentView: view(), value: props.value }),
    ({ currentView, value }) => {
      if (!currentView || value === undefined || value === lastSyncedValue) {
        return;
      }
      const currentValue = currentView.state.doc.toString();
      if (value === currentValue) {
        lastSyncedValue = value;
        return;
      }
      isProgrammaticSync = true;
      try {
        currentView.dispatch({
          changes: {
            from: 0,
            insert: value,
            to: currentValue.length,
          },
        });
        lastSyncedValue = value;
      } finally {
        isProgrammaticSync = false;
      }
    }
  );

  return (
    <div
      class="bg-editor-bg min-h-dvh w-full md:h-full md:min-h-[300px] md:overflow-hidden"
      ref={(el) => {
        containerRef = el;
      }}
    />
  );
}
