import { cleanup, fireEvent, render } from "@solidjs/testing-library";
import { createSignal } from "solid-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProjectRenameModal } from "./ProjectRenameModal.tsx";

const mockSetProjectName = vi.fn();
const mockOpen = vi.fn();
const mockClose = vi.fn();
const [mockIsOpen, setMockIsOpen] = createSignal(false);

vi.mock("../../core/context", () => ({
  useEditor: () => ({
    overlays: {
      close: mockClose,
      isOpen: (id: string) => id === "project-rename" && mockIsOpen(),
      open: mockOpen,
    },
    session: {
      projectName: () => "TestProject",
      setProjectName: mockSetProjectName,
    },
  }),
}));

describe("ProjectRenameModal", () => {
  beforeEach(() => {
    mockSetProjectName.mockClear();
    mockOpen.mockClear();
    mockClose.mockClear();
    setMockIsOpen(false);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("submits the project name on enter key", () => {
    setMockIsOpen(true);
    const { getByPlaceholderText } = render(() => <ProjectRenameModal />);
    const input = getByPlaceholderText("Enter project name...");

    fireEvent.input(input, { target: { value: "NewProjectName" } });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(mockSetProjectName).toHaveBeenCalledWith("NewProjectName");
    expect(mockClose).toHaveBeenCalledWith("project-rename");
  });

  it("does not rename if name is empty spaces", () => {
    setMockIsOpen(true);
    const { getByPlaceholderText } = render(() => <ProjectRenameModal />);
    const input = getByPlaceholderText("Enter project name...");

    fireEvent.input(input, { target: { value: "   " } });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(mockSetProjectName).not.toHaveBeenCalled();
    expect(mockClose).toHaveBeenCalledWith("project-rename");
  });
});
