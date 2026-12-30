import { cleanup, fireEvent, render, waitFor } from "@solidjs/testing-library";
import { createSignal } from "solid-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LoadFileModal } from "./LoadFileModal.tsx";

const mockLoadFile = vi.fn();
const mockResetProjectState = vi.fn();
const mockCloseOverlay = vi.fn();
const mockOpenOverlay = vi.fn();
const [mockIsOpen, setMockIsOpen] = createSignal(false);
const mockReadFileFromFile = vi.fn();
const mockBufferContent = vi.fn(() => "");

const EXTENSION_MAP: Record<
  string,
  { engineId: string; language: string } | null
> = {
  ".js": { engineId: "quickjs", language: "javascript" },
  ".py": { engineId: "micropython", language: "python" },
  ".txt": null,
};

const OVERWRITE_RE = /overwrite/iu;
const UNSUPPORTED_RE = /unsupported file type/iu;

let mockSupportedExtensions: readonly string[] = [".js", ".py"];

vi.mock("../../core/context", () => ({
  useEditor: () => ({
    commands: {
      loadFile: mockLoadFile,
      resetProjectState: mockResetProjectState,
    },
    engineRegistry: {
      resolveByExtension: (ext: string) => EXTENSION_MAP[ext] ?? null,
      get supportedExtensions() {
        return mockSupportedExtensions;
      },
    },
    fileIo: {
      readFile: vi.fn(),
      readFileFromFile: mockReadFileFromFile,
      writeFile: vi.fn(),
    },
    overlays: {
      close: mockCloseOverlay,
      isOpen: (id: string) => id === "load-file" && mockIsOpen(),
      open: mockOpenOverlay,
    },
    session: { code: mockBufferContent },
  }),
}));

/**
 * Drops a file onto the FileDrop zone inside the modal. jsdom does not
 * carry `dataTransfer` reliably, so we synthesize a minimal shape that
 * the component reads.
 */
function dropFileOnZone(zone: HTMLElement, file: File): void {
  fireEvent.drop(zone, {
    dataTransfer: { files: [file], types: ["Files"] },
  });
}

describe("LoadFileModal", () => {
  beforeEach(() => {
    mockLoadFile.mockClear();
    mockResetProjectState.mockClear();
    mockCloseOverlay.mockClear();
    mockOpenOverlay.mockClear();
    setMockIsOpen(false);
    mockBufferContent.mockReturnValue("");
    mockReadFileFromFile.mockReset();
    mockSupportedExtensions = [".js", ".py"];
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it("Cancel button closes the modal without state changes", () => {
    setMockIsOpen(true);
    const { getByText } = render(() => <LoadFileModal />);
    fireEvent.click(getByText("Cancel"));
    expect(mockCloseOverlay).toHaveBeenCalledWith("load-file");
  });

  it("dropping a valid file with empty buffer loads immediately", async () => {
    setMockIsOpen(true);
    mockBufferContent.mockReturnValue("");
    mockReadFileFromFile.mockResolvedValue({
      content: "1",
      extension: ".js",
      name: "x.js",
    });

    const { getByTestId } = render(() => <LoadFileModal />);
    const file = new File(["1"], "x.js");
    dropFileOnZone(getByTestId("file-drop"), file);

    await waitFor(() => {
      expect(mockLoadFile).toHaveBeenCalledWith({
        content: "1",
        engineId: "quickjs",
        language: "javascript",
        name: "x.js",
      });
    });

    expect(mockReadFileFromFile).toHaveBeenCalledWith(file);
    expect(mockCloseOverlay).toHaveBeenCalledWith("load-file");
  });

  it("click-to-pick with a valid file through input triggers load", async () => {
    setMockIsOpen(true);
    mockBufferContent.mockReturnValue("");
    mockReadFileFromFile.mockResolvedValue({
      content: "2",
      extension: ".js",
      name: "picked.js",
    });

    const { container } = render(() => <LoadFileModal />);
    const input = container.querySelector(
      "input[type='file']"
    ) as HTMLInputElement;

    const file = new File(["2"], "picked.js");
    Object.defineProperty(input, "files", {
      value: [file],
      writable: false,
    });
    fireEvent.change(input);

    await waitFor(() => {
      expect(mockLoadFile).toHaveBeenCalledWith({
        content: "2",
        engineId: "quickjs",
        language: "javascript",
        name: "picked.js",
      });
    });

    expect(mockReadFileFromFile).toHaveBeenCalledWith(file);
    expect(mockCloseOverlay).toHaveBeenCalledWith("load-file");
  });

  it("dropping a valid file with non-empty buffer shows overwrite confirmation while keeping the same Cancel button", async () => {
    setMockIsOpen(true);
    mockBufferContent.mockReturnValue("existing");
    mockReadFileFromFile.mockResolvedValue({
      content: "1",
      extension: ".js",
      name: "x.js",
    });

    const { getAllByRole, getByRole, getByTestId, getByText } = render(() => (
      <LoadFileModal />
    ));
    const initialCancelButton = getByRole("button", { name: "Cancel" });
    dropFileOnZone(getByTestId("file-drop"), new File(["1"], "x.js"));

    await waitFor(() => {
      expect(getByText(OVERWRITE_RE)).toBeTruthy();
    });

    expect(getByRole("button", { name: "Overwrite" })).toBeTruthy();
    expect(getAllByRole("button", { name: "Cancel" })).toEqual([
      initialCancelButton,
    ]);
    // No direct load before confirmation.
    expect(mockLoadFile).not.toHaveBeenCalled();
  });

  it("when overwrite is confirmed, resets project and loads file", async () => {
    setMockIsOpen(true);
    mockBufferContent.mockReturnValue("existing");
    mockReadFileFromFile.mockResolvedValue({
      content: "1",
      extension: ".js",
      name: "x.js",
    });

    const { getByTestId, getByText } = render(() => <LoadFileModal />);
    dropFileOnZone(getByTestId("file-drop"), new File(["1"], "x.js"));

    await waitFor(() => {
      expect(getByText("Overwrite")).toBeTruthy();
    });

    fireEvent.click(getByText("Overwrite"));

    expect(mockResetProjectState).toHaveBeenCalled();
    expect(mockLoadFile).toHaveBeenCalledWith({
      content: "1",
      engineId: "quickjs",
      language: "javascript",
      name: "x.js",
    });
    expect(mockCloseOverlay).toHaveBeenCalledWith("load-file");
  });

  it("dropping a file with unsupported extension surfaces inline error", async () => {
    setMockIsOpen(true);
    mockReadFileFromFile.mockResolvedValue({
      content: "1",
      extension: ".txt",
      name: "x.txt",
    });

    const { getByTestId, getByRole } = render(() => <LoadFileModal />);
    dropFileOnZone(getByTestId("file-drop"), new File(["1"], "x.txt"));

    await waitFor(() => {
      expect(getByRole("alert").textContent).toMatch(UNSUPPORTED_RE);
    });
  });

  it("does not call loadFile for unsupported extension", async () => {
    setMockIsOpen(true);
    mockReadFileFromFile.mockResolvedValue({
      content: "1",
      extension: ".txt",
      name: "x.txt",
    });

    const { getByRole, getByTestId } = render(() => <LoadFileModal />);
    dropFileOnZone(getByTestId("file-drop"), new File(["1"], "x.txt"));

    await waitFor(() => {
      expect(getByRole("alert").textContent).toMatch(UNSUPPORTED_RE);
    });

    expect(mockLoadFile).not.toHaveBeenCalled();
  });

  it("removing selected file resets overwrite confirmation state", async () => {
    setMockIsOpen(true);
    mockBufferContent.mockReturnValue("existing");
    mockReadFileFromFile.mockResolvedValue({
      content: "1",
      extension: ".js",
      name: "x.js",
    });

    const { getByTestId, queryByText } = render(() => <LoadFileModal />);
    dropFileOnZone(getByTestId("file-drop"), new File(["1"], "x.js"));

    await waitFor(() => {
      expect(queryByText(OVERWRITE_RE)).toBeTruthy();
    });

    // Click the remove button
    fireEvent.click(getByTestId("file-drop-remove"));

    // Overwrite confirmation should be gone
    expect(queryByText(OVERWRITE_RE)).toBeNull();
  });

  it("closing via header close button resets confirmation state and closes overlay", async () => {
    setMockIsOpen(true);
    mockBufferContent.mockReturnValue("existing");
    mockReadFileFromFile.mockResolvedValue({
      content: "1",
      extension: ".js",
      name: "x.js",
    });

    const { getByRole, getByTestId, queryByText } = render(() => (
      <LoadFileModal />
    ));
    dropFileOnZone(getByTestId("file-drop"), new File(["1"], "x.js"));

    await waitFor(() => {
      expect(queryByText(OVERWRITE_RE)).toBeTruthy();
    });

    fireEvent.click(getByRole("button", { name: "Close load file dialog" }));
    expect(mockCloseOverlay).toHaveBeenCalledWith("load-file");
    expect(queryByText(OVERWRITE_RE)).toBeNull();
  });

  it("dynamically derives FileDrop accept and error message from engineRegistry.supportedExtensions", async () => {
    mockSupportedExtensions = [".lua", ".rb"];
    setMockIsOpen(true);
    mockReadFileFromFile.mockResolvedValue({
      content: "1",
      extension: ".txt",
      name: "x.txt",
    });

    const { container, getByRole, getByTestId } = render(() => (
      <LoadFileModal />
    ));
    const input = container.querySelector("input[type='file']");
    expect(input?.getAttribute("accept")).toBe(".lua,.rb");

    dropFileOnZone(getByTestId("file-drop"), new File(["1"], "x.txt"));
    await waitFor(() => {
      expect(getByRole("alert").textContent).toBe(
        "Unsupported file type. Please choose a .lua or .rb file."
      );
    });
  });
});
