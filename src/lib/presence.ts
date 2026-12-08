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
    description: "Take part in Main.",
    hud: "You're present",
  },
  {
    value: "listening",
    title: "Listening",
    description: "Hear Main quietly. Your mic and screen share stay off.",
    hud: "Listening — mic and screen share off",
  },
  {
    value: "focused",
    title: "Focused",
    description: "Hear no one. Your mic, webcam, and screen share stay off.",
    hud: "Focused — mic, webcam, and screen share off",
  },
  {
    value: "afk",
    title: "AFK",
    description: "Hear no one. Your mic, webcam, and screen share stay off.",
    hud: "AFK — mic, webcam, and screen share off",
  },
];

export function presenceOption(value: string | undefined): PresenceOption | undefined {
  return presenceOptions.find((option) => option.value === value);
}
