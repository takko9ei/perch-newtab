import type { Command, Position } from "../../domain/commands";

interface DropTarget {
  categoryId: string | null;
  position: Position;
  marker: HTMLElement;
  axis?: "inline" | "block";
}

export function attachBookmarkDrag(
  groups: HTMLElement,
  move: (command: Command) => void,
  onEnd: () => void,
): { readonly active: boolean } {
  let draggedId: string | undefined;
  let source: HTMLElement | undefined;
  let target: DropTarget | undefined;

  function clearTarget() {
    if (target) {
      delete target.marker.dataset.drop;
      delete target.marker.dataset.dropAxis;
    }
    target = undefined;
  }

  function end() {
    if (!draggedId) return;
    clearTarget();
    source?.classList.remove("drag-source");
    source = undefined;
    draggedId = undefined;
    onEnd();
  }

  function findTarget(event: DragEvent): DropTarget | undefined {
    if (!(event.target instanceof Element)) return;
    const group = event.target.closest<HTMLElement>("[data-group-id]");
    if (!group) return;

    const categoryId = group.dataset.groupId || null;
    const row = event.target.closest<HTMLElement>("[data-bookmark-id]");
    const id = row?.dataset.bookmarkId;
    if (!row || !id) return { categoryId, position: null, marker: group };
    if (id === draggedId) return;

    const bounds = row.getBoundingClientRect();
    const grid = row.parentElement ?? group;
    const isSingleColumn =
      !getComputedStyle(grid).gridTemplateColumns.includes(" ");
    const before = isSingleColumn
      ? event.clientY < bounds.top + bounds.height / 2
      : event.clientX < bounds.left + bounds.width / 2;
    return {
      categoryId,
      position: { id, side: before ? "before" : "after" },
      marker: row,
      axis: isSingleColumn ? "block" : "inline",
    };
  }

  groups.addEventListener("dragstart", (event) => {
    if (!(event.target instanceof Element) || !event.dataTransfer) return;
    const row = event.target
      .closest(".drag-handle")
      ?.closest<HTMLElement>("[data-bookmark-id]");
    if (!row?.dataset.bookmarkId) return;

    source = row;
    draggedId = row.dataset.bookmarkId;
    source.classList.add("drag-source");
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", draggedId);
  });

  groups.addEventListener("dragover", (event) => {
    if (!draggedId || !event.dataTransfer) return;
    clearTarget();
    target = findTarget(event);
    if (!target) return;

    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    target.marker.dataset.drop = target.position?.side ?? "append";
    if (target.axis) target.marker.dataset.dropAxis = target.axis;
  });

  groups.addEventListener("dragleave", (event) => {
    if (
      !(event.relatedTarget instanceof Node) ||
      !groups.contains(event.relatedTarget)
    ) {
      clearTarget();
    }
  });

  groups.addEventListener("drop", (event) => {
    const id = draggedId;
    if (!id) return;
    event.preventDefault();
    const destination = findTarget(event);
    end();
    if (destination) {
      move({
        type: "move-bookmark",
        id,
        categoryId: destination.categoryId,
        position: destination.position,
      });
    }
  });

  document.addEventListener("dragend", end);
  return {
    get active() {
      return draggedId !== undefined;
    },
  };
}
