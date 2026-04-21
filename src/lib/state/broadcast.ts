import { EventEmitter } from "node:events";

type EventKind = "verdict" | "heartbeat" | "chain-switch" | "error";

export interface BroadcastEvent<T = unknown> {
  kind: EventKind;
  payload: T;
}

class Bus {
  private e = new EventEmitter();
  constructor() {
    this.e.setMaxListeners(256);
  }
  publish<T>(ev: BroadcastEvent<T>): void {
    this.e.emit("ev", ev);
  }
  subscribe(fn: (ev: BroadcastEvent) => void): () => void {
    this.e.on("ev", fn);
    return () => this.e.off("ev", fn);
  }
}

// Singleton, survives HMR.
const g = globalThis as any;
if (!g.__rpcScorecardBus) g.__rpcScorecardBus = new Bus();
export const bus: Bus = g.__rpcScorecardBus;
