import { afterEach, describe, expect, it, vi } from "vitest";
import { kaspiRequest } from "./client";
import { getAllKaspiOrdersByState } from "./orders";

vi.mock("./client", () => ({ kaspiRequest: vi.fn() }));

const request = vi.mocked(kaspiRequest);

afterEach(() => request.mockReset());

describe("Kaspi order pagination", () => {
  it("reads all pages even when the API only returns totalCount", async () => {
    const firstPage = Array.from({ length: 100 }, (_, index) => ({ id: String(index) }));
    request.mockResolvedValueOnce({ data: firstPage, meta: { totalCount: 101 } })
      .mockResolvedValueOnce({ data: [{ id: "100" }] });

    await expect(getAllKaspiOrdersByState("ARCHIVE")).resolves.toHaveLength(101);
    expect(request.mock.calls.map(([, params]) => params?.get("page[number]"))).toEqual(["0", "1"]);
  });

  it("continues after a full result when the API omits pagination metadata", async () => {
    const firstPage = Array.from({ length: 100 }, (_, index) => ({ id: String(index) }));
    request.mockResolvedValueOnce({ data: firstPage })
      .mockResolvedValueOnce({ data: [{ id: "100" }] });

    await expect(getAllKaspiOrdersByState("ARCHIVE")).resolves.toHaveLength(101);
  });
});
