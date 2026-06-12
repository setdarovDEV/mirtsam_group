import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../store/auth";

export interface WsEvent {
  event: string;
  payload: Record<string, any>;
}

/** Admin monitoring socket: invalidates queries on panel events so every
 * open page stays live without manual refresh. Reconnects with backoff. */
export function useAdminSocket(onEvent?: (e: WsEvent) => void) {
  const token = useAuth((s) => s.accessToken);
  const qc = useQueryClient();
  const handler = useRef(onEvent);
  handler.current = onEvent;

  useEffect(() => {
    if (!token) return;
    let ws: WebSocket | null = null;
    let attempt = 0;
    let closed = false;
    let timer: ReturnType<typeof setTimeout>;

    const connect = () => {
      const proto = location.protocol === "https:" ? "wss" : "ws";
      ws = new WebSocket(`${proto}://${location.host}/ws/admin?token=${token}`);
      ws.onopen = () => (attempt = 0);
      ws.onmessage = (msg) => {
        try {
          const data: WsEvent = JSON.parse(msg.data);
          if (data.event.startsWith("PANEL")) {
            qc.invalidateQueries({ queryKey: ["panels"] });
            qc.invalidateQueries({ queryKey: ["panel"] }); // detail pages
            qc.invalidateQueries({ queryKey: ["stats"] });
            qc.invalidateQueries({ queryKey: ["logs"] });
          }
          handler.current?.(data);
        } catch {
          /* ignore malformed frames */
        }
      };
      ws.onclose = () => {
        if (closed) return;
        timer = setTimeout(connect, Math.min(30000, 1000 * 2 ** attempt++));
      };
    };
    connect();
    return () => {
      closed = true;
      clearTimeout(timer);
      ws?.close();
    };
  }, [token, qc]);
}
