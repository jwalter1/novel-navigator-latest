import { afterEach, describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";
import {
  ADMIN_SERVICE_EMAIL,
  requireAdminMiddleware,
  verifyAdminServiceToken,
} from "../server/authAndQuota";

function makeReq(headers: Record<string, string> = {}): Request {
  return { headers } as unknown as Request;
}

function makeRes() {
  const state: { statusCode: number; body: unknown } = { statusCode: 200, body: null };
  const res = {
    status(code: number) {
      state.statusCode = code;
      return this;
    },
    json(payload: unknown) {
      state.body = payload;
      return this;
    },
  } as unknown as Response;
  return { res, state };
}

describe("ADMIN_SERVICE_TOKEN service credential", () => {
  const origToken = process.env.ADMIN_SERVICE_TOKEN;

  afterEach(() => {
    if (origToken === undefined) {
      delete process.env.ADMIN_SERVICE_TOKEN;
    } else {
      process.env.ADMIN_SERVICE_TOKEN = origToken;
    }
  });

  it("authenticates valid Bearer token and x-admin-service-token header", async () => {
    const secret = "a".repeat(64);
    process.env.ADMIN_SERVICE_TOKEN = secret;

    const bearerReq = makeReq({ authorization: `Bearer ${secret}` });
    expect(verifyAdminServiceToken(bearerReq)).toEqual({
      uid: "service-admin",
      email: ADMIN_SERVICE_EMAIL,
      emailVerified: true,
      isAdmin: true,
    });

    const headerReq = makeReq({ "x-admin-service-token": secret });
    const { res, state } = makeRes();
    const next = vi.fn();
    await requireAdminMiddleware(headerReq, res, next);
    expect(next).toHaveBeenCalledTimes(1);
    expect(state.statusCode).toBe(200);
    expect(headerReq.authUser?.isAdmin).toBe(true);
    expect(headerReq.authUser?.email).toBe(ADMIN_SERVICE_EMAIL);
  });

  it("rejects mismatched tokens and short/unset ADMIN_SERVICE_TOKEN", async () => {
    process.env.ADMIN_SERVICE_TOKEN = "a".repeat(64);
    const wrongReq = makeReq({ authorization: `Bearer ${"b".repeat(64)}` });
    expect(verifyAdminServiceToken(wrongReq)).toBeNull();

    process.env.ADMIN_SERVICE_TOKEN = "too-short";
    const shortReq = makeReq({ authorization: "Bearer too-short" });
    expect(verifyAdminServiceToken(shortReq)).toBeNull();

    const { res, state } = makeRes();
    const next = vi.fn();
    await requireAdminMiddleware(shortReq, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(state.statusCode).toBe(401);
  });
});
