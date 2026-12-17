import { Logger } from '@nestjs/common';
import { OnGatewayConnection, WebSocketGateway } from '@nestjs/websockets';
import type { Socket } from 'socket.io';
import { readCookie, SessionService, sessionCookieName } from '../../common/auth';
import { config } from '../../config';
import { AccessService } from '../tickets/access.service';

/** Autentica o socket pela sessão e o inscreve nas salas permitidas (mesma política da API REST). */
@WebSocketGateway({ path: '/socket.io', serveClient: false, transports: ['websocket', 'polling'] })
export class RealtimeGateway implements OnGatewayConnection {
  private readonly log = new Logger('WebSocket');

  constructor(private readonly sessions: SessionService, private readonly access: AccessService) {}

  async handleConnection(client: Socket) {
    try {
      // Proteção contra CSWSH: o cookie de sessão só autentica conexões vindas da própria aplicação.
      const origin = client.handshake.headers.origin;
      if (origin && !allowedOrigins().includes(origin)) {
        this.log.warn(`Origem recusada: ${origin}`);
        client.disconnect(true);
        return;
      }
      const user = await this.sessions.resolve(readCookie(client.handshake.headers.cookie, sessionCookieName()));
      if (!user || !user.mfaVerified || user.mfaSetupRequired) {
        client.emit('session.invalid', {});
        client.disconnect(true);
        return;
      }
      const rooms = [`user:${user.id}`, ...user.departmentIds.map((d) => `dept:${d}`)];
      if (this.access.readAll(user)) rooms.push(`org:${user.organizationId}:all`);
      if (await this.access.isDefaultDeptMember(user)) rooms.push(`org:${user.organizationId}:nodept`);
      await client.join(rooms);
      client.data.userId = user.id;
      client.data.sessionId = user.sessionId;
    } catch (e) {
      this.log.warn(`Falha na conexão: ${(e as Error).message}`);
      client.disconnect(true);
    }
  }
}

function allowedOrigins(): string[] {
  const c = config();
  return [new URL(c.APP_URL).origin, ...(c.WS_EXTRA_ORIGINS ? c.WS_EXTRA_ORIGINS.split(',').map((o) => o.trim()).filter(Boolean) : [])];
}
