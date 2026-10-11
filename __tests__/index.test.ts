import { afterEach, describe, expect, it, vi } from "vitest";

import worker from "../src/index";
import type { PulseRow } from "../src/storage";

const PETITION_ID = "petition-under-test";
const PETITION_TITLE = "Petition under test";

const makeDatabase = (rows: PulseRow[]) => {
  const DB = {
    prepare: (sql: string) => {
      let bindings: readonly unknown[] = [];
      const statement = {
        all: () =>
          Promise.resolve({
            results: rows.filter((row) => row.petition_id === bindings[0]),
          }),
        bind: (...args: unknown[]) => {
          bindings = args;
          return statement;
        },
        first: () => {
          const petitionRows = rows.filter(
            (row) => row.petition_id === bindings[0]
          );
          const matchingRow = sql.includes("outcome = 'ok'")
            ? petitionRows.find((row) => row.outcome === "ok")
            : petitionRows[0];
          return Promise.resolve(matchingRow ?? null);
        },
        run: () => Promise.resolve({ success: true }),
      };
      return statement;
    },
  } as unknown as D1Database;
  return DB;
};

const successfulRow: PulseRow = {
  checked_at: 1_800_000_000_000,
  closing_at: "2027-01-15T00:00:00+13:00",
  error_code: null,
  is_closed: 0,
  outcome: "ok",
  petition_id: PETITION_ID,
  petition_status: "Open",
  signature_count: 12_357,
};

describe("HTTP compatibility", () => {
  afterEach(() => vi.restoreAllMocks());

  it("preserves /api/current", async () => {
    const DB = makeDatabase([successfulRow]);
    const env = { DB, PETITION_ID, PETITION_TITLE } as Env;

    const current = await worker.fetch(
      new Request("https://petition.test/api/current"),
      env
    );
    expect(current.status).toBe(200);
    await expect(current.json()).resolves.toMatchObject({
      petitionId: PETITION_ID,
      signatureCount: 12_357,
    });
  });

  it("renders the title from the Worker configuration", async () => {
    const env = {
      PETITION_ID,
      PETITION_TITLE: "Tenant petition title",
    } as unknown as Env;

    const overlay = await worker.fetch(
      new Request("https://petition.test/"),
      env
    );

    expect(overlay.status).toBe(200);
    await expect(overlay.text()).resolves.toContain(
      "Tenant petition title signatures"
    );
  });

  it("does not return another petition's newer count or history", async () => {
    const otherPetitionRow: PulseRow = {
      ...successfulRow,
      checked_at: successfulRow.checked_at + 1000,
      petition_id: "another-petition",
      signature_count: 99_999,
    };
    const env = {
      DB: makeDatabase([otherPetitionRow, successfulRow]),
      PETITION_ID,
      PETITION_TITLE,
    } as unknown as Env;

    const current = await worker.fetch(
      new Request("https://petition.test/api/current"),
      env
    );
    const history = await worker.fetch(
      new Request("https://petition.test/api/history"),
      env
    );

    await expect(current.json()).resolves.toMatchObject({
      petitionId: PETITION_ID,
      signatureCount: 12_357,
    });
    await expect(history.json()).resolves.toMatchObject({
      pulses: [{ signatureCount: 12_357 }],
    });
  });

  it("preserves /api/history", async () => {
    const DB = makeDatabase([successfulRow]);
    const env = { DB, PETITION_ID, PETITION_TITLE } as Env;
    const history = await worker.fetch(
      new Request("https://petition.test/api/history?limit=1"),
      env
    );
    expect(history.status).toBe(200);
    await expect(history.json()).resolves.toMatchObject({
      pulses: [{ signatureCount: 12_357 }],
    });
  });

  it("preserves /health", async () => {
    const DB = makeDatabase([successfulRow]);
    const env = { DB, PETITION_ID, PETITION_TITLE } as Env;
    const health = await worker.fetch(
      new Request("https://petition.test/health"),
      env
    );
    expect(health.status).toBe(200);
    await expect(health.json()).resolves.toMatchObject({ healthy: true });
  });

  it("routes the five-minute cron to the same stable coordinator", async () => {
    const fetch = vi.fn<() => Promise<Response>>(() =>
      Promise.resolve(new Response(null, { status: 200 }))
    );
    const env = {
      PETITION_ID,
      PETITION_REALTIME: {
        get: () => ({ fetch }),
        idFromName: vi.fn<(name: string) => string>((name) => name),
      },
    } as unknown as Env;

    await worker.scheduled({ scheduledTime: 1 } as ScheduledController, env);

    expect(env.PETITION_REALTIME.idFromName).toHaveBeenCalledWith(
      `petition:${PETITION_ID}`
    );
    expect(fetch).toHaveBeenCalledWith(
      expect.objectContaining({ url: "https://realtime/cron" })
    );
  });

  it("routes demo browser sources to the isolated demo coordinator", async () => {
    const fetch = vi.fn<(request: Request) => Promise<Response>>(() =>
      Promise.resolve(new Response(null, { status: 200 }))
    );
    const env = {
      PETITION_DEMO_REALTIME: {
        get: () => ({ fetch }),
        idFromName: vi.fn<(name: string) => string>((name) => name),
      },
      PETITION_ID,
    } as unknown as Env;

    const response = await worker.fetch(
      new Request("https://petition.test/demo-ws", {
        headers: { Upgrade: "websocket" },
      }),
      env
    );

    expect(response.status).toBe(200);
    expect(env.PETITION_DEMO_REALTIME.idFromName).toHaveBeenCalledWith(
      `petition-demo:${PETITION_ID}`
    );
    expect(fetch).toHaveBeenCalledWith(
      expect.objectContaining({ url: "https://petition.test/connect" })
    );
  });
});
