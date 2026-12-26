/// <reference types="jest" />
/**
 * A small in-memory Convex: tables with the real schema's indexes, one mutation
 * at a time, and nothing saved when a mutation throws. A test file using it must
 * mock `_generated/server` and `_generated/api` with `serverMock` and `apiMock`.
 */
type Row = Record<string, any> & { _id: string; _creationTime: number };

export const serverMock = () => ({
  httpAction: (handler: unknown) => handler,
  internalMutation: (definition: unknown) => definition,
  internalQuery: (definition: unknown) => definition,
  internalAction: (definition: unknown) => definition,
});
export const apiMock = () => {
  const internal = new Proxy({}, { get: (_, file: string) => new Proxy({}, { get: (__, name: string) => ({ file, name }) }) });
  return { internal, api: internal };
};

type Bound = { op: 'eq' | 'gte' | 'lt'; field: string; value: any };

function compare(a: any, b: any): number {
  if (a === b) return 0;
  if (a === undefined) return -1;
  if (b === undefined) return 1;
  return a < b ? -1 : 1;
}

export class FakeConvex {
  tables: Record<string, Row[]> = {};
  ip = '203.0.113.7';
  /** Functions asked to run later. */
  scheduled: Array<{ file: string; name: string }> = [];
  private scheduler = { runAfter: async (_ms: number, target: any) => void this.scheduled.push(target) };
  private nextId = 1;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private modules: Record<string, Record<string, any>>,
    private schema: any,
  ) {}

  rows(table: string): Row[] {
    return (this.tables[table] ??= []);
  }

  private db = {
    get: async (id: string) => {
      const row = this.find(id);
      return row ? structuredClone(row) : null;
    },
    insert: async (table: string, fields: object) => {
      const validator = this.schema.tables[table].validator;
      for (const key of Object.keys(fields)) if (!(key in validator.fields)) throw new Error(`${table} has no field ${key}`);
      for (const [key, field] of Object.entries<any>(validator.fields)) {
        if (field.isOptional === 'required' && (fields as any)[key] === undefined) throw new Error(`${table} needs ${key}`);
      }
      const n = this.nextId++;
      const _id = `${table}|${n}`;
      this.rows(table).push({ ...structuredClone(fields), _id, _creationTime: Date.now() + n / 1e6 } as Row);
      return _id;
    },
    patch: async (id: string, fields: object) => {
      const row = this.find(id);
      if (!row) throw new Error('missing row');
      for (const [key, value] of Object.entries(structuredClone(fields))) {
        if (value === undefined) delete row[key];
        else row[key] = value;
      }
    },
    delete: async (id: string) => {
      const table = id.split('|')[0];
      this.tables[table] = this.rows(table).filter((row) => row._id !== id);
    },
    query: (table: string) => {
      const bounds: Bound[] = [];
      let fields: string[] = [];
      let direction = 1;
      const run = () =>
        structuredClone(
          this.rows(table)
            .filter((row) =>
              bounds.every(({ op, field, value }) => {
                const order = compare(row[field], value);
                return op === 'eq' ? order === 0 : op === 'gte' ? order >= 0 : order < 0;
              }),
            )
            .sort((a, b) => {
              for (const field of [...fields, '_creationTime']) {
                const order = compare(a[field], b[field]);
                if (order) return order * direction;
              }
              return 0;
            }),
        );
      const builder: any = {
        withIndex: (name: string, pick?: (q: any) => unknown) => {
          const index = this.schema.tables[table][' indexes']().find((item: any) => item.indexDescriptor === name);
          if (!index && name !== 'by_creation_time') throw new Error(`${table} has no index ${name}`);
          fields = index ? index.fields : ['_creationTime'];
          const q: any = {};
          for (const op of ['eq', 'gte', 'lt'] as const) {
            q[op] = (field: string, value: any) => {
              if (field !== fields[bounds.filter((b) => b.op === 'eq').length]) throw new Error(`${name}: wrong field order at ${field}`);
              bounds.push({ op, field, value });
              return q;
            };
          }
          pick?.(q);
          return builder;
        },
        order: (way: 'asc' | 'desc') => {
          direction = way === 'desc' ? -1 : 1;
          return builder;
        },
        first: async () => run()[0] ?? null,
        take: async (n: number) => run().slice(0, n),
        collect: async () => run(),
      };
      return builder;
    },
  };

  private find(id: string): Row | undefined {
    return this.rows(id.split('|')[0]).find((row) => row._id === id);
  }

  private call = (ref: { file: string; name: string }, args: unknown, ctx: object) => {
    const definition = this.modules[ref.file]?.[ref.name];
    if (!definition) throw new Error(`No function ${ref.file}:${ref.name}`);
    for (const key of Object.keys((args as object) ?? {})) if (!(key in definition.args)) throw new Error(`${ref.name} takes no ${key}`);
    return definition.handler(ctx, args);
  };

  runMutation = (ref: any, args: unknown = {}): Promise<any> => {
    const next = this.queue.then(async () => {
      const before = structuredClone(this.tables);
      try {
        return await this.call(ref, args, { db: this.db, scheduler: this.scheduler });
      } catch (error) {
        this.tables = before;
        throw error;
      }
    });
    this.queue = next.catch(() => undefined);
    return next;
  };
  runQuery = async (ref: any, args: unknown = {}): Promise<any> => this.call(ref, args, { db: this.db });
  runAction = async (ref: any, args: unknown = {}): Promise<any> => this.call(ref, args, this.ctx);

  /** Marks an account as a real phone, making it first if need be. */
  prove(userKey: string): void {
    const now = Date.now();
    const known = this.rows('profiles').find((row) => row.userKey === userKey);
    if (known) known.attestedAt ??= now;
    else {
      const _id = `profiles|${this.nextId++}`;
      const trial = { tier: 'byok_free', dailyScanLimit: 10, trialScansUsed: 0, goalsJson: '{}', createdAt: now, trialStartedAt: now, trialExpiresAt: now + 3 * 86_400_000 };
      this.rows('profiles').push({ _id, _creationTime: now, userKey, ...trial, attestedAt: now });
    }
  }

  get ctx() {
    return {
      runMutation: this.runMutation,
      runQuery: this.runQuery,
      runAction: this.runAction,
      meta: { getRequestMetadata: async () => ({ ip: this.ip, userAgent: null, requestId: 'r' }) },
    };
  }

  async fetch(path: string, options: { method?: string; token?: string; body?: unknown; headers?: Record<string, string> } = {}) {
    const method = options.method ?? (options.body === undefined ? 'GET' : 'POST');
    const url = new URL(path, 'https://test.convex.site');
    const found = this.modules.http.default.lookup(url.pathname, method);
    if (!found) return new Response(null, { status: 404 });
    const request = new Request(url, {
      method,
      headers: { ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}), ...options.headers },
      ...(options.body === undefined ? {} : { body: typeof options.body === 'string' ? options.body : JSON.stringify(options.body) }),
    });
    return (await found[0](this.ctx, request)) as Response;
  }
}
