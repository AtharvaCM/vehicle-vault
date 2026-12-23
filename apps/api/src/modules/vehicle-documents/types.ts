import type {
  CreateVehicleDocumentInput,
  UpdateVehicleDocumentInput,
  VehicleDocument,
  VehicleDocumentKind,
} from '@vehicle-vault/shared';

/**
 * Per-kind adapter behind {@link VehicleDocumentsService}. Each adapter owns
 * its persistence (Prisma table choice, query shapes) and its row → unified
 * {@link VehicleDocument} mapping. Adding a third kind (registration, PUC,
 * road tax) means writing one new adapter and registering it — zero service
 * edits.
 */
export interface VehicleDocumentAdapter {
  readonly kind: VehicleDocumentKind;

  listForVehicle(vehicleId: string): Promise<VehicleDocument[]>;

  /**
   * Every document of this kind across every vehicle the user is a member of,
   * with no date filter. Used by the dashboard to build cross-vehicle rollups
   * in a single query per kind instead of `listForVehicle` per vehicle.
   */
  listForUser(userId: string): Promise<VehicleDocument[]>;

  /** The documents of this kind among `ids`. */
  findByIds(ids: string[]): Promise<VehicleDocument[]>;

  /**
   * Returns the document and its owning user id so the service can enforce
   * the ownership invariant uniformly across kinds.
   */
  findForOwnerCheck(
    id: string,
  ): Promise<{ document: VehicleDocument; vehicleUserId: string } | null>;

  activeAt(vehicleId: string, date: Date): Promise<VehicleDocument[]>;

  /**
   * Return all documents owned by the user whose validity window ends in
   * `[from, until]`. Used by the alert engine to surface upcoming
   * expirations as `document-expiring` notifications.
   */
  findExpiringBetween(userId: string, from: Date, until: Date): Promise<VehicleDocument[]>;

  create(
    vehicleId: string,
    input: Extract<CreateVehicleDocumentInput, { kind: VehicleDocumentKind }>,
  ): Promise<VehicleDocument>;

  update(
    id: string,
    input: Extract<UpdateVehicleDocumentInput, { kind: VehicleDocumentKind }>,
    /** Refuses the write (412) when the stored revision is another one. */
    expectedRevision?: number,
  ): Promise<VehicleDocument>;

  /** Soft delete: marks the document and its files, and unlinks its renewal reminder. */
  remove(id: string, expectedRevision?: number): Promise<void>;
}

export const VEHICLE_DOCUMENT_ADAPTERS = Symbol('VEHICLE_DOCUMENT_ADAPTERS');
