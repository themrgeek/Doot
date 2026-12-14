import { z } from "zod";
import { append, notify, update } from "../store";

export const maxFile = 10 * 1024 * 1024;
const packet = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("text"),
    id: z.uuid(),
    text: z.string().max(4000),
  }),
  z.object({
    kind: z.literal("file"),
    id: z.uuid(),
    name: z.string().max(255),
    size: z.int().min(1).max(maxFile),
  }),
  z.object({ kind: z.literal("received"), id: z.uuid() }),
  z.object({ kind: z.literal("typing"), value: z.boolean() }),
]);
type Packet = z.infer<typeof packet>;

export function attachChannel(channel: RTCDataChannel, peer: string) {
  channel.binaryType = "arraybuffer";
  channel.bufferedAmountLowThreshold = 65536;
  let pending:
    | { name: string; remaining: number; chunks: ArrayBuffer[]; id: string }
    | undefined;
  let uploading = false;
  function write(data: Packet) {
    if (channel.readyState !== "open") throw new Error("Chat closed");
    channel.send(JSON.stringify(data));
  }
  function receive(data: string | ArrayBuffer) {
    if (data instanceof ArrayBuffer) {
      if (!pending || data.byteLength !== Math.min(16384, pending.remaining))
        throw new Error("Invalid file chunk");
      pending.chunks.push(data);
      pending.remaining -= data.byteLength;
      if (pending.remaining === 0) {
        append({
          messageId: pending.id,
          fileName: pending.name,
          file: new Blob(pending.chunks),
          timestamp: Date.now(),
          from: peer,
          isSent: false,
        });
        write({ kind: "received", id: pending.id });
        pending = undefined;
      }
      return;
    }
    const item = packet.parse(JSON.parse(data));
    switch (item.kind) {
      case "file":
        if (pending) throw new Error("File already in progress");
        pending = {
          name: item.name,
          remaining: item.size,
          chunks: [],
          id: item.id,
        };
        break;
      case "text":
        append({
          messageId: item.id,
          message: item.text,
          from: peer,
          timestamp: Date.now(),
          isSent: false,
        });
        write({ kind: "received", id: item.id });
        break;
      case "received":
        update((s) => ({
          messages: s.messages.map((m) =>
            m.messageId === item.id ? { ...m, status: "read" as const } : m,
          ),
        }));
        break;
      case "typing":
        update({ typing: item.value });
    }
  }
  channel.onmessage = (e) => {
    try {
      receive(e.data);
    } catch {
      channel.close();
    }
  };
  return {
    text(text: string) {
      const id = crypto.randomUUID();
      write({ kind: "text", text, id });
      append({
        messageId: id,
        message: text,
        from: "You",
        timestamp: Date.now(),
        isSent: true,
      });
    },
    typing(value: boolean) {
      if (channel.readyState === "open") write({ kind: "typing", value });
    },
    async file(file: File) {
      if (
        uploading ||
        !file.size ||
        file.size > maxFile ||
        file.name.length > 255
      ) {
        notify("Choose one nonempty file up to 10 MB at a time.");
        return;
      }
      uploading = true;
      try {
        const id = crypto.randomUUID();
        const bytes = await file.arrayBuffer();
        write({ kind: "file", id, name: file.name, size: file.size });
        for (let offset = 0; offset < file.size; offset += 16384) {
          if (channel.bufferedAmount > 262144) await drain(channel);
          channel.send(bytes.slice(offset, offset + 16384));
        }
        append({
          messageId: id,
          fileName: file.name,
          file,
          from: "You",
          timestamp: Date.now(),
          isSent: true,
        });
      } catch {
        notify("File transfer failed.");
        channel.close();
      } finally {
        uploading = false;
      }
    },
  };
}

function drain(channel: RTCDataChannel) {
  return new Promise<void>((resolve, reject) => {
    const finish = () => {
      channel.removeEventListener("close", finish);
      channel.removeEventListener("bufferedamountlow", finish);
      if (channel.readyState === "open") resolve();
      else reject(new Error("Channel closed"));
    };
    channel.addEventListener("close", finish);
    channel.addEventListener("bufferedamountlow", finish);
  });
}
