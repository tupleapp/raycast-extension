import { Color, Icon, Image } from "@raycast/api";
import { CallPresence } from "./types";

export function presenceIcon(presence: CallPresence): Image.ImageLike {
  switch (presence) {
    case "present":
      return { source: Icon.CircleFilled, tintColor: Color.Green };
    case "listening":
      return { source: Icon.SpeakerLow, tintColor: Color.Blue };
    case "focused":
      return Icon.Headphones;
    case "afk":
      return Icon.Moon;
  }
}
