import { motion } from "framer-motion";
import { Pause, Play, RotateCcw, SkipForward, SkipBack, Terminal } from "lucide-react";
import { useUI } from "../state/uiStore.ts";
import type { PollFrame } from "../hooks/useSnapshotPoll.ts";
import { useExperimentCommand } from "../hooks/useQueries.ts";
import { Btn, SectionLabel } from "./ui.tsx";
import { clamp, formatNumber } from "../lib/format.ts";

const SPEEDS = [1, 5, 10, 20, 50, 100];

/**
 * SimControlBar — bottom-center floating simulation controls (play/pause,
 * step, speed, restart) plus a compact day display. Mirrors the V1 Lab
 * controls but re-skinned for the world explorer.
 */
export function SimControlBar({ frame }: { frame: PollFrame }) {
  const experimentId = useUI((s) => s.experimentId);
  const uiSpeed = useUI((s) => s.uiSpeed);
  const setUiSpeed = useUI((s) => s.setUiSpeed);
  const togglePanel = useUI((s) => s.togglePanel);
  const panels = useUI((s) => s.panels);
  const command = useExperimentCommand(experimentId);

  const exp = frame.experiment;
  const running = exp?.status === "running";

  const issue = (action: string, body?: Record<string, unknown>) => {
    command.mutate({ action, body });
  };

  const setSpeed = (speed: number) => {
    setUiSpeed(speed);
    issue("speed", { speed });
  };

  const snap = frame.snapshot;

  return (
    <motion.div
      initial={{ y: 24, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      transition={{ duration: 0.25 }}
      className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex flex-col items-center gap-2 p-3 pb-4"
    >
      {snap && (
        <div className="pointer-events-auto flex items-center gap-2 rounded-full border border-edge bg-panel/90 px-4 py-1 text-[11px] text-text-low shadow-xl shadow-black/40 backdrop-blur">
          <span className="font-mono tabular-nums">
            Day <span className="text-text-hi">{snap.day}</span> / Year{" "}
            <span className="text-text-hi">{snap.year}</span>
          </span>
          <span className="text-text-low/40">·</span>
          <span className="font-mono tabular-nums">
            Pop <span className="text-text-hi">{formatNumber(snap.stats.living)}</span>
          </span>
          <span className="text-text-low/40">·</span>
          <span className="font-mono tabular-nums">
            Generations <span className="text-text-hi">{snap.stats.generations}</span>
          </span>
        </div>
      )}

      <div className="pointer-events-auto flex items-center gap-1.5 rounded-2xl border border-edge bg-panel/95 p-1.5 shadow-2xl shadow-black/50 backdrop-blur">
        <IconBtn2
          title="Restart"
          onClick={() => {
            setFollowOff();
            issue("restart");
          }}
          disabled={command.isPending}
        >
          <RotateCcw size={15} />
        </IconBtn2>
        <IconBtn2
          title="Step 1 day"
          onClick={() => issue("step", { ticks: 24 })}
          disabled={command.isPending || running}
        >
          <SkipBack size={15} />
        </IconBtn2>

        <Btn
          variant={running ? "soft" : "primary"}
          className="h-10 min-w-24 rounded-xl"
          data-sim-toggle
          onClick={() => {
            setFollowOff();
            issue(running ? "pause" : "start");
          }}
          disabled={command.isPending}
        >
          {running ? <Pause size={16} /> : <Play size={16} />}
          <span>{running ? "Pause" : "Play"}</span>
        </Btn>

        <IconBtn2
          title="Advance 7 days"
          onClick={() => issue("step", { ticks: 24 * 7 })}
          disabled={command.isPending || running}
        >
          <SkipForward size={15} />
        </IconBtn2>

        <div className="mx-1 h-7 w-px bg-edge" />

        <div className="flex items-center gap-1">
          <SectionLabel className="mr-1 hidden sm:block">Speed</SectionLabel>
          {SPEEDS.map((s) => (
            <button
              key={s}
              onClick={() => setSpeed(s)}
              className={`rounded-md px-2 py-1 font-mono text-[11px] transition-colors ${
                uiSpeed === s
                  ? "bg-accent/20 text-accent"
                  : "text-text-mid hover:bg-white/8 hover:text-text-hi"
              }`}
              title={`${s} ticks / 100ms`}
            >
              {s >= 60 ? `${s / 60}×/s` : s}
            </button>
          ))}
        </div>

        <div className="mx-1 h-7 w-px bg-edge" />

        <IconBtn2
          title="World systems (civilizations, polities, wars…)"
          active={panels.systems}
          onClick={() => togglePanel("systems")}
        >
          <Terminal size={15} />
        </IconBtn2>
      </div>
    </motion.div>
  );

  function setFollowOff() {
    useUI.getState().setFollowAgentId(null);
  }
}

function IconBtn2({
  title,
  onClick,
  active,
  disabled,
  children,
}: {
  title: string;
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      title={title}
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex size-10 items-center justify-center rounded-xl transition-colors disabled:opacity-40 ${
        active ? "bg-accent/20 text-accent" : "text-text-mid hover:bg-white/8 hover:text-text-hi"
      }`}
    >
      {children}
    </button>
  );
}

export { clamp };