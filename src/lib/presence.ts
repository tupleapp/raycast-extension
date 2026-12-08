import { CallPresence } from "./types";

export interface PresenceOption {
  value: CallPresence;
  title: string;
  description: string;
  hud: string;
}

export const presenceOptions: PresenceOption[] = [
  {
    value: "present",
    title: "Present",
    description: "Fully engaged in Main.",
    hud: "You're present",
  },
  {
    value: "listening",
    title: "Listening",
    description: "Kinda paying attention. Hear Main quietly; mic and screen share stay off.",
    hud: "Listening — mic and screen share off",
  },
  {
    value: "focused",
    title: "Focused",
    description: "Heads down. Hear no one; mic, webcam, and screen share stay off.",
    hud: "Focused — mic, webcam, and screen share off",
  },
  {
    value: "afk",
    title: "AFK",
    description: "Elsewhere. Hear no one; mic, webcam, and screen share stay off.",
    hud: "AFK — mic, webcam, and screen share off",
  },
];

export function presenceOption(value: string | undefined): PresenceOption | undefined {
  return presenceOptions.find((option) => option.value === value);
}
