import type { ReactNode } from "react";
import { Grid2X2, Magnet, Play, Redo2, Square, Undo2 } from "lucide-react";
import { Toolbar, ToolbarButton } from "../ui/Toolbar";
import { Text } from "../ui/Text";
import { editorBarStyles } from "../ui/editor-bar.styles";
import { workspaceStyles } from "../ui/workspace.styles";

export function OverlayToolbar({
  children,
  canUndo,
  canRedo,
  undo,
  snapping,
  setSnapping,
  grid,
  setGrid,
  playing,
  setPlaying,
  previewChatActive,
}: {
  children: ReactNode;
  canUndo: boolean;
  canRedo: boolean;
  undo: (redo?: boolean) => void;
  snapping: boolean;
  setSnapping: (value: boolean) => void;
  grid: boolean;
  setGrid: (value: boolean) => void;
  playing: boolean;
  setPlaying: (value: boolean) => void;
  previewChatActive: boolean;
}) {
  return (
    <Toolbar
      label="Overlay editor"
      xstyle={[editorBarStyles.row, workspaceStyles.toolbar]}
    >
      {children}
      <ToolbarButton
        size="icon"
        variant="quiet"
        type="button"
        disabled={!canUndo}
        onClick={() => undo()}
        aria-label="Undo"
        shortcut="⌘/Ctrl Z"
      >
        <Undo2 size={15} />
      </ToolbarButton>
      <ToolbarButton
        size="icon"
        variant="quiet"
        type="button"
        disabled={!canRedo}
        onClick={() => undo(true)}
        aria-label="Redo"
        shortcut="⌘/Ctrl Shift Z"
      >
        <Redo2 size={15} />
      </ToolbarButton>
      <ToolbarButton
        size="icon"
        variant="quiet"
        pressed={snapping}
        onPressedChange={setSnapping}
        aria-label="Snapping"
        title="Snap to edges and centers. Hold Alt to bypass."
        shortcut="S"
      >
        <Magnet size={15} />
      </ToolbarButton>
      <ToolbarButton
        size="icon"
        variant="quiet"
        pressed={snapping && grid}
        disabled={!snapping}
        onPressedChange={setGrid}
        aria-label="Snap to 20px grid"
        title={
          snapping ? "Snap to 20px grid" : "Turn on snapping to use the grid"
        }
      >
        <Grid2X2 size={15} />
      </ToolbarButton>
      <ToolbarButton
        size="small"
        xstyle={editorBarStyles.control}
        pressed={playing}
        aria-label={playing ? "Stop animations" : "Play animations"}
        onPressedChange={setPlaying}
      >
        {playing ? <Square size={13} /> : <Play size={13} />}
        {playing ? "Stop" : "Preview"}
      </ToolbarButton>
      {previewChatActive && <Text size="small">Simulated Twitch chat</Text>}
    </Toolbar>
  );
}
