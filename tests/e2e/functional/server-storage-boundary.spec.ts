import { expect, test } from "@playwright/test";

test("server snapshot API requires identity and reports a missing D1 binding honestly", async ({ request }) => {
  const unauthenticated = await request.get("/api/workbench/snapshot?libraryId=library-ai");
  expect(unauthenticated.status()).toBe(401);
  await expect(unauthenticated.json()).resolves.toMatchObject({ code: "AUTH_REQUIRED" });

  const withoutDatabase = await request.get("/api/workbench/snapshot?libraryId=library-ai", {
    headers: {
      "oai-authenticated-user-id": "e2e-storage-probe",
      "oai-authenticated-user-email": "storage-probe@example.com",
    },
  });
  expect(withoutDatabase.status()).toBe(503);
  await expect(withoutDatabase.json()).resolves.toMatchObject({ code: "SERVER_STORAGE_UNAVAILABLE" });
});

