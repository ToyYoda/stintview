interface TeamState {
  getWebSockets(tag: string): { close(code: number, reason: string): void }[];
}

// Internal binding only. Register every live socket with its authenticated memberId tag.
export class TeamObject {
  constructor(private readonly state: TeamState) {}

  async fetch(req: Request) {
    if (req.method !== 'POST' || new URL(req.url).pathname !== '/revoke')
      return new Response(null, { status: 404 });
    const memberId = await req.text();
    if (!memberId) return new Response(null, { status: 400 });
    for (const socket of this.state.getWebSockets(memberId)) socket.close(4003, 'revoked');
    return new Response(null, { status: 204 });
  }
}
