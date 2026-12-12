import type { useAuthoringVideo } from "@/hooks/use-authoring-video";
import { formatTimestampInput } from "@/lib/creator/timestamps";

type Transport = Pick<
  ReturnType<typeof useAuthoringVideo>,
  | "ready"
  | "playing"
  | "seeking"
  | "time"
  | "duration"
  | "volume"
  | "play"
  | "pause"
  | "seek"
  | "readTime"
  | "setVolume"
>;

export function RecordingControls({
  player,
  onControl,
}: {
  player: Transport;
  onControl?: () => void;
}) {
  return (
    <>
      <div className="authoring-controls">
        <button
          type="button"
          className="button button-secondary"
          disabled={!player.ready || player.seeking}
          onClick={() => {
            onControl?.();
            if (player.playing) player.pause();
            else void player.play();
          }}
        >
          {player.playing ? "Pause recording" : "Play recording"}
        </button>
        <output className="mono" aria-label="Recording position">
          {formatTimestampInput(player.time)} /{" "}
          {player.duration === null
            ? "—"
            : formatTimestampInput(player.duration)}
        </output>
        <label className="volume-control">
          Recording volume
          <input
            type="range"
            min="0"
            max="1"
            step="0.05"
            value={player.volume}
            onChange={(e) => player.setVolume(Number(e.target.value))}
          />
        </label>
      </div>
      <label className="video-seek-label">
        Seek recording
        <input
          type="range"
          min="0"
          max={player.duration ?? 1}
          step="0.1"
          value={Math.min(player.time, player.duration ?? 1)}
          disabled={!player.ready}
          onChange={(e) => {
            onControl?.();
            player.pause();
            player.seek(Number(e.target.value));
          }}
        />
      </label>
      <div className="timing-step-controls">
        {[-1, -0.1, 0.1, 1].map((amount) => (
          <button
            type="button"
            className="text-button"
            key={amount}
            disabled={!player.ready || player.seeking}
            onClick={() => {
              onControl?.();
              player.pause();
              player.seek(player.readTime() + amount);
            }}
          >
            {amount < 0 ? "Back" : "Forward"} {Math.abs(amount)}s
          </button>
        ))}
      </div>
    </>
  );
}
