import { Icon } from "@raycast/api";
import { CallPresence } from "./types";

export function presenceIcon(presence: CallPresence): Icon {
  switch (presence) {
    case "present":
      return Icon.PersonCircle;
    case "listening":
      return Icon.SpeakerLow;
    case "focused":
      return Icon.BullsEye;
    case "afk":
      return Icon.Moon;
  }
}
