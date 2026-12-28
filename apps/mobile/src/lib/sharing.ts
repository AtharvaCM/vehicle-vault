import {
  type CreateVehicleInviteInput,
  type VehicleInvite,
  type VehicleInviteCreated,
  VehicleInviteCreatedSchema,
  VehicleInviteSchema,
  type VehicleMember,
  VehicleMemberSchema,
  VehicleRole,
} from '@vehicle-vault/shared';

import type { SessionClient } from './api/sessionClient';

export type SharedRole = CreateVehicleInviteInput['role'];

/** The website's words for what each role may do. */
export const ROLES: Record<VehicleRole, { label: string; detail: string }> = {
  [VehicleRole.Viewer]: { label: 'Can view', detail: 'Sees papers, history and reminders.' },
  [VehicleRole.Editor]: { label: 'Can edit', detail: 'Can also log services, fuel and papers.' },
  [VehicleRole.Owner]: { label: 'Owner', detail: 'Can also invite and remove people.' },
};

export const inviteMessage = (acceptUrl: string) =>
  `Join my vehicle on Vehicle Vault: ${acceptUrl}`;

/** Who a vehicle is shared with. Only the server knows, so all of it needs a signal. */
export class Sharing {
  constructor(
    private readonly client: Pick<SessionClient, 'call'>,
    private readonly vehicleId: string,
  ) {}

  async people(): Promise<VehicleMember[]> {
    return VehicleMemberSchema.array().parse(await this.client.call(this.path('members')));
  }

  /** Those not answered yet. The owner's to see. */
  async invites(): Promise<VehicleInvite[]> {
    const answer = await this.client.call(this.path('invites'));
    return VehicleInviteSchema.array()
      .parse(answer)
      .filter((invite) => invite.status === 'pending');
  }

  async invite(input: CreateVehicleInviteInput): Promise<VehicleInviteCreated> {
    const answer = await this.client.call(this.path('invites'), { method: 'POST', body: input });
    return VehicleInviteCreatedSchema.parse(answer);
  }

  /** A new link. The server never kept the last one, which stops working. */
  async renewInvite(inviteId: string): Promise<VehicleInviteCreated> {
    const answer = await this.client.call(this.path(`invites/${inviteId}/resend`), {
      method: 'POST',
    });
    return VehicleInviteCreatedSchema.parse(answer);
  }

  async cancelInvite(inviteId: string): Promise<void> {
    await this.client.call(this.path(`invites/${inviteId}`), { method: 'DELETE' });
  }

  async setRole(memberId: string, role: SharedRole): Promise<void> {
    await this.client.call(this.path(`members/${memberId}`), { method: 'PATCH', body: { role } });
  }

  /** Someone else, or yourself to leave. */
  async remove(memberId: string): Promise<void> {
    await this.client.call(this.path(`members/${memberId}`), { method: 'DELETE' });
  }

  private path(rest: string) {
    return `/vehicles/${this.vehicleId}/${rest}`;
  }
}
