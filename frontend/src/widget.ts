import { readMine, subscribeMine } from "./mine";

type Plugin = { mark: (ids: { gemt: number[]; besoegt: number[] }) => Promise<unknown> };
type Native = { Capacitor?: { Plugins?: { Widget?: Plugin } } };

/** Giver appens widget de gemte og besøgte steder, som den ikke selv kan læse. De bliver på telefonen. */
export function startWidget() {
  const plugin = (window as Native).Capacitor?.Plugins?.Widget;
  if (!plugin) return; // En browser eller en ældre udgave af appen.
  const send = () => {
    const { gemt, besoegt } = readMine();
    plugin.mark({ gemt: Object.keys(gemt).map(Number), besoegt: Object.keys(besoegt).map(Number) }).catch(() => undefined);
  };
  subscribeMine(send);
  send();
}
