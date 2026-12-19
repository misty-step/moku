// A thin HTTP door in front of `katago analysis`. Go judgment stays in KataGo;
// rank calibration and wording stay in the Worker. This only carries JSON.
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { createInterface } from "node:readline";

const katago = spawn(
  process.env.KATAGO || "./engine/AppRun",
  [
    "analysis",
    "-config",
    "analysis.cfg",
    "-model",
    process.env.KATAGO_MODEL || "main.bin.gz",
    "-human-model",
    process.env.KATAGO_HUMAN_MODEL || "human.bin.gz",
  ],
  { stdio: ["pipe", "pipe", "inherit"] },
);
katago.on("exit", (code) => process.exit(code ?? 1));

const waiting = new Map();
let count = 0;
createInterface({ input: katago.stdout }).on("line", (line) => {
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    return;
  }
  const job = waiting.get(message.id);
  if (!job || message.warning || message.isDuringSearch) return;
  if (message.error) {
    waiting.delete(message.id);
    job.reject(new Error(message.error));
    return;
  }
  job.turns.push(message);
  if (job.turns.length < job.expected) return;
  waiting.delete(message.id);
  job.resolve(job.turns.sort((a, b) => a.turnNumber - b.turnNumber));
});

function analyze(query) {
  const id = "q" + ++count;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      waiting.delete(id);
      katago.stdin.write(
        JSON.stringify({ id: id + "x", action: "terminate", terminateId: id }) +
          "\n",
      );
      reject(new Error("timeout"));
    }, 45_000);
    waiting.set(id, {
      turns: [],
      expected: query.analyzeTurns?.length ?? 1,
      resolve: (turns) => (clearTimeout(timer), resolve(turns)),
      reject: (error) => (clearTimeout(timer), reject(error)),
    });
    katago.stdin.write(JSON.stringify({ ...query, id }) + "\n");
  });
}

// Loading two networks takes a few seconds. Report ready only after a real answer.
let ready = false;
analyze({
  moves: [],
  rules: "tromp-taylor",
  komi: 6.5,
  boardXSize: 9,
  boardYSize: 9,
  maxVisits: 1,
}).then(
  () => (ready = true),
  () => process.exit(1),
);

createServer(async (request, response) => {
  const send = (status, body) => {
    response.writeHead(status, { "content-type": "application/json" });
    response.end(JSON.stringify(body));
  };
  if (request.url === "/health") return send(ready ? 200 : 503, { ready });
  if (request.url !== "/analyze" || request.method !== "POST")
    return send(404, { error: "not found" });
  if (!ready) return send(503, { error: "starting" });
  let text = "";
  for await (const chunk of request) {
    text += chunk;
    if (text.length > 65_536) return send(413, { error: "too large" });
  }
  try {
    send(200, await analyze(JSON.parse(text)));
  } catch (error) {
    send(error.message === "timeout" ? 504 : 400, { error: error.message });
  }
}).listen(8080);
