import { vi } from "vitest";

import api from "@/services/api";
import { listSessions, revokeOtherSessions, revokeSession } from "@/services/auth";

// The refresh cookie is Path=/auth: sessions calls must stay under /auth or the
// server can't tell which device is current.
describe("sessions service paths", () => {
  it("uses /auth/sessions for every call", async () => {
    const get = vi.spyOn(api, "get").mockResolvedValue({ data: [] });
    const del = vi.spyOn(api, "delete").mockResolvedValue({});
    await listSessions();
    await revokeSession(7);
    await revokeOtherSessions();
    expect(get).toHaveBeenCalledWith("/auth/sessions");
    expect(del).toHaveBeenNthCalledWith(1, "/auth/sessions/7");
    expect(del).toHaveBeenNthCalledWith(2, "/auth/sessions/others");
  });
});
