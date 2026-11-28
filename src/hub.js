// One Durable Object per restaurant. It holds the open WebSockets and fans out order events.
// Hibernation API: idle sockets cost nothing, and the object survives Worker restarts.
import { DurableObject } from 'cloudflare:workers';

export class OrderHub extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  async fetch(request) {
    if (request.headers.get('Upgrade') === 'websocket') {
      const [client, server] = Object.values(new WebSocketPair());
      this.ctx.acceptWebSocket(server);
      server.send(JSON.stringify({ type: 'hello', ts: new Date().toISOString() }));
      // Echo the subprotocol the browser offered ("otter, <token>"), or the browser drops the socket.
      const offered = request.headers.get('Sec-WebSocket-Protocol')?.startsWith('otter');
      return new Response(null, { status: 101, webSocket: client, headers: offered ? { 'Sec-WebSocket-Protocol': 'otter' } : {} });
    }
    if (request.method === 'POST') {
      const message = await request.text();
      for (const ws of this.ctx.getWebSockets()) {
        try {
          ws.send(message);
        } catch {
          // Socket already closing; the client reconnects and reloads a snapshot.
        }
      }
      return new Response('ok');
    }
    return new Response('Not found', { status: 404 });
  }

  // Clients only send keep-alive pings, answered by the auto-response above.
  webSocketMessage() {}
}
