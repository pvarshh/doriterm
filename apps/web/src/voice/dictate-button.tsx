import { IconButton, cn } from "@doriface/ui";
import { AudioLines, Mic, MicOff } from "lucide-react";
import type { Ref } from "react";
import type { Voice } from "./use-dictation.ts";

export interface DictateButtonProps {
  readonly prominent?: boolean;
  readonly voice: Voice;
  readonly target: string;
  readonly size?: "sm" | "md";
  readonly ref?: Ref<HTMLButtonElement>;
  readonly className?: string;
}

/**
 * The mic: starts a dictation into `target`, or ends the one under way. Where the browser cannot recognize speech it
 * stays in place, crossed out and named as unavailable; pressing it says why.
 */
export function DictateButton({ prominent, voice, target, size = "md", ref, className }: DictateButtonProps) {
  const { state, unavailable, toggle } = voice;
  const open = state.kind !== "idle";
  const label = unavailable === null ? `Dictate into ${target}` : "Dictation unavailable";
  if (prominent)
    return (
      <button
        type="button"
        data-voice-mic
        aria-label={label}
        className="voice-pill"
        onClick={toggle}
        aria-pressed={open}
      >
        {unavailable === null ? <AudioLines size={20} aria-hidden /> : <MicOff size={18} aria-hidden />} Voice
      </button>
    );
  return (
    <IconButton
      ref={ref}
      data-voice-mic
      label={label}
      icon={unavailable === null ? <Mic /> : <MicOff />}
      size={size}
      pressed={open}
      className={cn(className, unavailable !== null && "text-muted-foreground/70")}
      onClick={toggle}
    />
  );
}
