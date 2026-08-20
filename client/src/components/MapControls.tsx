import { Focus, Layers, LocateFixed, Plus, Minus, X } from "lucide-react";
import { useUI } from "../state/uiStore.ts";
import { IconBtn } from "./ui.tsx";
import { getRenderer } from "../world/rendererRegistry.ts";

/**
 * MapControls — floating map chrome (Google-Maps style): zoom in/out, recenter,
 * layers toggle, and follow-selected. Vertical stack, bottom-left.
 */
export function MapControls() {
  const panels = useUI((s) => s.panels);
  const togglePanel = useUI((s) => s.togglePanel);
  const requestRecenter = useUI((s) => s.requestRecenter);
  const selection = useUI((s) => s.selection);
  const followAgentId = useUI((s) => s.followAgentId);
  const setFollowAgentId = useUI((s) => s.setFollowAgentId);
  const setSelection = useUI((s) => s.setSelection);

  return (
    <div className="pointer-events-auto flex flex-col gap-1.5 rounded-xl border border-edge bg-panel/85 p-1.5 shadow-xl shadow-black/40 backdrop-blur">
      <div className="flex flex-col gap-0.5">
        <IconBtn onClick={() => getRenderer()?.zoomBy(1.25)} title="Zoom in" aria-label="Zoom in">
          <Plus size={16} />
        </IconBtn>
        <IconBtn onClick={() => getRenderer()?.zoomBy(0.8)} title="Zoom out" aria-label="Zoom out">
          <Minus size={16} />
        </IconBtn>
      </div>
      <div className="h-px bg-edge" />
      <IconBtn onClick={requestRecenter} title="Recenter" aria-label="Recenter">
        <Focus size={16} />
      </IconBtn>
      <IconBtn
        active={panels.layers}
        onClick={() => togglePanel("layers")}
        title="Layers"
        aria-label="Toggle layers panel"
      >
        <Layers size={16} />
      </IconBtn>
      <div className="h-px bg-edge" />
      <IconBtn
        active={followAgentId !== null}
        disabled={!selection || selection.kind !== "agent"}
        onClick={() => {
          if (selection && selection.kind === "agent") {
            setFollowAgentId(followAgentId === selection.id ? null : selection.id);
          }
        }}
        title="Follow selected agent"
        aria-label="Follow selected agent"
      >
        <LocateFixed size={16} />
      </IconBtn>
      {followAgentId !== null && (
        <IconBtn
          onClick={() => {
            setFollowAgentId(null);
            setSelection(null);
          }}
          title="Stop following"
          aria-label="Stop following"
        >
          <X size={16} />
        </IconBtn>
      )}
    </div>
  );
}