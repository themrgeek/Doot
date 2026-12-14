import {
  username,
  type Delivery,
  type Mode,
  type Signal,
} from "../../../shared/protocol";
import { notify, state, update, useAuthStore, type Invitation } from "../store";
import { listen, send } from "./socket";
import { attachChannel } from "./channel";
import { chatKey, seal, unseal } from "./chat-key";

type Payload = Signal["payload"];
const self = () => useAuthStore.getState().username!;
const target = (name: string) => {
  const parsed = username.safeParse(name);
  if (!parsed.success || parsed.data === self()) {
    notify("Enter another Doot username.");
    return;
  }
  return parsed.data;
};

// Gather ICE candidates into one description to keep database writes bounded.
async function description(pc: RTCPeerConnection, kind: "offer" | "answer") {
  await pc.setLocalDescription(
    kind === "offer" ? await pc.createOffer() : await pc.createAnswer(),
  );
  if (pc.iceGatheringState !== "complete") {
    await new Promise<void>((resolve) => {
      const finish = () => {
        clearTimeout(timer);
        pc.onicegatheringstatechange = null;
        resolve();
      };
      const timer = setTimeout(finish, 3000);
      pc.onicegatheringstatechange = () => {
        if (pc.iceGatheringState === "complete") finish();
      };
    });
  }
  if (!pc.localDescription) throw new Error("Closed");
  return pc.localDescription.sdp;
}

let chat: Room | undefined;
let call: Room | undefined;
let inviteTimer: number;

class Room {
  readonly peers = new Map<string, RTCPeerConnection>();
  readonly invited = new Map<string, number>();
  readonly id: string;
  readonly mode: Mode;
  readonly host: string;
  readonly conference: boolean;
  key?: CryptoKey;
  stream?: MediaStream;
  channel?: ReturnType<typeof attachChannel>;
  closed = false;

  constructor(invite: Invitation, host: string) {
    this.id = invite.id;
    this.mode = invite.callType;
    this.conference = invite.isConference;
    this.host = host;
  }
  signal(to: string, payload: Payload) {
    return send({ to, id: this.id, payload });
  }
  async prepare(code: string, peer: string) {
    if (this.mode === "chat") {
      update({ pending: peer });
      this.key = await chatKey(code, this.id);
    } else {
      update({
        activeCall: {
          targetAvatar: peer,
          callType: this.mode,
          host: this.host === self(),
        },
        callStatus: "calling",
      });
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: this.mode === "video",
      });
      if (this.closed) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      this.stream = stream;
      update({ localStream: stream });
    }
  }
  invite(name: string) {
    const peer = target(name);
    if (!peer || this.closed) return;
    if (
      this.peers.has(peer) ||
      this.invited.has(peer) ||
      this.peers.size + this.invited.size >= 5
    ) {
      notify("Already invited or room full.");
      return;
    }
    if (
      !this.signal(peer, {
        kind: "invite",
        mode: this.mode,
        conference: this.conference || this.peers.size > 0,
      })
    ) {
      notify("Signaling disconnected.");
      if (!this.peers.size) this.end();
      return;
    }
    this.invited.set(
      peer,
      window.setTimeout(() => {
        this.signal(peer, { kind: "leave" });
        this.remove(peer);
        notify("No response from " + peer);
      }, 35000),
    );
  }
  clearInvite(peer: string) {
    clearTimeout(this.invited.get(peer));
    this.invited.delete(peer);
  }
  roster() {
    if (this.mode !== "chat" && this.host === self()) {
      for (const name of this.peers.keys())
        this.signal(name, { kind: "roster", peers: [...this.peers.keys()] });
    }
  }
  remove(peer: string) {
    this.clearInvite(peer);
    this.peers.get(peer)?.close();
    this.peers.delete(peer);
    if (this.host === peer || (!this.peers.size && !this.invited.size)) {
      this.end();
      return;
    }
    if (this.mode !== "chat") {
      const remoteStreams = { ...state().remoteStreams };
      delete remoteStreams[peer];
      update({ remoteStreams, callParticipants: [...this.peers.keys()] });
      this.roster();
    }
  }
  end() {
    if (this.closed) return;
    this.closed = true;
    for (const peer of [...this.invited.keys(), ...this.peers.keys()])
      this.signal(peer, { kind: "leave" });
    this.invited.forEach((timer) => clearTimeout(timer));
    this.peers.forEach((pc) => pc.close());
    this.peers.clear();
    this.stream?.getTracks().forEach((t) => t.stop());
    if (this.mode === "chat") {
      chat = undefined;
      update({
        messages: [],
        currentSession: null,
        pending: null,
        typing: false,
      });
    } else {
      call = undefined;
      update({
        activeCall: null,
        callStatus: null,
        localStream: null,
        remoteStreams: {},
        callParticipants: [],
      });
    }
  }
  bind(channel: RTCDataChannel, peer: string) {
    channel.onopen = () => {
      if (this.closed) return;
      this.channel = attachChannel(channel, peer);
      update({ currentSession: { peerAvatar: peer }, pending: null });
    };
    channel.onclose = () => this.end();
  }
  async connect(peer: string, offer: boolean) {
    if (this.closed || this.peers.has(peer) || this.peers.size >= 5) return;
    this.clearInvite(peer);
    const pc = new RTCPeerConnection({
      iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
    });
    this.peers.set(peer, pc);
    const timer = window.setTimeout(() => {
      if (this.peers.get(peer) === pc && pc.connectionState !== "connected") {
        notify("Peer connection timed out.");
        this.remove(peer);
      }
    }, 25000);
    pc.onconnectionstatechange = () => {
      if (this.closed || this.peers.get(peer) !== pc) return;
      if (pc.connectionState === "failed" || pc.connectionState === "closed") {
        this.remove(peer);
        return;
      }
      if (pc.connectionState === "connected") {
        clearTimeout(timer);
        if (this.mode !== "chat") update({ callStatus: "connected" });
      }
    };
    if (this.mode === "chat") {
      if (offer) this.bind(pc.createDataChannel("doot"), peer);
      else pc.ondatachannel = (e) => this.bind(e.channel, peer);
    } else {
      const stream = this.stream!;
      stream.getTracks().forEach((t) => pc.addTrack(t, stream));
      pc.ontrack = (e) => {
        const remote = e.streams[0];
        if (remote && !this.closed)
          update((s) => ({
            remoteStreams: { ...s.remoteStreams, [peer]: remote },
          }));
      };
      update({
        callParticipants: [...this.peers.keys()],
        callStatus:
          state().callStatus === "connected" ? "connected" : "connecting",
      });
      this.roster();
    }
    if (offer) await this.describe(peer, pc, "offer");
  }
  async describe(
    peer: string,
    pc: RTCPeerConnection,
    kind: "offer" | "answer",
  ) {
    const raw = await description(pc, kind);
    const sdp = this.key ? await seal(this.key, raw, self()) : raw;
    if (!this.closed && !this.signal(peer, { kind, sdp }))
      throw new Error("Signaling lost");
  }
  async receive(peer: string, payload: Payload) {
    if (this.closed) return;
    if (payload.kind === "accept" && this.invited.has(peer)) {
      await this.connect(peer, true);
      return;
    }
    if (
      payload.kind === "leave" &&
      (this.invited.has(peer) || this.peers.has(peer))
    ) {
      this.remove(peer);
      return;
    }
    // Only the host can add peers. Lexical order selects one offerer per pair.
    if (
      payload.kind === "roster" &&
      peer === this.host &&
      this.mode !== "chat" &&
      payload.peers.includes(self())
    ) {
      const others = payload.peers.filter(
        (name) => name !== self() && name !== this.host,
      );
      await Promise.all(
        others.map((name) => this.connect(name, self() < name)),
      );
      return;
    }
    const pc = this.peers.get(peer);
    if (!pc || (payload.kind !== "offer" && payload.kind !== "answer")) return;
    const sdp = this.key
      ? await unseal(this.key, payload.sdp, peer)
      : payload.sdp;
    await pc.setRemoteDescription({ type: payload.kind, sdp });
    if (payload.kind === "offer") await this.describe(peer, pc, "answer");
  }
}

function rejectCall(invite: Invitation) {
  clearTimeout(inviteTimer);
  update({ incomingCall: null });
  send({ to: invite.callerAvatar, id: invite.id, payload: { kind: "leave" } });
}
async function receive({ id, from, payload }: Delivery) {
  if (payload.kind === "invite") {
    const incomingCall = {
      id,
      callerAvatar: from,
      callType: payload.mode,
      isConference: payload.conference,
    };
    if (state().incomingCall || (payload.mode === "chat" ? chat : call)) {
      send({ to: from, id, payload: { kind: "leave" } });
      return;
    }
    update({ incomingCall });
    inviteTimer = window.setTimeout(() => rejectCall(incomingCall), 30000);
    return;
  }
  const pending = state().incomingCall;
  if (
    payload.kind === "leave" &&
    pending?.id === id &&
    pending.callerAvatar === from
  ) {
    clearTimeout(inviteTimer);
    update({ incomingCall: null });
    return;
  }
  const room = chat?.id === id ? chat : call?.id === id ? call : undefined;
  if (!room) return;
  try {
    await room.receive(from, payload);
  } catch {
    if (!room.closed) {
      notify(
        room.mode === "chat"
          ? "Check your shared code and try again."
          : "Peer connection failed.",
      );
      room.end();
    }
  }
}
async function start(invite: Invitation, code: string, outgoing: boolean) {
  const peer = invite.callerAvatar;
  const room = new Room(invite, outgoing ? self() : peer);
  if (room.mode === "chat") chat = room;
  else call = room;
  try {
    await room.prepare(code, peer);
    if (room.closed) return;
    if (outgoing) room.invite(peer);
    else {
      await room.connect(peer, false);
      if (!room.signal(peer, { kind: "accept" })) throw new Error("Offline");
    }
  } catch {
    if (!outgoing) room.signal(peer, { kind: "leave" });
    room.end();
    notify("Unable to start. Check permissions and use HTTPS or localhost.");
  }
}
function request(name: string, mode: Mode, code = "", conference = false) {
  if (!window.isSecureContext) {
    notify("Use HTTPS or localhost.");
    return;
  }
  const peer = target(name);
  if (!peer || !state().connected || (mode === "chat" ? chat : call)) return;
  void start(
    {
      id: crypto.randomUUID(),
      callerAvatar: peer,
      callType: mode,
      isConference: conference,
    },
    code,
    true,
  );
}
function toggle(kind: "audio" | "video") {
  const track = call?.stream?.getTracks().find((t) => t.kind === kind);
  if (!track) return false;
  track.enabled = !track.enabled;
  return track.enabled;
}
async function switchCamera() {
  const room = call;
  const stream = room?.stream;
  const old = stream?.getVideoTracks()[0];
  if (!room || !old || !stream) return;
  let next: MediaStreamTrack | undefined;
  try {
    const facingMode =
      old.getSettings().facingMode === "environment" ? "user" : "environment";
    next = (
      await navigator.mediaDevices.getUserMedia({ video: { facingMode } })
    ).getVideoTracks()[0]!;
    if (room.closed) {
      next.stop();
      return;
    }
    next.enabled = old.enabled;
    for (const pc of room.peers.values())
      await pc
        .getSenders()
        .find((s) => s.track === old)
        ?.replaceTrack(next);
    if (room.closed) {
      next.stop();
      return;
    }
    stream.removeTrack(old);
    old.stop();
    stream.addTrack(next);
  } catch {
    next?.stop();
    notify("Camera unavailable.");
  }
}
export default {
  listen(name: string) {
    const stop = listen(name, receive);
    return () => {
      clearTimeout(inviteTimer);
      update({ incomingCall: null });
      chat?.end();
      call?.end();
      stop();
    };
  },
  requestSession: (name: string, code: string) => request(name, "chat", code),
  initiateCall: (name: string, mode: "audio" | "video", conference = false) =>
    request(name, mode, "", conference),
  acceptCall(invite: Invitation, code: string) {
    clearTimeout(inviteTimer);
    update({ incomingCall: null });
    void start(invite, code, false);
  },
  rejectCall,
  endSession: () => chat?.end(),
  endCall: () => call?.end(),
  sendMessage: (text: string) => chat?.channel?.text(text),
  typing: (value: boolean) => chat?.channel?.typing(value),
  sendFile: (file: File) => chat?.channel?.file(file),
  addParticipant: (name: string) => call?.invite(name),
  toggle,
  switchCamera,
};
