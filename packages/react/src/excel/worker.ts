import { workerSession } from "./writer";
import type { Request } from "./transport";

const receive = workerSession((message, transfer) =>
  self.postMessage(message, { transfer }),
);
self.onmessage = (event: MessageEvent<Request>) => receive(event.data);
