import { Prisma } from '@prisma/client';

type Filter = Record<string, unknown>;
type Args = Record<string, unknown>;

/** Every read and write that takes a `where`; `create` has nothing to hide. */
const FILTERED_OPERATIONS = new Set([
  'findMany',
  'findFirst',
  'findFirstOrThrow',
  'findUnique',
  'findUniqueOrThrow',
  'count',
  'aggregate',
  'groupBy',
  'update',
  'updateMany',
  'updateManyAndReturn',
  'upsert',
  'delete',
  'deleteMany',
]);

type RelationField = {
  name: string;
  type: string;
  isList: boolean;
  /** The row cannot outlive this parent: the foreign key is required and cascades. */
  isOwner: boolean;
};

type ModelInfo = { relations: Map<string, RelationField>; hasDeletedAt: boolean };

const MODELS: ReadonlyMap<string, ModelInfo> = new Map(
  Prisma.dmmf.datamodel.models.map((model) => [
    model.name,
    {
      hasDeletedAt: model.fields.some((field) => field.name === 'deletedAt'),
      relations: new Map(
        model.fields
          .filter((field) => field.kind === 'object')
          .map((field) => [
            field.name,
            {
              name: field.name,
              type: field.type,
              isList: field.isList,
              isOwner: field.isRequired && !field.isList && field.relationOnDelete === 'Cascade',
            },
          ]),
      ),
    },
  ]),
);

const liveFilters = new Map<string, Filter | null>();

/**
 * What makes a row of `modelName` live: its own `deletedAt` being null, or, for
 * a model without one, every owner it would once have been cascade-deleted with
 * being live. So a deleted vehicle hides its service records, reminders and
 * memberships although none of those carries a marker. Null when nothing above
 * the model can be soft-deleted.
 */
export function liveFilterFor(modelName: string): Filter | null {
  const known = liveFilters.get(modelName);
  if (known !== undefined) return known;
  // Set first, so a cycle of owners ends here rather than recursing.
  liveFilters.set(modelName, null);

  const model = MODELS.get(modelName);
  let filter: Filter | null = null;
  if (model?.hasDeletedAt) {
    filter = { deletedAt: null };
  } else if (model) {
    const owners = [...model.relations.values()].filter((relation) => relation.isOwner);
    const entries = owners.flatMap((owner) => {
      const ownerFilter = liveFilterFor(owner.type);
      return ownerFilter ? [[owner.name, ownerFilter] as const] : [];
    });
    filter = entries.length > 0 ? Object.fromEntries(entries) : null;
  }

  liveFilters.set(modelName, filter);
  return filter;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) return false;
  const prototype = Object.getPrototypeOf(value) as unknown;
  return prototype === Object.prototype || prototype === null;
}

/** `where` and the live filter, leaving unique fields at the top where Prisma wants them. */
function andLive(modelName: string, where: unknown): unknown {
  const rewritten = isPlainObject(where) ? rewriteWhere(modelName, where) : where;
  const live = liveFilterFor(modelName);
  if (!live) return rewritten;
  if (!isPlainObject(rewritten)) return { ...live };
  const and = rewritten.AND;
  const existing = and === undefined ? [] : Array.isArray(and) ? and : [and];
  return { ...rewritten, AND: [...existing, live] };
}

/** Applies the live filter to every relation condition inside a `where`. */
function rewriteWhere(modelName: string, where: Filter): Filter {
  const model = MODELS.get(modelName);
  if (!model) return where;

  return Object.fromEntries(
    Object.entries(where).map(([key, value]) => {
      if (key === 'AND' || key === 'OR' || key === 'NOT') {
        return [
          key,
          Array.isArray(value)
            ? value.map((item) => (isPlainObject(item) ? rewriteWhere(modelName, item) : item))
            : isPlainObject(value)
              ? rewriteWhere(modelName, value)
              : value,
        ];
      }

      const relation = model.relations.get(key);
      if (!relation || !isPlainObject(value)) return [key, value];

      if (relation.isList) {
        return [
          key,
          Object.fromEntries(
            Object.entries(value).map(([quantifier, condition]) => {
              const live = liveFilterFor(relation.type);
              if (quantifier === 'every' && live) {
                // "Every live row matches": a deleted one must not fail it.
                const inner = isPlainObject(condition)
                  ? rewriteWhere(relation.type, condition)
                  : {};
                return [quantifier, { OR: [inner, { NOT: live }] }];
              }
              return [quantifier, andLive(relation.type, condition)];
            }),
          ),
        ];
      }

      if ('is' in value || 'isNot' in value) {
        return [
          key,
          {
            ...value,
            ...(isPlainObject(value.is) ? { is: andLive(relation.type, value.is) } : {}),
            ...(isPlainObject(value.isNot)
              ? { isNot: rewriteWhere(relation.type, value.isNot) }
              : {}),
          },
        ];
      }
      return [key, andLive(relation.type, value)];
    }),
  );
}

/** Applies the live filter to every list an `include` or `select` pulls in. */
function rewriteSelection(modelName: string, selection: unknown): unknown {
  const model = MODELS.get(modelName);
  if (!model || !isPlainObject(selection)) return selection;

  return Object.fromEntries(
    Object.entries(selection).map(([key, value]) => {
      if (key === '_count' && isPlainObject(value) && isPlainObject(value.select)) {
        return [
          key,
          {
            ...value,
            select: Object.fromEntries(
              Object.entries(value.select).map(([name, counted]) => {
                const relation = model.relations.get(name);
                if (!relation || !counted || !liveFilterFor(relation.type)) return [name, counted];
                const where = isPlainObject(counted) ? counted.where : undefined;
                return [name, { where: andLive(relation.type, where) }];
              }),
            ),
          },
        ];
      }

      const relation = model.relations.get(key);
      if (!relation || !value) return [key, value];
      const nested = isPlainObject(value) ? rewriteNested(relation.type, value) : {};
      // A to-one relation takes no `where`. None needs one: whatever soft-deletes
      // a parent marks its children too, so a live row never has a deleted owner.
      if (relation.isList && liveFilterFor(relation.type)) {
        return [key, { ...nested, where: andLive(relation.type, nested.where) }];
      }
      return [key, isPlainObject(value) ? nested : value];
    }),
  );
}

function rewriteNested(modelName: string, args: Args): Args {
  return {
    ...args,
    ...(args.include ? { include: rewriteSelection(modelName, args.include) } : {}),
    ...(args.select ? { select: rewriteSelection(modelName, args.select) } : {}),
  };
}

/** The arguments of one model call, with soft-deleted rows filtered out at every depth. */
export function hideDeleted(modelName: string, operation: string, args: unknown): unknown {
  const given = isPlainObject(args) ? args : {};
  const nested = rewriteNested(modelName, given);
  const filtered = FILTERED_OPERATIONS.has(operation) && liveFilterFor(modelName) !== null;

  if (!filtered) {
    const where = isPlainObject(given.where) ? { where: rewriteWhere(modelName, given.where) } : {};
    return args === undefined ? undefined : { ...nested, ...where };
  }
  return { ...nested, where: andLive(modelName, given.where) };
}

/**
 * A Prisma client (or transaction client) that cannot see soft-deleted rows.
 * Done here rather than at each of the hundred-odd call sites, where one
 * forgotten `deletedAt: null` would quietly bring a deleted record back.
 */
export function withoutDeleted<T extends object>(client: T): T {
  return new Proxy(client, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver) as unknown;
      if (typeof prop !== 'string' || typeof value !== 'object' || value === null) return value;
      const modelName = prop.charAt(0).toUpperCase() + prop.slice(1);
      if (!MODELS.has(modelName)) return value;

      return new Proxy(value, {
        get(delegate, operation, delegateReceiver) {
          const member = Reflect.get(delegate, operation, delegateReceiver) as unknown;
          if (typeof operation !== 'string' || typeof member !== 'function') return member;
          return (args?: unknown, ...rest: unknown[]) =>
            (member as (...a: unknown[]) => unknown).call(
              delegate,
              hideDeleted(modelName, operation, args),
              ...rest,
            );
        },
      });
    },
  });
}
