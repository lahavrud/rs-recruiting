import { apiErrorKey, validationErrorFields } from "@/utils/apiError";

// Statuses under test that aren't in the lint allow-list.
const TEAPOT = 418;
const GATEWAY_STATUSES = [502, 503, 504]; // eslint-disable-line no-magic-numbers

function makeAxiosError(status: number): unknown {
  return { isAxiosError: true, response: { status } };
}

describe("apiErrorKey", () => {
  it("returns tooManyRequests for 429", () => {
    expect(apiErrorKey(makeAxiosError(429))).toBe("common:errors.tooManyRequests");
  });

  it("returns forbidden for 403", () => {
    expect(apiErrorKey(makeAxiosError(403))).toBe("common:errors.forbidden");
  });

  it("returns notFound for 404", () => {
    expect(apiErrorKey(makeAxiosError(404))).toBe("common:errors.notFound");
  });

  it("returns conflict for 409", () => {
    expect(apiErrorKey(makeAxiosError(409))).toBe("common:errors.conflict");
  });

  it("returns genericError for an unmapped status", () => {
    expect(apiErrorKey(makeAxiosError(TEAPOT))).toBe("common:genericError");
  });

  it("keeps genericError for a plain 500 (a bug, not an outage)", () => {
    expect(apiErrorKey(makeAxiosError(500))).toBe("common:genericError");
  });

  it.each(GATEWAY_STATUSES)("returns serviceUnavailable for %s", (status) => {
    expect(apiErrorKey(makeAxiosError(status))).toBe("common:errors.serviceUnavailable");
  });

  it("returns genericError for a non-axios error", () => {
    expect(apiErrorKey(new Error("boom"))).toBe("common:genericError");
  });

  it("override takes precedence over the default mapping", () => {
    expect(
      apiErrorKey(makeAxiosError(409), { 409: "admin:custom.conflict" }),
    ).toBe("admin:custom.conflict");
  });

  it("override handles a status that has no built-in mapping", () => {
    expect(apiErrorKey(makeAxiosError(422), { 422: "form.invalid" })).toBe("form.invalid");
  });
});

describe("validationErrorFields", () => {
  const with422 = (detail: unknown) => ({
    isAxiosError: true,
    response: { status: 422, data: { detail } },
  });

  it("names each field a FastAPI 422 points at, once", () => {
    const detail = [
      { loc: ["body", "password"], msg: "x" },
      { loc: ["body", "email"], msg: "y" },
      { loc: ["body", "password"], msg: "z" },
    ];
    expect(validationErrorFields(with422(detail))).toEqual(["password", "email"]);
  });

  it("is empty for a string detail, another status or a non-axios error", () => {
    expect(validationErrorFields(with422("terms_consent_required"))).toEqual([]);
    expect(validationErrorFields({ isAxiosError: true, response: { status: 409 } })).toEqual([]);
    expect(validationErrorFields(new Error("x"))).toEqual([]);
  });
});
