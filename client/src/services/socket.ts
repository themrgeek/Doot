import type { Delivery, Signal } from "../../../shared/protocol";
import { notify, update, useAuthStore } from "../store";
import { account } from "./api";

let active: WebSocket | undefined;
export function send(frame: Signal) {
  if (active?.readyState !== WebSocket.OPEN) return false;
  active.send(JSON.stringify(frame));
  return true;
}

export function listen(
  username: string,
  receive: (frame: Delivery) => Promise<void>,
) {
  let disposed = false;
  let delay = 500;
  let retry: number;
  let socket: WebSocket;
  function start() {
    const url = new URL("/api/live", location.href);
    url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
    socket = new WebSocket(url);
    socket.onmessage = (event) => {
      if (disposed) return;
      const frame = JSON.parse(event.data);
      if (frame.ready && frame.ready !== username) {
        socket.close();
        return;
      }
      if (frame.ready === username) {
        active = socket;
        update({ connected: true });
        delay = 500;
      } else if (frame.to === username)
        void receive(frame).catch(() => notify("Unable to connect to peer."));
    };
    socket.onclose = async (event) => {
      if (disposed) return;
      active = undefined;
      update({ connected: false });
      if (event.code === 4008) notify("Too many requests. Wait a minute.");
      try {
        if (event.code === 4001 || (await account()).username !== username) {
          if (!disposed) useAuthStore.setState({ username: null });
          return;
        }
      } catch {
        /* Retry when the network returns. */
      }
      if (!disposed)
        retry = window.setTimeout(
          start,
          event.code === 4008 ? 60000 : delay + Math.random() * 500,
        );
      delay = Math.min(delay * 2, 15000);
    };
  }
  start();
  return () => {
    disposed = true;
    clearTimeout(retry);
    active = undefined;
    socket.close();
    update({ connected: false });
  };
}
