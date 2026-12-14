import { createServer } from "node:http";
import { attachLive } from "../server/live.js";

const server = createServer((_req, res) => res.writeHead(426).end());
attachLive(server);
export default server;
