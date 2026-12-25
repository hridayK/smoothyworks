import { createSocket } from "node:dgram";
import { BlockList } from "node:net";
import { networkInterfaces } from "node:os";

/** Addresses that only work inside a home, office or VPN network. */
const inside = new BlockList();
inside.addSubnet("10.0.0.0", 8);
inside.addSubnet("172.16.0.0", 12);
inside.addSubnet("192.168.0.0", 16);
inside.addSubnet("100.64.0.0", 10);

export const isPrivate = (address: string) => inside.check(address);

/** The address this computer would send from. Connecting UDP sends nothing. */
function mainAddress(): Promise<string | null> {
  return new Promise((resolve) => {
    const socket = createSocket("udp4");
    const finish = (address: string | null) => {
      socket.close();
      resolve(address);
    };
    socket.once("error", () => finish(null));
    // 192.0.2.1 is reserved for examples, so it belongs to nobody.
    socket.connect(9, "192.0.2.1", () => finish(socket.address().address));
  });
}

// server.LAN.1
/** Finds the address other devices can use, or checks the one asked for. */
export async function networkAddress(wanted?: string): Promise<string> {
  const own = Object.values(networkInterfaces())
    .flatMap((addresses) => addresses ?? [])
    .filter(({ family, internal }) => family === "IPv4" && !internal)
    .map(({ address }) => address)
    .filter(isPrivate);
  const address = wanted ?? (await mainAddress());
  if (address && own.includes(address)) return address;
  const choices =
    own.length > 0
      ? `Choose one with --lan <address>: ${own.join(", ")}`
      : "Connect to a private network first.";
  throw new Error(
    wanted
      ? `${wanted} is not a private network address of this computer. ${choices}`
      : `No private network was found. ${choices}`,
  );
}
